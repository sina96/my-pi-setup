import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { listPanes, openPane, paneAction, PaneLaunchError, terminalContext } from "./terminal.ts";

const rex = { kind: "rex", session: "session", pane: "parent" } as const;
const tmux = { kind: "tmux", pane: "%1" } as const;

function stub(responses: Array<{ code: number; stdout: string; stderr?: string; killed?: boolean }>) {
  const calls: [string, string[]][] = [];
  const pi = { exec: (async (command, args) => {
    calls.push([command, args]);
    const result = responses.shift();
    assert.ok(result);
    return { stderr: "", killed: false, ...result };
  }) as ExtensionAPI["exec"] };
  return { pi, calls };
}

test("prefers Rex, falls back to active tmux, and supports forcing tmux", () => {
  const env = { REX_SESSION: "session", REX_BLOCK: "parent", TMUX: "socket,1,1", TMUX_PANE: "%1" };
  assert.deepEqual(terminalContext(env, () => true), rex);
  assert.deepEqual(terminalContext(env, (name) => name === "tmux"), tmux);
  assert.deepEqual(terminalContext({ ...env, PI_TERMINAL_BACKEND: "tmux" }, () => true), tmux);
  assert.equal(terminalContext({ TMUX: "socket,1,1" }, () => true), undefined);
  assert.equal(terminalContext({}, () => true), undefined);
});

test("opens a detached tmux tab in the parent session without shell interpolation", async () => {
  const { pi, calls } = stub([{ code: 0, stdout: "$7\n" }, { code: 0, stdout: "%12\n" }]);
  const command = ["/bin/echo", "quote ' ; $(example)"] as const;
  assert.equal(await openPane(pi, tmux, { cwd: "/a b", focus: false, command, label: "test" }), "%12");
  assert.deepEqual(calls, [
    ["tmux", ["display-message", "-p", "-t", "%1", "#{session_id}"]],
    ["tmux", ["new-window", "-t", "$7:", "-n", "test", "-d", "-c", "/a b", "-P", "-F", "#{pane_id}", "--", ...command]],
  ]);
});

test("opens a tmux split next to the parent pane", async () => {
  const { pi, calls } = stub([{ code: 0, stdout: "%12\n" }]);
  assert.equal(await openPane(pi, tmux, { cwd: "/repo", split: "right", command: ["pi"] }), "%12");
  assert.deepEqual(calls.map(([cmd, args]) => [cmd, ...args.slice(0, 4)]), [["tmux", "split-window", "-t", "%1", "-h"]]);
});

test("focuses the target tmux pane after selecting its window", async () => {
  const { pi, calls } = stub([{ code: 0, stdout: "" }, { code: 0, stdout: "" }]);
  await paneAction(pi, tmux, "focus", "%12");
  assert.deepEqual(calls, [["tmux", ["select-window", "-t", "%12"]], ["tmux", ["select-pane", "-t", "%12"]]]);
});

test("propagates failure from either tmux focus command", async () => {
  const ok = { code: 0, stdout: "" };
  const fail = { code: 1, stdout: "", stderr: "target unavailable" };
  for (const responses of [[fail], [ok, fail]]) {
    await assert.rejects(paneAction(stub(responses).pi, tmux, "focus", "%12"), /target unavailable/);
  }
});

test("closes and interrupts only the target tmux pane", async () => {
  const { pi, calls } = stub([{ code: 0, stdout: "" }, { code: 0, stdout: "" }]);
  await paneAction(pi, tmux, "close", "%12");
  await paneAction(pi, tmux, "interrupt", "%13");
  assert.deepEqual(calls, [["tmux", ["kill-pane", "-t", "%12"]], ["tmux", ["send-keys", "-t", "%13", "Escape"]]]);
});

test("scopes Rex interrupt to the child pane and session", async () => {
  const { pi, calls } = stub([{ code: 0, stdout: "" }]);
  await paneAction(pi, rex, "interrupt", "child");
  assert.deepEqual(calls, [["rex", ["--autostart=false", "send-key", "-b", "child", "escape", "-s", "session"]]]);
});

test("does not retry or discard context for an ambiguous pane launch", async () => {
  const { pi, calls } = stub([{ code: 1, killed: true, stdout: "", stderr: "timed out" }]);
  await assert.rejects(openPane(pi, rex, { cwd: "/repo", split: "down", command: ["pi"] }), (error) =>
    error instanceof PaneLaunchError && error.possiblyStarted);
  assert.equal(calls.length, 1);
  assert.ok(calls[0]?.[1].includes("--split=below"));
});

test("distinguishes an unreachable terminal from an empty pane list", async () => {
  const { pi } = stub([{ code: 1, stdout: "" }, { code: 0, stdout: '{"blocks":[]}' }]);
  assert.equal(await listPanes(pi, rex), undefined);
  assert.deepEqual(await listPanes(pi, rex), new Set());
});
