import SortIcon from '@expo/material-symbols/sort.xml';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { SORTS, type Way } from '@/lib/arrange';

type Arranged = { ways: readonly Way[]; way: Way | null; onWay: (w: Way | null) => void; sort: string; onSort: (s: string) => void;
  /** the pages there are: the bar's always there, so this is how to get to one from a long way down */
  go?: { names: string[]; onGo: (name: string) => void } };

/** The button that groups and sorts a list. A function, not a component: the bar only takes its own kinds of children. */
export const arrangeMenu = ({ ways, way, onWay, sort, onSort, go }: Arranged) => (
  <Stack.Toolbar.Menu icon={Platform.OS === 'ios' ? 'arrow.up.arrow.down' : SortIcon} accessibilityLabel={go ? 'Go to, group and sort' : 'Group and sort'}>
    {go && (
      <Stack.Toolbar.Menu title="Go To">
        {go.names.map(n => <Stack.Toolbar.MenuAction key={n} onPress={() => go.onGo(n)}>{n}</Stack.Toolbar.MenuAction>)}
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
