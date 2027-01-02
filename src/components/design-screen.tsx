import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { SITE, useCatalog, type Change, type Item } from '@/lib/catalog';
import { ratioOf, useChoice } from '@/lib/choice';
import { agree, agreed, answers, designAt, inShop, isCode, remember, TRY, useComments, useOpenDesign, type Comment } from '@/lib/designs';
import { bar } from '@/lib/icons';
import { usePrefs } from '@/lib/prefs';
import { keepPhoto, shareCode, shareDesign, sharePicture } from '@/lib/share';
import { BUSY, C } from '@/lib/theme';
import { canDraw, roomSupported, type Spot, type StageRef } from '@/modules/drakey-3d';

import { useExplore } from './explore';
import { GlassButton } from './glass';
import { VIEWS } from './model-screen';
import { Choices, Segments } from './options';
import { Picture } from './picture';
import { useRealPhotos } from './real-photo';
import { SiteDesign } from './site-design';
import { Split } from './split';
import { Stage } from './stage';
import { Button, Empty, Offline, Txt } from './ui';
import { SymbolView } from './symbol';

/** A private design, still being worked on: turn it round, stand it in your room, say what should change, see what has. */
export default function DesignScreen() {
  const router = useRouter();
  const { key: at } = useLocalSearchParams<{ key: string }>();
  // or it's a four-digit code, and the site knows which design that is
  const [known, setKnown] = useState<{ at: string; key: string } | null>(null);
  const key = known?.at === at ? known.key : at;
  const { bySlug } = useCatalog();
  const [finished, setFinished] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const open = useOpenDesign();
  const [state, setState] = useState<'loading' | 'ready' | 'gone' | 'offline'>('loading');
  const [fresh, setFresh] = useState(0);
  // no code: a building from the shop, set out as a design
  const shop = bySlug.get(TRY.slug), example = useMemo(() => (at === TRY.key && shop ? { ...shop, variants: null, design: EXAMPLE } : null), [at, shop]);
  const load = useCallback(() => {
    if (at === TRY.key) return setState('gone');   // never seen, unless that building leaves the shop
    setState('loading');
    if (isCode(key)) return void designAt(key).then(got => {
      if (got.key) return setKnown({ at, key: got.key });
      setWhy(got.error ?? null); setState('gone');
    }).catch(() => setState('offline'));
    open(key).then(async item => {
      if (!item) { setFinished(await inShop(key).catch(() => null)); return setState('gone'); }
      const now = item.design!.history.length, old = await remember({ key, name: item.name, image: item.image, seen: now, file: item.model.file });
      setFresh(old ? Math.max(now - old.seen, 0) : 0);
      setState('ready');
    }).catch(() => setState('offline'));
  }, [at, key, open]);
  useEffect(load, [load]);

  const item = bySlug.get(key), sold = state === 'gone' && finished && bySlug.has(finished) ? finished : null;
  useEffect(() => { if (sold) router.dismissTo({ pathname: '/model/[slug]', params: { slug: sold } }); }, [sold, router]);
  // an Android phone that can't draw it shows the design's page on the website, which has its own comments
  const [own, setOwn] = useState(canDraw), fail = ios ? undefined : () => setOwn(false);
  if (example && !own) return <SiteDesign item={example} design={EXAMPLE} example={starter} />;
  if (state === 'ready' && item?.design && !own) return <SiteDesign key={key} item={item} design={item.design} />;
  if (example) return <Design item={example} design={EXAMPLE} fresh={0} example onFail={fail} />;
  if (state === 'ready' && item?.design) return <Design key={key} item={item} design={item.design} fresh={fresh} onFail={fail} />;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ title: 'Your Design' }} />
      {state === 'gone' && !sold ? <Empty symbol={{ ios: 'link', android: 'link_off' }} title="Design Not Found" text={why ?? 'We don’t have a design at this link any more. Check it against our message, or ask us for a new one.'}
        action="Go to My Designs" onAction={() => router.dismissTo({ pathname: '/saved', params: { show: 'designs' } })} />
        : state === 'offline' ? <Offline onRetry={load} /> : <ActivityIndicator {...BUSY} size="large" style={{ flex: 1 }} />}
    </View>
  );
}

