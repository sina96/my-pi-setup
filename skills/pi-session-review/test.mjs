import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("usage.mts", import.meta.url));

test("outputs local usage aggregates without reproducing message content", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-review-test-"));
  try {
    await writeFile(join(dir, "fixture.jsonl"), [
      { type: "session", timestamp: new Date().toISOString(), cwd: "/demo" },
      { type: "message", message: { role: "user", content: "PRIVATE FIXTURE CONTENT" } },
      { type: "message", message: { role: "assistant", provider: "fixture", model: "local", usage: { input: 90, output: 10, totalTokens: 100 } } },
      { type: "message", message: { role: "toolResult", toolName: "read" } },
    ].map((item) => JSON.stringify(item)).join("\n") + "\n");
    const output = execFileSync(process.execPath, [cli, "--days", "1", "--sessions", dir], { encoding: "utf8" });
    const report = JSON.parse(output);
    assert.equal(report.days, 1);
    assert.equal(report.sessions, 1);
    assert.equal(report.usage.tokens, 100);
    assert.equal(report.tools[0].name, "read");
    assert.doesNotMatch(output, /PRIVATE FIXTURE CONTENT/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
