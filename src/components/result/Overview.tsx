import type { FinancialStatements } from '../../finance/types';
import type { RatioResult, RatioUnit } from '../../finance/ratios';
import type { ScoreResult } from '../../finance/scores';
import type { Insight } from '../../finance/insights';
import type { Lens } from '../../finance/prompts';

/**
 * Step 3 overview: a dashboard of numbers that the engine already computed.
 * Nothing here calculates a ratio; it only picks, formats and lays out results.
 */

// Display-time formatting only (design rule 4: values stay raw internally).
const vi = (x: number, d: number) => x.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
export function fmt(value: number | null, unit: RatioUnit | 'score'): string {
  if (value === null) return 'N/A';
  switch (unit) {
    case '%':
      return `${vi(value * 100, 1)}%`;
    case 'x':
      return `${vi(value, 2)}x`;
    case 'days':
      return vi(value, 1);
    case 'VND':
      return vi(value / 1e9, 0);
    case 'score':
      return vi(value, 2);
  }
}

/** Which direction is better for the reader. null = no judgement (shown neutral). */
const BETTER: Record<string, 'up' | 'down' | null> = {
  current_ratio: 'up', quick_ratio: 'up', cash_ratio: 'up',
  liabilities_to_assets: 'down', debt_to_equity: 'down', net_debt: 'down', interest_coverage: 'up', net_debt_to_ebitda: 'down',
  gross_margin: 'up', operating_margin: 'up', net_margin: 'up', roa: 'up', roe: 'up',
  asset_turnover: 'up', dso: 'down', dio: 'down', dpo: null, ccc: 'down',
  cfo_to_net_income: 'up', ebitda: 'up',
};

type Kpi = { kind: 'ratio'; id: string; label?: string } | { kind: 'score'; id: string; label?: string };
const KPIS: Record<Lens, Kpi[]> = {
  credit: [
    { kind: 'score', id: 'dscr', label: 'DSCR' },
    { kind: 'ratio', id: 'interest_coverage', label: 'EBIT / lãi vay' },
    { kind: 'ratio', id: 'net_debt_to_ebitda' },
    { kind: 'ratio', id: 'current_ratio' },
    { kind: 'ratio', id: 'debt_to_equity' },
    { kind: 'ratio', id: 'cfo_to_net_income' },
  ],
  investment: [
    { kind: 'ratio', id: 'roe' },
    { kind: 'ratio', id: 'roa' },
    { kind: 'ratio', id: 'gross_margin' },
    { kind: 'ratio', id: 'net_margin' },
    { kind: 'ratio', id: 'asset_turnover' },
    { kind: 'ratio', id: 'cfo_to_net_income' },
  ],
};

/** Ratio groups in reading order for each lens. */
const GROUP_ORDER: Record<Lens, string[]> = {
  credit: ['Đòn bẩy & khả năng trả nợ', 'Thanh khoản', 'Chất lượng dòng tiền', 'Sinh lời', 'Hiệu quả hoạt động'],
  investment: ['Sinh lời', 'Hiệu quả hoạt động', 'Chất lượng dòng tiền', 'Đòn bẩy & khả năng trả nợ', 'Thanh khoản'],
};

const TONE_TEXT = { good: 'text-emerald-700', watch: 'text-amber-700', bad: 'text-red-700', na: 'text-slate-500' } as const;

function Delta({ cur, prior, better }: { cur: number | null; prior: number | null; better: 'up' | 'down' | null }) {
  if (cur === null || prior === null || cur === prior) return null;
  const rising = cur > prior;
  const good = better === null ? null : (better === 'up') === rising;
  const cls = good === null ? 'text-slate-600' : good ? 'text-emerald-700' : 'text-amber-700';
  return <span className={`font-semibold ${cls}`} aria-label={rising ? 'tăng' : 'giảm'}>{rising ? '↑' : '↓'}</span>;
}

function MiniBars({ cur, prior }: { cur: number | null; prior: number | null }) {
  if (cur === null || prior === null) return null;
  const max = Math.max(Math.abs(cur), Math.abs(prior)) || 1;
  const h = (v: number) => `${Math.max(8, (Math.abs(v) / max) * 100)}%`;
  return (
    <div className="flex items-end justify-end gap-[3px] h-[18px]" aria-hidden="true">
      <i className="block w-2 rounded-t-sm bg-[#C7D0DD]" style={{ height: h(prior) }} />
      <i className="block w-2 rounded-t-sm bg-brand-600" style={{ height: h(cur) }} />
    </div>
  );
}

