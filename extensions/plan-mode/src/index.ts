import type {
  AssistantMessage,
  TextContent,
} from "@earendil-works/pi-ai";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

type PlanMode = "off" | "plan" | "execute";

interface PlanState {
  mode: PlanMode;
  plan: string;
}

const ENTRY_TYPE = "simply-plan-mode";
const SHORTCUT = "ctrl+shift+l";
const READ_ONLY_TOOLS = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "bash",
  "ask_user",
  "simply_find",
  "simply_grep",
  "fffind",
  "ffgrep",
  "fff-multi-grep",
  "web_search",
  "web_fetch",
  "fetch_content",
  "get_search_content",
]);

const PLAN_PROMPT = `You are in PLAN mode.

Produce a concrete implementation plan, but do not modify files or project state. Reuse conversation and tool evidence; inspect only relevant project state that is missing or may have changed. Use only read-only tools. If a material requirement is ambiguous, use ask_user when available or ask one focused question in plain text.

For substantial work, suggest draft-spec if available; keep drafts in chat while PLAN is read-only. If the user asks for grilling, load the available grilling skill and wait for their decisions before finalizing the plan. Offer a grilling session when unresolved trade-offs could change the design. During the interview, ask the next question instead of capturing a premature plan.

When the plan is ready, end with a section headed "## Plan". Use that heading only for a plan ready for approval, not for interim notes or unanswered questions. Make each step self-contained: name relevant files, describe exact changes, note important constraints, and include validation commands. Do not claim to have implemented anything.`;

function executePrompt(plan: string): string {
  return `You are in EXECUTE mode. Implement the approved plan below. Work through every step, validate the result, and call plan_complete only after all steps are complete. If the plan is invalidated by new evidence, stop and explain rather than silently changing its intent.

<approved_plan>
${plan}
</approved_plan>`;
}

function extractAssistantText(messages: unknown[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index] as AssistantMessage;
    if (message?.role !== "assistant") continue;
    if (message.stopReason !== "stop") return undefined;
    const text = message.content
      .filter((part): part is TextContent => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
    const lines = text.split(/\r?\n/);
    let fence: string | undefined;
    let start = -1;
    let end = lines.length;
    for (let i = 0; i < lines.length; i++) {
      const marker = lines[i]!.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1]!.startsWith(fence) && !marker[2]!.trim()) fence = undefined;
        continue;
      }
      if (fence) continue;
      if (start >= 0 && /^ {0,3}#{1,2}(?:[ \t]|$)/.test(lines[i]!)) {
        end = i;
        break;
      }
      if (start < 0 && /^## Plan[ \t]*$/.test(lines[i]!)) start = i;
    }
    return start >= 0 && lines.slice(start + 1, end).some((line) => line.trim())
      ? lines.slice(start, end).join("\n").trimEnd()
      : undefined;
  }
  return undefined;
}

