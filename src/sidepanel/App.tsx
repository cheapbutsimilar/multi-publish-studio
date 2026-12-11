import { useState } from 'react';
import { PLATFORMS } from '../shared/platforms';
import type { PlatformJob } from '../shared/types';
import { Dashboard } from './components/Dashboard';
import { PackageEditor } from './components/PackageEditor';
import { PlatformPanel } from './components/PlatformPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { usePackages, useJobs, useSettings } from './hooks';
import { DICTS, I18nContext } from './i18n';

type Tab = 'package' | 'platforms' | 'dashboard' | 'settings';

export function App() {
  const { settings, save } = useSettings();
  const P = usePackages();
  const jobs = useJobs();
  const [tab, setTab] = useState<Tab>('package');
  const t = DICTS[settings.language] ?? DICTS.ko;

  const jobList = Object.values(jobs).filter(Boolean) as PlatformJob[];
  const active = jobList.filter((j) => j.status === 'filling' || j.status === 'opening').length;
  const failed = jobList.filter((j) => j.status === 'failed').length;

  const tabs: [Tab, string, string?][] = [
    ['package', `📦 ${t.tabPackage}`],
    ['platforms', `🚀 ${t.tabPlatforms}`],
    ['dashboard', `📊 ${t.tabDashboard}`, active ? String(active) : failed ? '!' : undefined],
    ['settings', '⚙'],
  ];

  return (
    <I18nContext.Provider value={t}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <img src="icons/icon32.png" alt="" width={22} height={22} />
            <div>
              <b>Content Publisher</b>
              <small>{t.appTagline}</small>
            </div>
          </div>
          <div className="plat-strip" aria-hidden>
            {Object.values(PLATFORMS).map((p) => (
              <span key={p.id} className={`dot ${P.active?.targets[p.id] ? 'on' : ''}`} style={{ background: p.color }} title={p.name} />
            ))}
          </div>
        </header>
        <nav className="tabs">
          {tabs.map(([id, label, badge]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              {label}
              {badge && <span className={`tab-badge ${badge === '!' ? 'danger' : ''}`}>{badge}</span>}
            </button>
          ))}
        </nav>
        <main className="content">
          {!P.loaded || !P.active ? (
            <p className="empty">…</p>
          ) : tab === 'package' ? (
            <PackageEditor
              pkg={P.active}
              pkgs={P.pkgs}
              savedAt={P.savedAt}
              update={P.update}
              select={P.select}
              create={() => P.create()}
              duplicate={P.duplicate}
              remove={P.remove}
            />
          ) : tab === 'platforms' ? (
            <PlatformPanel pkg={P.active} settings={settings} update={P.update} flush={P.flush} onStarted={() => setTab('dashboard')} />
          ) : tab === 'dashboard' ? (
            <Dashboard jobs={jobs} />
          ) : (
            <SettingsPanel settings={settings} save={save} />
          )}
        </main>
      </div>
    </I18nContext.Provider>
  );
}
