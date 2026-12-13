/**
 * Maps the free-form sheets returned by the extraction model onto a canonical
 * structure keyed by VAS line codes ("Mã số", Circular 200/2014/TT-BTC and
 * Circular 202/2014/TT-BTC for consolidated statements).
 *
 * The code is the join key for every downstream calculation, so the mapper is
 * deliberately defensive: it also recovers codes that the model left inside a
 * "Mã số" column, ignores note-reference columns, and reports what it could
 * not map instead of guessing.
 */
import { normalizeCode, parseVNNumber, unitToMultiplier } from './parse';
import type {
  CashFlowMethod,
  ExtractedData,
  ExtractedSheet,
  FinancialStatements,
  LineItem,
  Statement,
  StatementType,
} from './types';

const CODE_HEADER = /mã\s*số|ma\s*so|^code$/i;
const NOTE_HEADER = /thuyết\s*minh|thuyet\s*minh|^tm$|^note/i;

export function detectStatementType(sheet: ExtractedSheet): StatementType {
  const declared = (sheet.sheetType || '').toLowerCase();
  if (declared === 'balance_sheet' || declared === 'income_statement' || declared === 'cash_flow') {
    return declared;
  }
  const name = sheet.sheetName.toLowerCase();
  if (/cân\s*đối|tình\s*hình\s*tài\s*chính|balance/.test(name)) return 'balance_sheet';
  if (/kết\s*quả|income|profit\s*(and|&)\s*loss/.test(name)) return 'income_statement';
  if (/lưu\s*chuyển|cash\s*flow/.test(name)) return 'cash_flow';
  return 'other';
}

/** Indices of the columns that hold reported amounts, in order (current period first). */
export function sheetValueColumns(sheet: ExtractedSheet): number[] {
  return findValueColumns(sheet, sheet.headers.findIndex((h) => CODE_HEADER.test((h || '').trim())));
}

/** Indices of the columns that hold reported amounts, in order. */
function findValueColumns(sheet: ExtractedSheet, codeCol: number): number[] {
  const width = Math.max(sheet.headers.length, ...sheet.rows.map((r) => r.cells.length));
  const cols: number[] = [];
  for (let c = 1; c < width; c++) {
    if (c === codeCol) continue;
    if (NOTE_HEADER.test((sheet.headers[c] || '').trim())) continue;
    let filled = 0;
    let numeric = 0;
    for (const row of sheet.rows) {
      const cell = (row.cells[c] ?? '').trim();
      if (!cell) continue;
      filled++;
      if (parseVNNumber(cell) !== null || /^[-–—]$/.test(cell)) numeric++;
    }
    if (filled > 0 && numeric / filled >= 0.6) cols.push(c);
  }
  return cols;
}

function mapSheet(
  sheet: ExtractedSheet,
  sheetIndex: number,
  type: Exclude<StatementType, 'other'>,
  warnings: string[],
): Statement {
  const codeCol = sheet.headers.findIndex((h) => CODE_HEADER.test((h || '').trim()));
  const valueCols = findValueColumns(sheet, codeCol);
  if (valueCols.length === 0) {
    warnings.push(`"${sheet.sheetName}": no numeric columns found.`);
  } else if (valueCols.length > 2) {
    warnings.push(
      `"${sheet.sheetName}": ${valueCols.length} numeric columns found; the first is read as the current period and the second as the prior period.`,
    );
  }

  const items: Record<string, LineItem> = {};
  let rowsWithoutCode = 0;

  sheet.rows.forEach((row, rowIndex) => {
    const code = normalizeCode(row.code) || (codeCol > 0 ? normalizeCode(row.cells[codeCol]) : '');
    if (!code) {
      if (valueCols.some((c) => parseVNNumber(row.cells[c]) !== null)) rowsWithoutCode++;
      return;
    }
    if (items[code]) {
      // Some reports list several sub-lines under one code (VNM FY2025 prints two cash flow lines
      // under 02 "Khấu hao" / "Phân bổ lợi thế thương mại" and two under 05). VAS adds lines that
      // share a code, so the amounts are summed. A row whose amounts equal the first row's is a
      // repeat (e.g. profit after tax "mang sang" carried to the next page) and is ignored.
      const prev = items[code];
      const vals = valueCols.map((c) => parseVNNumber(row.cells[c]));
      if (vals.every((v, i) => v === prev.values[i])) return;
      prev.values = prev.values.map((v, i) => (v === null && vals[i] === null ? null : (v ?? 0) + (vals[i] ?? 0)));
      warnings.push(`"${sheet.sheetName}": code ${code} appears more than once; the amounts are added.`);
      return;
    }
    items[code] = {
      code,
      label: (row.cells[0] || '').trim(),
      values: valueCols.map((c) => parseVNNumber(row.cells[c])),
      sheetIndex,
      rowIndex,
    };
  });

  if (rowsWithoutCode > 0) {
    warnings.push(
      `"${sheet.sheetName}": ${rowsWithoutCode} row(s) with amounts have no VAS code and are excluded from calculations.`,
    );
  }

  return {
    type,
    sheetIndex,
    sheetName: sheet.sheetName,
    periodLabels: valueCols.map((c) => (sheet.headers[c] || `Cột ${c + 1}`).trim()),
    items,
  };
}

