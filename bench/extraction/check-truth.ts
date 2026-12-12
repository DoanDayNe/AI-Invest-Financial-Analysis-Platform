/**
 * Runs the app's accounting identity checks on every ground-truth file, plus the file's own
 * extra identities. Usage: npx tsx bench/extraction/check-truth.ts
 */
import { readdirSync } from 'node:fs';
import { checkExtra, checkLines, loadTruth, normalizedLines } from './truth';

const dir = new URL('./ground-truth/', import.meta.url).pathname;
let bad = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  const t = loadTruth(dir + f);
  const res = checkLines(normalizedLines(t));
  const covered = new Set((t.extra_identities ?? []).map((x) => x.target.replace('.', '-')));
  const fail = res.filter((r) => r.status === 'fail');
  const realFail = fail.filter((r) => !covered.has(r.id));
  const extraFail = checkExtra(t);
  const pass = res.filter((r) => r.status === 'pass').length;
  console.log(
    `${t.ticker}: ${t.lines.length} lines, ${t.lines.length * 2} cells, app identities ${pass} pass / ${fail.length} fail` +
      (t.extra_identities?.length ? `, extra identities ${t.extra_identities.length * 2 - extraFail.length}/${t.extra_identities.length * 2} pass` : ''),
  );
  for (const r of fail) console.log(`  ${covered.has(r.id) ? 'engine gap (see extra_identities)' : 'FAIL'} ${r.id} [${r.period}] ${r.reported} vs ${r.computed}`);
  for (const m of extraFail) console.log(`  FAIL extra ${m}`);
  bad += realFail.length + extraFail.length;
}
process.exit(bad ? 1 : 0);
