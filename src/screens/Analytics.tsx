import { Plate } from '../components/Hardware';
import type { AppState, BrowserStats, DistractionStats } from '../state/types';

const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function Analytics({ state, browser, desktop, now }: { state: AppState; browser: BrowserStats; desktop: DistractionStats; now: number }) {
  const configured = state.categories.flatMap(category => category.enabled ? category.items.filter(item => item.enabled && item.domain).map(item => item.domain!) : []);
  const domains = ['youtube.com', 'hotstar.com', 'jiohotstar.com', 'netflix.com', 'instagram.com', 'facebook.com', 'reddit.com', 'tiktok.com', 'twitch.tv', 'discord.com', 'roblox.com', 'steampowered.com', ...configured];
  const distracting = (host: string) => domains.some(domain => host === domain || host.endsWith(`.${domain}`));
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - (6 - index));
    const key = dayKey(date);
    const study = state.receipts.filter(receipt => receipt.outcome === 'COMPLETE' && dayKey(new Date(receipt.endedAt)) === key).reduce((sum, receipt) => sum + receipt.verifiedMin, 0);
    const sites = Object.entries(browser.byDay[key] ?? {}).filter(([host]) => distracting(host)).reduce((sum, [, minutes]) => sum + minutes, 0);
    const apps = Object.values(desktop.byDay[key] ?? {}).reduce((sum, minutes) => sum + minutes, 0);
    return { key, label: date.toLocaleDateString([], { weekday: 'short' }).slice(0, 2).toUpperCase(), study, distraction: sites + apps };
  });
  const max = Math.max(30, ...week.flatMap(day => [day.study, day.distraction]));
  const studyTotal = week.reduce((sum, day) => sum + day.study, 0);
  const distractionTotal = week.reduce((sum, day) => sum + day.distraction, 0);
  const sources: Record<string, number> = {};
  for (const day of week) {
    for (const [host, minutes] of Object.entries(browser.byDay[day.key] ?? {})) if (distracting(host)) sources[host] = (sources[host] ?? 0) + minutes;
    for (const [app, minutes] of Object.entries(desktop.byDay[day.key] ?? {})) sources[app] = (sources[app] ?? 0) + minutes;
  }
  const top = Object.entries(sources).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return <><Plate className="analytics-plate"><div className="section-heading"><span>STUDY / DISTRACTION</span><span className="hint">LAST 7 DAYS</span></div><div className="analytics-totals"><div><span>VERIFIED STUDY</span><strong>{Math.round(studyTotal)} <small>MIN</small></strong></div><div><span>ESTIMATED DISTRACTION</span><strong>{Math.round(distractionTotal)} <small>MIN</small></strong></div></div><div className="analytics-chart" role="img" aria-label="Seven day comparison of verified study and estimated distraction minutes">{week.map(day => <div className="analytics-day" key={day.key}><div className="analytics-bars"><i className="study-bar" style={{ height: `${Math.max(day.study ? 4 : 0, day.study / max * 100)}%` }} title={`${day.study.toFixed(1)} study minutes`} /><i className="distraction-bar" style={{ height: `${Math.max(day.distraction ? 4 : 0, day.distraction / max * 100)}%` }} title={`${day.distraction.toFixed(1)} distraction minutes`} /></div><span>{day.label}</span></div>)}</div><div className="analytics-legend"><span><i className="study-legend" /> VERIFIED STUDY</span><span><i className="distraction-legend" /> ESTIMATED DISTRACTION</span></div><p className="microcopy">Distraction is estimated from sampled active Chrome sites and selected or known foreground apps. Educational YouTube use may appear here too. Idle time does not count.</p></Plate><Plate className="distraction-plate"><div className="section-heading"><span>TOP DISTRACTIONS</span><span className="hint">SITES + APPS</span></div>{top.length ? <div className="site-bars">{top.map(([source, minutes]) => <div key={source}><div className="site-bar-label"><strong>{source}</strong><span>{minutes.toFixed(1)} MIN</span></div><span className="site-bar-track"><i style={{ width: `${Math.max(4, minutes / top[0][1] * 100)}%` }} /></span></div>)}</div> : <p className="empty-state">No sampled distractions yet. Keep the extension connected and Strongroom running in the tray.</p>}</Plate></>;
}
