// he ships no types, and dude uses only decode
declare module 'he' {
  const he: { decode(html: string, options?: { isAttributeValue?: boolean }): string };
  export default he;
}
