import { PLATFORMS } from '../../shared/platforms';
import { STEP_ORDER, type PlatformJob, type StepState } from '../../shared/types';
import type { JobMap } from '../../shared/storage';
import { send } from '../hooks';
import { noteText, useT, type Dict } from '../i18n';
import { CopyButton } from './ui';

const ICON: Record<StepState['status'], string> = {
  pending: '○',
  running: '◐',
  done: '✓',
  failed: '✕',
  skipped: '–',
  manual: '✋',
};

function stepLabel(t: Dict, id: string) {
  return (t as unknown as Record<string, string>)[`step_${id}`] ?? id;
}

export function problemLog(t: Dict, job: PlatformJob, all = false): string {
  const info = PLATFORMS[job.platform];
  const lines = [
    `# Content Publisher — ${info.name}`,
    `status: ${job.status}`,
    `url: ${job.url ?? '-'}`,
    `started: ${new Date(job.startedAt).toISOString()}`,
    `userAgent: ${navigator.userAgent}`,
    '',
    '## steps',
  ];
  for (const id of STEP_ORDER) {
    const s = job.steps[id];
    if (!s) continue;
    if (!all && s.status !== 'failed') continue;
    lines.push(`- [${s.status}] ${id}${s.note ? ` (${s.note})` : ''}${s.error ? ` — ${s.error}` : ''}`);
    if (s.tried?.length) lines.push(...s.tried.map((x) => `    tried: ${x}`));
  }
  lines.push('', '## log');
  for (const e of job.log.filter((e) => all || e.level !== 'info')) {
    lines.push(`${new Date(e.at).toLocaleTimeString()} ${e.level.toUpperCase()}${e.step ? ` [${e.step}]` : ''} ${e.message}${e.detail ? `\n    ${e.detail.replace(/\n/g, '\n    ')}` : ''}`);
  }
  void t;
  return lines.join('\n');
}

function JobCard({ job }: { job: PlatformJob }) {
  const t = useT();
  const info = PLATFORMS[job.platform];
  const steps = STEP_ORDER.map((id) => job.steps[id]).filter(Boolean);
  const counted = steps.filter((s) => s.status !== 'skipped');
  const done = counted.filter((s) => s.status === 'done' || s.status === 'manual').length;
  const hasFail = steps.some((s) => s.status === 'failed');
  const statusLabel = (t as unknown as Record<string, string>)[`st_${job.status}`] ?? job.status;

  return (
    <div className={`job st-${job.status}`} style={{ ['--pc' as string]: info.color }}>
      <header className="job-h">
        <span className="plat-dot" />
        <b>{info.name}</b>
        <span className={`badge st-${job.status}`}>
          {job.status === 'waiting' ? '⏸ ' : job.status === 'filling' || job.status === 'opening' ? '⏳ ' : ''}
          {statusLabel}
        </span>
      </header>
      <div className="progress">
        <div style={{ width: `${counted.length ? (done / counted.length) * 100 : 0}%` }} />
      </div>
      <ul className="checklist">
        {steps.map((s) => (
          <li key={s.id} className={`s-${s.status}`} title={s.error ?? ''}>
            <span className="ic">{ICON[s.status]}</span>
            <span className="lbl">{stepLabel(t, s.id)}</span>
            {(s.note || s.error) && <span className="note">{s.error ? s.error : noteText(t, s.note)}</span>}
          </li>
        ))}
      </ul>
      <footer className="row wrap">
        <button className="btn sm" disabled={job.tabId === undefined} onClick={() => send({ type: 'FOCUS', platform: job.platform })}>
          👁 {t.focusTab}
        </button>
        <button className="btn sm" onClick={() => send({ type: 'RETRY', platform: job.platform, mode: 'failed' })}>
          ↻ {t.retryFailed}
        </button>
        <button className="btn sm ghost" onClick={() => send({ type: 'RETRY', platform: job.platform, mode: 'all' })}>
          ⟲ {t.retryAll}
        </button>
        {(hasFail || job.log.some((l) => l.level !== 'info')) && <CopyButton text={() => problemLog(t, job)} label={`📋 ${t.copyLog}`} />}
      </footer>
    </div>
  );
}

export function Dashboard({ jobs }: { jobs: JobMap }) {
  const t = useT();
  const list = Object.values(jobs).filter(Boolean) as PlatformJob[];
  if (!list.length) return <p className="empty">{t.noJobs}</p>;
  const running = list.some((j) => j.status === 'filling' || j.status === 'opening');
  const allWaiting = list.every((j) => j.status === 'waiting');
  return (
    <div className="stack">
      {allWaiting && <div className="banner ok">✅ {t.publishReminder}</div>}
      <div className="row wrap">
        {running && (
          <button className="btn sm danger" onClick={() => send({ type: 'CANCEL' })}>
            ■ {t.cancelAll}
          </button>
        )}
        <CopyButton text={() => list.map((j) => problemLog(t, j, true)).join('\n\n')} label={`📋 ${t.copyAllLogs}`} />
        <button className="btn sm ghost" onClick={() => send({ type: 'CLEAR_JOBS' })}>
          {t.clearJobs}
        </button>
      </div>
      {list.map((j) => (
        <JobCard key={j.platform} job={j} />
      ))}
    </div>
  );
}
