#!/usr/bin/env node

// Vendored from mitsuhiko/agent-stuff at commit
// d265b8ef32f896d3ef3bc6a45bd7b8e0d02150e0 (Apache-2.0).

import { readFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { selectModel, supportsDynamicSearch } from "./model-selection.mjs";

function parseArgs(argv) {
	const out = {
		provider: undefined,
		model: undefined,
		purpose: "general research support",
		timeoutMs: 120000,
		temperature: undefined,
		topP: undefined,
		json: false,
		help: false,
		query: "",
	};

	const positional = [];
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--help" || arg === "-h") {
			out.help = true;
			continue;
		}
		if (arg === "--") {
			positional.push(...argv.slice(i + 1));
			break;
		}
		if (arg === "--mode") {
			out.mode = argv[++i] || "";
			continue;
		}
		if (arg === "--max-sources") {
			out.maxSources = Number(argv[++i]);
			if (!Number.isInteger(out.maxSources) || out.maxSources < 1 || out.maxSources > 20) throw new Error("Expected 1–20 sources");
			continue;
		}
		if (arg === "--json") {
			out.json = true;
			continue;
		}
		if (arg === "--provider") {
			out.provider = argv[++i];
			continue;
		}
		if (arg.startsWith("--provider=")) {
			out.provider = arg.slice("--provider=".length);
			continue;
		}
		if (arg === "--model") {
			out.model = argv[++i];
			continue;
		}
		if (arg.startsWith("--model=")) {
			out.model = arg.slice("--model=".length);
			continue;
		}
		if (arg === "--purpose") {
			out.purpose = argv[++i] || out.purpose;
			continue;
		}
		if (arg.startsWith("--purpose=")) {
			out.purpose = arg.slice("--purpose=".length) || out.purpose;
			continue;
		}
		if (arg === "--timeout") {
			out.timeoutMs = Math.max(1000, Number(argv[++i] || out.timeoutMs));
			continue;
		}
		if (arg.startsWith("--timeout=")) {
			out.timeoutMs = Math.max(1000, Number(arg.slice("--timeout=".length) || out.timeoutMs));
			continue;
		}
		if (arg === "--temperature") {
			out.temperature = Number(argv[++i]);
			continue;
		}
		if (arg.startsWith("--temperature=")) {
			out.temperature = Number(arg.slice("--temperature=".length));
			continue;
		}
		if (arg === "--top-p") {
			out.topP = Number(argv[++i]);
			continue;
		}
		if (arg.startsWith("--top-p=")) {
			out.topP = Number(arg.slice("--top-p=".length));
			continue;
		}
		positional.push(arg);
	}

	out.query = positional.join(" ").trim();
	return out;
}

function usage() {
	return `Usage:
  node search.mjs "<query>" [--purpose "<why>"] [--provider openai-codex|openai|anthropic] [--model <id>] [--mode auto|fast|current|deep] [--max-sources 1-20] [--json]

Examples:
  node search.mjs "latest python release" --purpose "update dependency notes"
  node search.mjs "HTTP/3 browser support 2026" --provider openai-codex
  node search.mjs "vite 7 breaking changes" --json
  node search.mjs "Go 1.24 features" --temperature 0.3 --top-p 0.9`;
}

function readJson(path, fallback = {}) {
	try { return JSON.parse(readFileSync(path, "utf8")); } catch { return fallback; }
}

function decodeJwtAccountId(jwt) {
	if (!jwt || typeof jwt !== "string") return undefined;
	try {
		const parts = jwt.split(".");
		if (parts.length !== 3) return undefined;
		const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
		return payload?.["https://api.openai.com/auth"]?.chatgpt_account_id;
	} catch {
		return undefined;
	}
}

