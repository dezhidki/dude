// Wrap long plain-text lines for sending: keeps quote marks and list indents, leaves code fences and long words alone.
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
      for (const w of rest.slice(lead.length).split(' ')) {
        if (!empty && cur.length + 1 + w.length > width) {
          if (!w) {
            continue; // a trailing space must not leave a prefix-only line
          }
          out.push(cur);
          cur = next;
          empty = true;
        }
        cur += (empty ? '' : ' ') + w;
        empty = false;
      }
      out.push(cur);
      return out.join('\n');
    })
    .join('\n');
}
