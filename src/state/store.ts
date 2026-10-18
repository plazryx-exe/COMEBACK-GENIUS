import { createInitialState } from './seed';
import '../services/desktop';
import type { AppState, BlockCategory, BrowserSettings, DesktopAppRule, FaceplateChoice, ReceiptData, Strictness, Subject, ThemeChoice } from './types';

const KEY = 'strongroom-state-v2';

export function loadState(): AppState {
  try {
    const desktopState = typeof window !== 'undefined' ? window.strongroomDesktop?.initialState : null;
    const saved = localStorage.getItem(KEY) ?? localStorage.getItem('strongroom-state-v1');
    if (!saved && !desktopState) return createInitialState();
    const parsed = desktopState ?? JSON.parse(saved!) as Partial<AppState>;
    return normalizeState(parsed);
  } catch { return createInitialState(); }
}

export function normalizeState(parsed: Partial<AppState>): AppState {
  try {
    const fallback = createInitialState();
    const mergedCategories = fallback.categories.map(category => {
      const old = parsed.categories?.find(c => c.id === category.id);
      if (!old) return category;
      return { ...category, enabled: old.enabled, items: category.items.map(item => ({ ...item, enabled: old.items.find(i => i.id === item.id)?.enabled ?? item.enabled })).concat(category.id === 'custom' ? old.items.filter(i => !!i.domain && !category.items.some(seed => seed.id === i.id || seed.domain === i.domain)).map(i => ({ ...i, kind: 'site' as const })) : []) };
    });
    const previousSubjects = Array.isArray(parsed.subjects) ? parsed.subjects : [];
    const subjects = fallback.subjects.map(seed => previousSubjects.find(saved => saved.id === seed.id) ?? seed)
      .concat(previousSubjects.filter(saved => !fallback.subjects.some(seed => seed.id === saved.id) && !['physics', 'calculus', 'organic'].includes(saved.id)));
    const selectedSubjectId = subjects.some(subject => subject.id === parsed.selectedSubjectId) ? parsed.selectedSubjectId! : fallback.selectedSubjectId;
    return {
      ...fallback, ...parsed,
      subjects,
      selectedSubjectId,
      categories: mergedCategories,
      browserSettings: { ...fallback.browserSettings, ...parsed.browserSettings },
      blockedApps: Array.isArray(parsed.blockedApps) ? parsed.blockedApps.filter(item => typeof item.path === 'string' && typeof item.name === 'string').slice(0, 100).map(item => ({ ...item, matchMode: item.matchMode === 'path' ? 'path' as const : 'name' as const })) : [],
      appBlockEvents: Array.isArray(parsed.appBlockEvents) ? parsed.appBlockEvents.slice(0, 100) : [],
      receipts: Array.isArray(parsed.receipts) ? parsed.receipts.map(receipt => ({ ...receipt, verifiedMin: receipt.verifiedMin ?? 0, idleMin: receipt.idleMin ?? 0 })) : [],
      session: parsed.session ? { ...parsed.session, verifiedMin: parsed.session.verifiedMin ?? 0, idleMin: parsed.session.idleMin ?? 0, lastActivityAt: parsed.session.lastActivityAt ?? parsed.session.startedAt } : null,
      accent: typeof parsed.accent === 'string' && /^#[0-9a-f]{6}$/i.test(parsed.accent) ? parsed.accent : null,
      density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      faceplate: ['graphite', 'brass', 'carbon', 'signal'].includes(parsed.faceplate ?? '') ? parsed.faceplate! : 'graphite',
    };
  } catch { return createInitialState(); }
}

export function saveState(state: AppState): void {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private browsing */ }
  if (typeof window !== 'undefined') window.strongroomDesktop?.postState(state);
  if (typeof chrome !== 'undefined' && chrome.runtime?.id && chrome.storage?.local) {
    void chrome.storage.local.set({ strongroomState: state });
  }
}

export type Action =
  | { type: 'commission'; hash: string }
  | { type: 'duration'; value: number }
  | { type: 'strictness'; value: Strictness }
  | { type: 'theme'; value: ThemeChoice }
  | { type: 'accent'; value: string | null }
  | { type: 'density'; value: 'comfortable' | 'compact' }
  | { type: 'faceplate'; value: FaceplateChoice }
  | { type: 'flag'; key: 'sound' | 'haptics' | 'reducedMotion' | 'weeklyCalibration'; value: boolean }
  | { type: 'subject'; id: string }
  | { type: 'subjects'; value: Subject[] }
  | { type: 'categories'; value: BlockCategory[] }
  | { type: 'browserSettings'; value: BrowserSettings }
  | { type: 'blockedApps'; value: DesktopAppRule[] }
  | { type: 'appBlocked'; name: string; at: number }
  | { type: 'activity'; at: number; idleSeconds: number }
  | { type: 'hydrate'; value: AppState }
  | { type: 'seal'; now: number }
  | { type: 'tick'; now: number }
  | { type: 'pass'; now: number }
  | { type: 'break'; now: number; reason: string }
  | { type: 'reset' };

