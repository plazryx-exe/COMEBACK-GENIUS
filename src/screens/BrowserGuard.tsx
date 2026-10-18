import { useEffect, useState } from 'react';
import { ExternalLink, Globe2, LockKeyhole, MonitorCheck, Radio, Youtube } from 'lucide-react';
import { Plate, ToggleRack } from '../components/Hardware';
import { desktopHost } from '../services/desktop';
import { checkWindowsConnection } from '../services/loopback';
import type { AppState, BlockCategory, BrowserSettings, BrowserStats } from '../state/types';

const todayKey = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

type GuardStatus = { active: boolean; rules: number; appOnline: boolean; paired: boolean; connected: boolean; connecting: boolean; error?: string };

export function BrowserGuard({ state, stats, extensionReady, desktopMode, pairingCode, bridgeRunning, onCategories, onSettings }: {
  state: AppState;
  stats: BrowserStats;
  extensionReady: boolean;
  desktopMode: boolean;
  pairingCode: string | null;
  bridgeRunning: boolean;
  onCategories: (value: BlockCategory[]) => void;
  onSettings: (value: BrowserSettings) => void;
}) {
  const [channel, setChannel] = useState('');
  const [enteredCode, setEnteredCode] = useState('');
  const [pairStatus, setPairStatus] = useState('');
  const [guardStatus, setGuardStatus] = useState('');
  const [liveStatus, setLiveStatus] = useState<GuardStatus | null>(null);
  const inExtension = !desktopMode && typeof chrome !== 'undefined' && !!chrome.runtime?.id;
  useEffect(() => {
    if (!inExtension) return;
    let mounted = true;
    const refresh = async () => {
      try {
        const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_STATUS' }) as GuardStatus;
        if (mounted) setLiveStatus(result);
      } catch { if (mounted) setLiveStatus(null); }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [inExtension]);
  const connectionLabel = desktopMode ? extensionReady ? 'CHROME CONNECTED · LOCAL BRIDGE ACTIVE' : bridgeRunning ? 'CHROME NOT CONNECTED YET' : 'LOCAL BRIDGE OFFLINE · RESTART STRONGROOM'
    : liveStatus?.connected ? liveStatus.active && liveStatus.rules > 0 ? `CONNECTED · ${liveStatus.rules} WEBSITE RULES ACTIVE` : 'CONNECTED · RULES ARM DURING A SEAL'
    : liveStatus?.connecting ? 'CONNECTING TO WINDOWS APP…' : liveStatus?.paired ? 'DISCONNECTED · CHECK THE APP AND CODE' : 'NOT PAIRED · ENTER THE CODE BELOW';
  const today = stats.byDay[todayKey()] ?? {};
  const topSites = Object.entries(today).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const trackedToday = Object.values(today).reduce((sum, minutes) => sum + minutes, 0);
  const armed = state.categories.flatMap(category => category.enabled ? category.items.filter(item => item.enabled) : []).length;
  const effective = (key: keyof Pick<BrowserSettings, 'hideShorts' | 'hideReels' | 'youtubeStudyMode' | 'hideRecommendations'>) => {
    const id = key === 'hideShorts' ? 'youtube-shorts' : key === 'hideReels' ? 'instagram-reels' : null;
    return !!state.browserSettings[key] && (!id || state.categories.some(category => category.enabled && category.items.some(item => item.id === id && item.enabled)));
  };
  const update = (key: keyof Pick<BrowserSettings, 'hideShorts' | 'hideReels' | 'youtubeStudyMode' | 'hideRecommendations'>) => {
    const next = !effective(key);
    onSettings({ ...state.browserSettings, [key]: next });
    const id = key === 'hideShorts' ? 'youtube-shorts' : key === 'hideReels' ? 'instagram-reels' : null;
    if (id && next) onCategories(state.categories.map(category => category.items.some(item => item.id === id)
      ? { ...category, enabled: true, items: category.items.map(item => item.id === id ? { ...item, enabled: true } : item) }
      : category));
  };
  const addChannel = () => {
    const value = channel.trim().replace(/^https?:\/\/(www\.)?youtube\.com/i, '').replace(/\/$/, '');
    if (!/^\/@[\w.-]{2,}$/.test(value) && !/^\/channel\/[\w-]+$/.test(value)) return;
    if (!state.browserSettings.allowedChannels.includes(value)) {
      onSettings({ ...state.browserSettings, allowedChannels: [...state.browserSettings.allowedChannels, value] });
    }
    setChannel('');
  };
  const pairDesktop = async () => {
    if (!/^\d{6}$/.test(enteredCode)) { setPairStatus('Enter the six-digit code shown in the Windows app.'); return; }
    setPairStatus('CONNECTING TO WINDOWS APP…');
    const healthError = await checkWindowsConnection();
    if (healthError) { setPairStatus(healthError); return; }
    try {
      const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_PAIR', code: enteredCode, state });
      setPairStatus(result?.ok ? 'WINDOWS APP CONNECTED' : result?.error ?? 'Could not connect. Keep the EXE open and check the code.');
      if (result?.ok) setLiveStatus(await chrome.runtime.sendMessage({ type: 'STRONGROOM_STATUS' }));
    } catch { setPairStatus('Could not connect. Keep the EXE open and check the code.'); }
  };
  const requestApproval = async () => {
    setPairStatus('CHECKING WINDOWS APP…');
    const healthError = await checkWindowsConnection();
    if (healthError) { setPairStatus(healthError); return; }
    setPairStatus('APPROVE THE REQUEST IN THE WINDOWS APP…');
    try {
      const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_REQUEST_APPROVAL' });
      setPairStatus(result?.ok ? 'WINDOWS APP CONNECTED' : result?.error ?? 'Approval failed. Use the code below.');
      if (result?.ok) setLiveStatus(await chrome.runtime.sendMessage({ type: 'STRONGROOM_STATUS' }));
    } catch { setPairStatus('Extension unavailable. Reload it in Chrome.'); }
  };
  const checkGuard = async () => {
    const healthError = await checkWindowsConnection();
    if (healthError) { setGuardStatus(healthError); return; }
    try {
      const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_STATUS' }) as GuardStatus;
      setLiveStatus(result);
      setGuardStatus(result?.error && !result.connected ? result.error : result?.active ? `ACTIVE · ${result.rules ?? 0} WEBSITE RULES` : 'READY · SEAL A SESSION TO ACTIVATE YOUR BLOCKLIST');
    } catch { setGuardStatus('EXTENSION UNAVAILABLE · RELOAD IT IN CHROME'); }
  };
  const testBlocking = async () => {
    setGuardStatus('OPENING A TEST SITE…');
    try {
      const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_TEST' }) as { ok: boolean; error?: string };
      setGuardStatus(result.ok ? 'TEST OPENED · CHROME SHOULD SHOW A BLOCKED PAGE' : result.error ?? 'Test failed. Reload the extension and retry.');
    } catch { setGuardStatus('TEST FAILED · RELOAD THE EXTENSION AND RETRY'); }
  };
  return <div className="browser-screen">
    <div className="screen-index"><span>02 / BROWSER GUARD</span><span className="serial">LOCAL EXTENSION</span></div>
    <div className="browser-hero">
      <Plate className="browser-status"><div className="eyebrow"><Radio size={15} /> BROWSER CIRCUIT</div><h1>THE WEB,<br />ON YOUR TERMS.</h1><p>Selected sites stay closed while you study. Shorts and Reels can be blocked without closing all of YouTube or Instagram.</p><div className={extensionReady || liveStatus?.connected ? 'extension-state connected' : 'extension-state'}><span className={extensionReady || liveStatus?.connected ? 'led led-ok' : 'led'} />{connectionLabel}</div></Plate>
      <Plate className="browser-meter"><div className="section-heading"><span>GUARD READOUT</span><span className="hint">THIS DEVICE</span></div><div className="browser-metrics"><div><strong>{armed}</strong><span>WEB TARGETS ARMED</span></div><div><strong>{trackedToday}</strong><span>MINUTES SAMPLED TODAY</span></div><div><strong>{state.session ? 'SEALED' : 'OPEN'}</strong><span>SESSION STATE</span></div></div><p className="microcopy">Browser use is sampled once per minute while Chrome is in focus. It is stored on this PC only.</p></Plate>
    </div>
    {desktopMode && <Plate className="pair-plate"><div><div className="eyebrow">CONNECT YOUR BROWSER</div><h2>ONE APP. ONE SEAL.</h2><p>Install the extension, click Connect there, and approve its request here. Once paired, Chrome reconnects automatically. Your rules stay on this PC.</p></div><div className="pair-code"><span>FALLBACK CODE</span><strong>{bridgeRunning ? pairingCode : 'OFFLINE'}</strong><button className="text-button" onClick={() => desktopHost()?.regeneratePairingCode()} disabled={!bridgeRunning}>GENERATE NEW CODE</button><small>{extensionReady ? 'BROWSER CONNECTED' : 'ONLY NEEDED IF APPROVAL FAILS'}</small></div></Plate>}
    {desktopMode && <Plate className="extension-install browser-guide"><div className="eyebrow">BROWSER SETUP / CHROME</div><h2>INSTALL. CONNECT. CHECK.</h2><div className="guide-steps"><div><b>01</b><span><strong>INSTALL EXTENSION</strong><small>Open Chrome Extensions and the bundled files. Turn on Developer mode, choose Load unpacked, then select the opened web folder.</small></span><div className="guide-actions"><button className="secondary-button" onClick={() => desktopHost()?.openChromeExtensions()}>OPEN CHROME EXTENSIONS <ExternalLink size={15} /></button><button className="secondary-button" onClick={() => desktopHost()?.openExtensionFolder()}>OPEN BUNDLED FILES</button></div></div><div><b>02</b><span><strong>OPEN EXTENSION</strong><small>In Chrome, click the STRONGROOM toolbar icon. If it is hidden, pin it from Chrome's Extensions menu.</small></span></div><div><b>03</b><span><strong>CONNECT LOCALLY</strong><small>Click Connect to Windows App in the extension, then approve the request in Strongroom. The code above is a fallback.</small></span></div><div><b>04</b><span><strong>TEST BLOCKING</strong><small>Choose Test Blocking in the extension. Chrome opens a temporary test page that the guard should block.</small></span></div></div><p className="microcopy">After updating Strongroom, open Chrome Extensions and click Reload on its card. The extension remains installed in Chrome until you remove it there.</p></Plate>}
    {inExtension && <Plate className="pair-plate"><div><div className="eyebrow">WINDOWS APP CONNECTION</div><h2>{liveStatus?.connected ? 'LINK ACTIVE.' : 'PAIR THE EXE.'}</h2><p>{liveStatus?.connected ? 'The Windows app is sending session rules to Chrome on this PC.' : 'Open the Windows app and approve the connection request. Chrome may ask you to allow local access.'}</p></div><div className="pair-entry"><button className="primary-button" onClick={() => void requestApproval()}>CONNECT TO WINDOWS APP</button><input className="instrument-input" aria-label="Fallback Windows app pairing code" inputMode="numeric" maxLength={6} placeholder="FALLBACK 6-DIGIT CODE" value={enteredCode} onChange={event => setEnteredCode(event.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={event => { if (event.key === 'Enter') void pairDesktop(); }} /><button className="secondary-button" onClick={() => void pairDesktop()}>CONNECT WITH CODE</button><span role="status">{pairStatus || connectionLabel}</span></div></Plate>}
    {inExtension && <Plate className="extension-diagnostic"><div><div className="eyebrow">CHROME GUARD CHECK</div><p>Test the extension directly. It temporarily blocks one safe test URL for 30 seconds.</p><span role="status">{guardStatus}</span></div><div className="guide-actions"><button className="secondary-button" onClick={() => void checkGuard()}>CHECK CONNECTION</button><button className="primary-button" onClick={() => void testBlocking()}>TEST BLOCKING</button></div></Plate>}
    <div className="browser-columns">
      <Plate className="browser-rack"><div className="eyebrow"><Globe2 size={15} /> WEBSITE RULES</div><h2>BLOCKLIST.</h2><p className="setup-copy">Switch on categories or individual websites. Add your own domain under Custom.</p><ToggleRack categories={state.categories} onChange={onCategories} /></Plate>
      <div className="browser-tools">
        <Plate><div className="eyebrow"><Youtube size={15} /> FEED CONTROLS</div><h2>STAY ON TASK.</h2>
          {([
            ['hideShorts', 'HIDE YOUTUBE SHORTS', 'Stops Shorts pages and removes Shorts links.'],
            ['hideReels', 'HIDE INSTAGRAM REELS', 'Stops Reels pages and removes Reels links.'],
            ['youtubeStudyMode', 'YOUTUBE STUDY MODE', 'Keep useful videos, hide distracting recommendations.'],
            ['hideRecommendations', 'HIDE RECOMMENDATIONS', 'Remove YouTube home and related video feeds.'],
          ] as const).map(([key, label, description]) => <div className="setting-row" key={key}><span><strong>{label}</strong><small>{description}</small></span><button className={`toggle-switch ${effective(key) ? 'on' : ''}`} role="switch" aria-checked={effective(key)} aria-label={label} onClick={() => update(key)}><span /></button></div>)}
          <p className="microcopy">Feed controls apply during a seal. Study mode is strongest when you add approved channels below.</p>
          <div className="section-heading settings-heading"><span>APPROVED YOUTUBE CHANNELS</span></div>
          <div className="add-row"><input className="instrument-input" aria-label="YouTube channel handle" placeholder="/@channelname" value={channel} onChange={event => setChannel(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') addChannel(); }} /><button className="square-button" aria-label="Add approved channel" onClick={addChannel}>+</button></div>
          <div className="channel-list">{state.browserSettings.allowedChannels.map(value => <div key={value}><span>{value}</span><button aria-label={`Remove ${value}`} onClick={() => onSettings({ ...state.browserSettings, allowedChannels: state.browserSettings.allowedChannels.filter(item => item !== value) })}>REMOVE</button></div>)}</div>
        </Plate>
        <Plate><div className="eyebrow"><MonitorCheck size={15} /> TODAY'S BROWSER USE</div><h2>SITE READOUT.</h2>{topSites.length ? <div className="site-bars">{topSites.map(([domain, minutes]) => <div key={domain}><div className="site-bar-label"><strong>{domain}</strong><span>{minutes} MIN</span></div><span className="site-bar-track"><i style={{ width: `${Math.max(4, minutes / Math.max(1, topSites[0][1]) * 100)}%` }} /></span></div>)}</div> : <p className="empty-state">Install the extension, then browse normally to see local usage here.</p>}</Plate>
      </div>
    </div>
    <div className="browser-note"><LockKeyhole size={17} /> Website rules cover this browser. Use the Apps section in the Windows EXE to close selected desktop applications during a seal.</div>
  </div>;
}
