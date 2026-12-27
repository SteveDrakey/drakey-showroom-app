import SortIcon from '@expo/material-symbols/sort.xml';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { SORTS, type Way } from '@/lib/arrange';

type Arranged = { ways: readonly Way[]; way: Way | null; onWay: (w: Way | null) => void; sort: string; onSort: (s: string) => void;
  /** what can be shown on its own: the bar's always there, so this is how to get from one part to another when you're a long way down */
  show?: { names: string[]; at: string; onShow: (name: string) => void } };

/** The button that groups and sorts a list. A function, not a component: the bar only takes its own kinds of children. */
export const arrangeMenu = ({ ways, way, onWay, sort, onSort, show }: Arranged) => (
  <Stack.Toolbar.Menu icon={Platform.OS === 'ios' ? 'arrow.up.arrow.down' : SortIcon} accessibilityLabel={show ? 'Show, group and sort' : 'Group and sort'}>
    {show && (
      <Stack.Toolbar.Menu title={`Show: ${show.at}`}>
        {show.names.map(n => <Stack.Toolbar.MenuAction key={n} isOn={n === show.at} onPress={() => show.onShow(n)}>{n}</Stack.Toolbar.MenuAction>)}
      </Stack.Toolbar.Menu>
    )}
    {ways.length > 0 && (
      <Stack.Toolbar.Menu inline title="Group By">
        {[null, ...ways].map(w => <Stack.Toolbar.MenuAction key={w ?? 'none'} isOn={w === way} onPress={() => onWay(w)}>{w ?? 'No Groups'}</Stack.Toolbar.MenuAction>)}
      </Stack.Toolbar.Menu>
    )}
    <Stack.Toolbar.Menu inline title="Sort By">
      {Object.keys(SORTS).map(s => <Stack.Toolbar.MenuAction key={s} isOn={s === sort} onPress={() => onSort(s)}>{s}</Stack.Toolbar.MenuAction>)}
    </Stack.Toolbar.Menu>
  </Stack.Toolbar.Menu>
);
