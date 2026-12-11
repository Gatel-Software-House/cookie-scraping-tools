import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TUTORIAL_STEPS } from "@/pages/TutorialPage";
import { cn } from "@/lib/utils";

const HIDE_PREFIX = "tutorial-prompt-hide:";

function isPermanentlyHidden(username: string): boolean {
  try {
    return localStorage.getItem(`${HIDE_PREFIX}${username}`) === "1";
  } catch {
    return false;
  }
}

export function TutorialPromptDialog({
  username,
  path,
}: {
  username: string;
  path: string;
}) {
  const [step, setStep] = useState(0);
  const [dismissedSession, setDismissedSession] = useState(false);
  const [dontRemind, setDontRemind] = useState(false);

  useEffect(() => {
    setStep(0);
    setDismissedSession(false);
    setDontRemind(false);
  }, [username]);

  const hidden = !username || path === "/tutorial" || dismissedSession || isPermanentlyHidden(username);
  const total = TUTORIAL_STEPS.length;
  const current = TUTORIAL_STEPS[step]!;
  const isLast = step === total - 1;

  function close(completed: boolean) {
    if ((dontRemind || completed) && username) {
      try {
        localStorage.setItem(`${HIDE_PREFIX}${username}`, "1");
      } catch {
        // ignore storage errors
      }
    }
    setDismissedSession(true);
  }

  return (
    <Dialog open={!hidden} onOpenChange={(next) => { if (!next) close(false); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-content-center rounded-xl bg-accent text-brand">
                <BookOpen className="size-4" />
              </span>
              <div>
                <DialogTitle>Quick tutorial</DialogTitle>
                <p className="text-xs text-muted-foreground">
                  Step {step + 1} of {total}
                </p>
              </div>
            </div>
          </div>
          <DialogDescription>
            Follow these steps to use scraped cookies in your browser. You can skip anytime or reopen Tutorial from the menu.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-1.5" role="tablist" aria-label="Tutorial steps">
          {TUTORIAL_STEPS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              role="tab"
              aria-selected={i === step}
              aria-label={`Step ${i + 1}: ${s.title}`}
              onClick={() => setStep(i)}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                i <= step ? "bg-brand" : "bg-secondary hover:bg-border",
              )}
            />
          ))}
        </div>

        <div className="rounded-2xl border border-border/70 bg-surface/70 p-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="grid size-6 shrink-0 place-content-center rounded-full bg-brand text-xs font-semibold text-brand-foreground tabular-nums">
              {step + 1}
            </span>
            <h3 className="text-sm font-semibold">{current.title}</h3>
          </div>
          <div className="text-sm leading-relaxed">{current.body}</div>
        </div>

        <label className="flex cursor-pointer select-none items-center gap-2.5 text-sm text-muted-foreground hover:text-foreground">
          <input
            type="checkbox"
            checked={dontRemind}
            onChange={(e) => setDontRemind(e.target.checked)}
            className="size-4 rounded border-input accent-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <span>Don&apos;t remind me again</span>
        </label>

        <DialogFooter>
          <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => close(false)}>
            Skip
          </Button>
          {step > 0 && (
            <Button type="button" variant="outline" onClick={() => setStep((s) => s - 1)}>
              <ArrowLeft className="size-4" /> Back
            </Button>
          )}
          {isLast ? (
            <Button type="button" onClick={() => close(true)}>
              <Check className="size-4" /> Finish
            </Button>
          ) : (
            <Button type="button" onClick={() => setStep((s) => s + 1)}>
              Next <ArrowRight className="size-4" />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
