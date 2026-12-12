/**
 * Model sering menutup `*miring*` langsung dengan huruf (`formal.*Saya`) atau
 * menulis `##Judul` tanpa spasi. CommonMark menolak keduanya, jadi asterisks
 * tampil mentah. Sisipkan spasi yang memang hilang; blok kode tidak disentuh.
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
      if ((out.match(/\*/g) ?? []).length >= 2) {
        out = out.replace(/([.!?,;:)"'\]])(\*{1,3})(?=[\p{L}\p{N}])/gu, "$1$2 ");
      }
      return out;
    })
    .join("\n");
}
