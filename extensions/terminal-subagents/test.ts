import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createCodemodeExtension, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { Check } from "typebox/value";
import { setTestEnv, stubRexOnPath } from "../_shared/test-fixtures.ts";
import extension from "./src/index.ts";
import { __test as manager, getManager, resolveTrust } from "./src/manager.ts";
import { popupInputAction, renderSubagentsPopup } from "./src/popup.ts";
import type { SubagentRun } from "./src/types.ts";

test.after(stubRexOnPath());

test("shell quotes apostrophes", () => {
  assert.equal(manager.shellQuote("it's ready"), `'it'"'"'s ready'`);
});

test("child trust is limited to the trusted parent tree", () => {
  assert.equal(resolveTrust("/repo", "/repo/packages/app", true), true);
  assert.equal(resolveTrust("/repo", "/other", true), false);
  assert.equal(resolveTrust("/repo", "/repo/packages/app", false), false);
});

test("bounds delivered result text", () => {
  const short = "ok";
  assert.equal(manager.boundedOutput(short), short);
  assert.match(manager.boundedOutput("x".repeat(30_000)), /Result truncated/);
});

function fixtureRun(): SubagentRun {
  return {
    id: "sa-1",
    token: "sa-1-token",
    name: "Review auth",
    task: "Review authentication",
    cwd: "/repo",
    paneId: "w1:p2",
    terminal: { kind: "rex", session: "test", pane: "parent" },
    resultPath: "/tmp/result.json",
    exitCodePath: "/tmp/exit-code",
    sessionDir: "/tmp/session",
    provider: "openai-codex",
    model: "gpt-test",
    thinking: "medium",
    status: "running",
    startedAt: Date.now() - 5_000,
    consumed: false,
    delivered: false,
  };
}

test("renders and navigates the subagent popup", () => {
  const run = fixtureRun();
  const theme = {
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
  };
  const lines = renderSubagentsPopup([run], 0, true, 100, theme as never);
  assert.ok(lines.some((line) => line.includes("Review auth")));
  assert.ok(lines.some((line) => line.includes("openai-codex/gpt-test")));
  assert.ok(lines.every((line) => visibleWidth(line) <= 100));

  const keybindings = {
    matches: (input: string, id: string) =>
      input === "enter" && id === "tui.select.confirm",
  };
  assert.equal(
    popupInputAction("j", 0, 3, false, keybindings).selectedIndex,
    1,
  );
  assert.equal(
    popupInputAction("G", 0, 3, false, keybindings).selectedIndex,
    2,
  );
  assert.equal(
    popupInputAction("enter", 0, 3, false, keybindings).expanded,
    true,
  );
  assert.equal(
    popupInputAction("x", 0, 3, false, keybindings).action,
    "close-pane",
  );
});

test("does not register commands or tools outside a supported terminal", () => {
  const restore = setTestEnv({ REX_SESSION: undefined, REX_BLOCK: undefined, TMUX: undefined, TMUX_PANE: undefined });
  const commands: string[] = [];
  const tools: string[] = [];
  try {
    extension({
      registerCommand: (name: string) => commands.push(name),
      registerTool: (tool: { name: string }) => tools.push(tool.name),
    } as never);
    assert.deepEqual(commands, []);
    assert.deepEqual(tools, []);
  } finally {
    restore();
  }
});

test("keeps controls direct and exposes metadata-only Codemode status when enabled", async () => {
  const restore = setTestEnv({ REX_SESSION: "1", REX_BLOCK: "w1:p1", PI_TERMINAL_BACKEND: "rex" });
  const handlers = new Map<string, Function[]>();
  const tools = new Map<string, ToolDefinition>();
  const commands = new Map<string, { handler: Function }>();
  let active = [
    "read",
    "subagent_spawn",
    "subagent_check",
    "subagent_cancel",
    "subagent_wait",
    "subagent_list",
  ];
  const pi = {
    registerTool: (tool: ToolDefinition) => tools.set(tool.name, tool),
    registerCommand: (name: string, command: { handler: Function }) => commands.set(name, command),
    registerMessageRenderer() {},
    exec: async () => ({ code: 0, stdout: '{"blocks":[{"block_id":"w1:p1"}]}', stderr: "" }),
    getActiveTools: () => active,
    setActiveTools: (names: string[]) => {
      active = names;
    },
    on: (name: string, handler: Function) =>
      handlers.set(name, [...(handlers.get(name) ?? []), handler]),
  };
  extension(pi as never);
  const ctx = {
    hasUI: false,
    ui: { setStatus() {}, setWidget() {}, notify() {} },
    sessionManager: { getSessionId: () => "test-session" },
    isIdle: () => true,
  };
  try {
    for (const handler of handlers.get("session_start") ?? [])
      await handler({ reason: "startup" }, ctx);
    assert.deepEqual(active, ["read"]);
    const list = tools.get("subagent_list")!;
    const check = tools.get("subagent_check")!;
    assert.ok(list.outputSchema && check.outputSchema);
    assert.ok(list.annotations?.readOnlyHint && check.annotations?.readOnlyHint);
    for (const action of ["spawn", "wait", "cancel"]) {
      assert.equal(tools.get(`subagent_${action}`)?.exposure, "model-only");
    }
    await assert.rejects(list.execute("test", {}, undefined, undefined, ctx as never), /off/);
    await commands.get("subagents")!.handler("on", ctx);
    const child = { ...fixtureRun(), status: "completed", output: "private child text" } as const;
    getManager().runs.set(child.id, child);
    const checked = await check.execute("test", { id: child.id }, undefined, undefined, ctx as never);
    const listed = await list.execute("test", {}, undefined, undefined, ctx as never);
    const expected = { id: child.id, name: child.name, status: child.status, provider: child.provider, model: child.model, startedAt: child.startedAt };
    assert.deepEqual(checked.structuredContent, expected);
    assert.deepEqual(listed.structuredContent, { runs: [expected] });
    assert.doesNotMatch(JSON.stringify(listed.structuredContent), /private child text|paneId|sessionFile/);
    assert.match(JSON.stringify(checked.content), /private child text/);
    assert.equal(child.consumed, false);

    let codemode: ToolDefinition | undefined;
    createCodemodeExtension({ models: false })({
      registerTool: (tool: ToolDefinition) => { codemode = tool; },
      appendEntry() {},
      getSettings: () => ({}),
      getAllTools: () => [],
    } as never);
    let nestedCalls = 0;
    const scriptCtx = {
      ...ctx,
      cwd: process.cwd(),
      tools: [list, check],
      sessionManager: { ...ctx.sessionManager, getBranch: () => [] },
      async executeTool(name: string, args: object, { signal }: { signal: AbortSignal }) {
        const tool = tools.get(name);
        assert.ok(tool?.outputSchema && Check(tool.parameters, args));
        const result = await tool.execute("nested", args, signal, undefined, ctx as never);
        assert.ok(Check(tool.outputSchema, result.structuredContent));
        return { toolCall: { id: `parent/${++nestedCalls}`, name, arguments: args }, result, isError: false };
      },
    };
    assert.ok(codemode);
    const script = await codemode.execute("parent", { code: `
      const { runs } = await tools.subagent_list({});
      return runs.filter(run => run.status === "completed").map(run => run.id);
    ` }, undefined, undefined, scriptCtx as never);
    assert.notEqual(script.isError, true);
    assert.match(JSON.stringify(script.content), /sa-1/);
    assert.doesNotMatch(JSON.stringify(script.content), /private child text/);
    assert.equal(nestedCalls, 1);
    await commands.get("subagents")!.handler("off", ctx);
  } finally {
    for (const handler of handlers.get("session_shutdown") ?? [])
      await handler({ reason: "quit" }, ctx);
    restore();
  }
});

