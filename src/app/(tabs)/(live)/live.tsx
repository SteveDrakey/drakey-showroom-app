import { useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView } from 'react-native';

import { Empty, Offline, Txt } from '@/components/ui';
import { Timelapse, useLive } from '@/components/workshop';
import { usePage } from '@/lib/edges';
import { BUSY, C, PULL } from '@/lib/theme';

/** The cameras on our printers. */
export default function Live() {
  const { cameras, failed, reload } = useLive();
  const [pulling, setPulling] = useState(false), page = usePage();
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: C.bg }} contentContainerStyle={{ ...page, flexGrow: 1, gap: 28 }}
      refreshControl={<RefreshControl {...PULL} refreshing={pulling} onRefresh={() => { setPulling(true); void reload(true).finally(() => setPulling(false)); }} />}>
      {cameras?.length ? (
        <>
          <Txt dim>Our printers take a picture after every layer. This is what’s on them, from the first layer to the newest.</Txt>
          {cameras.map((c, i) => <Timelapse key={`${c.id} ${c.frames[0].timestamp}`} camera={c} auto={!i} />)}
        </>
      ) : cameras ? <Empty symbol={{ ios: 'printer.fill', android: 'print' }} title="Nothing Printing" text="The printers are having a rest. Come back soon." />
        : failed ? <Offline what="Pictures of our printers come" onRetry={() => void reload()} /> : <ActivityIndicator {...BUSY} size="large" style={{ flex: 1 }} />}
    </ScrollView>
  );
}
