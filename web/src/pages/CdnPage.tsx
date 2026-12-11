import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Copy, Download, ExternalLink, FileAudio, FileImage, FileVideo, File as FileIcon, LayoutGrid, List, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { api, type AccountDto, type CdnListDto } from "@/lib/api";
import { useIsAdmin } from "@/lib/me";
import { Pagination, pageCountOf } from "@/components/Pagination";
import { PageHeader } from "@/components/PageHeader";
import { AccountPicker, EmptyState, ResultCount, SearchField, SegmentedFilter } from "@/components/filters";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";

const ACCEPTED_EXTS = ".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.mp3,.m4a,.wav,.ogg";
const IMAGE_EXTS: Record<string, true> = { ".png": true, ".jpg": true, ".jpeg": true, ".webp": true, ".gif": true };
const PAGE = 12;

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

type Media = "image" | "video" | "audio" | "other";
const mediaOf = (mime: string, name: string): Media => {
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name)) return "image";
  if (mime.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(name)) return "video";
  if (mime.startsWith("audio/") || /\.(mp3|m4a|wav|ogg)$/i.test(name)) return "audio";
  return "other";
};
const MEDIA_ICON = { image: FileImage, video: FileVideo, audio: FileAudio, other: FileIcon };

/** Satu baris file yang sudah disatukan dari dua sumber (upload lewat situs ini dan storage portal). */
interface Asset {
  id: string;
  source: "upload" | "storage";
  name: string;
  size: number;
  media: Media;
  url: string | null;
  downloadUrl: string | null;
  service: string | null;
  createdAt: number;
}

type Source = "upload" | "storage";
type MediaFilter = "all" | Media;
type Sort = "newest" | "oldest" | "largest" | "name";

function toAssets(data: CdnListDto | null): Asset[] {
  if (!data) return [];
  const ts = (s: string | null) => (s ? new Date(s).getTime() || 0 : 0);
  return [
    ...data.uploads.map((u) => ({
      id: u.id,
      source: "upload" as const,
      name: u.name,
      size: u.size,
      media: mediaOf(u.mimeType, u.name),
      url: u.url,
      downloadUrl: u.url,
      service: null,
      createdAt: ts(u.createdAt),
    })),
    ...data.storageFiles.map((f) => ({
      id: f.id,
      source: "storage" as const,
      name: f.name,
      size: f.size,
      media: mediaOf(f.mimeType, f.name),
      url: f.url,
      downloadUrl: f.downloadUrl ?? f.url,
      service: f.service,
      createdAt: ts(f.createdAt),
    })),
  ];
}

async function copyLink(url: string, name: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Link copied", name);
  } catch {
    toast.error("Could not copy", "The browser blocked clipboard access.");
  }
}

