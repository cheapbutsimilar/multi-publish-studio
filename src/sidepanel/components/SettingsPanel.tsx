import { useEffect, useState } from 'react';
import { garbageCollect } from '../../shared/fileStore';
import { loadPackages } from '../../shared/storage';
import type { Settings } from '../../shared/types';
import { useT } from '../i18n';
import { Section, Toggle } from './ui';

export function SettingsPanel({ settings, save }: { settings: Settings; save: (s: Settings) => Promise<void> }) {
  const t = useT();
  const [draft, setDraft] = useState(settings);
  const [json, setJson] = useState(JSON.stringify(settings.selectorOverrides, null, 2));
  const [msg, setMsg] = useState<string>();

  useEffect(() => {
    setDraft(settings);
    setJson(JSON.stringify(settings.selectorOverrides, null, 2));
  }, [settings]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    const next = { ...draft, [k]: v };
    setDraft(next);
    if (k !== 'selectorOverrides') save(next);
  };

  const saveOverrides = async () => {
    try {
      const parsed = JSON.parse(json || '{}');
      if (typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      for (const v of Object.values(parsed)) if (!Array.isArray(v)) throw new Error();
      await save({ ...draft, selectorOverrides: parsed });
      setMsg(`✓ ${t.saved}`);
    } catch {
      setMsg(`⚠ ${t.invalidJson}`);
    }
  };

  const cleanup = async () => {
    const pkgs = await loadPackages();
    const used = new Set(pkgs.flatMap((p) => [p.video?.id, ...Object.values(p.covers).map((c) => c?.id)]).filter((x): x is string => !!x));
    const n = await garbageCollect(used);
    setMsg(t.cleaned(n));
  };

  return (
    <div className="stack">
      <Section title={t.tabSettings}>
        <label className="field inline">
          <span>{t.language}</span>
          <select value={draft.language} onChange={(e) => set('language', e.target.value as Settings['language'])}>
            <option value="ko">한국어</option>
            <option value="en">English</option>
          </select>
        </label>
        <Toggle checked={draft.reuseTabs} onChange={(v) => set('reuseTabs', v)} label={t.reuseTabs} />
        <Toggle checked={draft.newWindow} onChange={(v) => set('newWindow', v)} label={t.newWindow} />
        <Toggle checked={draft.sequential} onChange={(v) => set('sequential', v)} label={t.sequential} />
        <Toggle checked={draft.highlightPublish} onChange={(v) => set('highlightPublish', v)} label={t.highlightPublish} />
        <label className="field inline">
          <span>{t.stepDelay}</span>
          <input type="number" min={0} max={5000} step={100} value={draft.stepDelayMs} onChange={(e) => set('stepDelayMs', Math.max(0, +e.target.value))} />
        </label>
      </Section>
      <Section title={t.selectorOverrides} hint={t.selectorHint}>
        <textarea className="mono" rows={6} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
        <div className="row">
          <button className="btn sm primary" onClick={saveOverrides}>
            {t.saveSettings}
          </button>
          <button className="btn sm ghost" onClick={cleanup}>
            🧹 {t.cleanup}
          </button>
        </div>
        {msg && <div className="toast">{msg}</div>}
      </Section>
      <p className="hint center">🛡 {t.safetyNote}</p>
    </div>
  );
}
