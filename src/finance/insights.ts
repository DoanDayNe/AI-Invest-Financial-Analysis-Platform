/**
 * Rule-based findings written from the deterministic engine, with no LLM involved.
 * Every sentence quotes a number computed in code and the reference point it is compared with,
 * so the user can trace it back to a VAS line. The AI analysis is optional on top of this.
 */
import type { CheckResult } from './checks';
import type { RatioResult } from './ratios';
import type { ScoreResult, ScoreTone } from './scores';
import type { FinancialStatements } from './types';

export interface Insight {
  tone: ScoreTone;
  topic: string;
  text: string;
}

const pct = (x: number, digits = 1) => `${(x * 100).toLocaleString('vi-VN', { maximumFractionDigits: digits, minimumFractionDigits: digits })}%`;
const num = (x: number, digits = 2) => x.toLocaleString('vi-VN', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const bn = (x: number) => `${(x / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 0 })} tỷ đồng`;

export function buildInsights(fs: FinancialStatements, ratios: RatioResult[], scores: ScoreResult[], checks: CheckResult[]): Insight[] {
  const out: Insight[] = [];
  const r = (id: string, i = 0) => ratios.find((x) => x.id === id)?.values[i]?.value ?? null;
  const s = (id: string) => scores.find((x) => x.id === id);
  const line = (stmt: 'is' | 'bs' | 'cf', code: string, i: 0 | 1) => {
    const st = stmt === 'is' ? fs.incomeStatement : stmt === 'bs' ? fs.balanceSheet : fs.cashFlow;
    const v = st?.items[code]?.values[i];
    return typeof v === 'number' ? v * fs.unitMultiplier : null;
  };

  // 1. Data integrity first: every other sentence depends on it.
  const failed = checks.filter((c) => c.status === 'fail');
  const run = checks.filter((c) => c.status !== 'skipped').length;
  out.push(
    failed.length
      ? { tone: 'bad', topic: 'Độ tin cậy số liệu', text: `${failed.length}/${run} đẳng thức kế toán không khớp (ví dụ ${failed[0].formula}). Các nhận định dưới đây có thể sai cho tới khi sửa các dòng được tô đỏ.` }
      : { tone: 'good', topic: 'Độ tin cậy số liệu', text: `Toàn bộ ${run} đẳng thức kế toán áp dụng được đều khớp, kể cả tổng từng nhóm chi tiết.` },
  );

  // 2. Growth and margins
  const rev = [line('is', '10', 0), line('is', '10', 1)];
  const npat = [line('is', '60', 0), line('is', '60', 1)];
  if (rev[0] !== null && rev[1] && npat[0] !== null && npat[1]) {
    const g = rev[0] / rev[1] - 1;
    const gp = npat[0] / npat[1] - 1;
    out.push({
      tone: gp < 0 || gp < g - 0.05 ? 'watch' : 'good',
      topic: 'Tăng trưởng',
      text: `Doanh thu thuần ${g >= 0 ? 'tăng' : 'giảm'} ${pct(Math.abs(g))} lên ${bn(rev[0])}; lợi nhuận sau thuế ${gp >= 0 ? 'tăng' : 'giảm'} ${pct(Math.abs(gp))} lên ${bn(npat[0])}.${gp < g - 0.05 ? ' Lợi nhuận tăng chậm hơn doanh thu: biên lợi nhuận đang bị thu hẹp.' : ''}`,
    });
  }
  const gm = [r('gross_margin', 0), r('gross_margin', 1)];
  if (gm[0] !== null && gm[1] !== null) {
    const d = gm[0] - gm[1];
    out.push({
      tone: d < -0.02 ? 'watch' : 'good',
      topic: 'Biên lợi nhuận',
      text: `Biên lợi nhuận gộp ${pct(gm[0])} so với ${pct(gm[1])} năm trước (${d >= 0 ? '+' : '−'}${num(Math.abs(d) * 100, 1)} điểm %).`,
    });
  }

  // 3. Liquidity and leverage
  const cr = r('current_ratio');
  if (cr !== null) {
    out.push({
      tone: cr >= 1.2 ? 'good' : cr >= 1 ? 'watch' : 'bad',
      topic: 'Thanh khoản',
      text: `Hệ số thanh toán hiện hành ${num(cr)}x${cr < 1 ? ': tài sản ngắn hạn không đủ trang trải nợ ngắn hạn' : cr < 1.2 ? ': sát mức 1,0x' : ''}.`,
    });
  }
  const nd = r('net_debt');
  if (nd !== null) {
    out.push(
      nd < 0
        ? { tone: 'good', topic: 'Đòn bẩy', text: `Doanh nghiệp ở trạng thái tiền mặt ròng ${bn(-nd)} (tiền và đầu tư ngắn hạn lớn hơn nợ vay).` }
        : { tone: 'watch', topic: 'Đòn bẩy', text: `Nợ vay ròng ${bn(nd)}${r('net_debt_to_ebitda') !== null ? `, bằng ${num(r('net_debt_to_ebitda')!)}x EBITDA` : ''}.` },
    );
  }

  // 4. Cash quality
  const cfoNi = r('cfo_to_net_income');
  if (cfoNi !== null) {
    out.push({
      tone: cfoNi >= 1 ? 'good' : cfoNi >= 0.7 ? 'watch' : 'bad',
      topic: 'Chất lượng lợi nhuận',
      text: `Dòng tiền kinh doanh bằng ${num(cfoNi)}x lợi nhuận sau thuế${cfoNi < 0.7 ? ': phần lớn lợi nhuận chưa thu được bằng tiền' : cfoNi >= 1 ? ': lợi nhuận được dòng tiền hậu thuẫn' : ''}.`,
    });
  }

  // 5. Scores. Composite scores without validated Vietnamese cut-offs are quoted, never judged.
  if (scores.some((x) => x.blocked)) {
    out.push({ tone: 'na', topic: 'Điểm tín dụng & forensic', text: 'Chưa tính vì có đẳng thức kế toán không khớp.' });
    return out;
  }
  for (const sc of scores) {
    if (sc.value === null) continue;
    const v = sc.unit === '%' ? pct(sc.value) : sc.unit === 'x' ? `${num(sc.value)}x` : num(sc.value);
    out.push(
      sc.indicative
        ? { tone: 'na', topic: sc.name, text: `${v} (chỉ để tham khảo: ngưỡng gốc chưa được kiểm chứng tại Việt Nam).` }
        : { tone: sc.zone.tone, topic: sc.name, text: `${v}: ${sc.zone.label.toLowerCase()}.` },
    );
  }
  const missingScores = scores.filter((x) => x.value === null).map((x) => x.name);
  if (missingScores.length) {
    out.push({ tone: 'na', topic: 'Chưa tính được', text: `${missingScores.join('; ')}: thiếu số liệu, xem tab Tín dụng & Forensic.` });
  }
  return out;
}
