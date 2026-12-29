import { lookup } from "node:dns";
import { get as httpGet, type IncomingMessage } from "node:http";
import { get as httpsGet } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Parser } from "htmlparser2";
import ipaddr from "ipaddr.js";

const MAX_BYTES = 2 * 1024 * 1024;

export function publicAddress(address: string): boolean {
  if (!isIP(address)) return false;
  const ip = ipaddr.parse(address);
  return ip.range() === "unicast" && (ip.kind() === "ipv4" || (ip.toByteArray()[0] & 0xe0) === 0x20);
}

export function checkUrl(url: URL): void {
  const host = url.hostname.replace(/\.$/, "");
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      !host.includes(".") || isIP(host) || host.startsWith("[") || /\.(local|localhost|internal|home|lan)$/i.test(host)) {
    throw new Error("Expected a public HTTP(S) hostname on its default port, without credentials");
  }
}

function request(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  // Check and pin the actual connection address. Never pool sockets across requests.
  const get = url.protocol === "https:" ? httpsGet : httpGet;
  return new Promise((resolve, reject) => {
    const options = {
      signal, agent: false as const, autoSelectFamily: false,
      headers: {
        "User-Agent": "PiNativeWeb/1.0",
        Accept: "text/html, text/plain, text/markdown, application/json",
        "Accept-Encoding": "identity",
      },
      lookup: ((hostname, _options, callback) => {
        lookup(hostname, { all: true, order: "ipv4first" }, (error, addresses) => {
          if (error) return callback(error, "", 4);
          if (!addresses.length || addresses.some(a => !publicAddress(a.address))) {
            return callback(new Error("Non-public web destination blocked"), "", 4);
          }
          callback(null, addresses[0].address, addresses[0].family);
        });
      }) satisfies LookupFunction,
    };
    get(url, options, resolve).on("error", reject);
  });
}

export function htmlText(input: string): string {
  const hidden = new Set(["script", "style", "template", "noscript", "svg"]);
  const breaks = new Set(["p", "li", "br", "div", "section", "tr", "pre", "title", "h1", "h2", "h3", "h4", "h5", "h6"]);
  const parts: string[] = [];
  let depth = 0;
  const parser = new Parser({
    onopentag(name) {
      if (hidden.has(name)) depth++;
      if (!depth && breaks.has(name)) parts.push("\n");
    },
    onclosetag(name) {
      if (hidden.has(name)) depth--;
      if (!depth && breaks.has(name)) parts.push("\n");
      if (!depth && (name === "td" || name === "th")) parts.push(" ");
    },
    ontext(text) { if (!depth) parts.push(text); },
  });
  parser.end(input);
  return parts.join("").replace(/[ \t]+/g, " ").replace(/ *\n[ \n]*/g, "\n").trim();
}

export async function fetchPage(input: string, maxChars = 15000, cancel?: AbortSignal, send = request) {
  let url = new URL(input);
  const timeout = AbortSignal.timeout(20000);
  const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
  for (let hop = 0; hop <= 4; hop++) {
    checkUrl(url);
    signal.throwIfAborted();
    const response = await send(url, signal);
    try {
      const status = response.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        const next = new URL(response.headers.location, url);
        if (url.protocol === "https:" && next.protocol !== "https:") throw new Error("Insecure redirect blocked");
        url = next;
        continue;
      }
      if (status < 200 || status >= 300) throw new Error(`Web request failed: HTTP ${status}`);
      const type = response.headers["content-type"]?.split(";")[0].trim().toLowerCase() ?? "";
      if (!/^(?:text\/(?:plain|html|markdown|csv|xml)|application\/(?:json|xml|xhtml\+xml))$/.test(type)) {
        throw new Error("Unsupported web content type");
      }
      if ((response.headers["content-encoding"] ?? "identity") !== "identity") throw new Error("Unsupported content encoding");
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of response) {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) throw new Error("Page exceeds 2 MiB limit");
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const text = type.includes("html") ? htmlText(raw) : raw;
      return { url: url.href, contentType: type, text: text.slice(0, maxChars), truncated: text.length > maxChars };
    } finally {
      response.destroy();
    }
  }
  throw new Error("Too many web redirects");
}
