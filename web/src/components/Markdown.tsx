import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Check, Copy } from "lucide-react";
import { normalizeMarkdown } from "@/lib/markdown";
import "katex/dist/katex.min.css";

/**
 * Render markdown dari AI tanpa HTML mentah: react-markdown meng-escape HTML
 * dan menolak URL berbahaya, jadi balasan model aman ditampilkan apa adanya.
 */
function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement | null>(null);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(ref.current?.innerText ?? "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard diblokir browser; biarkan teks tetap bisa diseleksi manual.
    }
  }
  return (
    <div className="group/code relative my-3 overflow-hidden rounded-lg border bg-muted/40">
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={copied ? "Copied" : "Copy code"}
        className="absolute right-2 top-2 grid size-7 place-content-center rounded-md border bg-background/80 text-muted-foreground opacity-0 transition hover:text-foreground group-hover/code:opacity-100 focus-visible:opacity-100"
      >
        {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
      <pre ref={ref} className="overflow-x-auto p-3 pr-10 text-xs leading-relaxed">
        {children}
      </pre>
    </div>
  );
}

function MdImage({ src, alt }: ComponentProps<"img">) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return (
    <a href={src} target="_blank" rel="noreferrer noopener" className="my-2 block w-fit">
      <img
        src={src}
        alt={alt ?? ""}
        onError={() => setBroken(true)}
        loading="lazy"
        className="max-h-72 max-w-full rounded-lg border object-contain"
      />
    </a>
  );
}

const components: Components = {
  h1: ({ children }) => <h1 className="mb-2 mt-4 text-lg font-semibold tracking-tight first:mt-0">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-2 mt-4 text-base font-semibold tracking-tight first:mt-0">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-1.5 mt-3 text-sm font-semibold first:mt-0">{children}</h3>,
  h4: ({ children }) => <h4 className="mb-1.5 mt-3 text-sm font-medium first:mt-0">{children}</h4>,
  p: ({ children }) => <p className="my-2 leading-relaxed first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5 first:mt-0 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5 first:mt-0 last:mb-0">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed [&>p]:my-0">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>
  ),
  hr: () => <hr className="my-4 border-border/70" />,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer noopener" className="font-medium text-brand underline underline-offset-2 hover:text-brand/80">
      {children}
    </a>
  ),
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="text-muted-foreground line-through">{children}</del>,
  img: MdImage,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
  th: ({ children }) => <th className="border-b border-border/70 px-3 py-2 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b border-border/40 px-3 py-2 align-top last:border-b-0">{children}</td>,
  code: ({ className, children }) => (
    <code className={className ? `font-mono ${className}` : "rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]"}>
      {children}
    </code>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  // Kode di dalam pre sudah dibungkus CodeBlock; reset gaya inline-nya.
  input: ({ checked }) => (
    <input type="checkbox" checked={checked} readOnly className="mr-1.5 accent-brand" />
  ),
};

export function Markdown({ content }: { content: string }) {
  return (
    <div className="markdown text-sm leading-relaxed text-foreground [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:py-1 [&_pre_code]:rounded-none [&_pre_code]:bg-transparent [&_pre_code]:p-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
        components={components}
      >
        {normalizeMarkdown(content)}
      </ReactMarkdown>
    </div>
  );
}
