import type { AppState } from '../state/types';

export function normalizeDomain(raw: string): string | null {
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const domain = url.hostname.toLowerCase().replace(/^www\./, '');
    if (domain.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) return null;
    return domain;
  } catch { return null; }
}

export function guardActive(state: AppState | undefined, now = Date.now()): boolean {
  const session = state?.session;
  if (!session || now >= session.endsAt) return false;
  return !(session.status === 'PASS_ACTIVE' && session.passUntil && now < session.passUntil);
}

export function isBlockedUrl(state: AppState | undefined, rawUrl: string, now = Date.now()): boolean {
  if (!guardActive(state, now) || !state) return false;
  let url: URL;
  try { url = new URL(rawUrl); } catch { return false; }
  if (!['http:', 'https:'].includes(url.protocol)) return false;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const matches = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  return state.categories.some(category => category.enabled && category.items.some(item => {
    if (!item.enabled) return false;
    if (item.id === 'youtube-shorts') return state.browserSettings.hideShorts && matches('youtube.com') && url.pathname.startsWith('/shorts/');
    if (item.id === 'instagram-reels') return state.browserSettings.hideReels && matches('instagram.com') && /^\/reels?(\/|$)/.test(url.pathname);
    const domain = normalizeDomain(item.domain ?? '');
    return !!domain && matches(domain);
  }));
}

export function createBlockRules(state: AppState | undefined, now = Date.now()): chrome.declarativeNetRequest.Rule[] {
  if (!guardActive(state, now) || !state) return [];
  const rules: chrome.declarativeNetRequest.Rule[] = [];
  const domains = new Set<string>();
  let id = 1000;
  const addPath = (filter: string) => rules.push({ id: id++, priority: 1, action: { type: 'block' }, condition: { urlFilter: filter, resourceTypes: ['main_frame'] } });

  for (const category of state.categories) {
    if (!category.enabled) continue;
    for (const item of category.items) {
      if (!item.enabled) continue;
      if (item.id === 'youtube-shorts') {
        if (state.browserSettings.hideShorts) addPath('||youtube.com/shorts/');
        continue;
      }
      if (item.id === 'instagram-reels') {
        if (state.browserSettings.hideReels) {
          addPath('||instagram.com/reel/');
          addPath('||instagram.com/reels/');
        }
        continue;
      }
      const domain = normalizeDomain(item.domain ?? '');
      if (domain) domains.add(domain);
    }
  }
  for (const domain of domains) {
    rules.push({ id: id++, priority: 1, action: { type: 'block' }, condition: { requestDomains: [domain], resourceTypes: ['main_frame'] } });
  }
  return rules;
}
