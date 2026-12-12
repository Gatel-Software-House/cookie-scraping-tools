import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeMarkdown } from "../web/src/lib/markdown.ts";

describe("normalizeMarkdown", () => {
  it("inserts the missing space after an emphasis delimiter followed by a word", () => {
    assert.equal(
      normalizeMarkdown("*Skor ini estimasi.*Saya lanjut"),
      "*Skor ini estimasi.* Saya lanjut",
    );
    assert.equal(normalizeMarkdown("**Tebal.**Lanjut"), "**Tebal.** Lanjut");
  });

  it("adds the space CommonMark requires after heading hashes", () => {
    assert.equal(normalizeMarkdown("##Judul"), "## Judul");
    assert.equal(normalizeMarkdown("## Sudah benar"), "## Sudah benar");
  });

  it("leaves valid inline emphasis and fenced code untouched", () => {
    assert.equal(normalizeMarkdown("kata *miring* biasa"), "kata *miring* biasa");
    const code = "```js\nconst a = 1*2;\n##bukan heading\n```";
    assert.equal(normalizeMarkdown(code), code);
  });

  it("does not touch multiplication or intraword asterisks", () => {
    assert.equal(normalizeMarkdown("2*3 = 6"), "2*3 = 6");
    assert.equal(normalizeMarkdown("a*b*c"), "a*b*c");
  });

  it("converts LaTeX bracket delimiters to dollar math", () => {
    assert.equal(normalizeMarkdown("rumus \\(e^{i\\pi}+1=0\\) benar"), "rumus $e^{i\\pi}+1=0$ benar");
    assert.equal(normalizeMarkdown("\\[\\frac{a}{b}\\]"), "\n$$\n\\frac{a}{b}\n$$\n");
  });

  it("keeps math delimiters inside fenced code untouched", () => {
    const code = "```latex\n\\(x^2\\)\n```";
    assert.equal(normalizeMarkdown(code), code);
  });
});
