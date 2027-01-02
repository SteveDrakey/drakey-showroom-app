import { useSegments } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useDesigns } from '@/lib/designs';
import { useEdges } from '@/lib/edges';
import { C } from '@/lib/theme';

export default function Tabs() {
  // how many designs being made for them have changed since they looked
  const { list, reload } = useDesigns(), news = list.filter(d => d.news).length;
  useEffect(() => {
    void reload();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') void reload(); });
    return () => sub.remove();
  }, [reload]);
  // on its side a phone hasn't the height for the tabs as well as a model's own buttons, and they'd sit on top of them: they wait until somebody goes back or turns it
  const { low } = useEdges(), here: string[] = useSegments();
  return (
    <NativeTabs tintColor={C.tint} labelVisibilityMode="labeled" hidden={low && (here.includes('model') || here.includes('together'))}>
      <NativeTabs.Trigger name="(browse)">
        <NativeTabs.Trigger.Label>Browse</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="building.2.fill" md="apartment" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(saved)">
        <NativeTabs.Trigger.Label>Collection</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="cabinet.fill" md="shelves" />
        <NativeTabs.Trigger.Badge hidden={!news}>{news ? String(news) : undefined}</NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      {/* the cameras on our printers */}
      <NativeTabs.Trigger name="(live)">
        <NativeTabs.Trigger.Label>Live</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="video.fill" md="videocam" />
      </NativeTabs.Trigger>
      {/* opens on its lists of types and places; the keyboard waits until the field is tapped */}
      <NativeTabs.Trigger name="(search)" role="search" disableAutomaticSearchActivation>
        <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