const ios = Platform.OS === 'ios';
const EXAMPLE: NonNullable<Item['design']> = { subtitle: 'An example, to show how a private design works', inShop: null, history: [], done: [], replies: {}, real: [   // only to test with: the sides are a guess
  { img: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/67/Empire_State_Building_from_Rockefeller_Center_%2851197886181%29_%28cropped%29.jpg/960px-Empire_State_Building_from_Rockefeller_Center_%2851197886181%29_%28cropped%29.jpg', dir: [0, 1], el: 2, side: 'north', credit: { author: 'Domenico Convertini', licence: 'CC BY-SA 2.0', title: 'File:Empire State Building from Rockefeller Center (51197886181) (cropped).jpg', url: 'https://commons.wikimedia.org/wiki/File:Empire_State_Building_from_Rockefeller_Center_(51197886181)_(cropped).jpg' } },
  { img: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Empire_State_Building_-_51687827484.jpg/960px-Empire_State_Building_-_51687827484.jpg', dir: [-1, 0.6], el: 25, tilt: true, side: 'west', view: 'From above, at night', edit: 'not changed', credit: { author: 'UKinUSA', licence: 'CC BY-SA 2.0', title: 'File:Empire State Building - 51687827484.jpg', url: 'https://commons.wikimedia.org/wiki/File:Empire_State_Building_-_51687827484.jpg' } },
  { img: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a1/Empire_State_Building_day.jpg/960px-Empire_State_Building_day.jpg', dir: [1, 0.25], el: -40, tilt: true, side: 'east', view: 'Looking up from the street', edit: 'not changed', credit: { author: 'Kai Pilger', licence: 'CC BY-SA 4.0', title: 'File:Empire State Building day.jpg', url: 'https://commons.wikimedia.org/wiki/File:Empire_State_Building_day.jpg' } },
] };
const FEW = 10;
const day = (iso: string) => new Date(/^\d{4}-\d\d-\d\d$/.test(iso) ? `${iso}T12:00` : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
/** about: said about all of it, or that they're happy with it. The site wants a spot for every comment, so those go on the top. */
type Writing = { spot: Spot; about?: 'all' | 'happy' } | { answer: Comment } | { edit: Comment };

function Design({ item, design, fresh, example, onFail }: { item: Item; design: NonNullable<Item['design']>; fresh: number; example?: boolean; onFail?: () => void }) {
  const router = useRouter();
  const { pick } = useLocalSearchParams<{ pick?: string }>();
  const { bySlug } = useCatalog();
  const { picks } = usePrefs();
  const { size, colour, sizeLabel } = useChoice(item);
  const open = useOpenDesign();
  const { all: wrote, failed, mine, name, post, edit, remove, reload, theirs, isHidden, report, hideFrom, showHidden } = useComments(example ? TRY.key : item.slug);
  const beside = (picks[item.slug]?.beside ?? []).flatMap(s => bySlug.get(s) ?? []), ratio = beside.length ? ratioOf(item, size) : null;
  const view = useRef<StageRef>(null);
  const [tab, setTab] = useState(fresh && design.history.length ? 1 : 0);
  const [dark, setDark] = useState(false);
  const { show, tiles } = useExplore(item, view);
  const [picking, setPicking] = useState(false);
  const [up, setUp] = useState(false);   // the model's there to turn
  const real = useRealPhotos(item.name, design.real, view, up && !picking && !show.prints);
  const [spot, setSpot] = useState<Spot | null>(null);   // tapped, not written about yet
  const [writing, setWriting] = useState<Writing | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [showing, setShowing] = useState<number | null>(null);
  const [closedToo, setClosedToo] = useState(false);
  const [older, setOlder] = useState(false);
  // the example has a comment on it already, put on the top once the model's up
  const [top, setTop] = useState<Spot | null>(null);
  const all = useMemo(() => (top && wrote ? [...starter(top), ...wrote] : wrote), [top, wrote]);

  // back from another app: we may have changed it, or answered
  useEffect(() => {
    if (example) return;
    const sub = AppState.addEventListener('change', s => { if (s === 'active') { void open(item.slug).catch(() => {}); void reload().catch(() => {}); } });
    return () => sub.remove();
  }, [open, reload, item.slug, example]);
  useEffect(() => { if (all && !example) void remember({ key: item.slug, said: answers(all, design), seen: design.history.length, file: item.model.file }); }, [all, design, item, example]);
  // "Comment" in their own room comes back here to tap the spot
  useEffect(() => {
    if (!pick) return;
    setTab(0);
    setPicking(true);
    router.setParams({ pick: undefined });
  }, [pick, router]);
  const say = (about: 'all' | 'happy') => () => { void view.current?.top().then(spot => { if (spot) { stop(); setWriting({ spot, about }); } }); };

  // numbered in the order they came, as on the website; closed ones step aside unless someone's answered since
  const list = (all ?? []).filter(c => !c.parent).map((c, i) => {
    const thread = (all ?? []).filter(r => r.parent === c.id && !isHidden(r)), done = design.done.includes(c.id), no = !!design.replies[c.id]?.no;
    return { c, n: i + 1, thread, done, no, closed: (done || no) && !(thread.length && !thread.at(-1)!.shop) };
  }).filter(x => !isHidden(x.c));
  const away = (all ?? []).filter(isHidden).length;
  const closed = list.filter(x => x.closed).length, shown = list.filter(x => closedToo || !x.closed);
  const pins = tab !== 0 ? [] : [
    ...shown.map(x => ({ id: x.c.id, label: x.done ? '✓' : String(x.n), closed: x.closed, point: x.c.point, normal: x.c.normal })),
    ...(spot ? [{ id: 'new', label: '+', closed: false, point: spot.point, normal: spot.normal }] : []),
  ];
  const stop = () => { setPicking(false); setSpot(null); };
  const go = (id: string) => {
    if (id === 'new') { if (spot) setWriting({ spot }); return; }
    const c = list.find(x => x.c.id === id)?.c;
    setReading(reading === id ? null : id);
    if (c && reading !== id) void view.current?.show(c.point, c.normal);
  };
  const ask = (id: string) => Alert.alert('Delete this comment?', example ? 'It’s only on this phone.' : 'It goes for everyone with the link.', [
    { text: 'Keep', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove(id).catch((e: Error) => Alert.alert('Not Deleted', e.message)) },
  ]);
  const wrong = (c: Comment) => Alert.alert('Report or Hide', `Something wrong with this comment? Report it and we’ll look at it. It’s hidden here straight away.\n\nOr hide everything from ${c.name || 'anyone with no name'} here.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Hide Their Comments', onPress: () => { setReading(null); hideFrom(c.name ?? ''); } },
    { text: 'Report It', style: 'destructive', onPress: () => void report(c).then(() => { setReading(null); Alert.alert('Thanks', example ? 'This is an example, so nothing was sent.' : 'We’ll look at it.'); }).catch((e: Error) => Alert.alert('Not Reported', e.message)) },
  ]);
  const lit = showing === null ? undefined : design.history[showing]?.mesh;

  return (
    <>
      <Stack.Screen options={{ title: item.name, headerTitle: size && !(ios && real.open) ? (size.ratio ? `1:${size.ratio}` : sizeLabel(size)) : '', headerTransparent: ios }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu hidden={real.open} icon={bar('rotate.3d')} title="Look at It From" accessibilityLabel="Views">
          {VIEWS.map(([id, label]) => <Stack.Toolbar.MenuAction key={id} onPress={() => void view.current?.look(id)}>{label}</Stack.Toolbar.MenuAction>)}
        </Stack.Toolbar.Menu>
        <Stack.Toolbar.Menu icon={bar('square.and.arrow.up')} accessibilityLabel="Share">
          <Stack.Toolbar.MenuAction icon="photo" onPress={() => void sharePicture(view.current)}>Share This Picture</Stack.Toolbar.MenuAction>
          {!ios && <Stack.Toolbar.MenuAction onPress={() => void keepPhoto(view.current)}>Save This Picture</Stack.Toolbar.MenuAction>}
          {!example && <Stack.Toolbar.MenuAction icon="link" onPress={() => shareDesign(item.slug)}>Share the Private Link</Stack.Toolbar.MenuAction>}
          {!example && <Stack.Toolbar.MenuAction icon="number" onPress={() => void shareCode(item.slug)}>Get a 4-Digit Code</Stack.Toolbar.MenuAction>}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Split stage={
        <Stage ref={view} items={[item, ...beside]} on={[item]} ratio={ratio} dark={dark} rides={!real.open} photo={real.full} onPhotoClose={real.close} show={picking || real.open ? undefined : show} pins={real.open ? [] : pins} onPin={go} picking={picking} change={tab === 1 && lit ? `${SITE}/${lit}` : undefined}
          onPick={setSpot} onFail={onFail} onReady={() => { setUp(true); if (example) void view.current?.top().then(setTop).catch(() => {}); }}>
          {real.thumb}
          {!(show.prints && !picking) && !real.open && <View pointerEvents="box-none" style={styles.over}>
            <GlassButton symbol={{ ios: dark ? 'lightbulb.slash.fill' : 'lightbulb.fill', android: 'lightbulb' }} label={dark ? 'Turn room lights on' : 'Turn room lights off'} onPress={() => setDark(!dark)} />
            {roomSupported && <GlassButton symbol={{ ios: 'arkit', android: 'view_in_ar' }} label="View in your room" words="In Your Room" onPress={() => router.push({ pathname: '/view/[slug]', params: { slug: item.slug, with: beside.map(i => i.slug).join(), at: ratio ?? '' } })} />}
          </View>}
        </Stage>
      } fixed={picking || real.open} head={open => (real.open ? real.head : picking
        ? <Txt type="headline" accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>{spot ? 'This part? Tap again if not.' : 'Tap the Part You Mean'}</Txt>
        : (
          <View>
            <Txt type="title3" bold accessibilityRole="header">{item.name}</Txt>
            {!!design.subtitle && <Txt type="subheadline" dim numberOfLines={open ? undefined : 1}>{design.subtitle}</Txt>}
          </View>
        ))}>
        {/* only what's needed while they tap, so there's more of the model to tap on */}
        {real.open ? real.words : picking ? (
          <>
            {!spot && <Txt type="subheadline" dim style={{ textAlign: 'center' }}>You can still turn it. Two fingers move in closer.</Txt>}
            {spot && <Button prominent symbol={{ ios: 'square.and.pencil', android: 'edit' }} label="Write About This Spot" onPress={() => setWriting({ spot })} />}
            <Button symbol={{ ios: 'xmark', android: 'close' }} label="Cancel" onPress={stop} />
          </>
        ) : (
          <>
          <Segments names={[`Comments${list.length - closed ? ` (${list.length - closed})` : ''}`, 'Changes', 'The Model']} at={tab} onPick={i => { setTab(i); stop(); }} />

          {tab === 0 && (
            <>
              <Button prominent symbol={{ ios: 'plus.bubble', android: 'add_comment' }} label="Comment on a Spot" onPress={() => setPicking(true)} />
              <View style={styles.words}>
                <Word label="Comment on All of It" onPress={say('all')} />
                <Word label="I’m Happy With It" onPress={say('happy')} />
              </View>
              {all === null ? failed ? <Word label="The comments didn’t load. Try Again" onPress={() => void reload()} /> : <ActivityIndicator {...BUSY} /> : !shown.length ? <Txt dim style={{ textAlign: 'center' }}>{closed ? 'Every comment has been dealt with.' : away ? 'The comments here are hidden.' : 'No comments yet. Something not right? Tap Comment on a Spot, then tap the model.'}</Txt> : null}
              {shown.map(({ c, n, thread, done, no }) => {
                const on = reading === c.id, ours = design.replies[c.id];
                return (
                  // open, it isn't one big button any more: VoiceOver has to get to the ones inside it
                  <Pressable key={c.id} accessible={!on} accessibilityRole="button" accessibilityState={{ expanded: on }} accessibilityHint="Shows it on the model" onPress={() => go(c.id)} style={({ pressed }) => [styles.card, on && { borderColor: C.tint }, pressed && { opacity: 0.7 }]}>
                    <Txt type="footnote" dim>{[`${n}`, c.name, day(c.created), c.edited && 'edited', done ? 'Done ✓' : no ? 'Not changing' : null].filter(Boolean).join(' · ')}</Txt>
                    <Txt numberOfLines={on ? undefined : 3}>{c.text}</Txt>
                    {ours && <Said who="Drakey 3D Prints" text={ours.text} />}
                    {(on ? thread : thread.slice(-1)).map(r => <Said key={r.id} who={r.shop ? 'Drakey 3D Prints' : r.name || 'Someone'} text={r.text} onDelete={on && mine[r.id] ? () => ask(r.id) : undefined} onWrong={on && theirs(r) ? () => wrong(r) : undefined} />)}
                    {on && (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 }}>
                        <Word label="Reply" onPress={() => setWriting({ answer: c })} />
                        {mine[c.id] && <Word label="Edit" onPress={() => setWriting({ edit: c })} />}
                        {mine[c.id] && <Word label="Delete" bad onPress={() => ask(c.id)} />}
                        {theirs(c) && <Word label="Report or Hide" onPress={() => wrong(c)} />}
                      </View>
                    )}
                  </Pressable>
                );
              })}
              {closed > 0 && <Word label={closedToo ? 'Hide the Ones Dealt With' : `Show ${closed} Dealt With`} onPress={() => setClosedToo(!closedToo)} />}
              {away > 0 && <Word label={`Show ${away} Hidden`} onPress={showHidden} />}
            </>
          )}

          {tab === 1 && (design.history.length ? design.history.slice(0, older ? undefined : Math.max(FEW, fresh)).map((h, i) => (
            <Changed key={i} change={h} isNew={i < fresh} on={showing === i} numbers={(h.answers ?? []).flatMap(id => list.find(x => x.c.id === id)?.n ?? [])}
              onPress={h.mesh ? () => { setShowing(showing === i ? null : i); } : undefined} />
          )) : <Txt dim style={{ textAlign: 'center' }}>{example ? 'When we change your design, it’s listed here. Tap a change to light it up on the model.' : 'No changes listed yet.'}</Txt>)}
          {tab === 1 && !older && design.history.length > Math.max(FEW, fresh) && <Word label={`Show All ${design.history.length} Changes`} onPress={() => setOlder(true)} />}

          {tab === 2 && <Choices item={item} onVersion={key => router.setParams({ key })} explore={tiles} />}

          <Button label={design.inShop ? 'See It on Etsy' : 'Ask Us on Etsy'} onPress={() => void Linking.openURL(item.url)} />
          </>
        )}
      </Split>
      <Write writing={writing} name={name} example={example} start={writing && 'edit' in writing ? writing.edit.text : writing && 'spot' in writing && writing.about === 'happy' ? `Happy with this one: ${[size && sizeLabel(size), colour].filter(Boolean).join(', ') || 'as shown'}.` : ''} onClose={() => { setWriting(null); stop(); }}
        onPost={async (text, by) => {
          if (!writing) return;
          if ('edit' in writing) await edit(writing.edit.id, text);
          else if ('answer' in writing) await post(text, by, { parent: writing.answer.id });
          // the shop's side only sees where it was put, and that's the very top
          else await post(writing.about === 'all' ? `About all of it: ${text}`.slice(0, 2000) : text, by, { spot: writing.spot, model: item.model.file });
        }} />
    </>
  );
}

/** What's on the example to start with. */
const starter = ({ point, normal }: Pick<Spot, 'point' | 'normal'>): Comment[] => {
  const created = new Date().toISOString();
  return [
    { id: 'example', created, name: 'Example', text: 'This is a comment. It’s pinned to the very top, and yours go wherever you tap.', point, normal },
    { id: 'example-answer', created, parent: 'example', shop: true, text: 'Our answers go here. We read every comment on a design we’re making for you.', point, normal },
  ];
};

function Word({ label, bad, onPress }: { label: string; bad?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress} style={({ pressed }) => [{ minHeight: 36, justifyContent: 'center' }, pressed && { opacity: 0.6 }]}><Txt type="subheadline" bold style={{ color: bad ? '#e5484d' : C.tint }}>{label}</Txt></Pressable>;
}

function Said({ who, text, onDelete, onWrong }: { who: string; text: string; onDelete?: () => void; onWrong?: () => void }) {
  return (
    <View style={styles.said}>
      <Txt type="footnote" bold>{who}</Txt>
      <Txt type="subheadline">{text}</Txt>
      {onDelete && <Word label="Delete" bad onPress={onDelete} />}
      {onWrong && <Word label="Report or Hide" onPress={onWrong} />}
    </View>
  );
}

/** One thing we changed, with its before and after picture. Tap to light it up on the model. */
function Changed({ change, numbers, isNew, on, onPress }: { change: Change; numbers: number[]; isNew: boolean; on: boolean; onPress?: () => void }) {
  return (
    <Pressable disabled={!onPress} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityHint={onPress && 'Lights it up on the model'} onPress={onPress} style={({ pressed }) => [styles.card, on && { borderColor: C.tint }, pressed && { opacity: 0.7 }]}>
      <Txt type="footnote" dim>{[isNew ? 'New' : null, day(change.date), numbers.length ? `answers comment${numbers.length > 1 ? 's' : ''} ${numbers.join(', ')}` : null].filter(Boolean).join(' · ')}</Txt>
      <Txt>{change.text}</Txt>
      {change.pics?.map(p => <Pic key={p} src={p} />)}
      {onPress && <View style={styles.see}><SymbolView name={{ ios: on ? 'lightbulb.fill' : 'lightbulb', android: 'lightbulb' }} size={15} tintColor={C.tint} /><Txt type="footnote" bold style={{ color: C.tint }}>{on ? 'Lit up: orange is new, red is gone' : 'Show it on the model'}</Txt></View>}
    </Pressable>
  );
}

function Pic({ src }: { src: string }) {
  const [shape, setShape] = useState(16 / 9);
  return <Picture accessible accessibilityLabel="Before and after" source={SITE + src} style={{ width: '100%', aspectRatio: shape, borderRadius: 12, backgroundColor: C.soft }} contentFit="contain" onLoad={e => setShape(e.source.width / Math.max(e.source.height, 1))} />;
}

function Write({ writing, name, start, example, onClose, onPost }: { writing: Writing | null; name: string; start: string; example?: boolean; onClose: () => void; onPost: (text: string, by: string) => Promise<void> }) {
  const closing = useRef(onClose);   // swiping it down asks too, once something's been written
  return (
    <Modal visible={!!writing} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => closing.current()}>
      {writing && <SafeAreaProvider><Form closing={closing} writing={writing} name={name} start={start} example={example} onClose={onClose} onPost={onPost} /></SafeAreaProvider>}
    </Modal>
  );
}

/** Said once, before their first comment. Reading the terms first leaves what they've written where it is. */
const rules = () => new Promise<boolean>(done => Alert.alert('Before You Post', 'Keep it about the design. Nothing rude, threatening, sexual or against the law: we take those down.\n\nPosting means you agree to our terms.', [
  { text: 'Read the Terms', onPress: () => { done(false); setTimeout(() => void WebBrowser.openBrowserAsync(`${SITE}/terms`).catch(() => {}), 400); } },
  { text: 'Cancel', style: 'cancel', onPress: () => done(false) },
  { text: 'I Agree', onPress: () => { void agree(); done(true); } },
], { cancelable: false }));

function Form({ closing, writing, name, start, example, onClose, onPost }: { closing: RefObject<() => void>; writing: Writing; name: string; start: string; example?: boolean; onClose: () => void; onPost: (text: string, by: string) => Promise<void> }) {
  const [text, setText] = useState(start);
  const [by, setBy] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const about = 'spot' in writing ? writing.about : undefined;
  const close = () => (text.trim() && text !== start ? Alert.alert('Throw this away?', undefined, [{ text: 'Keep Writing', style: 'cancel' }, { text: 'Throw Away', style: 'destructive', onPress: onClose }]) : onClose());
  useEffect(() => { closing.current = busy ? () => {} : close; });
  const post = async () => {
    if (!(await agreed()) && !(await rules())) return;
    setBusy(true);
    setError('');
    onPost(text, by).then(onClose).catch((e: Error) => { setError(e.message); setBusy(false); });
  };
  return (
    <SafeAreaView edges={ios ? ['left', 'right', 'bottom'] : ['left', 'right', 'bottom', 'top']} style={{ flex: 1, backgroundColor: C.grouped }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, padding: 16, gap: 14 }}>
        <View style={styles.bar}>
          <Word label="Cancel" onPress={close} />
          <Txt type="headline" accessibilityRole="header">{'answer' in writing ? 'Reply' : 'edit' in writing ? 'Edit Your Comment' : about === 'happy' ? 'Happy With It' : about ? 'Comment on All of It' : 'Comment on This Spot'}</Txt>
          {busy ? <ActivityIndicator {...BUSY} /> : <View style={!text.trim() && { opacity: 0.4 }} pointerEvents={text.trim() ? 'auto' : 'none'}><Word label={'edit' in writing ? 'Save' : 'Post'} onPress={post} /></View>}
        </View>
        {'answer' in writing && <Txt type="subheadline" dim numberOfLines={3}>{writing.answer.text}</Txt>}
        <TextInput autoFocus multiline maxLength={2000} value={text} onChangeText={setText} accessibilityLabel="Your comment" placeholder={'answer' in writing ? 'Write a reply' : about ? 'What do you think of it so far?' : 'What should change here? For example: this window should be taller.'}
          placeholderTextColor={C.dim} style={[styles.input, { minHeight: 140, textAlignVertical: 'top' }]} />
        {!('edit' in writing) && <TextInput value={by} onChangeText={setBy} maxLength={80} textContentType="name" autoComplete="name" accessibilityLabel="Your name, optional" placeholder="Your name (optional)" placeholderTextColor={C.dim} style={styles.input} />}
        <Txt type="footnote" dim>{`${about === 'happy' ? 'This doesn’t place an order: you order and pay on Etsy. ' : ''}${example ? 'This is an example, so it stays on your phone.' : 'Everyone with this private link can see it.'}`}</Txt>
        {!!error && <Txt type="subheadline" accessibilityLiveRegion="assertive" style={{ color: '#e5484d' }}>{error}</Txt>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  words: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', columnGap: 20 },
  over: { position: 'absolute', right: 16, bottom: 36, flexDirection: 'row', gap: 10 },
  card: { gap: 6, padding: 14, borderRadius: 18, borderCurve: 'continuous', backgroundColor: C.soft, borderWidth: 2, borderColor: 'transparent' },
  said: { gap: 2, paddingLeft: 12, borderLeftWidth: 3, borderLeftColor: C.tint }, see: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 16, borderCurve: 'continuous', padding: 14, fontSize: 17 },
});
