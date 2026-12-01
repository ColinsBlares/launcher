import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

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
      manifest = JSON.parse(await readFile(manifestPath, "utf8")) as RuntimeManifest;
    } catch {
      return {
        status: "unavailable",
        checkedFiles: 0,
        errors: [`Runtime manifest is not available: ${manifestPath}`]
      };
    }

    if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.files) || manifest.files.length === 0) {
      return { status: "invalid", checkedFiles: 0, errors: ["Runtime manifest schema is invalid"] };
    }

    const root = resolve(runtimeRoot);
    const seen = new Set<string>();
    const errors: string[] = [];
    let checkedFiles = 0;

    for (const entry of manifest.files) {
      if (!entry || typeof entry.path !== "string" ||
          !Number.isSafeInteger(entry.size) || entry.size < 0 ||
          typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
        errors.push("Runtime manifest contains an invalid file entry");
        continue;
      }

      const normalized = entry.path.replace(/\\/g, "/");
      const target = resolve(root, normalized);
      const relativePath = relative(root, target);
      if (!normalized || normalized.startsWith("/") || isAbsolute(normalized) ||
          relativePath === ".." || relativePath.startsWith(`..${sep}`) ||
          target === root || seen.has(normalized)) {
        errors.push(`Unsafe or duplicate runtime path: ${entry.path}`);
        continue;
      }
      seen.add(normalized);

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

    return {
      status: errors.length ? "invalid" : "verified",
      checkedFiles,
      errors
    };
  }
}
