// Wrap long plain-text lines for sending: keeps quote marks and list indents, leaves code fences and long words alone.
// A word a plain-text reader (or a mail server: From) takes for markup at the start of a line.
const RISKY = /^(>|[-*+]$|\d+[.)]$|#+$|From$)/;

export function wrap(text: string, width = 78): string {
  let fenced = false;
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line.replace(/^(\s*>\s?)*/, ''))) {
        fenced = !fenced;
        return line;
      }
      if (fenced || line.length <= width) {
        return line;
      }
      const quote = (line.match(/^(\s*>\s?)*/) as RegExpMatchArray)[0];
      const rest = line.slice(quote.length);
      const lead = (rest.match(/^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/) as RegExpMatchArray)[0];
      const next = quote + ' '.repeat(lead.length);
      const out: string[] = [];
      let cur = quote + lead;
      let empty = true; // nothing but the prefix on this line yet
      let prev = ''; // the last word on this line, and how many words it has
      let count = 0;
      for (const w of rest.slice(lead.length).split(' ')) {
        if (!empty && cur.length + 1 + w.length > width) {
          if (!w) {
            continue; // a trailing space must not leave a prefix-only line
          }
          // a risky word does not start the next line: its neighbour comes down with it, if the line keeps a word
          const carry = RISKY.test(w) && count > 1;
          out.push(carry ? cur.slice(0, cur.length - prev.length - 1) : cur);
          cur = next + (carry ? prev : '');
          empty = !carry;
          count = carry ? 1 : 0;
        }
        cur += (empty ? '' : ' ') + w;
        empty = false;
        prev = w;
        count++;
      }
      out.push(cur);
      return out.join('\n');
    })
    .join('\n');
}
