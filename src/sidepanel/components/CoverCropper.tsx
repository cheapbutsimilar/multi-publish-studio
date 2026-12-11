import { useEffect, useMemo, useRef, useState } from 'react';
import { ASPECT_SLOTS, type AspectSlot } from '../../shared/types';
import { useT } from '../i18n';
import { drawCrop, grabFrame, renderCrop, type CropParams } from '../media';

export interface CropSource {
  kind: 'image' | 'video';
  file: Blob;
  duration?: number;
}

interface Props {
  source: CropSource;
  initialSlot?: AspectSlot;
  onApply: (results: Partial<Record<AspectSlot, Blob>>) => Promise<void> | void;
  onClose: () => void;
}

const DEFAULT: CropParams = { fx: 0.5, fy: 0.5, zoom: 1 };

/** Live 16:9 / 9:16 / 4:5 / 1:1 crop preview with focal point + zoom per ratio. */
export function CoverCropper({ source, initialSlot = '16:9', onApply, onClose }: Props) {
  const t = useT();
  const [bmp, setBmp] = useState<ImageBitmap>();
  const [time, setTime] = useState(source.duration ? Math.min(1, source.duration / 2) : 0);
  const [slot, setSlot] = useState<AspectSlot>(initialSlot);
  const [params, setParams] = useState<Record<AspectSlot, CropParams>>(() =>
    Object.fromEntries(ASPECT_SLOTS.map((s) => [s, { ...DEFAULT }])) as Record<AspectSlot, CropParams>,
  );
  const [busy, setBusy] = useState(false);
  const canvases = useRef<Partial<Record<AspectSlot, HTMLCanvasElement | null>>>({});

  useEffect(() => {
    let alive = true;
    const load = source.kind === 'image' ? createImageBitmap(source.file) : grabFrame(source.file, time);
    load.then((b) => alive && setBmp(b)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [source, time]);

  useEffect(() => {
    if (!bmp) return;
    for (const s of ASPECT_SLOTS) {
      const c = canvases.current[s];
      if (c) drawCrop(c, bmp, s, params[s], s === slot ? 560 : 220);
    }
  }, [bmp, params, slot]);

  const p = params[slot];
  const setP = (patch: Partial<CropParams>) => setParams((all) => ({ ...all, [slot]: { ...all[slot], ...patch } }));

  const apply = async (only?: AspectSlot) => {
    if (!bmp) return;
    setBusy(true);
    try {
      const out: Partial<Record<AspectSlot, Blob>> = {};
      for (const s of only ? [only] : ASPECT_SLOTS) out[s] = await renderCrop(bmp, s, params[s]);
      await onApply(out);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const others = useMemo(() => ASPECT_SLOTS.filter((s) => s !== slot), [slot]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-h">
          <h3>{t.cropTitle}</h3>
          <button className="btn ghost sm" onClick={onClose} aria-label={t.close}>
            ✕
          </button>
        </header>
        <div className="crop-main">
          <canvas ref={(el) => void (canvases.current[slot] = el)} className={`crop-canvas r-${slot.replace(':', 'x')}`} />
        </div>
        <div className="slot-tabs">
          {ASPECT_SLOTS.map((s) => (
            <button key={s} className={`chip ${s === slot ? 'on' : ''}`} onClick={() => setSlot(s)}>
              {s}
            </button>
          ))}
        </div>
        <div className="crop-controls">
          {source.kind === 'video' && source.duration ? (
            <label>
              <span>
                {t.frameAt} <b>{time.toFixed(1)}s</b>
              </span>
              <input type="range" min={0} max={source.duration} step={0.1} value={time} onChange={(e) => setTime(+e.target.value)} />
            </label>
          ) : null}
          <label>
            {t.focusX}
            <input type="range" min={0} max={1} step={0.01} value={p.fx} onChange={(e) => setP({ fx: +e.target.value })} />
          </label>
          <label>
            {t.focusY}
            <input type="range" min={0} max={1} step={0.01} value={p.fy} onChange={(e) => setP({ fy: +e.target.value })} />
          </label>
          <label>
            <span>
              {t.zoom} <b>{p.zoom.toFixed(2)}×</b>
            </span>
            <input type="range" min={1} max={3} step={0.01} value={p.zoom} onChange={(e) => setP({ zoom: +e.target.value })} />
          </label>
        </div>
        <div className="crop-thumbs">
          {others.map((s) => (
            <button key={s} className="crop-thumb" onClick={() => setSlot(s)} title={s}>
              <canvas ref={(el) => void (canvases.current[s] = el)} />
              <span>{s}</span>
            </button>
          ))}
        </div>
        <footer className="modal-f">
          <button className="btn ghost" onClick={onClose}>
            {t.cancel}
          </button>
          <button className="btn" disabled={busy || !bmp} onClick={() => apply(slot)}>
            {t.applyThis} ({slot})
          </button>
          <button className="btn primary" disabled={busy || !bmp} onClick={() => apply()}>
            {t.applyAll}
          </button>
        </footer>
      </div>
    </div>
  );
}
