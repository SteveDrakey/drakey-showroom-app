import { useState, type ComponentProps } from 'react';
import { View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { Zoom as Apple } from './zoom';

const MOST = 4;

/** Pinch or tap twice to look closer, then drag it about. Scroll views don't zoom on Android. */
export function Zoom({ width, height, onZoom, children }: ComponentProps<typeof Apple>) {
  const scale = useSharedValue(1), x = useSharedValue(0), y = useSharedValue(0);
  const [close, setClose] = useState(false);
  const zoomed = (on: boolean) => { setClose(on); onZoom?.(on); };
  const keep = () => {
    'worklet';
    const w = (width * (scale.get() - 1)) / 2, h = (height * (scale.get() - 1)) / 2;
    x.set(Math.min(Math.max(x.get(), -w), w));
    y.set(Math.min(Math.max(y.get(), -h), h));
  };
  // the point under the fingers stays there, and the picture never leaves the screen
  const to = (next: number, atX: number, atY: number) => {
    'worklet';
    const s = Math.min(Math.max(next, 1), MOST), by = s / scale.get();
    x.set((x.get() - atX) * by + atX);
    y.set((y.get() - atY) * by + atY);
    scale.set(s);
    keep();
  };
  const pinch = usePinchGesture({
    onUpdate: e => { 'worklet'; to(scale.get() * e.scaleChange, e.focalX - width / 2, e.focalY - height / 2); },
    onDeactivate: () => { 'worklet'; scheduleOnRN(zoomed, scale.get() > 1.02); },
  });
  const pan = usePanGesture({
    enabled: close,   // at its own size, a drag turns the page
    onUpdate: e => { 'worklet'; x.set(x.get() + e.changeX); y.set(y.get() + e.changeY); keep(); },
  });
  const twice = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      'worklet';
      const on = scale.get() <= 1.02;
      scale.set(withTiming(on ? 2.5 : 1));
      x.set(withTiming(0));
      y.set(withTiming(0));
      scheduleOnRN(zoomed, on);
    },
  });
  const all = useSimultaneousGestures(pinch, pan, twice);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));
  return (
    <GestureHandlerRootView style={{ width, height, overflow: 'hidden' }}>
      {/* the fingers are followed on something that doesn't move */}
      <GestureDetector gesture={all}><View collapsable={false} style={{ width, height }}><Animated.View style={[{ width, height }, style]}>{children}</Animated.View></View></GestureDetector>
    </GestureHandlerRootView>
  );
}
