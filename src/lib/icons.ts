import type { SFSymbol } from 'expo-symbols';
import type { ImageSourcePropType } from 'react-native';

/** An icon for a button in the top bar. iPhone and iPad take the name; Android needs a picture (icons.android.ts), and a button without one isn't drawn. */
export const bar = (name: SFSymbol): SFSymbol | ImageSourcePropType => name;
