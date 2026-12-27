import { Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { Lost } from '@/components/lost';
import { useCatalog } from '@/lib/catalog';
import { earthLink, realView, streetLink } from '@/lib/real';
import { DrakeyMapView, type MapRef } from '@/modules/drakey-3d';

/** The real building on Apple's 3D map, from the side they were looking at. */
export default function Real() {
  const { slug, heading, pitch } = useLocalSearchParams<{ slug: string; heading?: string; pitch?: string }>();
  const item = useCatalog().bySlug.get(slug);
  const map = useRef<MapRef>(null);
  const [street, setStreet] = useState(false);
  if (!item?.geo || !DrakeyMapView) return <Lost page symbol={{ ios: 'map', android: 'map' }} title="No Map for This One" text="We haven’t noted where it stands." />;
  const from = { heading: Number(heading) || 0, pitch: Number(pitch) || 60 };
  const open = (url: string) => () => void Linking.openURL(url).catch(() => {});
  return (
    <>
      <Stack.Screen options={{ title: item.name }} />
      <Stack.Toolbar placement="right">
        {street && <Stack.Toolbar.Button icon="binoculars.fill" accessibilityLabel="Look around from the street" onPress={() => void map.current?.street()} />}
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="See it in Google">
          <Stack.Toolbar.MenuAction icon="figure.walk" onPress={open(streetLink(item, from))}>Google Street View</Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="globe" onPress={open(earthLink(item, from))}>Google Earth</Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <DrakeyMapView ref={map} style={StyleSheet.absoluteFill} at={[item.geo.lat, item.geo.lng]} distance={realView(item, null).distance} {...from} onStreet={e => setStreet(e.nativeEvent.there)} />
      {/* over the map's left edge: a finger that comes in from there is going back, not moving the map */}
      <View collapsable={false} accessible={false} style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 24 }} />
    </>
  );
}
