/**
 * Model sering menutup `*miring*` langsung dengan huruf (`formal.*Saya`),
 * menulis `##Judul` tanpa spasi, atau memakai delimiter LaTeX `\(...\)` yang
 * tidak dikenali remark-math. Rapikan semuanya; blok kode tidak disentuh.
 */
export function normalizeMarkdown(source: string) {
  let inFence = false;
  return source
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      let out = line.replace(/^(#{1,6})(?=[^\s#])/, "$1 ");
      out = out.replace(/\\\((.+?)\\\)/g, (_, expr) => `$${String(expr).trim()}$`);
      out = out.replace(/\\\[(.+?)\\\]/g, (_, expr) => `\n$$\n${String(expr).trim()}\n$$\n`);
      if ((out.match(/\*/g) ?? []).length >= 2) {
        out = out.replace(/([.!?,;:)"'\]])(\*{1,3})(?=[\p{L}\p{N}])/gu, "$1$2 ");
      }
      return out;
    })
    .join("\n");
}
