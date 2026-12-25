import { Image, type ImageProps } from 'expo-image';
import { useEffect, useRef, useState } from 'react';

/** A picture from the internet. One that doesn't come (no signal, say) is asked for again, a little later each time, up to once a minute. */
export function Picture(props: ImageProps) {
  const [tries, setTries] = useState(0), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), [props.source]);
  const later = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setTries(n => n + 1), Math.min(4000 * 2 ** tries, 60_000));
  };
  return <Image key={tries} {...props} onError={later} onLoad={() => clearTimeout(timer.current)} />;
}
