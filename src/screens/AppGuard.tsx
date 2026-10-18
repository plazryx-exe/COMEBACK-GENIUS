import { useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, FolderOpen, LockKeyhole, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { Plate } from '../components/Hardware';
import { desktopHost } from '../services/desktop';
import type { DesktopAppCandidate, DesktopAppRule, DesktopAppBlockEvent } from '../state/types';

export function AppGuard({ rules, events, onChange }: {
  rules: DesktopAppRule[];
  events: DesktopAppBlockEvent[];
  onChange: (rules: DesktopAppRule[]) => void;
}) {
  const [found, setFound] = useState<DesktopAppCandidate[]>([]);
  const [search, setSearch] = useState('');
  const [scanning, setScanning] = useState(!!desktopHost());
  const [filter, setFilter] = useState<'all' | 'running' | 'installed'>('all');
  const [error, setError] = useState('');
  const desktop = desktopHost();
  const rulesRef = useRef(rules);
  const onChangeRef = useRef(onChange);
  rulesRef.current = rules;
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!desktop) return;
    const unsubscribe = desktop.listen(message => {
      if (message.type === 'apps') { setFound(message.apps); setScanning(false); }
      if (message.type === 'chosen-app') {
        setFound(current => [message.app, ...current.filter(item => item.path.toLowerCase() !== message.app.path.toLowerCase())]);
        onChangeRef.current([...rulesRef.current.filter(item => item.path.toLowerCase() !== message.app.path.toLowerCase()), { name: message.app.name, path: message.app.path, enabled: true, matchMode: 'name' }]);
      }
      if (message.type === 'app-error') setError(message.message);
    });
    desktop.scanApps();
    return unsubscribe;
  }, [desktop]);

  const armed = rules.filter(rule => rule.enabled).length;
  const today = new Date().toDateString();
  const blockedToday = events.filter(event => new Date(event.at).toDateString() === today).length;
  const selected = new Set(rules.map(rule => rule.path.toLowerCase()));
  const list = useMemo(() => found.filter(app => {
    const query = search.trim().toLowerCase();
    return !selected.has(app.path.toLowerCase()) &&
      (filter === 'all' || (filter === 'running' ? app.running : !app.running)) &&
      (!query || `${app.name} ${app.path}`.toLowerCase().includes(query));
  }).slice(0, 80), [found, search, rules, filter]);

  const toggle = (rule: DesktopAppRule) => onChange(rules.map(item => item.path === rule.path ? { ...item, enabled: !item.enabled } : item));
  const add = (app: DesktopAppCandidate) => onChange([...rules, { name: app.name, path: app.path, enabled: true, matchMode: 'name' }]);
  const matchMode = (rule: DesktopAppRule) => onChange(rules.map(item => item.path.toLowerCase() === rule.path.toLowerCase() ? { ...item, matchMode: item.matchMode === 'name' ? 'path' : 'name' } : item));
  const remove = (rule: DesktopAppRule) => onChange(rules.filter(item => item.path !== rule.path));

  return <div className="apps-screen">
    <div className="screen-index"><span>03 / APPLICATION GUARD</span><span className="serial">WINDOWS NATIVE</span></div>
    <Plate className="apps-hero"><div><div className="eyebrow"><AppWindow size={16} /> NATIVE PROCESS CIRCUIT</div><h1>LOCK OUT<br />DISTRACTING APPS.</h1><p>Choose the Windows applications that should close while a study seal is active. The guard checks for reopened apps and closes them again.</p></div><div className="apps-readouts"><div><strong>{armed.toString().padStart(2, '0')}</strong><span>APPS ARMED</span></div><div><strong>{blockedToday.toString().padStart(2, '0')}</strong><span>BLOCKS TODAY</span></div><div className="apps-live"><span className={`led ${desktop ? 'led-ok' : ''}`} />{desktop ? 'WINDOWS GUARD READY' : 'OPEN THE WINDOWS EXE'}</div></div></Plate>
    {!desktop && <Plate><div className="eyebrow">WINDOWS FEATURE</div><p className="setup-copy">Application blocking runs in STRONGROOM.exe. Open the Windows app to scan and select applications.</p></Plate>}
    {desktop && <>
      <Plate className="apps-selected"><div className="section-heading"><span>LOCKED APPLICATIONS</span><span className="hint">{armed} ARMED</span></div><p className="setup-copy">Selected apps close during a seal. Match by app name to cover updates that move the EXE.</p>
        {rules.length ? <div className="apps-list">{rules.map(rule => <div className="app-rule" key={rule.path}><div className="app-row"><span className={`app-row-icon ${rule.enabled ? 'active' : ''}`}><LockKeyhole size={18} /></span><span className="app-row-copy"><strong>{rule.name}</strong><small title={rule.path}>{rule.path}</small></span><button className={`toggle-switch ${rule.enabled ? 'on' : ''}`} role="switch" aria-checked={rule.enabled} aria-label={`${rule.enabled ? 'Disable' : 'Enable'} blocking ${rule.name}`} onClick={() => toggle(rule)}><span /></button><button className="app-remove" aria-label={`Remove ${rule.name}`} onClick={() => remove(rule)}>REMOVE</button></div><div className="app-rule-mode"><span>INCLUDE UPDATED COPIES</span><button className={`toggle-switch ${rule.matchMode === 'name' ? 'on' : ''}`} role="switch" aria-checked={rule.matchMode === 'name'} aria-label={`Include updated copies of ${rule.name}`} onClick={() => matchMode(rule)}><span /></button></div></div>)}</div> : <div className="apps-empty"><ShieldCheck size={23} /><span>No applications selected. Add one from the scan below.</span></div>}
      </Plate>
      <Plate className="apps-catalog"><div className="section-heading"><span>APPLICATION SCAN</span><span className="hint">{scanning ? 'SCANNING THIS PC' : `${found.length} FOUND`}</span></div><div className="apps-tools"><label className="apps-search"><Search size={17} /><input className="instrument-input" aria-label="Search applications" placeholder="Search name or game, e.g. Roblox" value={search} onChange={event => setSearch(event.target.value)} /></label><button className="secondary-button" disabled={scanning} onClick={() => { setScanning(true); setError(''); desktop.scanApps(); }}><RefreshCw size={16} /> {scanning ? 'SCANNING' : 'SCAN MY PC'}</button></div>
        <div className="app-filter-row" role="group" aria-label="Application scan filter">{(['all', 'running', 'installed'] as const).map(value => <button key={value} className={filter === value ? 'selected' : ''} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value.toUpperCase()}</button>)}</div>
        <div className="apps-list apps-candidates">{scanning && !found.length ? <div className="apps-empty">Scanning this PC…</div> : list.length ? list.map(app => <div className="app-row" key={app.path}><span className="app-row-icon"><AppWindow size={18} /></span><span className="app-row-copy"><strong>{app.name}</strong><small title={app.path}>{app.path}</small></span><span className="app-row-source">{app.running ? 'RUNNING' : app.source.toUpperCase()}</span><button className="app-add" onClick={() => add(app)}>+ ADD</button></div>) : <div className="apps-empty">No match in the scan. Try another name or browse for the app file below.</div>}</div>
        <div className="app-fallback"><span>CAN'T FIND AN APP? Use the Windows file picker.</span><button className="secondary-button" onClick={() => desktop.chooseApp()}><FolderOpen size={16} /> BROWSE FOR EXE</button></div>
        {error && <p className="app-error" role="alert">{error}</p>}
      </Plate>
      <div className="browser-note"><LockKeyhole size={17} /> Save work in selected apps before sealing. STRONGROOM first asks an app to close, then forces it closed if it stays open. It can only control apps in your Windows session while the EXE is running.</div>
    </>}
  </div>;
}
