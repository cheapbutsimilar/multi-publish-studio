import { useMemo, useState } from 'react';
import { PLATFORMS } from '../../shared/platforms';
import { buildPlatformText, pickCover } from '../../shared/textTransform';
import { ASPECT_SLOTS, PLATFORM_IDS, type AspectSlot, type ContentPackage, type LoginState, type PlatformId, type Settings, type TextMode } from '../../shared/types';
import type { LoginResult } from '../../shared/messages';
import { send, useFileUrl } from '../hooks';
import { useT } from '../i18n';
import { CopyButton, Meter, Section } from './ui';

interface Props {
  pkg: ContentPackage;
  settings: Settings;
  update: (fn: (p: ContentPackage) => ContentPackage) => void;
  flush: () => Promise<void>;
  onStarted: () => void;
}

function LoginBadge({ state, onClick }: { state?: LoginState; onClick: () => void }) {
  const t = useT();
  const label = state === 'logged-in' ? t.loggedIn : state === 'logged-out' ? t.loggedOut : t.unknown;
  return (
    <button className={`badge login ${state ?? 'unknown'}`} onClick={onClick} title={state === 'logged-out' ? t.openLogin : undefined}>
      {state === 'logged-in' ? '●' : state === 'logged-out' ? '○' : '◌'} {label}
    </button>
  );
}

function CoverPreview({ pkg, platform }: { pkg: ContentPackage; platform: PlatformId }) {
  const c = pickCover(pkg, platform);
  const url = useFileUrl(c?.file);
  if (!c || !url) return null;
  return (
    <div className={`mini-cover r-${c.slot.replace(':', 'x')}`} title={c.slot}>
      <img src={url} alt="" />
    </div>
  );
}

