const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const safeUrl = (url: string): string | null => {
  const t = url.trim();
  if (/^https?:\/\//i.test(t)) return t;
  if (/^mailto:/i.test(t)) return t;
  if (t.startsWith("#") || t.startsWith("/") || t.startsWith("./") || t.startsWith("../")) return t;
  return null;
};

const inline = (text: string): string => {
  const codes: string[] = [];
  let out = escapeHtml(text).replace(/`([^`]+)`/g, (_m, c: string) => {
    codes.push(c);
    return `\u0000${codes.length - 1}\u0000`;
  });

  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const safe = safeUrl(url);
    return safe ? `<a href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");

  return out.replace(/\u0000(\d+)\u0000/g, (_m, i) => `<code>${escapeHtml(codes[Number(i)])}</code>`);
};

const SPECIAL = /^\s*$|^```|^#{1,6}\s|^>\s?|^\s*([-*+]|\d+\.)\s+|^\s*(---|\*\*\*|___)\s*$|^(\t| {4})/;

/**
 * Render the note's text as Markdown. Deliberately small and dependency-free:
 * headings, lists, quotes, fenced code, rules, bold/italic/strike, inline code
 * and links. Everything is HTML-escaped first, and links only accept http(s),
 * mailto and relative targets, so note text can never inject markup.
 */
export function renderMarkdown(src: string): string {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    const fence = line.match(/^```(.*)$/);
    if (fence) {
      const lang = fence[1].trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(
        `<pre class="md-pre"><code${lang ? ` class="language-${escapeHtml(lang)}"` : ""}>${escapeHtml(buf.join("\n"))}</code></pre>`,
      );
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const lvl = heading[1].length;
      out.push(`<h${lvl} class="md-h">${inline(heading[2])}</h${lvl}>`);
      i++;
      continue;
    }

    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      out.push('<hr class="md-hr">');
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ""));
      out.push(`<blockquote class="md-quote">${renderMarkdown(buf.join("\n"))}</blockquote>`);
      continue;
    }

    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i++].replace(/^\s*([-*+]|\d+\.)\s+/, ""));
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag} class="md-list">${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`);
      continue;
    }

    // Indented code: four spaces or a tab. A run of them is one block, and the
    // common indent is stripped so the code starts at the note's left edge.
    if (/^(\t| {4})/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && (/^(\t| {4})/.test(lines[i]) || /^\s*$/.test(lines[i]))) buf.push(lines[i++]);
      while (buf.length && /^\s*$/.test(buf[buf.length - 1])) buf.pop();
      const dedented = buf.map((l) => l.replace(/^(\t| {4})/, ""));
      out.push(`<pre class="md-pre"><code>${escapeHtml(dedented.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^\s*$/.test(line)) {
      let blanks = 0;
      while (i < lines.length && /^\s*$/.test(lines[i])) { blanks++; i++; }
      // A single empty line is the paragraph break the renderer already puts
      // between blocks; every extra blank line keeps its own line of height.
      for (let n = 1; n < blanks && i < lines.length; n++) out.push('<div class="md-gap"></div>');
      continue;
    }

    const buf: string[] = [];
    while (i < lines.length && !SPECIAL.test(lines[i])) buf.push(lines[i++]);
    out.push(`<p class="md-p">${inline(buf.join("\n")).replace(/\n/g, "<br>")}</p>`);
  }

  return out.join("");
}
