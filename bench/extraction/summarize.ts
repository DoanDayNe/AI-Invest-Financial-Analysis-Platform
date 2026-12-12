/**
 * Aggregates bench/extraction/results/*.jsonl into a Markdown table.
 * Usage: npx tsx bench/extraction/summarize.ts [label ...]
 */
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('./results/', import.meta.url).pathname;
const labels = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => f.replace(/\.jsonl$/, ''));

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(2)}%` : 'n/a');
console.log('| Label | Report | Runs OK | Cells | Correct | Wrong | Sign only | Missing | Cell accuracy | Runs with all checks passing | Runs with an error that every check missed |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const label of labels) {
  const recs = readFileSync(`${dir}${label}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const groups = new Map<string, any[]>();
  for (const r of recs) groups.set(r.ticker, [...(groups.get(r.ticker) ?? []), r]);
  const tot = { runs: 0, ok: 0, cells: 0, correct: 0, wrong: 0, sign: 0, missing: 0, clean: 0, silent: 0 };
  const row = (name: string, rs: any[]) => {
    const ok = rs.filter((r) => r.final_score);
    const sum = (k: string) => ok.reduce((s, r) => s + r.final_score[k], 0);
    const clean = ok.filter((r) => r.final_score.engine.fail === 0).length;
    const silent = ok.filter((r) => r.final_score.engine.fail === 0 && r.final_score.correct < r.final_score.cells).length;
    const c = { cells: sum('cells'), correct: sum('correct'), wrong: sum('wrong'), sign: sum('sign_only'), missing: sum('missing') };
    Object.assign(tot, { runs: tot.runs + rs.length, ok: tot.ok + ok.length, cells: tot.cells + c.cells, correct: tot.correct + c.correct, wrong: tot.wrong + c.wrong, sign: tot.sign + c.sign, missing: tot.missing + c.missing, clean: tot.clean + clean, silent: tot.silent + silent });
    console.log(`| ${label} | ${name} | ${ok.length}/${rs.length} | ${c.cells} | ${c.correct} | ${c.wrong} | ${c.sign} | ${c.missing} | ${pct(c.correct, c.cells)} | ${clean}/${ok.length} | ${silent}/${ok.length} |`);
  };
  for (const [t, rs] of [...groups].sort()) row(t, rs);
  console.log(`| **${label}** | **all** | ${tot.ok}/${tot.runs} | ${tot.cells} | ${tot.correct} | ${tot.wrong} | ${tot.sign} | ${tot.missing} | **${pct(tot.correct, tot.cells)}** | ${tot.clean}/${tot.ok} | ${tot.silent}/${tot.ok} |`);
}
