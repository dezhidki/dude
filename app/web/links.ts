// The window's escaper and linker (core.ts), also sent HTML's (markdown.ts). Apart from markdown.ts so the window loads
// no code language: those are the looks worker's.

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
