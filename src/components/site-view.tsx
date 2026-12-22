import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { SITE } from '@/lib/catalog';
import { PAGE_SCRIPT } from '@/lib/page';
import { C } from '@/lib/theme';

import { Offline } from './ui';

const ours = (url: string) => url === SITE || url.startsWith(SITE + '/');

/** The website's 3D view, for Android. iPhone and iPad have their own (modules/drakey-3d). */
export function SiteView({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);

  const onMessage = (e: WebViewMessageEvent) => {
    if (!ours(e.nativeEvent.url)) return;
    try {
      const m = JSON.parse(e.nativeEvent.data) as { t?: string; url?: string };
      if (m.t === 'chrome-ar' && m.url && ours(m.url)) void WebBrowser.openBrowserAsync(m.url, { toolbarColor: '#111214' });
    } catch { /* not one of ours */ }
  };

  if (failed) return <View style={styles.fill}><Offline onRetry={() => setFailed(false)} /></View>;
  return (
    <WebView<object>
      source={{ uri: url }}
      style={styles.fill}
      containerStyle={styles.fill}
      injectedJavaScriptBeforeContentLoaded={PAGE_SCRIPT}
      onMessage={onMessage}
      applicationNameForUserAgent="DrakeyApp/2.0"
      setSupportMultipleWindows={false}
      overScrollMode="never"
      startInLoadingState
      renderLoading={() => <View style={[styles.middle, StyleSheet.absoluteFill]}><ActivityIndicator color={C.fill} size="large" /></View>}
      onShouldStartLoadWithRequest={r => {
        if (ours(r.url) || r.url.startsWith('about:') || r.url.startsWith('blob:') || r.isTopFrame === false) return true;
        if (r.url.startsWith('https://')) void Linking.openURL(r.url).catch(() => {});
        return false;
      }}
      onError={() => setFailed(true)}
      onRenderProcessGone={() => setFailed(true)}   // Android stops pages that run out of memory, and the app with them if this isn't handled
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#111214' },
  middle: { backgroundColor: '#111214', alignItems: 'center', justifyContent: 'center' },
});
