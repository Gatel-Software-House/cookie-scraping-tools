import { useEffect, useState } from "react";
import { ArrowRight, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const DONE_KEY = "tutorial-done";
const HIDE_PREFIX = "tutorial-prompt-hide:";

function isPermanentlyHidden(username: string): boolean {
  try {
    if (localStorage.getItem(`${HIDE_PREFIX}${username}`) === "1") return true;
    const done = JSON.parse(localStorage.getItem(DONE_KEY) ?? "[]");
    return Array.isArray(done) && done.length >= 6;
  } catch {
    return false;
  }
}

export function TutorialPromptDialog({
  username,
  path,
  onGoToTutorial,
}: {
  username: string;
  path: string;
  onGoToTutorial: () => void;
}) {
  const [dismissedSession, setDismissedSession] = useState(false);
  const [dontRemind, setDontRemind] = useState(false);

  useEffect(() => {
    setDismissedSession(false);
    setDontRemind(false);
  }, [username]);

  const hidden = !username || path === "/tutorial" || dismissedSession || isPermanentlyHidden(username);

  function close(goToTutorial: boolean) {
    if (dontRemind && username) {
      try {
        localStorage.setItem(`${HIDE_PREFIX}${username}`, "1");
      } catch {
        // ignore storage quota errors
      }
    }
    setDismissedSession(true);
    if (goToTutorial) onGoToTutorial();
  }

  return (
    <Dialog open={!hidden} onOpenChange={(next) => { if (!next) close(false); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="mb-1 flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-content-center rounded-xl bg-accent text-brand">
              <BookOpen className="size-4" />
            </span>
            <DialogTitle>Follow the tutorial first</DialogTitle>
          </div>
          <DialogDescription>
            New here? Follow our quick 6-step guide so you know how to install Cookie-Editor and paste copied JSON cookies into your browser.
          </DialogDescription>
        </DialogHeader>

        <ol className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-surface/70 p-4 text-sm">
          <li className="flex items-start gap-2.5">
            <span className="grid size-5 shrink-0 place-content-center rounded-full bg-brand text-[11px] font-semibold text-brand-foreground">1</span>
            <span>Install the Cookie-Editor extension in your browser.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="grid size-5 shrink-0 place-content-center rounded-full bg-brand text-[11px] font-semibold text-brand-foreground">2</span>
            <span>Open Apps, click Get on an item, then click Copy JSON.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="grid size-5 shrink-0 place-content-center rounded-full bg-brand text-[11px] font-semibold text-brand-foreground">3</span>
            <span>Open the target site, paste the JSON into Import, and reload.</span>
          </li>
        </ol>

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
          <Button type="button" variant="ghost" onClick={() => close(false)}>
            Skip
          </Button>
          <Button type="button" onClick={() => close(true)}>
            Start tutorial <ArrowRight className="size-4" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
