import { homedir } from "node:os";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type {
  Aggregate,
  ContextInsight,
  InsightsView,
  MetricRow,
} from "./types.js";

const BLOCKS = "▁▂▃▄▅▆▇█";
const VIEWS: Array<[InsightsView, string]> = [
  ["overview", "Overview"],
  ["models", "Models"],
  ["projects", "Projects"],
  ["tools", "Tools"],
  ["context", "Context"],
  ["friction", "Friction"],
  ["actions", "Actions"],
  ["cost", "Cost"],
];

export function formatCount(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "0";
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  return Math.round(value).toLocaleString("en-US");
}

export function formatCost(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0";
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(4)}`;
}

function shortPath(path: string): string {
  const home = homedir();
  return path.startsWith(home) ? `~${path.slice(home.length)}` : path;
}

function fit(text: string, width: number, right = false): string {
  const clipped = truncateToWidth(text, Math.max(0, width), "");
  const spaces = " ".repeat(Math.max(0, width - visibleWidth(clipped)));
  return right ? spaces + clipped : clipped + spaces;
}

function sparkline(values: number[], width: number, theme: Theme): string {
  if (width <= 0) return "";
  const bucketSize = Math.max(1, Math.ceil(values.length / width));
  const buckets: number[] = [];
  for (let index = 0; index < values.length; index += bucketSize) {
    buckets.push(values.slice(index, index + bucketSize).reduce((sum, value) => sum + value, 0));
  }
  const max = Math.max(0, ...buckets);
  return buckets.map((value) => {
    if (value <= 0 || max <= 0) return theme.fg("dim", "·");
    const level = Math.min(
      BLOCKS.length - 1,
      Math.ceil((Math.log1p(value) / Math.log1p(max)) * BLOCKS.length) - 1,
    );
    return theme.fg("accent", BLOCKS[Math.max(0, level)]);
  }).join("");
}

function tabBar(active: InsightsView, theme: Theme, width: number): string {
  const tabs = VIEWS.map(([view, label], index) => {
    const text = `${index + 1}:${label}`;
    return view === active ? theme.bg("selectedBg", theme.fg("accent", theme.bold(text))) : theme.fg("dim", text);
  });
  const bar = tabs.join(" ");
  return visibleWidth(bar) <= width ? bar : tabs[VIEWS.findIndex(([view]) => view === active)]!;
}

function metricRows(aggregate: Aggregate, width: number, theme: Theme): string[] {
  const activeDays = aggregate.dailyTurns.filter((value) => value > 0).length;
  const metrics: Array<[string, string, Parameters<Theme["fg"]>[0]]> = [
    ["Sessions", formatCount(aggregate.sessions), "success"],
    ["Turns", formatCount(aggregate.assistantTurns), "accent"],
    ["Tool calls", formatCount(aggregate.toolCalls), "warning"],
    ["Tokens", formatCount(aggregate.usage.tokens), "error"],
    ["Cost", formatCost(aggregate.usage.cost), "success"],
    ["Active days", formatCount(activeDays), "accent"],
  ];
  const gap = 2;
  const cellWidth = Math.max(8, Math.floor((width - gap * (metrics.length - 1)) / metrics.length));
  return [
    metrics.map(([label]) => theme.fg("muted", fit(label, cellWidth))).join(" ".repeat(gap)),
    metrics.map(([, value, color]) => theme.fg(color, theme.bold(fit(value, cellWidth)))).join(" ".repeat(gap)),
  ];
}

function overview(aggregate: Aggregate, width: number, theme: Theme): string[] {
  const activity = aggregate.dailyTokens.some(Boolean) ? aggregate.dailyTokens : aggregate.dailyTurns;
  const topModel = aggregate.models[0];
  const topProject = aggregate.projects[0];
  const topTool = aggregate.tools[0];
  return [
    ...metricRows(aggregate, width, theme),
    "",
    `${theme.fg("muted", `Activity · ${aggregate.days} days`)}  ${sparkline(activity, Math.max(12, width - 24), theme)}`,
    theme.fg("dim", `input ${formatCount(aggregate.usage.input)} · output ${formatCount(aggregate.usage.output)} · cache read ${formatCount(aggregate.usage.cacheRead)} · cache write ${formatCount(aggregate.usage.cacheWrite)} · reasoning ${formatCount(aggregate.usage.reasoning)}`),
    "",
    theme.fg("borderAccent", "─".repeat(Math.max(0, width))),
    `${theme.fg("accent", theme.bold("Top model"))}  ${topModel ? topModel.name : theme.fg("dim", "No data")}`,
    topModel ? theme.fg("dim", `${formatCount(topModel.tokens)} tokens · ${formatCost(topModel.cost)}`) : "",
    "",
    `${theme.fg("accent", theme.bold("Top project"))}  ${topProject ? shortPath(topProject.name) : theme.fg("dim", "No data")}`,
    topProject ? theme.fg("dim", `${formatCount(topProject.tokens)} tokens · ${formatCount(topProject.sessions)} sessions`) : "",
    "",
    `${theme.fg("accent", theme.bold("Top tool"))}  ${topTool ? topTool.name : theme.fg("dim", "No data")}  ${topTool ? theme.fg("dim", `${formatCount(topTool.calls)} calls`) : ""}`,
  ];
}

export function costLines(stats: Aggregate): string[] {
  const total = stats.contextCosts.reduce((sum, row) => sum + row.cost, 0);
  const lines = ["Prompt size    Turns   Est. cost    Share   Per turn"];
  for (const { band, turns, cost } of stats.contextCosts) {
    const share = total > 0 ? (100 * cost / total).toFixed(1) + "%" : "—";
    lines.push(fit(band, 12) + fit(formatCount(turns), 8, true) + fit(formatCost(cost), 12, true)
      + fit(share, 9, true) + fit(turns ? formatCost(cost / turns) : "—", 11, true));
  }
  lines.push("", "Assistant turns · input + cache read/write",
    "Estimates, not subscription charges or quota.");
  const other = stats.usage.cost - total;
  if (other > 0.00001) lines.push("Other usage outside these bands: " + formatCost(other));
  return lines;
}

export function actionLines(stats: Aggregate): string[] {
  const lines = ["Interactive action            Uses  Sessions"];
  for (const { name, calls, sessions } of stats.activations) {
    lines.push(fit(name, 27) + String(calls).padStart(7) + String(sessions).padStart(10));
  }
  if (!stats.activations.length) lines.push("No recorded activations in this range.");
  return lines;
}

export function toolLines(stats: Aggregate, friction: boolean): string[] {
  const lines = friction
    ? ["Tool                Errors     Rate  Repeat Recovered"]
    : ["Tool                 Calls  Direct  Nested  Sessions  Share"];
  const rows = friction
    ? stats.tools.filter(t => t.errors).sort((a, b) => b.errors - a.errors)
    : stats.tools;
  for (const t of rows) {
    const rate = (100 * t.errors / Math.max(1, t.calls - t.unfinished)).toFixed(1) + "%";
    const cells = friction ? [t.errors, rate, t.repeated, t.recovered]
      : [t.calls, t.calls - t.nested, t.nested, t.sessions];
    const share = friction ? "" : ((100 * t.calls / Math.max(1, stats.toolCalls)).toFixed(1) + "%").padStart(7);
    lines.push(fit(t.name, 20) + cells.map((n, i) => String(n).padStart([7, 8, 8, 10][i]!)).join("") + share);
  }
  if (!rows.length) lines.push(friction ? "No recorded errors." : "No recorded calls.");
  if (friction) {
    lines.push("", "Retry estimate: same tool and path/command if known,",
      "within 6 results before the next user message.");
  }
  const unfinished = stats.tools.reduce((sum, t) => sum + t.unfinished, 0);
  if (stats.incompleteBatches || unfinished) {
    lines.push(`Incomplete batches: ${stats.incompleteBatches} · unfinished: ${unfinished}`);
  }
  return lines;
}

function table(
  rows: MetricRow[],
  view: "models" | "projects",
  width: number,
  theme: Theme,
  scrollOffset: number,
): string[] {
  const total = rows.reduce((sum, row) => sum + row.tokens, 0);
  const valueLabel = "tokens";
  const visibleRows = 12;
  const maxOffset = Math.max(0, rows.length - visibleRows);
  const offset = Math.min(scrollOffset, maxOffset);
  const countWidth = 11;
  const shareWidth = 7;
  const nameWidth = Math.max(12, width - countWidth - shareWidth - 4);
  const lines = [
    `${theme.fg("muted", fit(view === "projects" ? "project" : view.slice(0, -1), nameWidth))}  ${theme.fg("muted", fit(valueLabel, countWidth, true))}  ${theme.fg("muted", fit("share", shareWidth, true))}`,
    theme.fg("borderMuted", "─".repeat(Math.max(0, width))),
  ];
  for (const row of rows.slice(offset, offset + visibleRows)) {
    const amount = row.tokens;
    const share = total > 0 ? `${Math.round((amount / total) * 100)}%` : "0%";
    const name = view === "projects" ? shortPath(row.name) : row.name;
    lines.push(
      `${fit(name, nameWidth)}  ${theme.fg("accent", fit(formatCount(amount), countWidth, true))}  ${theme.fg("dim", fit(share, shareWidth, true))}`,
    );
  }
  if (rows.length === 0) lines.push(theme.fg("dim", "No data in this range."));
  if (rows.length > visibleRows) {
    lines.push(theme.fg("dim", `Rows ${offset + 1}-${Math.min(rows.length, offset + visibleRows)} of ${rows.length}`));
  }
  return lines;
}

function contextView(context: ContextInsight, width: number, theme: Theme): string[] {
  type ContextColor = Parameters<Theme["fg"]>[0];
  const colors: ContextColor[] = ["muted", "dim", "success", "accent", "borderMuted"];
  const categories = [
    ...context.categories,
    { name: "Available", tokens: context.free },
  ];
  const gridWidth = 10;
  const gridHeight = 5;
  const blockCount = gridWidth * gridHeight;
  const exactBlocks = categories.map((row) => context.limit > 0 ? (row.tokens / context.limit) * blockCount : 0);
  const allocations = exactBlocks.map(Math.floor);
  let remaining = blockCount - allocations.reduce((sum, count) => sum + count, 0);
  const allocationOrder = exactBlocks
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction);
  for (let index = 0; index < allocationOrder.length && remaining > 0; index += 1, remaining -= 1) {
    allocations[allocationOrder[index].index] += 1;
  }

  const blocks = categories.flatMap((row, index) => Array.from(
    { length: allocations[index] },
    () => theme.fg(colors[index], row.name === "Available" ? "□ " : "■ "),
  ));
  const gridLines = Array.from({ length: gridHeight }, (_, row) =>
    blocks.slice(row * gridWidth, (row + 1) * gridWidth).join("").trimEnd(),
  );
  const percent = context.limit > 0 ? (context.total / context.limit) * 100 : 0;
  const detailLines = [
    `${theme.bold("Total Usage")}  ${theme.bold(formatCount(context.total))} ${theme.fg("dim", `(${percent.toFixed(1)}%)`)}`,
    "",
    ...categories.map((category, index) => {
      const share = context.limit > 0 ? (category.tokens / context.limit) * 100 : 0;
      const icon = category.name === "Available" ? "□" : "■";
      const detail = "detail" in category && category.detail ? ` · ${category.detail}` : "";
      return `${theme.fg(colors[index], icon)} ${fit(category.name, 15)} ${theme.fg("accent", fit(formatCount(category.tokens), 9, true))} ${theme.fg("dim", fit(`${share.toFixed(1)}%`, 7, true))}${theme.fg("dim", detail)}`;
    }),
  ];

  const lines = [
    `${theme.fg("accent", theme.bold("Context Usage"))}  ${theme.fg("dim", context.model)}`,
    theme.fg("dim", context.measured
      ? "Total is provider-reported; category distribution is estimated and calibrated to it."
      : "Total and category distribution are estimated."),
    "",
  ];
  const gridCellWidth = 20;
  if (width >= 62) {
    const rowCount = Math.max(gridLines.length, detailLines.length);
    for (let index = 0; index < rowCount; index += 1) {
      lines.push(`${fit(gridLines[index] ?? "", gridCellWidth)}    ${detailLines[index] ?? ""}`);
    }
  } else {
    lines.push(...gridLines, "", ...detailLines);
  }
  if (context.roles.length > 0) {
    lines.push("", theme.fg("muted", "Messages by role"));
    lines.push(context.roles.map((row) => `${row.name} ${formatCount(row.tokens)}`).join("  ·  "));
  }
  return lines;
}

function scrollReport(lines: string[], offset: number): string[] {
  const start = Math.min(offset, Math.max(0, lines.length - 13));
  return [lines[0]!, ...lines.slice(start + 1, start + 13)];
}

export function renderInsightsPopup(
  aggregate: Aggregate,
  view: InsightsView,
  width: number,
  theme: Theme,
  context: ContextInsight,
  scrollOffset: number,
): string[] {
  const innerWidth = Math.max(40, width - 2);
  const border = (text: string) => theme.fg("borderAccent", text);
  const row = (content = "") => border("│") + fit(` ${content}`, innerWidth) + border("│");
  const body = view === "overview"
    ? overview(aggregate, innerWidth - 2, theme)
    : view === "context"
      ? contextView(context, innerWidth - 2, theme)
      : view === "cost" ? costLines(aggregate)
      : view === "actions" ? scrollReport(actionLines(aggregate), scrollOffset)
      : view === "tools" || view === "friction"
        ? scrollReport(toolLines(aggregate, view === "friction"), scrollOffset)
        : table(aggregate[view], view, innerWidth - 2, theme, scrollOffset);
  const days = aggregate.days;
  const title = `${theme.fg("accent", theme.bold("Pi Insights"))} ${theme.fg("dim", "· local session analytics")}`;
  const range = theme.fg("muted", view === "context" ? "Current session" : `Last ${days} days`);
  const titleGap = " ".repeat(Math.max(1, innerWidth - visibleWidth(title) - visibleWidth(range) - 2));
  const lines = [
    border(`╭${"─".repeat(innerWidth)}╮`),
    row(`${title}${titleGap}${range}`),
    row(tabBar(view, theme, innerWidth - 1)),
    border(`├${"─".repeat(innerWidth)}┤`),
    ...body.map((line) => row(line)),
    border(`├${"─".repeat(innerWidth)}┤`),
    row(theme.fg("dim", "q/Esc close · Tab tabs · ←/→ range · ↑/↓ scroll · 1-8 jump · r refresh")),
    border(`╰${"─".repeat(innerWidth)}╯`),
  ];
  return lines.map((line) => truncateToWidth(line, width, ""));
}
