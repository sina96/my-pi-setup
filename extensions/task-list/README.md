# simply-task-list

`task_list` shows pending, active, and completed work above the Pi editor.

Inspired by:

- [`@juicesharp/rpiv-todo`](https://github.com/juicesharp/rpiv-mono/tree/226ec6e18f94dbed334a76ff907e1759d768b4bb/packages/rpiv-todo)
- [Armin Ronacher's `todos.ts`](https://github.com/mitsuhiko/agent-stuff/blob/d265b8ef32f896d3ef3bc6a45bd7b8e0d02150e0/extensions/todos.ts)
- Pi's built-in stateful todo extension example

This version deliberately stays small: no files, task dependencies, assignment,
localization, or configuration layer. State is stored in direct tool results or branch-local custom entries,
so it follows the current session branch and survives resume, `/reload`, tree
navigation, and compaction.

## Behavior

For substantial multi-stage work, the tool guidance asks the model to:

1. Create the ordered list before implementation.
2. Keep exactly one item `in_progress`.
3. Mark an item `completed` only after verification.
4. Update the list when scope changes.

Task lists are independent from `simply-goal`: completing a list does not create or complete a `/goal`, so the agent should report completion normally rather than call `finish_goal`.

The widget shows up to eight rows, keeps the active row visible, and points to
`/tasks` when additional rows are hidden. It disappears when the list is empty.
After every task is completed, the full widget remains visible for one minute
and then hides automatically without clearing the persisted task state. Running
`/tasks` shows the complete list and restores the widget for another minute.

## Commands

```text
/tasks         Show the complete list and restore its widget
/tasks clear   Clear the list after confirmation
```

The model-facing tool supports `set`, `advance`, `add`, `update`, `list`, and `clear`. Pass `startFirst: true` to `set` to activate #1 (otherwise all start pending). After verification, `advance` with the active `id` completes that task and starts the first pending task in list order. Stale IDs fail without changing state. Call directly or await `tools.task_list(...)` inside an existing Codemode script.
Sequence updates after verification, not in parallel with it. Nested changes
are persisted immediately, even if a later statement in the script fails.
Mutation results return a compact progress summary instead of repeating every
task into model context; `list` returns the full text only when needed.

## Try without installing

```bash
pi -e ./extensions/task-list
```

Run `/reload` if this repository is already loaded as your Pi package.

## Install independently

```bash
pi install ./extensions/task-list
```

Remove it with:

```bash
pi remove ./extensions/task-list
```

## Compatibility

Do not load another extension that registers `task_list`. This extension avoids
the generic `todo` tool and `/todos` command names so it can coexist with tools
that use those names, although running two competing task trackers is usually
confusing for the model.
