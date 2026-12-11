/** Shapes shared by the extraction step, the mapper and the analytics engine. */

export type StatementType = 'balance_sheet' | 'income_statement' | 'cash_flow' | 'other';

/** One row as returned by the extraction model and edited by the user. */
export interface ExtractedRow {
  indentLevel: number;
  /** VAS line code ("Mã số"), e.g. "110", "01". Empty when the row has none. */
  code?: string;
  /** cells[0] is the line label, the rest follow `headers`. */
  cells: string[];
}

export interface ExtractedSheet {
  sheetName: string;
  sheetType?: StatementType | string;
  headers: string[];
  rows: ExtractedRow[];
}

export interface ExtractedData {
  companyName: string;
  /** Reporting unit as printed on the statements, e.g. "VND", "triệu VND". */
  unit?: string;
  dynamicSheets: ExtractedSheet[];
}

/** A line item after mapping, with values in the reported unit. */
export interface LineItem {
  code: string;
  label: string;
  /** values[0] = current period, values[1] = prior period (VAS column order). */
  values: (number | null)[];
  sheetIndex: number;
  rowIndex: number;
}

export interface Statement {
  type: Exclude<StatementType, 'other'>;
  sheetIndex: number;
  sheetName: string;
  periodLabels: string[];
  items: Record<string, LineItem>;
}

export type CashFlowMethod = 'indirect' | 'direct' | 'unknown';

export interface FinancialStatements {
  companyName: string;
  unitLabel: string;
  /** Multiply reported values by this to get VND. */
  unitMultiplier: number;
  balanceSheet?: Statement;
  incomeStatement?: Statement;
  cashFlow?: Statement;
  cashFlowMethod: CashFlowMethod;
  warnings: string[];
}

export type PeriodKey = 'current' | 'prior';
export const PERIOD_INDEX: Record<PeriodKey, number> = { current: 0, prior: 1 };
