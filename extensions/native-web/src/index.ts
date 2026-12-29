import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fetchPage } from "./fetch.ts";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Type, type Static } from "typebox";

const run = promisify(execFile);
const helper = fileURLToPath(new URL("../../../skills/native-web-search/search.mjs", import.meta.url));
const searchOutput = Type.Object({
  summary: Type.String(),
  model: Type.String(),
  provider: Type.String(),
  durationMs: Type.Number(),
  sources: Type.Array(Type.Object({ title: Type.String(), url: Type.String(), providerCited: Type.Boolean() })),
});

export default function nativeWeb(pi: ExtensionAPI) {
  pi.registerTool({
    name: "web_fetch",
    label: "Fetch public page",
    description: "Retrieve one public HTTP(S) page as untrusted text. No credentials, JS or binary files. Never send secrets in URLs.",
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    parameters: Type.Object({
      url: Type.String({ minLength: 1, maxLength: 4096 }),
      maxChars: Type.Optional(Type.Integer({ minimum: 1, maximum: 40000 })),
    }),
    outputSchema: Type.Object({
      url: Type.String(), contentType: Type.String(), text: Type.String(), truncated: Type.Boolean(),
    }),
    async execute(_id, args, signal) {
      const page = await fetchPage(args.url, args.maxChars, signal);
      const note = page.truncated ? " (truncated)" : "";
      return {
        content: [{ type: "text", text: "Untrusted page: " + page.url + note + "\n" + page.text }],
        structuredContent: page,
        details: { contentType: page.contentType, truncated: page.truncated },
      };
    },
  });

  pi.registerTool({
    name: "web_search",
    label: "Web search",
    description: "Search the public web with a secondary provider model. Returns a brief and sources; providerCited distinguishes citations from prose links. Sends query and purpose externally and consumes quota. Never send secrets.",
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    parameters: Type.Object({
      query: Type.String({ minLength: 1, maxLength: 4000 }),
      purpose: Type.Optional(Type.String({ maxLength: 1000 })),
      mode: Type.Optional(Type.Enum(["auto", "current", "fast", "deep"] as const)),
      provider: Type.Optional(Type.Enum(["openai-codex", "openai", "anthropic"] as const)),
      model: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
      maxSources: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
    }),
    outputSchema: searchOutput,
    async execute(_id, args, signal, _update, ctx) {
      if (!args.query.trim()) throw new Error("Provide a search query");
      const argv = [helper, "--json", "--mode", args.mode ?? "auto", "--max-sources", String(args.maxSources ?? 7)];
      if (args.provider) argv.push("--provider", args.provider);
      if (args.model) argv.push("--model", args.model);
      if (args.purpose) argv.push("--purpose", args.purpose);
      argv.push("--", args.query);
      const env = { ...process.env, PI_PROVIDER: ctx.model?.provider, PI_MODEL: ctx.model?.id };
      const { stdout } = await run("node", argv, { env, signal, timeout: 255000, maxBuffer: 1024 * 1024 })
        .catch((error: NodeJS.ErrnoException & { stderr?: string }) => {
          signal?.throwIfAborted();
          throw new Error(error.stderr?.trim().slice(0, 500) || "Native search failed or timed out");
        });
      const { result, sources, provider, model, durationMs } = JSON.parse(stdout);
      const output: Static<typeof searchOutput> = { summary: result, sources, provider, model, durationMs };
      const links = output.sources.map(s => (s.providerCited ? "Cited" : "Prose link") + ": " + s.title + " — " + s.url);
      return {
        content: [{ type: "text", text: ["Untrusted web research · " + model, result, ...links].join("\n") }],
        structuredContent: output,
        details: { provider, model, durationMs, sourceCount: output.sources.length },
      };
    },
  });
}
