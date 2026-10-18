import type { AppState, BrowserStats, DesktopAppBlockEvent, DesktopAppCandidate } from '../state/types';

export type DesktopMessage =
  | { type: 'remote-state'; state: AppState }
  | { type: 'stats'; stats: BrowserStats }
  | { type: 'bridge-status'; connected: boolean }
  | { type: 'apps'; apps: DesktopAppCandidate[] }
  | { type: 'chosen-app'; app: DesktopAppCandidate }
  | { type: 'app-error'; message: string }
  | { type: 'app-blocked'; event: DesktopAppBlockEvent }
  | { type: 'fullscreen-status'; enabled: boolean }
  | { type: 'activity'; idleSeconds: number };

declare global {
  interface Window {
    strongroomDesktop?: {
      initialState: AppState | null;
      initialStats: BrowserStats | null;
      pairingCode: string;
      extensionFolder: string;
      bridgeRunning: boolean;
      initialConnected: boolean;
      postState: (state: AppState) => void;
      clearStats: () => void;
      scanApps: () => void;
      chooseApp: () => void;
      openExtensionFolder: () => void;
      setFullscreen: (enabled: boolean) => void;
      listen: (handler: (message: DesktopMessage) => void) => () => void;
    };
  }
}

export const desktopHost = () => window.strongroomDesktop;