export function CdnPage({ accountId, onSelectAccount }: { accountId: string | null; onSelectAccount: (id: string) => void }) {
  const isAdmin = useIsAdmin();
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);
  const [data, setData] = useState<CdnListDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [lastUpload, setLastUpload] = useState<{ name: string; url: string } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [source, setSource] = useState<Source>("upload");
  const [media, setMedia] = useState<MediaFilter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [page, setPage] = useState(1);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api.accounts().then((list) => {
      setAccounts(list);
      if (!accountId && list.length > 0) onSelectAccount((list.find((a) => a.enabled && a.status === "valid") ?? list[0]!).id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadFiles = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.cdnFiles(id));
    } catch (e) {
      setError((e as Error).message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!accountId) return;
    setLastUpload(null);
    setPage(1);
    void loadFiles(accountId);
  }, [accountId, loadFiles]);

  useEffect(() => setPage(1), [source, media, sort, search]);

  function pickFile(f: File | undefined) {
    if (!f) return;
    const dot = f.name.lastIndexOf(".");
    const ext = dot >= 0 ? f.name.slice(dot).toLowerCase() : "";
    if (!ACCEPTED_EXTS.split(",").includes(ext)) {
      toast.error("This file type isn't accepted", "Use png, jpg, webp, gif, mp4, webm, mov, mp3, m4a, wav or ogg.");
      return;
    }
    const maxBytes = IMAGE_EXTS[ext] ? 10 * 1024 * 1024 : 100 * 1024 * 1024;
    if (f.size === 0 || f.size > maxBytes) {
      toast.error("File is too large", IMAGE_EXTS[ext] ? "Images can be up to 10 MB." : "Video and audio can be up to 100 MB.");
      return;
    }
    setFile(f);
  }

  async function handleUpload(e: SyntheticEvent) {
    e.preventDefault();
    if (!accountId || !file || uploading) return;
    setUploading(true);
    try {
      const res = await api.cdnUpload(accountId, file);
      if (res.upload.url) setLastUpload({ name: res.upload.name, url: res.upload.url });
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.success("Uploaded", res.upload.name);
      setSource("upload");
      await loadFiles(accountId);
    } catch (err) {
      toast.error("Upload failed", (err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(a: Asset) {
    if (!accountId || !isAdmin) return;
    setDeletingId(a.id);
    try {
      await api.cdnDelete(accountId, a.id, a.source);
      toast.success("Deleted", a.name);
      setConfirmId(null);
      await loadFiles(accountId);
    } catch (err) {
      toast.error("Delete failed", (err as Error).message);
    } finally {
      setDeletingId(null);
    }
  }

  const usagePct = data?.usage.limitBytes ? Math.min(100, Math.round((data.usage.currentBytes / data.usage.limitBytes) * 100)) : 0;
  const assets = useMemo(() => toAssets(data), [data]);
  const ofSource = assets.filter((a) => a.source === source);
  const q = search.trim().toLowerCase();
  const searched = ofSource.filter((a) => !q || a.name.toLowerCase().includes(q) || (a.service ?? "").toLowerCase().includes(q) || (a.url ?? "").toLowerCase().includes(q));
  const countMedia = (m: MediaFilter) => searched.filter((a) => m === "all" || a.media === m).length;
  const visible = useMemo(() => {
    const by: Record<Sort, (a: Asset, b: Asset) => number> = {
      newest: (a, b) => b.createdAt - a.createdAt,
      oldest: (a, b) => a.createdAt - b.createdAt,
      largest: (a, b) => b.size - a.size,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return searched.filter((a) => media === "all" || a.media === media).sort(by[sort]);
  }, [searched, media, sort]);
  const currentPage = Math.min(page, pageCountOf(visible.length, PAGE));
  const paged = visible.slice((currentPage - 1) * PAGE, currentPage * PAGE);
  const filtering = !!q || media !== "all";
  const reset = () => {
    setSearch("");
    setMedia("all");
  };

  return (
    <div className="min-h-full">
      <PageHeader
        title="CDN storage"
        subtitle="Upload images, video and audio to the Premium Portal CDN and share the links."
        actions={
          accountId && (
            <Button variant="outline" disabled={loading} onClick={() => void loadFiles(accountId)} aria-label="Reload files" title="Reload files">
              <RefreshCw className={cn("size-4", loading && "animate-spin")} />
              <span className="hidden sm:inline">Reload</span>
            </Button>
          )
        }
      />

      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-8">
        {!accounts ? (
          <Skeleton className="h-9 w-72" />
        ) : accounts.length === 0 ? (
          <EmptyState title="No accounts yet" hint="An admin needs to add an account before files can be uploaded." />
        ) : (
          accounts.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm text-muted-foreground">Storage of</span>
              <AccountPicker accounts={accounts} value={accountId} onChange={onSelectAccount} />
            </div>
          )
        )}

        {accountId && (
          <Card>
            <CardHeader className="has-data-[slot=card-action]:grid-cols-[1fr_auto]">
              <CardTitle>Upload a file</CardTitle>
              <CardDescription>Images up to 10 MB (png, jpg, webp, gif). Video and audio up to 100 MB (mp4, webm, mov, mp3, m4a, wav, ogg).</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {data && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-muted-foreground">Storage used</span>
                    <span className="tabular-nums">
                      <span className="font-semibold">{formatBytes(data.usage.currentBytes)}</span>
                      <span className="text-muted-foreground"> of {formatBytes(data.usage.limitBytes)}</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary" role="meter" aria-valuenow={usagePct} aria-valuemin={0} aria-valuemax={100} aria-label="Storage used">
                    <div
                      className={cn("h-full rounded-full", usagePct >= 90 ? "bg-destructive" : usagePct >= 75 ? "bg-[var(--runway-soon)]" : "bg-brand")}
                      style={{ width: `${usagePct}%` }}
                    />
                  </div>
                </div>
              )}

              {error && <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">Could not load the file list: {error}. Try Reload, or refresh this account on the Dashboard.</p>}

              <form onSubmit={(e) => void handleUpload(e)}>
                <input ref={fileInputRef} type="file" accept={ACCEPTED_EXTS} className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    pickFile(e.dataTransfer.files?.[0]);
                  }}
                  className={cn(
                    "flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors",
                    dragging ? "border-brand bg-accent" : "border-border",
                  )}
                >
                  {file ? (
                    <>
                      <div className="flex max-w-full items-center gap-2 text-sm">
                        {(() => {
                          const Icon = MEDIA_ICON[mediaOf(file.type, file.name)];
                          return <Icon className="size-5 shrink-0 text-brand" />;
                        })()}
                        <span className="truncate font-medium">{file.name}</span>
                        <span className="shrink-0 text-muted-foreground">{formatBytes(file.size)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setFile(null);
                            if (fileInputRef.current) fileInputRef.current.value = "";
                          }}
                          aria-label="Remove chosen file"
                          className="grid size-6 place-content-center rounded text-muted-foreground hover:text-foreground"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                      <Button type="submit" disabled={uploading}>
                        <Upload className="size-4" />
                        {uploading ? "Uploading…" : "Upload"}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Upload className="size-6 text-muted-foreground" />
                      <p className="text-sm text-muted-foreground">Drop a file here, or</p>
                      <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
                        Choose a file
                      </Button>
                    </>
                  )}
                </div>
              </form>

              {lastUpload && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand/40 bg-accent/60 px-4 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{lastUpload.name}</span> is live.
                    <span className="block truncate text-xs text-muted-foreground">{lastUpload.url}</span>
                  </span>
                  <Button size="sm" onClick={() => void copyLink(lastUpload.url, lastUpload.name)}>
                    <Copy className="size-3.5" /> Copy link
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => window.open(lastUpload.url, "_blank")}>
                    <ExternalLink className="size-3.5" /> Open
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {accountId && isAdmin && (
          <Card>
            <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedFilter<Source>
                  label="File source"
                  value={source}
                  onChange={setSource}
                  options={[
                    { value: "upload", label: "Uploaded here", count: assets.filter((a) => a.source === "upload").length },
                    { value: "storage", label: "Portal storage", count: assets.filter((a) => a.source === "storage").length },
                  ]}
                />
                <div className="flex gap-0.5 rounded-lg bg-secondary p-1" role="radiogroup" aria-label="View">
                  {(
                    [
                      ["grid", LayoutGrid, "Grid view"],
                      ["list", List, "List view"],
                    ] as const
                  ).map(([v, Icon, label]) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={view === v}
                      aria-label={label}
                      title={label}
                      onClick={() => setView(v)}
                      className={cn(
                        "grid size-7 place-content-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                        view === v && "bg-card text-foreground shadow-panel",
                      )}
                    >
                      <Icon className="size-4" />
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
                <SearchField value={search} onChange={setSearch} placeholder="Search file name or link" />
                <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
                  <SelectTrigger aria-label="Sort files">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="newest">Newest first</SelectItem>
                    <SelectItem value="oldest">Oldest first</SelectItem>
                    <SelectItem value="largest">Largest first</SelectItem>
                    <SelectItem value="name">Name A–Z</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <SegmentedFilter<MediaFilter>
                label="File type"
                size="sm"
                value={media}
                onChange={setMedia}
                options={[
                  { value: "all", label: "All types", count: countMedia("all") },
                  { value: "image", label: "Images", count: countMedia("image") },
                  { value: "video", label: "Video", count: countMedia("video") },
                  { value: "audio", label: "Audio", count: countMedia("audio") },
                ]}
              />
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {loading && !data ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: 3 }, (_, i) => (
                    <Skeleton key={i} className="h-40 w-full" />
                  ))}
                </div>
              ) : error && !data ? (
                <EmptyState
                  title="Files couldn't be loaded"
                  hint="The portal rejected the request, so this list may be incomplete. Reload once the account is signed in again."
                  action={
                    <Button size="sm" variant="outline" disabled={loading} onClick={() => accountId && void loadFiles(accountId)}>
                      <RefreshCw className={cn("size-3.5", loading && "animate-spin")} /> Reload
                    </Button>
                  }
                />
              ) : visible.length === 0 ? (
                <EmptyState
                  title={ofSource.length === 0 ? (source === "upload" ? "Nothing uploaded yet" : "The portal storage is empty") : "No files match these filters"}
                  hint={ofSource.length === 0 && source === "upload" ? "Files you upload above show up here with a link to share." : undefined}
                  action={
                    filtering && (
                      <button type="button" onClick={reset} className="text-sm font-medium text-brand hover:underline">
                        Clear filters
                      </button>
                    )
                  }
                />
              ) : (
                <>
                  <ResultCount shown={visible.length} total={ofSource.length} noun="files" onReset={reset} />
                  <ul className={cn(view === "grid" ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3" : "flex flex-col divide-y divide-border/60")}>
                    {paged.map((a) => (
                      <AssetItem
                        key={`${a.source}:${a.id}`}
                        asset={a}
                        view={view}
                        canDelete={isAdmin}
                        confirming={confirmId === a.id}
                        deleting={deletingId === a.id}
                        onAskDelete={() => setConfirmId(a.id)}
                        onCancelDelete={() => setConfirmId(null)}
                        onDelete={() => void handleDelete(a)}
                      />
                    ))}
                  </ul>
                  <Pagination page={currentPage} total={visible.length} onChange={setPage} size={PAGE} noun="files" />
                </>
              )}
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

function AssetItem({
  asset: a,
  view,
  canDelete,
  confirming,
  deleting,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  asset: Asset;
  view: "grid" | "list";
  canDelete: boolean;
  confirming: boolean;
  deleting: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  const Icon = MEDIA_ICON[a.media];
  const meta = [formatBytes(a.size), a.service, a.createdAt ? new Date(a.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" }) : null]
    .filter(Boolean)
    .join(", ");

  const actions = confirming ? (
    <div className="flex items-center gap-1.5">
      <span className="text-xs text-destructive">Delete for good?</span>
      <Button size="sm" variant="destructive" disabled={deleting} onClick={onDelete}>
        {deleting ? "Deleting…" : "Delete"}
      </Button>
      <Button size="sm" variant="ghost" onClick={onCancelDelete}>
        Cancel
      </Button>
    </div>
  ) : (
    <div className="flex items-center gap-1">
      {a.url && (
        <Button size="sm" variant="outline" onClick={() => void copyLink(a.url!, a.name)}>
          <Copy className="size-3.5" /> Copy link
        </Button>
      )}
      {a.downloadUrl && (
        <Button size="icon-sm" variant="ghost" title="Open or download" aria-label={`Open ${a.name}`} onClick={() => window.open(a.downloadUrl!, "_blank")}>
          <Download className="size-3.5" />
        </Button>
      )}
      {canDelete && (
        <Button size="icon-sm" variant="ghost" title="Delete file" aria-label={`Delete ${a.name}`} onClick={onAskDelete}>
          <Trash2 className="size-3.5 text-destructive" />
        </Button>
      )}
    </div>
  );

  if (view === "list") {
    return (
      <li className="flex flex-wrap items-center gap-3 py-2.5">
        <Icon className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium" title={a.name}>
            {a.name}
          </div>
          <div className="truncate text-xs text-muted-foreground">{meta}</div>
        </div>
        {actions}
      </li>
    );
  }

  return (
    <li className="flex flex-col overflow-hidden rounded-xl border border-border bg-card">
      <div className="grid aspect-[16/10] place-content-center overflow-hidden bg-secondary">
        {a.media === "image" && a.url ? (
          <img src={a.url} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          <Icon className="size-8 text-muted-foreground" />
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium" title={a.name}>
            {a.name}
          </div>
          <div className="truncate text-xs text-muted-foreground">{meta}</div>
        </div>
        <div className="mt-auto">{actions}</div>
      </div>
    </li>
  );
}
