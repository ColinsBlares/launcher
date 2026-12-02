import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
const MAX_RUNTIME_FILES = 100_000;
const MAX_RUNTIME_PATH_LENGTH = 512;

type RuntimeManifest = {
  schemaVersion: number;
  files: Array<{ path: string; size: number; sha256: string }>;
};

export type RuntimeIntegrityResult = {
  status: "verified" | "unavailable" | "invalid";
  checkedFiles: number;
  errors: string[];
};

async function hashFile(filePath: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", chunk => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

export class RuntimeIntegrityManager {
  static async verify(runtimeRoot: string, manifestPath: string): Promise<RuntimeIntegrityResult> {
    let manifest: RuntimeManifest;
    try {
      const manifestStat = await lstat(manifestPath);
      if (manifestStat.isSymbolicLink() || !manifestStat.isFile() || manifestStat.size > MAX_MANIFEST_BYTES) {
        return { status: "invalid", checkedFiles: 0, errors: ["Runtime manifest is unsafe or exceeds the size limit"] };
      }
      const parsed: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { status: "invalid", checkedFiles: 0, errors: ["Runtime manifest must be a JSON object"] };
      }
      manifest = parsed as RuntimeManifest;
    } catch {
      return {
        status: "unavailable",
        checkedFiles: 0,
        errors: [`Runtime manifest is not available: ${manifestPath}`]
      };
    }

    if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.files) ||
        manifest.files.length === 0 || manifest.files.length > MAX_RUNTIME_FILES) {
      return { status: "invalid", checkedFiles: 0, errors: ["Runtime manifest schema is invalid"] };
    }

    const root = resolve(runtimeRoot);
    const seen = new Set<string>();
    const errors: string[] = [];
    let checkedFiles = 0;

    // Reject a redirected runtime root before trusting any paths below it.
    try {
      const rootStat = await lstat(root);
      if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
        return { status: "invalid", checkedFiles: 0, errors: ["Runtime root is not a real directory"] };
      }
    } catch {
      return { status: "invalid", checkedFiles: 0, errors: ["Runtime root is missing or unreadable"] };
    }

    for (const entry of manifest.files) {
      if (!entry || typeof entry.path !== "string" || entry.path.length > MAX_RUNTIME_PATH_LENGTH ||
          !Number.isSafeInteger(entry.size) || entry.size < 0 ||
          typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
        errors.push("Runtime manifest contains an invalid file entry");
        continue;
      }

      const normalized = entry.path.replace(/\\/g, "/");
      const segments = normalized.split("/");
      const target = resolve(root, normalized);
      const relativePath = relative(root, target);
      const pathKey = normalized.toLocaleLowerCase("en-US");
      if (!normalized || normalized.startsWith("/") || isAbsolute(normalized) ||
          segments.some(segment => !segment || segment === "." || segment === ".." || segment.includes(":")) ||
          relativePath === ".." || relativePath.startsWith(`..${sep}`) ||
          target === root || seen.has(pathKey)) {
        errors.push(`Unsafe or duplicate runtime path: ${entry.path}`);
        continue;
      }
      seen.add(pathKey);
      try {
        const segments = normalized.split("/");
        let current = root;
        for (let index = 0; index < segments.length; index += 1) {
          current = resolve(current, segments[index]);
          const stat = await lstat(current);
          if (stat.isSymbolicLink()) throw new Error("Symbolic links are not allowed");
          if (index < segments.length - 1 && !stat.isDirectory()) {
            throw new Error("Parent path is not a directory");
          }
          if (index === segments.length - 1 && !stat.isFile()) {
            throw new Error("Entry is not a regular file");
          }
        }

        const stat = await lstat(target);
        if (stat.size !== entry.size) {
          errors.push(`Runtime file size mismatch: ${normalized}`);
          continue;
        }
        const digest = await hashFile(target);
        if (digest !== entry.sha256.toLowerCase()) {
          errors.push(`Runtime SHA-256 mismatch: ${normalized}`);
          continue;
        }
        checkedFiles += 1;
      } catch {
        errors.push(`Runtime file is missing, unsafe, or unreadable: ${normalized}`);
      }
    }

    // An unlisted file can still be loaded by a native executable (for example,
    // a DLL side-load), so require the on-disk file set to match the manifest.
    const expectedPaths = new Set([...seen].map(path => path.toLocaleLowerCase("en-US")));
    const visit = async (directory: string, prefix = ""): Promise<void> => {
      let items;
      try {
        items = await readdir(directory, { withFileTypes: true });
      } catch {
        errors.push(`Runtime directory is unreadable: ${prefix || "."}`);
        return;
      }
      for (const item of items) {
        const relativePath = prefix ? `${prefix}/${item.name}` : item.name;
        const absolutePath = resolve(directory, item.name);
        if (item.isSymbolicLink()) {
          errors.push(`Runtime contains an unexpected symbolic link: ${relativePath}`);
        } else if (item.isDirectory()) {
          await visit(absolutePath, relativePath);
        } else if (item.isFile()) {
          if (!expectedPaths.has(relativePath.toLocaleLowerCase("en-US"))) {
            errors.push(`Runtime contains an unlisted file: ${relativePath}`);
          }
        } else {
          errors.push(`Runtime contains an unsupported filesystem entry: ${relativePath}`);
        }
      }
    };
    await visit(root);

    return {
      status: errors.length ? "invalid" : "verified",
      checkedFiles,
      errors
    };
  }
}
