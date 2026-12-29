import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import readline from "node:readline";
import type { Aggregate, InsightsData, MetricRow, SessionRecord, ToolRow, UsageTotals } from "./types.js";

export const ACTIVATION = "session-insights:activation";
// Don't persist arbitrary event payloads, arguments or clipboard data.
const actions = new Set([
  "/btw", "/builtin-header", "/clip", "/diff", "/files",
  "/goal", "/package-manager", "/permission-gate", "/pi-startup-refresh", "/plan",
  "/review", "/simply-file-search-health", "/statusline", "/subagents", "/tasks",
  "/theme", "/tokens", "/usage", "/whimsy", "plan-shortcut",
]);

export function isAction(value: unknown): value is string {
  return typeof value === "string" && actions.has(value);
}

// Inclusive upper bounds. Unreported context must not look like a short prompt.
const bands = [
  { label: "≤50k", max: 50_000 },
  { label: "50–100k", max: 100_000 },
  { label: "100–150k", max: 150_000 },
  { label: "150–272k", max: 272_000 },
  { label: ">272k", max: Infinity },
  { label: "Unknown", max: 0 },
];
const emptyCosts = () => bands.map(({ label }) => ({ band: label, turns: 0, cost: 0 }));

const emptyUsage = (): UsageTotals => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  reasoning: 0,
  tokens: 0,
  cost: 0,
});

const number = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function usageParts(usage: any): Omit<UsageTotals, "cost"> {
  const input = number(usage?.input ?? usage?.inputTokens ?? usage?.input_tokens ?? usage?.promptTokens ?? usage?.prompt_tokens);
  const output = number(usage?.output ?? usage?.outputTokens ?? usage?.output_tokens ?? usage?.completionTokens ?? usage?.completion_tokens);
  const cacheRead = number(usage?.cacheRead ?? usage?.cache_read ?? usage?.cacheReadTokens);
  const cacheWrite = number(usage?.cacheWrite ?? usage?.cache_write ?? usage?.cacheWriteTokens);
  const reasoning = number(usage?.reasoning ?? usage?.reasoningTokens ?? usage?.reasoning_tokens);
  const reportedTotal = usage?.totalTokens ?? usage?.total_tokens ?? usage?.tokens?.total ?? usage?.tokens;
  const tokens = typeof reportedTotal === "number" &&
      Number.isFinite(reportedTotal) && reportedTotal >= 0
    ? reportedTotal
    : input + output + cacheRead + cacheWrite;
  return { input, output, cacheRead, cacheWrite, reasoning, tokens };
}

function addUsage(target: UsageTotals, usage: any): void {
  if (!usage) return;
  const parts = usageParts(usage);
  target.input += parts.input;
  target.output += parts.output;
  target.cacheRead += parts.cacheRead;
  target.cacheWrite += parts.cacheWrite;
  target.reasoning += parts.reasoning;
  target.tokens += parts.tokens;
  target.cost += number(usage.cost?.total ?? usage.cost);
}

function modelName(provider: unknown, model: unknown): string | undefined {
  const p = typeof provider === "string" ? provider.trim() : "";
  const m = typeof model === "string" ? model.trim() : "";
  if (!p && !m) return undefined;
  return p && m ? `${p}/${m}` : p || m;
}

function sessionDateFromName(path: string): Date | undefined {
  const match = basename(path).match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z_/);
  if (!match) return undefined;
  const date = new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

async function sessionFiles(root: string, signal?: AbortSignal): Promise<string[]> {
  const output: string[] = [];
  const pending = [root];
  while (pending.length) {
    if (signal?.aborted) break;
    const directory = pending.pop()!;
    try {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) pending.push(path);
        else if (entry.isFile() && entry.name.endsWith(".jsonl")) output.push(path);
      }
    } catch {
      // Missing or unreadable session directories are treated as empty.
    }
  }
  return output;
}

function retryTarget(args: any): string {
  const target = args?.path ?? args?.command;
  return typeof target === "string" ? target : "";
}

function toolRow(rows: Map<string, ToolRow>, name: string): ToolRow {
  let row = rows.get(name);
  if (!row) {
    row = { name, sessions: 0, calls: 0, nested: 0, errors: 0, unfinished: 0, recovered: 0, repeated: 0 };
    rows.set(name, row);
  }
  return row;
}

