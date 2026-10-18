import { useState } from 'react';
import { ExternalLink, Headphones, Music2 } from 'lucide-react';
import { Plate } from '../components/Hardware';

const TRACKS = [
  { title: 'Clair de lune', artist: 'Claude Debussy · Alice Sara Ott', mood: 'SOLO PIANO', id: '1cmigB9I6IRpFqjIbzvSQB' },
  { title: 'Nocturne No. 2', artist: 'Frédéric Chopin · Arthur Rubinstein', mood: 'SOLO PIANO', id: '7ih4eHWXCxasoMbDq7RJEa' },
  { title: 'Nuvole Bianche', artist: 'Ludovico Einaudi', mood: 'SOLO PIANO', id: '1m8wRrSDBsfK3jxQez1Qcm' },
  { title: 'Winter: II. Largo', artist: 'Antonio Vivaldi · Chloe Chua', mood: 'VIOLIN / ORCHESTRA', id: '1RrI7YMqjGU86mErDEg76h' },
] as const;

const PREF_KEY = 'strongroom-spotify-instrumentals';

export function StudyAudio() {
  const [enabled, setEnabled] = useState(() => { try { return localStorage.getItem(PREF_KEY) === '1'; } catch { return false; } });
  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    try { localStorage.setItem(PREF_KEY, next ? '1' : '0'); } catch { /* The shelf still works this session. */ }
  };
  return <div className="study-audio-screen">
    <div className="screen-index"><span>07 / STUDY AUDIO</span><span className="serial">SPOTIFY / OPTIONAL</span></div>
    <Plate className="study-audio-hero"><div className="eyebrow"><Headphones size={16} /> FOCUS AUDIO</div><h1>MUSIC WITHOUT<br />THE WORDS.</h1><p>Open selected instrumental recordings on Spotify. Strongroom does not request your Spotify password, listen to your account, or send your study data to Spotify.</p><div className="setting-row"><span><strong>SHOW SPOTIFY INSTRUMENTALS</strong><small>Off by default · opens Spotify outside Strongroom</small></span><button className={`toggle-switch ${enabled ? 'on' : ''}`} role="switch" aria-checked={enabled} aria-label="Show Spotify instrumental tracks" onClick={toggle}><span /></button></div></Plate>
    {enabled && <Plate className="study-audio-list"><div className="section-heading"><span>INSTRUMENTAL SHELF</span><span className="hint">4 SELECTED RECORDINGS</span></div><div className="audio-tracks">{TRACKS.map((track, index) => <div className="audio-track" key={track.id}><span className="audio-track-index">{String(index + 1).padStart(2, '0')}</span><Music2 size={22} aria-hidden="true" /><span className="audio-track-copy"><strong>{track.title}</strong><small>{track.artist}</small></span><span className="audio-track-mood">{track.mood}</span><button className="secondary-button" onClick={() => window.open(`https://open.spotify.com/track/${track.id}`, '_blank', 'noopener,noreferrer')}>OPEN IN SPOTIFY <ExternalLink size={15} /></button></div>)}</div><p className="microcopy">These are instrumental recordings. Spotify controls playback and may autoplay recommendations with vocals. Turn off Spotify Autoplay in Spotify to keep the selection under your control. Strongroom cannot verify or filter all Spotify audio.</p></Plate>}
    <Plate className="study-audio-note"><div className="eyebrow">STAY WITH THE SEAL</div><p>If you have blocked Spotify in the Apps section, remove that app rule before starting a session. Strongroom keeps your selected app blocks in force.</p></Plate>
  </div>;
}
