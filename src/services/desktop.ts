import type { AppState, BrowserStats, DesktopAppBlockEvent, DesktopAppCandidate, DesktopPreferences, DistractionStats } from '../state/types';

export type DesktopMessage =
  | { type: 'remote-state'; state: AppState }
  | { type: 'stats'; stats: BrowserStats }
  | { type: 'distraction-stats'; stats: DistractionStats }
  | { type: 'desktop-preferences'; settings: DesktopPreferences }
  | { type: 'bridge-status'; connected: boolean }
  | { type: 'website-guard-status'; status: string }
  | { type: 'pairing-code'; code: string }
  | { type: 'cloud-profile-request'; requestId: string; url: string; deviceKey: string }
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
      initialDistractionStats: DistractionStats;
      startupEnabled: boolean;
      startupPrompted: boolean;
      backgroundOnClose: boolean;
      pairingCode: string;
      extensionFolder: string;
      bridgeRunning: boolean;
      websiteGuardStatus: string;
      initialConnected: boolean;
      postState: (state: AppState) => void;
      clearStats: () => void;
      scanApps: () => void;
      chooseApp: () => void;
      openExtensionFolder: () => void;
      openChromeExtensions: () => void;
      regeneratePairingCode: () => void;
      confirmCloudProfile: (requestId: string, accepted: boolean) => void;
      setStartupEnabled: (enabled: boolean) => void;
      setStartupPrompted: () => void;
      setBackgroundOnClose: (enabled: boolean) => void;
      setFullscreen: (enabled: boolean) => void;
      listen: (handler: (message: DesktopMessage) => void) => () => void;
    };
  }
}

export const desktopHost = () => window.strongroomDesktop;
