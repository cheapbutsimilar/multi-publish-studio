// Sanity checks on the built extension so `npm run build` fails loudly on a broken bundle.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = 'dist';
const errors = [];
const must = (cond, msg) => cond || errors.push(msg);

const manifestPath = join(dist, 'manifest.json');
must(existsSync(manifestPath), 'dist/manifest.json missing');
const m = JSON.parse(readFileSync(manifestPath, 'utf8'));

must(m.manifest_version === 3, 'manifest_version must be 3');
const referenced = [
  m.background?.service_worker,
  m.side_panel?.default_path,
  ...Object.values(m.icons ?? {}),
  ...Object.values(m.action?.default_icon ?? {}),
  ...(m.content_scripts ?? []).flatMap((c) => c.js ?? []),
  ...(m.web_accessible_resources ?? []).flatMap((w) => w.resources.filter((r) => !r.includes('*'))),
  m.default_locale ? `_locales/${m.default_locale}/messages.json` : undefined,
].filter(Boolean);
for (const f of referenced) must(existsSync(join(dist, f)), `referenced file missing: ${f}`);

const content = readFileSync(join(dist, 'content.js'), 'utf8');
must(!/^\s*import\s|^\s*export\s/m.test(content), 'content.js must not contain ES module syntax');

for (const html of ['sidepanel.html', 'bridge.html']) {
  const src = readFileSync(join(dist, html), 'utf8');
  must(!/<script[^>]*>[^<]+<\/script>/.test(src), `${html} has an inline script (blocked by MV3 CSP)`);
  for (const [, ref] of src.matchAll(/(?:src|href)="\.?\/?([^"]+)"/g)) {
    if (/^https?:/.test(ref)) errors.push(`${html} loads remote resource ${ref}`);
    else must(existsSync(join(dist, ref)), `${html} references missing ${ref}`);
  }
}

if (errors.length) {
  console.error('✗ dist verification failed:\n  - ' + errors.join('\n  - '));
  process.exit(1);
}
const size = (f) => (statSync(join(dist, f)).size / 1024).toFixed(1) + ' KB';
console.log(`✓ dist verified — manifest v${m.version}, background.js ${size('background.js')}, content.js ${size('content.js')}`);
