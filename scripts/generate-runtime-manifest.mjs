import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

const runtimeRoot = resolve(process.argv[2] || "mint-runtime");
const outputPath = resolve(process.argv[3] || "runtime-manifest.json");
const packageJson = JSON.parse(await readFile("package.json", "utf8"));

async function sha256(filePath) {
  return new Promise((resolveHash, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", chunk => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

async function collect(directory) {
  const entries = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, item.name);
    const stat = await lstat(absolutePath);
    if (stat.isSymbolicLink()) {
      throw new Error(`Runtime contains an unsupported symbolic link: ${absolutePath}`);
    }
    if (stat.isDirectory()) {
      entries.push(...await collect(absolutePath));
    } else if (stat.isFile()) {
      const relativePath = relative(runtimeRoot, absolutePath).split(sep).join("/");
      entries.push({
        path: relativePath,
        size: stat.size,
        sha256: await sha256(absolutePath)
      });
    } else {
      throw new Error(`Runtime contains an unsupported filesystem entry: ${absolutePath}`);
    }
  }
  return entries;
}

const files = (await collect(runtimeRoot)).sort((a, b) => a.path.localeCompare(b.path));
if (files.length === 0) throw new Error("MiNT runtime is empty; refusing to create an empty manifest.");

const manifest = {
  schemaVersion: 1,
  launcherVersion: packageJson.version,
  runtimeDirectory: "mint-runtime",
  generatedAt: new Date().toISOString(),
  files
};

await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Generated ${outputPath} with ${files.length} SHA-256 entries.`);
