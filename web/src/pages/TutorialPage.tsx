import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Check, ChevronDown, ExternalLink, RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { cn } from "@/lib/utils";

const STORE = "tutorial-done";

const STEPS: { title: string; body: React.ReactNode }[] = [
  {
    title: "Install the Cookie-Editor extension",
    body: (
      <>
        <p>
          Open the Chrome Web Store, search for <strong>Cookie-Editor</strong>, and click <strong>Add to Chrome</strong>. The official site is{" "}
          <a href="https://cookie-editor.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand underline underline-offset-2">
            cookie-editor.com <ExternalLink className="size-3" />
          </a>
          .
        </p>
        <p className="mt-2 text-muted-foreground">
          Its cookie icon appears next to the address bar. If you can't see it, open the puzzle-piece menu and pin Cookie-Editor.
        </p>
      </>
    ),
  },
  {
    title: "Fetch and copy the cookies",
    body: (
      <>
        <p>
          Go to <strong>Apps</strong>, pick the app you need (for example Netflix or ChatGPT), then click <Badge variant="secondary">Get</Badge> on an item.
        </p>
        <p className="mt-2 text-muted-foreground">
          When it succeeds, click <strong>Copy JSON</strong> on the same row. The Cookie-Editor JSON goes straight to your clipboard with a confirmation
          notification — no file download needed. (You can still use the download icon next to it if you prefer a <code>cookie.json</code> file.)
        </p>
      </>
    ),
  },
  {
    title: "Open the app's website first",
    body: (
      <p>
        Open the site the cookies belong to in the active tab, for example <code>netflix.com</code> for Netflix cookies. Cookie-Editor always writes to the
        site in the active tab, so cookies imported on another tab won't work.
      </p>
    ),
  },
  {
    title: "Import into Cookie-Editor",
    body: (
      <>
        <p>On that tab, click the Cookie-Editor icon, then:</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>
            Click <strong>Import</strong> (the arrow pointing in, in the bottom row).
          </li>
          <li>
            Paste the copied JSON directly into the box (<kbd className="rounded border border-border px-1 text-xs">Ctrl V</kbd> /{" "}
            <kbd className="rounded border border-border px-1 text-xs">Cmd V</kbd>), or upload a downloaded <code>cookie.json</code> file.
          </li>
          <li>
            Click <strong>Import</strong> again to confirm.
          </li>
        </ol>
      </>
    ),
  },
  {
    title: "Reload the page",
    body: (
      <p>
        Press <kbd className="rounded border border-border px-1.5 text-xs">F5</kbd> or <kbd className="rounded border border-border px-1.5 text-xs">Ctrl R</kbd>. Imported
        cookies only take effect after the page loads again.
      </p>
    ),
  },
  {
    title: "Check that you're signed in",
    body: (
      <p>
        The site should now show you as signed in, for example Netflix's profile picker instead of its login page. If it still asks for a login, see the fixes
        below.
      </p>
    ),
  },
];

const FIXES: { problem: string; fix: React.ReactNode }[] = [
  { problem: "The site still shows the login page", fix: "Check that the tab's address matches the cookie's site exactly, including www or no www, then import again." },
  { problem: "Get fails with a limit message", fix: "Some apps allow only a few fetches a day. Wait and try later, or use another item of the same app." },
  { problem: "It worked before but stopped", fix: "Cookies expire. Click Refresh on the item in Apps to fetch new ones, then click Copy JSON and import again." },
  {
    problem: "I need the whole account's session, not one app",
    fix: "Admins can copy the account's own session with Copy JSON on the Dashboard (or download cookie.json). It is separate from per-app cookies.",
  },
];

function readDone(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}

export function TutorialPage() {
  const [done, setDone] = useState<number[]>(readDone);
  const [openFix, setOpenFix] = useState<number | null>(null);
  // Langkah yang sudah selesai dilipat; ini daftar yang sedang dibuka lagi untuk dibaca.
  const [expanded, setExpanded] = useState<number[]>([]);
  const toggleExpanded = (i: number) => setExpanded((e) => (e.includes(i) ? e.filter((x) => x !== i) : [...e, i]));

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify(done));
  }, [done]);

  const toggle = (i: number) => setDone((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i]));
  const next = STEPS.findIndex((_, i) => !done.includes(i));
  const all = next === -1;

  return (
    <div className="min-h-full">
      <PageHeader title="Tutorial" subtitle="Use fetched cookies in your own browser, in six steps." />

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={done.length} aria-valuemin={0} aria-valuemax={STEPS.length} aria-label="Steps done">
            <div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${(done.length / STEPS.length) * 100}%` }} />
          </div>
          <span className="text-sm tabular-nums text-muted-foreground">
            {done.length} of {STEPS.length} done
          </span>
          {done.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => { setDone([]); setExpanded([]); }}>
              <RotateCcw className="size-3.5" /> Start over
            </Button>
          )}
        </div>

        <ol className="relative flex flex-col">
          {STEPS.map((step, i) => {
            const isDone = done.includes(i);
            const isNext = i === next;
            return (
              <li key={step.title} className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4 pb-6 last:pb-0">
                {i < STEPS.length - 1 && (
                  <span aria-hidden className={cn("absolute left-[1.0625rem] top-10 bottom-1 w-0.5 rounded-full", isDone ? "bg-brand" : "bg-border")} />
                )}
                <button
                  type="button"
                  onClick={() => toggle(i)}
                  aria-pressed={isDone}
                  aria-label={isDone ? `Mark step ${i + 1} as not done` : `Mark step ${i + 1} as done`}
                  className={cn(
                    "relative z-[1] grid size-9 place-content-center rounded-full border-2 text-sm font-semibold tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    isDone ? "border-brand bg-brand text-brand-foreground" : isNext ? "border-brand bg-card text-brand" : "border-border bg-card text-muted-foreground",
                  )}
                >
                  {isDone ? <Check className="size-4" /> : i + 1}
                </button>
                <div className={cn("rounded-2xl px-5 py-4", isNext ? "bg-card shadow-panel ring-1 ring-border/60" : "")}>
                  <h2 className={cn("text-[15px] font-semibold", isDone && "text-muted-foreground")}>{step.title}</h2>
                  {(!isDone || expanded.includes(i)) && <div className="mt-2 text-sm leading-relaxed">{step.body}</div>}
                  {isNext && (
                    <Button size="sm" variant="secondary" className="mt-3" onClick={() => toggle(i)}>
                      <Check className="size-3.5" /> Done, next step
                    </Button>
                  )}
                  {isDone && (
                    <button type="button" onClick={() => toggleExpanded(i)} aria-expanded={expanded.includes(i)} className="mt-1 text-xs text-muted-foreground hover:text-foreground">
                      {expanded.includes(i) ? "Hide" : "Show again"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        {all && (
          <p className="rounded-xl border border-brand/40 bg-accent px-4 py-3 text-sm text-accent-foreground">
            All six steps done. Next time, you only need steps 2 to 5.
          </p>
        )}

        <section aria-labelledby="fixes-title" className="flex flex-col gap-2">
          <h2 id="fixes-title" className="text-[15px] font-semibold">
            If it doesn't work
          </h2>
          <ul className="flex flex-col divide-y divide-border/70 overflow-hidden rounded-2xl bg-card shadow-panel ring-1 ring-border/60">
            {FIXES.map((f, i) => {
              const open = openFix === i;
              return (
                <li key={f.problem}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenFix(open ? null : i)}
                    className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-sm font-medium outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    {f.problem}
                    <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
                  </button>
                  {open && <p className="px-5 pb-4 text-sm text-muted-foreground">{f.fix}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </div>
  );
}
