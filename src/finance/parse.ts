/**
 * Number and code parsing for Vietnamese financial statements (VAS).
 *
 * Vietnamese statements write 9.000.000.000 for nine billion (dot = thousands
 * separator, comma = decimal separator) and show negatives in parentheses.
 * The parser also accepts English formatting so that hand edits in the UI do
 * not silently break the engine.
 */

const DASHES = new Set(['-', '–', '—', '']);

/**
 * Parse a reported amount. Returns null when the cell holds no number
 * (empty, a dash, a note reference such as "V.1", or free text).
 */
export function parseVNNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;

  let s = String(raw).replace(/[\s ]/g, '');
  if (DASHES.has(s)) return null;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let normalized: string;

  if (lastDot >= 0 && lastComma >= 0) {
    // Both present: whichever comes last is the decimal separator.
    normalized =
      lastComma > lastDot
        ? s.replace(/\./g, '').replace(',', '.') // VN: 1.234,5
        : s.replace(/,/g, ''); // EN: 1,234.5
  } else if (lastDot >= 0) {
    normalized = isThousandsGrouping(s, '.') ? s.replace(/\./g, '') : s;
  } else if (lastComma >= 0) {
    normalized = isThousandsGrouping(s, ',') ? s.replace(/,/g, '') : s.replace(',', '.');
  } else {
    normalized = s;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

/**
 * A separator is a thousands separator when it appears more than once, or
 * once followed by exactly three digits (VAS default: "1.234" = 1234).
 */
function isThousandsGrouping(s: string, sep: '.' | ','): boolean {
  const parts = s.split(sep);
  if (parts.length > 2) return parts.slice(1).every((p) => p.length === 3);
  return parts[1].length === 3;
}

/**
 * Normalise a VAS line code ("Mã số"). Income statement and cash flow codes
 * are two digits ("01", "02"), balance sheet codes three digits ("110"),
 * some carry a letter suffix ("411a"). Returns '' when the text is not a code.
 */
export function normalizeCode(raw: string | null | undefined): string {
  if (!raw) return '';
  const s = String(raw).replace(/[\s ]/g, '').toLowerCase();
  if (!/^\d{1,3}[a-z]?$/.test(s)) return '';
  const digits = s.match(/^\d+/)![0];
  const suffix = s.slice(digits.length);
  return (digits.length === 1 ? `0${digits}` : digits) + suffix;
}

/** Multiplier from the reported unit to VND. */
export function unitToMultiplier(unit: string | null | undefined): number {
  const u = (unit || '').toLowerCase();
  if (/tỷ|ty dong|billion/.test(u)) return 1e9;
  if (/triệu|trieu|million/.test(u)) return 1e6;
  if (/nghìn|ngàn|nghin|ngan|thousand/.test(u)) return 1e3;
  return 1;
}
