import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CONFIG } from "../src/config.ts";
import {
  buildChildArgs,
  buildContextDocument,
  buildNativeBridgeMessage,
  buildParentContextMessage,
  createPayload,
  isBtwPayload,
} from "../src/core.ts";
import { fixturePayloadOptions } from "./fixtures.ts";

test("buildContextDocument preserves metadata and serialized conversation", () => {
  const document = buildContextDocument(
    {
      generatedAt: "2026-07-15T00:00:00.000Z",
      cwd: "/tmp/project with spaces",
      session: "/tmp/session.jsonl",
      model: "provider/model",
    },
    "User: hello\nAssistant: hi",
  );

  assert.match(document, /Parent cwd: \/tmp\/project with spaces/);
  assert.match(document, /Parent model: provider\/model/);
  assert.match(
    document,
    /<parent-conversation>\nUser: hello\nAssistant: hi\n<\/parent-conversation>/,
  );
});

test("buildParentContextMessage creates one reference user message", () => {
  const message = buildParentContextMessage("# Snapshot");
  assert.equal(message.role, "user");
  assert.equal(message.timestamp, 0);
  assert.deepEqual(message.content, [
    {
      type: "text",
      text: "The following Markdown document is a read-only snapshot of the parent session. Use it as reference context for this side conversation.\n\n# Snapshot",
    },
  ]);
});

test("buildChildArgs sets the Pi launch flags", () => {
  const args = buildChildArgs(
    {
      paneName: "btw-abc123",
      cwd: "/tmp/project",
      payloadPath: "/tmp/payload.json",
      model: "provider/model",
      thinkingLevel: "high",
      toolMode: "read-only",
      activeTools: ["read", "bash"],
      split: "right",
    },
  );

  assert.deepEqual(args, [
    "--no-session",
    "--model",
    "provider/model",
    "--thinking",
    "high",
    "--no-mcp",
    "--tools",
    "read,grep,find,ls",
  ]);
});

test("buildChildArgs explicitly loads the local extension in the child", () => {
  const args = buildChildArgs(
    {
      paneName: "btw-abc123",
      cwd: "/tmp/project",
      payloadPath: "/tmp/payload.json",
      model: "provider/model",
      thinkingLevel: "high",
      toolMode: "none",
      activeTools: [],
      split: "right",
      extensionPath: "/repo/extensions/pi-btw/src/index.ts",
    },
  );
  const extensionIndex = args.indexOf("--extension");
  assert.deepEqual(args.slice(extensionIndex, extensionIndex + 2), [
    "--extension",
    "/repo/extensions/pi-btw/src/index.ts",
  ]);
});

test("buildChildArgs appends the launch-draft sentinel as the child's initial message", () => {
  const options = {
    paneName: "btw-abc123",
    cwd: "/tmp/project",
    payloadPath: "/tmp/payload.json",
    model: "provider/model",
    thinkingLevel: "high",
    toolMode: "none" as const,
    activeTools: [],
    split: "right" as const,
  };
  // The sentinel must be the final positional argument, after every flag,
  // so pi treats it as the initial message processed after initial render.
  const args = buildChildArgs(
    { ...options, initialMessage: "/btw --launch-draft" },
  );
  assert.equal(args.at(-1), "/btw --launch-draft");
  assert.equal(args.at(-2), "--no-tools");
  // Without an initial message nothing is appended.
  assert.equal(buildChildArgs(options).at(-1), "--no-tools");
});

test("buildChildArgs passes the exact parent tool set for inherit mode", () => {
  const options = {
    paneName: "btw-abc123",
    cwd: "/tmp/project",
    payloadPath: "/tmp/payload.json",
    model: "provider/model",
    thinkingLevel: "high",
    toolMode: "inherit" as const,
    activeTools: ["read", "bash", "edit"],
    split: "right" as const,
  };
  const args = buildChildArgs(options);
  assert.deepEqual(args.slice(-2), ["--tools", "read,bash,edit"]);
  assert.equal(
    buildChildArgs({ ...options, activeTools: [] }).at(-1),
    "--no-tools",
  );
});

test("buildNativeBridgeMessage keeps side-pane policy in the suffix", () => {
  const message = buildNativeBridgeMessage("instructions here");
  assert.equal(message.role, "user");
  const text = (message.content as Array<{ text: string }>)[0]?.text ?? "";
  assert.match(text, /read-only snapshot of the parent session/);
  assert.match(text, /instructions here/);
});

test("payload creation and validation are versioned", () => {
  const payload = createPayload(fixturePayloadOptions());
  assert.equal(isBtwPayload(payload), true);
  assert.ok(payload.launchId.length > 0);
  assert.ok(payload.capability.length >= 64);
  assert.notEqual(
    createPayload(fixturePayloadOptions()).capability,
    payload.capability,
  );
  assert.equal(isBtwPayload({ ...payload, version: 2 }), false);
  assert.equal(isBtwPayload({ ...payload, parentPaneId: 5 }), false);
  assert.equal(isBtwPayload({ ...payload, parentPaneId: null }), true);
  assert.equal(isBtwPayload({ ...payload, draftQuestion: null }), false);
  assert.equal(isBtwPayload({ ...payload, capability: "short" }), false);
  assert.equal(
    isBtwPayload({ ...payload, messages: [{ notRole: true }] }),
    false,
  );
  assert.equal(
    isBtwPayload({
      ...payload,
      config: { ...payload.config, tools: "write-only" },
    }),
    false,
  );
});
