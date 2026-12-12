import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  BookOpen,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileSearch,
  Globe,
  KeyRound,
  Languages,
  Lightbulb,
  MessageSquareText,
  PenLine,
  Plus,
  Presentation,
  RefreshCw,
  Sparkles,
  SpellCheck,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { AccountPicker, EmptyState, SearchField } from "@/components/filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  api,
  type AccountDto,
  type PpeApiKeyDto,
  type PpeChatHistoryItemDto,
  type PpeChatMessageDto,
  type PpeGrammarResultDto,
  type PpeLanguageDto,
  type PpeParaphraseResultDto,
  type PpePresentationLimitsDto,
  type PpePresentationProjectDto,
} from "@/lib/api";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type ToolId =
  | "chat"
  | "coding"
  | "grammar"
  | "paraphrase"
  | "presentation"
  | "research"
  | "similarity"
  | "translate";

interface ToolDef {
  id: ToolId;
  name: string;
  description: string;
  icon: typeof Sparkles;
  isNew?: boolean;
  ppeUrl: string;
}

const TOOLS: ToolDef[] = [
  { id: "chat", name: "AI Chat Assistant", description: "Asisten AI serbaguna", icon: MessageSquareText, ppeUrl: "https://ppe.premiumportal.id/dashboard/chat" },
  { id: "coding", name: "Coding Portal", description: "Multi-model, Satu API Key", icon: Code2, isNew: true, ppeUrl: "https://ppe.premiumportal.id/dashboard/ai-gateway" },
  { id: "grammar", name: "Grammar Checker", description: "Koreksi tata bahasa", icon: SpellCheck, ppeUrl: "https://ppe.premiumportal.id/dashboard/grammar-checker" },
  { id: "paraphrase", name: "Paraphraser", description: "Tulis ulang teks dengan AI", icon: PenLine, ppeUrl: "https://ppe.premiumportal.id/dashboard/paraphrase" },
  { id: "presentation", name: "Presentation Maker", description: "Buat presentasi dengan AI", icon: Presentation, ppeUrl: "https://ppe.premiumportal.id/dashboard/presentation" },
  { id: "research", name: "Research Assistant", description: "Journal, Paper & Citations", icon: BookOpen, ppeUrl: "https://ppe.premiumportal.id/dashboard/citation-chat" },
  { id: "similarity", name: "Similarity Checker", description: "Cek Plagiarisme tulisan", icon: FileSearch, ppeUrl: "https://ppe.premiumportal.id/dashboard/similarity-checker" },
  { id: "translate", name: "Translation Workspace", description: "Semua tools terjemahan", icon: Languages, ppeUrl: "https://ppe.premiumportal.id/dashboard/file-translator" },
];

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied", label);
  } catch {
    toast.error("Could not copy", "Clipboard access was blocked.");
  }
}

