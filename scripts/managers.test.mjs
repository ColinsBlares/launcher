import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ts from "typescript";

async function importTypeScript(path) {
  const source = await readFile(resolve(path), "utf8");
  const javascript = ts.transpile(source, {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  });
  return import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);
}

test("MiNT operation queue runs tasks serially and preserves result order", async () => {
  const { MintOperationQueue } = await importTypeScript("src/main/managers/MintOperationQueue.ts");
  const states = [];
  const queue = new MintOperationQueue(state => states.push({ ...state }));
  const order = [];
  let releaseFirst;
  const firstGate = new Promise(resolveGate => { releaseFirst = resolveGate; });

  const first = queue.run("first", async () => {
    order.push("first:start");
    await firstGate;
    order.push("first:end");
    return 10;
  });
  const second = queue.run("second", async () => {
    order.push("second");
    return 20;
  });

  await new Promise(resolveTick => setImmediate(resolveTick));
  assert.deepEqual(order, ["first:start"]);
  assert.deepEqual(queue.snapshot(), { active: "first", queued: 1 });
  releaseFirst();

  assert.deepEqual(await Promise.all([first, second]), [10, 20]);
  assert.deepEqual(order, ["first:start", "first:end", "second"]);
  assert.deepEqual(queue.snapshot(), { active: null, queued: 0 });
  assert.ok(states.length >= 4);
});

test("MiNT operation queue continues after a rejected task", async () => {
  const { MintOperationQueue } = await importTypeScript("src/main/managers/MintOperationQueue.ts");
  const queue = new MintOperationQueue();
  const failed = queue.run("failure", async () => { throw new Error("expected"); });
  const next = queue.run("success", async () => "ok");
  await assert.rejects(failed, /expected/);
  assert.equal(await next, "ok");
});

test("runtime integrity verifies matching file hashes", async () => {
  const { RuntimeIntegrityManager } = await importTypeScript("src/main/managers/RuntimeIntegrityManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-integrity-test-"));
  try {
    const runtime = join(root, "mint-runtime");
    await mkdir(join(runtime, "client"), { recursive: true });
    const bytes = Buffer.from("known runtime file");
    await writeFile(join(runtime, "client", "Launcher.exe"), bytes);
    const manifest = join(root, "runtime-manifest.json");
    await writeFile(manifest, JSON.stringify({
      schemaVersion: 1,
      files: [{ path: "client/Launcher.exe", size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }]
    }));
    const result = await RuntimeIntegrityManager.verify(runtime, manifest);
    assert.deepEqual(result, { status: "verified", checkedFiles: 1, errors: [] });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("runtime integrity rejects tampered files and traversal paths", async () => {
  const { RuntimeIntegrityManager } = await importTypeScript("src/main/managers/RuntimeIntegrityManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-integrity-test-"));
  try {
    const runtime = join(root, "mint-runtime");
    await mkdir(join(runtime, "client"), { recursive: true });
    const bytes = Buffer.from("tampered");
    await writeFile(join(runtime, "client", "Launcher.exe"), bytes);
    const manifest = join(root, "runtime-manifest.json");
    await writeFile(manifest, JSON.stringify({
      schemaVersion: 1,
      files: [
        { path: "client/Launcher.exe", size: bytes.length, sha256: "0".repeat(64) },
        { path: "../outside.txt", size: 0, sha256: "0".repeat(64) },
        { path: "client//Launcher.exe", size: bytes.length, sha256: "0".repeat(64) },
        { path: "CLIENT/launcher.exe", size: bytes.length, sha256: "0".repeat(64) }
      ]
    }));
    const result = await RuntimeIntegrityManager.verify(runtime, manifest);
    assert.equal(result.status, "invalid");
    assert.ok(result.errors.some(error => error.includes("SHA-256 mismatch")));
    assert.ok(result.errors.some(error => error.includes("Unsafe or duplicate")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("runtime integrity rejects symlinked files", async () => {
  const { RuntimeIntegrityManager } = await importTypeScript("src/main/managers/RuntimeIntegrityManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-integrity-test-"));
  try {
    const runtime = join(root, "mint-runtime");
    await mkdir(join(runtime, "client"), { recursive: true });
    const outside = join(root, "outside.txt");
    await writeFile(outside, "outside");
    await symlink(outside, join(runtime, "client", "linked.txt"));
    const manifest = join(root, "runtime-manifest.json");
    await writeFile(manifest, JSON.stringify({
      schemaVersion: 1,
      files: [{ path: "client/linked.txt", size: 7, sha256: createHash("sha256").update("outside").digest("hex") }]
    }));
    const result = await RuntimeIntegrityManager.verify(runtime, manifest);
    assert.equal(result.status, "invalid");
    assert.ok(result.errors.some(error => error.includes("unsafe")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("runtime integrity rejects files not declared in the manifest", async () => {
  const { RuntimeIntegrityManager } = await importTypeScript("src/main/managers/RuntimeIntegrityManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-integrity-test-"));
  try {
    const runtime = join(root, "mint-runtime");
    await mkdir(join(runtime, "client"), { recursive: true });
    const bytes = Buffer.from("trusted executable");
    await writeFile(join(runtime, "client", "Launcher.exe"), bytes);
    await writeFile(join(runtime, "client", "unexpected.dll"), "unlisted library");
    const manifest = join(root, "runtime-manifest.json");
    await writeFile(manifest, JSON.stringify({
      schemaVersion: 1,
      files: [{ path: "client/Launcher.exe", size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }]
    }));
    const result = await RuntimeIntegrityManager.verify(runtime, manifest);
    assert.equal(result.status, "invalid");
    assert.ok(result.errors.some(error => error.includes("unlisted file: client/unexpected.dll")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("runtime integrity rejects manifests with excessive file entries", async () => {
  const { RuntimeIntegrityManager } = await importTypeScript("src/main/managers/RuntimeIntegrityManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-integrity-test-"));
  try {
    const runtime = join(root, "mint-runtime");
    await mkdir(runtime, { recursive: true });
    const manifest = join(root, "runtime-manifest.json");
    await writeFile(manifest, JSON.stringify({ schemaVersion: 1, files: Array(100_001).fill(null) }));
    const result = await RuntimeIntegrityManager.verify(runtime, manifest);
    assert.equal(result.status, "invalid");
    assert.equal(result.checkedFiles, 0);
    assert.ok(result.errors.includes("Runtime manifest schema is invalid"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("runtime integrity rejects non-object manifest roots", async () => {
  const { RuntimeIntegrityManager } = await importTypeScript("src/main/managers/RuntimeIntegrityManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-integrity-test-"));
  try {
    const runtime = join(root, "mint-runtime");
    await mkdir(runtime, { recursive: true });
    const manifest = join(root, "runtime-manifest.json");
    await writeFile(manifest, "null");
    const result = await RuntimeIntegrityManager.verify(runtime, manifest);
    assert.equal(result.status, "invalid");
    assert.ok(result.errors.includes("Runtime manifest must be a JSON object"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
