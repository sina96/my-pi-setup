# Terminal backends

`/btw`, `/subagents`, and terminal pane actions in `/files` and `/diff` prefer **Rex**. They fall back to **tmux** when Pi is running in a tmux pane without Rex. Set `PI_TERMINAL_BACKEND=tmux` before starting Pi to choose tmux inside Rex. Without either backend, Pi hides pane actions and keeps the rest.

## Rex

Use the Rex-provided `rex` skill for manual terminal work. Install or refresh the skill with `rex skill setup` and use `rex __internal skill --feature-session-naming=false` to get the guide for the installed CLI. The extensions use CLI commands with the current `REX_SESSION` and `REX_BLOCK`; they do not talk to the Rex socket directly.

Pi 1.8 already reports working, blocked, and done states to Rex via [OSC 7501](https://pi.dev/docs/terminal-setup#program-status). tmux does not forward these reports.

## tmux

Start or attach to a tmux session, then launch Pi inside it. The adapter scopes commands to that server and uses stable tmux pane IDs. See [Pi's tmux guide](https://pi.dev/docs/tmux) for keyboard setup.

## Migrating

- If you installed the former pane extensions separately, remove those entries and install the root package or the new `extensions/pi-btw` and `extensions/terminal-subagents` paths. Close old child panes before switching versions.
- To keep `/btw` preferences, copy `pi-herdr-btw.json` to `pi-btw.json` in your Pi agent directory. Old subagent artifacts and session files are not moved or deleted.
- The backend contract lives in [`extensions/_shared/terminal.ts`](../extensions/_shared/terminal.ts). Other multiplexers are not included; a new adapter would need scoped, stable pane IDs plus launch, list, focus, interrupt, and close operations.
