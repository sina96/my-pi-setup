import assert from "node:assert/strict";
import test from "node:test";
import dns from "node:dns";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { Agent, type IncomingMessage } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import type { LookupFunction } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex, Readable } from "node:stream";
import { checkUrl, fetchPage, publicAddress } from "./src/fetch.ts";
import nativeWeb from "./src/index.ts";

test("rejects local destinations and credentials, including normalized IP forms", () => {
  for (const raw of ["file:///etc/hosts", "http://localhost", "http://127.1", "http://2130706433",
    "https://user@example.com", "http://example.com:8080", "http://[::1]", "https://host.local"]) {
    assert.throws(() => checkUrl(new URL(raw)));
  }
  for (const address of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "::ffff:127.0.0.1", "fc00::1", "100.64.0.1"]) {
    assert.equal(publicAddress(address), false);
  }
  assert.ok(publicAddress("1.1.1.1"));
  assert.ok(publicAddress("2606:4700:4700::1111"));
});

function response(body: string, type = "text/html", location?: string) {
  return Object.assign(Readable.from([Buffer.from(body)]), {
    statusCode: location ? 302 : 200, headers: { "content-type": type, location },
  }) as unknown as IncomingMessage;
}

test("default fetch checks all DNS answers before connecting to the pinned address", async (t) => {
  const host = "docs.example.org";
  const connected: string[] = [];
  let answers: string[] = [];
  const resolver = t.mock.method(dns, "lookup", (name: string, options: dns.LookupOptions, done: Function) => {
    assert.equal(name, host);
    assert.equal(options.all, true);
    done(null, answers.map(address => ({ address, family: 4 })));
  });
  syncBuiltinESMExports();
  t.after(() => { resolver.mock.restore(); syncBuiltinESMExports(); });

  // Exercise the real HTTP request and its lookup hook, but never open a socket.
  t.mock.method(Agent.prototype, "createConnection", (options: { host: string; lookup: LookupFunction }, done: Function) => {
    options.lookup(options.host, {}, (error, address) => {
      if (error) return done(error);
      assert.equal(typeof address, "string");
      connected.push(String(address));
      done(null, new Duplex({
        read() {},
        write(_chunk, _encoding, callback) {
          this.push("HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\n\r\nok");
          callback();
        },
      }));
    });
  });
  const page = () => fetchPage("http://" + host);
  for (answers of [["127.0.0.1"], ["1.1.1.1", "10.0.0.1"]]) {
    await assert.rejects(page(), /Non-public web destination blocked/);
    assert.deepEqual(connected, []);
  }
  answers = ["1.1.1.1", "8.8.8.8"];
  assert.equal((await page()).text, "ok");
  assert.deepEqual(connected, ["1.1.1.1"]);
});

test("rechecks redirects, bounds responses and strips hidden HTML", async () => {
  const page = (html: string) => fetchPage("https://example.com", 6, undefined, async () => response(html));
  const result = await page("<script>secret</script><p>A &amp; B</p><p>C</p>");
  assert.equal(result.text, "A & B\n");
  assert.equal(result.truncated, true);
  await assert.rejects(page("a".repeat(2097153)), /2 MiB/);
  const redirect = async () => response("", "text/html", "https://127.0.0.1/");
  await assert.rejects(fetchPage("https://example.com", 100, undefined, redirect), /public/);
  await assert.rejects(fetchPage("https://example.com", 100, AbortSignal.abort(), redirect), /abort/i);
});

test("registered web_search rejects blank queries and preserves CLI citations", async (t) => {
  const tools = new Map<string, any>();
  nativeWeb({ registerTool(tool: any) { tools.set(tool.name, tool); } } as never);
  for (const name of ["web_search", "web_fetch"]) assert.ok(tools.get(name).outputSchema);
  const search = tools.get("web_search");
  await assert.rejects(search.execute("x", { query: " " }), /search query/);

  const root = await mkdtemp(join(tmpdir(), "pi-web-tool-"));
  const previous = process.env.PI_SDK_MODULE_PATH;
  t.after(async () => {
    if (previous === undefined) delete process.env.PI_SDK_MODULE_PATH;
    else process.env.PI_SDK_MODULE_PATH = previous;
    await rm(root, { recursive: true, force: true });
  });
  const sdk = join(root, "sdk.mjs");
  await writeFile(sdk, `
    export const getAgentDir = () => ${JSON.stringify(root)};
    export const ModelRuntime = { create: () => ({
      getModels: () => [{ id: "fixture", provider: "anthropic", api: "anthropic-messages" }],
      hasConfiguredAuth: () => true,
      getAuth: () => ({ auth: { apiKey: "fixture-key" } }),
      settleCredentialWrites() {},
    }) };
    globalThis.fetch = async () => Response.json({ stop_reason: "end_turn", content: [
      { type: "web_search_tool_result", content: [{ url: "https://example.org/doc" }] },
      { type: "text", text: "Brief https://example.org/extra", citations: [{ title: "Doc", url: "https://example.org/doc" }] },
    ] });
  `);
  process.env.PI_SDK_MODULE_PATH = sdk;
  const { structuredContent } = await search.execute("x", { query: "fixture" }, undefined, undefined,
    { model: { provider: "anthropic", id: "fixture" } });
  assert.equal(structuredContent.summary, "Brief https://example.org/extra");
  assert.deepEqual(structuredContent.sources, [
    { title: "Doc", url: "https://example.org/doc", providerCited: true },
    { title: "example.org", url: "https://example.org/extra", providerCited: false },
  ]);
});
