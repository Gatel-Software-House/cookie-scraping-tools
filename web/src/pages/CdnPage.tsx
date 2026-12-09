import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Copy, Download, ExternalLink, FileImage, HardDrive, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import { api, type AccountDto, type CdnListDto, type CdnUploadItemDto } from "@/lib/api";
import { useIsAdmin } from "@/lib/me";
import { Pagination, pageCountOf, PAGE_SIZE } from "@/components/Pagination";
import { PageHeader } from "@/components/PageHeader";
import { toast } from "@/lib/toast";

const ACCEPTED_EXTS = ".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.mp3,.m4a,.wav,.ogg";
const IMAGE_EXTS: Record<string, true> = { ".png": true, ".jpg": true, ".jpeg": true, ".webp": true, ".gif": true };

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function CdnPage({ accountId, onSelectAccount }: { accountId: string | null; onSelectAccount: (id: string) => void }) {
  const isAdmin = useIsAdmin();
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);
  const [data, setData] = useState<CdnListDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [uploadsPage, setUploadsPage] = useState(1);
  const [storagePage, setStoragePage] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [lastUpload, setLastUpload] = useState<CdnUploadItemDto | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api.accounts().then((list) => {
      setAccounts(list);
      if (!accountId && list.length > 0) onSelectAccount(list[0]!.id);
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
    setUploadsPage(1);
    setStoragePage(1);
    void loadFiles(accountId);
  }, [accountId, loadFiles]);

  function pickFile(f: File | undefined) {
    if (!f) return;
    const dot = f.name.lastIndexOf(".");
    const ext = dot >= 0 ? f.name.slice(dot).toLowerCase() : "";
    if (!ACCEPTED_EXTS.split(",").includes(ext)) {
      toast.error("Unsupported file type", "PPE CDN accepts png, jpg, webp, gif, mp4, webm, mov, mp3, m4a, wav, ogg");
      return;
    }
    const maxBytes = IMAGE_EXTS[ext] ? 10 * 1024 * 1024 : 100 * 1024 * 1024;
    if (f.size === 0 || f.size > maxBytes) {
      toast.error("Invalid file size", `Max ${IMAGE_EXTS[ext] ? "10 MB for images" : "100 MB for video/audio"}`);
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
      setLastUpload(res.upload);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.success("Uploaded to PPE CDN", res.upload.name);
      await loadFiles(accountId);
    } catch (err) {
      toast.error("Upload failed", (err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(fileId: string, source: "storage" | "upload") {
    if (!accountId || !isAdmin) return;
    setDeletingId(fileId);
    try {
      await api.cdnDelete(accountId, fileId, source);
      toast.success("Deleted from PPE CDN");
      await loadFiles(accountId);
    } catch (err) {
      toast.error("Delete failed", (err as Error).message);
    } finally {
      setDeletingId(null);
    }
  }

  const usagePct = useMemo(() => {
    if (!data || !data.usage.limitBytes) return 0;
    return Math.min(100, Math.round((data.usage.currentBytes / data.usage.limitBytes) * 100));
  }, [data]);

  const q = search.trim().toLowerCase();
  const visibleUploads = useMemo(
    () => (data?.uploads ?? []).filter((u) => !q || u.name.toLowerCase().includes(q) || (u.url ?? "").toLowerCase().includes(q)),
    [data, q],
  );
  const visibleStorage = useMemo(
    () =>
      (data?.storageFiles ?? []).filter(
        (f) => !q || f.name.toLowerCase().includes(q) || f.service.toLowerCase().includes(q) || (f.url ?? "").toLowerCase().includes(q),
      ),
    [data, q],
  );
  const currentUploadsPage = Math.min(uploadsPage, pageCountOf(visibleUploads.length));
  const pagedUploads = visibleUploads.slice((currentUploadsPage - 1) * PAGE_SIZE, currentUploadsPage * PAGE_SIZE);
  const currentStoragePage = Math.min(storagePage, pageCountOf(visibleStorage.length));
  const pagedStorage = visibleStorage.slice((currentStoragePage - 1) * PAGE_SIZE, currentStoragePage * PAGE_SIZE);

  return (
    <div className="min-h-full bg-background">
      <PageHeader title="CDN Storage" subtitle="Upload media assets to Premium Portal Extended CDN and manage stored files." />

      <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <label className="text-sm font-medium text-foreground">Account</label>
            {!accounts ? (
              <Skeleton className="h-10 w-full max-w-xs" />
            ) : accounts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No accounts configured.</p>
            ) : (
              <Select value={accountId ?? undefined} onValueChange={onSelectAccount}>
                <SelectTrigger className="max-w-xs">
                  <SelectValue placeholder="Select an account…" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.label} {a.isPrimary && <Badge variant="secondary">Primary</Badge>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          {accountId && (
            <Button size="sm" variant="outline" disabled={loading} onClick={() => void loadFiles(accountId)}>
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          )}
        </div>

        {accountId && (
          <>
            <Card className="shadow-panel">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <HardDrive className="size-4 text-primary" />
                  Storage & Asset Upload
                </CardTitle>
                <CardDescription>
                  Uses PPE presigned R2 storage (<code>cdn-ppe.premiumportal.id</code>). Server permits images (max 10 MB: png, jpg, webp, gif) and
                  video/audio (max 100 MB: mp4, webm, mov, mp3, m4a, wav, ogg).
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {data && (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">Storage quota</span>
                      <span className="tabular-nums text-muted-foreground">
                        {formatBytes(data.usage.currentBytes)} / {formatBytes(data.usage.limitBytes)} ({usagePct}%)
                      </span>
                    </div>
                    <Progress value={usagePct} />
                  </div>
                )}

                {error && <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}

                <form onSubmit={(e) => void handleUpload(e)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <FileImage className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{file ? `${file.name} (${formatBytes(file.size)})` : "Choose image, video, or audio asset"}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={ACCEPTED_EXTS}
                      className="hidden"
                      onChange={(e) => pickFile(e.target.files?.[0])}
                    />
                    <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                      <Upload className="size-3.5" />
                      Choose file
                    </Button>
                    <Button type="submit" size="sm" disabled={!file || uploading}>
                      {uploading ? "Uploading…" : "Upload to CDN"}
                    </Button>
                  </div>
                </form>

                {lastUpload?.url && (
                  <div className="flex flex-col gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="truncate font-medium">Uploaded: {lastUpload.name}</span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            void navigator.clipboard.writeText(lastUpload.url!);
                            toast.success("CDN URL copied");
                          }}
                        >
                          <Copy className="size-3.5" />
                          Copy URL
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => window.open(lastUpload.url!, "_blank")}>
                          <ExternalLink className="size-3.5" />
                          Open
                        </Button>
                      </div>
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">{lastUpload.url}</div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="shadow-panel">
              <CardHeader>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-8"
                    placeholder="Search uploaded CDN files or URLs…"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setUploadsPage(1);
                      setStoragePage(1);
                    }}
                  />
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <div className="text-xs font-medium text-muted-foreground">CDN Assets ({visibleUploads.length})</div>
                  {loading && !data ? (
                    <Skeleton className="h-12 w-full" />
                  ) : visibleUploads.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No CDN assets uploaded yet.</p>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {pagedUploads.map((u) => (
                        <li key={u.id} className="flex flex-col gap-1.5 rounded-xl border border-border px-3 py-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="truncate font-medium">{u.name}</span>
                            <div className="flex items-center gap-1.5">
                              <Badge variant="secondary">{formatBytes(u.size)}</Badge>
                              <Badge variant="outline">{u.mimeType}</Badge>
                              {u.url && (
                                <>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    title="Copy CDN URL"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(u.url!);
                                      toast.success("CDN URL copied");
                                    }}
                                  >
                                    <Copy className="size-3.5" />
                                  </Button>
                                  <Button size="icon-sm" variant="ghost" title="Open CDN file" onClick={() => window.open(u.url!, "_blank")}>
                                    <ExternalLink className="size-3.5" />
                                  </Button>
                                </>
                              )}
                              {isAdmin && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  title="Delete asset"
                                  disabled={deletingId === u.id}
                                  onClick={() => void handleDelete(u.id, "upload")}
                                >
                                  <Trash2 className="size-3.5 text-destructive" />
                                </Button>
                              )}
                            </div>
                          </div>
                          {u.url && <div className="truncate font-mono text-[11px] text-muted-foreground">{u.url}</div>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Pagination page={currentUploadsPage} total={visibleUploads.length} onChange={setUploadsPage} />
                </div>

                <div className="flex flex-col gap-2 border-t border-border pt-3">
                  <div className="text-xs font-medium text-muted-foreground">
                    PPE Storage Files ({visibleStorage.length}){!isAdmin ? " · Similarity files hidden" : ""}
                  </div>
                  {loading && !data ? (
                    <Skeleton className="h-12 w-full" />
                  ) : visibleStorage.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No visible storage files.</p>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {pagedStorage.map((f) => (
                        <li key={f.id} className="flex flex-col gap-1.5 rounded-xl border border-border px-3 py-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="truncate font-medium">{f.name}</span>
                            <div className="flex items-center gap-1.5">
                              <Badge variant="outline">{f.service}</Badge>
                              <Badge variant="secondary">{formatBytes(f.size)}</Badge>
                              {f.url && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  title="Copy CDN URL"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(f.url!);
                                    toast.success("CDN URL copied");
                                  }}
                                >
                                  <Copy className="size-3.5" />
                                </Button>
                              )}
                              {(f.downloadUrl || f.url) && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  title="Download file"
                                  onClick={() => window.open((f.downloadUrl ?? f.url)!, "_blank")}
                                >
                                  <Download className="size-3.5" />
                                </Button>
                              )}
                              {isAdmin && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  title="Delete storage file"
                                  disabled={deletingId === f.id}
                                  onClick={() => void handleDelete(f.id, "storage")}
                                >
                                  <Trash2 className="size-3.5 text-destructive" />
                                </Button>
                              )}
                            </div>
                          </div>
                          {f.url && <div className="truncate font-mono text-[11px] text-muted-foreground">{f.url}</div>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Pagination page={currentStoragePage} total={visibleStorage.length} onChange={setStoragePage} />
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
