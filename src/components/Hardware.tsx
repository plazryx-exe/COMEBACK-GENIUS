import { AppWindow, BookOpen, ChevronDown, ChevronRight, Globe2, Headphones, LockKeyhole, NotebookTabs, Settings2, SlidersHorizontal } from 'lucide-react';
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { BlockCategory, ReceiptData, Screen, Strictness, Subject } from '../state/types';
import { normalizeDomain } from '../extension/rules';

export function Plate({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`plate ${className}`}><i className="screw screw-tl" aria-hidden="true" /><i className="screw screw-tr" aria-hidden="true" />{children}<i className="screw screw-bl" aria-hidden="true" /><i className="screw screw-br" aria-hidden="true" /></section>;
}

export function SegmentDisplay({ value, label, blink = false, compact = false, reducedMotion = false }: { value: string; label?: string; blink?: boolean; compact?: boolean; reducedMotion?: boolean }) {
  return <div className={`segment-well ${compact ? 'segment-compact' : ''}`}>
    {label && <span className="engraved display-label">{label}</span>}
    <div className="segments" aria-label={value}>
      <span className="segment-ghost" aria-hidden="true">{value.replace(/[0-9]/g, '8')}</span>
      <span className="segment-lit" aria-hidden="true">{value.split('').map((character, index) => <span key={index} className={character === ':' && blink && !reducedMotion ? 'segment-colon-blink' : ''}>{character}</span>)}</span>
    </div>
  </div>;
}

const ledNames = ['Armed', 'Sealed', 'Pass active', 'Break logged', 'Complete'] as const;
export function LEDStrip({ active }: { active: string[] }) {
  return <div className="led-strip" aria-label="Session status">
    {ledNames.map(name => <div className="led-item" key={name}><span className={`led ${active.includes(name) ? name === 'Complete' ? 'led-ok' : 'led-on' : ''}`} aria-hidden="true" /><span>{name}</span></div>)}
  </div>;
}

export function Cartridge({ subject, active = false, onClick }: { subject: Subject; active?: boolean; onClick?: () => void }) {
  const content = <><span className="cartridge-tab" style={{ background: subject.color }} /><span className="cartridge-label">{subject.name}</span>{active && <span className="cartridge-active">LOADED</span>}<ChevronRight size={17} /></>;
  return onClick ? <button className="cartridge" onClick={onClick}>{content}</button> : <div className="cartridge">{content}</div>;
}

export function FrictionSwitch({ value, onChange, disabled = false }: { value: Strictness; onChange: (value: Strictness) => void; disabled?: boolean }) {
  const modes: Strictness[] = ['LATCH', 'DEADBOLT', 'VAULT'];
  return <div className="friction-wrap"><div className="section-heading"><span>LOCK MECHANISM</span><span className="hint">SELECT BEFORE SEALING</span></div>
    <div className="friction" role="group" aria-label="Strictness">
      {modes.map(mode => <button key={mode} className={value === mode ? 'friction-option selected' : 'friction-option'} aria-pressed={value === mode} disabled={disabled} onClick={() => onChange(mode)}>
        <span className="friction-indicator" />{mode}
      </button>)}
    </div><p className="microcopy">{value === 'LATCH' ? 'Open after a 10-second wait.' : value === 'DEADBOLT' ? 'Reason + 60-second hold required.' : 'Emergency code required to open early.'}</p>
  </div>;
}

