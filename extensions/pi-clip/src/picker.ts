import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { decodePrintableKey, matchesKey, truncateToWidth } from "@earendil-works/pi-tui";

export type BlockKind = "code" | "table" | "list" | "quote";

export interface Block {
  kind: BlockKind;
  content: string;
  language?: string;
}

function tableRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function tableSeparator(line: string): boolean {
  const cells = tableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function listStart(line: string): boolean {
  return /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line);
}

export function extractBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      const marker = fence[1][0];
      const length = fence[1].length;
      const closing = new RegExp(`^\\s*${marker === "`" ? "`" : "~"}{${length},}\\s*$`);
      const start = index + 1;
      let end = start;
      while (end < lines.length && !closing.test(lines[end])) end += 1;
      blocks.push({ kind: "code", content: lines.slice(start, end).join("\n"), language: fence[2].trim() || "text" });
      index = end < lines.length ? end + 1 : end;
      continue;
    }

    if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
      let end = index + 1;
      while (end < lines.length && lines[end].trim().startsWith("|") && lines[end].trim().endsWith("|")) end += 1;
      if (end - index >= 2 && tableSeparator(lines[index + 1] ?? "")) {
        blocks.push({ kind: "table", content: lines.slice(index, end).join("\n") });
        index = end;
        continue;
      }
    }

    if (listStart(line)) {
      const start = index;
      let end = index + 1;
      while (end < lines.length) {
        const current = lines[end];
        if (listStart(current) || /^\s+\S/.test(current)) {
          end += 1;
          continue;
        }
        if (!current.trim() && end + 1 < lines.length && (listStart(lines[end + 1]) || /^\s+\S/.test(lines[end + 1]))) {
          end += 1;
          continue;
        }
        break;
      }
      blocks.push({ kind: "list", content: lines.slice(start, end).join("\n").trimEnd() });
      index = end;
      continue;
    }

    if (/^\s{0,3}>/.test(line)) {
      const start = index;
      let end = index + 1;
      while (end < lines.length && /^\s{0,3}>/.test(lines[end])) end += 1;
      blocks.push({ kind: "quote", content: lines.slice(start, end).join("\n") });
      index = end;
      continue;
    }

    index += 1;
  }

  return blocks;
}

const groups = ["quote", "code", "table", "list", "response", "prompt"] as const;
type Kind = typeof groups[number];
interface Choice { kind: Kind; content: string; language?: string; age: number }

export function choices(responses: string[], prompt?: string, only?: BlockKind): Choice[] {
  const seen = new Set<string>();
  const items: Choice[] = [];
  for (const [age, response] of responses.entries()) {
    for (const block of extractBlocks(response).reverse()) {
      if (only && block.kind !== only) continue;
      const key = block.kind + ":" + block.content;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ ...block, age });
    }
    if (!only) items.push({ kind: "response", content: response, age });
  }
  if (prompt && !only) items.push({ kind: "prompt", content: prompt, age: 0 });
  return items.sort((a, b) => groups.indexOf(a.kind) - groups.indexOf(b.kind));
}

export function cleanQuote(text: string): string {
  return text.replace(/^ {0,3}> ?/gm, "");
}

function label(item: Choice): string {
  const text = item.kind === "quote" ? cleanQuote(item.content) : item.content;
  const first = text.trim().split("\n", 1)[0] || "(empty)";
  const count = text.split("\n").length;
  const source = item.age ? " · " + item.age + " back" : "";
  const detail = item.language ? item.language + " · " : "";
  return detail + count + (count === 1 ? " line" : " lines") + source + "  " + first;
}

export async function pick(items: Choice[], ctx: ExtensionContext): Promise<Choice | undefined> {
  const rows = items.map(item => ({ item, label: label(item).replace(/[\x00-\x1f\x7f-\x9f]/g, " ") }));
  return ctx.ui.custom<Choice | undefined>((tui, theme, kb, done) => {
    let query = "";
    let selected = 0;
    let filtered = rows;
    let raw = false;
    return {
      invalidate() {},
      render(width) {
        const lines = [theme.bold("Copy · " + (query || "type to filter"))];
        const start = Math.max(0, Math.min(selected - 3, filtered.length - 8));
        let group = "";
        for (const [i, row] of filtered.slice(start, start + 8).entries()) {
          const kind = row.item.kind;
          if (kind !== group) {
            group = kind;
            lines.push(theme.fg("muted", kind.toUpperCase()));
          }
          lines.push(start + i === selected ? theme.fg("accent", "› " + row.label) : "  " + row.label);
        }
        if (!filtered.length) lines.push("No matches");
        lines.push(theme.fg("dim", "↑↓ move · Enter copy · Esc close · Tab quotes: " + (raw ? "raw" : "clean")));
        return lines.map(line => truncateToWidth(line, width));
      },
      handleInput(data) {
        if (kb.matches(data, "tui.select.cancel") || matchesKey(data, "ctrl+c")) return done(undefined);
        if (kb.matches(data, "tui.select.confirm")) {
          const item = filtered[selected]?.item;
          if (item) done(item.kind === "quote" && !raw ? { ...item, content: cleanQuote(item.content) } : item);
          return;
        }
        if (kb.matches(data, "tui.select.up")) selected = Math.max(0, selected - 1);
        else if (kb.matches(data, "tui.select.down")) selected = Math.max(0, Math.min(filtered.length - 1, selected + 1));
        else if (matchesKey(data, "tab")) raw = !raw;
        else {
          if (matchesKey(data, "backspace")) query = Array.from(query).slice(0, -1).join("");
          else {
            const text = decodePrintableKey(data) ?? data;
            if (!text || /[\x00-\x1f\x7f-\x9f]/.test(text)) return;
            query = (query + text).slice(0, 100);
          }
          const needle = query.toLowerCase();
          filtered = rows.filter(({item, label}) => (item.kind + " " + label + " " + item.content).toLowerCase().includes(needle));
          selected = 0;
        }
        tui.requestRender();
      },
    };
  }, { blocked: { kind: "question", message: "Choose text to copy" } });
}
