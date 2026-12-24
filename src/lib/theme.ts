import { Color } from 'expo-router';
import { DynamicColorIOS, Platform, type ColorValue } from 'react-native';

type Palette = Record<'bg' | 'grouped' | 'card' | 'line' | 'text' | 'dim' | 'faint' | 'tint' | 'fill' | 'onFill' | 'soft' | 'heart', ColorValue>;

/** Spinners, and pulling down to refresh. iPhone has its own grey; Android's own is the wrong colour for the shop. */
export const BUSY = Platform.OS === 'ios' ? {} : { color: '#e8b04b' };
export const PULL = Platform.OS === 'ios' ? {} : { colors: ['#e8b04b'], progressBackgroundColor: '#26282c' };

/** iPhone and iPad use the system's colours, so light, dark and Increase Contrast all work. Android keeps the shop's dark look. */
export const C: Palette = Platform.OS === 'ios'
  ? {
      bg: Color.ios.systemBackground, grouped: Color.ios.systemGroupedBackground, card: Color.ios.secondarySystemGroupedBackground,
      line: Color.ios.separator, text: Color.ios.label, dim: Color.ios.secondaryLabel, faint: Color.ios.tertiaryLabel, soft: Color.ios.tertiarySystemFill,
      tint: DynamicColorIOS({ light: '#855600', dark: '#e8b04b', highContrastLight: '#5f3d00', highContrastDark: '#ffd58a' }),
      fill: '#e8b04b', onFill: '#15171a', heart: Color.ios.systemPink,
    }
  : {
      bg: '#111214', grouped: '#111214', card: '#1b1d20', line: '#2a2c30', text: '#ffffff', dim: '#b4b7bd', faint: '#6b6f76', soft: '#26282c',
      tint: '#e8b04b', fill: '#e8b04b', onFill: '#15171a', heart: '#ff5a6e',
    };
