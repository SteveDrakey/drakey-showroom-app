import { useRef, type ReactNode, type Ref } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { SITE } from '@/lib/catalog';

const ours = (url: string) => url === SITE || url.startsWith(SITE + '/');

/** A page of the website, for Android, with a script of ours in it (src/lib/page.ts). iPhone and iPad have their own 3D (modules/drakey-3d).
 *  What the script says goes to onSay; links out of the website open in the browser. */
export function SiteView({ url, script, label, onSay, ref, children }: { url: string; script: string; label: string; onSay: (say: { t: string; [k: string]: unknown }) => void; ref?: Ref<WebView<object>>; children?: ReactNode }) {
  const start = useRef({ url, script }).current;   // as it opened: the page goes on from there by itself
  const heard = (e: WebViewMessageEvent) => {
    if (!ours(e.nativeEvent.url)) return;
    if (process.env.EXPO_PUBLIC_TOUCHES && e.nativeEvent.data.includes('"touch"')) return console.log(e.nativeEvent.data);
    try { onSay(JSON.parse(e.nativeEvent.data)); } catch { /* not one of ours */ }
  };
  return (
    <View style={styles.fill}>
      <WebView<object>
        ref={ref}
        source={{ uri: start.url }}
        style={styles.fill}
        containerStyle={styles.fill}
        accessibilityLabel={label}
        injectedJavaScriptBeforeContentLoaded={start.script}
        onMessage={heard}
        applicationNameForUserAgent="DrakeyApp/2.1"
        setSupportMultipleWindows={false}
        overScrollMode="never"
        textZoom={100}
        onShouldStartLoadWithRequest={r => {
          if (ours(r.url) || r.url.startsWith('about:') || r.url.startsWith('blob:') || r.isTopFrame === false) return true;
          if (r.url.startsWith('https://')) void Linking.openURL(r.url).catch(() => {});
          return false;
        }}
        onError={() => onSay({ t: 'offline' })}
        onRenderProcessGone={() => onSay({ t: 'failed' })}   // Android stops pages that run out of memory, and the app with them if this isn't handled
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: '#1a1b1e' } });
