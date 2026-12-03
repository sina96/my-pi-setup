import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { aggregate, scanSessions } from "../../extensions/session-insights/src/scan.ts";

try {
  const { values } = parseArgs({ options: {
    days: { type: "string", default: "30" },
    sessions: { type: "string" },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log("Usage: node usage.mts [--days 1-365] [--sessions <directory>]");
  } else {
    const days = Number(values.days);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error("--days must be an integer from 1 to 365");
    const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
    const root = resolve((values.sessions ?? join(agentDir, "sessions")).replace(/^~(?=\/|$)/, homedir()));
    const data = await scanSessions(root);
    const { dailyTokens, dailyTurns: _, models, projects, tools, ...totals } = aggregate(data, days);
    console.log(JSON.stringify({
      ...totals,
      generatedAt: data.generatedAt,
      daysWithRecordedTokens: dailyTokens.filter((tokens) => tokens > 0).length,
      models: models.slice(0, 10),
      projects: projects.slice(0, 10),
      tools: tools.slice(0, 15),
    }, null, 2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
