import { useState } from 'react';
import { Globe2, LockKeyhole, MonitorCheck, Radio, Youtube } from 'lucide-react';
import { Plate, ToggleRack } from '../components/Hardware';
import { desktopHost } from '../services/desktop';
import type { AppState, BlockCategory, BrowserSettings, BrowserStats } from '../state/types';

const todayKey = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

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
    try {
      const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_PAIR', code: enteredCode, state });
      setPairStatus(result?.ok ? 'WINDOWS APP CONNECTED' : result?.error ?? 'Could not connect. Keep the EXE open and check the code.');
    } catch { setPairStatus('Could not connect. Keep the EXE open and check the code.'); }
  };
  const checkGuard = async () => {
    try {
      const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_STATUS' }) as { active?: boolean; rules?: number; error?: string };
      setGuardStatus(result?.error ? `GUARD ERROR: ${result.error}` : result?.active ? `ACTIVE · ${result.rules ?? 0} WEBSITE RULES` : 'READY · SEAL A SESSION TO ACTIVATE RULES');
    } catch { setGuardStatus('EXTENSION UNAVAILABLE · RELOAD IT IN CHROME'); }
  };
  return <div className="browser-screen">
    <div className="screen-index"><span>02 / BROWSER GUARD</span><span className="serial">LOCAL EXTENSION</span></div>
    <div className="browser-hero">
      <Plate className="browser-status"><div className="eyebrow"><Radio size={15} /> BROWSER CIRCUIT</div><h1>THE WEB,<br />ON YOUR TERMS.</h1><p>Selected sites stay closed while you study. Shorts and Reels can be blocked without closing all of YouTube or Instagram.</p><div className={extensionReady ? 'extension-state connected' : 'extension-state'}><span className={extensionReady ? 'led led-ok' : 'led'} />{extensionReady ? 'EXTENSION INSTALLED · RULES LIVE DURING A SEAL' : 'PREVIEW MODE · LOAD THE EXTENSION TO BLOCK SITES'}</div></Plate>
      <Plate className="browser-meter"><div className="section-heading"><span>GUARD READOUT</span><span className="hint">THIS DEVICE</span></div><div className="browser-metrics"><div><strong>{armed}</strong><span>WEB TARGETS ARMED</span></div><div><strong>{trackedToday}</strong><span>MINUTES SAMPLED TODAY</span></div><div><strong>{state.session ? 'SEALED' : 'OPEN'}</strong><span>SESSION STATE</span></div></div><p className="microcopy">Browser use is sampled once per minute while Chrome is in focus. It is stored on this PC only.</p></Plate>
    </div>
    {desktopMode && <Plate className="pair-plate"><div><div className="eyebrow">CONNECT YOUR BROWSER</div><h2>ONE APP. ONE SEAL.</h2><p>Load the companion extension in Chrome or Edge. Open its Browser Guard screen and enter this code once. Your rules and statistics will sync locally.</p></div><div className="pair-code"><span>PAIRING CODE</span><strong>{bridgeRunning ? pairingCode : 'OFFLINE'}</strong><small>{extensionReady ? 'BROWSER CONNECTED' : 'KEEP THIS APP OPEN WHILE PAIRING'}</small></div></Plate>}
    {desktopMode && <Plate className="extension-install"><div><div className="eyebrow">CHROME EXTENSION FILES</div><h2>INSTALL THE GUARD.</h2><p className="microcopy">1. Open <strong>chrome://extensions</strong> in Chrome. 2. Turn on Developer mode. 3. Choose Load unpacked and select this folder:</p><code>{desktopHost()?.extensionFolder}</code><p className="microcopy">After updating STRONGROOM, choose Reload on the extension card. Then use the pairing code above.</p></div><button className="secondary-button" onClick={() => desktopHost()?.openExtensionFolder()}>OPEN EXTENSION FOLDER</button></Plate>}
    {!desktopMode && typeof chrome !== 'undefined' && !!chrome.runtime?.id && <Plate className="pair-plate"><div><div className="eyebrow">WINDOWS APP CONNECTION</div><h2>PAIR THE EXE.</h2><p>Open STRONGROOM.exe and enter its six-digit code here. The extension will use the app's session settings and send local browser statistics back.</p></div><div className="pair-entry"><input className="instrument-input" aria-label="Windows app pairing code" inputMode="numeric" maxLength={6} placeholder="6-DIGIT CODE" value={enteredCode} onChange={event => setEnteredCode(event.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={event => { if (event.key === 'Enter') void pairDesktop(); }} /><button className="primary-button" onClick={() => void pairDesktop()}>PAIR WINDOWS APP</button><span role="status">{pairStatus}</span></div></Plate>}
    {!desktopMode && typeof chrome !== 'undefined' && !!chrome.runtime?.id && <Plate className="extension-diagnostic"><div><div className="eyebrow">CHROME GUARD CHECK</div><p>Verify the extension has installed its website rules. A focus seal must be active for blocking to begin.</p><span role="status">{guardStatus}</span></div><button className="secondary-button" onClick={() => void checkGuard()}>CHECK EXTENSION</button></Plate>}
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
