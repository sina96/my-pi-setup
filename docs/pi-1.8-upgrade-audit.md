# Pi 1.8 upgrade audit

Tested against Pi 1.8.0. This supersedes the [historical Pi 1.0 audit](pi-1.0-upgrade-audit.md).

| Area | Finding and change |
| --- | --- |
| Default model | Pi listed `gpt-6-luna` and `gpt-5.6-luna` for Codex login. The tested profile already saved `openai-codex/gpt-6-luna` as its default. Resume preserves the session's model; the package does not override either setting. |
| Native search | The old helper queried a top-level `pi-ai.getModels()` export that Pi 1.8 no longer provides. It fell back to a hard-coded mini model. The helper now uses `ModelRuntime` for the live catalog and authentication, selects Luna by version, and uses the exact current supported model if no Luna is available. |
| Codemode | `models` supports classifiers and images, not arbitrary chat completions with provider-native web tools. Use an installed web search/fetch tool for iterative browsing when one is available. For Luna-based briefs, the tested route is `tools.bash` with `--json`; Subagent status can also be filtered in scripts; child controls stay direct. |
| Rex and tmux | Pi has native Rex terminal support and reports waiting status through OSC 7501. Removed the custom blocked-state reporter and event emitters. `/btw`, `/subagents`, `/files`, and `/diff` share one CLI adapter. Removed the old socket watcher and two-stage child launch. |
| Tool schemas | The newer `StringEnum` no longer preserves TypeBox's inferred enum type. `/tasks` now uses typed TypeBox enums, and subagent thinking options are narrowed at the tool boundary. Added `--no-mcp` to `/btw` read-only and no-tool launches. |

## What to simplify next

- Use the [session review skill](../skills/pi-session-review/SKILL.md) before dropping overlapping features. `/usage` measures use; sampled sessions help tell whether a feature saves time, is hard to discover, or is safe to remove. A local usage count alone isn't enough.
- Pi 1.8 adds `pi.appendUsage()` for external model work. Use it if subagent costs need to roll up into the parent session, with tests for delivery, explicit waits, and reloads so usage is counted once. The existing background result protocol does not need replacing to do this.
- Keep web search as a skill unless the need changes. A registered tool would be useful for cancellation, structured citations, or native usage accounting but would add another model-visible tool and integration surface.

## Verification

- `npm run check`: 185 tests and strict TypeScript checks against the pinned Pi 1.8.0 packages.
- Pi 1.8 resource loader: 20 extension entry points, 10 themes, and both new skills loaded without package diagnostics.
- Live native search returned source URLs with `openai-codex/gpt-6-luna`, directly and through codemode's bash tool. Other search providers were not exercised live.
- Created and closed disposable Rex tabs/splits; verified the child received terminal context. Checked tmux tab/split arguments on a disposable server. The full interactive `/btw` merge and subagent model turns were covered by mocks, not live end-to-end sessions.
- `npm audit` reported two moderate transitive advisories (`@stablelib/ed25519` and its consumer `standardwebhooks`); no unrelated dependency override was made.
