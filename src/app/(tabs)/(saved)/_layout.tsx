import { TabStack } from '@/components/tab-stack';

export const unstable_settings = { anchor: 'saved' };

export default function Layout() {
  return <TabStack name="saved" title="Collection" />;
}
