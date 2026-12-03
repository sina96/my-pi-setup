import assert from "node:assert/strict";
import test from "node:test";
import { createCodemodeExtension, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { Check } from "typebox/value";
import { stubRexOnPath } from "../_shared/test-fixtures.ts";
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
  const previous = {
    session: process.env.REX_SESSION,
    pane: process.env.REX_BLOCK,
  };
  delete process.env.REX_SESSION;
  delete process.env.REX_BLOCK;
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
    if (previous.session == null) delete process.env.REX_SESSION;
    else process.env.REX_SESSION = previous.session;
    if (previous.pane == null) delete process.env.REX_BLOCK;
    else process.env.REX_BLOCK = previous.pane;
  }
});

test("keeps controls direct and exposes metadata-only Codemode status when enabled", async () => {
  const previous = {
    session: process.env.REX_SESSION,
    pane: process.env.REX_BLOCK,
  };
  process.env.REX_SESSION = "1";
  process.env.REX_BLOCK = "w1:p1";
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
    if (previous.session == null) delete process.env.REX_SESSION;
    else process.env.REX_SESSION = previous.session;
    if (previous.pane == null) delete process.env.REX_BLOCK;
    else process.env.REX_BLOCK = previous.pane;
  }
});
