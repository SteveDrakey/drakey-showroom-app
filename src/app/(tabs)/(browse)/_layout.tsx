import { TabStack } from '@/components/tab-stack';

export const unstable_settings = { anchor: 'index' };

export default function Layout() {
  return <TabStack name="index" title="Browse" />;
}
