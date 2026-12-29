import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import themePicker from "../theme-picker/src/index.ts";
import tokenOptimizer from "../token-optimizer/src/index.ts";
import whimsical from "../whimsical/src/index.ts";
import taskList from "../task-list/src/index.ts";
import { renderInsightsPopup } from "./src/view.ts";
import { trackActions } from "./src/actions.ts";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACTIVATION, aggregate, scanSessions, usageParts } from "./src/scan.ts";

test("rejected interactive actions emit only fixed names; headless attempts do not count", async () => {
  const events: unknown[][] = [];
  const commands = new Map<string, Function>();
  const pi = {
    on() {},
    events: { emit: (...args: unknown[]) => events.push(args) },
    registerCommand(name: string, command: { handler: Function }) { commands.set(name, command.handler); },
  };
  for (const register of [themePicker, tokenOptimizer, whimsical.default]) register(pi as never);
  const ui = { getAllThemes: () => [], theme: { name: "dark" }, notify() {} };
  for (const name of ["theme", "tokens", "whimsy"]) {
    const handler = commands.get(name)!;
    await handler("invalid", { hasUI: false, mode: "print", ui });
    assert.deepEqual(events, []);
    await handler("invalid", { hasUI: true, mode: "rpc", ui });
    assert.deepEqual(events.splice(0), [["session-insights:activation", "/" + name]]);
  }
});

test("interactive /tasks records only its action, never arguments or headless calls", async () => {
  const events = new EventEmitter();
  const entries: [string, unknown][] = [];
  const commands = new Map<string, Function>();
  const pi = {
    events, on() {}, registerTool() {},
    registerCommand(name: string, command: { handler: Function }) { commands.set(name, command.handler); },
    appendEntry(type: string, data: unknown) { entries.push([type, data]); },
  };
  trackActions(pi as never);
  taskList(pi as never);
  const ctx = { sessionManager: { getBranch: () => [] }, ui: { notify() {}, setWidget() {} } };
  for (const hasUI of [true, false]) {
    await commands.get("tasks")!("private text", { ...ctx, hasUI });
  }
  events.emit(ACTIVATION, "/clip private text");
  assert.deepEqual(entries.filter(([type]) => type === ACTIVATION), [[ACTIVATION, "/tasks"]]);
});

