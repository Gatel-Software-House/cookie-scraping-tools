import { useEffect, useRef, useState } from "react";

/** Nilai yang baru berubah setelah `ms` tanpa ketikan baru -- untuk filter yang memanggil server. */
export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Label hari untuk pemisah daftar log: "Today", "Yesterday", atau tanggal. */
export function dayLabel(ts: number) {
  const d = new Date(ts * 1000);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

/** Kelompokkan baris berurutan (terbaru dulu) per hari kalender. */
export function groupByDay<T>(rows: T[], at: (r: T) => number): { label: string; rows: T[] }[] {
  const out: { label: string; rows: T[] }[] = [];
  for (const r of rows) {
    const label = dayLabel(at(r));
    const last = out[out.length - 1];
    if (last && last.label === label) last.rows.push(r);
    else out.push({ label, rows: [r] });
  }
  return out;
}
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { AccountDto } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Komponen filter bersama untuk semua halaman, supaya pola filter terasa sama
 * di mana pun: segmented control dengan jumlah, kolom cari yang bisa dikosongkan
 * (dan difokus dengan tombol "/"), empty state, dan pemilih akun.
 */

export interface FilterOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  /** "alert": jumlah > 0 ditandai merah (mis. "Failed", "Needs attention"). */
  tone?: "alert";
}

export function SegmentedFilter<T extends string>({
  options,
  value,
  onChange,
  label,
  size = "md",
  className,
}: {
  options: FilterOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex max-w-full gap-1 overflow-x-auto rounded-lg bg-secondary p-1", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-md font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              size === "md" ? "px-2.5 py-1 text-[13px]" : "px-2 py-0.5 text-xs",
              on && "bg-card text-foreground shadow-panel",
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 text-center text-[11px] tabular-nums",
                  o.tone === "alert" && o.count > 0 ? "bg-destructive text-destructive-foreground" : "bg-background text-muted-foreground",
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  className,
  shortcut = true,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label?: string;
  className?: string;
  /** Tombol "/" memfokuskan kolom ini (hanya satu per halaman). */
  shortcut?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut]);

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={ref}
        type="search"
        className="px-8 [&::-webkit-search-cancel-button]:hidden"
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.stopPropagation();
            onChange("");
          }
        }}
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange("");
            ref.current?.focus();
          }}
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-content-center rounded text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      ) : (
        shortcut && (
          <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border px-1.5 text-[11px] text-muted-foreground sm:block">
            /
          </kbd>
        )
      )}
    </div>
  );
}

export function EmptyState({ title, hint, action, className }: { title: string; hint?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-2 rounded-xl border border-dashed border-border px-5 py-6", className)}>
      <p className="text-sm font-medium text-foreground">{title}</p>
      {hint && <p className="max-w-prose text-sm text-muted-foreground">{hint}</p>}
      {action}
    </div>
  );
}

/** "Showing 12 of 81 apps" -- hanya tampil saat filter benar-benar menyaring. */
export function ResultCount({ shown, total, noun, onReset }: { shown: number; total: number; noun: string; onReset?: () => void }) {
  if (shown === total) return null;
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
      Showing <span className="font-medium tabular-nums text-foreground">{shown}</span> of <span className="tabular-nums">{total}</span> {noun}
      {onReset && (
        <button type="button" onClick={onReset} className="font-medium text-brand hover:underline">
          Clear filters
        </button>
      )}
    </p>
  );
}

const dotTone = (a: AccountDto) =>
  !a.enabled ? "bg-muted-foreground/50" : a.status === "valid" ? "bg-brand" : a.status === "error" || a.status === "expired" ? "bg-destructive" : "bg-[var(--runway-soon)]";

const dotLabel = (a: AccountDto) =>
  !a.enabled ? "disabled" : a.status === "valid" ? "active" : a.status === "error" ? "error" : a.status === "expired" ? "expired" : "not checked";

/** Pemilih akun berupa chip dengan titik status -- semua pilihan terlihat sekaligus, satu klik untuk ganti. */
export function AccountPicker({ accounts, value, onChange }: { accounts: AccountDto[]; value: string | null; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Account" className="flex flex-wrap gap-1.5">
      {accounts.map((a) => {
        const on = a.id === value;
        return (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(a.id)}
            title={`${a.email} (${dotLabel(a)})`}
            className={cn(
              "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              on ? "border-brand bg-accent font-medium text-accent-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <span className={cn("size-2 rounded-full", dotTone(a))} aria-hidden />
            {a.label}
            {a.isPrimary && <span className="text-[11px] text-muted-foreground">Primary</span>}
          </button>
        );
      })}
    </div>
  );
}
