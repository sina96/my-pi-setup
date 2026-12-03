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

test("grilling turns cannot be executed as captured plans", async () => {
  const handlers = new Map<string, Function>();
  const commands = new Map<string, { handler: Function }>();
  const notices: string[] = [];
  planMode({
    registerTool() {},
    on(name: string, handler: Function) { handlers.set(name, handler); },
    registerCommand(name: string, command: { handler: Function }) { commands.set(name, command); },
    registerShortcut() {},
    registerFlag() {},
    appendEntry() {},
    events: { emit() {} },
  } as never);
  const ctx = { hasUI: false, ui: { notify: (message: string) => notices.push(message) } };
  const command = (args: string) => commands.get("plan")!.handler(args, ctx);
  const finish = (text: string, stopReason = "stop") => handlers.get("agent_end")!({
    messages: [{ role: "assistant", stopReason, content: [{ type: "text", text }] }],
  }, ctx);
  await command("on");
  assert.match(handlers.get("before_agent_start")!({ systemPrompt: "" }).systemPrompt, /draft-spec.*grilling/s);
  finish("Should we change the API?\n\n```md\n## Plan\nExample only\n```");
  await command("execute");
  assert.match(notices.at(-1)!, /No captured plan/);
  finish("## Plan\n1. Change the API", "aborted");
  await command("execute");
  assert.match(notices.at(-1)!, /No captured plan/);
  finish("## Plan\n1. Change the API");
  finish("Which clients need backward compatibility?");
  await command("execute");
  assert.match(notices.at(-1)!, /No captured plan/);
  finish("Rationale\n\n## Plan\n1. Preserve the old API and validate both versions");
  await command("execute");
  assert.match(notices.at(-1)!, /Execute mode active/);
  assert.match(handlers.get("before_agent_start")!({ systemPrompt: "" }).systemPrompt, /<approved_plan>\n## Plan\n1\. Preserve/);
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
