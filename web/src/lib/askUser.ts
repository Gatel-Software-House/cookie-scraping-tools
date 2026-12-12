/**
 * PPE mengirim permintaan klarifikasi sebagai JSON di dalam `content` balasan
 * (`{"askUser":{...},"content":"..."}`), bukan sebagai pesan normal. Deteksi
 * bentuk itu supaya UI merender kartu pertanyaan, bukan teks JSON mentah.
 */
export interface AskUserOption {
  label: string;
  description?: string;
}
export interface AskUserQuestion {
  id: string;
  header?: string;
  question?: string;
  multiSelect?: boolean;
  allowCustom?: boolean;
  options?: AskUserOption[];
}
export interface AskUserEnvelope {
  toolCallId?: string;
  answerHeading?: string;
  questions: AskUserQuestion[];
}
export interface AskUserPayload {
  envelope: AskUserEnvelope;
  /** Kalimat pengantar dari model, mis. "Biar nggak salah bikin, pilih dulu ya:". */
  message: string;
}
/** Model kadang membungkus JSON dalam ```json fence; buang fence sebelum parse. */
const stripFence = (text: string) =>
  text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
const firstBrace = (text: string) => text.slice(text.indexOf("{"));
export function parseAskUser(content: string): AskUserPayload | null {
  const body = stripFence(content);
  if (!body.startsWith("{")) return null;
  const start = firstBrace(body);
  const end = start.lastIndexOf("}");
  if (end < 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(start.slice(0, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const root = parsed as Record<string, unknown>;
  const ask = root.askUser as AskUserEnvelope | undefined;
  if (!ask || !Array.isArray(ask.questions) || ask.questions.length === 0) return null;
  const questions = ask.questions.filter(
    (q): q is AskUserQuestion => !!q && typeof q === "object" && typeof q.id === "string",
  );
  if (questions.length === 0) return null;
  return {
    envelope: { ...ask, questions },
    message: typeof root.content === "string" ? root.content : "",
  };
}
/** Balasan yang masih dipotong streaming: awalan JSON tanpa penutup. */
export const looksLikeAskUser = (content: string) => {
  const body = stripFence(content);
  return body.startsWith("{") && body.includes('"askUser"');
};
/** Susun teks jawaban yang dikirim balik ke PPE. */
export function formatAskUserAnswer(
  envelope: AskUserEnvelope,
  answers: Record<string, string[]>,
  custom: Record<string, string>,
): string {
  const lines = (envelope.questions ?? []).flatMap((q) => {
    const picked = [...(answers[q.id] ?? []), (custom[q.id] ?? "").trim()].filter(Boolean);
    if (picked.length === 0) return [];
    return [`- ${q.header || q.question || q.id}: ${picked.join(", ")}`];
  });
  return [envelope.answerHeading || "Jawaban saya:", ...lines].join("\n");
}
