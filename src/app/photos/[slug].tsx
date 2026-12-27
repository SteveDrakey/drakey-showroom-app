import CloseIcon from '@expo/material-symbols/close.xml';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Platform, ScrollView, useWindowDimensions } from 'react-native';

import { EdgeBack } from '@/components/edge-back';
import { Picture } from '@/components/picture';
import { useCatalog } from '@/lib/catalog';

const PULL = 70;   // how far down a photo's pulled to close them

/** Photos full screen: swipe between them, pinch to look closer, pull one down to close them. */
export default function Photos() {
  const router = useRouter();
  const { slug, at } = useLocalSearchParams<{ slug: string; at?: string }>();
  const item = useCatalog().bySlug.get(slug), photos = item?.photos ?? [];
  const { width, height } = useWindowDimensions();
  const [n, setN] = useState(Number(at) || 0);
  return (
    <>
      <Stack.Screen options={{ title: photos.length > 1 ? `${n + 1} of ${photos.length}` : '', headerTransparent: true, scrollEdgeEffects: { top: width > height ? 'hidden' : 'automatic' }, statusBarStyle: 'light', headerTintColor: '#ffffff', headerTitleStyle: { color: '#ffffff' }, contentStyle: { backgroundColor: '#000000' } }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={Platform.OS === 'ios' ? 'xmark' : CloseIcon} accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <FlatList
        key={width} horizontal pagingEnabled data={photos} keyExtractor={p => p.u} showsHorizontalScrollIndicator={false} style={{ backgroundColor: '#000000' }}
        initialScrollIndex={n} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} initialNumToRender={1} windowSize={3}
        onMomentumScrollEnd={e => setN(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item: p, index }) => (
          <ScrollView maximumZoomScale={4} centerContent alwaysBounceVertical onScrollEndDrag={({ nativeEvent: e }) => { if ((e.zoomScale ?? 1) < 1.05 && e.contentOffset.y < -PULL) router.back(); }} contentInsetAdjustmentBehavior="never" showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} style={{ width, height }}>
            <Picture accessible source={p.u.replace('il_570xN', 'il_1588xN')} placeholder={p.u} placeholderContentFit="contain" style={{ width, height }} contentFit="contain" accessibilityLabel={`${item?.name}, photo ${index + 1} of ${photos.length}`} />
          </ScrollView>
        )}
      />
      <EdgeBack />
    </>
  );
}
