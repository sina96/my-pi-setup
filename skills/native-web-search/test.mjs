import assert from "node:assert/strict";
import test from "node:test";
import { selectModel } from "./model-selection.mjs";

const codex = (id) => ({ id, provider: "openai-codex", api: "openai-codex-responses" });
const current = { id: "claude-sonnet-5", provider: "anthropic", api: "anthropic-messages" };

test("chooses newest Luna numerically, not the current model or a decision model", () => {
	const models = [codex("gpt-6.2-luna"), current, codex("gpt-8-luna-decision"), codex("gpt-6.10-luna")];
	assert.equal(selectModel(models, current).id, "gpt-6.10-luna");
});

test("prefers a rolling alias within the same version", () => {
	assert.equal(selectModel([codex("gpt-6-luna-2026-12-01"), codex("gpt-6-luna")], current).id, "gpt-6-luna");
});

test("uses the exact supported current model as fallback without guessing a mini", () => {
	assert.equal(selectModel([codex("gpt-5.4-mini"), current], current), current);
	assert.throws(() => selectModel([codex("gpt-5.4-mini")], current), /current model does not support/);
});

test("honors explicit provider and model without passing an unrelated model ID", () => {
	const luna = codex("gpt-6-luna"), old = codex("gpt-5.6-luna");
	assert.equal(selectModel([current, luna, old], current, { provider: "anthropic" }), current);
	assert.equal(selectModel([current, luna, old], current, { model: old.id }), old);
	assert.throws(() => selectModel([current, luna], current, { provider: "anthropic", model: luna.id }), /No authenticated/);
});
