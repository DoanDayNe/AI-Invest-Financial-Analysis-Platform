/**
 * Scores one extraction (the JSON the app's "extract" task returns) against a ground-truth file.
 *
 * Cell = one VAS line x one period (current, prior). A cell is
 *   - correct: the extracted amount equals the printed amount to the last VND. A dash is stored as 0
 *     in the ground truth; an extracted dash, empty cell or 0 all count as correct for it.
 *   - wrong:   an amount was extracted and differs (sign_only when only the sign differs).
 *   - missing: the line or the amount is absent.
 * Codes the ground truth does not have are counted as `extra` (not penalised in accuracy).
 *
 * Two views are reported:
 *   - reading: every row of every BS/IS/CF sheet the model returned, duplicates matched in order.
 *     This is the model's raw reading accuracy (the CV metric).
 *   - engine: what the app's own mapper keeps (first sheet per statement, first row per code), run
 *     through the app's identity checks. This is what a user of the app sees.
 */
import { detectStatementType, mapStatements, sheetValueColumns } from '../../src/finance/mapper';
import { normalizeCode, parseVNNumber } from '../../src/finance/parse';
import { runChecks } from '../../src/finance/checks';
import type { ExtractedData } from '../../src/finance/types';
import { lineKey, type Stmt, type Truth } from './truth';

const TYPE_TO_STMT: Record<string, Stmt> = { balance_sheet: 'BS', income_statement: 'IS', cash_flow: 'CF' };

export interface CellError {
  key: string;
  period: 'current' | 'prior';
  truth: number | null;
  extracted: number | null;
  kind: 'wrong' | 'sign_only' | 'missing';
}

export interface Score {
  cells: number;
  correct: number;
  wrong: number;
  sign_only: number;
  missing: number;
  extra_lines: number;
  accuracy: number;
  errors: CellError[];
  engine: { pass: number; fail: number; skipped: number; failed_ids: string[]; warnings: string[] };
}

/** Every coded row the model returned, keyed like the ground truth (BS.110, CF.02#2). */
export function readExtraction(data: ExtractedData): Map<string, [number | null, number | null, string]> {
  const out = new Map<string, [number | null, number | null, string]>();
  const seen = new Map<string, number>();
  for (const sheet of data.dynamicSheets ?? []) {
    const stmt = TYPE_TO_STMT[detectStatementType(sheet)];
    if (!stmt) continue;
    const cols = sheetValueColumns(sheet);
    for (const row of sheet.rows) {
      const code = normalizeCode(row.code);
      if (!code) continue;
      const base = `${stmt}.${code}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const raw = cols.map((c) => (row.cells[c] ?? '').trim());
      out.set(lineKey(stmt, code, n), [parseVNNumber(raw[0]), parseVNNumber(raw[1]), raw.join(' | ')]);
    }
  }
  return out;
}

export function score(truth: Truth, data: ExtractedData): Score {
  const got = readExtraction(data);
  const errors: CellError[] = [];
  let cells = 0;
  let correct = 0;
  const truthKeys = new Set<string>();
  for (const l of truth.lines) {
    const key = lineKey(l.statement, l.code, l.occurrence ?? 1);
    truthKeys.add(key);
    const e = got.get(key);
    (['current', 'prior'] as const).forEach((period, i) => {
      const t = i === 0 ? l.current : l.prior;
      if (t === null) return; // not printed in the report: not scored
      cells++;
      const x = e ? (e[i] as number | null) : null;
      if (x === t || (t === 0 && (x === null || x === 0) && e)) correct++;
      else if (x === null) errors.push({ key, period, truth: t, extracted: null, kind: 'missing' });
      else errors.push({ key, period, truth: t, extracted: x, kind: x === -t ? 'sign_only' : 'wrong' });
    });
  }
  const fs = mapStatements(data);
  const checks = runChecks(fs);
  return {
    cells,
    correct,
    wrong: errors.filter((e) => e.kind === 'wrong').length,
    sign_only: errors.filter((e) => e.kind === 'sign_only').length,
    missing: errors.filter((e) => e.kind === 'missing').length,
    extra_lines: [...got.keys()].filter((k) => !truthKeys.has(k)).length,
    accuracy: cells ? correct / cells : 0,
    errors,
    engine: {
      pass: checks.filter((c) => c.status === 'pass').length,
      fail: checks.filter((c) => c.status === 'fail').length,
      skipped: checks.filter((c) => c.status === 'skipped').length,
      failed_ids: checks.filter((c) => c.status === 'fail').map((c) => `${c.id}[${c.period}]`),
      warnings: fs.warnings,
    },
  };
}