async function parseSession(path: string, signal?: AbortSignal): Promise<SessionRecord | undefined> {
  let startedAt = sessionDateFromName(path);
  let cwd: string | undefined;
  let currentModel: string | undefined;
  const record: SessionRecord = {
    startedAt: startedAt ?? new Date(0),
    userMessages: 0,
    assistantTurns: 0,
    toolCalls: 0,
    usage: emptyUsage(),
    contextCosts: emptyCosts(),
    models: new Map(),
    tools: new Map(),
    activations: new Map(),
    incompleteBatches: 0,
  };

  // Match retries within one user request. Targets are transient, never returned.
  const targets = new Map<string, string>();
  const failures = new Map<string, number>();
  function count(name: string, nested: boolean, status: string, target = "") {
    record.toolCalls++;
    const row = toolRow(record.tools, name);
    row.sessions = 1;
    row.calls++;
    if (nested) row.nested++;
    if (status === "unfinished") {
      row.unfinished++;
      return;
    }
    const key = JSON.stringify([name, nested, target]);
    const previous = failures.get(key);
    const retry = previous !== undefined && record.toolCalls - previous <= 6;
    if (status === "error") {
      row.errors++;
      if (retry) row.repeated++;
      failures.set(key, record.toolCalls);
    } else if (retry && status === "ok") {
      row.recovered++;
      failures.delete(key);
    }
  }

  const stream = createReadStream(path, { encoding: "utf8" });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (signal?.aborted) return undefined;
      let item: any;
      try {
        item = JSON.parse(line);
      } catch {
        continue;
      }

      if (item.type === "session") {
        cwd = typeof item.cwd === "string" ? item.cwd : cwd;
        if (!startedAt && typeof item.timestamp === "string") {
          const parsed = new Date(item.timestamp);
          if (Number.isFinite(parsed.getTime())) startedAt = parsed;
        }
        continue;
      }
      if (item.type === "custom" && item.customType === ACTIVATION && isAction(item.data)) {
        record.activations.set(item.data, (record.activations.get(item.data) ?? 0) + 1);
        continue;
      }
      if (item.type === "model_change") {
        currentModel = modelName(item.provider, item.modelId ?? item.model) ?? currentModel;
        continue;
      }
      if (item.type === "usage" || item.type === "compaction" || item.type === "branch_summary") {
        addUsage(record.usage, item.usage);
        continue;
      }
      if (item.type !== "message") continue;

      const message = item.message ?? item;
      if (message.role === "user") {
        record.userMessages++;
        failures.clear();
        targets.clear();
      }
      if (message.role === "toolResult") {
        addUsage(record.usage, message.usage);
        const tool = typeof message.toolName === "string" ? message.toolName : "unknown";
        count(tool, false, message.isError ? "error" : "ok", targets.get(message.toolCallId));
        targets.delete(message.toolCallId);
        const batch = message.nestedCalls;
        const calls = Array.isArray(batch) ? batch : batch?.calls;
        if (batch?.complete === false) record.incompleteBatches++;
        if (Array.isArray(calls)) {
          for (const nested of calls) {
            if (typeof nested?.name !== "string") continue;
            const status = nested.status ?? (nested.isError ? "error" : "ok");
            count(nested.name, true, status, retryTarget(nested.arguments));
          }
        }
      }
      if (message.role !== "assistant") continue;
      if (Array.isArray(message.content)) {
        for (const block of message.content) {
          if (block?.type === "toolCall" && typeof block.id === "string") {
            targets.set(block.id, retryTarget(block.arguments));
          }
        }
      }

      record.assistantTurns += 1;
      const usage = message.usage ?? item.usage;
      addUsage(record.usage, usage);
      const model = modelName(message.provider ?? item.provider, message.model ?? message.modelId ?? item.model ?? item.modelId)
        ?? currentModel
        ?? "unknown";
      currentModel = model;
      const row = record.models.get(model) ?? { name: model, sessions: 0, turns: 0, calls: 0, tokens: 0, cost: 0 };
      row.turns += 1;
      const parts = usageParts(usage);
      const cost = number(usage?.cost?.total ?? usage?.cost);
      row.tokens += parts.tokens;
      row.cost += cost;
      const context = parts.input + parts.cacheRead + parts.cacheWrite;
      const index = context > 0 ? bands.findIndex(band => context <= band.max) : bands.length - 1;
      record.contextCosts[index].turns++;
      record.contextCosts[index].cost += cost;
      record.models.set(model, row);
    }
  } finally {
    lines.close();
    stream.destroy();
  }

  if (!startedAt) return undefined;
  record.startedAt = startedAt;
  record.cwd = cwd;
  for (const row of record.models.values()) row.sessions = 1;
  return record;
}

