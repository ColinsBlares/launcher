import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ts from "typescript";

async function importTypeScript(path) {
  const source = await readFile(resolve(path), "utf8");
  const javascript = ts.transpile(source, { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 });
  return import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);
}

test("SettingsManager merges defaults and normalizes persisted settings", async () => {
  const { SettingsManager } = await importTypeScript("src/main/managers/SettingsManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-settings-test-"));
  try {
    const file = join(root, "nested", "settings.json");
    await mkdir(join(root, "nested"), { recursive: true });\n    await writeFile(file, JSON.stringify({ playerName: "  Colins  ", unexpected: true }));
    const manager = new SettingsManager(file, { playerName: "Player", gameDirectory: "" }, value => ({
      playerName: String(value.playerName || "Player").trim(),
      gameDirectory: String(value.gameDirectory || "")
    }));
    assert.deepEqual(manager.load(), { playerName: "Colins", gameDirectory: "" });
    assert.equal(manager.exists(), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("SettingsManager atomically persists values and creates parent directories", async () => {
  const { SettingsManager } = await importTypeScript("src/main/managers/SettingsManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-settings-test-"));
  try {
    const file = join(root, "nested", "settings.json");
    const manager = new SettingsManager(file, { enabled: false }, value => ({ enabled: Boolean(value.enabled) }));
    assert.deepEqual(manager.save({ enabled: true }), { enabled: true });
    assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { enabled: true });
    assert.deepEqual((await readdir(join(root, "nested"))).sort(), ["settings.json"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("LogManager writes JSONL and redacts sensitive fields", async () => {
  const { LogManager } = await importTypeScript("src/main/managers/LogManager.ts");
  const root = await mkdtemp(join(tmpdir(), "remember-logs-test-"));
  try {
    const logger = new LogManager(root);
    logger.info("auth", "User signed in", {
      username: "player",
      accessToken: "do-not-write",
      nested: { password: "hidden", safe: "visible" }
    });
    const content = await readFile(join(root, "logs", "launcher.log"), "utf8");
    const entry = JSON.parse(content.trim());
    assert.equal(entry.level, "info");
    assert.equal(entry.data.accessToken, "[REDACTED]");
    assert.equal(entry.data.nested.password, "[REDACTED]");
    assert.equal(entry.data.nested.safe, "visible");
    assert.equal(content.includes("do-not-write"), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
