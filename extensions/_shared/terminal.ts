import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export type Terminal =
  | { kind: "rex"; session: string; pane: string }
  | { kind: "tmux"; pane: string };

type Exec = Pick<ExtensionAPI, "exec">;
type OpenOptions = {
  cwd: string;
  command: readonly [string, ...string[]];
  label?: string;
  split?: "right" | "down";
  focus?: boolean;
  keepOpen?: boolean;
};

export function commandPath(name: string): string | undefined {
  return process.env.PATH?.split(delimiter).map((dir) => join(dir, name)).find((path) => {
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
}

export function terminalContext(
  env = process.env,
  hasCommand: (name: string) => unknown = commandPath,
): Terminal | undefined {
  if (env.PI_TERMINAL_BACKEND !== "tmux" && env.REX_SESSION && env.REX_BLOCK && hasCommand("rex")) {
    return { kind: "rex", session: env.REX_SESSION, pane: env.REX_BLOCK };
  }
  if (env.PI_TERMINAL_BACKEND !== "rex" && env.TMUX && /^%\d+$/.test(env.TMUX_PANE ?? "") && hasCommand("tmux")) {
    return { kind: "tmux", pane: env.TMUX_PANE! };
  }
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

export function piInvocation(): [string, ...string[]] {
  const script = process.argv[1];
  if (script && existsSync(script)) return [process.execPath, script];
  return /(?:^|[\\/])(?:node|bun)(?:\.exe)?$/i.test(process.execPath) ? ["pi"] : [process.execPath];
}

function rexArgs(terminal: Extract<Terminal, { kind: "rex" }>, args: string[]): string[] {
  return ["--autostart=false", ...args, "-s", terminal.session];
}

export class PaneLaunchError extends Error {
  readonly possiblyStarted: boolean;

  constructor(message: string, possiblyStarted: boolean) {
    super(message);
    this.possiblyStarted = possiblyStarted;
  }
}

export async function openPane(pi: Exec, terminal: Terminal, options: OpenOptions): Promise<string> {
  const { cwd, command, label, split, focus = true, keepOpen = false } = options;
  const args = terminal.kind === "rex"
    ? [...rexArgs(terminal, split
        ? ["split", "-b", terminal.pane, `--split=${split === "down" ? "below" : "right"}`, ...(label ? ["--label", label] : [])]
        : ["window", "new", ...(label ? [label] : [])]),
      "-c", cwd, "--json", "--shell=none", `--focus=${focus}`, ...(keepOpen ? ["--keep-open"] : []), "--", ...command]
    : [split ? "split-window" : "new-window", "-t", split ? terminal.pane : `${await tmuxSession(pi, terminal.pane)}:`,
      ...(split ? [split === "down" ? "-v" : "-h"] : label ? ["-n", label] : []),
      ...(!focus ? ["-d"] : []), "-c", cwd, "-P", "-F", "#{pane_id}", "--",
      ...(keepOpen ? ["sh", "-c", '"$@"; printf "\\nPress Enter to close..."; read -r _', "sh", ...command] : command.length === 1 ? ["/usr/bin/env", ...command] : command)];
  const result = await pi.exec(terminal.kind, args, { timeout: 15_000 });
  if (result.code !== 0 || result.killed) {
    const message = (result.stderr.trim() || result.stdout.trim() || `${terminal.kind} could not open a pane`).slice(0, 500);
    throw new PaneLaunchError(message, Boolean(result.killed) || /timed? out|deadline exceeded/i.test(message));
  }
  if (terminal.kind === "tmux" && /^%\d+$/.test(result.stdout.trim())) return result.stdout.trim();
  if (terminal.kind === "rex") {
    try {
      const id: unknown = JSON.parse(result.stdout).block_ids?.[0];
      if (typeof id === "string" && id) return id;
    } catch { /* malformed response after launch */ }
  }
  throw new PaneLaunchError(`${terminal.kind} did not return the new pane ID`, true);
}

async function tmuxSession(pi: Exec, pane: string): Promise<string> {
  const result = await pi.exec("tmux", ["display-message", "-p", "-t", pane, "#{session_id}"], { timeout: 5_000 });
  const id = result.stdout.trim();
  if (result.code !== 0 || !/^\$\d+$/.test(id)) throw new Error("Could not resolve the parent tmux session");
  return id;
}

export async function paneAction(pi: Exec, terminal: Terminal, action: "focus" | "close" | "interrupt", pane: string): Promise<void> {
  const args = terminal.kind === "rex"
    ? rexArgs(terminal, action === "focus" ? ["focus", pane] : action === "close" ? ["block", "close", pane] : ["send-key", "-b", pane, "escape"])
    : action === "focus" ? ["select-window", "-t", pane] : action === "close" ? ["kill-pane", "-t", pane] : ["send-keys", "-t", pane, "Escape"];
  const result = await pi.exec(terminal.kind, args, { timeout: 5_000 });
  if (result.code !== 0) throw new Error(result.stderr.trim() || `Could not ${action} ${terminal.kind} pane`);
  if (terminal.kind === "tmux" && action === "focus") {
    const selected = await pi.exec("tmux", ["select-pane", "-t", pane], { timeout: 5_000 });
    if (selected.code !== 0) throw new Error(selected.stderr.trim() || "Could not select tmux pane");
  }
}

export async function openFilePane(pi: Exec, cwd: string, action: "bat" | "nvim", path: string, line?: number): Promise<void> {
  const terminal = terminalContext();
  if (!terminal) throw new Error("Pane actions require Rex or an active tmux pane");
  const [preferred, alternate] = action === "bat" ? ["bat", "cat"] : ["nvim", "vim"];
  const primary = commandPath(preferred);
  const binary = primary ?? commandPath(alternate);
  if (!binary) throw new Error(`Neither ${preferred} nor ${alternate} was found in PATH`);
  const args = action === "bat"
    ? primary ? ["--paging=always", ...(line ? ["--highlight-line", String(line)] : [])] : []
    : line ? [`+${line}`] : [];
  await openPane(pi, terminal, { cwd, split: "right", command: [binary, ...args, "--", path], keepOpen: action === "bat" && !primary });
}

/** A successful listing can prove absence; a failed connection cannot. */
export async function listPanes(pi: Exec, terminal: Terminal): Promise<Set<string> | undefined> {
  const result = await pi.exec(terminal.kind, terminal.kind === "rex"
    ? rexArgs(terminal, ["block", "ls", "--json"])
    : ["list-panes", "-a", "-F", "#{pane_id}"], { timeout: 5_000 });
  if (result.code !== 0) return;
  if (terminal.kind === "tmux") return new Set(result.stdout.trim().split("\n").filter(Boolean));
  try {
    const { blocks } = JSON.parse(result.stdout);
    if (Array.isArray(blocks) && blocks.every((block) => typeof block.block_id === "string")) {
      return new Set(blocks.map((block) => block.block_id));
    }
  } catch { /* unknown response */ }
}