export async function scanSessions(
  root: string,
  signal?: AbortSignal,
  onProgress?: (parsed: number, total: number) => void,
): Promise<InsightsData> {
  const files = await sessionFiles(root, signal);
  const sessions: SessionRecord[] = [];
  for (let index = 0; index < files.length; index += 1) {
    if (signal?.aborted) break;
    const session = await parseSession(files[index], signal);
    if (session) sessions.push(session);
    onProgress?.(index + 1, files.length);
  }
  return { generatedAt: new Date(), sessions };
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addRow(map: Map<string, MetricRow>, name: string, update: Partial<MetricRow>): void {
  const row = map.get(name) ?? { name, sessions: 0, turns: 0, calls: 0, tokens: 0, cost: 0 };
  row.sessions += update.sessions ?? 0;
  row.turns += update.turns ?? 0;
  row.calls += update.calls ?? 0;
  row.tokens += update.tokens ?? 0;
  row.cost += update.cost ?? 0;
  map.set(name, row);
}

export function aggregate(data: InsightsData, days: number, now = new Date()): Aggregate {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  const selected = data.sessions.filter((session) => session.startedAt >= start);
  const models = new Map<string, MetricRow>();
  const projects = new Map<string, MetricRow>();
  const tools = new Map<string, ToolRow>();
  const activations = new Map<string, Aggregate["activations"][number]>();
  let incompleteBatches = 0;
  const usage = emptyUsage();
  const contextCosts = emptyCosts();
  let userMessages = 0;
  let assistantTurns = 0;
  let toolCalls = 0;

  const daily = new Map<string, { tokens: number; turns: number }>();
  for (let index = 0; index < days; index += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    daily.set(dayKey(date), { tokens: 0, turns: 0 });
  }

  for (const session of selected) {
    userMessages += session.userMessages;
    assistantTurns += session.assistantTurns;
    toolCalls += session.toolCalls;
    addUsage(usage, session.usage);
    session.contextCosts.forEach((band, index) => {
      contextCosts[index].turns += band.turns;
      contextCosts[index].cost += band.cost;
    });
    const day = daily.get(dayKey(session.startedAt));
    if (day) {
      day.tokens += session.usage.tokens;
      day.turns += session.assistantTurns;
    }
    for (const row of session.models.values()) addRow(models, row.name, row);
    if (session.cwd) {
      addRow(projects, session.cwd, {
        sessions: 1,
        turns: session.assistantTurns,
        calls: session.toolCalls,
        tokens: session.usage.tokens,
        cost: session.usage.cost,
      });
    }
    for (const [name, calls] of session.activations) {
      const row = activations.get(name) ?? { name, calls: 0, sessions: 0 };
      row.calls += calls;
      row.sessions++;
      activations.set(name, row);
    }
    incompleteBatches += session.incompleteBatches;
    for (const metric of session.tools.values()) {
      const row = toolRow(tools, metric.name);
      row.sessions++;
      row.calls += metric.calls;
      row.nested += metric.nested;
      row.errors += metric.errors;
      row.unfinished += metric.unfinished;
      row.repeated += metric.repeated;
      row.recovered += metric.recovered;
    }
  }

  const sort = (rows: Map<string, MetricRow>, metric: keyof MetricRow) =>
    [...rows.values()].sort((a, b) => Number(b[metric]) - Number(a[metric]));

  return {
    days,
    sessions: selected.length,
    userMessages,
    assistantTurns,
    toolCalls,
    usage,
    models: sort(models, "tokens"),
    projects: sort(projects, "tokens"),
    tools: [...tools.values()].sort((a, b) => b.calls - a.calls),
    incompleteBatches,
    contextCosts,
    activations: [...activations.values()].sort((a, b) => b.calls - a.calls),
    dailyTokens: [...daily.values()].map((value) => value.tokens),
    dailyTurns: [...daily.values()].map((value) => value.turns),
  };
}
