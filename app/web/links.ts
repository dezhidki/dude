// The window's escaper and linker (core.ts), also sent HTML's (markdown.ts), and a mail's HTML put together from its
// parts. Apart from markdown.ts so the window loads no code language: those are the looks worker's.

// the one escaper
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c] as string);

/** the links in escaped text, each made by `a`: the writing box's, and the window's in plain-text mail and an event's
 * notes. One pass, so a link made is never read again: an address inside one would make another, whose " ends the
 * first one's href, and the rest would be the mail's own attributes. <https://…>, as a quoted HTML mail or Outlook's
 * text writes a link's address after its text: the address ends at the next &lt; or &gt;, so a run of &lt;https://
 * with no &gt; is read once, not rescanned to its end from each one. A bare address, after a space, a ( or a quote,
 * takes an escape (&amp; &#39; …) whole, and never ends on one, on a closing bracket or quote (”https://…”, 「…」,
 * „…“, »…«) or on a *: a ' or & typed after it is not its. ( ) and [ ] are its only in pairs, so it may end on (1) or
 * [1]. It stops at a &lt;, as Outlook's text writes
 * https://…<https://…>. After a quote it ends at that quote ("https://…"b). wide
 * (the window): after any mark too (Link:https://…, [https://…], 詳細はhttps://…); sent HTML keeps *https://…* emphasis */
export const links = (s: string, a: (url: string) => string, wide = false) =>
  s.replace(
    /&lt;((?:https?:\/\/|mailto:)(?:[^\s&\0]|&(?![lg]t;))+)&gt;|(^|[^\w/]|&quot;|&#39;)(https?:\/\/(?:[^\s<()[\]&\0]|&(?:amp|gt|quot|#39);|\([^\s<()\0]*\)|\[[^\s<()[\]\0]*\])*(?:[^\s<.,;:!?()[\]&\0\p{Pe}\p{Pf}\p{Pi}*]|\([^\s<()\0]*\)|\[[^\s<()[\]\0]*\]))/gu,
    (all, angle: string | undefined, b: string, u: string) => {
      if (angle) {
        return a(angle);
      }
      if (!wide && !/^(|[\s(]|&quot;|&#39;)$/.test(b)) {
        return all;
      }
      const q = b[0] === '&' ? u.indexOf(b) : -1; // after &quot; or &#39;
      return q < 0 ? b + a(u) : b + a(u.slice(0, q)) + u.slice(q);
    },
  );

// Gmail clips a mail whose HTML is over about 102 KB as sent ("[Message clipped]"), counted in bytes, its quoted-printable
// or base64 included; coloured code adds ~30 bytes a token. Counted as quoted-printable, which colours' Latin letters
// bring on: a byte over 0x7e, or an =, takes 3
const CLIP = 60_000;
const PRE = /<pre\b[^>]*><code>[\s\S]*?<\/code><\/pre>/g; // a code block: its text is escaped, so no </code> in it

/** a mail's HTML under CLIP bytes where it can be: the biggest code blocks lose their colours first, each still
 * monospace with its text whole. Nothing else is taken off */
function fit(h: string): string {
  const size = (s: string) => new TextEncoder().encode(s).reduce((n, b) => n + (b > 0x7e || b === 0x3d ? 3 : 1), 0);
  let over = size(h) - CLIP;
  if (over <= 0) {
    return h;
  }
  const bare = new Map<number, string>(); // by where it starts
  for (const m of [...h.matchAll(PRE)].sort((a, b) => b[0].length - a[0].length)) {
    if (over <= 0) {
      break;
    }
    const b = m[0].replace(/<span style="color:[^"]*">|<\/span>/g, '');
    bare.set(m.index, b);
    over -= size(m[0]) - size(b);
  }
  return h.replace(PRE, (m, at: number) => bare.get(at) ?? m);
}

/** a mail's sent HTML from its text's and its quote's (toHtml, from the looks worker). A part the worker gave up on (null)
 * goes as its text, so the other keeps its formatting; a reply's quote is wrapped as Gmail wraps it, so mail apps fold
 * it and a draft opened again finds it (compose.ts openCopy); a forward's part stays in view */
export function mailHtml(text: string, th: string | null, quote: string, qh: string | null, wrap: boolean): string {
  const part = (h: string | null, t: string) => h ?? `<div style="white-space:pre-wrap">${esc(t)}</div>`,
    q = quote ? part(qh, quote) : '';
  return fit(part(th, text) + (q && wrap ? `<div class="gmail_quote">${q}</div>` : q));
}
