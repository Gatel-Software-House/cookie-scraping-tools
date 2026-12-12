import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildGatewayDailyUsage, isGatewaySuccess, summarizeGatewayLogs } from "../web/src/lib/gateway.ts";

describe("Coding Portal usage analytics", () => {
  it("groups request and token counts by local date and ignores malformed timestamps", () => {
    const from = "2026-12-10";
    const nextDay = new Date(`${from}T12:00:00`);
    nextDay.setDate(nextDay.getDate() + 1);
    const to = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, "0")}-${String(nextDay.getDate()).padStart(2, "0")}`;
    const logs = [
      { createdAt: `${from}T15:00:00`, inputTokens: 12, outputTokens: 8, status: "success", model: "alpha" },
      { createdAt: `${to}T15:00:00`, totalTokens: 25, status: "failed", model: "beta" },
      { createdAt: "invalid", totalTokens: 999 },
      { createdAt: "2026-12-09T23:00:00", totalTokens: 999 },
    ];

    assert.deepEqual(buildGatewayDailyUsage(logs, from, to), [
      { date: from, requests: 1, tokens: 20 },
      { date: to, requests: 1, tokens: 25 },
    ]);
    const summary = summarizeGatewayLogs(logs);
    assert.equal(summary.requests, 4);
    assert.equal(summary.tokens, 2043);
    assert.equal(summary.successful, 1);
    assert.deepEqual(summary.byModel.get("alpha"), { requests: 1, tokens: 20 });
  });

  it("rejects invalid or over-30-day date ranges", () => {
    assert.deepEqual(buildGatewayDailyUsage([], "2026-12-01", "2026-11-30"), []);
    assert.deepEqual(buildGatewayDailyUsage([], "2026-01-01", "2026-02-01"), []);
    assert.deepEqual(buildGatewayDailyUsage([], "2026-02-30", "2026-02-30"), []);
  });

  it("uses token parts when totals are null", () => {
    assert.equal(summarizeGatewayLogs([{ totalTokens: null, inputTokens: 7, outputTokens: 5 }]).tokens, 12);
    assert.equal(summarizeGatewayLogs([{ totalTokens: null, inputTokens: null, outputTokens: null }]).tokens, 0);
  });

  it("classifies successful gateway status values", () => {
    assert.equal(isGatewaySuccess("success"), true);
    assert.equal(isGatewaySuccess("200"), true);
    assert.equal(isGatewaySuccess("failed"), false);
  });
});
