import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ChevronRight, CircleHelp, Camera, LockKeyhole, Maximize2, Minimize2, Plus, RotateCcw, ShieldAlert, X } from 'lucide-react';
import { Cartridge, FrictionSwitch, LEDStrip, Plate, Receipt, SegmentDisplay, TabKeys, ToggleRack } from '../components/Hardware';
import { TimeDial } from '../components/TimeDial';
import { SealControl } from '../components/SealControl';
import { BrowserGuard } from '../screens/BrowserGuard';
import { AppGuard } from '../screens/AppGuard';
import { StudyAudio } from '../screens/StudyAudio';
import { checkWindowsConnection } from '../services/loopback';
import { Analytics } from '../screens/Analytics';
import { generateFlashcards, localAIAvailability } from '../services/localAI';
import { desktopHost } from '../services/desktop';
import { cleanCloudUrl, defaultCloudUrl, emptyCloudConfig, loadCloudConfig, saveCloudConfig, syncCloudReceipts } from '../services/cloud';
import { rankForMinutes, ranks } from '../state/ranks';
import type { CloudConfig } from '../services/cloud';
import { sound } from '../services/audio';
import { hashCode, loadState, reducer, saveState } from '../state/store';
import type { AppState, BlockCategory, BrowserStats, DesktopPreferences, DistractionStats, FaceplateChoice, Flashcard, Screen, Subject, ThemeChoice } from '../state/types';

const pad = (n: number) => String(n).padStart(2, '0');
const formatClock = (seconds: number) => `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
const activeIds = (categories: BlockCategory[]) => categories.flatMap(c => c.enabled ? c.items.filter(i => i.enabled).map(i => i.id) : []);
const dayKey = (value: number) => { const date = new Date(value); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; };
const isExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
const isDesktop = typeof window !== 'undefined' && !!window.strongroomDesktop;
const accentPresets = [{ name: 'Amber', value: '#FFB020' }, { name: 'Cyan', value: '#59C9E8' }, { name: 'Mint', value: '#7BE0A4' }, { name: 'Coral', value: '#FF765A' }];
function readableAccent(hex: string, dark: boolean): string {
  const rgb = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  const bg = dark ? [11, 12, 14] : [196, 192, 182];
  const luminance = (color: number[]) => color.map(channel => { const value = channel / 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  const background = luminance(bg);
  for (let step = 0; step <= 20; step++) {
    const mix = step / 20;
    const adjusted = rgb.map(channel => Math.round(channel * (1 - mix) + (dark ? 255 : 0) * mix));
    const foreground = luminance(adjusted);
    if ((Math.max(background, foreground) + .05) / (Math.min(background, foreground) + .05) >= 4.5)
      return `#${adjusted.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
  }
  return dark ? '#FFFFFF' : '#000000';
}

