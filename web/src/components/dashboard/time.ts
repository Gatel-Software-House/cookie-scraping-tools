/** Helper waktu bersama untuk halaman dashboard (semua input dalam detik unix). */

export const nowSec = () => Math.floor(Date.now() / 1000);

/** Durasi ringkas: "45s", "12m", "5h 20m", "3d 4h". */
export function fmtDuration(sec: number) {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  return h ? `${d}d ${h}h` : `${d}d`;
}

export function timeAgo(ts: number | null) {
  if (!ts) return "Never";
  const s = nowSec() - ts;
  if (s < 10) return "just now";
  return `${fmtDuration(s).split(" ")[0]} ago`;
}

export function untilText(ts: number | null) {
  if (!ts) return "No session";
  const s = ts - nowSec();
  if (s <= 0) return "Expired";
  return `${fmtDuration(s)} left`;
}

export function fullDate(ts: number) {
  return new Date(ts * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
