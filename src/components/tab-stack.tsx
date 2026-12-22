import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { setClock } from '@/lib/clock';

// the ones with the 3D behind the clock
const STAGES = ['model/[slug]', 'together'];

/** Large titles that shrink as you scroll. The bars keep the system's own background. Models open inside the tab, so the tab bar stays. */
export function TabStack({ name, title }: { name: string; title: string }) {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }} screenListeners={({ route }) => ({ focus: () => { if (!STAGES.includes(route.name)) setClock(undefined); } })}>
      <Stack.Screen name={name} options={{ title, headerLargeTitleEnabled: true }} />
      {/* the 3D goes up under the bar; dragging turns the model, so only a swipe from the edge goes back */}
      <Stack.Screen name="model/[slug]" options={{ title: '', ...(Platform.OS === 'ios' && { headerTransparent: true, fullScreenGestureEnabled: false }) }} />
    </Stack>
  );
}
