import { NativeTabs } from 'expo-router/native-tabs';

import { C } from '@/lib/theme';

export default function Tabs() {
  return (
    <NativeTabs tintColor={C.tint}>
      <NativeTabs.Trigger name="(browse)">
        <NativeTabs.Trigger.Label>Browse</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="building.2.fill" md="apartment" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(saved)">
        <NativeTabs.Trigger.Label>Collection</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="cabinet.fill" md="shelves" />
      </NativeTabs.Trigger>
      {/* opens on its lists of types and places; the keyboard waits until the field is tapped */}
      <NativeTabs.Trigger name="(search)" role="search" disableAutomaticSearchActivation>
        <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
