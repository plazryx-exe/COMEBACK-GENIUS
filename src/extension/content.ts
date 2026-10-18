type ContentState = {
  session?: { endsAt: number; status: string; passUntil: number | null } | null;
  categories?: { id: string; enabled: boolean; items: { id: string; enabled: boolean }[] }[];
  browserSettings?: { hideShorts: boolean; hideReels: boolean; youtubeStudyMode: boolean; hideRecommendations: boolean; allowedChannels: string[] };
};

let state: ContentState | undefined;
let previousPath = '';
let scheduled = false;
const styleId = 'strongroom-study-style';
const overlayId = 'strongroom-route-lock';

function active(): boolean {
  const session = state?.session;
  return !!session && Date.now() < session.endsAt && !(session.status === 'PASS_ACTIVE' && session.passUntil && Date.now() < session.passUntil);
}

function itemOn(id: string): boolean {
  return !!state?.categories?.some(category => category.enabled && category.items.some(item => item.id === id && item.enabled));
}

function ensureStyle(css: string): void {
  let element = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!css) { element?.remove(); return; }
  if (!element) { element = document.createElement('style'); element.id = styleId; (document.head ?? document.documentElement).appendChild(element); }
  if (element.textContent !== css) element.textContent = css;
}

function ensureOverlay(show: boolean, title: string): void {
  let overlay = document.getElementById(overlayId);
  if (!show) { overlay?.remove(); return; }
  if (overlay?.dataset.title === title) return;
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = overlayId;
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#15171a;color:#e8e6e1;display:grid;place-items:center;font:500 18px system-ui,sans-serif;text-align:center;padding:30px';
    (document.body ?? document.documentElement).appendChild(overlay);
  }
  overlay.dataset.title = title;
  overlay.replaceChildren();
  const box = document.createElement('div');
  const heading = document.createElement('h1');
  heading.textContent = title;
  heading.style.cssText = 'font-size:44px;letter-spacing:.08em;margin:0 0 12px';
  const note = document.createElement('p');
  note.textContent = 'STRONGROOM is sealed. This page can wait.';
  const button = document.createElement('button');
  button.textContent = 'OPEN STRONGROOM';
  button.style.cssText = 'margin-top:16px;padding:14px 24px;border:0;background:#ffb020;color:#15171a;font-weight:700;cursor:pointer';
  button.addEventListener('click', () => { void chrome.runtime.sendMessage({ type: 'STRONGROOM_OPEN' }); });
  box.append(heading, note, button);
  overlay.appendChild(box);
}

function apply(): void {
  if (!active()) { ensureStyle(''); ensureOverlay(false, ''); return; }
  const settings = state?.browserSettings;
  const youtube = location.hostname.endsWith('youtube.com');
  const instagram = location.hostname.endsWith('instagram.com');
  const path = location.pathname;
  const shorts = youtube && settings?.hideShorts && itemOn('youtube-shorts') && path.startsWith('/shorts/');
  const reels = instagram && settings?.hideReels && itemOn('instagram-reels') && /^\/reels?(\/|$)/.test(path);
  let blockedChannel = false;
  if (youtube && settings?.youtubeStudyMode && path === '/watch' && settings.allowedChannels.length) {
    const anchor = document.querySelector<HTMLAnchorElement>('ytd-watch-metadata ytd-channel-name a[href], #owner ytd-channel-name a[href]');
    const channel = anchor?.getAttribute('href')?.toLowerCase().replace(/\/$/, '') ?? '';
    blockedChannel = !channel || !settings.allowedChannels.some(allowed => channel === allowed.toLowerCase());
  }
  ensureOverlay(!!(shorts || reels || blockedChannel), shorts ? 'SHORTS LOCKED' : reels ? 'REELS LOCKED' : 'CHANNEL NOT APPROVED');
  let css = '';
  if (youtube) {
    if (settings?.hideShorts && itemOn('youtube-shorts')) css += 'a[href^="/shorts"], ytd-reel-shelf-renderer, ytd-rich-shelf-renderer[is-shorts], ytd-guide-entry-renderer:has(a[href^="/shorts"]) { display:none!important; }';
    if (settings?.hideRecommendations) css += '#related, ytd-browse[page-subtype="home"] #contents, ytd-watch-next-secondary-results-renderer, ytd-rich-grid-renderer { display:none!important; }';
  }
  if (instagram && settings?.hideReels && itemOn('instagram-reels')) css += 'a[href^="/reels"], a[href^="/reel/"] { display:none!important; }';
  ensureStyle(css);
  if (shorts || reels || blockedChannel) document.querySelectorAll('video').forEach(video => video.pause());
}

function scheduleApply(): void {
  if (scheduled) return;
  scheduled = true;
  window.setTimeout(() => { scheduled = false; if (previousPath !== location.pathname) previousPath = location.pathname; apply(); }, 150);
}

void chrome.runtime.sendMessage({ type: 'STRONGROOM_CONTENT_STATE' }).then(result => { state = result as ContentState; apply(); }).catch(() => {});
chrome.runtime.onMessage.addListener(message => {
  if (message?.type === 'STRONGROOM_CONTENT_UPDATE') { state = message.state as ContentState; apply(); }
});
const observer = new MutationObserver(scheduleApply);
if (document.documentElement) observer.observe(document.documentElement, { childList: true, subtree: true });
else document.addEventListener('DOMContentLoaded', () => observer.observe(document.documentElement, { childList: true, subtree: true }), { once: true });
window.addEventListener('popstate', scheduleApply);
window.setInterval(() => { if (previousPath !== location.pathname) scheduleApply(); else if (active()) apply(); }, 1000);
