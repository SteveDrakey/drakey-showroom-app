import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { DesignsList } from '@/components/designs-list';
import { Goals } from '@/components/goals';
import { Grid } from '@/components/grid';
import { MineChoices, MineSheet } from '@/components/mine';
import { MyShelf } from '@/components/my-shelf';
import { Segments } from '@/components/options';
import { Picker } from '@/components/picker';
import { Shelf } from '@/components/shelf';
import { Button, Empty, Txt } from '@/components/ui';
import { listOf } from '@/lib/arrange';
import { money, priceOf, useCatalog, type Item } from '@/lib/catalog';
import { inWords, useMine, useNativeModels } from '@/lib/choice';
import { opened } from '@/lib/designs';
import { useEdges } from '@/lib/edges';
import { usePrefs } from '@/lib/prefs';
import { shareWishes } from '@/lib/share';
import { SCALES, useTowers } from '@/lib/towers';

const ios = Platform.OS === 'ios';

/** What they own, what they want and what we're making for them. On Android, only what they want. */
export default function Collection() {
  const router = useRouter();
  const { bySlug } = useCatalog();
  const { saved, owned, own, isOwned, scale, setScale, wants, len } = usePrefs();
  const { goesWith, goals } = useTowers(), asMine = useMine(), { left, right } = useEdges();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [made, setMade] = useState(false);   // is there a design in progress?
  useFocusEffect(useCallback(() => { opened().then(l => setMade(l.length > 0)).catch(() => {}); }, []));
  const { show } = useLocalSearchParams<{ show?: string }>();
  const [picked, setTab] = useState<number | null>(show === 'designs' ? 2 : null);
  useEffect(() => { if (show === 'designs') { setTab(2); router.setParams({ show: undefined }); } }, [show, router]);
  const tab = picked ?? (!ios || (saved.length && !owned.length) ? 1 : made && !owned.length ? 2 : 0);
  const has = (s: string) => bySlug.get(s) ?? [];
  const mine = owned.flatMap(o => has(o.slug)), want = saved.flatMap(has), items = tab === 2 ? [] : tab ? want : mine;
  // how much shelf they take: file millimetres, times the scale each is shown at
  const sizes = useNativeModels(mine, { mine: true }).map((m, k) => {
    const [w, d, h] = mine[k].model.size, turn = m.turn * Math.PI / 180;
    return [Math.abs(w * Math.cos(turn)) + Math.abs(d * Math.sin(turn)), h].map(x => x * m.scale * 100);
  });
  const wide = sizes.reduce((n, s) => n + s[0], 0), high = mine.map((i, k) => ({ i, h: sizes[k][1] })).sort((a, b) => b.h - a.h), tall = high[0]?.h ?? 0;
  const next = tab ? [] : goesWith();
  const asOwned = (item: Item) => inWords(item, owned.find(x => x.slug === item.slug), len) || 'Set size and colour';
  // a wish is for the size and colour it was in when they hearted it; without one it's just the building
  const wish = (item: Item) => { const as = wants[item.slug] ?? asMine(item), price = as.size && !item.soon ? priceOf(item, as.size, as.colour ?? item.colours[0]) : null; return { item, as, price, words: inWords(item, as, len) }; };
  const wishes = tab === 1 ? want.map(wish) : [], sum = wishes.reduce((n, w) => n + (w.price ?? w.item.from ?? 0), 0), sure = wishes.every(w => w.price != null);
  const asWished = (item: Item) => { const w = wish(item); return w.words ? [w.words, w.price != null && money(w.price)].filter(Boolean).join(' · ') : 'Set size and colour'; };
  const together = () => router.push({ pathname: '/together', params: { these: (tab ? items : high.map(x => x.i)).map(i => i.slug).join(), ...(!tab && { mine: '1' }) } });
  return (
    <>
      {ios && !tab && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu title="The Scale I Collect" accessibilityLabel={scale ? `Your scale, 1:${scale}` : 'Choose your scale'}>
            <Stack.Toolbar.Label>{scale ? `Scale: 1:${scale}` : 'Scale: Any'}</Stack.Toolbar.Label>
            <Stack.Toolbar.MenuAction isOn={!scale} onPress={() => setScale(null)}>Any Scale</Stack.Toolbar.MenuAction>
            {SCALES.map(n => <Stack.Toolbar.MenuAction key={n} isOn={scale === n} onPress={() => setScale(n)}>{`1:${n}`}</Stack.Toolbar.MenuAction>)}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      )}
      <Grid
        items={items}
        note={tab ? asWished : asOwned}
        onEdit={setEditing}
        ListHeaderComponent={ios ? (
          <View style={{ gap: 14 }}>
            <Segments names={['I Own', 'Wish List', 'My Designs']} at={tab} onPick={setTab} />
            {!tab && mine.length > 0 && (
              <>
                <MyShelf items={high.map(x => x.i)} onOpen={together} />
                <Txt type="subheadline" dim>{[`${mine.length} model${mine.length > 1 ? 's' : ''}`, `about ${len(Math.round(wide))} of shelf`, `tallest ${len(Math.round(tall))}`, scale && `collecting at 1:${scale}`].filter(Boolean).join(' · ')}</Txt>
                <Button symbol={{ ios: 'plus', android: 'add' }} label="Add or Change Models" onPress={() => setAdding(true)} />
              </>
            )}
            {tab === 1 && want.length > 0 && (
              <>
                <Txt type="subheadline" dim>{`${want.length} model${want.length > 1 ? 's' : ''}${sum ? ` · ${sure ? '' : 'from '}${money(sum)} on Etsy, before postage` : ''}`}</Txt>
                <Button prominent symbol={{ ios: 'gift', android: 'redeem' }} label="Share My Wish List" onPress={() => shareWishes(wishes)} />
                {want.length > 1 && <Button symbol={{ ios: 'square.grid.3x1.below.line.grid.1x2', android: 'compare' }} label="Stand Them Side by Side" onPress={together} />}
              </>
            )}
          </View>
        ) : undefined}
        ListEmptyComponent={tab === 2 ? <DesignsList /> : tab
          ? <Empty symbol={{ ios: 'heart', android: 'favorite' }} title="Nothing on Your Wish List" text="Tap the heart on a model to keep it here. Then send the list to someone who’s stuck for a present." />
          : <Empty symbol={{ ios: 'cabinet', android: 'shelves' }} title="Start Your Shelf" text="Tick the models you have, then see them together in 3D, just as you own them." action="Add Models I Own" onAction={() => setAdding(true)} />}
        ListFooterComponent={ios && !tab ? (
          <View style={{ gap: 28, marginTop: 12 }}>
            {mine.length > 0 && <Goals goals={goals()} />}
            {next.length > 1 && <View style={{ marginLeft: -16 - left, marginRight: -16 - right }}><Shelf title="Would Fit Right In" note={scale ? `Sold at 1:${scale}, and picked by people with the same models as you, or near yours in height or city` : 'Picked by people with the same models as you, or near yours in height or city'} items={next} onAll={() => router.push(listOf('fits', 'Would Fit Right In'))} /></View>}
          </View>
        ) : undefined}
      />
      <Picker open={adding} all title="Models I Own" note="Tick one, then pick the size and colour you have." on={owned.map(o => o.slug)} more={i => <MineChoices item={i} />}
        onToggle={i => own(i.slug, isOwned(i.slug) ? null : asMine(i))} onClose={() => setAdding(false)} />
      <MineSheet item={editing} wish={tab && editing ? wants[editing.slug] ?? asMine(editing) : undefined} onClose={() => setEditing(null)} />
    </>
  );
}
