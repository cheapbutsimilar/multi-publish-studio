import { useRef, useState } from 'react';
import { deleteFile } from '../../shared/fileStore';
import { parseHashtags, parseTags } from '../../shared/textTransform';
import { ASPECT_SLOTS, type AspectSlot, type ContentPackage, type StoredFileRef } from '../../shared/types';
import { getFile } from '../../shared/fileStore';
import { useFileUrl } from '../hooks';
import { useT } from '../i18n';
import { applyJson, download, exportPackage, fmtBytes, fmtDuration, importFolder, storeImage, storeVideo } from '../media';
import { CoverCropper, type CropSource } from './CoverCropper';
import { Section, Toggle } from './ui';

interface Props {
  pkg: ContentPackage;
  pkgs: ContentPackage[];
  savedAt?: number;
  update: (fn: (p: ContentPackage) => ContentPackage) => void;
  select: (id: string) => void;
  create: () => void;
  duplicate: () => void;
  remove: () => void;
}

function CoverSlot({ slot, file, onUpload, onRemove }: { slot: AspectSlot; file?: StoredFileRef; onUpload: (f: File) => void; onRemove: () => void }) {
  const url = useFileUrl(file);
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={`cover-slot r-${slot.replace(':', 'x')}`}>
      <div
        className="cover-frame"
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files[0];
          if (f?.type.startsWith('image/')) onUpload(f);
        }}
        title={t.uploadSlot}
      >
        {url ? <img src={url} alt={slot} /> : <span className="plus">＋</span>}
      </div>
      <div className="cover-meta">
        <b>{slot}</b>
        {file && (
          <button className="link danger" onClick={onRemove}>
            {t.remove}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
    </div>
  );
}

