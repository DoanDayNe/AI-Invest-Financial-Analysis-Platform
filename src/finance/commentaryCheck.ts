/**
 * Checks the AI commentary against the numbers the code gave it.
 *
 * The analysis prompt (prompts.ts) tells the model to quote only figures that appear in the
 * data block. This module verifies that after the fact: every number in the commentary that
 * carries a unit (%, lần/x, ngày, tỷ/nghìn tỷ/triệu đồng, VND) must match, after rounding to the
 * precision the model wrote, a number of the same kind in the prompt. A number that matches
 * nothing is listed so the user can see it, instead of trusting it silently.
 *
 * Deliberately simple and conservative: bare integers (years, section numbers, line codes,
 * page numbers) are not checked, and sentences marked "[nguồn ngoài: ...]" (outside context the
 * prompt allows) are skipped. Signs are ignored because the text says "giảm 12,3%" where the
 * data says "-12,3%".
 */

export type QuantityKind = 'pct' | 'times' | 'days' | 'bn';

export interface Quantity {
  kind: QuantityKind;
  /** Value in the kind's base unit: percent points, times, days, billions of VND. */
  value: number;
  /** Decimal places as written, used for rounding tolerance. */
  decimals: number;
  /** Multiplier from the written unit to the base unit (1000 for "nghìn tỷ", 0.001 for "triệu"). */
  scale: number;
  text: string;
  index: number;
}

// number: 1.234.567,89 | 12,3 | 0.85 (some models answer with an English decimal point) | 123
const NUM = String.raw`[-+−]?\d{1,3}(?:\.\d{3})+(?:,\d+)?|[-+−]?\d+(?:[,.]\d+)?`;
const UNIT = String.raw`%|lần|x\b|ngày|nghìn\s+tỷ(?:\s+đồng)?|ngàn\s+tỷ(?:\s+đồng)?|tỷ(?:\s+đồng)?|triệu(?:\s+đồng)?|VND|VNĐ|đồng`;
const RE = new RegExp(String.raw`(${NUM})\s*(${UNIT})`, 'giu');

function parseNum(raw: string): { value: number; decimals: number } | null {
  let s = raw.replace('−', '-').replace('+', '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  // "0.85" stays an English decimal.
  const value = Number(s);
  if (!Number.isFinite(value)) return null;
  const dec = s.includes('.') ? s.split('.')[1].length : 0;
  return { value, decimals: dec };
}

export function extractQuantities(text: string): Quantity[] {
  const out: Quantity[] = [];
  for (const m of text.matchAll(RE)) {
    const n = parseNum(m[1]);
    if (!n) continue;
    const u = m[2].toLowerCase().replace(/\s+/g, ' ');
    let kind: QuantityKind;
    let scale = 1;
    if (u === '%') kind = 'pct';
    else if (u === 'lần' || u === 'x') kind = 'times';
    else if (u === 'ngày') kind = 'days';
    else if (u.startsWith('nghìn') || u.startsWith('ngàn')) { kind = 'bn'; scale = 1000; }
    else if (u.startsWith('triệu')) { kind = 'bn'; scale = 0.001; }
    else if (u === 'vnd' || u === 'vnđ' || u === 'đồng') { kind = 'bn'; scale = 1e-9; }
    else kind = 'bn';
    out.push({ kind, value: n.value * scale, decimals: n.decimals, scale, text: m[0], index: m.index ?? 0 });
  }
  return out;
}

/** True when `truth` rounded to the precision the commentary used equals the commentary value. */
export function matches(q: Quantity, truth: number): boolean {
  const a = Math.abs(truth) / q.scale; // truth in the unit the model wrote
  const v = Math.abs(q.value) / q.scale;
  const step = 10 ** -q.decimals;
  // Half a step plus a tiny epsilon for binary floating point.
  return Math.abs(a - v) <= step / 2 + 1e-9;
}

export interface CommentaryCheck {
  checked: number;
  /** Matches a number computed or copied by code (verified). */
  matched: number;
  /** Matches only a number in AI-written text that was fed back (e.g. the AI notes summary): traceable but not verified. */
  fromUnverified: number;
  unmatched: { text: string; context: string }[];
}

/** Sentences carrying outside information are exempt (prompt rule 6). */
function externalRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const re = /\[nguồn ngoài[^\]]*\]/giu;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    const start = Math.max(text.lastIndexOf('.', i - 1), text.lastIndexOf('\n', i - 1)) + 1;
    ranges.push([start, i + m[0].length]);
  }
  return ranges;
}

const pools = (text: string) => {
  const byKind = new Map<QuantityKind, number[]>();
  for (const t of extractQuantities(text)) byKind.set(t.kind, [...(byKind.get(t.kind) ?? []), t.value]);
  return byKind;
};

/**
 * @param sourceText numbers the code supplied (verified).
 * @param unverifiedText AI-written text that was also in the prompt, such as the notes summary.
 *   A number found only there is counted apart: the model copied it faithfully, but the notes
 *   reader may itself have misread the PDF.
 */
export function checkCommentary(commentary: string, sourceText: string, unverifiedText = ''): CommentaryCheck {
  const byKind = pools(sourceText);
  const weak = pools(unverifiedText);
  const skip = externalRanges(commentary);
  const result: CommentaryCheck = { checked: 0, matched: 0, fromUnverified: 0, unmatched: [] };
  for (const q of extractQuantities(commentary)) {
    if (skip.some(([a, b]) => q.index >= a && q.index <= b)) continue;
    result.checked++;
    const pool = byKind.get(q.kind) ?? [];
    if (pool.some((v) => matches(q, v))) result.matched++;
    else if ((weak.get(q.kind) ?? []).some((v) => matches(q, v))) result.fromUnverified++;
    else {
      const from = Math.max(0, q.index - 60);
      result.unmatched.push({ text: q.text, context: commentary.slice(from, q.index + q.text.length + 30).replace(/\s+/g, ' ').trim() });
    }
  }
  return result;
}