function App() {
  const [state, dispatch] = useReducer(reducer, undefined, loadState);
  const [screen, setScreen] = useState<Screen>('panel');
  const [now, setNow] = useState(Date.now());
  const [showBreak, setShowBreak] = useState(false);
  const [interceptTarget, setInterceptTarget] = useState('');
  const [lastResult, setLastResult] = useState<'COMPLETE' | 'BROKEN' | null>(null);
  const [sealVariant, setSealVariant] = useState(0);
  const [browserStats, setBrowserStats] = useState<BrowserStats>(() => desktopHost()?.initialStats ?? { byDay: {}, sampledAt: null });
  const [distractionStats, setDistractionStats] = useState<DistractionStats>(() => desktopHost()?.initialDistractionStats ?? { byDay: {} });
  const [desktopPreferences, setDesktopPreferences] = useState<DesktopPreferences>(() => ({ startupEnabled: desktopHost()?.startupEnabled ?? false, startupPrompted: desktopHost()?.startupPrompted ?? true, backgroundOnClose: desktopHost()?.backgroundOnClose ?? false }));
  const [bridgeConnected, setBridgeConnected] = useState(desktopHost()?.initialConnected ?? false);
  const [websiteGuardStatus, setWebsiteGuardStatus] = useState(desktopHost()?.websiteGuardStatus ?? 'Ready');
  const [pairingCode, setPairingCode] = useState(desktopHost()?.pairingCode ?? '');
  const [fullscreen, setFullscreen] = useState(() => { try { return isDesktop && localStorage.getItem('strongroom-fullscreen') === '1'; } catch { return false; } });
  const [storageReady, setStorageReady] = useState(!isExtension);
  const [extensionStandalone, setExtensionStandalone] = useState(false);
  const [cloudConfig, setCloudConfig] = useState<CloudConfig>(loadCloudConfig);
  const [cloudStatus, setCloudStatus] = useState('');
  const [idleSeconds, setIdleSeconds] = useState<number | null>(null);
  const cloudBusy = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const prevSession = useRef(state.session);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [systemReduced, setSystemReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const reducedMotion = state.reducedMotion || systemReduced;
  const dark = state.theme === 'dark' || (state.theme === 'auto' && systemDark);
  const subject = state.subjects.find(s => s.id === (state.session?.subjectId ?? state.selectedSubjectId)) ?? state.subjects[0];

  useEffect(() => { if (storageReady) saveState(state); }, [state, storageReady]);
  useEffect(() => {
    if (!isDesktop || !cloudConfig.enabled) return;
    const sync = () => {
      if (cloudBusy.current) return;
      cloudBusy.current = true;
      void syncCloudReceipts(cloudConfig, state.receipts).then(result => {
        setCloudStatus(result.remaining ? `${result.sent} sessions synced. More will sync at the next check.` : 'CLOUD PROFILE CONNECTED');
      }).catch(error => setCloudStatus(error instanceof Error ? error.message : 'Cloud sync unavailable.')).finally(() => { cloudBusy.current = false; });
    };
    sync();
    const timer = window.setInterval(sync, 120_000);
    return () => window.clearInterval(timer);
  }, [cloudConfig, state.receipts]);
  useEffect(() => {
    if (!isExtension) return;
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (changes.strongroomStats?.newValue) setBrowserStats(changes.strongroomStats.newValue as BrowserStats);
      if (changes.strongroomBridgeConnected) setBridgeConnected(!!changes.strongroomBridgeConnected.newValue);
      if (changes.strongroomState?.newValue) {
        const incoming = changes.strongroomState.newValue as AppState;
        if (JSON.stringify(incoming) !== JSON.stringify(stateRef.current)) dispatch({ type: 'hydrate', value: incoming });
      }
    };
    chrome.storage.onChanged.addListener(changed);
    void chrome.storage.local.get(['strongroomStats', 'strongroomState', 'strongroomBridgeConnected']).then(data => {
      if (data.strongroomStats) setBrowserStats(data.strongroomStats as BrowserStats);
      if (data.strongroomState) dispatch({ type: 'hydrate', value: data.strongroomState as AppState });
      setBridgeConnected(!!data.strongroomBridgeConnected);
      setStorageReady(true);
    });
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);
  useEffect(() => {
    const desktop = desktopHost();
    if (!desktop) return;
    return desktop.listen(message => {
      if (message.type === 'remote-state' && message.state) dispatch({ type: 'hydrate', value: message.state });
      if (message.type === 'stats' && message.stats) setBrowserStats(message.stats);
      if (message.type === 'distraction-stats' && message.stats) setDistractionStats(message.stats);
      if (message.type === 'desktop-preferences') setDesktopPreferences(message.settings);
      if (message.type === 'bridge-status') setBridgeConnected(message.connected);
      if (message.type === 'website-guard-status') setWebsiteGuardStatus(message.status);
      if (message.type === 'pairing-code') setPairingCode(message.code);
      if (message.type === 'cloud-profile-request') {
        const url = cleanCloudUrl(message.url);
        const accepted = url === defaultCloudUrl && /^[A-Za-z0-9_-]{40,50}$/.test(message.deviceKey);
        if (accepted) {
          const config = { url, deviceKey: message.deviceKey, enabled: true };
          saveCloudConfig(config);
          setCloudConfig(config);
          setCloudStatus('CLOUD PROFILE CONNECTED');
        }
        desktop.confirmCloudProfile(message.requestId, accepted);
      }
      if (message.type === 'app-blocked') {
        dispatch({ type: 'appBlocked', name: message.event.name, at: message.event.at });
        if (stateRef.current.session) { setInterceptTarget(message.event.name); setScreen('intercept'); }
      }
      if (message.type === 'fullscreen-status') setFullscreen(message.enabled);
      if (message.type === 'activity') { setIdleSeconds(message.idleSeconds); dispatch({ type: 'activity', idleSeconds: message.idleSeconds, at: Date.now() }); }
    });
  }, []);
  useEffect(() => {
    if (!isDesktop) return;
    try { localStorage.setItem('strongroom-fullscreen', fullscreen ? '1' : '0'); } catch { /* Window mode still works. */ }
    desktopHost()?.setFullscreen(fullscreen);
  }, [fullscreen]);
  useEffect(() => {
    const interval = window.setInterval(() => { const time = Date.now(); setNow(time); dispatch({ type: 'tick', now: time }); }, 1000);
    dispatch({ type: 'tick', now: Date.now() });
    return () => window.clearInterval(interval);
  }, []);
  useEffect(() => {
    const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
    const motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onDark = () => setSystemDark(darkMedia.matches);
    const onMotion = () => setSystemReduced(motionMedia.matches);
    darkMedia.addEventListener('change', onDark);
    motionMedia.addEventListener('change', onMotion);
    return () => { darkMedia.removeEventListener('change', onDark); motionMedia.removeEventListener('change', onMotion); };
  }, []);
  useEffect(() => {
    if (prevSession.current && !state.session) {
      const result = state.receipts[0]?.outcome ?? null;
      setLastResult(result);
      setScreen('panel');
      setShowBreak(false);
      sound(result === 'COMPLETE' ? 'retract' : 'print', state.sound);
    }
    prevSession.current = state.session;
  }, [state.session, state.receipts, state.sound]);
  useEffect(() => {
    if (state.session && ['settings', 'subjects', 'browser', 'apps'].includes(screen)) setScreen('panel');
  }, [state.session, screen]);

  const navigate = (next: Screen) => { if (state.session && ['settings', 'subjects', 'browser', 'apps'].includes(next)) return; setScreen(next); setShowBreak(false); };
  const seal = () => {
    setIdleSeconds(0);
    setLastResult(null);
    setSealVariant(Math.floor(Math.random() * 3));
    dispatch({ type: 'seal', now: Date.now() });
    sound('clack', state.sound);
  };
  const finishBreak = (reason: string) => {
    dispatch({ type: 'break', now: Date.now(), reason });
    setShowBreak(false);
  };
  const remaining = state.session ? Math.max(0, Math.ceil((state.session.endsAt - now) / 1000)) : 0;
  const passRemaining = state.session?.passUntil ? Math.max(0, Math.ceil((state.session.passUntil - now) / 1000)) : 0;
  const todayMinutes = state.receipts.filter(r => dayKey(r.endedAt) === dayKey(now)).reduce((sum, r) => sum + r.focusedMin, 0);
  const browserMinutes = Object.values(browserStats.byDay[dayKey(now)] ?? {}).reduce((sum, minutes) => sum + minutes, 0);
  const shellClass = `device-shell ${dark ? 'theme-dark' : 'theme-light'} density-${state.density} faceplate-${state.faceplate} ${reducedMotion ? 'motion-reduced' : ''} ${state.session ? 'is-sealed' : ''}`;
  const accentStyle = state.accent ? { '--amber': readableAccent(state.accent, dark) } as React.CSSProperties : undefined;

  return <div className="workbench"><div className={shellClass} style={accentStyle} data-seal-variant={sealVariant}>
    <header className="app-header"><div className="brand-mark"><span className="brand-icon">S</span><div><strong>STRONGROOM</strong><small>LOCK THE WORLD OUT. STUDY IN.</small></div></div><div className="header-meta"><span className={bridgeConnected ? 'header-connect connected' : 'header-connect'}><span className={bridgeConnected ? 'led led-ok' : 'led'} />{isExtension ? bridgeConnected ? 'WINDOWS APP CONNECTED' : 'EXTENSION INSTALLED · NOT CONNECTED' : isDesktop ? bridgeConnected ? 'BROWSER CONNECTED' : 'BROWSER NOT CONNECTED' : 'UI PREVIEW'}</span>{isDesktop && <button className="fullscreen-key" onClick={() => setFullscreen(!fullscreen)} aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} title={fullscreen ? 'Exit fullscreen (F11 or Esc)' : 'Enter fullscreen (F11)'}>{fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}<span>{fullscreen ? 'EXIT FULLSCREEN' : 'FULLSCREEN'}</span></button>}<span className="header-id">SR—01 / PC</span></div></header>
    {isExtension && !storageReady ? <main className="main-content"><Plate>LOADING LOCAL SETTINGS…</Plate></main> : !state.commissioned ? isExtension && !extensionStandalone ? <ExtensionConnect onStandalone={() => setExtensionStandalone(true)} connected={bridgeConnected} /> : <Commissioning state={state} dispatch={dispatch} reducedMotion={reducedMotion} /> : <>
      <main className="main-content">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={screen === 'panel' && state.session ? 'sealed' : screen} className="screen-motion" initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: reducedMotion ? 0.12 : 0.22 }}>
            {screen === 'panel' && !state.session && <Panel state={state} subject={subject} todayMinutes={todayMinutes} browserMinutes={browserMinutes} lastResult={lastResult} dispatch={dispatch} onSubjects={() => navigate('subjects')} onBrowser={() => navigate('browser')} onApps={() => navigate('apps')} onSeal={seal} reducedMotion={reducedMotion} extensionReady={isExtension || bridgeConnected} />}
            {screen === 'panel' && state.session && <Sealed state={state} subject={subject} remaining={remaining} passRemaining={passRemaining} idleSeconds={idleSeconds} reducedMotion={reducedMotion} onBreak={() => setShowBreak(true)} />}
            {screen === 'intercept' && state.session && <Intercept subject={subject} target={interceptTarget} onBack={() => navigate('panel')} onPass={() => { dispatch({ type: 'pass', now: Date.now() }); setScreen('panel'); }} onBreak={() => setShowBreak(true)} />}
            {screen === 'browser' && <BrowserGuard state={state} stats={browserStats} extensionReady={bridgeConnected} desktopMode={isDesktop} pairingCode={pairingCode} bridgeRunning={desktopHost()?.bridgeRunning ?? false} websiteGuardStatus={websiteGuardStatus} onCategories={value => dispatch({ type: 'categories', value })} onSettings={value => dispatch({ type: 'browserSettings', value })} />}
            {screen === 'apps' && <AppGuard rules={state.blockedApps} events={state.appBlockEvents} onChange={value => dispatch({ type: 'blockedApps', value })} />}
            {screen === 'audio' && <StudyAudio />}
            {screen === 'log' && <Logbook state={state} stats={browserStats} distractionStats={distractionStats} now={now} />}
            {screen === 'subjects' && <Subjects state={state} dispatch={dispatch} onBack={() => navigate('panel')} />}
            {screen === 'settings' && <Settings state={state} dispatch={dispatch} fullscreen={fullscreen} desktopPreferences={desktopPreferences} cloudConfig={cloudConfig} cloudStatus={cloudStatus} onCloudChange={config => { setCloudConfig(config); saveCloudConfig(config); setCloudStatus(config.enabled ? 'CONNECTING…' : 'CLOUD SYNC OFF'); }} onFullscreen={() => setFullscreen(!fullscreen)} onReset={() => { if (window.confirm('Reset all local STRONGROOM data on this PC?')) { dispatch({ type: 'reset' }); setBrowserStats({ byDay: {}, sampledAt: null }); setCloudConfig(emptyCloudConfig); saveCloudConfig(emptyCloudConfig); if (isExtension) void chrome.storage.local.remove('strongroomStats'); desktopHost()?.clearStats(); setScreen('panel'); } }} />}
          </motion.div>
        </AnimatePresence>
      </main>
      <TabKeys screen={screen} onNavigate={navigate} sealed={!!state.session} />
    </>}
    <div className="chassis-footer"><span>PERSONAL FOCUS INSTRUMENT</span><span>LOCAL / OFFLINE · NO ACCOUNT</span></div>
    {showBreak && state.session && <BreakPanel state={state} now={now} onClose={() => setShowBreak(false)} onBreak={finishBreak} />}
    {isDesktop && state.commissioned && !desktopPreferences.startupPrompted && <div className="modal-backdrop"><div className="break-modal" role="dialog" aria-modal="true" aria-labelledby="startup-title"><div className="modal-top"><span>WINDOWS STARTUP</span></div><h2 id="startup-title">KEEP THE GUARD READY?</h2><p>Allow Strongroom to start with Windows and continue monitoring selected distractions in the tray. Activity stays on this PC. You can change this in Settings.</p><div className="guide-actions"><button className="primary-button" onClick={() => desktopHost()?.setStartupEnabled(true)}>ALLOW STARTUP</button><button className="secondary-button" onClick={() => desktopHost()?.setStartupPrompted()}>NOT NOW</button></div></div></div>}
  </div></div>;
}