export function PackageEditor({ pkg, pkgs, savedAt, update, select, create, duplicate, remove }: Props) {
  const t = useT();
  const videoInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);
  const cropImageInput = useRef<HTMLInputElement>(null);
  const [crop, setCrop] = useState<CropSource>();
  const [busy, setBusy] = useState<string>();
  const [toast, setToast] = useState<string>();
  const [hashtagDraft, setHashtagDraft] = useState<string>();
  const [tagDraft, setTagDraft] = useState<string>();
  const videoUrl = useFileUrl(pkg.video);

  const set = <K extends keyof ContentPackage>(k: K, v: ContentPackage[K]) => update((p) => ({ ...p, [k]: v }));
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(undefined), 3500);
  };

  const setVideo = async (f: File) => {
    setBusy('video');
    try {
      const old = pkg.video;
      const ref = await storeVideo(f);
      update((p) => ({ ...p, video: ref, name: p.name.startsWith('새 작업') || p.name.startsWith('New package') ? f.name.replace(/\.[^.]+$/, '') : p.name }));
      if (old) deleteFile(old.id).catch(() => {});
    } finally {
      setBusy(undefined);
    }
  };

  const setCover = async (slot: AspectSlot, blob: Blob, name: string) => {
    const ref = await storeImage(blob, name);
    const old = pkg.covers[slot];
    update((p) => ({ ...p, covers: { ...p.covers, [slot]: ref } }));
    if (old) deleteFile(old.id).catch(() => {});
  };

  const removeCover = (slot: AspectSlot) => {
    const old = pkg.covers[slot];
    update((p) => {
      const covers = { ...p.covers };
      delete covers[slot];
      return { ...p, covers };
    });
    if (old) deleteFile(old.id).catch(() => {});
  };

  const onFolder = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy('folder');
    try {
      const { pkg: next, found } = await importFolder(pkg, Array.from(files));
      update(() => next);
      flash(`✓ ${found.length} files: ${found.slice(0, 6).join(', ')}${found.length > 6 ? '…' : ''}`);
    } catch (e) {
      flash(`⚠ ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(undefined);
    }
  };

  const onJson = async (f?: File) => {
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      update((p) => applyJson(p, data));
      flash(`✓ ${f.name}`);
    } catch {
      flash(`⚠ ${t.invalidJson}`);
    }
  };

  const openVideoCrop = async () => {
    if (!pkg.video) return;
    const f = await getFile(pkg.video.id);
    if (f) setCrop({ kind: 'video', file: f, duration: pkg.video.duration });
  };

  return (
    <div className="stack">
      <Section
        title={t.package}
        right={<span className="muted xs">{savedAt ? `✓ ${t.saved}` : ''}</span>}
        hint={t.folderHint}
      >
        <div className="row">
          <select className="grow" value={pkg.id} onChange={(e) => select(e.target.value)}>
            {pkgs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name || '—'}
              </option>
            ))}
          </select>
          <button className="btn sm" onClick={create} title={t.newPackage}>
            ＋
          </button>
          <button className="btn sm" onClick={duplicate} title={t.duplicate}>
            ⧉
          </button>
          <button className="btn sm danger" onClick={() => confirm(t.confirmDelete) && remove()} title={t.delete}>
            🗑
          </button>
        </div>
        <div className="row wrap">
          <button className="btn sm" disabled={!!busy} onClick={() => folderInput.current?.click()}>
            📁 {t.importFolder}
          </button>
          <button className="btn sm ghost" onClick={() => jsonInput.current?.click()}>
            {t.importJson}
          </button>
          <button
            className="btn sm ghost"
            onClick={() => download(`${pkg.name || 'package'}.json`, JSON.stringify(exportPackage(pkg), null, 2))}
          >
            {t.exportJson}
          </button>
        </div>
        {toast && <div className="toast">{toast}</div>}
        <input
          ref={folderInput}
          data-testid="folder-input"
          type="file"
          hidden
          multiple
          webkitdirectory=""
          onChange={(e) => onFolder(e.target.files).finally(() => (e.target.value = ''))}
        />
        <input ref={jsonInput} type="file" accept="application/json,.json" hidden onChange={(e) => onJson(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        <label className="field">
          <span>{t.packageName}</span>
          <input value={pkg.name} onChange={(e) => set('name', e.target.value)} />
        </label>
      </Section>

      <Section title={t.video}>
        {pkg.video ? (
          <div className="video-card">
            {videoUrl && <video src={videoUrl} muted controls preload="metadata" />}
            <div className="video-info">
              <b title={pkg.video.name}>{pkg.video.name}</b>
              <span className="muted xs">
                {pkg.video.width && pkg.video.height ? `${pkg.video.width}×${pkg.video.height} · ` : ''}
                {fmtDuration(pkg.video.duration)} · {fmtBytes(pkg.video.size)}
              </span>
              <div className="row">
                <button className="btn sm ghost" onClick={() => videoInput.current?.click()}>
                  ↻
                </button>
                <button
                  className="btn sm ghost danger"
                  onClick={() => {
                    deleteFile(pkg.video!.id).catch(() => {});
                    set('video', undefined);
                  }}
                >
                  {t.remove}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="dropzone"
            onClick={() => videoInput.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) setVideo(f);
            }}
          >
            {busy === 'video' ? '…' : `🎬 ${t.videoDrop}`}
          </div>
        )}
        <input ref={videoInput} type="file" accept="video/*" hidden onChange={(e) => e.target.files?.[0] && setVideo(e.target.files[0])} />
      </Section>

      <Section title={t.covers} hint={t.coverHint}>
        <div className="cover-grid">
          {ASPECT_SLOTS.map((s) => (
            <CoverSlot key={s} slot={s} file={pkg.covers[s]} onUpload={(f) => setCover(s, f, f.name)} onRemove={() => removeCover(s)} />
          ))}
        </div>
        <div className="row wrap">
          <button className="btn sm" onClick={() => cropImageInput.current?.click()}>
            ✂ {t.cropFromImage}
          </button>
          <button className="btn sm" disabled={!pkg.video} onClick={openVideoCrop}>
            🎞 {t.cropFromVideo}
          </button>
        </div>
        <input
          ref={cropImageInput}
          data-testid="crop-image-input"
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setCrop({ kind: 'image', file: f });
            e.target.value = '';
          }}
        />
      </Section>

      <Section title={`${t.title} · ${t.description}`}>
        <label className="field">
          <span>
            {t.title} <em className="muted xs">{[...pkg.title].length}/100</em>
          </span>
          <input value={pkg.title} onChange={(e) => set('title', e.target.value)} />
        </label>
        <label className="field">
          <span>
            {t.description} <em className="muted xs">{[...pkg.description].length}</em>
          </span>
          <textarea rows={7} value={pkg.description} placeholder={t.descriptionPh} onChange={(e) => set('description', e.target.value)} />
        </label>
        <label className="field">
          <span>{t.hashtags}</span>
          <input
            value={hashtagDraft ?? pkg.hashtags.map((h) => `#${h}`).join(' ')}
            placeholder={t.hashtagsPh}
            onChange={(e) => setHashtagDraft(e.target.value)}
            onBlur={() => {
              if (hashtagDraft !== undefined) set('hashtags', parseHashtags(hashtagDraft));
              setHashtagDraft(undefined);
            }}
          />
        </label>
        <div className="chips">
          {pkg.hashtags.map((h) => (
            <span key={h} className="chip on">
              #{h}
              <button onClick={() => set('hashtags', pkg.hashtags.filter((x) => x !== h))}>×</button>
            </span>
          ))}
        </div>
        <label className="field">
          <span>
            {t.tags} <em className="muted xs">{pkg.tags.join(',').length}/500</em>
          </span>
          <input
            value={tagDraft ?? pkg.tags.join(', ')}
            placeholder={t.tagsPh}
            onChange={(e) => setTagDraft(e.target.value)}
            onBlur={() => {
              if (tagDraft !== undefined) set('tags', parseTags(tagDraft));
              setTagDraft(undefined);
            }}
          />
        </label>
      </Section>

      <Section title={t.options}>
        <Toggle checked={pkg.aiGenerated} onChange={(v) => set('aiGenerated', v)} label={`🤖 ${t.aiGenerated}`} />
        <Toggle
          checked={pkg.aiDisclosureText}
          disabled={!pkg.aiGenerated}
          onChange={(v) => set('aiDisclosureText', v)}
          label={<span className="muted">{t.aiDisclosure}</span>}
        />
        <Toggle checked={pkg.madeForKids} onChange={(v) => set('madeForKids', v)} label={t.madeForKids} />
        <label className="field inline">
          <span>{t.ytFormat}</span>
          <select value={pkg.youtubeFormat} onChange={(e) => set('youtubeFormat', e.target.value as ContentPackage['youtubeFormat'])}>
            <option value="auto">{t.ytAuto}</option>
            <option value="shorts">{t.ytShorts}</option>
            <option value="long">{t.ytLong}</option>
          </select>
        </label>
        <Toggle checked={pkg.schedule.enabled} onChange={(v) => set('schedule', { ...pkg.schedule, enabled: v })} label={`🗓 ${t.schedule}`} />
        {pkg.schedule.enabled && (
          <>
            <input type="datetime-local" value={pkg.schedule.datetime} onChange={(e) => set('schedule', { ...pkg.schedule, datetime: e.target.value })} />
            <p className="hint">{t.scheduleHint}</p>
          </>
        )}
      </Section>

      {crop && (
        <CoverCropper
          source={crop}
          initialSlot="16:9"
          onClose={() => setCrop(undefined)}
          onApply={async (res) => {
            for (const [slot, blob] of Object.entries(res) as [AspectSlot, Blob][]) {
              await setCover(slot, blob, `cover_${slot.replace(':', 'x')}.jpg`);
            }
          }}
        />
      )}
    </div>
  );
}
