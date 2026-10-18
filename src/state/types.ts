export type Strictness = 'LATCH' | 'DEADBOLT' | 'VAULT';
export type ThemeChoice = 'dark' | 'light' | 'auto';
export type FaceplateChoice = 'graphite' | 'brass' | 'carbon' | 'signal';
export type Screen = 'panel' | 'apps' | 'browser' | 'audio' | 'log' | 'settings' | 'subjects' | 'intercept';
export type SessionStatus = 'SEALED' | 'PASS_ACTIVE';

export interface Flashcard { id: string; front: string; back: string }
export interface Subject { id: string; name: string; color: string; cards: Flashcard[] }
export interface BlockItem { id: string; name: string; kind: 'app' | 'site'; enabled: boolean; domain?: string }
export interface BlockCategory { id: string; name: string; enabled: boolean; items: BlockItem[] }
export interface BrowserSettings {
  blockBrowsers: boolean;
  hideShorts: boolean;
  hideReels: boolean;
  youtubeStudyMode: boolean;
  hideRecommendations: boolean;
  allowedChannels: string[];
}
export interface BrowserStats {
  byDay: Record<string, Record<string, number>>;
  sampledAt: number | null;
}
export interface DistractionStats { byDay: Record<string, Record<string, number>> }
export interface DesktopPreferences { startupEnabled: boolean; startupPrompted: boolean; backgroundOnClose: boolean }
export interface DesktopAppRule { name: string; path: string; enabled: boolean; matchMode: 'name' | 'path' }
export interface DesktopAppCandidate { name: string; path: string; running: boolean; source: string }
export interface DesktopAppBlockEvent { name: string; at: number }
export interface FocusSession {
  id: string;
  startedAt: number;
  endsAt: number;
  durationMin: number;
  subjectId: string;
  strictness: Strictness;
  status: SessionStatus;
  passUntil: number | null;
  lockPicks: number;
  verifiedMin: number;
  idleMin: number;
  lastActivityAt: number;
}
export interface ReceiptData {
  id: string;
  subjectName: string;
  startedAt: number;
  endedAt: number;
  plannedMin: number;
  focusedMin: number;
  verifiedMin: number;
  idleMin: number;
  outcome: 'COMPLETE' | 'BROKEN';
  lockPicks: number;
  reason?: string;
}
export interface AppState {
  commissioned: boolean;
  subjects: Subject[];
  selectedSubjectId: string;
  categories: BlockCategory[];
  browserSettings: BrowserSettings;
  blockedApps: DesktopAppRule[];
  appBlockEvents: DesktopAppBlockEvent[];
  durationMin: number;
  strictness: Strictness;
  theme: ThemeChoice;
  accent: string | null;
  density: 'comfortable' | 'compact';
  faceplate: FaceplateChoice;
  sound: boolean;
  haptics: boolean;
  reducedMotion: boolean;
  weeklyCalibration: boolean;
  emergencyCodeHash: string;
  session: FocusSession | null;
  receipts: ReceiptData[];
  lastBreakAt: number | null;
}
