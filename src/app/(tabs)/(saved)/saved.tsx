import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, View } from 'react-native';

import { DesignsList } from '@/components/designs-list';
import { Grid } from '@/components/grid';
import { Segments } from '@/components/options';
import { Picker } from '@/components/picker';
import { Shelf } from '@/components/shelf';
import { Button, Empty, Txt } from '@/components/ui';
import { useCatalog, type Item } from '@/lib/catalog';
import { useNativeModels } from '@/lib/choice';
import { opened } from '@/lib/designs';
import { usePrefs } from '@/lib/prefs';
import { SCALES, useTowers } from '@/lib/towers';

const ios = Platform.OS === 'ios';

/** What they own, what they want and what we're making for them. On Android, only what they want. */
export default function Collection() {
  const router = useRouter();
  const { bySlug } = useCatalog();
  const { saved, owned, own, isOwned, scale, setScale, len } = usePrefs();
  const { goesWith } = useTowers();
  const [adding, setAdding] = useState(false);
  const [made, setMade] = useState(false);   // is there a design in progress?
  useFocusEffect(useCallback(() => { opened().then(l => setMade(l.length > 0)).catch(() => {}); }, []));
  const [picked, setTab] = useState<number | null>(null);
  const tab = picked ?? (!ios || (saved.length && !owned.length) ? 1 : made && !owned.length ? 2 : 0);
  const has = (s: string) => bySlug.get(s) ?? [];
  const mine = owned.flatMap(o => has(o.slug)), want = saved.flatMap(has), items = tab === 2 ? [] : tab ? want : mine;
  // how much shelf they take: file millimetres, times the scale each is shown at
  const sizes = useNativeModels(mine, { mine: true }).map((m, k) => {
    const [w, d, h] = mine[k].model.size, turn = m.turn * Math.PI / 180;
    return [Math.abs(w * Math.cos(turn)) + Math.abs(d * Math.sin(turn)), h].map(x => x * m.scale * 100);
  });
  const wide = sizes.reduce((n, s) => n + s[0], 0), tall = Math.max(...sizes.map(s => s[1]));
  const next = tab ? [] : goesWith();
  const asOwned = (item: Item) => {
    const o = owned.find(x => x.slug === item.slug), s = item.sizes.find(x => x.key === o?.size);
    return [s && (s.ratio ? `1:${s.ratio}` : len(s.cm)), o?.colour].filter(Boolean).join(' · ') || 'Size not set';
  };
  return (
    <>
      {ios && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu icon="ruler" title="The Scale I Collect" accessibilityLabel={scale ? `Your scale, 1:${scale}` : 'Choose your scale'}>
            <Stack.Toolbar.MenuAction isOn={!scale} onPress={() => setScale(null)}>Any Scale</Stack.Toolbar.MenuAction>
            {SCALES.map(n => <Stack.Toolbar.MenuAction key={n} isOn={scale === n} onPress={() => setScale(n)}>{`1:${n}`}</Stack.Toolbar.MenuAction>)}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      )}
      <Grid
        items={items}
        note={tab ? undefined : asOwned}
        ListHeaderComponent={ios ? (
          <View style={{ gap: 14 }}>
            <Segments names={['I Own', 'Wish List', 'In Progress']} at={tab} onPick={setTab} />
            {!tab && mine.length > 0 && (
              <Txt type="subheadline" dim>{[`${mine.length} model${mine.length > 1 ? 's' : ''}`, `about ${len(Math.round(wide))} of shelf`, `tallest ${len(Math.round(tall))}`, scale && `collecting at 1:${scale}`].filter(Boolean).join(' · ')}</Txt>
            )}
            {!tab && mine.length > 0 && <Button symbol={{ ios: 'plus', android: 'add' }} label="Add Models I Own" onPress={() => setAdding(true)} />}
            {items.length > 1 && <Button prominent={!tab} symbol={{ ios: 'square.grid.3x1.below.line.grid.1x2', android: 'compare' }} label={tab ? 'Stand Them Side by Side' : 'See My Shelf in 3D'}
              onPress={() => router.push({ pathname: '/together', params: { these: items.map(i => i.slug).join(), ...(!tab && { mine: '1' }) } })} />}
          </View>
        ) : undefined}
        ListEmptyComponent={tab === 2 ? <DesignsList /> : tab
          ? <Empty symbol={{ ios: 'heart', android: 'favorite' }} title="Nothing on Your Wish List" text="Tap the heart on a model to keep it here." />
          : <Empty symbol={{ ios: 'cabinet', android: 'shelves' }} title="Start Your Shelf" text="Tick the models you have, then see them together in 3D, at one scale." action="Add Models I Own" onAction={() => setAdding(true)} />}
        ListFooterComponent={next.length > 1 ? <View style={{ marginHorizontal: -16, marginTop: 12 }}><Shelf title="Would Fit Right In" note={scale ? `Sold at 1:${scale}, near yours in height or city` : 'Near yours in height or city'} items={next} /></View> : undefined}
      />
      <Picker open={adding} all title="Models I Own" note={scale ? `They go on your shelf at 1:${scale} where we sell it. You can change one on its own page.` : 'To set which size you have, open the model.'} on={owned.map(o => o.slug)}
        onToggle={i => own(i.slug, isOwned(i.slug) ? null : { size: i.sizes.find(s => s.ratio === scale)?.key })} onClose={() => setAdding(false)} />
    </>
  );
}
