import { mistake, reached } from './reports';

type Handler = (error: unknown, fatal?: boolean) => void;
const errors = (globalThis as { ErrorUtils?: { getGlobalHandler: () => Handler; setGlobalHandler: (h: Handler) => void } }).ErrorUtils;

let open = false;
/** The first screen's been drawn. */
export const isOpen = () => { open = true; reached('open'); };
reached('code');

// A finished app closes on any mistake outside the drawing: in a timer, in what a tap does. Once it's open, one of those isn't worth
// closing for, so it's only written in the log, and we're told. (A mistake in the drawing gets a screen of its own: components/trouble.tsx.)
if (!__DEV__ && errors) {
  const usual = errors.getGlobalHandler();
  errors.setGlobalHandler((error, fatal) => { if (open) mistake(error); usual(error, !!fatal && !open); });
}
