import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';
import { useState, type RefObject } from 'react';
import { View } from 'react-native';

import { SITE, type Item } from '@/lib/catalog';
import { useChoice } from '@/lib/choice';
import { printing } from '@/lib/making';
import { usePrefs } from '@/lib/prefs';
import { realView } from '@/lib/real';
import type { StageRef } from '@/modules/drakey-3d';

import { Icon, Strip, Tile } from './options';
import { Txt } from './ui';

const OFF = { measure: false, lines: false, plan: false, apart: false, prints: false };
export const drawingOf = (item: Item) => (item.drawing ? `${SITE}/plans/${item.slug}.webp` : null);

/** The website's closer looks: its size on it, its lines, how it prints, its pieces. show goes to the Stage, tiles in the choices. */
export function useExplore(item: Item, view: RefObject<StageRef | null>) {
  const [on, setOn] = useState(OFF);
  const { unit } = usePrefs();
  const { size } = useChoice(item);
  const kit = (item.model.pieces ?? []).length > 0, made = printing(item, size), print = kit && !made?.exact ? null : made, apart = on.apart && kit;
  // things that hang up are printed lying down, or some way of their own
  const stands = !item.model.mount, prints = on.prints && stands;
  // the joins are drawn round the whole model, so it's one or the other
  const flip = (k: keyof typeof OFF) => setOn({ ...on, ...(k === 'plan' && { apart: false }), ...(k === 'apart' && { plan: false }), ...(k !== 'measure' && { prints: false }), ...(k === 'prints' && { ...OFF, measure: on.measure }), [k]: !on[k] });
  return {
    show: { measure: on.measure ? unit : '', lines: on.lines, apart, plan: on.plan && print ? print.cuts : [], prints, minutes: made?.minutes ?? 0, onStop: () => setOn(o => ({ ...o, prints: false })) },
    tiles: <Explore item={item} view={view} on={{ ...on, apart, prints }} flip={flip} kit={kit} stands={stands} print={print} />,
  };
}

function Explore({ item, view, on, flip, kit, stands, print }: { item: Item; view: RefObject<StageRef | null>; on: typeof OFF; flip: (k: keyof typeof OFF) => void; kit: boolean; stands: boolean; print: ReturnType<typeof printing> }) {
  const router = useRouter();
  const { unit } = usePrefs();
  const { size } = useChoice(item);
  const params = { slug: item.slug }, drawing = drawingOf(item);
  const real = async () => {
    const r = realView(item, await view.current?.bearing().catch(() => null) ?? null);
    router.push({ pathname: '/real/[slug]', params: { ...params, heading: r.heading.toFixed(1), pitch: r.pitch.toFixed(1) } });
  };
  const per = size?.ratio && (unit === 'cm' ? `1 cm is ${+(size.ratio / 100).toFixed(1)} m of the real one` : `1 in is ${Math.round(size.ratio / 12)} ft of the real one`);
  const pieces = print && (print.note ?? (print.pieces === 1 ? 'One piece' : `${print.exact ? '' : 'About '}${print.pieces} pieces`));
  const notes = [
    on.measure && per && `At 1:${size.ratio}, ${per}.`,
    on.plan && print && `${[pieces, print.time && `${print.exact ? '' : 'about '}${print.time} to print`].filter(Boolean).join(', ')}. The blue box is as big as our printer goes${print.pieces > 1 && !print.note ? ', and the coloured lines are roughly where it joins' : ''}.`,
    on.prints && `Drawn from the model, in 0.2 mm layers: walls first, then the pattern inside. ${(print?.pieces ?? 1) > 1 || kit ? 'We print it in pieces; this shows them together. ' : ''}Tap Line by Line to go in close.`,
  ].filter(Boolean);
  return (
    <View>
      <Strip>
        {/* with a picture of them, that's over the model already */}
        {!drawing && <Tile label="Drawings" on={false} onPress={() => router.push({ pathname: '/drawings/[slug]', params })}><Icon name="pencil.and.ruler" on={false} /></Tile>}
        {stands && <Tile many label="Watch It Print" on={on.prints} onPress={() => flip('prints')}><Icon name="printer.fill" on={on.prints} /></Tile>}
        <Tile many label="Measure" on={on.measure} onPress={() => flip('measure')}><Icon name="ruler" on={on.measure} /></Tile>
        <Tile many label="Edges" on={on.lines} onPress={() => flip('lines')}><Icon name="square.grid.3x3" on={on.lines} /></Tile>
        {kit && <Tile many label="Take Apart" on={on.apart} onPress={() => flip('apart')}><Icon name="square.3.layers.3d.down.right" on={on.apart} /></Tile>}
        {print && <Tile many label="Pieces and Time" on={on.plan} onPress={() => flip('plan')}><Icon name="square.stack.3d.up" on={on.plan} /></Tile>}
        {item.geo && <Tile label="The Real One" on={false} onPress={() => void real()}><Icon name="globe.europe.africa.fill" on={false} /></Tile>}
        {item.guide && <Tile label="Instructions" on={false} onPress={() => void WebBrowser.openBrowserAsync(`${SITE}/guide/${item.slug}`).catch(() => {})}><Icon name="book" on={false} /></Tile>}
      </Strip>
      {notes.map(n => <Txt key={n as string} type="footnote" dim accessibilityLiveRegion="polite">{n}</Txt>)}
    </View>
  );
}
