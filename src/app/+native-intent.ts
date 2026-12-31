/** Links that open the app: print-showcase.drakey.co.uk/4821 is a design's code, and goes to the design. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const code = /^(?:[a-z]+:\/\/[^/]*)?\/?(\d{4})\/?(?:[?#].*)?$/.exec(path)?.[1];
  if (code) return `/concept/${code}`;
  // a private design's link says whether it's just to look at (comments=0). One that doesn't say puts the comments back, if an earlier link took them away
  return /\/concept\/[\w-]+/.test(path) && !/[?&]comments=/.test(path) ? path.replace(/^([^?#]*)(?:\?([^#]*))?/, (_, at, q) => `${at}?${q ? `${q}&` : ''}comments=1`) : path;
}
