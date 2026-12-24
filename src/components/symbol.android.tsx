import { SymbolView as Drawn, type SymbolViewProps } from 'expo-symbols';
import { useWindowDimensions } from 'react-native';

/** Android draws these as letters, so they'd grow with the phone's words and be cut off by their own box: they're kept at the size that was asked for. */
export function SymbolView({ size = 24, style, ...rest }: SymbolViewProps) {
  const { fontScale } = useWindowDimensions();
  return <Drawn {...rest} size={size / fontScale} style={[{ width: size, height: size }, style]} />;
}