type Dispatch = React.Dispatch<import('../state/store').Action>;

function ExtensionConnect({ onStandalone, connected }: { onStandalone: () => void; connected: boolean }) {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const approve = async () => {
    setBusy(true); setStatus('CHECKING WINDOWS APP…');
    try {
      const healthError = await checkWindowsConnection();
      if (healthError) { setStatus(healthError); return; }
      setStatus('APPROVE THE REQUEST IN STRONGROOM ON YOUR PC…');
      const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_REQUEST_APPROVAL' });
      setStatus(result?.ok ? 'CONNECTED. Your browser rules are ready.' : result?.error ?? 'Could not connect. Use the code below.');
    } catch { setStatus('Could not contact the extension. Reload it in Chrome.'); }
    finally { setBusy(false); }
  };
  const pair = async () => {
    if (!/^\d{6}$/.test(code)) { setStatus('Enter the six-digit code from the Windows app.'); return; }
    setBusy(true); setStatus('CONNECTING ON THIS PC…');
    try {
      const healthError = await checkWindowsConnection();
      if (healthError) { setStatus(healthError); return; }
      const result = await chrome.runtime.sendMessage({ type: 'STRONGROOM_PAIR', code });
      setStatus(result?.ok ? 'CONNECTED. Waiting for the Windows app’s study settings…' : result?.error ?? 'Could not connect. Keep the Windows app open.');
    } catch { setStatus('Could not contact the extension. Reload it in Chrome and try again.'); }
    finally { setBusy(false); }
  };
  return <main className="main-content extension-connect"><div className="screen-index"><span>01 / BROWSER CONNECTION</span><span className="serial">CHROME EXTENSION</span></div><Plate><div className="eyebrow">PAIR WITH YOUR WINDOWS APP</div><h1>MAKE THE<br />SEAL TRAVEL.</h1><p className="setup-copy">Open Strongroom on your PC, then connect. Approve the request in the Windows app once; Chrome reconnects automatically afterward.</p><button className="primary-button" disabled={busy || connected} onClick={() => void approve()}>{connected ? 'CONNECTED' : 'CONNECT TO WINDOWS APP'}</button><p role="status" className="microcopy">{connected ? 'LOCAL CONNECTION ACTIVE' : status || 'Your settings stay on this PC.'}</p><div className="section-heading settings-heading"><span>IF APPROVAL DOES NOT WORK</span></div><label className="field-label" htmlFor="extension-code">WINDOWS APP CODE</label><div className="extension-connect-actions"><input id="extension-code" className="instrument-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={event => { if (event.key === 'Enter') void pair(); }} /><button className="secondary-button" disabled={busy} onClick={() => void pair()}>CONNECT WITH CODE</button></div></Plate><button className="text-button" onClick={onStandalone}>USE THE EXTENSION WITHOUT THE WINDOWS APP</button></main>;
}