async function loadPiSdk() {
	const cli = spawnSync(process.platform === "win32" ? "where" : "which", ["pi"], { encoding: "utf8" }).stdout?.trim().split(/\r?\n/)[0];
	const roots = [process.env.PI_MANAGED_INSTALL_ROOT, join(homedir(), ".pi", "agent", "install")];
	const candidates = [];
	if (process.env.PI_SDK_MODULE_PATH) candidates.push(resolve(process.env.PI_SDK_MODULE_PATH));
	let realCli;
	try { if (cli) realCli = realpathSync(cli); } catch { /* optional CLI discovery */ }
	if (realCli) roots.push(join(dirname(realCli), "..", "install"));
	for (const root of new Set(roots.filter(Boolean))) {
		try {
			const release = readFileSync(join(root, "current-version"), "utf8").trim();
			if (/^\d+\.\d+\.\d+[\w.+-]*$/.test(release)) {
				candidates.push(join(root, "releases", release, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "index.js"));
			}
		} catch { /* not a managed install */ }
	}
	if (realCli) candidates.push(join(dirname(realCli), "index.js"));
	for (const entry of [...new Set(candidates)].map((path) => pathToFileURL(resolve(path)).href).concat("@earendil-works/pi-coding-agent")) {
		try {
			const sdk = await import(entry);
			if (sdk.ModelRuntime && sdk.getAgentDir) return sdk;
		} catch { /* try next installation */ }
	}
	throw new Error("Could not load the Pi 1.8 SDK. Set PI_SDK_MODULE_PATH to pi-coding-agent/dist/index.js.");
}

function buildUserPrompt(query, purpose) {
	return `Search the internet for: ${query}\n\nPurpose: ${purpose}\n\nReturn a concise research summary with:\n- 3 to 7 key findings\n- for every finding: title, why it matters for this purpose, and a full canonical URL (https://...)\n- if multiple sources disagree, call that out\n- finish with a short recommendation on which source(s) to trust first.`;
}

function buildSystemPrompt() {
	return "You are a fast web research assistant. Always produce practical summaries and include full source URLs (no shortened links).";
}

function resolveCodexUrl(baseUrl = "https://chatgpt.com/backend-api") {
	const normalized = String(baseUrl || "https://chatgpt.com/backend-api").replace(/\/+$/, "");
	if (normalized.endsWith("/codex/responses")) return normalized;
	if (normalized.endsWith("/codex")) return `${normalized}/responses`;
	return `${normalized}/codex/responses`;
}

function extractEventData(chunk) {
	const payload = chunk
		.split(/\r?\n/)
		.filter((line) => line.startsWith("data:"))
		.map((line) => line.slice(5).trim())
		.join("\n")
		.trim();
	if (!payload || payload === "[DONE]") return null;
	return payload;
}

function mergeHeaders(...layers) {
	const headers = new Headers();
	for (const layer of layers) {
		for (const [name, value] of Object.entries(layer ?? {})) {
			if (value === null) headers.delete(name);
			else if (value !== undefined) headers.set(name, value);
		}
	}
	return headers;
}

function bearerToken(headers) {
	return /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "")?.[1];
}

