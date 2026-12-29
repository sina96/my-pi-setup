import assert from "node:assert/strict";
import test from "node:test";
import { createCodemodeExtension } from "@earendil-works/pi-coding-agent";
import { Check } from "typebox/value";
import taskListExtension, {
  COMPLETED_HIDE_DELAY_MS,
  compactResultLine,
  restoreTaskState,
  type TaskStatus,
  widgetLines,
} from "./src/index.ts";

function harness(branch: unknown[] = []) {
  const handlers = new Map<string, Function[]>();
  const tools = new Map<string, any>();
  const commands = new Map<string, any>();
  const widgets: unknown[][] = [];
  const entries: unknown[][] = [];
  const notifications: unknown[][] = [];

  const pi = {
    on(name: string, handler: Function) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    registerTool(tool: any) { tools.set(tool.name, tool); },
    registerCommand(name: string, command: any) { commands.set(name, command); },
    appendEntry(...args: unknown[]) { entries.push(args); },
  };
  taskListExtension(pi as never);

  const ctx = {
    hasUI: true,
    sessionManager: { getBranch: () => branch },
    ui: {
      setWidget(...args: unknown[]) { widgets.push(args); },
      notify(...args: unknown[]) { notifications.push(args); },
      async confirm() { return true; },
    },
  };
  return { handlers, tools, commands, widgets, entries, notifications, ctx };
}

async function execute(h: ReturnType<typeof harness>, params: Record<string, unknown>) {
  return h.tools.get("task_list").execute("call", params, undefined, undefined, h.ctx);
}

test("Codemode mutations survive a later script error and restore per branch", async () => {
  const h = harness();
  const task = h.tools.get("task_list");
  assert.equal(task.exposure, "direct");
  let codemode: any;
  createCodemodeExtension({ models: false })({
    registerTool(tool: any) { codemode = tool; },
    appendEntry() {}, getSettings: () => ({}), getAllTools: () => [],
  } as never);
  let sequence = 0;
  const ctx = {
    ...h.ctx, cwd: process.cwd(), tools: [task],
    async executeTool(name: string, args: object, options: { signal: AbortSignal }) {
      assert.equal(name, "task_list");
      assert.ok(Check(task.parameters, args));
      const id = "parent/" + ++sequence;
      const result = await task.execute(id, args, options.signal, undefined, ctx);
      return { toolCall: { id, name, arguments: args }, result, isError: false };
    },
  };
  const result = await codemode.execute("parent", { code: `
    await tools.task_list({ action: "set", tasks: ["A", "B"], startFirst: true });
    await tools.task_list({ action: "advance", id: 1 });
    await tools.task_list({ action: "list" });
    throw new Error("later failure");
  ` }, undefined, undefined, ctx);
  assert.match(result.content.map((block: { text?: string }) => block.text).join(""), /later failure/);
  assert.equal(h.entries.length, 2);
  const branch = h.entries.map(([customType, data]) => ({ type: "custom", customType, data }));
  const restore = (n: number) => restoreTaskState(harness(branch.slice(0, n)).ctx as never).tasks.map(t => t.status);
  assert.deepEqual(restore(1), ["in_progress", "pending"]);
  assert.deepEqual(restore(2), ["completed", "in_progress"]);
  await task.execute("parent/4", { action: "clear" }, undefined, undefined, ctx);
  assert.deepEqual((h.entries.at(-1)?.[1] as any).tasks, []);
});

test("registered task_list parameters accept only known actions and statuses", () => {
  const tool = harness().tools.get("task_list");
  assert.ok(tool);
  for (const action of ["set", "advance", "add", "update", "list", "clear"]) {
    assert.ok(Check(tool.parameters, { action }), action);
  }
  for (const status of ["pending", "in_progress", "completed"]) {
    assert.ok(Check(tool.parameters, { action: "update", id: 1, status }), status);
  }
  assert.equal(Check(tool.parameters, { action: "remove" }), false);
  assert.equal(Check(tool.parameters, { action: "update", id: 1, status: "done" }), false);
});

test("aborted nested advance neither changes nor persists task state", async () => {
  const h = harness();
  const initial = await execute(h, { action: "set", tasks: ["A", "B"], startFirst: true });
  const advance = (signal: AbortSignal) =>
    h.tools.get("task_list").execute("parent/1", { action: "advance", id: 1 }, signal, undefined, h.ctx);
  await assert.rejects(advance(AbortSignal.abort()), { name: "AbortError" });
  assert.deepEqual((await execute(h, { action: "list" })).details.tasks, initial.details.tasks);
  assert.equal(h.entries.length, 0);
  const result = await advance(new AbortController().signal);
  assert.equal(result.details.tasks[1].status, "in_progress");
  assert.deepEqual(h.entries, [["simply-task-list-state", result.details]]);
});

test("advance requires the current id and starts only pending tasks", async () => {
  const h = harness();
  const set = { action: "set", tasks: ["A", "B", "C"], startFirst: true };
  assert.ok(Check(h.tools.get("task_list").parameters, set));
  const first = await execute(h, set);
  assert.equal(first.details.tasks[0].status, "in_progress");
  await execute(h, { action: "update", id: 2, status: "completed" });
  await assert.rejects(execute(h, { action: "advance" }), /id is required/);
  const result = await execute(h, { action: "advance", id: 1 });
  assert.equal(first.details.tasks[0].status, "in_progress");
  assert.equal(result.details.tasks[2].status, "in_progress");
  await assert.rejects(execute(h, { action: "advance", id: 1 }), /not active/);
  const last = await execute(h, { action: "advance", id: 3 });
  assert.ok(last.details.completedHideAt);
  await execute(h, { action: "clear" });
});

