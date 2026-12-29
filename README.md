# My Pi Setup

[![CI](https://github.com/sina96/my-pi-setup/actions/workflows/ci.yml/badge.svg)](https://github.com/sina96/my-pi-setup/actions/workflows/ci.yml)

![Pi startup dashboard and terminal UI](./assets/pi-hello-nerd-1.0.gif)

My [Pi](https://pi.dev) extensions, skills, and themes. Install the whole package or pick the pieces you want.

## Install

This package targets Pi 1.8. See the [upgrade audit](docs/pi-1.8-upgrade-audit.md) for what changed.

```bash
pi install https://github.com/sina96/my-pi-setup.git
```

To update, run `pi update --extensions`, then `/reload` or restart Pi. The package leaves your default model alone. Run `pi --list-models luna` to see which Luna models are available; use `/model` and `Ctrl+S` to save a default for new sessions.

## What I recommend installing globally

These are optional and aren't installed by this package.

| Tool or skill | When I use it |
| --- | --- |
| [Rex and its `rex` skill](docs/terminal-backends.md) | Side conversations, subagent tabs, and terminal editors. [tmux](https://github.com/tmux/tmux/wiki) is the fallback. |
| [Neovim](https://neovim.io) and [Zed](https://zed.dev) | Edit from `/files` or `/diff` in a terminal pane or a graphical editor. |
| [`find-skills`](docs/almost-required-stuff/find-skills.md) | Find and install a skill when Pi doesn't already have the workflow. |
| [`handoff`](https://github.com/mattpocock/skills/tree/main/skills/productivity/handoff) and [`writing-for-agents`](https://github.com/mattpocock/skills/tree/main/skills/productivity/writing-for-agents) | End a session with a handoff for another agent. In my Pi setup, `/skill:handoff` reads `writing-for-agents` before drafting. |
| [`grill-me`](https://github.com/mattpocock/skills/tree/main/skills/productivity/grill-me) and [`grilling`](https://github.com/mattpocock/skills/tree/main/skills/productivity/grilling) | Stress-test a plan before committing to a design. Start with `/skill:grill-me` or ask Pi to grill you. |
| [`pi-learning-workflow`](https://github.com/sina96/pi-learning-workflow) | Work through a problem myself instead of asking the agent to solve it. |
| [Cloudflare's agent skills](https://developers.cloudflare.com/cf/agents/) | Cloudflare projects: use `cf` for new projects and Wrangler where the project already uses it. |

See the [skills guide](docs/skills-guide.md) for global skill paths and duplicate-name warnings.

## Bundled extensions

| Task | Extension |
| --- | --- |
| Ask the user one focused question | [`ask-user`](extensions/ask-user/README.md) |
| Find, inspect, and open files | [`file-manager`](extensions/file-manager/README.md), [`simply-file-search`](extensions/simply-file-search/README.md) |
| Inspect a Git diff or run a read-only review | [`compact-diff`](extensions/compact-diff/README.md), [`review`](extensions/review/README.md) |
| Plan work or track progress | [`plan-mode`](extensions/plan-mode/README.md), [`task-list`](extensions/task-list/README.md), [`goal`](extensions/goal/README.md) |
| Approve risky commands or enforce package-manager choices | [`permission-gate`](extensions/permission-gate/README.md), [`package-manager-policy`](extensions/package-manager-policy/README.md) |
| Open a side conversation or delegate to another Pi session | [`pi-btw`](extensions/pi-btw/README.md), [`terminal-subagents`](extensions/terminal-subagents/README.md) — require Rex or tmux |
| Research public sources or read a web page | [`native-web`](extensions/native-web/README.md) — `web_search` and `web_fetch` |
| See usage or recall a past session | [`session-insights`](extensions/session-insights/README.md), [`simply-session-recall`](extensions/simply-session-recall/README.md) |
| Copy part of a response or trim token use | [`pi-clip`](extensions/pi-clip/README.md), [`token-optimizer`](extensions/token-optimizer/README.md) |
| Change startup, footer, theme, or working messages | [`pi-startup`](extensions/pi-startup/README.md), [`minimal-statusline`](extensions/minimal-statusline/README.md), [`theme-picker`](extensions/theme-picker/README.md), [`whimsical`](extensions/whimsical/README.md) |

### Install only when needed

- [`pi-fff`](docs/use-when-needed-extensions/pi-fff.md) — Indexed fuzzy file and content search.
- [`pi-goal-list-loop-audit`](docs/use-when-needed-extensions/pi-goal-list-loop-audit.md) — Goal queues, loops, and completion audits.
- [`rpiv-web-tools`](docs/use-when-needed-extensions/rpiv-web-tools.md) — alternative providers. Disable native-web first to avoid duplicate tool names.

## Bundled skills

- [`github`](skills/github/SKILL.md) — Inspect GitHub issues, PRs, and Actions with `gh`.
- [`native-web-search`](skills/native-web-search/SKILL.md) — Research with provider-native search on the newest available Luna, or the current supported model.
- [`summarize`](skills/summarize/SKILL.md) — Convert a URL or document to Markdown; optionally summarize it.
- [`deslop-text`](skills/deslop-text/SKILL.md) — Cut filler without changing claims or voice.
- [`draft-spec`](skills/draft-spec/SKILL.md) — Draft a spec for substantial work; save locally under ignored `docs/_drafts/` or promote on request.
- [`commit-message`](skills/commit-message/SKILL.md) — Propose one short subject for the diff without staging or committing.
- [`pi-session-review`](skills/pi-session-review/SKILL.md) — Use session metrics and selected samples to improve the setup.

## Codemode

Try `pi --tools +codemode`. Use it to batch independent reads and searches, filter a subagent status list, or combine a local search with a source-linked web brief. Keep simple calls direct. The [Codemode guide](docs/codemode-batching.md) covers when to batch, what stays direct, and how to enable it in settings.

## Themes

Use `/theme` to preview and select a theme: [Aura](themes/aura.json), [Catppuccin Mocha](themes/catppuccin-mocha.json), [Dayowl](themes/dayowl.json), [Dracula Plus](themes/dracula-plus.json), [Gruvbox Dark Hard](themes/gruvbox-dark-hard.json), [Modern Dark](themes/modern-dark.json), [Nightowl](themes/nightowl.json), [Rosé Pine](themes/rose-pine.json), [Synthwave 84](themes/synthwave-84.json), or [Tokyo Night](themes/tokyo-night.json).
