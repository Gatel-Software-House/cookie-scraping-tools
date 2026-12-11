import { useEffect, useState } from "react";
import { AppWindow } from "lucide-react";
import { faviconUrl } from "@/lib/favicon";

/** Ikon 1 app: pakai logo asli dari provider (/api/app-logo/:file), fallback ke favicon situs tujuan lalu inisial/ikon. */
export function AppIcon({
  url,
  logo,
  name,
  className = "size-7",
}: {
  url: string | null;
  logo?: string | null;
  name?: string;
  className?: string;
}) {
  const logoSrc = logo ? (/^https?:\/\//i.test(logo) ? logo : `/api/app-logo/${encodeURIComponent(logo)}`) : null;
  const favSrc = faviconUrl(url);
  const sources = [logoSrc, favSrc].filter((s, i, arr): s is string => !!s && arr.indexOf(s) === i);
  const [tier, setTier] = useState(0);
  useEffect(() => setTier(0), [logoSrc, favSrc]);

  const src = sources[tier];
  const initial = name?.trim().charAt(0).toUpperCase();

  return (
    <div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary ${className}`}>
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="size-full object-contain p-1"
          onError={() => setTier((t) => t + 1)}
        />
      ) : initial ? (
        <span className="text-xs font-semibold text-muted-foreground">{initial}</span>
      ) : (
        <AppWindow className="size-3.5 text-muted-foreground" />
      )}
    </div>
  );
}
