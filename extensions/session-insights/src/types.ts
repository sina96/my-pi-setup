export interface UsageTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  tokens: number;
  cost: number;
}

export interface MetricRow {
  name: string;
  sessions: number;
  turns: number;
  calls: number;
  tokens: number;
  cost: number;
}

export interface ToolRow {
  name: string;
  sessions: number;
  calls: number;
  nested: number;
  errors: number;
  unfinished: number;
  recovered: number;
  repeated: number;
}

export interface ContextCost {
  band: string;
  turns: number;
  cost: number;
}

export interface SessionRecord {
  contextCosts: ContextCost[];
  startedAt: Date;
  cwd?: string;
  userMessages: number;
  assistantTurns: number;
  toolCalls: number;
  usage: UsageTotals;
  models: Map<string, MetricRow>;
  tools: Map<string, ToolRow>;
  activations: Map<string, number>;
  incompleteBatches: number;
}

export interface Aggregate {
  contextCosts: ContextCost[];
  days: number;
  sessions: number;
  userMessages: number;
  assistantTurns: number;
  toolCalls: number;
  usage: UsageTotals;
  models: MetricRow[];
  projects: MetricRow[];
  tools: ToolRow[];
  activations: { name: string; calls: number; sessions: number }[];
  incompleteBatches: number;
  dailyTokens: number[];
  dailyTurns: number[];
}

export interface InsightsData {
  generatedAt: Date;
  sessions: SessionRecord[];
}

export interface ContextMetric {
  name: string;
  tokens: number;
  detail?: string;
}

export interface ContextInsight {
  model: string;
  limit: number;
  total: number;
  free: number;
  measured: boolean;
  categories: ContextMetric[];
  roles: ContextMetric[];
}

export type InsightsView = "overview" | "models" | "projects" | "tools" | "context" | "friction" | "actions" | "cost";
