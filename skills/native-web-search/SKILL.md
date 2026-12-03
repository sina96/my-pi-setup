---
name: native-web-search
description: Trigger fast, source-linked internet research through provider-native web search using the latest available Luna or the current supported model. Use for quick current-information research, source discovery, comparisons, release research, and facts that may have changed.
license: Apache-2.0
compatibility: Requires Node.js, Pi 1.8+, an authenticated OpenAI Codex, OpenAI Responses, or Anthropic model, and network access.
---

# Native Web Search

Ask the provider to search the web and return a brief with full source URLs.

Vendored from [`mitsuhiko/agent-stuff`](https://github.com/mitsuhiko/agent-stuff/tree/d265b8ef32f896d3ef3bc6a45bd7b8e0d02150e0/skills/native-web-search) at commit `d265b8ef32f896d3ef3bc6a45bd7b8e0d02150e0`, under Apache-2.0. The helper uses Pi's catalog and credentials. It picks the newest authenticated chat Luna, then falls back to the active model if it supports native search here. When no active model is available, it checks the saved default for fallback.

## When to use it

Use this skill for:

- a quick standalone research brief
- current releases, compatibility, pricing, policies, or availability
- discovering primary documentation and authoritative sources
- comparisons where a concise summary is more useful than raw results
- keeping exploratory web research out of the main model's context

Prefer direct source retrieval for a known small GitHub file. Use the `summarize` skill when a specific page or document needs deep inspection. When the main agent should search repeatedly, choose sources, and fetch pages itself, use the separately documented [`@juicesharp/rpiv-web-tools`](../../docs/use-when-needed-extensions/rpiv-web-tools.md) extension.

## Run the script

Resolve `search.mjs` relative to this `SKILL.md`; do not assume the current working directory is the skill directory.

```bash
node search.mjs "<what to search>" --purpose "<why you need it>"
```

Examples:

```bash
node search.mjs "latest Python release" --purpose "update dependency notes"
node search.mjs "Vite 7 breaking changes" --purpose "prepare a migration checklist"
```

Optional flags:

- `--provider openai-codex|openai|anthropic` — restrict model selection to this provider
- `--model <model-id>` — select an exact authenticated model; combine with `--provider` to disambiguate
- `--timeout <ms>` — separate limits for credential lookup and the search request (including the response body). Together they can take about twice this value, plus setup and credential-write cleanup.
- `--temperature <0.0-2.0>` — override model temperature (Anthropic defaults to 0; omitted for OpenAI's Sign in with ChatGPT route)
- `--top-p <0.0-1.0>` — override nucleus sampling probability
- `--json`

## Compose with codemode

When codemode is active, first check `searchTools()` if you need an installed search or fetch tool. A tool such as `web_search` may be a better fit for iterative searches; it does not guarantee Luna selection. Codemode's `models` API exposes classifiers and image generation, not chat completion with provider-native web tools. For the Luna-based brief, run this helper through `tools.bash` with `--json`
while independent local `simply_grep`, `simply_find`, or `read` calls run in the
same `Promise.allSettled` batch. Skills are instructions, not registered tools:
do not invent a `tools.native_web_search()` method.

Resolve the helper's absolute path from this SKILL.md and shell-quote arguments.
Check the bash exit code and truncation flag before parsing JSON. Preserve the
result's full source URLs and verify consequential claims against primary sources.

Run only **one helper process per batch** to keep quota use predictable. Pi handles credential refresh through its own storage layer. Do not transmit private local search
results to the web helper without user approval. Its external model cost is not
included in Pi's `bash` result usage/accounting.

See [combined batching examples](../../docs/codemode-batching.md). The examples
are workflow guidance, not a read-only security boundary; PLAN/review modes may
block the helper's shell invocation.

## Output contract

The research model is instructed to provide:

1. Three to seven concise findings.
2. A full canonical `https://...` URL for every finding.
3. Why each finding matters for the stated purpose.
4. Disagreements between sources and a recommendation about which sources to trust first.

Treat the result as a research lead, not proof. Verify consequential claims against primary sources before relying on them.

## Environment

Pi's agent-callable shell tools supply `PI_PROVIDER` and `PI_MODEL` for active-model fallback. User-entered `!` and `!!` commands do not inject those variables. For a manual call targeting a specific model, pass both flags: `node search.mjs "release notes" --provider anthropic --model claude-sonnet-4-6`.

Pi automatically sets `AI_AGENT=pi` in child-process environments. The search script inherits this variable for agent attribution when making provider API calls. Do not override or remove it.

## Privacy, credentials, and cost

- The query and purpose are sent to the selected model provider and its native search service.
- Pi's SDK resolves credentials from the active agent directory; normal OAuth refresh can update `auth.json`. Change stored bare environment-variable references such as `MY_ANTHROPIC_KEY` to `$MY_ANTHROPIC_KEY` or `${MY_ANTHROPIC_KEY}`. Literal keys and `!command` values need no change.
- Native search and the secondary model may consume provider quota.
- No extra npm installation is required.

If SDK discovery fails, set `PI_SDK_MODULE_PATH` to the installed `@earendil-works/pi-coding-agent/dist/index.js`.