function Commissioning({ state, dispatch, reducedMotion }: { state: AppState; dispatch: Dispatch; reducedMotion: boolean }) {
  const [step, setStep] = useState(0);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const next = async () => {
    if (step < 3) { setStep(step + 1); return; }
    if (code.trim().length < 6) { setError('Use at least 6 characters for your emergency code.'); return; }
    setBusy(true);
    try { const hash = await hashCode(code.trim()); dispatch({ type: 'commission', hash }); }
    catch { setError('Could not save the code on this device.'); setBusy(false); }
  };
  return <main className="main-content commissioning"><div className="step-track"><span>COMMISSIONING</span><span>{pad(step + 1)} / 04</span></div><div className="step-bars">{[0, 1, 2, 3].map(i => <span key={i} className={i <= step ? 'lit' : ''} />)}</div>
    {step === 0 && <Plate className="commission-hero"><div className="power-led"><span className="led led-on" /> POWER ON</div><div className="vault-emblem"><LockKeyhole size={52} strokeWidth={1.25} /></div><SegmentDisplay value="00:00" label="READY / STANDBY" reducedMotion={reducedMotion} /><h1>MAKE TIME<br />UNTOUCHABLE.</h1><p>Set the dial. Load a subject. Seal the door. The world can wait.</p></Plate>}
    {step === 1 && <Plate><div className="eyebrow">STEP 01 · CARTRIDGES</div><h1>WHAT ARE YOU<br />STUDYING?</h1><p className="setup-copy">Choose a subject for your first seal. You can edit these later.</p><div className="cartridge-stack">{state.subjects.map(subject => <Cartridge key={subject.id} subject={subject} active={state.selectedSubjectId === subject.id} onClick={() => dispatch({ type: 'subject', id: subject.id })} />)}</div></Plate>}
    {step === 2 && <Plate><div className="eyebrow">STEP 02 · TARGETS</div><h1>WHAT STAYS<br />OUTSIDE?</h1><p className="setup-copy">Select websites and feeds to close during a seal. Load the browser extension to enforce these rules.</p><ToggleRack categories={state.categories} onChange={value => dispatch({ type: 'categories', value })} compact /></Plate>}
    {step === 3 && <Plate><div className="eyebrow">STEP 03 · MECHANISM</div><h1>CHOOSE YOUR<br />LOCK.</h1><p className="setup-copy">Set your default strictness and a local emergency code.</p><FrictionSwitch value={state.strictness} onChange={value => dispatch({ type: 'strictness', value })} /><label className="field-label" htmlFor="setup-code">EMERGENCY CODE · 6+ CHARACTERS</label><input id="setup-code" className="instrument-input" type="password" value={code} onChange={event => { setCode(event.target.value); setError(''); }} autoComplete="new-password" placeholder="Enter code" /><p className="microcopy">The code is hashed and stored on this PC. It does not verify a parent's identity.</p>{error && <p className="field-error" role="alert">{error}</p>}</Plate>}
    <div className="setup-actions">{step > 0 && <button className="text-button" onClick={() => setStep(step - 1)}><ArrowLeft size={16} /> BACK</button>}<button className="primary-button" onClick={() => void next()} disabled={busy}>{step === 3 ? 'OPEN THE PANEL' : 'CONTINUE'} <ChevronRight size={17} /></button></div>
  </main>;
}

function Panel({ state, subject, todayMinutes, browserMinutes, lastResult, dispatch, onSubjects, onBrowser, onApps, onSeal, reducedMotion, extensionReady }: { state: AppState; subject: Subject; todayMinutes: number; browserMinutes: number; lastResult: 'COMPLETE' | 'BROKEN' | null; dispatch: Dispatch; onSubjects: () => void; onBrowser: () => void; onApps: () => void; onSeal: () => void; reducedMotion: boolean; extensionReady: boolean }) {
  const [rackOpen, setRackOpen] = useState(false);
  return <div className="panel-screen">
    <div className="screen-index"><span>01 / MAIN PANEL</span><span className="serial">INSTRUMENT READY</span></div>
    <Plate className="status-plate"><div className="status-top"><div className="status-word"><span className="led led-on" /> OPEN</div><span className="tiny-serial">STUDY LOCKDOWN / V1</span></div><SegmentDisplay value={`${pad(Math.floor(todayMinutes / 60))}:${pad(todayMinutes % 60)}`} label="TODAY'S FOCUS / H:MM" reducedMotion={reducedMotion} /><LEDStrip active={lastResult === 'COMPLETE' ? ['Complete'] : lastResult === 'BROKEN' ? ['Break logged'] : ['Armed']} /></Plate>
    <div className="dashboard-stats"><div><span>FOCUS TODAY</span><strong>{todayMinutes} <small>MIN</small></strong></div><div><span>SEALS COMPLETED</span><strong>{state.receipts.filter(r => r.outcome === 'COMPLETE').length}</strong></div><div><span>BROWSER SAMPLED</span><strong>{browserMinutes} <small>MIN</small></strong></div><div><span>WEB TARGETS</span><strong>{activeIds(state.categories).length}</strong></div></div>
    {lastResult && <div className={`result-note ${lastResult === 'COMPLETE' ? 'result-ok' : ''}`}>{lastResult === 'COMPLETE' ? 'Seal complete. Receipt added to logbook.' : 'Seal broken. Logged. Ready when you are.'}</div>}
    <Plate className="control-plate"><div className="section-heading"><span>LOADED CARTRIDGE</span><span className="hint">01 ACTIVE</span></div><Cartridge subject={subject} active onClick={onSubjects} /><TimeDial value={state.durationMin} onChange={value => dispatch({ type: 'duration', value })} haptics={state.haptics} soundEnabled={state.sound} /><FrictionSwitch value={state.strictness} onChange={value => dispatch({ type: 'strictness', value })} /></Plate>
    <Plate className="block-plate"><button className="rack-summary" aria-expanded={rackOpen} onClick={() => setRackOpen(!rackOpen)}><span><span className="section-heading">BROWSER GUARD</span><strong>{state.categories.filter(c => c.enabled).length} categories · {activeIds(state.categories).length} targets armed</strong></span>{rackOpen ? <ChevronDownIcon /> : <ChevronRight size={20} />}</button>{rackOpen && <ToggleRack categories={state.categories} onChange={value => dispatch({ type: 'categories', value })} compact />}<button className="text-button" onClick={onBrowser}>OPEN BROWSER CONTROLS <ChevronRight size={14} /></button><p className="microcopy">{extensionReady ? 'Rules activate in Chrome while this panel is sealed.' : 'Install the extension to make browser blocking active.'}</p></Plate>
    <Plate className="app-plate"><div className="section-heading"><span>WINDOWS APP GUARD</span><span className="hint">{state.blockedApps.filter(app => app.enabled).length} ARMED</span></div><p className="microcopy">Selected applications close when a seal starts or when reopened during it.</p><button className="text-button" onClick={onApps}>SELECT APPLICATIONS <ChevronRight size={14} /></button></Plate>
    <Plate className="seal-plate"><SealControl onSeal={onSeal} reducedMotion={reducedMotion} /></Plate>
  </div>;
}

function ChevronDownIcon() { return <span className="chevron-down">⌄</span>; }

function Sealed({ state, subject, remaining, passRemaining, idleSeconds, reducedMotion, onBreak }: { state: AppState; subject: Subject; remaining: number; passRemaining: number; idleSeconds: number | null; reducedMotion: boolean; onBreak: () => void }) {
  const session = state.session!;
  return <div className="sealed-screen"><div className="screen-index"><span>02 / LOCKDOWN</span><span className="serial">MECHANISM ENGAGED</span></div>
    <Plate className="sealed-hero"><div className="sealed-topline"><span className="signal-led" /> {session.status === 'PASS_ACTIVE' ? 'PASS ACTIVE' : 'SEALED'} <span>LOCK {session.strictness}</span></div>
      <div className="bolt-graphic" aria-hidden="true"><span className="bolt-track" /><span className="bolt-body" /><span className="bolt-pin" /></div>
      <SegmentDisplay value={formatClock(remaining)} label="TIME REMAINING / MM:SS" blink reducedMotion={reducedMotion} />
      <p className="sealed-copy">{session.status === 'PASS_ACTIVE' ? `Temporary pass. Door relocks in ${formatClock(passRemaining)}.` : 'The door is locked. Your focus is behind it.'}</p>
      {idleSeconds !== null && <p className={`activity-readout ${idleSeconds >= 90 ? 'paused' : ''}`} role="status">{idleSeconds >= 90 ? 'NO PC ACTIVITY · PUBLIC SCORE PAUSED' : `ACTIVITY OBSERVED · ${Math.floor(session.verifiedMin)} VERIFIED MIN`}</p>}
      <div className="timer-announcement" aria-live="polite">{Math.ceil(remaining / 60)} minutes remaining</div>
      <LEDStrip active={session.status === 'PASS_ACTIVE' ? ['Armed', 'Sealed', 'Pass active'] : ['Armed', 'Sealed']} />
    </Plate>
    <Plate><div className="section-heading"><span>CURRENT CARTRIDGE</span><span className="hint">PINNED</span></div><Cartridge subject={subject} active /><div className="session-details"><span>STARTED</span><strong>{new Date(session.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong><span>ENDS</span><strong>{new Date(session.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong></div></Plate>
    <button className="quiet-break" onClick={onBreak}><ShieldAlert size={15} /> BREAK SEAL / EMERGENCY</button>
  </div>;
}

function Intercept({ subject, target, onBack, onPass, onBreak }: { subject: Subject; target: string; onBack: () => void; onPass: () => void; onBreak: () => void }) {
  const [quizOpen, setQuizOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [feedback, setFeedback] = useState('');
  const questions = useMemo(() => subject.cards.slice(0, 3).map((card, i) => ({ card, options: [card.back, subject.cards[(i + 4) % subject.cards.length].back, subject.cards[(i + 8) % subject.cards.length].back].sort((a, b) => a.localeCompare(b)) })), [subject]);
  const answer = (choice: string) => {
    if (choice !== questions[index].card.back) { setFeedback('Not quite. Try the same card again.'); return; }
    setFeedback('Correct.');
    if (index === 2) { window.setTimeout(onPass, 280); return; }
    window.setTimeout(() => { setIndex(index + 1); setFeedback(''); }, 280);
  };
  return <div className="intercept-screen"><div className="screen-index"><span>03 / INTERCEPT</span><span className="serial">TARGET: {target.toUpperCase()}</span></div><Plate className="intercept-plate"><div className="intercept-icon"><LockKeyhole size={44} strokeWidth={1.4} /></div><div className="signal-eyebrow">ACCESS DENIED</div><h1>DOOR<br />LOCKED.</h1><p>{target} was closed. It will stay closed until this seal opens or a pass is active.</p><div className="intercept-rule" />
    {!quizOpen ? <div className="intercept-actions"><button className="primary-button" onClick={onBack}><ArrowLeft size={17} /> BACK TO STUDY</button><button className="secondary-button" disabled={questions.length < 3} onClick={() => setQuizOpen(true)}><CircleHelp size={16} /> PICK THE LOCK · 3 CARDS</button><button className="text-button" onClick={onBreak}>BREAK SEAL</button></div> : <div className="quiz-panel"><div className="section-heading"><span>LOCK PICK / {pad(index + 1)} OF 03</span><span className="hint">{subject.name.toUpperCase()}</span></div><p className="quiz-question">{questions[index].card.front}</p><div className="quiz-options">{questions[index].options.map(option => <button key={option} onClick={() => answer(option)}>{option}</button>)}</div><p className="quiz-feedback" role="status">{feedback || 'Answer all three to earn a five-minute pass.'}</p><button className="text-button" onClick={() => setQuizOpen(false)}>CANCEL LOCK PICK</button></div>}
  </Plate></div>;
}

function BreakPanel({ state, now, onClose, onBreak }: { state: AppState; now: number; onClose: () => void; onBreak: (reason: string) => void }) {
  const [startedAt] = useState(Date.now());
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [emergency, setEmergency] = useState(state.session?.strictness === 'VAULT');
  const [error, setError] = useState('');
  const [holdProgress, setHoldProgress] = useState(0);
  const holdStart = useRef<number | null>(null);
  const holdFrame = useRef<number | null>(null);
  const mode = state.session?.strictness ?? 'LATCH';
  const waitLeft = Math.max(0, 10 - Math.floor((now - startedAt) / 1000));
  const cooldownLeft = state.lastBreakAt ? Math.max(0, 300 - Math.floor((now - state.lastBreakAt) / 1000)) : 0;
  const stopHold = () => { holdStart.current = null; if (holdFrame.current !== null) cancelAnimationFrame(holdFrame.current); holdFrame.current = null; setHoldProgress(0); };
  useEffect(() => () => { if (holdFrame.current !== null) cancelAnimationFrame(holdFrame.current); }, []);
  const advanceHold = (time: number) => {
    if (holdStart.current === null) return;
    const progress = Math.min(1, (time - holdStart.current) / 60000);
    setHoldProgress(progress);
    if (progress >= 1) { holdStart.current = null; onBreak(reason.trim()); return; }
    holdFrame.current = requestAnimationFrame(advanceHold);
  };
  const beginHold = () => { if (!reason.trim() || cooldownLeft > 0) return; holdStart.current = performance.now(); holdFrame.current = requestAnimationFrame(advanceHold); };
  const emergencyRelease = async () => {
    if (!code.trim()) { setError('Enter the emergency code.'); return; }
    if (await hashCode(code.trim()) === state.emergencyCodeHash) onBreak('Emergency release');
    else setError('Code not recognized.');
  };
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="break-modal" role="dialog" aria-modal="true" aria-labelledby="break-title"><div className="modal-top"><span>MANUAL OVERRIDE</span><button aria-label="Close" onClick={onClose}><X size={19} /></button></div><h2 id="break-title">BREAK THE SEAL?</h2><p>This ends the current study session. The event will be logged locally.</p>
    {!emergency && mode === 'LATCH' && <div className="override-body"><div className="override-count">{pad(waitLeft)}</div><span className="field-label">SECONDS TO RELEASE</span><button className="signal-button" disabled={waitLeft > 0} onClick={() => onBreak('Manual release')}>BREAK SEAL</button></div>}
    {!emergency && mode === 'DEADBOLT' && <div className="override-body"><label className="field-label" htmlFor="break-reason">REASON FOR RELEASE</label><textarea id="break-reason" className="instrument-input" value={reason} onChange={event => setReason(event.target.value)} placeholder="What changed?" maxLength={200} /><p className="microcopy">Hold for 60 seconds. A five-minute cooldown follows a broken seal.</p>{cooldownLeft > 0 && <p className="field-error">COOLDOWN: {formatClock(cooldownLeft)}</p>}<button className="signal-button hold-long" disabled={!reason.trim() || cooldownLeft > 0} onPointerDown={beginHold} onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold} onKeyDown={event => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); beginHold(); } }} onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); stopHold(); } }} style={{ '--hold-progress': `${holdProgress * 100}%` } as React.CSSProperties}>HOLD TO BREAK · {Math.floor(holdProgress * 60)} / 60 SEC</button></div>}
    {emergency && <div className="override-body"><label className="field-label" htmlFor="emergency-code">EMERGENCY CODE</label><input id="emergency-code" className="instrument-input" type="password" value={code} onChange={event => { setCode(event.target.value); setError(''); }} placeholder="Enter code" /><button className="signal-button" onClick={() => void emergencyRelease()}>RELEASE THE SEAL</button>{error && <p className="field-error" role="alert">{error}</p>}<p className="microcopy">The emergency code is the available release method. Camera identity verification is not enabled.</p></div>}
    {mode !== 'VAULT' && <button className="text-button emergency-link" onClick={() => { setEmergency(!emergency); setError(''); }}>{emergency ? 'USE STANDARD RELEASE' : 'USE EMERGENCY CODE'}</button>}
  </div></div>;
}

