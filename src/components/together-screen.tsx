import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { GlassButton } from '@/components/glass';
import { Models, Places, Scales, Segments, swap, Things } from '@/components/options';
import { Split } from '@/components/split';
import { Stage } from '@/components/stage';
import { useCatalog, type Item } from '@/lib/catalog';
import { anyFive, atScale, tallAt, useColours, useGroupScale } from '@/lib/choice';
import { bar } from '@/lib/icons';
import { MOST, SHELF, usePrefs } from '@/lib/prefs';
import { sharePicture, shareTogether } from '@/lib/share';
import { Drakey3DView, roomSupported, type StageRef } from '@/modules/drakey-3d';

import { Picker } from './picker';
import { Empty, Txt } from './ui';

/** Several models side by side, at one scale so they're in proportion. these: which ones. mine: the ones they own. at and c: the scale and the colours, in a link somebody sent (the website's src/together.js). */
export default function TogetherScreen() {
  const { these, mine, at, c } = useLocalSearchParams<{ these: string; mine?: string; at?: string; c?: string }>();
  const { bySlug } = useCatalog();
  const slugs = (these ?? '').split(','), ready = slugs.some(s => bySlug.has(s)), items = [...new Set(slugs)].flatMap(s => bySlug.get(s) ?? []);
  // the colours it was sent in are the ones these are in now, here, on their own pages and in your room
  const { pick } = usePrefs(), paint = useEffectEvent(() => (c ?? '').split(',').forEach((colour, n) => { if (bySlug.get(slugs[n])?.colours.includes(colour)) pick(slugs[n], { colour }); }));
  useEffect(() => { if (c && ready) paint(); }, [these, c, ready]);
  if (!items.length) return <Empty symbol={{ ios: 'building.2', android: 'apartment' }} title="No Models to Show" text="They may have been taken out of the shop." />;
  return <Together key={[these, mine, at, c].join()} all={items} mine={!!mine} from={Number(at) > 0 ? Number(at) : null} />;   // another link while this one's open starts afresh
}

function Together({ all, mine, from }: { all: Item[]; mine: boolean; from: number | null }) {
  const router = useRouter();
  const { bySlug, items: every } = useCatalog();
  const { owned, len } = usePrefs(), most = mine ? SHELF : MOST;
  const [these, setThese] = useState(all);
  const [adding, setAdding] = useState(false);
  const [at, setAt] = useState(from);
  const [on, setOn] = useState(() => all.slice(0, most).map(i => i.slug));
  const [tab, setTab] = useState(0);
  const [dark, setDark] = useState(false);
  const [mixed, setMixed] = useState(mine && owned.some(o => o.size));   // their shelf stands as they own it
  const view = useRef<StageRef>(null);
  const items = on.flatMap(s => bySlug.get(s) ?? []), own = useGroupScale(all), scale = at ?? own, ratio = mixed ? null : scale;
  const colours = useColours(items, mine);
  const some = these.length > on.length && these.length > most;
  const odd = ratio ? items.filter(i => !atScale(i, ratio)) : [];   // nobody's written down how big the real one is
  // the last one stays: an empty shelf isn't worth looking at
  const toggle = (slug: string) => { const next = swap(on, slug, most); if (next.length) setOn(next); };
  const add = (item: Item) => { if (!these.some(i => i.slug === item.slug)) setThese([item, ...these]); toggle(item.slug); };
  return (
    <>
      <Stack.Screen options={{ title: mine ? 'My Shelf' : 'Side by Side', headerTitle: ratio && !odd.length ? `All at 1:${ratio}` : mine ? 'My Shelf' : 'Side by Side', headerTransparent: Platform.OS === 'ios' }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={bar('info.circle')} title="Open One" accessibilityLabel="Open one of these">
          {items.map(i => <Stack.Toolbar.MenuAction key={i.slug} onPress={() => router.push({ pathname: '/model/[slug]', params: { slug: i.slug } })}>{i.name}</Stack.Toolbar.MenuAction>)}
        </Stack.Toolbar.Menu>
        {!mine && <Stack.Toolbar.Button icon={bar('dice')} accessibilityLabel="Five others at random" onPress={() => { const five = anyFive(every, on); setThese(five); setOn(five.map(i => i.slug)); setMixed(false); }} />}
        <Stack.Toolbar.Menu icon={bar('square.and.arrow.up')} accessibilityLabel="Share">
          {Drakey3DView && <Stack.Toolbar.MenuAction icon="photo" onPress={() => void sharePicture(view.current)}>Share This Picture</Stack.Toolbar.MenuAction>}
          <Stack.Toolbar.MenuAction icon="link" onPress={() => shareTogether(items, ratio, colours)}>Share a Link to These</Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Split wraps stage={
        <Stage ref={view} items={items} on={these} dark={dark} ratio={ratio} mine={mine}>
          <View pointerEvents="box-none" style={styles.over}>
            <GlassButton symbol={{ ios: dark ? 'lightbulb.slash.fill' : 'lightbulb.fill', android: 'lightbulb' }} label={dark ? 'Turn room lights on' : 'Turn room lights off'} onPress={() => setDark(!dark)} />
            {roomSupported && <GlassButton symbol={{ ios: 'arkit', android: 'view_in_ar' }} label="View in your room" words="In Your Room"
              onPress={() => router.push({ pathname: '/view/[slug]', params: { slug: on[0], with: on.slice(1).join(), at: ratio ?? '', mine: mine ? '1' : '' } })} />}
          </View>
        </Stage>
      } head={(_, show) => <Segments names={['Models', 'Scale', 'Place', 'Next to']} at={tab} onPick={i => { setTab(i); show(); }} />}>
        {tab === 0 ? <Models items={these} on={on} onToggle={toggle} onMore={() => setAdding(true)} /> : tab === 1 ? <Scales at={scale} mixed={mixed} onPick={n => { setMixed(false); setAt(n); }} onMixed={() => setMixed(true)} mine={mine && owned.some(o => o.size)} tall={n => len(Math.max(...items.map(i => tallAt(i, n))))} />
          : tab === 2 ? <Places items={these} /> : <Things items={these} />}
        {odd.length > 0 && <Txt type="footnote" dim>{`Not to scale: ${odd.map(i => i.name).join(', ')}`}</Txt>}
        {tab === 1 && !mixed && <Txt type="footnote" dim>How tall the tallest of these stands at each scale.</Txt>}
        {tab === 0 && some && <Txt type="footnote" dim>{`Showing ${on.length} of ${these.length}. Tap one to swap it in.`}</Txt>}
      </Split>
      <Picker open={adding} title="Side by Side" note={`Up to ${most} at once, all at the same scale.`} on={on} onToggle={add} onClose={() => setAdding(false)} />
    </>
  );
}

const styles = StyleSheet.create({ over: { position: 'absolute', right: 16, bottom: 36, flexDirection: 'row', gap: 10 } });