export function ToggleRack({ categories, onChange, compact = false }: { categories: BlockCategory[]; onChange: (value: BlockCategory[]) => void; compact?: boolean }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');
  const [customError, setCustomError] = useState('');
  const enabledCount = categories.filter(c => c.enabled).length;
  const itemCount = categories.flatMap(c => c.items.filter(i => c.enabled && i.enabled)).length;
  const setCategory = (id: string, enabled: boolean) => onChange(categories.map(c => c.id === id ? { ...c, enabled } : c));
  const setItem = (categoryId: string, itemId: string, enabled: boolean) => onChange(categories.map(c => c.id === categoryId ? { ...c, items: c.items.map(i => i.id === itemId ? { ...i, enabled } : i) } : c));
  const addCustom = () => {
    const domain = normalizeDomain(customName.trim());
    if (!domain) { setCustomError('Enter a valid website, such as example.com.'); return; }
    if (categories.some(category => category.items.some(item => item.domain === domain))) { setCustomError('This site is already in the rack.'); return; }
    onChange(categories.map(c => c.id === 'custom' ? { ...c, enabled: true, items: [...c.items, { id: crypto.randomUUID(), name: domain, domain, kind: 'site', enabled: true }] } : c));
    setCustomName('');
    setCustomError('');
  };
  return <div className="rack-wrap">
    <div className="section-heading"><span>BLOCKLIST RACK</span><span className="hint">{enabledCount} CATEGORIES · {itemCount} TARGETS</span></div>
    <div className="rack">
      {categories.map(category => <div className="rack-group" key={category.id}>
        <div className="rack-row">
          <button className="rack-expand" aria-expanded={expanded === category.id} aria-label={`${expanded === category.id ? 'Collapse' : 'Expand'} ${category.name}`} onClick={() => setExpanded(expanded === category.id ? null : category.id)}>{expanded === category.id ? <ChevronDown size={17} /> : <ChevronRight size={17} />}</button>
          <span className={`led ${category.enabled ? 'led-on' : ''}`} aria-hidden="true" />
          <span className="rack-name">{category.name}</span>
          <span className="rack-count">{category.items.filter(i => i.enabled).length.toString().padStart(2, '0')}</span>
          <button className={`toggle-switch ${category.enabled ? 'on' : ''}`} role="switch" aria-checked={category.enabled} aria-label={`${category.name} blocking`} onClick={() => setCategory(category.id, !category.enabled)}><span /></button>
        </div>
        {expanded === category.id && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0 }} className="rack-children">
          {category.items.map(item => <div className="rack-child" key={item.id}><span className="rack-child-kind">{item.kind === 'app' ? 'APP' : 'WEB'}</span><span>{item.name}</span><button className={`toggle-switch small ${item.enabled ? 'on' : ''}`} role="switch" aria-checked={item.enabled} aria-label={`${item.name} blocking`} onClick={() => setItem(category.id, item.id, !item.enabled)}><span /></button></div>)}
          {category.id === 'custom' && <><div className="custom-target"><input className="instrument-input" aria-label="New website" placeholder="example.com" value={customName} onChange={event => { setCustomName(event.target.value); setCustomError(''); }} onKeyDown={event => { if (event.key === 'Enter') addCustom(); }} /><button className="square-button" aria-label="Add website" onClick={addCustom}>+</button></div>{customError && <p className="field-error" role="alert">{customError}</p>}</>}
        </motion.div>}
      </div>)}
    </div>
    {compact && <p className="microcopy">These website rules take effect while sealed when STRONGROOM is loaded as a browser extension.</p>}
  </div>;
}

export function Receipt({ data, animate = true }: { data: ReceiptData; animate?: boolean }) {
  return <motion.article initial={animate ? { y: -18, opacity: 0 } : false} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.24 }} className="receipt">
    <div className="receipt-top"><span>STRONGROOM / LOGBOOK</span><span>#{data.id.slice(0, 6).toUpperCase()}</span></div>
    <div className="receipt-title">{data.outcome === 'COMPLETE' ? 'SEAL COMPLETE' : 'SEAL BROKEN'}</div>
    <div className="receipt-rule" />
    <div className="receipt-line"><span>SUBJECT</span><b>{data.subjectName}</b></div>
    <div className="receipt-line"><span>STARTED</span><b>{new Date(data.startedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</b></div>
    <div className="receipt-line"><span>FOCUS TIME</span><b>{data.focusedMin} MIN</b></div>
    <div className="receipt-line"><span>PLANNED</span><b>{data.plannedMin} MIN</b></div>
    <div className="receipt-line"><span>LOCKS PICKED</span><b>{data.lockPicks}</b></div>
    {data.reason && <div className="receipt-reason">NOTE: {data.reason}</div>}
    <div className="receipt-rule" /><div className="receipt-footer">LOCK THE WORLD OUT. STUDY IN.</div>
  </motion.article>;
}

export function TabKeys({ screen, onNavigate, sealed }: { screen: Screen; onNavigate: (screen: Screen) => void; sealed: boolean }) {
  const tabs: { id: Screen; label: string; icon: typeof SlidersHorizontal }[] = [
    { id: 'panel', label: 'PANEL', icon: SlidersHorizontal }, { id: 'apps', label: 'APPS', icon: AppWindow }, { id: 'browser', label: 'BROWSER', icon: Globe2 }, { id: 'audio', label: 'AUDIO', icon: Headphones }, { id: 'log', label: 'ANALYTICS', icon: NotebookTabs }, { id: 'subjects', label: 'SUBJECTS', icon: BookOpen }, { id: 'settings', label: 'SETTINGS', icon: Settings2 },
  ];
  return <nav className="tab-keys" aria-label="Main navigation">{tabs.map(tab => {
    const Icon = tab.icon;
    const disabled = sealed && (tab.id === 'settings' || tab.id === 'subjects' || tab.id === 'browser' || tab.id === 'apps');
    return <button key={tab.id} className={`tab-key ${screen === tab.id || (screen === 'subjects' && tab.id === 'panel') ? 'active' : ''}`} onClick={() => onNavigate(tab.id)} disabled={disabled} aria-current={screen === tab.id ? 'page' : undefined}>
      {sealed && tab.id === 'settings' ? <LockKeyhole size={17} /> : <Icon size={17} />}<span>{tab.label}</span>
    </button>;
  })}</nav>;
}