function Logbook({ state, stats, distractionStats, now }: { state: AppState; stats: BrowserStats; distractionStats: DistractionStats; now: number }) {
  const week = Array.from({ length: 7 }, (_, i) => { const date = new Date(now); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - (6 - i)); const key = dayKey(date.getTime()); return { label: date.toLocaleDateString([], { weekday: 'short' }).slice(0, 2).toUpperCase(), minutes: state.receipts.filter(r => dayKey(r.endedAt) === key).reduce((sum, r) => sum + r.focusedMin, 0), key }; });
  const weekly = week.reduce((sum, day) => sum + day.minutes, 0);
  const completed = state.receipts.filter(r => r.outcome === 'COMPLETE');
  const verifiedMinutes = completed.reduce((sum, receipt) => sum + (receipt.verifiedMin || 0), 0);
  const currentRank = rankForMinutes(verifiedMinutes);
  const nextRank = ranks.find(rank => rank.minutes > verifiedMinutes);
  const broken = state.receipts.filter(r => r.outcome === 'BROKEN');
  const totalPicks = state.receipts.reduce((sum, r) => sum + r.lockPicks, 0);
  const browserWeek = week.map(day => ({ ...day, browserMinutes: Object.values(stats.byDay[day.key] ?? {}).reduce((sum, minutes) => sum + minutes, 0) }));
  const totalBrowser = browserWeek.reduce((sum, day) => sum + day.browserMinutes, 0);
  const topDomains = Object.entries(browserWeek.reduce<Record<string, number>>((all, day) => {
    for (const [domain, minutes] of Object.entries(stats.byDay[day.key] ?? {})) all[domain] = (all[domain] ?? 0) + minutes;
    return all;
  }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);
  let uptime = 0;
  const completeDates = new Set(completed.map(r => dayKey(r.endedAt)));
  const cursor = new Date(now); cursor.setHours(0, 0, 0, 0);
  if (!completeDates.has(dayKey(cursor.getTime()))) cursor.setDate(cursor.getDate() - 1);
  while (completeDates.has(dayKey(cursor.getTime()))) { uptime++; cursor.setDate(cursor.getDate() - 1); }
  return <div className="log-screen"><div className="screen-index"><span>04 / ANALYTICS</span><span className="serial">WEEKLY READOUT</span></div><Analytics state={state} browser={stats} desktop={distractionStats} now={now} /><Plate className="focus-insights"><div className="section-heading"><span>THIS WEEK</span><span className="hint">LAST 7 DAYS</span></div><SegmentDisplay value={`${pad(Math.floor(weekly / 60))}:${pad(weekly % 60)}`} label="TOTAL FOCUS / H:MM" compact /><div className="log-totals"><div><strong>{state.receipts.length}</strong><span>SESSIONS</span></div><div><strong>{completed.length}</strong><span>COMPLETE</span></div><div><strong>{totalPicks}</strong><span>LOCKS PICKED</span></div><div><strong>{broken.length}</strong><span>BROKEN</span></div></div><div className="bar-strip" aria-label="Focus time by day">{week.map(day => <div key={day.key} className="bar-day" aria-label={`${day.label}: ${day.minutes} minutes`}><span className="bar-shaft"><i style={{ height: `${Math.max(day.minutes ? 8 : 0, Math.min(100, day.minutes / Math.max(60, ...week.map(d => d.minutes)) * 100))}%` }} /></span><small>{day.label}</small></div>)}</div></Plate><Plate className="rank-plate"><div className="section-heading"><span>FOCUS RANK</span><span className="hint">ACTIVE PC TIME</span></div><div className={`rank-current rank-${currentRank.name.toLowerCase()}`}>{currentRank.name.toUpperCase()} <span>{Math.floor(verifiedMinutes / 60)}H {verifiedMinutes % 60}M</span></div><div className="rank-ladder">{ranks.map(rank => <span key={rank.name} className={verifiedMinutes >= rank.minutes ? 'reached' : ''} title={`${rank.minutes / 60} hours`}>{rank.name}</span>)}</div><p className="microcopy">{nextRank ? `${Math.ceil((nextRank.minutes - verifiedMinutes) / 60)} more verified hours to ${nextRank.name}.` : 'Top rank reached.'} Only completed seals with PC activity add to this score.</p></Plate><Plate className="uptime-plate"><div className="section-heading"><span>UPTIME</span><span className="hint">COMPLETED SEALS</span></div><div className="uptime-value">{pad(uptime)} <span>DAYS</span></div><p>Every completed seal counts. If your uptime resets, recovery starts with the next one.</p></Plate><Plate className="browser-insights"><div className="section-heading"><span>BROWSER ACTIVITY</span><span className="hint">LOCAL SAMPLE</span></div><div className="uptime-value">{totalBrowser} <span>MIN</span></div><p>Approximate active-tab time across the last seven days. No page titles or URLs are saved.</p><div className="site-bars">{topDomains.map(([domain, minutes]) => <div key={domain}><div className="site-bar-label"><strong>{domain}</strong><span>{minutes} MIN</span></div><span className="site-bar-track"><i style={{ width: `${Math.max(4, minutes / Math.max(1, topDomains[0][1]) * 100)}%` }} /></span></div>)}</div></Plate><div className="section-heading receipt-heading"><span>PRINTED RECEIPTS</span><span className="hint">{state.receipts.length} ENTRIES</span></div><div className="receipt-grid">{state.receipts.length ? state.receipts.map(receipt => <Receipt key={receipt.id} data={receipt} animate={false} />) : <div className="empty-state">No receipts yet. Your first completed seal will print here.</div>}</div></div>;
}

