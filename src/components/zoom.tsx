import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';

/** A picture to pinch closer. Android does it another way (zoom.android.tsx), and says when it's zoomed in so the pages behind keep still. */
export function Zoom({ width, height, children }: { width: number; height: number; onZoom?: (on: boolean) => void; children: ReactNode }) {
  return <ScrollView maximumZoomScale={4} centerContent contentInsetAdjustmentBehavior="never" showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} style={{ width, height }}>{children}</ScrollView>;
}