export function PlatformPanel({ pkg, settings, update, flush, onStarted }: Props) {
  const t = useT();
  const [login, setLogin] = useState<LoginResult>({});
  const [checking, setChecking] = useState(false);
  const [expanded, setExpanded] = useState<PlatformId | undefined>();
  const [error, setError] = useState<string>();

  const selected = PLATFORM_IDS.filter((p) => pkg.targets[p]);
  const built = useMemo(
    () => Object.fromEntries(PLATFORM_IDS.map((p) => [p, buildPlatformText(pkg, p, { lang: settings.language })])) as Record<PlatformId, ReturnType<typeof buildPlatformText>>,
    [pkg, settings.language],
  );

  const setTarget = (p: PlatformId, v: boolean) => update((x) => ({ ...x, targets: { ...x.targets, [p]: v } }));
  const setOverride = (p: PlatformId, patch: Partial<NonNullable<ContentPackage['overrides'][PlatformId]>>) =>
    update((x) => ({ ...x, overrides: { ...x.overrides, [p]: { mode: 'auto', ...x.overrides[p], ...patch } } }));

  const checkLogin = async () => {
    setChecking(true);
    try {
      setLogin(await send<LoginResult>({ type: 'CHECK_LOGIN', platforms: PLATFORM_IDS }));
    } finally {
      setChecking(false);
    }
  };

  const start = async () => {
    setError(undefined);
    if (!selected.length) return setError(t.needPlatform);
    const needsVideo = selected.some((p) => p === 'youtube' || p === 'instagram' || p === 'tiktok');
    if (needsVideo && !pkg.video) return setError(t.needVideo);
    await flush();
    await send({ type: 'START', packageId: pkg.id, platforms: selected });
    onStarted();
  };

  return (
    <div className="stack">
      <Section
        title={t.selectPlatforms}
        right={
          <button className="btn sm ghost" disabled={checking} onClick={checkLogin}>
            {checking ? '…' : `🔐 ${t.checkLogin}`}
          </button>
        }
      >
        <div className="plat-list">
          {PLATFORM_IDS.map((p) => {
            const info = PLATFORMS[p];
            const b = built[p];
            const ov = pkg.overrides[p];
            const mode: TextMode = ov?.mode ?? 'auto';
            const open = expanded === p;
            const over = b.length > b.limit;
            return (
              <div key={p} className={`plat ${pkg.targets[p] ? 'on' : ''}`} style={{ ['--pc' as string]: info.color }}>
                <div className="plat-h">
                  <label className="check">
                    <input type="checkbox" checked={!!pkg.targets[p]} onChange={(e) => setTarget(p, e.target.checked)} />
                    <span className="plat-dot" />
                    <b>{info.name}</b>
                    {p === 'youtube' && b.isShort && <span className="badge shorts">{t.shortsBadge}</span>}
                  </label>
                  <LoginBadge state={login[p]} onClick={() => send({ type: 'OPEN_LOGIN', platform: p })} />
                </div>
                <div className="plat-meter">
                  <Meter value={b.length} max={b.limit} />
                  <span className={`xs ${over ? 'danger' : 'muted'}`}>
                    {b.length.toLocaleString()} / {b.limit.toLocaleString()} {t.chars} · #{b.hashtags.length}/{info.rules.hashtagLimit}
                  </span>
                  <button className="link" onClick={() => setExpanded(open ? undefined : p)}>
                    {open ? '▲' : `${t.preview} ▼`}
                  </button>
                </div>
                {b.warnings.length > 0 && (
                  <ul className="warns">
                    {b.warnings.map((w) => (
                      <li key={w}>⚠ {(t as unknown as Record<string, string>)[`w_${w}`] ?? w}</li>
                    ))}
                  </ul>
                )}
                {open && (
                  <div className="plat-body">
                    <div className="row wrap">
                      <div className="seg">
                        {(['auto', 'original', 'custom'] as TextMode[]).map((m) => (
                          <button
                            key={m}
                            className={mode === m ? 'on' : ''}
                            onClick={() => setOverride(p, m === 'custom' ? { mode: m, customText: ov?.customText ?? b.text } : { mode: m })}
                          >
                            {m === 'auto' ? t.modeAuto : m === 'original' ? t.modeOriginal : t.modeCustom}
                          </button>
                        ))}
                      </div>
                      {info.supports.cover !== 'na' && (
                        <select
                          className="sm"
                          value={ov?.coverSlot ?? ''}
                          onChange={(e) => setOverride(p, { coverSlot: (e.target.value || undefined) as AspectSlot | undefined })}
                          title={t.coverSlot}
                        >
                          <option value="">
                            {t.coverSlot}: {t.defaultSlot} ({info.defaultCover})
                          </option>
                          {ASPECT_SLOTS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    {p === 'youtube' && (
                      <label className="field">
                        <span>
                          {t.title} <em className="muted xs">{b.titleLength}/100</em>
                        </span>
                        <input value={ov?.customTitle ?? ''} placeholder={pkg.title} onChange={(e) => setOverride(p, { customTitle: e.target.value || undefined })} />
                      </label>
                    )}
                    <div className="preview-row">
                      <textarea
                        className="preview"
                        rows={Math.min(12, Math.max(4, b.text.split('\n').length + 1))}
                        value={mode === 'custom' ? (ov?.customText ?? '') : b.text}
                        readOnly={mode !== 'custom'}
                        onChange={(e) => setOverride(p, { mode: 'custom', customText: e.target.value })}
                        onFocus={() => {
                          if (mode !== 'custom') setOverride(p, { mode: 'custom', customText: b.text });
                        }}
                      />
                      <CoverPreview pkg={pkg} platform={p} />
                    </div>
                    <div className="row">
                      <CopyButton text={() => b.text} />
                      {mode === 'custom' && (
                        <button className="btn ghost sm" onClick={() => setOverride(p, { mode: 'auto', customText: undefined })}>
                          ↺ {t.resetCustom}
                        </button>
                      )}
                      {p === 'youtube' && b.tags.length > 0 && <span className="muted xs">tags: {b.tags.length}</span>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <div className="cta">
        {error && <div className="toast danger">{error}</div>}
        {!pkg.title && <div className="hint">⚠ {t.noTitleWarn}</div>}
        <button className="btn primary big" onClick={start}>
          ▶ {t.startFill} ({selected.length})
        </button>
        <p className="hint center">{t.startHint}</p>
      </div>
    </div>
  );
}
