import { useRef } from 'react';
import { Minus, Plus } from 'lucide-react';
import { detent } from '../services/haptics';
import { sound } from '../services/audio';

const MIN = 5;
const MAX = 180;
const clamp = (value: number) => Math.max(MIN, Math.min(MAX, Math.round(value / 5) * 5));

export function TimeDial({ value, onChange, haptics, soundEnabled, disabled = false }: { value: number; onChange: (value: number) => void; haptics: boolean; soundEnabled: boolean; disabled?: boolean }) {
  const dial = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const lastValue = useRef(value);
  const change = (next: number) => {
    const clamped = clamp(next);
    if (clamped === lastValue.current) return;
    lastValue.current = clamped;
    onChange(clamped);
    detent(haptics);
    sound('tick', soundEnabled);
  };
  const fromPointer = (clientX: number, clientY: number) => {
    const rect = dial.current?.getBoundingClientRect();
    if (!rect) return;
    const angle = Math.atan2(clientY - (rect.top + rect.height / 2), clientX - (rect.left + rect.width / 2)) * 180 / Math.PI;
    const fromTop = (angle + 90 + 360) % 360;
    const adjusted = Math.min(300, Math.max(0, fromTop > 330 ? 0 : fromTop > 300 ? 300 : fromTop));
    change(MIN + (adjusted / 300) * (MAX - MIN));
  };
  const deg = ((value - MIN) / (MAX - MIN)) * 300 - 150;
  return <div className="dial-section">
    <div className="section-heading"><span>SESSION DURATION</span><span className="hint">05—180 MIN</span></div>
    <div className="dial-control">
      <button className="dial-step" aria-label="Decrease duration by 5 minutes" disabled={disabled || value <= MIN} onClick={() => change(value - 5)}><Minus size={20} /></button>
      <div ref={dial} className={`dial ${disabled ? 'dial-disabled' : ''}`} role="slider" tabIndex={disabled ? -1 : 0} aria-label="Session duration" aria-valuemin={MIN} aria-valuemax={MAX} aria-valuenow={value} aria-valuetext={`${value} minutes`}
        onPointerDown={event => { if (disabled) return; dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); fromPointer(event.clientX, event.clientY); }}
        onPointerMove={event => { if (dragging.current) fromPointer(event.clientX, event.clientY); }}
        onPointerUp={() => { dragging.current = false; }}
        onPointerCancel={() => { dragging.current = false; }}
        onWheel={event => { if (disabled) return; event.preventDefault(); change(value + (event.deltaY < 0 ? 5 : -5)); }}
        onKeyDown={event => { if (disabled) return; if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(event.key)) { event.preventDefault(); change(value + (['ArrowUp', 'ArrowRight'].includes(event.key) ? 1 : -1) * (event.shiftKey ? 15 : 5)); } }}>
        <span className="dial-ring" /><span className="dial-face"><span className="dial-pointer" style={{ transform: `translateX(-50%) rotate(${deg}deg)` }} /><span className="dial-number">{value}</span><span className="dial-unit">MINUTES</span></span>
      </div>
      <button className="dial-step" aria-label="Increase duration by 5 minutes" disabled={disabled || value >= MAX} onClick={() => change(value + 5)}><Plus size={20} /></button>
    </div><div className="dial-endpoints"><span>MIN</span><span>MAX</span></div>
  </div>;
}
