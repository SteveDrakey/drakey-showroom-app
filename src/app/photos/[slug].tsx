import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, useWindowDimensions } from 'react-native';

import { EdgeBack } from '@/components/edge-back';
import { Picture } from '@/components/picture';
import { Zoom } from '@/components/zoom';
import { useCatalog } from '@/lib/catalog';
import { bar } from '@/lib/icons';

/** Photos full screen: swipe between them, pinch to look closer, pull one down to close them. */
export default function Photos() {
  const router = useRouter();
  const { slug, at } = useLocalSearchParams<{ slug: string; at?: string }>();
  const item = useCatalog().bySlug.get(slug), photos = item?.photos ?? [];
  const { width, height } = useWindowDimensions();
  const [n, setN] = useState(Number(at) || 0), [close, setClose] = useState(false);
  return (
    <>
      <Stack.Screen options={{ title: photos.length > 1 ? `${n + 1} of ${photos.length}` : '', headerTransparent: true, scrollEdgeEffects: { top: width > height ? 'hidden' : 'automatic' }, statusBarStyle: 'light', headerTintColor: '#ffffff', headerTitleStyle: { color: '#ffffff' }, contentStyle: { backgroundColor: '#000000' } }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={bar('xmark')} accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <FlatList
        key={width} horizontal pagingEnabled scrollEnabled={!close} data={photos} keyExtractor={p => p.u} showsHorizontalScrollIndicator={false} style={{ backgroundColor: '#000000' }}
        initialScrollIndex={n} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} initialNumToRender={1} windowSize={3}
        onMomentumScrollEnd={e => setN(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item: p, index }) => (
          <Zoom width={width} height={height} onZoom={setClose} onClose={() => router.back()}>
            <Picture accessible source={p.u.replace('il_570xN', 'il_1588xN')} placeholder={p.u} placeholderContentFit="contain" style={{ width, height }} contentFit="contain" accessibilityLabel={`${item?.name}, photo ${index + 1} of ${photos.length}`} />
          </Zoom>
        )}
      />
      <EdgeBack />
    </>
  );
}
