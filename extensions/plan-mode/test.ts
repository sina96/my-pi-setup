import assert from "node:assert/strict";
import test from "node:test";
import planMode, { isSafeBash } from "./src/index.ts";

test("plan completion is kept out of nested codemode execution", () => {
  let registered: any;
  planMode({
    registerTool(tool: any) { registered = tool; },
    on() {},
    registerCommand() {},
    registerShortcut() {},
    registerFlag() {},
    appendEntry() {},
    events: { emit() {} },
  } as never);
  assert.equal(registered.exposure, "model-only");
});

function planHarness() {
  const handlers = new Map<string, Function>();
  const commands = new Map<string, { handler: Function }>();
  const notices: string[] = [];
  const branch: Array<{ type: string; customType: string; data: unknown }> = [];
  planMode({
    registerTool() {},
    on(name: string, handler: Function) { handlers.set(name, handler); },
    registerCommand(name: string, command: { handler: Function }) { commands.set(name, command); },
    registerShortcut() {},
    registerFlag() {},
    appendEntry(customType: string, data: unknown) { branch.push({ type: "custom", customType, data }); },
    events: { emit() {} },
  } as never);
  const ctx = { hasUI: false, ui: { notify: (message: string) => notices.push(message) }, sessionManager: { getBranch: () => branch } };
  const command = (args: string) => commands.get("plan")!.handler(args, ctx);
  return { handlers, command, branch, ctx, notices };
}

test("PLAN allows web_fetch but blocks writes through tool_call", async () => {
  const { handlers, command, ctx } = planHarness();
  await command("on");
  const call = handlers.get("tool_call")!;
  assert.equal(await call({ toolName: "web_fetch", input: { url: "https://example.com" } }, ctx), undefined);
  assert.equal((await call({ toolName: "write", input: {} }, ctx)).block, true);
});

test("grilling turns cannot be executed as captured plans", async () => {
  const { handlers, command, branch, ctx, notices } = planHarness();
  const message = (text: string, stopReason = "stop") => ({ role: "assistant", stopReason, content: [{ type: "text", text }] });
  const finish = (...messages: ReturnType<typeof message>[]) => handlers.get("agent_end")!({ messages }, ctx);
  await command("on");
  assert.match(handlers.get("before_agent_start")!({ systemPrompt: "" }).systemPrompt, /draft-spec.*grilling/s);
  const draft = message("## Plan\n1. Change the API");
  for (const messages of [
    [message("Should we change the API?\n\n```md\n## Plan\nExample only\n```")],
    [message("## Plan\n\n## Questions\nWhich clients?")],
    [draft, message("Partial answer", "aborted")],
    [draft, message("Request failed", "error")],
  ]) {
    finish(...messages);
    await command("execute");
    assert.match(notices.at(-1)!, /No captured plan/);
  }
  finish(draft);
  assert.deepEqual(branch.at(-1)?.data, { mode: "plan", plan: draft.content[0]!.text });
  finish(message("Which clients need backward compatibility?"));
  assert.deepEqual(branch.at(-1)?.data, { mode: "plan", plan: "" });
  const invalidated = branch.slice();
  finish(draft);
  branch.splice(0, branch.length, ...invalidated);
  handlers.get("session_start")!({ reason: "reload" }, ctx);
  await command("execute");
  assert.match(notices.at(-1)!, /No captured plan/);
  finish(message("Rationale\n\n## Plan\n1. Preserve the old API and validate both versions\n\n## Questions\nWhich clients?"));
  await command("execute");
  assert.match(notices.at(-1)!, /Execute mode active/);
  const prompt = handlers.get("before_agent_start")!({ systemPrompt: "" }).systemPrompt;
  assert.match(prompt, /<approved_plan>\n## Plan\n1\. Preserve/);
  assert.doesNotMatch(prompt, /## Questions/);
});

test("allows read-only Git inspection and rejects write-capable output options", () => {
  assert.equal(isSafeBash("git status --short"), true);
  assert.equal(isSafeBash("git diff --stat"), true);
  assert.equal(isSafeBash("git show HEAD"), true);
  assert.equal(isSafeBash("git log --oneline | head"), true);

  assert.equal(isSafeBash("git diff --output plan.diff"), false);
  assert.equal(isSafeBash("git show --output=commit.txt HEAD"), false);
  assert.equal(isSafeBash("git log -o log.txt"), false);
  assert.equal(isSafeBash("git diff --ext-diff"), false);
  assert.equal(isSafeBash("git show --textconv HEAD:file"), false);
});
