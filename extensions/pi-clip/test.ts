import assert from "node:assert/strict";
import test from "node:test";
import { choices, cleanQuote, extractBlocks, pick } from "./src/picker.ts";

const sample = "```ts\nfirst\n```\n> old\n\n- list\n\n> latest\n> line\n\n```sh\nsecond\n```";

test("picker groups newest first, deduplicates history and keeps numbered source order", () => {
  const items = choices([sample, "> old\n\n> older"], "prompt");
  assert.deepEqual(items.map(i => i.kind), ["quote", "quote", "quote", "code", "code", "list", "response", "response", "prompt"]);
  assert.equal(items[2].age, 1);
  assert.equal(items[3].language, "sh");
  assert.equal(cleanQuote(items[0].content), "latest\nline");
  assert.equal(extractBlocks(sample)[0].content, "first");
});

test("filter matches non-preview text, Tab preserves quote markers", async () => {
  const ctx = { ui: { custom(factory: Function) {
    let result;
    const picker = factory({ requestRender() {} }, {}, { matches: (key: string, action: string) => action === 'tui.select.' + key }, (item: unknown) => { result = item; });
    for (const key of ["line", "\t", "confirm"]) picker.handleInput(key);
    return result;
  } } };
  assert.equal((await pick(choices([sample]), ctx as never))?.content, "> latest\n> line");
});