function finish(state: AppState, now: number, outcome: ReceiptData['outcome'], reason?: string): AppState {
  const session = state.session;
  if (!session) return state;
  const subjectName = state.subjects.find(s => s.id === session.subjectId)?.name ?? 'Study';
  const receipt: ReceiptData = {
    id: session.id,
    subjectName,
    startedAt: session.startedAt,
    endedAt: now,
    plannedMin: session.durationMin,
    focusedMin: Math.max(0, Math.min(session.durationMin, Math.round((now - session.startedAt) / 60000))),
    verifiedMin: outcome === 'COMPLETE' ? Math.min(session.durationMin, Math.floor(session.verifiedMin)) : 0,
    idleMin: Math.ceil(session.idleMin),
    outcome,
    lockPicks: session.lockPicks,
    reason,
  };
  return {
    ...state,
    session: null,
    receipts: [receipt, ...state.receipts],
    lastBreakAt: outcome === 'BROKEN' ? now : state.lastBreakAt,
  };
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'hydrate': return normalizeState(action.value);
    case 'commission': return { ...state, commissioned: true, emergencyCodeHash: action.hash };
    case 'duration': return { ...state, durationMin: Math.max(5, Math.min(180, Math.round(action.value / 5) * 5)) };
    case 'strictness': return { ...state, strictness: action.value };
    case 'theme': return { ...state, theme: action.value };
    case 'accent': return { ...state, accent: action.value };
    case 'density': return { ...state, density: action.value };
    case 'faceplate': return { ...state, faceplate: action.value };
    case 'flag': return { ...state, [action.key]: action.value };
    case 'subject': return { ...state, selectedSubjectId: action.id };
    case 'subjects': return { ...state, subjects: action.value };
    case 'categories': return { ...state, categories: action.value };
    case 'browserSettings': return { ...state, browserSettings: action.value };
    case 'blockedApps': return { ...state, blockedApps: action.value };
    case 'appBlocked': return { ...state, appBlockEvents: [{ name: action.name, at: action.at }, ...state.appBlockEvents].slice(0, 100) };
    case 'activity': {
      const session = state.session;
      if (!session || session.status !== 'SEALED' || action.at > session.endsAt + 30_000 || action.at - session.lastActivityAt < 25_000) return state;
      const active = action.idleSeconds < 90;
      const observed = Math.min(30_000, action.at - session.lastActivityAt) / 60_000;
      return { ...state, session: { ...session,
        verifiedMin: Math.min(session.durationMin, session.verifiedMin + (active ? observed : 0)),
        idleMin: Math.min(session.durationMin, session.idleMin + (active ? 0 : observed)),
        lastActivityAt: action.at,
      } };
    }
    case 'seal':
      if (state.session) return state;
      return { ...state, session: {
        id: crypto.randomUUID(), startedAt: action.now,
        endsAt: action.now + state.durationMin * 60000,
        durationMin: state.durationMin, subjectId: state.selectedSubjectId,
        strictness: state.strictness, status: 'SEALED', passUntil: null, lockPicks: 0,
        verifiedMin: 0, idleMin: 0, lastActivityAt: action.now,
      } };
    case 'tick': {
      if (!state.session) return state;
      if (action.now >= state.session.endsAt) return finish(state, state.session.endsAt, 'COMPLETE');
      if (state.session.status === 'PASS_ACTIVE' && state.session.passUntil && action.now >= state.session.passUntil) {
        return { ...state, session: { ...state.session, status: 'SEALED', passUntil: null } };
      }
      return state;
    }
    case 'pass':
      if (!state.session || state.session.status === 'PASS_ACTIVE') return state;
      return { ...state, session: {
        ...state.session, status: 'PASS_ACTIVE',
        passUntil: Math.min(state.session.endsAt, action.now + 300000),
        lockPicks: state.session.lockPicks + 1,
      } };
    case 'break': return finish(state, action.now, 'BROKEN', action.reason);
    case 'reset': return createInitialState();
  }
}

export async function hashCode(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
