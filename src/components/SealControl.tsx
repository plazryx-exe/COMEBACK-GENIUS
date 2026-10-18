import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { LockKeyhole } from 'lucide-react';

const HOLD_MS = 1200;

export function SealControl({ onSeal, reducedMotion = false }: { onSeal: () => void; reducedMotion?: boolean }) {
  const [coverOpen, setCoverOpen] = useState(false);
  const [progress, setProgress] = useState(0);
  const [flash, setFlash] = useState(false);
  const start = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const sealed = useRef(false);

  const cancel = () => {
    start.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (!sealed.current) setProgress(0);
  };
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);
  const step = (time: number) => {
    if (start.current === null) return;
    const next = Math.min(1, (time - start.current) / HOLD_MS);
    setProgress(next);
    if (next >= 1) {
      sealed.current = true;
      start.current = null;
      setCoverOpen(false);
      setFlash(true);
      window.setTimeout(() => setFlash(false), 120);
      onSeal();
      return;
    }
    frame.current = requestAnimationFrame(step);
  };
  const begin = () => {
    if (!coverOpen || start.current !== null) return;
    start.current = performance.now();
    frame.current = requestAnimationFrame(step);
  };
  return <div className={`seal-assembly ${flash && !reducedMotion ? 'seal-shake' : ''}`}>
    <div className="section-heading"><span>SEAL CONTROL</span><span className="hint">ARMING SEQUENCE 02 / 02</span></div>
    <div className="seal-housing">
      <motion.button type="button" className={`guard-cover ${coverOpen ? 'open' : ''}`} aria-label={coverOpen ? 'Close safety cover' : 'Lift safety cover'} aria-expanded={coverOpen} onClick={() => { cancel(); setCoverOpen(!coverOpen); }} animate={{ rotateX: coverOpen ? -66 : 0 }} transition={{ type: 'spring', stiffness: reducedMotion ? 1000 : 380, damping: 28 }}>
        <span>SAFETY COVER</span><span className="guard-ribs" aria-hidden="true" />
      </motion.button>
      <button className="seal-button" disabled={!coverOpen} aria-label="Press and hold to seal for 1.2 seconds" onPointerDown={begin} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel} onKeyDown={event => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); begin(); } }} onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); cancel(); } }} style={{ '--hold-progress': `${progress * 100}%` } as React.CSSProperties}>
        <LockKeyhole size={23} /><span>PRESS & HOLD</span>
      </button>
    </div>
    <p className="microcopy seal-hint">Lift cover. Hold the button for 1.2 seconds to seal.</p>
  </div>;
}
