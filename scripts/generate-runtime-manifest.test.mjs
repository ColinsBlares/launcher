import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const generator = resolve(fileURLToPath(new URL("./generate-runtime-manifest.mjs", import.meta.url)));

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "remember-runtime-test-"));
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "1.2.3" }));
  const runtime = join(root, "mint-runtime");
  await mkdir(join(runtime, "client", "assets"), { recursive: true });
  return { root, runtime };
}

function runGenerator(root, runtime, output = join(root, "manifest.json")) {
  return spawnSync(process.execPath, [generator, runtime, output], {
    cwd: root,
    encoding: "utf8"
  });
}

test("generates sorted SHA-256 entries for runtime files", async () => {
  const { root, runtime } = await fixture();
  try {
    const first = Buffer.from("MiNT executable fixture");
    const second = Buffer.from("client config");
    await writeFile(join(runtime, "client", "Launcher.exe"), first);
    await writeFile(join(runtime, "client", "assets", "client.toml"), second);

    const result = runGenerator(root, runtime);
    assert.equal(result.status, 0, result.stderr);
    const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.launcherVersion, "1.2.3");
    assert.deepEqual(manifest.files.map(file => file.path), [
      "client/assets/client.toml",
      "client/Launcher.exe"
    ]);
    const launcherEntry = manifest.files.find(file => file.path === "client/Launcher.exe");
    const configEntry = manifest.files.find(file => file.path === "client/assets/client.toml");
    assert.equal(launcherEntry.sha256, createHash("sha256").update(first).digest("hex"));
    assert.equal(configEntry.sha256, createHash("sha256").update(second).digest("hex"));
    assert.equal(launcherEntry.size, first.length);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("refuses to generate a manifest for an empty runtime", async () => {
  const { root, runtime } = await fixture();
  try {
    const result = runGenerator(root, runtime);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /runtime is empty/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("refuses symbolic links inside the runtime", async () => {
  const { root, runtime } = await fixture();
  try {
    const target = join(root, "outside.txt");
    await writeFile(target, "outside");
    await symlink(target, join(runtime, "client", "link.txt"));
    const result = runGenerator(root, runtime);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /symbolic link/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
