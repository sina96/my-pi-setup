# terminal-subagents

Run a separate Pi agent in its own tab and receive its result in the parent session. Start Pi in an active [Rex or tmux pane](../../docs/terminal-backends.md). Subagents start disabled in each session:

```text
/subagents on
```

Disable it without stopping existing children:

```text
/subagents off
```

Other commands:

```text
/subagents status
/subagents list
/subagents stop-all
```

In TUI mode, `/subagents list` opens a Neovim-style popup. Use `j`/`k` or arrows to move, Enter for details, `i` to interrupt, `x` to close a pane, `f` to focus its terminal pane, and `q` or Escape to close. Outside TUI mode it falls back to a text notification.

## Model tools

`/subagents on` adds these tools without replacing your active tools:

- `subagent_spawn` — start a child and return immediately
- `subagent_check` — inspect one tracked run
- `subagent_cancel` — interrupt its current turn or close its pane
- `subagent_wait` — explicitly wait and consume automatic delivery
- `subagent_list` — list tracked runs

Each child gets its own tab and Pi session. It publishes `result.json` atomically. While runs are active, the parent checks for results every second and reconciles missing panes every five seconds. The parent delivers the result as a Pi follow-up message. Artifacts live under `terminal-subagents/` in the active Pi agent directory, with owner-only permissions on task/result files.

## Codemode

`subagent_list` and `subagent_check` return status metadata to scripts, without child output. Filter one list snapshot instead of polling individual runs. Use `subagent_spawn`, `subagent_wait`, and `subagent_cancel` directly; waiting consumes automatic delivery.

## Limits

Run up to four children at once. They inherit the parent's model and thinking level unless the spawn call overrides them. Running children survive `/reload`; they do not resume with a saved parent session.
