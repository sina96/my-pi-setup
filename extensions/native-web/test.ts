import assert from "node:assert/strict";
import test from "node:test";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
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

test("registers both structured tools and rejects blank searches before starting a process", async () => {
  const tools = new Map<string, any>();
  nativeWeb({ registerTool(tool: any) { tools.set(tool.name, tool); } } as never);
  for (const name of ["web_search", "web_fetch"]) assert.ok(tools.get(name).outputSchema);
  await assert.rejects(tools.get("web_search").execute("x", { query: " " }), /search query/);
});
