import { useSyncExternalStore } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';

const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)';

function subscribeSystemTheme(onChange: () => void) {
  const media = window.matchMedia(SYSTEM_DARK_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function getSystemDark() {
  return typeof window !== 'undefined' && window.matchMedia(SYSTEM_DARK_QUERY).matches;
}

export function useResolvedTheme(): 'dark' | 'light' {
  const theme = useWorkspaceStore((s) => s.theme);
  const systemDark = useSyncExternalStore(subscribeSystemTheme, getSystemDark, getSystemDark);
  return theme === 'auto' ? systemDark ? 'dark' : 'light' : theme;
}