test("includes nested-tool, summary, and cache-warming usage in session totals", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-session-insights-"));
  const directory = join(root, "project");
  mkdirSync(directory);
  const path = join(directory, "2026-10-01T12-00-00-000Z_test.jsonl");
  try {
    writeFileSync(path, [
      JSON.stringify({ type: "session", timestamp: "2026-10-01T12:00:00.000Z", cwd: "/work/project" }),
      JSON.stringify({ type: "message", message: { role: "assistant", usage: { input: 10, output: 2, totalTokens: 12, cost: { total: 0.1 } } } }),
      JSON.stringify({ type: "message", message: { role: "toolResult", toolName: "codemode", usage: { input: 3, output: 1, totalTokens: 4, cost: { total: 0.02 } }, nestedCalls: [{ name: "mcp__docs__search" }] } }),
      JSON.stringify({ type: "custom", customType: ACTIVATION, data: "/clip" }),
      JSON.stringify({ type: "custom", customType: ACTIVATION, data: "/clip" }),
      JSON.stringify({ type: "custom", customType: ACTIVATION, data: "/clip private text" }),
      JSON.stringify({ type: "custom", customType: ACTIVATION, data: { name: "/clip" } }),
      JSON.stringify({ type: "compaction", usage: { input: 2, output: 1, totalTokens: 3, cost: { total: 0.03 } } }),
      JSON.stringify({ type: "usage", kind: "cache_warm", usage: { cacheRead: 5, totalTokens: 5, cost: { total: 0.04 } } }),
    ].join("\n") + "\n");

    const data = await scanSessions(root);
    assert.equal(data.sessions.length, 1);
    const session = data.sessions[0]!;
    assert.equal(session.usage.tokens, 24);
    assert.ok(Math.abs(session.usage.cost - 0.19) < Number.EPSILON);
    assert.equal(session.toolCalls, 2);
    assert.deepEqual(aggregate(data, 1, session.startedAt).activations, [
      { name: "/clip", calls: 2, sessions: 1 },
    ]);
    assert.equal(session.tools.get("mcp__docs__search")?.nested, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("counts direct and bounded nested results, isolating retries by request and target", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-retries-"));
  const now = new Date();
  const result = { role: "toolResult", toolName: "edit", toolCallId: "a" };
  const failed = { ...result, isError: true };
  const call = (path: string) => ({ role: "assistant", content: [{ type: "toolCall", id: "a", arguments: { path } }] });
  try {
    const messages = [
      call("one"), failed, call("two"), result, call("one"), failed, call("one"), result,
      failed, { role: "user" }, result,
      { role: "toolResult", toolName: "codemode", nestedCalls: { complete: false, calls: [
        { name: "edit", status: "error" }, { name: "edit", status: "unfinished" },
      ] } },
    ];
    for (const [file, rows] of [["first", messages], ["second", [result]]] as const) {
      writeFileSync(join(root, file + ".jsonl"), [
        JSON.stringify({ type: "session", timestamp: now.toISOString() }),
        ...rows.map(message => JSON.stringify({ type: "message", message })),
      ].join("\n"));
    }
    const stats = aggregate(await scanSessions(root), 1, now);
    const theme = { fg: (_: string, text: string) => text, bg: (_: string, text: string) => text, bold: (text: string) => text };
    const popup = renderInsightsPopup(stats, "friction", 80, theme as never, {} as never, 0).join("\n");
    assert.match(popup, /7:Actions/);
    assert.match(popup, /edit\s+4\s+50\.0%\s+1\s+1/);
    assert.equal(stats.incompleteBatches, 1);
    assert.equal(stats.toolCalls, 10);
    assert.deepEqual(stats.tools[0], {
      name: "edit", sessions: 2, calls: 9, nested: 2, errors: 4, unfinished: 1, recovered: 1, repeated: 1,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("cost bands use cached input, exclude generated tokens and separate non-turn costs", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-costs-"));
  const now = new Date();
  try {
    const turns = [
      { input: 1, output: 280000, cost: { total: 1 } },
      { input: 10000, cacheRead: 140000, cost: 2 },
      { input: 10000, cacheRead: 140000, cacheWrite: 1, cost: 3 },
      { input: 272000, cost: 4 },
      { input: 272001, cost: 5 },
      { totalTokens: 200000, cost: 6 },
    ];
    writeFileSync(join(root, "first.jsonl"), [
      JSON.stringify({ type: "session", timestamp: now.toISOString() }),
      ...turns.map(usage => JSON.stringify({ type: "message", message: { role: "assistant", usage } })),
      JSON.stringify({ type: "compaction", usage: { cost: 10 } }),
    ].join("\n"));
    const stats = aggregate(await scanSessions(root), 1, now);
    assert.deepEqual(stats.contextCosts.map(row => [row.turns, row.cost]), [[1, 1], [0, 0], [1, 2], [2, 7], [1, 5], [1, 6]]);
    assert.equal(stats.usage.cost, 31);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("uses only finite non-negative reported totals", () => {
  const components = { input: 2, output: 3, cacheRead: 5, cacheWrite: 7 };
  assert.equal(usageParts({ ...components, totalTokens: 19 }).tokens, 19);
  assert.equal(usageParts({ ...components, totalTokens: 0 }).tokens, 0);
  assert.equal(usageParts({ ...components, totalTokens: -1 }).tokens, 17);
  assert.equal(usageParts({ ...components, totalTokens: Number.NaN }).tokens, 17);
  assert.equal(usageParts({ ...components, totalTokens: Number.POSITIVE_INFINITY }).tokens, 17);
});