function sourcesFor(text, citations) {
	const sources = new Map();
	function add(value, title, providerCited) {
		if (typeof value !== "string" || !URL.canParse(value)) return;
		const url = new URL(value);
		if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
		// Deduplicate before applying maxSources. Keep fragments and functional query parameters.
		for (const key of [...url.searchParams.keys()]) {
			if (/^utm_/i.test(key)) url.searchParams.delete(key);
		}
		if (!sources.has(url.href)) sources.set(url.href, {
			url: url.href, title: typeof title === "string" && title ? title : url.hostname, providerCited,
		});
	}
	for (const c of citations) add(c?.url, c?.title, true);
	for (const [url] of text.matchAll(/https?:\/\/[^\s<>"\]]+/g)) add(url.replace(/[.,;:!?)]+$/, ""), undefined, false);
	return [...sources.values()];
}

async function runOpenAISearch({ provider, model, apiKey, headerLayers, query, purpose, timeoutMs, baseUrl, temperature, topP }) {
	const codex = provider === "openai-codex";
	const tokenAccountId = decodeJwtAccountId(apiKey);
	const headers = mergeHeaders({
		...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
		...(codex && tokenAccountId ? { "chatgpt-account-id": tokenAccountId } : {}),
		"content-type": "application/json",
		accept: "text/event-stream",
		"OpenAI-Beta": "responses=experimental",
		...(codex ? { originator: "pi-native-web-search-skill" } : {}),
	}, ...headerLayers);
	const token = bearerToken(headers);
	if (!apiKey && !token) throw new Error(`No usable credentials for ${provider}`);
	if (codex && !headers.has("chatgpt-account-id")) {
		throw new Error("Could not determine ChatGPT account ID for openai-codex token.");
	}

	const endpoint = codex ? resolveCodexUrl(baseUrl) : `${(baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "").replace(/\/responses$/, "")}/responses`;
	// Match Pi's direct OpenAI route: non-sk credentials are ChatGPT access tokens.
	const chatGPTSignIn = provider === "openai" && endpoint === "https://api.openai.com/v1/responses" && token && !token.startsWith("sk-");
	const body = {
		model,
		store: false,
		stream: true,
		instructions: buildSystemPrompt(),
		input: [{ role: "user", content: buildUserPrompt(query, purpose) }],
		tools: [{ type: "web_search" }],
		tool_choice: "required",
		...(!chatGPTSignIn && Number.isFinite(temperature) ? { temperature } : {}),
		...(Number.isFinite(topP) ? { top_p: topP } : {}),
	};

	const signal = AbortSignal.timeout(timeoutMs);

	const res = await fetch(endpoint, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
		signal,
	});

	if (!res.ok) {
		const detail = await res.text();
		throw new Error(`Codex request failed (${res.status}): ${detail}`);
	}
	if (!res.body) {
		throw new Error("Codex response had no body");
	}

	const decoder = new TextDecoder();
	let buffer = "";
	let text = "";
	let fallbackText = "";
	let searched = false;
	const citations = [];
	let completed = false;

	stream: for await (const value of res.body) {
		buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");

		let idx = buffer.indexOf("\n\n");
		while (idx !== -1) {
			const chunk = buffer.slice(0, idx);
			buffer = buffer.slice(idx + 2);
			idx = buffer.indexOf("\n\n");

			const data = extractEventData(chunk);
			if (!data) continue;

			let event;
			try {
				event = JSON.parse(data);
			} catch {
				continue;
			}

			if (event.type === "response.web_search_call.completed" || event.item?.type === "web_search_call" && event.item.status === "completed") searched = true;

			if (event.type === "response.output_text.annotation.added") citations.push(event.annotation);
			for (const item of event.response?.output ?? [event.item]) {
				if (item?.type === "web_search_call" && item.status === "completed") searched = true;
				for (const part of item?.content ?? []) {
					if (Array.isArray(part.annotations)) citations.push(...part.annotations);
				}
			}

			if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
				text += event.delta;
			}

			if (event.type === "response.output_item.done" && event.item?.type === "message") {
				const parts = Array.isArray(event.item?.content) ? event.item.content : [];
				const full = parts
					.filter((p) => p.type === "output_text" && typeof p.text === "string")
					.map((p) => p.text)
					.join("\n");
				if (full) fallbackText = full;
			}

			if (event.type === "error") {
				throw new Error(event.message || "Codex stream failed");
			}

			if (event.type === "response.failed") {
				throw new Error(event.response?.error?.message || "OpenAI response failed");
			}
			if (event.type === "response.incomplete") throw new Error("OpenAI response was incomplete");
			if (event.type === "response.completed" || (codex && event.type === "response.done")) {
				const status = event.response?.status;
				if ((status ?? (event.type === "response.completed" ? "completed" : undefined)) !== "completed") {
					throw new Error("OpenAI response was incomplete");
				}
				completed = true;
				break stream;
			}
		}
	}

	if (!completed) throw new Error("OpenAI stream ended without a completed response");
	if (!searched) throw new Error("The provider returned no completed web search.");
	const finalText = (text || fallbackText || "").trim();
	if (!finalText) {
		throw new Error("Codex returned an empty response");
	}
	return { text: finalText, sources: sourcesFor(finalText, citations) };
}

function buildAnthropicHeaders(apiKey, authorizationToken) {
	const oauthToken = (apiKey ?? authorizationToken)?.includes("sk-ant-oat");
	if (oauthToken) {
		return {
			...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
			"anthropic-version": "2023-06-01",
			"anthropic-beta": "claude-code-20250219,oauth-2025-04-20,web-search-2025-03-05",
			"content-type": "application/json",
			accept: "application/json",
			"x-app": "cli",
			"user-agent": "claude-cli/1.0.72 (external, cli)",
		};
	}
	return {
		...(apiKey ? { "x-api-key": apiKey } : {}),
		"anthropic-version": "2023-06-01",
		"anthropic-beta": "web-search-2025-03-05",
		"content-type": "application/json",
		accept: "application/json",
	};
}

async function runAnthropicSearch({ model, provider, apiKey, headerLayers, baseUrl, query, purpose, timeoutMs, temperature, topP }) {
	const token = bearerToken(mergeHeaders(...headerLayers));
	const headers = mergeHeaders(buildAnthropicHeaders(apiKey, token), ...headerLayers);
	if (!headers.get("x-api-key") && !bearerToken(headers)) throw new Error(`No usable credentials for ${provider}`);
	const body = {
		model,
		max_tokens: 1800,
		...(Number.isFinite(temperature) ? { temperature } : {}),
		...(Number.isFinite(topP) ? { top_p: topP } : {}),
		system: buildSystemPrompt(),
		tools: [{ type: supportsDynamicSearch(model) ? "web_search_20260318" : "web_search_20250305", name: "web_search", max_uses: 5 }],
		messages: [{ role: "user", content: buildUserPrompt(query, purpose) }],
	};

	const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;

	const res = await fetch(`${(baseUrl || "https://api.anthropic.com").replace(/\/+$/, "").replace(/\/v1$/, "")}/v1/messages`, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
		signal,
	});

	const payload = await res.text();
	if (!res.ok) {
		throw new Error(`Anthropic request failed (${res.status}): ${payload}`);
	}

	let parsed;
	try {
		parsed = JSON.parse(payload);
	} catch {
		throw new Error("Anthropic returned non-JSON response");
	}

	if (["pause_turn", "max_tokens", "refusal"].includes(parsed.stop_reason)) throw new Error(`Anthropic response was incomplete (${parsed.stop_reason})`);
	if (!(parsed.content || []).some((item) => item.type === "web_search_tool_result" && Array.isArray(item.content))) {
		throw new Error("Anthropic returned no successful web search.");
	}
	const text = (parsed.content || [])
		.filter((item) => item.type === "text" && typeof item.text === "string")
		.map((item) => item.text)
		.join("\n\n")
		.trim();

	if (!text) {
		throw new Error("Anthropic returned no text content");
	}

	const citations = parsed.content.flatMap(item => item.type === "text" ? item.citations ?? [] : []);
	return { text, sources: sourcesFor(text, citations) };
}