test("set, update, and list maintain one active task", async () => {
  const h = harness();
  await execute(h, { action: "set", tasks: ["Inspect", "Implement", "Test"] });
  await execute(h, { action: "update", id: 1, status: "in_progress" });
  const result = await execute(h, { action: "update", id: 2, status: "in_progress" });
  assert.deepEqual(result.details.tasks.map((task: any) => task.status), ["pending", "in_progress", "pending"]);
  assert.match(result.content[0].text, /moved #1 back to pending/);
  assert.match(result.content[0].text, /Tasks: 0\/3 complete; active `#2`/);
  assert.doesNotMatch(result.content[0].text, /Inspect|Implement|Test/);

  const listed = await execute(h, { action: "list" });
  assert.match(listed.content[0].text, /Implement/);
  assert.equal(h.widgets.length >= 3, true);
});

test("restores the latest valid tool or command snapshot on the branch", () => {
  const state = restoreTaskState({
    sessionManager: {
      getBranch: () => [
        {
          type: "message",
          message: {
            role: "toolResult",
            toolName: "task_list",
            details: { version: 1, action: "set", tasks: [{ id: 1, text: "Old", status: "pending" }], nextId: 2 },
          },
        },
        {
          type: "custom",
          customType: "simply-task-list-state",
          data: { version: 1, action: "clear", tasks: [], nextId: 1 },
        },
      ],
    },
  } as never);
  assert.deepEqual(state, { tasks: [], nextId: 1 });
});

test("widget keeps an active task beyond the normal row budget visible", () => {
  const tasks = Array.from({ length: 10 }, (_, index) => ({
    id: index + 1,
    text: `Task ${index + 1}`,
    status: (index === 9 ? "in_progress" : "pending") as TaskStatus,
  }));
  const theme = {
    fg: (_color: string, text: string) => text,
    strikethrough: (text: string) => text,
  };
  const lines = widgetLines(theme as never, tasks, 80);
  assert.equal(lines.some((line) => line.includes("Task 10")), true);
  assert.equal(lines.some((line) => line.includes("+2 more")), true);
  assert.equal(lines.every((line) => line.length <= 80), true);
});

test("compact tool results retain only the task summary", () => {
  assert.equal(compactResultLine({ tasks: [] }), "Task list · cleared");
  assert.equal(
    compactResultLine({
      tasks: [
        { id: 1, text: "Inspect", status: "completed" },
        { id: 2, text: "Implement", status: "in_progress" },
      ],
    }),
    "Task list · 1/2 complete · #2 active",
  );
});

test("/tasks clear persists the empty state and removes the widget", async () => {
  const h = harness();
  await execute(h, { action: "set", tasks: ["One"] });
  await h.commands.get("tasks").handler("clear", h.ctx);
  assert.equal(h.entries[0]?.[0], "simply-task-list-state");
  assert.deepEqual((h.entries[0]?.[1] as any).tasks, []);
  assert.equal(h.widgets.at(-1)?.[1], undefined);
});

test("completed snapshots resume with only their remaining hide delay", () => {
  const originalNow = Date.now;
  const originalSetTimeout = globalThis.setTimeout;
  let delay: number | undefined;
  Date.now = () => 1_000;
  globalThis.setTimeout = ((callback: (...args: any[]) => void, value?: number) => {
    delay = value;
    return { unref() {} } as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;

  try {
    const h = harness([
      {
        type: "message",
        message: {
          role: "toolResult",
          toolName: "task_list",
          details: {
            version: 1,
            action: "update",
            tasks: [{ id: 1, text: "Done", status: "completed" }],
            nextId: 2,
            completedHideAt: 1_500,
          },
        },
      },
    ]);
    h.handlers.get("session_start")?.[0]({}, h.ctx);
    assert.equal(delay, 500);
  } finally {
    Date.now = originalNow;
    globalThis.setTimeout = originalSetTimeout;
  }
});

test("completed snapshots hide immediately after their persisted deadline on resume", () => {
  const h = harness([
    {
      type: "message",
      message: {
        role: "toolResult",
        toolName: "task_list",
        details: {
          version: 1,
          action: "update",
          tasks: [{ id: 1, text: "Done", status: "completed" }],
          nextId: 2,
          completedHideAt: Date.now() - 1,
        },
      },
    },
  ]);

  h.handlers.get("session_start")?.[0]({}, h.ctx);
  assert.equal(h.widgets.at(-1)?.[1], undefined);
});

test("completed lists hide after one minute and /tasks reveals them", async (t) => {
  t.mock.method(Date, "now", () => 1_000_000);
  const originalSetTimeout = globalThis.setTimeout;
  let scheduled: (() => void) | undefined;
  globalThis.setTimeout = ((callback: (...args: any[]) => void, delay?: number) => {
    assert.equal(delay, COMPLETED_HIDE_DELAY_MS);
    scheduled = callback;
    return { unref() {} } as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;

  try {
    const h = harness();
    await execute(h, { action: "set", tasks: ["One"] });
    await execute(h, { action: "update", id: 1, status: "completed" });
    assert.ok(scheduled);

    scheduled();
    assert.equal(h.widgets.at(-1)?.[1], undefined);

    await h.commands.get("tasks").handler("", h.ctx);
    assert.equal(typeof h.widgets.at(-1)?.[1], "function");
    assert.match(String(h.notifications.at(-1)?.[0]), /1\/1 completed/);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }
});
