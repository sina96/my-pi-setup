import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { selectModel, supportsDynamicSearch } from "./model-selection.mjs";

const codex = (id) => ({ id, provider: "openai-codex", api: "openai-codex-responses" });
const current = { id: "claude-sonnet-5", provider: "anthropic", api: "anthropic-messages" };

test("search modes respect capabilities, provider selection and model tiers", () => {
	const luna = codex("gpt-6-luna");
	const strong = codex("gpt-6.3-astra");
	const models = [luna, strong, current];
	assert.equal(selectModel(models, current, { mode: "current" }), current);
	assert.equal(selectModel(models, current, { mode: "deep" }), strong);
	assert.equal(selectModel(models, current, { mode: "fast" }), luna);
	assert.equal(selectModel([{ ...luna, capabilities: { server_tools: { web_search: { supported: false } } } }, current], current), current);
	assert.equal(supportsDynamicSearch("claude-sonnet-4-6"), true);
	assert.equal(supportsDynamicSearch("claude-opus-5-6"), true);
	assert.equal(supportsDynamicSearch("claude-opus-4-5"), false);
});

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

test("explicit provider selection can use a non-Luna model other than the active model", () => {
	const mini = codex("gpt-5.4-mini");
	assert.equal(selectModel([current, mini], current, { provider: "openai-codex" }), mini);
});

const run = promisify(execFile);
const cli = fileURLToPath(new URL("./search.mjs", import.meta.url));
const brief = "A fixture brief with https://example.com/source";
const anthropicResponse = (stop_reason = "end_turn") => JSON.stringify({
	stop_reason,
	content: [{ type: "web_search_tool_result", content: [{ url: "https://example.com/source" }] }, { type: "text", text: brief, citations: [{ title: "Source", url: "https://example.com/source" }] }],
});
const stream = (...events) => [
	{ type: "response.web_search_call.completed" },
	{ type: "response.output_text.delta", delta: brief },
	{ type: "response.output_text.annotation.added", annotation: { type: "url_citation", title: "Doc", url: "https://example.com/doc" } },
	...events,
].map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join("");

