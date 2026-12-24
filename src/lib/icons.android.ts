import type { ImageSourcePropType } from 'react-native';

import views from '@expo/material-symbols/3d_rotation.xml';
import dice from '@expo/material-symbols/casino.xml';
import close from '@expo/material-symbols/close.xml';
import heart from '@expo/material-symbols/favorite.xml';
import hearted from '@expo/material-symbols/heart_check.xml';
import info from '@expo/material-symbols/info.xml';
import own from '@expo/material-symbols/add_circle.xml';
import owned from '@expo/material-symbols/check_circle.xml';
import share from '@expo/material-symbols/share.xml';
import sort from '@expo/material-symbols/sort.xml';
import ruler from '@expo/material-symbols/straighten.xml';

const ICONS: Record<string, ImageSourcePropType> = {
  'rotate.3d': views, dice, xmark: close, heart, 'heart.fill': hearted, info, 'info.circle': info, cabinet: own, 'cabinet.fill': owned,
  'square.and.arrow.up': share, 'arrow.up.arrow.down': sort, ruler,
};
export const bar = (name: string) => ICONS[name];