async function main() {
	const start = Date.now();
	const args = parseArgs(process.argv.slice(2));
	if (args.help || !args.query) {
		console.error(usage());
		process.exit(args.help ? 0 : 1);
	}

	const { getAgentDir, ModelRuntime } = await loadPiSdk();
	const agentDir = getAgentDir();
	const settings = readJson(join(agentDir, "settings.json"));
	const runtime = await ModelRuntime.create({
		authPath: join(agentDir, "auth.json"),
		modelsPath: join(agentDir, "models.json"),
		modelsStorePath: join(agentDir, "models-store.json"),
		allowModelNetwork: false,
	});
	const current = process.env.PI_PROVIDER && process.env.PI_MODEL
		? { provider: process.env.PI_PROVIDER, id: process.env.PI_MODEL }
		: { provider: settings.defaultProvider, id: settings.defaultModel };
	const candidates = runtime.getModels().filter((model) => runtime.hasConfiguredAuth(model.provider));
	const model = selectModel(candidates, current, args);
	let resolved;
	try {
		resolved = await runtime.getAuth(model, { signal: AbortSignal.timeout(args.timeoutMs) });
	} finally {
		await runtime.settleCredentialWrites();
	}
	if (!resolved?.auth) throw new Error(`No usable credentials for ${model.provider}`);
	const provider = model.provider;
	const search = provider === "anthropic" ? runAnthropicSearch : runOpenAISearch;
	const { text, sources } = await search({
		...args,
		provider,
		model: model.id,
		apiKey: resolved.auth.apiKey,
		headerLayers: [model.headers, resolved.auth.headers],
		baseUrl: resolved.auth.baseUrl ?? model.baseUrl,
	});

	if (args.json) {
		console.log(
			JSON.stringify(
				{
					provider,
					model: model.id,
					query: args.query,
					purpose: args.purpose,
					result: text,
					sources: sources.slice(0, args.maxSources ?? 10),
					durationMs: Date.now() - start,
				},
				null,
				2,
			),
		);
		return;
	}

	console.log(`Provider: ${provider}`);
	console.log(`Model: ${model.id}`);
	console.log("");
	console.log(text);
}

main().catch((err) => {
	console.error(`Error: ${err?.message || err}`);
	process.exit(1);
});
