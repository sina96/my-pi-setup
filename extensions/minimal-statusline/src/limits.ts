export interface Limit {
  label: string;
  remaining: number;
  reset?: number;
  expires: number;
}

function numeric(value: unknown): number | undefined {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+(\.\d+)?$/.test(value))) return;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

// Only explicit subscription windows. RPM/TPM headers are not plan quotas.
export function limits(provider: string, headers: Record<string, string>, data?: unknown, now = Date.now()): Limit[] {
  const result: Limit[] = [];
  function add(label: string, used: number | undefined, timestamp: unknown) {
    if (used === undefined || used > 100) return;
    const epoch = numeric(timestamp);
    const reset = epoch === undefined ? undefined : epoch * 1000;
    if (reset !== undefined && (reset <= now || reset > now + 366 * 86400000)) return;
    const expires = Math.min(reset ?? Infinity, now + 15 * 60000);
    result.push({ label, remaining: Math.round(100 - used), reset, expires });
  }
  if (provider === "anthropic") {
    for (const label of ["5h", "7d"]) {
      const key = `anthropic-ratelimit-unified-${label}`;
      const fraction = numeric(headers[`${key}-utilization`]);
      if (fraction !== undefined) add(label, fraction * 100, headers[`${key}-reset`]);
    }
  } else if (provider === "openai-codex") {
    const event = data as { type?: string; rate_limits?: Record<string, Record<string, unknown>> } | undefined;
    for (const slot of ["primary", "secondary"]) {
      const window = event?.type === "codex.rate_limits" ? event.rate_limits?.[slot] : undefined;
      const key = `x-codex-${slot}`;
      const minutes = numeric(window?.window_minutes ?? window?.window_duration_mins ?? headers[`${key}-window-minutes`]);
      if (!minutes || !Number.isSafeInteger(minutes)) continue;
      const label = minutes % 1440 === 0 ? `${minutes / 1440}d` : minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
      add(label, numeric(window?.used_percent ?? headers[`${key}-used-percent`]), window?.resets_at ?? window?.reset_at ?? headers[`${key}-reset-at`]);
    }
  }
  return result;
}

export function countdown(reset: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.ceil((reset - now) / 60000));
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d${Math.floor(minutes / 60) % 24}h`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60}m` : `${minutes}m`;
}
