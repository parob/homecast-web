import { useEffect } from 'react';
import { watchStatusBar } from '@/native/status-bar';

/** Tells the app shell what is under the status bar, on every screen. See `native/status-bar`. */
export function NativeStatusBar() {
  useEffect(() => watchStatusBar(), []);
  return null;
}
