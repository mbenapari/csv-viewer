// Prints desktop app downloads: lifetime totals from GitHub, and the change over the last 7 and 30 days
// from the daily history that .github/workflows/download-stats.yml keeps on the `stats` branch.
// Usage: npm run stats

const REPO = 'mbenapari/csv-viewer';
const HEADERS = { 'User-Agent': 'plain-csv-stats', Accept: 'application/vnd.github+json' };

const platform = (file) =>
  /mac-arm64/.test(file) ? 'macOS (Apple Silicon)'
  : /mac-x64/.test(file) ? 'macOS (Intel)'
  : /windows/.test(file) ? 'Windows'
  : /\.AppImage$/.test(file) ? 'Linux (AppImage)'
  : /\.deb$/.test(file) ? 'Linux (.deb)'
  : 'Other';

async function totalsNow() {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, { headers: HEADERS });
  if (!res.ok) throw new Error(`GitHub API: ${res.status} ${res.statusText}`);
  const totals = new Map();
  for (const rel of await res.json()) {
    for (const a of rel.assets) {
      if (a.name.endsWith('.blockmap') || a.name.endsWith('.yml')) continue;
      const p = platform(a.name);
      totals.set(p, (totals.get(p) || 0) + a.download_count);
    }
  }
  return totals;
}

// Returns Map(date -> Map(platform -> total)), or null if the history doesn't exist yet.
async function history() {
  const res = await fetch(`https://raw.githubusercontent.com/${REPO}/stats/downloads.csv`, { headers: HEADERS });
  if (!res.ok) return null;
  const byDate = new Map();
  for (const line of (await res.text()).trim().split('\n').slice(1)) {
    const [date, , file, count] = line.split(',').map((v) => v.replace(/^"|"$/g, ''));
    if (!byDate.has(date)) byDate.set(date, new Map());
    const day = byDate.get(date), p = platform(file);
    day.set(p, (day.get(p) || 0) + Number(count));
  }
  return byDate;
}

// The latest recorded day on or before `daysAgo` days ago.
function snapshotBefore(hist, daysAgo) {
  const cutoff = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
  const dates = [...hist.keys()].filter((d) => d <= cutoff).sort();
  return dates.length ? hist.get(dates[dates.length - 1]) : null;
}

const now = await totalsNow();
const hist = await history();
const week = hist && snapshotBefore(hist, 7);
const month = hist && snapshotBefore(hist, 30);

const rows = [...now.entries()].sort((a, b) => b[1] - a[1]);
const grand = rows.reduce((s, [, n]) => s + n, 0);
const diff = (snap, p) => (snap ? `+${now.get(p) - (snap.get(p) || 0)}` : '–');
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);

console.log(`\nPlain CSV downloads (${REPO})\n`);
console.log(`${pad('Platform', 24)}${lpad('Total', 8)}${lpad('7 days', 9)}${lpad('30 days', 9)}`);
for (const [p, n] of rows) console.log(`${pad(p, 24)}${lpad(n, 8)}${lpad(diff(week, p), 9)}${lpad(diff(month, p), 9)}`);
const sumSnap = (snap) => (snap ? `+${grand - [...snap.values()].reduce((s, n) => s + n, 0)}` : '–');
console.log(`${pad('All', 24)}${lpad(grand, 8)}${lpad(sumSnap(week), 9)}${lpad(sumSnap(month), 9)}`);
if (!hist) console.log('\nNo daily history yet. The "Download stats" workflow records it once a day on the stats branch.');
else if (!week) console.log('\nThe 7- and 30-day columns fill in once the history is old enough.');
console.log('\nVisits and in-app usage: https://mbenapari.goatcounter.com\n');