export function isSafeBash(command: string): boolean {
  if (!command.trim()) return false;
  if (/[;><`]|\$\(|\n/.test(command)) return false;
  if (/\b(?:rm|mv|cp|chmod|chown|touch|mkdir|rmdir|kill|sudo|tee)\b/.test(command)) return false;
  if (/(?:--exec(?:-batch)?\b|--pre\b|-delete\b|-exec\b|-ok\b|-fprint\b|-fls\b)/.test(command)) return false;

  const safeCommand = /^\s*(?:pwd|ls|find|fd|rg|grep|cat|head|tail|wc|stat|file|which|type|realpath)\b/;
  const safeGit = /^\s*git\s+(?:status|diff|log|show|branch\s+--show-current|rev-parse|ls-files)\b/;
  const unsafeGitOption = /(?:^|\s)(?:--output(?:=|\s|$)|-o(?:=|\s|$)|--ext-diff\b|--textconv\b)/;
  return command.split(/\|/).every((part) => {
    if (safeCommand.test(part)) return true;
    return safeGit.test(part) && !unsafeGitOption.test(part);
  });
}

export default function planMode(pi: ExtensionAPI) {
  let state: PlanState = { mode: "off", plan: "" };

  const persist = () => pi.appendEntry(ENTRY_TYPE, { ...state });

  const restore = (ctx: ExtensionContext) => {
    state = { mode: "off", plan: "" };
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type !== "custom" || entry.customType !== ENTRY_TYPE) continue;
      const data = entry.data as Partial<PlanState> | undefined;
      if (data?.mode === "off" || data?.mode === "plan" || data?.mode === "execute") {
        state = { mode: data.mode, plan: typeof data.plan === "string" ? data.plan : "" };
      }
    }
  };

  const updateUi = (ctx: ExtensionContext) => {
    (globalThis as Record<string, unknown>).__simplyPlanMode = { mode: state.mode };
    pi.events.emit("plan-mode:state", { mode: state.mode });
    if (!ctx.hasUI) return;
    if (state.mode === "off") {
      ctx.ui.setStatus("plan-mode", undefined);
      ctx.ui.setWidget("plan-mode", undefined);
      return;
    }
    const label = state.mode === "plan" ? "PLAN · read-only" : "EXECUTE · approved plan";
    const color = state.mode === "plan" ? "accent" : "success";
    ctx.ui.setStatus("plan-mode", ctx.ui.theme.fg(color, label));
    ctx.ui.setWidget("plan-mode", [ctx.ui.theme.fg(color, `◆ ${label}`)]);
  };

  const goalIsActive = () =>
    ((globalThis as Record<string, unknown>).__simplyGoal as { active?: boolean } | undefined)?.active === true;

  const enterPlan = (ctx: ExtensionContext, preservePlan = false) => {
    if (goalIsActive()) {
      ctx.ui.notify("Pause or finish the active goal before entering plan mode", "warning");
      return;
    }
    state = { mode: "plan", plan: preservePlan ? state.plan : "" };
    persist();
    updateUi(ctx);
    ctx.ui.notify("Plan mode: read-only exploration", "info");
  };

  const enterExecute = (ctx: ExtensionContext) => {
    if (goalIsActive()) {
      ctx.ui.notify("Pause or finish the active goal before entering execute mode", "warning");
      return false;
    }
    if (!state.plan.trim()) {
      ctx.ui.notify("No captured plan yet. Finish a planning turn first.", "warning");
      return false;
    }
    state.mode = "execute";
    persist();
    updateUi(ctx);
    ctx.ui.notify("Execute mode active", "info");
    return true;
  };

  const enterOff = (ctx: ExtensionContext, message = "Plan mode off") => {
    state.mode = "off";
    persist();
    updateUi(ctx);
    ctx.ui.notify(message, "info");
  };

  pi.registerTool({
    name: "plan_complete",
    label: "Plan Complete",
    description: "Finish the active approved plan directly, not via codemode. Call only in EXECUTE mode after every plan step and validation are complete.",
    exposure: "model-only",
    parameters: Type.Object({}),
    async execute(_id, _params, _signal, _update, ctx) {
      if (state.mode !== "execute") throw new Error("plan_complete is only available in execute mode");
      enterOff(ctx, "Plan complete");
      return {
        content: [{ type: "text", text: "Plan completed. Execute mode is now off." }],
        details: { completed: true },
        terminate: true,
      };
    },
  });

  pi.on("session_start", (event, ctx) => {
    restore(ctx);
    if (event.reason === "startup" && pi.getFlag("plan") === true) {
      enterPlan(ctx, false);
      return;
    }
    updateUi(ctx);
  });

  pi.on("before_agent_start", (event) => {
    if (state.mode === "plan") {
      // The previous draft already exists in the conversation. Keeping it out
      // of the system prompt preserves a stable provider-cache prefix.
      return { systemPrompt: `${event.systemPrompt}\n\n${PLAN_PROMPT}` };
    }
    if (state.mode === "execute") {
      return { systemPrompt: `${event.systemPrompt}\n\n${executePrompt(state.plan)}` };
    }
  });

  pi.on("tool_call", (event) => {
    if (event.toolName === "plan_complete" && state.mode !== "execute") {
      return { block: true, reason: "plan_complete is only allowed in execute mode" };
    }
    if (state.mode !== "plan") return;
    if (!READ_ONLY_TOOLS.has(event.toolName)) {
      return {
        block: true,
        reason: `Plan mode blocked non-read-only tool: ${event.toolName}`,
      };
    }
    if (event.toolName === "bash") {
      const command = String((event.input as { command?: unknown }).command ?? "");
      if (!isSafeBash(command)) {
        return { block: true, reason: `Plan mode blocked a non-read-only command: ${command}` };
      }
    }
  });

  pi.on("agent_end", (event, ctx) => {
    if (state.mode !== "plan") return;
    const plan = extractAssistantText(event.messages) ?? "";
    if (!plan && !state.plan) return;
    state.plan = plan;
    persist();
    updateUi(ctx);
    if (plan && ctx.hasUI) ctx.ui.notify("Plan captured. Run /plan execute or ask for refinement.", "info");
  });

  pi.on("session_tree", (_event, ctx) => {
    restore(ctx);
    updateUi(ctx);
  });

  pi.registerCommand("plan", {
    description: "Plan workflow: /plan [on|execute|off|status]",
    handler: async (args, ctx) => {
      if (ctx.hasUI) pi.events?.emit("session-insights:activation", "/plan");
      const action = args.trim().toLowerCase();
      if (!action) {
        if (state.mode === "off") enterPlan(ctx);
        else enterOff(ctx);
        return;
      }
      if (action === "on") {
        enterPlan(ctx);
        return;
      }
      if (action === "execute") {
        enterExecute(ctx);
        return;
      }
      if (action === "off") {
        enterOff(ctx);
        return;
      }
      if (action === "status") {
        ctx.ui.notify(
          `Plan mode: ${state.mode}${state.plan ? ` · ${state.plan.length} captured characters` : " · no captured plan"}`,
          "info",
        );
        return;
      }
      ctx.ui.notify("Usage: /plan [on|execute|off|status]", "warning");
    },
  });

  pi.registerShortcut(SHORTCUT, {
    description: "Toggle plan mode",
    handler: async (ctx) => {
      if (ctx.hasUI) pi.events?.emit("session-insights:activation", "plan-shortcut");
      if (state.mode === "off") enterPlan(ctx);
      else enterOff(ctx);
    },
  });

  pi.registerFlag("plan", {
    type: "boolean",
    description: "Start in read-only plan mode",
  });
}