/**
 * Indirect method cash flow statements put profit before tax on line 01 and
 * depreciation on line 02; the direct method puts cash receipts there.
 */
function detectCashFlowMethod(cf?: Statement): CashFlowMethod {
  if (!cf) return 'unknown';
  const l01 = (cf.items['01']?.label || '').toLowerCase();
  const l02 = (cf.items['02']?.label || '').toLowerCase();
  if (/khấu\s*hao|depreciation/.test(l02) || /lợi\s*nhuận|profit/.test(l01)) return 'indirect';
  if (/tiền\s*thu|receipt/.test(l01)) return 'direct';
  return 'unknown';
}

/**
 * Income statement lines that form B02-DN (Circular 200/2014, Appendix 2) prints as positive costs:
 * 02 revenue deductions, 11 COGS, 22 finance expenses (23 of which interest), 25 selling,
 * 26 G&A, 32 other expenses, 51 current tax, 52 deferred tax (positive = expense).
 */
export const IS_EXPENSE_CODES = ['02', '11', '22', '23', '25', '26', '32', '51', '52'];

/**
 * Some auditors' layouts print every expense in parentheses (MWG FY2025: COGS "(124.926...)",
 * deferred tax income "161.114..." without parentheses). Cost of goods sold is never negative under
 * B02-DN, so a negative line 11 identifies this layout; the cost lines are then sign-flipped to the
 * form's convention. Profit lines (10, 20, 30, 40, 50, 60) and 24 (share of associates' profit)
 * are signed results in both layouts and are left as printed. Returns true when it flipped.
 */
function normalizeExpenseSigns(is?: Statement): boolean {
  const cogs = is?.items['11']?.values.filter((v): v is number => v !== null) ?? [];
  if (!is || cogs.length === 0 || !cogs.every((v) => v <= 0) || !cogs.some((v) => v < 0)) return false;
  for (const code of IS_EXPENSE_CODES) {
    const item = is.items[code];
    if (item) item.values = item.values.map((v) => (v === null ? null : -v));
  }
  return true;
}

export function mapStatements(data: ExtractedData | null | undefined): FinancialStatements {
  const warnings: string[] = [];
  const result: FinancialStatements = {
    companyName: data?.companyName || '',
    unitLabel: data?.unit || 'VND',
    unitMultiplier: unitToMultiplier(data?.unit),
    cashFlowMethod: 'unknown',
    warnings,
  };
  if (!data?.dynamicSheets) return result;

  data.dynamicSheets.forEach((sheet, idx) => {
    const type = detectStatementType(sheet);
    if (type === 'other') return;
    const key = type === 'balance_sheet' ? 'balanceSheet' : type === 'income_statement' ? 'incomeStatement' : 'cashFlow';
    if (result[key]) {
      warnings.push(`More than one sheet looks like a ${type.replace('_', ' ')}; "${sheet.sheetName}" is ignored.`);
      return;
    }
    result[key] = mapSheet(sheet, idx, type, warnings);
  });

  for (const [key, label] of [
    ['balanceSheet', 'balance sheet'],
    ['incomeStatement', 'income statement'],
    ['cashFlow', 'cash flow statement'],
  ] as const) {
    if (!result[key]) warnings.push(`No ${label} found.`);
  }

  result.cashFlowMethod = detectCashFlowMethod(result.cashFlow);
  if (normalizeExpenseSigns(result.incomeStatement)) {
    warnings.push('Income statement prints expenses in parentheses; cost lines were turned positive (B02-DN convention) before checks and ratios.');
  }
  return result;
}
