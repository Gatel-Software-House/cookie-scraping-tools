export interface GatewayDailyUsage {
  date: string;
  requests: number;
  tokens: number;
}

export interface GatewayLogMetrics {
  requests: number;
  tokens: number;
  successful: number;
  byModel: Map<string, { requests: number; tokens: number }>;
}

const logTokens = (log: Record<string, unknown>) => {
  const total = log.totalTokens == null ? Number.NaN : Number(log.totalTokens);
  const input = Number(log.inputTokens ?? 0);
  const output = Number(log.outputTokens ?? 0);
  const parts = (Number.isFinite(input) ? Math.max(0, input) : 0) + (Number.isFinite(output) ? Math.max(0, output) : 0);
  return Number.isFinite(total) ? Math.max(parts, total, 0) : parts;
};

const localDateKey = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** Aggregate loaded request rows into local calendar days within a 30-day range. */
export function buildGatewayDailyUsage(
  logs: Record<string, unknown>[],
  from: string,
  to: string,
): GatewayDailyUsage[] {
  const start = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  const validDate = (value: string, parsed: Date) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parsed.getTime()) && localDateKey(parsed) === value;
  const dayDifference = (a: string, b: string) =>
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
  if (!validDate(from, start) || !validDate(to, end) || dayDifference(from, to) < 0 || dayDifference(from, to) > 29) return [];

  const days: GatewayDailyUsage[] = [];
  const byDate = new Map<string, GatewayDailyUsage>();
  for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    const date = localDateKey(cursor);
    const point = { date, requests: 0, tokens: 0 };
    days.push(point);
    byDate.set(date, point);
  }

  for (const log of logs) {
    const rawDate = log.createdAt ?? log.created_at;
    const timestamp = new Date(String(rawDate ?? "")).getTime();
    if (!Number.isFinite(timestamp)) continue;
    const point = byDate.get(localDateKey(new Date(timestamp)));
    if (!point) continue;
    point.requests += 1;
    point.tokens += logTokens(log);
  }
  return days;
}

export function summarizeGatewayLogs(logs: Record<string, unknown>[]): GatewayLogMetrics {
  const result: GatewayLogMetrics = { requests: 0, tokens: 0, successful: 0, byModel: new Map() };
  for (const log of logs) {
    result.requests += 1;
    result.tokens += logTokens(log);
    if (isGatewaySuccess(log.status ?? log.statusCode)) result.successful += 1;
    const model = String(log.model ?? log.modelName ?? "Unknown model");
    const usage = result.byModel.get(model) ?? { requests: 0, tokens: 0 };
    usage.requests += 1;
    usage.tokens += logTokens(log);
    result.byModel.set(model, usage);
  }
  return result;
}

export function isGatewaySuccess(status: unknown): boolean {
  return /^(2\d\d|ok|success|succeeded)$/i.test(String(status ?? ""));
}