function Subjects({ state, dispatch, onBack }: { state: AppState; dispatch: Dispatch; onBack: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [notes, setNotes] = useState('');
  const [drafts, setDrafts] = useState<Flashcard[]>([]);
  const [aiStatus, setAiStatus] = useState('CHECKING LOCAL MODEL');
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiProgress, setAiProgress] = useState(0);
  const selected = state.subjects.find(s => s.id === editing);
  useEffect(() => { void localAIAvailability().then(value => { setAiAvailable(value !== 'unavailable'); setAiStatus(value === 'unavailable' ? 'UNAVAILABLE ON THIS BROWSER / PC' : value === 'available' ? 'READY ON THIS DEVICE' : 'MODEL DOWNLOAD NEEDED'); }); }, []);
  const updateSubjects = (subjects: Subject[]) => dispatch({ type: 'subjects', value: subjects });
  const addSubject = () => { if (!name.trim()) return; const id = crypto.randomUUID(); updateSubjects([...state.subjects, { id, name: name.trim(), color: '#DDA778', cards: [] }]); setName(''); setEditing(id); };
  const addCard = () => { if (!selected || !front.trim() || !back.trim()) return; const card: Flashcard = { id: crypto.randomUUID(), front: front.trim(), back: back.trim() }; updateSubjects(state.subjects.map(s => s.id === selected.id ? { ...s, cards: [...s.cards, card] } : s)); setFront(''); setBack(''); };
  const editCard = (card: Flashcard) => { if (!selected) return; const nextFront = window.prompt('Question', card.front); if (nextFront === null) return; const nextBack = window.prompt('Answer', card.back); if (nextBack === null) return; updateSubjects(state.subjects.map(s => s.id === selected.id ? { ...s, cards: s.cards.map(c => c.id === card.id ? { ...c, front: nextFront.trim(), back: nextBack.trim() } : c) } : s)); };
  const generate = async () => {
    if (!selected || notes.trim().length < 30) { setAiStatus('ADD AT LEAST 30 CHARACTERS OF ENGLISH NOTES'); return; }
    setAiBusy(true); setAiProgress(0); setAiStatus('GENERATING ON THIS DEVICE');
    try { setDrafts(await generateFlashcards(selected.name, notes.trim(), setAiProgress)); setAiStatus('REVIEW CARDS BEFORE SAVING'); }
    catch (error) { setAiStatus(error instanceof Error ? error.message : 'LOCAL AI COULD NOT COMPLETE THE REQUEST'); }
    finally { setAiBusy(false); }
  };
  const saveDrafts = () => {
    if (!selected || !drafts.length) return;
    updateSubjects(state.subjects.map(s => s.id === selected.id ? { ...s, cards: [...s.cards, ...drafts] } : s));
    setDrafts([]); setNotes(''); setAiStatus('CARDS ADDED TO DECK');
  };
  return <div className="subjects-screen"><div className="screen-index"><span>05 / CARTRIDGES</span><button className="text-button" onClick={onBack}><ArrowLeft size={15} /> PANEL</button></div><Plate className="subject-library"><div className="eyebrow">SUBJECT LIBRARY</div><h1>LOAD YOUR<br />WORK.</h1><p className="setup-copy">Six study subjects. SST includes History, Civics, Geography, and Economics.</p><div className="cartridge-stack">{state.subjects.map(subject => <Cartridge key={subject.id} subject={subject} active={state.selectedSubjectId === subject.id} onClick={() => { dispatch({ type: 'subject', id: subject.id }); setEditing(subject.id); setDrafts([]); setNotes(''); }} />)}</div><div className="add-row"><input className="instrument-input" aria-label="New subject name" placeholder="New subject" value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') addSubject(); }} /><button className="square-button" aria-label="Add subject" onClick={addSubject}><Plus size={20} /></button></div></Plate>
    {selected && <Plate className="deck-plate"><div className="section-heading"><span>{selected.name.toUpperCase()} / DECK</span><span className="hint">{selected.cards.length} CARDS</span></div><label className="field-label" htmlFor="subject-name">SUBJECT LABEL</label><input id="subject-name" className="instrument-input" value={selected.name} onChange={event => updateSubjects(state.subjects.map(s => s.id === selected.id ? { ...s, name: event.target.value } : s))} /><div className="card-list">{selected.cards.map((card, i) => <button className="flashcard-row" key={card.id} onClick={() => editCard(card)}><span>{pad(i + 1)}</span><strong>{card.front}</strong><ChevronRight size={15} /></button>)}</div><div className="flashcard-add"><input className="instrument-input" placeholder="Question / front" aria-label="New flashcard question" value={front} onChange={event => setFront(event.target.value)} /><input className="instrument-input" placeholder="Answer / back" aria-label="New flashcard answer" value={back} onChange={event => setBack(event.target.value)} /><button className="secondary-button" onClick={addCard}><Plus size={16} /> ADD CARD</button></div></Plate>}
    {selected && <Plate className="ai-plate"><div className="section-heading"><span>LOCAL AI / CARD MAKER</span><span className="hint">{aiBusy ? `${aiProgress}% MODEL` : 'OPTIONAL'}</span></div><h2>TURN NOTES<br />INTO QUESTIONS.</h2><p className="setup-copy">Paste your English notes. Chrome's on-device model makes draft flashcards. Review every answer before saving.</p><textarea className="instrument-input ai-notes" aria-label="Study notes for AI cards" placeholder="Paste a paragraph of study notes here..." value={notes} onChange={event => setNotes(event.target.value)} maxLength={4000} /><div className="ai-actions"><span role="status">{aiStatus}</span><button className="primary-button" disabled={aiBusy || !selected || !aiAvailable} onClick={() => void generate()}>{aiBusy ? 'WORKING…' : 'GENERATE DRAFT CARDS'}</button></div><p className="microcopy">The first use may download Chrome's model. Notes are processed locally; this app sends them to no server. The browser model currently supports English input.</p>{drafts.length > 0 && <div className="ai-drafts"><div className="section-heading"><span>REVIEW DRAFTS</span><span className="hint">{drafts.length} CARDS</span></div>{drafts.map((card, index) => <div className="ai-draft" key={card.id}><input className="instrument-input" aria-label={`Draft ${index + 1} question`} value={card.front} onChange={event => setDrafts(drafts.map(item => item.id === card.id ? { ...item, front: event.target.value } : item))} /><input className="instrument-input" aria-label={`Draft ${index + 1} answer`} value={card.back} onChange={event => setDrafts(drafts.map(item => item.id === card.id ? { ...item, back: event.target.value } : item))} /><button className="text-button" onClick={() => setDrafts(drafts.filter(item => item.id !== card.id))}>REMOVE</button></div>)}<button className="secondary-button full" onClick={saveDrafts}>SAVE REVIEWED CARDS</button></div>}</Plate>}
  </div>;
}

