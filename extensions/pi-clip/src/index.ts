// Inspired by and substantially simplified from bigboss2063/pi-clip.
// Local changes: searchable picker, no shortcut, whole-table copies, prompt copy, and guarded conversation copy.
import {
  copyToClipboard,
  type ExtensionAPI,
  type ExtensionContext,
  type SessionEntry,
} from "@earendil-works/pi-coding-agent";

import { choices, cleanQuote, extractBlocks, pick, type Block, type BlockKind } from "./picker.ts";

function textContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part): part is { type: "text"; text: string } =>
      Boolean(part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string"))
    .map((part) => part.text)
    .join("\n");
}

function latestText(entries: SessionEntry[], role: "assistant" | "user"): string | undefined {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry.type !== "message" || entry.message.role !== role) continue;
    if (entry.message.role === "assistant" && entry.message.stopReason === "aborted" && entry.message.content.length === 0) continue;
    const text = textContent(entry.message.content).trim();
    if (text) return text;
  }
  return undefined;
}

function conversation(entries: SessionEntry[]): string {
  const sections: string[] = [];
  for (const entry of entries) {
    if (entry.type !== "message" || (entry.message.role !== "user" && entry.message.role !== "assistant")) continue;
    const text = textContent(entry.message.content).trim();
    if (!text) continue;
    sections.push(`## ${entry.message.role === "user" ? "User" : "Assistant"}\n\n${text}`);
  }
  return sections.join("\n\n---\n\n");
}

async function copy(text: string, label: string, ctx: ExtensionContext): Promise<void> {
  try {
    await copyToClipboard(text);
    const lines = text.split("\n").length;
    ctx.ui.notify(`Copied ${label} · ${lines} line${lines === 1 ? "" : "s"} · ${text.length.toLocaleString()} chars`, "info");
  } catch (error) {
    ctx.ui.notify(`Clipboard copy failed: ${error instanceof Error ? error.message : String(error)}`, "error");
  }
}

function parseIndex(value: string, count: number): number | undefined {
  if (!/^\d+$/.test(value)) return undefined;
  const index = Number(value) - 1;
  return index >= 0 && index < count ? index : undefined;
}

function parseRange(value: string, total: number): { start: number; end: number } | { error: string } {
  const single = /^(\d+)$/.exec(value.trim());
  const pair = /^(\d+)\s*[-,]\s*(\d+)$/.exec(value.trim());
  if (!single && !pair) return { error: "Use a line number or inclusive range such as 4-9" };
  const first = Number(single?.[1] ?? pair![1]);
  const second = Number(single?.[1] ?? pair![2]);
  const start = Math.min(first, second);
  const end = Math.max(first, second);
  if (start < 1 || end > total) return { error: `Line range must be within 1-${total}` };
  return { start: start - 1, end: end - 1 };
}

export default function piClip(pi: ExtensionAPI) {
  pi.registerCommand("clip", {
    description: "Copy a precise part of the last response: code, table, list, quote, lines, prompt, or conversation",
    getArgumentCompletions: (prefix) => {
      const commands = ["recent", "code", "table", "list", "quote", "lines", "response", "prompt", "conversation"];
      const matches = commands.filter((command) => command.startsWith(prefix.toLowerCase()));
      return matches.length ? matches.map((command) => ({ value: command, label: command })) : null;
    },
    handler: async (args, ctx) => {
      if (ctx.hasUI) pi.events?.emit("session-insights:activation", "/clip");
      const entries = ctx.sessionManager.getBranch();
      const tokens = args.trim().split(/\s+/).filter(Boolean);
      const command = tokens[0]?.toLowerCase() ?? "";

      if (command === "prompt") {
        const text = latestText(entries, "user");
        if (text) await copy(text, "last prompt", ctx);
        else ctx.ui.notify("No user prompt to copy", "warning");
        return;
      }
      if (command === "conversation" || command === "all") {
        const text = conversation(entries);
        if (!text) {
          ctx.ui.notify("No conversation to copy", "warning");
          return;
        }
        if (ctx.mode !== "tui") {
          ctx.ui.notify("Full-conversation copy requires interactive confirmation", "warning");
          return;
        }
        if (!await ctx.ui.confirm("Copy full conversation?", "This may include prompts, code, paths, or secrets from the entire session branch.")) return;
        await copy(text, "full conversation", ctx);
        return;
      }

      const response = latestText(entries, "assistant");
      if (!response) {
        ctx.ui.notify("No assistant response to copy", "warning");
        return;
      }
      if (command === "response" || command === "last") {
        await copy(response, "last response", ctx);
        return;
      }
      if (command === "lines") {
        const lines = response.split("\n");
        let rangeText = tokens.slice(1).join(" ");
        if (!rangeText && ctx.mode === "tui") {
          rangeText = await ctx.ui.input(`Copy lines · response has ${lines.length}`, "for example 4-9") ?? "";
        }
        if (!rangeText) {
          ctx.ui.notify("Usage: /clip lines N or /clip lines N-M", "warning");
          return;
        }
        const range = parseRange(rangeText, lines.length);
        if ("error" in range) {
          ctx.ui.notify(range.error, "warning");
          return;
        }
        await copy(lines.slice(range.start, range.end + 1).join("\n"), `lines ${range.start + 1}-${range.end + 1}`, ctx);
        return;
      }

      const blocks = extractBlocks(response);
      if (!command || command === "recent") {
        if (!command && !blocks.length) return copy(response, "last response", ctx);
        if (ctx.mode !== "tui") {
          ctx.ui.notify("The picker requires interactive mode; use /clip response or /clip <type> <number>", "warning");
          return;
        }
        const responses = [response];
        if (command === "recent") {
          responses.length = 0;
          for (let i = entries.length - 1; i >= 0 && responses.length < 5; i--) {
            const text = latestText([entries[i]], "assistant");
            if (text) responses.push(text);
          }
        }
        const item = await pick(choices(responses, latestText(entries, "user")), ctx);
        if (item) await copy(item.content, item.kind, ctx);
        return;
      }

      const kind = command as BlockKind;
      if (!["code", "table", "list", "quote"].includes(kind)) {
        ctx.ui.notify("Usage: /clip [recent|code|table|list|quote|lines|response|prompt|conversation] [number]", "warning");
        return;
      }
      const matching = blocks.filter((block) => block.kind === kind);
      if (matching.length === 0) {
        ctx.ui.notify(`No ${kind} blocks in the last response`, "warning");
        return;
      }
      let selected: Block | undefined;
      if (tokens[1]) {
        const index = parseIndex(tokens[1], matching.length);
        if (index === undefined) {
          ctx.ui.notify(`${kind} number must be within 1-${matching.length}`, "warning");
          return;
        }
        selected = matching[index];
      } else if (matching.length === 1) {
        const block = matching[0];
        selected = kind === "quote" ? { ...block, content: cleanQuote(block.content) } : block;
      } else if (ctx.mode === "tui") {
        const item = await pick(choices([response], undefined, kind), ctx);
        if (item) await copy(item.content, item.kind, ctx);
        return;
      } else ctx.ui.notify("Specify a block number outside interactive mode", "warning");
      if (selected) await copy(selected.content, `${kind} block`, ctx);
    },
  });
}
