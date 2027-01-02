import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';

const PULL = 70;   // how far down a picture's pulled to close it

/** A picture to pinch closer, and pull down to close. Android does it another way (zoom.android.tsx), and says when it's zoomed in so the pages behind keep still. */
export function Zoom({ width, height, onClose, children }: { width: number; height: number; onZoom?: (on: boolean) => void; onClose?: () => void; children: ReactNode }) {
  return <ScrollView maximumZoomScale={4} centerContent alwaysBounceVertical onScrollEndDrag={({ nativeEvent: e }) => { if ((e.zoomScale ?? 1) < 1.05 && e.contentOffset.y < -PULL) onClose?.(); }} contentInsetAdjustmentBehavior="never" showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} style={{ width, height }}>{children}</ScrollView>;
}
