import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const PAGE_SIZE = 10;

export const pageCountOf = (total: number, size = PAGE_SIZE) => Math.max(1, Math.ceil(total / size));

/** Nomor halaman yang ditampilkan: awal, akhir, dan tetangga halaman aktif; celah jadi "…". */
function pageList(page: number, pages: number): (number | "gap")[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1]! > 1) out.push("gap");
    out.push(p);
  });
  return out;
}

export function Pagination({
  page,
  total,
  onChange,
  size = PAGE_SIZE,
  noun = "entries",
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
  size?: number;
  noun?: string;
}) {
  if (total <= size) return null;
  const pages = pageCountOf(total, size);
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  return (
    <nav className="flex flex-wrap items-center justify-between gap-2 pt-1" aria-label="Pages">
      <span className="text-xs tabular-nums text-muted-foreground">
        {from}–{to} of {total} {noun}
      </span>
      <div className="flex items-center gap-1">
        <Button size="icon-sm" variant="ghost" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </Button>
        {pageList(page, pages).map((p, i) =>
          p === "gap" ? (
            <span key={`gap-${i}`} className="px-1 text-xs text-muted-foreground">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onChange(p)}
              aria-current={p === page ? "page" : undefined}
              className={cn(
                "grid h-8 min-w-8 place-content-center rounded-md px-1.5 text-xs font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring",
                p === page ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {p}
            </button>
          ),
        )}
        <Button size="icon-sm" variant="ghost" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page">
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </nav>
  );
}
