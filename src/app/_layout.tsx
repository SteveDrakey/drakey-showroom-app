import { isOpen } from '@/lib/steady';   // first, so it's there for everything after it

import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { BigTrouble, Trouble } from '@/components/trouble';
import { CatalogProvider } from '@/lib/catalog';
import { useClock } from '@/lib/clock';
import { PrefsProvider } from '@/lib/prefs';

const ios = Platform.OS === 'ios';
const light = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: '#855600', background: '#ffffff' } };
const dark = { ...DarkTheme, colors: { ...DarkTheme.colors, primary: '#e8b04b', background: ios ? '#000000' : '#111214', ...(ios ? {} : { card: '#111214' }) } };

// anchor: a design opened from its link still has somewhere to go back to. A screen that can't be drawn gets an apology, and the rest carries on
export const unstable_settings = { anchor: '(tabs)', screenErrorBoundary: Trouble };
export { BigTrouble as ErrorBoundary };

export default function Root() {
  const scheme = useColorScheme(), clock = useClock();
  useEffect(isOpen, []);
  return (
    <ThemeProvider value={ios && scheme !== 'dark' ? light : dark}>
      <CatalogProvider>
        <PrefsProvider>
          {!ios && <StatusBar style="light" />}
          <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Browse', ...(ios && { statusBarStyle: clock ?? 'auto' }) }} />
            <Stack.Screen name="concept/[key]" options={{ title: '', ...(ios && { headerTransparent: true }) }} />
            {/* sheets: a Close button, or a swipe down */}
            <Stack.Screen name="about" options={{ title: 'About', presentation: ios ? 'modal' : 'card' }} />
            {/* half height first, so the model still shows behind */}
            <Stack.Screen name="details/[slug]" options={{ title: '', presentation: ios ? 'formSheet' : 'card', sheetAllowedDetents: [0.55, 1], sheetGrabberVisible: true }} />
            <Stack.Screen name="cut/[slug]" options={{ title: '', presentation: ios ? 'modal' : 'card' }} />
            {/* pages, with a Back button. Dragging moves what's on them, so the swipe back starts at the edge of the screen */}
            <Stack.Screen name="drawings/[slug]" options={{ title: 'Drawings', fullScreenGestureEnabled: false, statusBarStyle: 'light', headerTintColor: '#ffffff', contentStyle: { backgroundColor: '#1c1a17' }, headerStyle: { backgroundColor: '#1c1a17' }, headerTitleStyle: { color: '#ffffff' } }} />
            <Stack.Screen name="real/[slug]" options={{ title: '', fullScreenGestureEnabled: false, headerTransparent: true }} />
            {/* photos and the camera, full screen over everything, as Apple has them: a Close button, and a swipe of our own (edge-back.tsx), as iOS gives these none */}
            <Stack.Screen name="photos/[slug]" options={{ title: '', presentation: 'fullScreenModal' }} />
            <Stack.Screen name="view/[slug]" options={{ title: '', presentation: 'fullScreenModal' }} />
          </Stack>
        </PrefsProvider>
      </CatalogProvider>
    </ThemeProvider>
  );
}
