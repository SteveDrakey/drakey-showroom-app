import { requireOptionalNativeModule } from 'expo';

// Lets us know when the app couldn't open, or crashed (modules/drakey-3d/ios/Reports.swift). Null on Android, where Google Play does that.
const native = requireOptionalNativeModule<{ reached(stage: string): void; mistake(words: string): void; isOn(): boolean; turn(on: boolean): void }>('DrakeyReports');
// nothing here's worth stopping the app for
const go = <T,>(what: () => T, not: T): T => { try { return what(); } catch { return not; } };

export const canReport = !!native;
export const reporting = () => go(() => native?.isOn() ?? false, false);
export const setReporting = (on: boolean) => go(() => native?.turn(on), undefined);
/** How far opening's got: our code's running, or the first screen's there. */
export const reached = (stage: 'code' | 'open') => go(() => native?.reached(stage), undefined);
/** A mistake the app got over. */
export const mistake = (error: unknown) => go(() => native?.mistake(error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error)), undefined);
