import { useState, type ReactNode } from 'react';
import { useT } from '../i18n';

export function Section({ title, right, children, hint }: { title: ReactNode; right?: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <section className="section">
      <header className="section-h">
        <h3>{title}</h3>
        {right}
      </header>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className={`toggle ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden />
      <span className="toggle-label">{label}</span>
    </label>
  );
}

export function CopyButton({ text, label, className = 'btn ghost sm' }: { text: () => string; label?: string; className?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button
      className={className}
      onClick={async () => {
        await navigator.clipboard.writeText(text());
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? `✓ ${t.copied}` : (label ?? t.copy)}
    </button>
  );
}

export function Meter({ value, max }: { value: number; max: number }) {
  const pct = Math.min(100, (value / max) * 100);
  const cls = value > max ? 'over' : pct > 90 ? 'warn' : '';
  return (
    <div className={`meter ${cls}`} title={`${value} / ${max}`}>
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}
