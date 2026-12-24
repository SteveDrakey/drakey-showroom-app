import { TabStack } from '@/components/tab-stack';

export const unstable_settings = { anchor: 'live' };

export default function Layout() {
  return <TabStack name="live" title="On Our Printers" />;
}
