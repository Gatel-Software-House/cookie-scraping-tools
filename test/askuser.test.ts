import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatAskUserAnswer, looksLikeAskUser, parseAskUser } from "../web/src/lib/askUser.ts";

const envelope = JSON.stringify({
  askUser: {
    toolCallId: "call_1",
    answerHeading: "Jawaban saya:",
    questions: [
      { id: "format", header: "Format", question: "Mau dibuatin apa?", allowCustom: true, options: [{ label: "Teks panjang" }] },
      { id: "topik", header: "Topik", multiSelect: true, options: [{ label: "ILS" }, { label: "Lorem" }] },
    ],
  },
  isEnvelope: true,
  content: "Biar nggak salah bikin, pilih dulu ya:",
});

describe("parseAskUser", () => {
  it("parses the envelope and keeps the intro sentence", () => {
    const parsed = parseAskUser(envelope);
    assert.equal(parsed?.message, "Biar nggak salah bikin, pilih dulu ya:");
    assert.equal(parsed?.envelope.questions.length, 2);
    assert.equal(parsed?.envelope.questions[1].multiSelect, true);
  });
  it("parses the same payload inside a json code fence", () => {
    assert.ok(parseAskUser("```json\n" + envelope + "\n```"));
  });
  it("ignores normal markdown answers and truncated JSON", () => {
    assert.equal(parseAskUser("## Judul\n\nBiasa saja `{kode}`"), null);
    assert.equal(parseAskUser('{"askUser":{"questions":['), null);
  });
  it("flags a partially streamed envelope so the UI keeps waiting", () => {
    assert.equal(looksLikeAskUser('{"askUser":{"toolCallId":"call_'), true);
    assert.equal(looksLikeAskUser("jawaban biasa"), false);
  });
});

describe("formatAskUserAnswer", () => {
  it("joins picks and custom text per question, dropping empty ones", () => {
    const parsed = parseAskUser(envelope)!;
    const text = formatAskUserAnswer(parsed.envelope, { topik: ["ILS", "Lorem"] }, { format: "File .md" });
    assert.equal(text, "Jawaban saya:\n- Format: File .md\n- Topik: ILS, Lorem");
    assert.equal(formatAskUserAnswer(parsed.envelope, {}, {}), "Jawaban saya:");
  });
});
