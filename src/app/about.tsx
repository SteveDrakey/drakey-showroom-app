import Constants from 'expo-constants';
import { Stack, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Linking, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LINKS, Row, Section, Toggle } from '@/components/ui';
import { SITE, useCatalog } from '@/lib/catalog';
import { canReport, reporting, setReporting } from '@/lib/reports';
import { C } from '@/lib/theme';

export default function About() {
  const router = useRouter();
  const { shop } = useCatalog();
  const [reports, setReports] = useState(reporting);
  const page = (path: string) => () => void WebBrowser.openBrowserAsync(`${SITE}/${path}`);
  return (
    <>
      {Platform.OS === 'ios' && (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
        </Stack.Toolbar>
      )}
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: C.grouped }}>
        <SafeAreaView edges={['left', 'right']} style={{ padding: 16, gap: 28, maxWidth: 800, width: '100%', alignSelf: 'center' }}>
        <Section note="Orders and payments go through our Etsy shop, never this app.">
          <Row label="Drakey 3D Prints on Etsy" symbol={LINKS.out} onPress={() => void Linking.openURL(shop)} />
          <Row label="About us and questions" onPress={page('about')} last />
        </Section>
        {canReport && (
          <Section note={`If the app crashes, this tells us what went wrong, ${Platform.OS === 'ios' ? 'which iPhone or iPad it was on and which iOS' : 'which phone or tablet it was on and which Android'}. It doesn’t say who you are or what you looked at.`}>
            <Toggle label="Send crash reports" value={reports} onChange={on => { setReporting(on); setReports(on); }} />
          </Section>
        )}
        <Section note={`Building names describe what each model shows. We aren’t affiliated with or endorsed by any building’s owners or architects.\n\nThe term “Etsy” is a trademark of Etsy, Inc. This Application uses Etsy’s API, but is not endorsed or certified by Etsy.\n\nVersion ${Constants.expoConfig?.version ?? ''}`}>
          <Row label="Privacy" onPress={page('privacy')} />
          <Row label="Terms" onPress={page('terms')} last />
        </Section>
        </SafeAreaView>
      </ScrollView>
    </>
  );
}