function CameraCheck() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const stop = () => { stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; setOpen(false); };
  useEffect(() => () => { stream.current?.getTracks().forEach(track => track.stop()); }, []);
  const start = async () => {
    setError('');
    try { const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false }); stream.current = media; setOpen(true); window.setTimeout(() => { if (video.current) video.current.srcObject = media; }, 0); }
    catch { setError('Camera unavailable or permission denied.'); }
  };
  return <div className="camera-check"><div className="section-heading"><span>PARENT CAMERA / BETA</span><span className="hint">LOCAL PREVIEW</span></div><p className="microcopy">Check a regular camera locally. Face matching and parent identity verification are not active yet.</p>{open && <video ref={video} autoPlay muted playsInline className="camera-preview" aria-label="Local camera preview" />}{error && <p className="field-error" role="alert">{error}</p>}<button className="secondary-button" onClick={() => { if (open) stop(); else void start(); }}><Camera size={16} /> {open ? 'STOP CAMERA' : 'CHECK CAMERA'}</button></div>;
}

function CloudSettings({ config, status, onChange }: { config: CloudConfig; status: string; onChange: (value: CloudConfig) => void }) {
  const [url, setUrl] = useState(config.url);
  const [key, setKey] = useState(config.deviceKey);
  const [error, setError] = useState('');
  const connect = () => {
    const clean = cleanCloudUrl(url);
    if (!clean) { setError('Enter the HTTPS address of your STRONGROOM website.'); return; }
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(key.trim())) { setError('Paste the device key generated on your website profile.'); return; }
    setError(''); onChange({ url: clean, deviceKey: key.trim(), enabled: true });
  };
  return <Plate className="cloud-settings"><div className="eyebrow">OPTIONAL CLOUD PROFILE</div><h2>STUDY FROM ANYWHERE.</h2><p className="microcopy">Connect only if you want your completed, activity-checked focus totals online. App names, websites, flashcards, and camera data stay on this PC.</p><label className="field-label" htmlFor="cloud-url">WEBSITE ADDRESS</label><input id="cloud-url" className="instrument-input" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://...workers.dev" /><label className="field-label" htmlFor="cloud-key">PRIVATE DEVICE KEY</label><input id="cloud-key" className="instrument-input" type="password" autoComplete="off" value={key} onChange={event => setKey(event.target.value)} placeholder="Generate a key in the website’s Connect screen" /><div className="cloud-actions"><button className="primary-button" onClick={connect}>{config.enabled ? 'SAVE & SYNC' : 'CONNECT PROFILE'}</button><button className="secondary-button" onClick={() => { const target = cleanCloudUrl(url); if (target) window.open(target, '_blank', 'noopener'); else setError('Enter a valid HTTPS website address first.'); }}>OPEN WEBSITE</button>{config.enabled && <button className="text-button" onClick={() => onChange({ ...config, enabled: false })}>TURN OFF SYNC</button>}</div><p role="status" className="microcopy">{error || status || (config.enabled ? 'Connected locally.' : 'Cloud sync is off.')}</p></Plate>;
}