async function invoke(t, { provider = "anthropic", auth, body, modelHeaders, authTimeout = false }) {
	const dir = await mkdtemp(join(tmpdir(), "pi-native-search-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const stub = join(dir, "sdk.mjs");
	const requestPath = join(dir, "request.json");
	const credentialsPath = join(dir, "settled");
	const api = { anthropic: "anthropic-messages", openai: "openai-responses", "openai-codex": "openai-codex-responses" }[provider];
	await writeFile(stub, `
		import { writeFile } from "node:fs/promises";
		import { setTimeout as delay } from "node:timers/promises";
		export const getAgentDir = () => ${JSON.stringify(dir)};
		export const ModelRuntime = { async create() { return {
			getModels: () => [${JSON.stringify({ id: "fixture", provider, api, headers: modelHeaders })}],
			hasConfiguredAuth: () => true,
			async getAuth(_model, { signal }) {
				if (${authTimeout}) await delay(5000, undefined, { signal });
				return { auth: ${JSON.stringify(auth)} };
			},
			async settleCredentialWrites() {
				await delay(15);
				await writeFile(${JSON.stringify(credentialsPath)}, "settled");
			},
		}; } };
		globalThis.fetch = async (url, request) => {
			await writeFile(${JSON.stringify(requestPath)}, JSON.stringify({ url, headers: Object.fromEntries(new Headers(request.headers)), body: JSON.parse(request.body) }));
			return new Response(${JSON.stringify(body)});
		};
	`);
	const result = await run(process.execPath, [cli, "fixture query", "--provider", provider, "--json", "--temperature", "0.4", "--timeout", "1000"], {
		env: { ...process.env, PI_SDK_MODULE_PATH: stub }, timeout: 5000,
	}).catch((error) => error);
	assert.equal(await readFile(credentialsPath, "utf8"), "settled");
	const request = await readFile(requestPath, "utf8").then(JSON.parse, (error) => {
		if (error.code !== "ENOENT") throw error;
	});
	return { result, request };
}

test("CLI accepts Anthropic bearer-only auth and merges header overrides and removals", async (t) => {
	const { result, request } = await invoke(t, {
		auth: { headers: { Authorization: "Bearer fixture-token", "ANTHROPIC-BETA": "replacement", "X-Extra": null } },
		modelHeaders: { authorization: "Bearer old-token", "Anthropic-Beta": "model-beta", "x-extra": "remove me" },
		body: anthropicResponse(),
	});
	assert.ifError(result.code);
	assert.equal(JSON.parse(result.stdout).result, brief);
	assert.deepEqual(JSON.parse(result.stdout).sources, [{ title: "Source", url: "https://example.com/source", providerCited: true }]);
	assert.equal(request.headers.authorization, "Bearer fixture-token");
	assert.equal(request.headers["anthropic-beta"], "replacement");
	assert.equal(request.headers["x-api-key"], undefined);
	assert.equal(request.headers["x-extra"], undefined);
	assert.equal(request.body.temperature, 0.4);
});

test("Anthropic CLI rejects missing credentials without sending a request", async (t) => {
	const { result, request } = await invoke(t, { auth: { headers: { Authorization: null } } });
	assert.equal(result.code, 1);
	assert.match(result.stderr, /No usable credentials for anthropic/);
	assert.equal(request, undefined);
});

test("CLI settles queued credential writes even when auth times out", async (t) => {
	const { result, request } = await invoke(t, { authTimeout: true });
	assert.equal(result.code, 1);
	assert.match(result.stderr, /aborted/);
	assert.equal(request, undefined);
});

test("CLI rejects an Anthropic turn that paused after searching", async (t) => {
	const { result } = await invoke(t, { auth: { apiKey: "fixture-key" }, body: anthropicResponse("pause_turn") });
	assert.equal(result.code, 1);
	assert.match(result.stderr, /incomplete.*pause_turn/);
	assert.equal(result.stdout, "");
});

test("deduplicates tracked links while retaining citations and distinct page parameters", async (t) => {
	const { result } = await invoke(t, {
		provider: "openai", auth: { apiKey: "sk-fixture" },
		body: stream(...["?utm_source=openai", "?page=2&UTM_MEDIUM=chat", "?page=2"].map(suffix => ({
			type: "response.output_text.annotation.added",
			annotation: { type: "url_citation", title: "Source", url: "https://example.com/source" + suffix },
		})), { type: "response.completed", response: { status: "completed" } }),
	});
	assert.ifError(result.code);
	assert.deepEqual(JSON.parse(result.stdout).sources.map(s => [s.url, s.providerCited]), [
		["https://example.com/doc", true], ["https://example.com/source", true], ["https://example.com/source?page=2", true],
	]);
});

test("OpenAI omits temperature for ChatGPT sign-in but preserves it for API keys", async (t) => {
	for (const [apiKey, temperature] of [["fixture-oauth", undefined], ["sk-fixture", 0.4]]) {
		const { result, request } = await invoke(t, {
			provider: "openai",
			auth: { apiKey, headers: { Authorization: `Bearer ${apiKey}`, "openai-beta": null } },
			modelHeaders: { "OpenAI-BETA": "model-beta" },
			body: stream({ type: "response.completed", response: { status: "completed" } }),
		});
		assert.ifError(result.code);
		assert.equal(JSON.parse(result.stdout).result, brief);
		assert.deepEqual(JSON.parse(result.stdout).sources.map(s => s.providerCited), [true, false]);
		assert.equal(request.headers.authorization, `Bearer ${apiKey}`);
		assert.equal(request.headers["openai-beta"], undefined);
		assert.equal(request.body.temperature, temperature);
	}
});

test("OpenAI and Codex CLI require both a successful search and response completion", async (t) => {
	for (const provider of ["openai", "openai-codex"]) {
		const auth = { apiKey: "sk-fixture", headers: { "ChatGPT-Account-ID": "fixture-account" } };
		for (const [body, error] of [
			[stream({ type: "response.incomplete" }), /response was incomplete/],
			[stream() + "data: [DONE]\n\n", /ended without a completed response/],
			[stream({ type: provider === "openai-codex" ? "response.done" : "response.completed", response: { status: "incomplete" } }), /response was incomplete/],
		]) {
			const { result } = await invoke(t, { provider, auth, body });
			assert.equal(result.code, 1);
			assert.match(result.stderr, error);
			assert.equal(result.stdout, "");
		}
	}
	const { result } = await invoke(t, {
		provider: "openai-codex", auth: { apiKey: "fixture-token", headers: { "ChatGPT-Account-ID": "fixture-account" } },
		body: stream({ type: "response.done", response: { status: "completed" } }),
	});
	assert.ifError(result.code);
	assert.equal(JSON.parse(result.stdout).result, brief);
});