test("recovers ambiguous launches across reload without leaking results into a new session", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pi-subagent-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  t.after(setTestEnv({ PI_CODING_AGENT_DIR: dir, REX_SESSION: "1", REX_BLOCK: "parent", PI_TERMINAL_BACKEND: "rex" }));
  function mount(session: string, ambiguous: boolean) {
    const handlers = new Map<string, Function>();
    const commands = new Map<string, { handler: Function }>();
    const messages: unknown[] = [];
    const ctx = {
      hasUI: false, isIdle: () => true,
      ui: { setStatus() {}, setWidget() {}, notify() {} },
      sessionManager: { getSessionId: () => session },
    };
    let active = ["read", "subagent_list"];
    extension({
      registerTool() {}, registerMessageRenderer() {},
      registerCommand: (name: string, command: { handler: Function }) => commands.set(name, command),
      on: (name: string, handler: Function) => handlers.set(name, handler),
      getActiveTools: () => active,
      setActiveTools: (names: string[]) => { active = names; },
      sendMessage: (message: unknown) => messages.push(message),
      exec: async (_cmd: string, args: string[]) => ({ code: 0, stderr: "",
        stdout: args.includes("ls") ? '{"blocks":[{"block_id":"parent"}]}' : ambiguous ? "{}" : '{"block_ids":["child"]}',
      }),
    } as never);
    return {
      emit: (name: string, reason?: string) => handlers.get(name)!({ reason }, ctx),
      enable: () => commands.get("subagents")!.handler("on", ctx),
      active: () => active, messages,
    };
  }
  const first = mount("first", true);
  await first.emit("session_start", "startup");
  await first.enable();
  const options = { ...fixtureRun(), cwd: dir, trusted: false, extensionPath: "child.ts", parentSessionId: "first" };
  const manager = getManager();
  t.after(() => { manager.reset(); manager.detach(); });
  const [run, late] = await Promise.all(Array.from({ length: 4 }, () => manager.spawn(options)));
  assert.ok(run && late);
  assert.equal(run.paneId, undefined);
  await assert.rejects(manager.spawn(options), /4 subagents/);
  await first.emit("session_shutdown", "reload");
  const reloaded = mount("first", false);
  await reloaded.emit("session_start", "reload");
  assert.ok(reloaded.active().includes("subagent_list"));
  assert.equal(manager.get(run.id)?.status, "running");
  const publish = (run: SubagentRun, output: string) => writeFile(run.resultPath, JSON.stringify({ status: "completed", output, finishedAt: Date.now() }));
  await publish(run, "result across reload");
  for (let i = 0; i < 80 && !reloaded.messages.length; i++) await delay(50);
  await reloaded.emit("agent_settled");
  await reloaded.emit("agent_settled");
  assert.equal(first.messages.length, 0);
  assert.equal(reloaded.messages.length, 1);
  assert.match(JSON.stringify(reloaded.messages), /result across reload/);
  assert.equal((await manager.spawn(options)).paneId, "child");

  await reloaded.emit("session_shutdown", "new");
  const next = mount("next", false);
  await next.emit("session_start", "new");
  await publish(late, "late result from old session");
  await next.emit("agent_settled");
  assert.deepEqual(next.active(), ["read"]);
  assert.deepEqual(next.messages, []);
  assert.deepEqual(manager.list(), []);
});
