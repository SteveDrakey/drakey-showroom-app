import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType, Ref } from 'react';
import type { ViewProps } from 'react-native';

export type NativeModel = {
  slug: string; url: string; scale: number; turn: number; crease: number; mount: string; keepsFront: boolean; lamps: number[][]; glows: boolean;
  colours: { hex: string; finish: string }[];
  /** how far each piece of a kit moves when it's taken apart */
  pieces: number[][];
};
/** camera: the user said no to the camera. dim: too dark to see the room. missing: the site has replaced this file. */
export type ViewState = 'loading' | 'ready' | 'placed' | 'dim' | 'offline' | 'missing' | 'failed' | 'camera';
export type View = 'whole' | 'front' | 'side' | 'back' | 'top' | 'detail' | 'base' | 'room';
export type StageRef = {
  look(name: View): Promise<void>;
  /** goes to a spot on the first model (file mm) */
  show(point: number[], normal: number[]): Promise<void>;
  /** turns to one side of the first model, all of it in view. way: out from it, in the file's own directions */
  face(way: number[]): Promise<void>;
  /** the top of the first model, for a comment about all of it */
  top(): Promise<Spot | null>;
  /** the way you're looking, in the file's own directions */
  bearing(): Promise<number[] | null>;
  /** what's on screen, as a file to share */
  picture(): Promise<string | null>;
};
/** A comment on the first model. closed: dealt with. */
export type Pin = { id: string; label: string; closed: boolean; point: number[]; normal: number[] };
/** A spot that was tapped, and the view it was tapped from, all in the file's own millimetres. */
export type Spot = { point: number[]; normal: number[]; cam: number[]; target: number[]; /** how big the flat face is, mm2 */ area?: number[] };
type Props = ViewProps & {
  ref?: Ref<StageRef>; models: NativeModel[];
  /** what VoiceOver calls it */
  label: string;
  /** a place and the things beside the model (assets/places.json), and the room lights off */
  place?: string; things?: string[]; dark?: boolean;
  /** your own room, through the camera */
  camera?: boolean;
  pins?: Pin[]; onPin?: (e: { nativeEvent: { id: string } }) => void;
  /** the next tap picks a spot */
  picking?: boolean; onPick?: (e: { nativeEvent: Spot }) => void;
  /** a change to light up (the site's address for it) */
  change?: string;
  /** its size written on it (cm or in), its edges drawn, pulled apart, and the pieces it prints in: across, up, deep */
  measure?: string; lines?: boolean; apart?: boolean;
  /** being printed, line by line, and how many minutes that takes a printer (0: not known) */
  prints?: boolean; minutes?: number; /** the X on it */ onStop?: () => void;
  /** a slider up the side of a tall one */
  rides?: boolean;
  /** how much of the bottom has something over it, in points: the model keeps clear of it. 92 unless said */
  covered?: number;
  /** how much of each side is out of sight, or under the phone's own buttons (iPhone Duo) */
  edge?: number;
  onState: (e: { nativeEvent: { state: ViewState } }) => void;
};

const native = requireOptionalNativeModule<{ roomSupported(): boolean; keep(picture: string, name: string): Promise<string | null> }>('Drakey3D');

/** Apple's 3D and AR, on iPhone and iPad. Null on Android, which shows the website's 3D view. */
export const Drakey3DView: ComponentType<Props> | null = native ? requireNativeView<Props>('Drakey3D') : null;
export const roomSupported = native?.roomSupported() ?? false;
/** A picture (base64) as a file, to share. */
export const keepPicture = async (picture: string, name: string) => await native?.keep(picture, name) ?? null;

export type MapRef = { /** Apple's street view, over the screen */ street(): Promise<void> };
type MapProps = ViewProps & { ref?: Ref<MapRef>; at: number[]; distance: number; heading: number; pitch: number; /** whether there's a street view of it */ onStreet: (e: { nativeEvent: { there: boolean } }) => void };
/** Apple's 3D map. */
export const DrakeyMapView: ComponentType<MapProps> | null = native ? requireNativeView<MapProps>('DrakeyMap') : null;

/** Where the fold runs across the page while an iPhone Duo's part open: down it, held like a book, or across it, stood like a laptop. No width when there isn't one. */
export type Fold = { x: number; y: number; width: number; height: number };
type FoldProps = ViewProps & { onFold: (e: { nativeEvent: Fold }) => void };
/** Laid over a page, it says where the fold is. */
export const DrakeyFoldView: ComponentType<FoldProps> | null = native ? requireNativeView<FoldProps>('DrakeyFold') : null;

type SegmentsProps = ViewProps & { names: string[]; at: number; onPick: (e: { nativeEvent: { at: number } }) => void };
/** Apple's segmented control. */
export const SegmentsView: ComponentType<SegmentsProps> | null = native ? requireNativeView<SegmentsProps>('DrakeySegments') : null;
