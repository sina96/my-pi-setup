import assert from "node:assert/strict";
import test from "node:test";
import piClip from "./src/index.ts";
import { choices, cleanQuote, extractBlocks, pick } from "./src/picker.ts";

const sample = "```ts\nfirst\n```\n> old\n> zebra\n\n- list\n\n> latest\n> line\n\n```sh\nsecond\n```";

test("picker groups newest first, deduplicates history and keeps numbered source order", () => {
  const items = choices([sample, "> old\n> zebra\n\n> older"], "prompt");
  assert.deepEqual(items.map(i => i.kind), ["quote", "quote", "quote", "code", "code", "list", "response", "response", "prompt"]);
  assert.equal(items[2].age, 1);
  assert.equal(items[3].language, "sh");
  assert.equal(cleanQuote(items[0].content), "latest\nline");
  assert.equal(extractBlocks(sample)[0].content, "first");
});

function select(keys: string[]) {
  const ctx = { ui: { custom(factory: Function) {
    let result;
    const picker = factory({ requestRender() {} }, {}, { matches: (key: string, action: string) => action === "tui.select." + key }, (item: unknown) => { result = item; });
    for (const key of [...keys, "confirm"]) picker.handleInput(key);
    return result;
  } } };
  return pick(choices([sample]), ctx as never);
}

test("filter selects a non-default item by non-preview text, including encoded keys", async () => {
  for (const keys of [["zebra"], ["z", "\x1b[101;1u", "bra"], ["z", "\x1b[27;1;101~", "bra"]]) {
    assert.equal((await select([...keys, "\x01", "\x1b[1;1u"]))?.content, "old\nzebra");
  }
});

test("Tab preserves raw quote markers", async () => {
  assert.equal((await select(["\t"]))?.content, "> latest\n> line");
});

test("/clip scopes results to the latest response or five recent assistant texts and requires a TUI", async () => {
  let handler!: Function;
  piClip({ registerCommand(name: string, command: { handler: Function }) {
    assert.equal(name, "clip");
    handler = command.handler;
  } } as never);
  const branch = ["one", "two", "three", "four", "five", "", "six"].map(text => ({
    type: "message", message: { role: "assistant", content: text && "> " + text },
  }));
  branch.splice(5, 0, { type: "message", message: { role: "user", content: "> not an answer" } });
  const screens: string[][] = [];
  const notices: string[] = [];
  const ui = {
    notify(message: string) { notices.push(message); },
    custom(factory: Function) {
      const theme = { bold: (text: string) => text, fg: (_color: string, text: string) => text };
      const picker = factory({}, theme, {}, () => assert.fail("unexpected selection"));
      const lines: string[] = picker.render(100);
      screens.push(lines.slice(lines.indexOf("QUOTE") + 1, lines.indexOf("RESPONSE")).map(line => line.split(" ").at(-1)!));
      return undefined; // Cancel without copying.
    },
  };
  const ctx = { mode: "tui", ui, sessionManager: { getBranch: () => branch } };
  await handler("", ctx);
  await handler("recent", ctx);
  await handler("recent", { ...ctx, mode: "print" });
  assert.deepEqual(screens, [["six"], ["six", "five", "four", "three", "two"]]);
  assert.match(notices[0], /requires interactive mode/);
});