// ---------- Coding Portal (AI Gateway) ----------
function CodingPortalPanel({ accountId }: { accountId: string }) {
  const [keys, setKeys] = useState<PpeApiKeyDto[] | null>(null);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState("");
  const [limitTime, setLimitTime] = useState("1 month");
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [kRes, sRes] = await Promise.allSettled([api.ppeGatewayKeys(accountId), api.ppeGatewaySummary(accountId)]);
      if (kRes.status === "fulfilled") setKeys(kRes.value.items);
      else toast.error("Failed to load API keys", kRes.reason instanceof Error ? kRes.reason.message : "Unknown error");
      if (sRes.status === "fulfilled") setSummary(sRes.value.summary);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return;
    setCreating(true);
    try {
      const isUnlimit = limitTime === "unlimited";
      await api.ppeGatewayCreateKey(accountId, { label: label.trim(), isUnlimit, limitTime: isUnlimit ? undefined : limitTime });
      setLabel("");
      toast.success("API Key created");
      await load();
    } catch (err) {
      toast.error("Create failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(publicId: string) {
    setDeletingId(publicId);
    try {
      await api.ppeGatewayDeleteKey(accountId, publicId);
      setKeys((prev) => prev?.filter((k) => k.publicId !== publicId) ?? null);
      toast.success("API Key deleted");
    } catch (err) {
      toast.error("Delete failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {summary && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Usage Summary</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3 text-sm">
            {Object.entries(summary).slice(0, 6).map(([k, v]) => (
              <div key={k} className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{k}</div>
                <div className="mt-1 font-semibold tabular-nums">{typeof v === "object" ? JSON.stringify(v) : String(v ?? "–")}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Create API Key</CardTitle>
          <CardDescription>Generate a multi-model Coding Portal key for this account.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="gw-label">Label</Label>
              <Input id="gw-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. VS Code / Cursor" />
            </div>
            <div className="w-full sm:w-44 space-y-1.5">
              <Label>Expiry</Label>
              <Select value={limitTime} onValueChange={setLimitTime}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1 day">1 day</SelectItem>
                  <SelectItem value="1 week">1 week</SelectItem>
                  <SelectItem value="1 month">1 month</SelectItem>
                  <SelectItem value="1 year">1 year</SelectItem>
                  <SelectItem value="unlimited">Unlimited</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" disabled={creating || !label.trim()}>
              <Plus className="size-4" />
              {creating ? "Creating…" : "Create Key"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">API Keys</CardTitle>
            <CardDescription>Active keys on PPE Coding Portal.</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {!keys ? (
            <Skeleton className="h-24 w-full" />
          ) : keys.length === 0 ? (
            <EmptyState title="No API keys yet" hint="Create an API key above to start using Coding Portal." />
          ) : (
            <ul className="divide-y">
              {keys.map((k) => (
                <li key={k.publicId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <KeyRound className="size-4 text-brand shrink-0" />
                      <span className="font-medium truncate">{k.label}</span>
                      <Badge variant="outline">{k.rules?.isUnlimit ? "Unlimited" : k.rules?.limitTime ?? "Limited"}</Badge>
                    </div>
                    <div className="mt-1 font-mono text-xs text-muted-foreground truncate">{k.key}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button variant="outline" size="sm" onClick={() => void copyText(k.key, k.label)}>
                      <Copy className="size-3.5" />
                      Copy
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={deletingId === k.publicId}
                      onClick={() => void handleDelete(k.publicId)}
                      aria-label={`Delete ${k.label}`}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------- Translation Workspace ----------
function TranslationPanel({ accountId }: { accountId: string }) {
  const [languages, setLanguages] = useState<PpeLanguageDto[]>([]);
  const [sourceLang, setSourceLang] = useState("auto");
  const [targetLang, setTargetLang] = useState("id");
  const [text, setText] = useState("");
  const [output, setOutput] = useState("");
  const [translating, setTranslating] = useState(false);

  useEffect(() => {
    void api.ppeTranslateLanguages(accountId).then((res) => {
      const list = [...(res.languages.populars ?? []), ...(res.languages.all ?? []), ...(res.languages.languages ?? [])];
      const unique = Array.from(new Map(list.map((l) => [l.slug, l])).values());
      setLanguages(unique);
    }).catch(() => {});
  }, [accountId]);

  async function handleTranslate() {
    if (!text.trim()) return;
    setTranslating(true);
    try {
      const res = await api.ppeTranslateText(accountId, { text: text.trim(), sourceLang, targetLang });
      setOutput(res.translation.textTo ?? "");
      toast.success("Translated");
    } catch (err) {
      toast.error("Translation failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setTranslating(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Translation Workspace</CardTitle>
        <CardDescription>Translate text instantly using PPE Translation.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={sourceLang} onValueChange={setSourceLang}>
            <SelectTrigger className="w-44"><SelectValue placeholder="Source" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto-detect</SelectItem>
              {languages.map((l) => <SelectItem key={`s-${l.slug}`} value={l.slug}>{l.name}</SelectItem>)}
              {languages.length === 0 && (
                <>
                  <SelectItem value="en">English</SelectItem>
                  <SelectItem value="id">Indonesian</SelectItem>
                </>
              )}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              if (sourceLang !== "auto") {
                const prev = sourceLang;
                setSourceLang(targetLang);
                setTargetLang(prev);
              }
            }}
            aria-label="Swap languages"
          >
            <ArrowLeftRight className="size-4" />
          </Button>
          <Select value={targetLang} onValueChange={setTargetLang}>
            <SelectTrigger className="w-44"><SelectValue placeholder="Target" /></SelectTrigger>
            <SelectContent>
              {languages.map((l) => <SelectItem key={`t-${l.slug}`} value={l.slug}>{l.name}</SelectItem>)}
              {languages.length === 0 && (
                <>
                  <SelectItem value="id">Indonesian</SelectItem>
                  <SelectItem value="en">English</SelectItem>
                </>
              )}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="Enter text to translate…" />
          <div className="relative">
            <Textarea rows={7} readOnly value={output} placeholder="Translation appears here…" className="bg-muted/40" />
            {output && (
              <Button variant="outline" size="sm" className="absolute right-2 bottom-2" onClick={() => void copyText(output, "Translation")}>
                <Copy className="size-3.5" />
                Copy
              </Button>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => void handleTranslate()} disabled={translating || !text.trim()}>
            <Languages className="size-4" />
            {translating ? "Translating…" : "Translate"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------- Grammar Checker ----------
function GrammarPanel({ accountId }: { accountId: string }) {
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<PpeGrammarResultDto | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => { if (timerRef.current) window.clearInterval(timerRef.current); }, []);

  async function handleCheck() {
    if (!text.trim()) return;
    setChecking(true);
    setResult(null);
    if (timerRef.current) window.clearInterval(timerRef.current);
    try {
      const { jobId } = await api.ppeGrammarCheck(accountId, text.trim());
      if (!jobId) throw new Error("No jobId returned");
      let attempts = 0;
      timerRef.current = window.setInterval(async () => {
        attempts += 1;
        try {
          const st = await api.ppeGrammarStatus(accountId, jobId);
          if (st.result && (st.result.status === "done" || st.result.status === "completed" || st.result.suggestions || st.result.scores)) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setResult(st.result);
            setChecking(false);
            toast.success("Grammar check finished");
          } else if (attempts >= 25) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setChecking(false);
            toast.error("Timed out waiting for grammar result");
          }
        } catch {
          if (attempts >= 25 && timerRef.current) {
            window.clearInterval(timerRef.current);
            setChecking(false);
          }
        }
      }, 1500);
    } catch (err) {
      setChecking(false);
      toast.error("Grammar check failed", err instanceof Error ? err.message : "Unknown error");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Grammar Checker</CardTitle>
        <CardDescription>Check grammar, fluency, clarity, and engagement.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text to check grammar…" />
        <div className="flex justify-end">
          <Button onClick={() => void handleCheck()} disabled={checking || !text.trim()}>
            <SpellCheck className="size-4" />
            {checking ? "Checking…" : "Check Grammar"}
          </Button>
        </div>

        {result && (
          <div className="flex flex-col gap-3 rounded-lg border p-4">
            {result.scores && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {Object.entries(result.scores).map(([k, v]) => (
                  <div key={k} className="rounded-md bg-muted/50 p-2.5 text-center">
                    <div className="text-xs capitalize text-muted-foreground">{k}</div>
                    <div className="text-lg font-semibold tabular-nums">{v ?? 0}</div>
                  </div>
                ))}
              </div>
            )}
            {(result.suggestions ?? []).length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400">
                <Check className="size-4" />
                No grammar issues found!
              </div>
            ) : (
              <ul className="divide-y text-sm">
                {(result.suggestions ?? []).map((s) => (
                  <li key={s.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {s.category && <Badge variant="outline">{s.category}</Badge>}
                      {s.original && <span className="line-through text-destructive">{s.original}</span>}
                      {s.replacement && <span className="font-medium text-emerald-600 dark:text-emerald-400">→ {s.replacement}</span>}
                    </div>
                    {s.explanation && <p className="mt-1 text-xs text-muted-foreground">{s.explanation}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------- Paraphraser ----------
function ParaphrasePanel({ accountId }: { accountId: string }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState("standar");
  const [language, setLanguage] = useState("id");
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => { if (timerRef.current) window.clearInterval(timerRef.current); }, []);

  async function handleRun() {
    if (!text.trim()) return;
    setRunning(true);
    setOutput("");
    if (timerRef.current) window.clearInterval(timerRef.current);
    try {
      const res = await api.ppeParaphrase(accountId, { text: text.trim(), mode, language });
      if (res.cached && res.result?.text) {
        setOutput(res.result.text);
        setRunning(false);
        toast.success("Paraphrased");
        return;
      }
      if (!res.jobId) throw new Error("No jobId returned");
      let attempts = 0;
      timerRef.current = window.setInterval(async () => {
        attempts += 1;
        try {
          const st = await api.ppeParaphraseStatus(accountId, res.jobId!);
          const r: PpeParaphraseResultDto | null = st.result;
          const match = r?.results?.find((x) => x.mode === mode) ?? r?.results?.[0];
          if (match?.text) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setOutput(match.text);
            setRunning(false);
            toast.success("Paraphrased");
          } else if (attempts >= 25) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setRunning(false);
            toast.error("Timed out waiting for paraphrase");
          }
        } catch {
          if (attempts >= 25 && timerRef.current) {
            window.clearInterval(timerRef.current);
            setRunning(false);
          }
        }
      }, 1500);
    } catch (err) {
      setRunning(false);
      toast.error("Paraphrase failed", err instanceof Error ? err.message : "Unknown error");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Paraphraser</CardTitle>
        <CardDescription>Rewrite text in different tones and languages.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          <Select value={mode} onValueChange={setMode}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="standar">Standar</SelectItem>
              <SelectItem value="akademik">Akademik</SelectItem>
              <SelectItem value="formal">Formal</SelectItem>
              <SelectItem value="kasual">Kasual</SelectItem>
              <SelectItem value="sederhana">Sederhana</SelectItem>
            </SelectContent>
          </Select>
          <Select value={language} onValueChange={setLanguage}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="id">Bahasa Indonesia</SelectItem>
              <SelectItem value="en">English</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text to paraphrase…" />
          <div className="relative">
            <Textarea rows={7} readOnly value={output} placeholder="Paraphrased text appears here…" className="bg-muted/40" />
            {output && (
              <Button variant="outline" size="sm" className="absolute right-2 bottom-2" onClick={() => void copyText(output, "Paraphrase")}>
                <Copy className="size-3.5" />
                Copy
              </Button>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => void handleRun()} disabled={running || !text.trim()}>
            <PenLine className="size-4" />
            {running ? "Paraphrasing…" : "Paraphrase"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------- AI Chat & Research Assistant (Claude-style UI) ----------
const CHAT_STARTERS = {
  chat: [
    "Ringkas artikel atau dokumen ini secara jelas",
    "Buatkan kerangka esai akademik tentang AI",
    "Perbaiki dan rapikan email profesional saya",
  ],
  research: [
    "Cari referensi jurnal terbaru tentang machine learning",
    "Bandingkan metodologi kualitatif vs kuantitatif",
    "Buat tinjauan pustaka singkat dengan sitasi APA",
  ],
};

function TypingDots() {
  return (
    <div className="flex items-start gap-3.5 py-2">
      <div className="grid size-7 shrink-0 place-content-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
        <Sparkles className="size-3.5 animate-pulse" />
      </div>
      <div className="flex items-center gap-2.5 pt-1.5">
        <span className="inline-flex items-center gap-1" aria-label="Sedang mengetik">
          <span className="size-1.5 rounded-full bg-amber-500/80 animate-bounce [animation-delay:0ms]" />
          <span className="size-1.5 rounded-full bg-amber-500/80 animate-bounce [animation-delay:150ms]" />
          <span className="size-1.5 rounded-full bg-amber-500/80 animate-bounce [animation-delay:300ms]" />
        </span>
        <span className="text-xs text-muted-foreground animate-pulse">Sedang mengetik…</span>
      </div>
    </div>
  );
}

function ChatWorkspacePanel({ accountId, kind }: { accountId: string; kind: "chat" | "research" }) {
  const [items, setItems] = useState<PpeChatHistoryItemDto[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<PpeChatMessageDto[]>([]);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [webSearch, setWebSearch] = useState(kind === "research");
  const [thinking, setThinking] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const loadList = useCallback(async () => {
    try {
      const res = kind === "chat" ? await api.ppeChatHistory(accountId) : await api.ppeCitationList(accountId);
      setItems(res.items);
    } catch (err) {
      toast.error("Failed to load sessions", err instanceof Error ? err.message : "Unknown error");
    }
  }, [accountId, kind]);

  useEffect(() => {
    setActiveId(null);
    setMessages([]);
    void loadList();
  }, [loadList]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function openSession(id: string) {
    setActiveId(id);
    try {
      const res = kind === "chat" ? await api.ppeChatMessages(accountId, id) : await api.ppeCitationMessages(accountId, id);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    }
  }

  async function handleNewSession() {
    try {
      const title = prompt.trim().slice(0, 40) || (kind === "chat" ? "New Chat" : "Research Session");
      const res = kind === "chat" ? await api.ppeChatCreate(accountId, title) : await api.ppeCitationCreate(accountId, title);
      const id = res.conversation?.id ?? res.conversation?.conversationId ?? res.conversation?.resultId;
      await loadList();
      if (id) {
        setActiveId(id);
        setMessages([]);
      }
      toast.success("Session created");
    } catch (err) {
      toast.error("Failed to create session", err instanceof Error ? err.message : "Unknown error");
    }
  }

  async function handleDeleteSession(id: string) {
    try {
      if (kind === "chat") await api.ppeChatDelete(accountId, id);
      else await api.ppeCitationDelete(accountId, id);
      setItems((prev) => prev?.filter((x) => (x.resultId ?? x.id) !== id && x.id !== id) ?? null);
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
      toast.success("Session deleted");
    } catch (err) {
      toast.error("Failed to delete session", err instanceof Error ? err.message : "Unknown error");
    }
  }

  async function sendMessage(rawText?: string) {
    const content = (rawText ?? prompt).trim();
    if (!content || sending) return;
    setSending(true);
    try {
      let convId = activeId;
      if (!convId) {
        const res = kind === "chat"
          ? await api.ppeChatCreate(accountId, content.slice(0, 40))
          : await api.ppeCitationCreate(accountId, content.slice(0, 40));
        convId = res.conversation?.id ?? res.conversation?.conversationId ?? res.conversation?.resultId ?? null;
        if (!convId) throw new Error("Could not create conversation");
        setActiveId(convId);
        void loadList();
      }
      setMessages((prev) => [...prev, { role: "user", content }]);
      if (!rawText) setPrompt("");
      const replyRes = await api.ppeChatSend(accountId, convId, { content, webSearch, thinking });
      setMessages((prev) => [...prev, { role: "assistant", content: replyRes.reply || "(empty response)" }]);
    } catch (err) {
      toast.error("Send failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
      {/* Claude-style compact history sidebar */}
      <aside className="flex flex-col rounded-2xl border bg-card/70 p-3 h-[560px]">
        <Button
          variant="outline"
          className="mb-3 w-full justify-start gap-2 rounded-xl border-dashed font-medium"
          onClick={() => void handleNewSession()}
        >
          <Plus className="size-4 text-amber-500" />
          New chat
        </Button>
        <div className="mb-1.5 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Recent
        </div>
        <div className="flex-1 overflow-y-auto pr-1">
          {!items ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : items.length === 0 ? (
            <p className="px-2 py-4 text-xs text-muted-foreground">No chats yet. Start below.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {items.map((it) => {
                const targetId = it.resultId ?? it.id;
                const active = activeId === targetId;
                return (
                  <li key={it.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void openSession(targetId)}
                      className={cn(
                        "flex-1 truncate rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                        active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      {it.title || "Untitled"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSession(targetId)}
                      aria-label="Delete session"
                      className="hidden size-6 shrink-0 place-content-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive group-hover:grid"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Claude-style centered editorial chat canvas */}
      <div className="flex h-[560px] flex-col rounded-2xl border bg-card shadow-xs overflow-hidden">
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto flex max-w-2xl flex-col gap-5">
            {messages.length === 0 && !sending ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
                <div className="mb-4 grid size-12 place-content-center rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
                  <Sparkles className="size-6" />
                </div>
                <h3 className="text-xl font-semibold tracking-tight">
                  {kind === "chat" ? "How can I help you today?" : "What are you researching today?"}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {kind === "chat" ? "AI Chat Assistant • Powered by PPE" : "Research Assistant • Journal, Paper & Citations"}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {CHAT_STARTERS[kind].map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void sendMessage(starter)}
                      className="rounded-full border bg-background px-3.5 py-1.5 text-xs text-muted-foreground transition hover:border-amber-500/50 hover:text-foreground"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((m, idx) =>
                  m.role === "user" ? (
                    <div key={m.id ?? idx} className="flex justify-end">
                      <div className="max-w-[82%] rounded-2xl bg-muted/90 px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                        {m.content}
                      </div>
                    </div>
                  ) : (
                    <div key={m.id ?? idx} className="group flex items-start gap-3.5">
                      <div className="mt-0.5 grid size-7 shrink-0 place-content-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Sparkles className="size-3.5" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                          {m.content}
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyText(m.content, "Response")}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground group-hover:opacity-100"
                        >
                          <Copy className="size-3" />
                          Copy
                        </button>
                      </div>
                    </div>
                  ),
                )}
                {sending && <TypingDots />}
              </>
            )}
            <div ref={scrollEndRef} />
          </div>
        </div>

        {/* Claude-style floating rounded composer */}
        <div className="px-4 pb-4 pt-2 sm:px-8">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="mx-auto max-w-2xl rounded-2xl border bg-background p-3 shadow-xs transition focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15"
          >
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={kind === "chat" ? "Reply to AI Chat…" : "Ask a research question or search citations…"}
              disabled={sending}
              className="w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWebSearch((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition",
                    webSearch
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-transparent bg-muted/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Globe className="size-3" />
                  Web Search
                </button>
                <button
                  type="button"
                  onClick={() => setThinking((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition",
                    thinking
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-transparent bg-muted/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Lightbulb className="size-3" />
                  Thinking
                </button>
              </div>
              <Button
                type="submit"
                size="icon"
                disabled={sending || !prompt.trim()}
                className="size-8 rounded-full bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40"
                aria-label="Send message"
              >
                <ArrowUp className="size-4" />
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

// ---------- Presentation Maker ----------
function PresentationPanel({ accountId }: { accountId: string }) {
  const [projects, setProjects] = useState<PpePresentationProjectDto[] | null>(null);
  const [limits, setLimits] = useState<PpePresentationLimitsDto | null>(null);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [pRes, lRes] = await Promise.all([api.ppePresentationList(accountId), api.ppePresentationLimits(accountId)]);
      setProjects(pRes.items);
      setLimits(lRes.limits);
    } catch (err) {
      toast.error("Failed to load presentations", err instanceof Error ? err.message : "Unknown error");
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      await api.ppePresentationCreate(accountId, title.trim() || "Untitled Presentation");
      setTitle("");
      toast.success("Presentation created");
      await load();
    } catch (err) {
      toast.error("Create failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.ppePresentationDelete(accountId, id);
      setProjects((prev) => prev?.filter((p) => p.id !== id) ?? null);
      toast.success("Presentation deleted");
    } catch (err) {
      toast.error("Delete failed", err instanceof Error ? err.message : "Unknown error");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {limits && (
        <Card>
          <CardContent className="flex flex-wrap gap-6 pt-6 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Projects Quota</div>
              <div className="font-semibold tabular-nums">
                {limits.projects?.unlimited ? "Unlimited" : `${limits.projects?.usage ?? 0} / ${limits.projects?.limit ?? 0}`}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Slides per Deck</div>
              <div className="font-semibold tabular-nums">
                {limits.slidesPerDeck?.unlimited ? "Unlimited" : limits.slidesPerDeck?.limit ?? "–"}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New Presentation</CardTitle>
          <CardDescription>Create a presentation project on PPE Presentation Maker.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="flex gap-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Presentation title…" />
            <Button type="submit" disabled={creating}>
              <Plus className="size-4" />
              {creating ? "Creating…" : "Create"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Presentations</CardTitle>
        </CardHeader>
        <CardContent>
          {!projects ? (
            <Skeleton className="h-24 w-full" />
          ) : projects.length === 0 ? (
            <EmptyState title="No presentations yet" hint="Create a presentation above or open Presentation Maker on PPE." />
          ) : (
            <ul className="divide-y">
              {projects.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="font-medium truncate">{p.title || "Untitled Presentation"}</span>
                  <div className="flex items-center gap-2">
                    <a
                      href={`https://ppe.premiumportal.id/dashboard/presentation/editor/${p.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-brand hover:underline"
                    >
                      Open <ExternalLink className="size-3" />
                    </a>
                    <Button variant="ghost" size="sm" onClick={() => void handleDelete(p.id)}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------- Main Page ----------
export function ToolsPage({
  accountId,
  onSelectAccount,
  onNavigate,
}: {
  accountId: string | null;
  onSelectAccount: (id: string) => void;
  onNavigate: (to: string) => void;
}) {
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);
  const [query, setQuery] = useState("");
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);

  useEffect(() => {
    void api.accounts().then((list) => {
      setAccounts(list);
      if (!accountId && list.length > 0) {
        onSelectAccount((list.find((a) => a.enabled && a.status === "valid") ?? list[0]!).id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TOOLS;
    return TOOLS.filter((t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));
  }, [query]);

  const currentTool = TOOLS.find((t) => t.id === activeTool) ?? null;

  return (
    <div className="min-h-full">
      <PageHeader
        title="AI Tools"
        subtitle="Mulai sesi baru — akses semua tools PPE langsung dari dashboard (User & Admin)."
      />

      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
        {!accounts ? (
          <Skeleton className="h-9 w-72" />
        ) : accounts.length === 0 ? (
          <EmptyState title="No accounts yet" hint="An admin needs to add an account before PPE tools can be used." />
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            {accounts.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm text-muted-foreground">Using account</span>
                <AccountPicker accounts={accounts} value={accountId} onChange={onSelectAccount} />
              </div>
            )}
            {!activeTool && (
              <SearchField value={query} onChange={setQuery} placeholder="Cari tools…" className="w-full sm:w-64 sm:ml-auto" />
            )}
          </div>
        )}

        {activeTool && currentTool && accountId ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setActiveTool(null)}>
                  <ArrowLeft className="size-4" />
                  All Tools
                </Button>
                <h2 className="text-lg font-semibold tracking-tight">{currentTool.name}</h2>
                {currentTool.isNew && <Badge variant="secondary">New</Badge>}
              </div>
              <a
                href={currentTool.ppeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
              >
                Open on PPE <ExternalLink className="size-3.5" />
              </a>
            </div>

            {activeTool === "coding" && <CodingPortalPanel accountId={accountId} />}
            {activeTool === "translate" && <TranslationPanel accountId={accountId} />}
            {activeTool === "grammar" && <GrammarPanel accountId={accountId} />}
            {activeTool === "paraphrase" && <ParaphrasePanel accountId={accountId} />}
            {activeTool === "chat" && <ChatWorkspacePanel accountId={accountId} kind="chat" />}
            {activeTool === "research" && <ChatWorkspacePanel accountId={accountId} kind="research" />}
            {activeTool === "presentation" && <PresentationPanel accountId={accountId} />}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  disabled={!accountId}
                  onClick={() => {
                    if (tool.id === "similarity") {
                      onNavigate(accountId ? `/apps/${encodeURIComponent(accountId)}` : "/apps");
                    } else {
                      setActiveTool(tool.id);
                    }
                  }}
                  className="group flex items-start gap-3.5 rounded-xl border bg-card p-4 text-left transition hover:border-brand/50 hover:bg-muted/40 disabled:opacity-50"
                >
                  <div className="grid size-10 shrink-0 place-content-center rounded-lg bg-brand/12 text-brand">
                    <Icon className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-sm">
                      <span className="truncate">{tool.name}</span>
                      {tool.isNew && (
                        <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                          New
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{tool.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
