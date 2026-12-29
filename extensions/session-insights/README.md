# simply-session-insights

Use `/usage` to see which models, projects, and tools account for Pi activity, or inspect the current context. The local parser is based on Armin Ronacher's Apache-2.0
[`session-breakdown.ts`](https://raw.githubusercontent.com/mitsuhiko/agent-stuff/refs/heads/main/extensions/session-breakdown.ts).

The tabs draw on the MIT-licensed
[`pi-atlas`](https://github.com/MohnDoe/pi-atlas/tree/707f84fe3fd051dd2925a2a5959a319e7be5489d/media).
The Context tab's block-grid presentation is inspired by Claude Code and the
MIT-licensed [`pi-context`](https://github.com/ttttmr/pi-context). The estimates use Pi's API and local session files.

## Popup tabs

- **Overview** — Sessions, turns, tool calls, token and cost totals, active days,
  activity sparkline, token flow, and the leading model/project/tool.
- **Models** — Model token usage and percentage share.
- **Projects** — Project-directory token usage and percentage share.
- **Tools** — Total, direct and nested calls, distinct sessions and call share per tool.
- **Cost** — Estimated assistant cost by prompt size, with share and cost per turn.
- **Friction** — Errors, error rate, repeated failures and estimated recoveries.
- **Actions** — Interactive command and shortcut invocations and distinct sessions.
- **Context** — A Claude-style block grid for current model context usage and
  available space, with estimated System Prompt, System Tools, Tool Activity,
  and Messages categories plus a message-role breakdown.

The Context total uses Pi's provider-reported context usage when available. Its
category distribution starts with local character-based estimates, includes the
full active tool schemas and Pi's compaction-aware active message context, and is
then calibrated to the reported total. Categories remain approximate and are
labeled as such in the UI.

## Commands

All four commands open the same centered popup. `/insights` is the concise
full-dashboard command; no `/context` alias is registered, avoiding collisions
with dedicated context-management extensions.

```text
/insights
/usage
/session-insights
/session-breakdown
```

Optional arguments select the initial range, tab, or bypass the short cache:

```text
/usage 7
/usage 30 models
/usage friction 60
/usage actions 60
/usage cost 60
/usage context
/usage 90 projects refresh
```

## Popup controls

```text
Tab / Shift+Tab      Next or previous tab
1 through 8          Overview/Models/Projects/Tools/Context/Friction/Actions/Cost
Left / Right, h / l  Change 7/30/60/90-day range
Up / Down            Scroll table rows
Page Up / Page Down  Scroll by ten rows
r                    Rescan session files
q, Escape, Ctrl+C    Close
```

The footer always shows the essential controls, including how to close the
popup. Loading also uses a small centered overlay instead of replacing the main
session viewport.

## Efficiency

- Reads `getAgentDir()/sessions/**/*.jsonl`; no external process or dependency.
- Streams files line by line instead of loading complete transcripts into memory.
- Stores only aggregate metadata, never historical message content.
- Reuses scan results for 15 seconds when reopening the popup.
- Supports cancellation during scanning.
- In headless mode, emits a text report for tools, friction, actions or cost, otherwise a summary instead of opening UI.
- Builds the Context tab from the active in-memory session without transmitting it.

## Interpretation

Historical token totals are summed from each assistant response's provider usage
object. They include cached context when the provider includes it in
`totalTokens`, so they are best understood as billed/processed tokens rather than
unique text tokens. Cost is the provider-reported estimate; subscription-backed
or unpriced models may report zero.

The Cost tab groups assistant turns by input plus cache reads and writes,
excluding generated tokens from the size calculation. Upper bounds are inclusive;
Unknown means the combined prompt count (`input + cacheRead + cacheWrite`)
is missing or zero. Shares use assistant cost only.
Other recorded costs (such as compaction) appear separately. These estimates
are neither subscription charges nor measurements of remaining quota.

Sessions are assigned to the local calendar day on which they started. Project
statistics use the session's recorded working directory.

Direct tool results and recorded nested calls both contribute to totals. Older
sessions may lack nested metadata. Incomplete batches can omit arguments or calls;
unfinished calls are counted but excluded from the error-rate denominator.
Errors include nonzero exits and denied operations, not just broken tools.

A retry is the same tool (direct or nested separately) with the same path or
command when recorded, within six recorded calls before another user message.
A subsequent failure counts as a repeat; a success counts as one recovery of
the most recent failure. These are estimates, especially for tools without
targets such as Codemode. They do not prove the underlying task succeeded.

## Privacy

The extension reads local session history but does not transmit it. Historical
scanning extracts only timestamps, working directories, model identifiers, usage
totals, roles, tool names, result statuses and action identifiers. Paths and commands
are compared in memory for retries, not included in the report. Prompt, response,
thinking, and tool-output text is ignored.

With Session Insights loaded, participating extensions record interactive command
invocations and the plan shortcut as local Pi custom entries. Only fixed action
names are stored, never arguments or clipboard contents. Dashboard aliases count
as /usage. These entries are outside model context but travel with the session
file. Actions count attempts, including cancellations, not passive UI displays.
This is prospective: missing historical actions do not mean a feature was unused.

The Context tab estimates sizes from the current in-memory prompt and
conversation, but displays only category totals and role totals—not content.

## Try without installing

```bash
pi -e ./extensions/session-insights
```

## Install independently

```bash
pi install ./extensions/session-insights
```

Remove it with:

```bash
pi remove ./extensions/session-insights
```
