# When to use Codemode

Use Codemode when several calls can run independently or a script can return much less than the raw results. Keep a single small lookup direct.

## Enable Codemode

Try it in one session with `pi --tools +codemode`. To keep it enabled, merge these fields into your user settings or a trusted project's settings, then run `/reload`:

```json
{
  "defaultTools": ["+codemode"],
  "codemode": { "mode": "on" }
}
```

The footer shows `codemode⚡` when the tool is enabled, not just while a script is running. Use `mode: "on"` to keep direct calls available. Try `"only"` when tool declarations crowd the context and you want to route eligible tools through scripts.

## What to batch

| Work | Use |
| --- | --- |
| Find and inspect code | Batch independent `simply_find`, `simply_grep`, and `read` calls. Let discovery finish before reading paths you don't know yet. |
| Recall past work | Narrow the session paths first. Query at most three selected sessions at a time; each sends transcript content to a model and consumes quota. |
| Inspect subagent progress | Filter one `subagent_list` snapshot. Use `subagent_check` for one run if needed. Results arrive automatically, so don't poll. |
| Local evidence and current web research | Run one public web query alongside independent local reads. Prefer an installed search/fetch tool for iterative browsing. |
| Task progress | Await `tools.task_list` in sequence with related work. Check verification results before advancing; later failures do not roll back updates. |
| Decisions, workflow state, and child controls | Call `ask_user`, `finish_goal`, `plan_complete`, `subagent_spawn`, `subagent_wait`, and `subagent_cancel` directly. |

Codemode is not a read-only sandbox. Nested tools still run under Pi's permission hooks, and a script error doesn't undo calls that already finished. PLAN and review block Codemode and MCP; use their direct inspection tools.

## Independent local searches

Ask Pi:

> Use codemode to search extensions for registerTool and tool_call independently.
> Return unique file paths and result-limit flags only. Do not modify files.

Pass raw JavaScript to the tool:

```js
const queries = ["registerTool", "tool_call"];
const results = await Promise.allSettled(queries.map(pattern =>
  tools.simply_grep({ pattern, path: "extensions", glob: "*.ts", limit: 100 })
));
return results.map((result, i) => result.status === "fulfilled"
  ? {
      query: queries[i],
      files: [...new Set(result.value.matches
        .filter(match => match.kind === "match")
        .map(match => match.path))],
      truncated: result.value.truncated,
      limitReached: result.value.limitReached,
    }
  : { query: queries[i], error: String(result.reason) });
```

`simply_find` returns `files`; `simply_grep` returns `matches` with `kind`, `path`,
`line`, `column` (1-based byte offset for matches; 0 for context), and `text`.
Both return `engine`, `resultCount`, `truncated`, and `limitReached`.
`fullOutputPath` is present when the byte budget dropped records. That file holds
the output **within the requested result limit**, not every possible match.

If a search hits its result limit, narrow it before claiming complete coverage. JSON and direct text have separate limits.

## Filter a subagent snapshot

With `/subagents on`, Codemode can read status without pulling in child output. `subagent_list` returns `{ runs }`; `subagent_check` returns one run's status metadata. Call this only when you need a snapshot, not to wait for results:

```js
const { runs } = await tools.subagent_list({});
return runs.filter(({ status }) => status === "running" || status === "interrupted")
  .map(({ id, name, status }) => ({ id, name, status }));
```

## Discover first, then batch selected-session questions

First search the configured sessions directory with the usual literal, hidden,
case-insensitive discovery calls. Deduplicate the returned `match.path` values
and select relevant sessions. Do not batch every session found or send arbitrary
files to `session_query`.

```js
// Substitute up to three exact paths obtained from the discovery step.
const selected = ["/absolute/agent/sessions/project/session-a.jsonl"];
const results = await Promise.allSettled(selected.map(sessionPath =>
  tools.session_query({ sessionPath, question: "What did we decide, and why?" })
));
return results.map((result, i) => result.status === "fulfilled"
  ? {
      sessionPath: result.value.sessionPath,
      status: result.value.status,
      answer: result.value.answer,
      truncated: result.value.truncated,
    }
  : { sessionPath: selected[i], error: String(result.reason) });
```

Every query is a secondary model call with its own cost/quota. Its model usage is
included in the tool result and rolled up by Pi for nested calls. Errors and
cancellation have `status` values as well as `isError`; scripts must check status,
not mistake an error explanation for an answer. Session symlinks cannot escape
the configured root.

## Combine local evidence with native web search

With the bundled native-web extension loaded:

```js
const [local, web] = await Promise.allSettled([
  tools.simply_grep({ pattern: "outputSchema", path: "extensions", limit: 30 }),
  tools.web_search({ query: "Pi codemode tool output schemas", maxSources: 4 }),
]);
return {
  local: local.status === "fulfilled"
    ? { matches: local.value.matches, truncated: local.value.truncated, limitReached: local.value.limitReached }
    : String(local.reason),
  web: web.status === "fulfilled" ? web.value : String(web.reason),
};
```

Search uses provider quota outside Pi's cost display. Use one search per batch;
keep private evidence local. Verify public URLs with `tools.web_fetch({ url })`.
See [native web search](../skills/native-web-search/SKILL.md) for CLI fallback.

## What was validated

- Live statusline state and fitting at widths 1–100.
- Search schema validation, byte/result limits, context/Unicode/colon paths.
- Actual fd/ripgrep execution and two search calls through Pi's QuickJS codemode
  sandbox (the nested tool dispatcher is a test harness, not a full live session).
- Independent recall queries with mocked model responses, usage/error statuses,
  and canonical-path checks.

No real provider requests, OAuth refreshes, or personal settings changes are
needed for these tests. Real search-binary tests skip explicitly when a binary is
not installed.