function Settings({ state, dispatch, fullscreen, desktopPreferences, cloudConfig, cloudStatus, onCloudChange, onFullscreen, onReset }: { state: AppState; dispatch: Dispatch; fullscreen: boolean; desktopPreferences: DesktopPreferences; cloudConfig: CloudConfig; cloudStatus: string; onCloudChange: (value: CloudConfig) => void; onFullscreen: () => void; onReset: () => void }) {
  const [calibration, setCalibration] = useState(false);
  const [rackOpen, setRackOpen] = useState(false);
  const faceplates: { name: string; id: FaceplateChoice }[] = [{ name: 'Graphite', id: 'graphite' }, { name: 'Brass', id: 'brass' }, { name: 'Carbon', id: 'carbon' }, { name: 'Signal Orange', id: 'signal' }];
  return <div className="settings-screen"><div className="screen-index"><span>06 / CALIBRATION</span><span className="serial">DEVICE SETTINGS</span></div><Plate><div className="eyebrow">PERSONAL INSTRUMENT</div><h1>SETTINGS.</h1><div className="section-heading settings-heading"><span>FACEPLATE / APPEARANCE</span></div><div className="choice-row" role="group" aria-label="Theme">{(['dark', 'light', 'auto'] as ThemeChoice[]).map(choice => <button key={choice} className={state.theme === choice ? 'selected' : ''} aria-pressed={state.theme === choice} onClick={() => dispatch({ type: 'theme', value: choice })}>{choice.toUpperCase()}</button>)}</div>{isDesktop && <div className="setting-row"><span><strong>FULLSCREEN MODE</strong><small>F11 toggles · Escape exits</small></span><button className={`toggle-switch ${fullscreen ? 'on' : ''}`} role="switch" aria-checked={fullscreen} aria-label="Fullscreen mode" onClick={onFullscreen}><span /></button></div>}<div className="setting-row"><span><strong>SOUND EFFECTS</strong><small>Mechanical cues · off by default</small></span><button className={`toggle-switch ${state.sound ? 'on' : ''}`} role="switch" aria-checked={state.sound} aria-label="Sound effects" onClick={() => { dispatch({ type: 'flag', key: 'sound', value: !state.sound }); if (!state.sound) sound('tick', true); }}><span /></button></div><div className="setting-row"><span><strong>HAPTIC DETENTS</strong><small>Vibration when supported</small></span><button className={`toggle-switch ${state.haptics ? 'on' : ''}`} role="switch" aria-checked={state.haptics} aria-label="Haptics" onClick={() => dispatch({ type: 'flag', key: 'haptics', value: !state.haptics })}><span /></button></div><div className="setting-row"><span><strong>REDUCED MOTION</strong><small>Also respects device preference</small></span><button className={`toggle-switch ${state.reducedMotion ? 'on' : ''}`} role="switch" aria-checked={state.reducedMotion} aria-label="Reduced motion" onClick={() => dispatch({ type: 'flag', key: 'reducedMotion', value: !state.reducedMotion })}><span /></button></div></Plate>
    {isDesktop && <Plate><div className="section-heading"><span>BACKGROUND MONITORING</span><span className="hint">LOCAL / WINDOWS</span></div><p className="microcopy">Strongroom samples the foreground app every 30 seconds while you are active. It stores only known distraction app names or apps you selected to block. Chrome site totals come from the extension.</p><div className="setting-row"><span><strong>START WITH WINDOWS</strong><small>Requires your choice · editable any time</small></span><button className={`toggle-switch ${desktopPreferences.startupEnabled ? 'on' : ''}`} role="switch" aria-checked={desktopPreferences.startupEnabled} aria-label="Start with Windows" onClick={() => desktopHost()?.setStartupEnabled(!desktopPreferences.startupEnabled)}><span /></button></div><div className="setting-row"><span><strong>KEEP RUNNING IN THE TRAY</strong><small>Closing the window keeps the guard and local activity monitor active</small></span><button className={`toggle-switch ${desktopPreferences.backgroundOnClose ? 'on' : ''}`} role="switch" aria-checked={desktopPreferences.backgroundOnClose} aria-label="Keep running in the tray" onClick={() => desktopHost()?.setBackgroundOnClose(!desktopPreferences.backgroundOnClose)}><span /></button></div><p className="microcopy">Open Strongroom from the tray icon. Exit it from the tray menu when no seal is active. Windows can still stop any user application.</p></Plate>}
    <Plate><FrictionSwitch value={state.strictness} onChange={value => dispatch({ type: 'strictness', value })} /><div className="setting-row"><span><strong>WEEKLY CALIBRATION</strong><small>Review your targets every Sunday</small></span><button className={`toggle-switch ${state.weeklyCalibration ? 'on' : ''}`} role="switch" aria-checked={state.weeklyCalibration} aria-label="Weekly calibration" onClick={() => dispatch({ type: 'flag', key: 'weeklyCalibration', value: !state.weeklyCalibration })}><span /></button></div><button className="secondary-button full" onClick={() => setCalibration(!calibration)}><RotateCcw size={16} /> RUN CALIBRATION NOW</button>{calibration && <div className="calibration-panel"><strong>30-SECOND CHECK</strong><p>Are the right targets armed? Is your lock strict enough for this week?</p><button className="primary-button" onClick={() => { setCalibration(false); setRackOpen(true); }}>REVIEW BLOCKLIST <ChevronRight size={16} /></button></div>}</Plate>
    <Plate><button className="rack-summary" aria-expanded={rackOpen} onClick={() => setRackOpen(!rackOpen)}><span><span className="section-heading">BLOCKLIST EDITOR</span><strong>{activeIds(state.categories).length} targets active</strong></span><ChevronRight size={20} /></button>{rackOpen && <ToggleRack categories={state.categories} onChange={value => dispatch({ type: 'categories', value })} />}</Plate>
    <Plate><div className="section-heading"><span>YOUR LOOK</span><span className="hint">SAVED LOCALLY</span></div><p className="microcopy">Change the metal, light, and spacing. Your study rules stay the same.</p><div className="faceplate-list" role="group" aria-label="Faceplate">{faceplates.map(faceplate => <button className={`faceplate-row ${state.faceplate === faceplate.id ? 'selected' : ''}`} key={faceplate.id} aria-pressed={state.faceplate === faceplate.id} onClick={() => dispatch({ type: 'faceplate', value: faceplate.id })}><span className={`faceplate-swatch ${faceplate.id}`} />{faceplate.name.toUpperCase()}<span>{state.faceplate === faceplate.id ? 'SELECTED' : 'CHOOSE'}</span></button>)}</div><div className="section-heading settings-heading"><span>DISPLAY DENSITY</span></div><div className="choice-row" role="group" aria-label="Display density">{(['comfortable', 'compact'] as const).map(value => <button key={value} className={state.density === value ? 'selected' : ''} aria-pressed={state.density === value} onClick={() => dispatch({ type: 'density', value })}>{value.toUpperCase()}</button>)}</div><div className="section-heading settings-heading"><span>INSTRUMENT LIGHT</span></div><div className="accent-row" role="group" aria-label="Accent color">{accentPresets.map(preset => <button key={preset.name} className={`accent-preset ${state.accent === preset.value ? 'selected' : ''}`} style={{ '--swatch': preset.value } as React.CSSProperties} aria-label={`${preset.name} accent`} aria-pressed={state.accent === preset.value} title={preset.name} onClick={() => dispatch({ type: 'accent', value: preset.value })} />)}<label className="accent-custom">CUSTOM<input type="color" aria-label="Custom accent color" value={state.accent ?? '#FFB020'} onChange={event => dispatch({ type: 'accent', value: event.target.value })} /></label><button className="text-button" onClick={() => dispatch({ type: 'accent', value: null })}>RESET LIGHT</button></div></Plate>
    {isDesktop && <CloudSettings config={cloudConfig} status={cloudStatus} onChange={onCloudChange} />}
    <Plate><CameraCheck /><div className="privacy-note"><LockKeyhole size={16} /><span>Your study data stays on this PC unless you explicitly connect a Cloud Profile. Cloud sync sends activity-checked focus totals only. Closing the EXE stops native app blocking; the emergency code does not prevent removal.</span></div><button className="text-button reset-button" onClick={onReset}>RESET LOCAL STUDY DATA</button></Plate>
  </div>;
}

export default App;