// Short labels for the engine's notes; the full note stays in the tooltip.
const SHORT_REASON: Record<string, string> = {
  'Cần số dư đầu kỳ của năm trước': 'cần số dư năm trước',
  'Thiếu số liệu hoặc mẫu số bằng 0': 'thiếu số liệu',
  'Cần LCTT phương pháp gián tiếp (dòng 02)': 'cần LCTT gián tiếp',
};
function NA({ reason }: { reason?: string }) {
  const short = reason ? SHORT_REASON[reason] ?? reason : '';
  return (
    <span title={reason} className="text-[11px] text-slate-500 border-b border-dotted border-slate-400 cursor-help whitespace-nowrap">
      N/A{short ? ` · ${short}` : ''}
    </span>
  );
}

export default function Overview({ fs, ratios, scores, insights, lens }: { fs: FinancialStatements; ratios: RatioResult[]; scores: ScoreResult[]; insights: Insight[]; lens: Lens }) {
  const ratio = (id: string) => ratios.find((r) => r.id === id);
  const score = (id: string) => scores.find((s) => s.id === id);
  const curLabel = ratios[0]?.values[0]?.periodLabel ?? 'Kỳ này';
  const priorLabel = ratios[0]?.values[1]?.periodLabel ?? 'Kỳ trước';

  // Business results straight from the mapped statements (IS 10, IS 60) plus engine EBITDA.
  const line = (code: string, i: 0 | 1) => {
    const v = fs.incomeStatement?.items[code]?.values[i];
    return typeof v === 'number' ? v * fs.unitMultiplier : null;
  };
  const ebitda = ratio('ebitda');
  const business = [
    { label: 'Doanh thu thuần', code: 'IS 10', cur: line('10', 0), prior: line('10', 1) },
    { label: 'EBITDA', code: 'LNTT + lãi vay + KH', cur: ebitda?.values[0].value ?? null, prior: ebitda?.values[1].value ?? null },
    { label: 'Lợi nhuận sau thuế', code: 'IS 60', cur: line('60', 0), prior: line('60', 1) },
  ];

  // The data-reliability line is already the badge in the top bar; scores have their own card.
  const scoreNames = new Set(scores.filter((s) => s.indicative).map((s) => s.name));
  const keyPoints = insights.filter((it) => it.topic !== 'Độ tin cậy số liệu' && !scoreNames.has(it.topic)).slice(0, 6);

  const groups = GROUP_ORDER[lens]
    .map((g) => ({ name: g, rows: ratios.filter((r) => r.group === g && r.unit !== 'VND') }))
    .filter((g) => g.rows.length);
  const refScores = scores.filter((s) => s.indicative);

  return (
    <div className="flex flex-col gap-5">
      {/* KPI strip */}
      <section aria-label="Chỉ số chính" className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y lg:divide-y-0 divide-slate-100 overflow-hidden">
        {KPIS[lens].map((k) => {
          if (k.kind === 'score') {
            const s = score(k.id);
            if (!s) return null;
            return (
              <div key={k.id} className="p-4">
                <div className="text-xs text-slate-500">{k.label ?? s.name}</div>
                <div className="text-2xl font-semibold tabular-nums mt-1.5">{s.value === null ? <NA reason={s.blocked ? 'kiểm tra kế toán lệch' : `thiếu ${s.missing.join(', ')}`} /> : fmt(s.value, s.unit === 'score' ? 'score' : s.unit)}</div>
                <div className={`text-xs mt-1 ${TONE_TEXT[s.zone.tone]}`}>{s.zone.label}</div>
              </div>
            );
          }
          const r = ratio(k.id);
          if (!r) return null;
          const [cur, prior] = [r.values[0], r.values[1]];
          return (
            <div key={k.id} className="p-4">
              <div className="text-xs text-slate-500">{k.label ?? r.name}</div>
              <div className="text-2xl font-semibold tabular-nums mt-1.5">{cur.value === null ? <NA reason={cur.note} /> : fmt(cur.value, r.unit)}</div>
              <div className="text-xs mt-1 text-slate-500">
                {prior.value === null ? <span title={prior.note}>{priorLabel}: chưa tính được</span> : <><Delta cur={cur.value} prior={prior.value} better={BETTER[r.id] ?? null} /> từ {fmt(prior.value, r.unit)}</>}
              </div>
            </div>
          );
        })}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Business results */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Kết quả kinh doanh <span className="font-normal text-slate-500">· tỷ đồng</span></h2>
            <div className="flex gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#C7D0DD]" />{priorLabel}</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-brand-600" />{curLabel}</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-6">
            {business.map((b) => {
              const max = Math.max(Math.abs(b.cur ?? 0), Math.abs(b.prior ?? 0)) || 1;
              const growth = b.cur !== null && b.prior ? b.cur / b.prior - 1 : null;
              return (
                <div key={b.label} className="flex flex-col gap-2">
                  <div className="flex justify-between text-xs gap-2">
                    <span className="font-medium text-slate-700" title={b.code}>{b.label}</span>
                    {growth !== null && <span className={`font-semibold ${growth >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>{growth >= 0 ? '+' : ''}{vi(growth * 100, 1)}%</span>}
                  </div>
                  <div className="h-36 flex items-end gap-2.5 border-b border-slate-300 px-4">
                    {b.prior !== null ? <div className="flex-1 rounded-t bg-[#C7D0DD]" style={{ height: `${(Math.abs(b.prior) / max) * 100}%` }} /> : <div className="flex-1 h-full rounded bg-[repeating-linear-gradient(45deg,#f1f5f9_0_6px,#e2e8f0_6px_12px)]" title="Không có số kỳ trước" />}
                    {b.cur !== null ? <div className="flex-1 rounded-t bg-brand-600" style={{ height: `${(Math.abs(b.cur) / max) * 100}%` }} /> : <div className="flex-1 h-full rounded bg-[repeating-linear-gradient(45deg,#f1f5f9_0_6px,#e2e8f0_6px_12px)]" title="Không có số kỳ này" />}
                  </div>
                  <div className="flex justify-between text-xs tabular-nums text-slate-600 px-2">
                    <span>{b.prior === null ? 'N/A' : fmt(b.prior, 'VND')}</span>
                    <span className="font-semibold text-slate-900">{b.cur === null ? 'N/A' : fmt(b.cur, 'VND')}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Key points (written by code) */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-2">
          <div className="flex justify-between items-center">
            <h2 className="text-sm font-semibold text-slate-900">Điểm chính</h2>
            <span className="text-xs text-slate-500">tính bằng code</span>
          </div>
          <ul className="divide-y divide-slate-100 text-sm leading-relaxed">
            {keyPoints.map((it, i) => (
              <li key={i} className="flex gap-2.5 py-2.5">
                <span aria-hidden="true" className={`${TONE_TEXT[it.tone]} font-semibold`}>{it.tone === 'good' ? '●' : it.tone === 'na' ? '○' : '▲'}</span>
                <span><b className="font-semibold">{it.topic}.</b> {it.text}</span>
              </li>
            ))}
            {keyPoints.length === 0 && <li className="py-2.5 text-slate-500">Chưa có nhận định: thiếu các dòng cần thiết.</li>}
          </ul>
        </section>

      </div>

      {/* Ratio tables, grouped in the order that matters for the chosen lens; two balanced columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {[0, 1].map((col) => (
        <div key={col} className="flex flex-col gap-5">
        {groups.filter((_, i) => i % 2 === col).map((g) => (
          <section key={g.name} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <h2 className="px-5 pt-4 pb-2 text-sm font-semibold text-slate-900">{g.name}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-slate-500 bg-slate-50/60">
                    <th scope="col" className="text-left font-medium py-2 pl-5 pr-2 w-[42%]">Chỉ số</th>
                    <th scope="col" className="w-[14%]"><span className="sr-only">Biểu đồ</span></th>
                    <th scope="col" className="text-right font-medium py-2 px-2 whitespace-nowrap">{priorLabel}</th>
                    <th scope="col" className="text-right font-medium py-2 pl-2 pr-5 whitespace-nowrap">{curLabel}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {g.rows.map((r) => {
                    const [cur, prior] = [r.values[0], r.values[1]];
                    return (
                      <tr key={r.id}>
                        <th scope="row" className="text-left font-normal py-2 pl-5 pr-2" title={r.formula}>{r.name}</th>
                        <td className="px-2"><MiniBars cur={cur.value} prior={prior.value} /></td>
                        <td className="text-right tabular-nums px-2 text-slate-500">{prior.value === null ? <NA reason={prior.note} /> : fmt(prior.value, r.unit)}</td>
                        <td className="text-right tabular-nums pl-2 pr-5 font-semibold">{cur.value === null ? <NA reason={cur.note} /> : <><Delta cur={cur.value} prior={prior.value} better={BETTER[r.id] ?? null} /> {fmt(cur.value, r.unit)}</>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}
        {col === 1 && refScores.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Điểm tham khảo</h2>
            {refScores.map((s) => (
              <div key={s.id} className="flex justify-between text-sm py-1.5 border-b border-slate-100 last:border-0">
                <span>{s.name}</span>
                <span className="tabular-nums font-semibold">{s.value === null ? <NA reason={s.blocked ? 'kiểm tra kế toán lệch' : `thiếu ${s.missing.join(', ')}`} /> : fmt(s.value, 'score')}</span>
              </div>
            ))}
            <p className="text-xs text-slate-600 leading-relaxed">Không kèm kết luận vì ngưỡng gốc ước lượng trên doanh nghiệp Mỹ, chưa được kiểm chứng tại Việt Nam.</p>
          </section>
        )}
        </div>
        ))}
      </div>
    </div>
  );
}
