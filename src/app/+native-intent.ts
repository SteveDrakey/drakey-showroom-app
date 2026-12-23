/** Links that open the app: print-showcase.drakey.co.uk/4821 is a design's code, and goes to the design. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const code = /^(?:[a-z]+:\/\/[^/]*)?\/?(\d{4})\/?(?:[?#].*)?$/.exec(path)?.[1];
  return code ? `/concept/${code}` : path;
}
