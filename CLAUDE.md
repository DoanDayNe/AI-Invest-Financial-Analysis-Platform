# AI Invest - Financial Statements Analysis

## What this project is
A web app that reads Vietnamese company financial statements (VAS format, PDF) and produces cleaned tables, financial ratios, accounting-risk flags and a written analysis. Owner: Nguyen Khac Doan (FTU, CFA Level I candidate). The project is also a CV portfolio piece for corporate banking, funds and IB roles, so financial correctness and explainability matter more than features.

## Stack
- React 19 + Vite + TypeScript, Tailwind, Recharts
- `pdfjs-dist` for PDF parsing (`src/utils/pdfParser.ts`), `exceljs` for export
- Gemini via REST, called only from `server/gemini.ts` (served by `server/index.ts` locally and `api/generate.ts` on Vercel). Default `gemini-3.6-flash` (thinking low), fallback `gemini-4-hydrogen`; override with `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL`. Chosen from the model benchmark in `bench/`.
- Deterministic engine in `src/finance/`: `parse.ts`, `mapper.ts` (VAS codes), `checks.ts` (accounting identities), `ratios.ts`
- UI in `src/components/FinancialAnalysis.tsx`; browser calls `/api/generate` through `src/lib/gemini.ts`

## Commands
- Install: `npm install`
- Run: `npm run dev` (Express + Vite middleware, http://localhost:3000)
- Tests: `npm test` (Vitest, `src/finance/__tests__`)
- Type check: `npm run lint`
- Production: `npm run build && npm start`
- API key goes in `.env.local` as `GEMINI_API_KEY`. Never commit it.

## Core design rules
1. The LLM only does two things: extract numbers from statements, and write qualitative commentary. Every ratio, score and check is computed in TypeScript code, never by the LLM.
2. Keep the VAS line codes ("Ma so") during extraction. They are the key for mapping to a canonical schema (e.g. 270 Total assets, 440 Total liabilities and equity, 10 Net revenue, 60 Profit after tax, cash flow code 02 Depreciation).
3. Every extraction must pass accounting identity checks before analysis runs. A failed check must point to the exact line that is off.
4. Units: store raw VND internally; format only at display time.
5. Any formula must cite its source in a code comment (e.g. Beneish 1999, Altman Z''-score for emerging markets).
6. The Gemini API key must not be exposed in the browser bundle. Calls go through a small server endpoint.

## Roadmap
### P0 - Credibility (do first)
- [x] Canonical VAS schema + mapper from extracted rows (by Ma so)
- [x] Deterministic ratio engine (liquidity, efficiency, profitability, leverage)
- [x] Accounting identity checks: 270 = 440; subtotals (100 = 110+120+130+140+150, etc.); gross profit = net revenue - COGS; cash flow: net cash flow + opening cash + FX effect = closing cash = balance sheet code 110
- [x] Move Gemini calls server-side (express), remove unused deps (`better-sqlite3`), rename package from `react-example`
- [x] English README with architecture diagram and screenshots

Real fixture: `src/finance/__tests__/fixtures/gas-2025-consolidated.json` (PV GAS FY2025 audited consolidated, hand-keyed, all identities pass). The synthetic fixture stays for exact-value ratio tests.

### P1 - Financial depth
- [x] Scores in `src/finance/scores.ts`: Altman Z'' (EM), cash DSCR, Beneish M (8-var), Sloan accruals, receivables vs sales growth, other receivables and CIP shares; rule-based findings in `src/finance/insights.ts` (no LLM)
- [ ] Credit module: Net debt/EBITDA, interest coverage, DSCR, cash conversion cycle (DSO/DIO/DPO), Altman Z''-score (EM). Output structured like a credit proposal: business, financials, repayment capacity, collateral (from notes), risks
- [ ] Forensic module: Beneish M-score (current vs prior year columns), Sloan accruals ratio, CFO/net income, receivables growth vs revenue growth, "Phai thu khac" and construction-in-progress share of total assets
- [ ] Notes review (LLM) stays qualitative and is clearly labelled as AI commentary

### P1b - Vietnam fit (owner decision 2026-12-11)
- [x] Altman Z'' and Beneish M shown for reference only (no verdict); every score withheld when an identity check fails; CF 02 read as D&A only under the indirect method
- [x] Footnote red flags in `src/finance/footnotes.ts` (related parties, other receivables/advances, audit opinion, pre/post-audit profit gap, pledged assets, guarantees): LLM extracts facts with page numbers, TypeScript computes flags
- [x] Basic ratios vs industry average in `src/finance/benchmarks.ts`: figures copied by hand from financial sites with URL, date and period (`src/finance/benchmarks/industry.json`, empty until sourced); no scraping
- [x] Self-computed industry median in `src/finance/peers.ts`: peers saved from the app (identity checks must pass), median + IQR, min 5 peers, analysed company excluded; committed peers in `src/finance/benchmarks/peers.json`
- [x] Official benchmark in `src/finance/nso.ts`: Cục Thống kê, Sách trắng doanh nghiệp VN 2026 (data year 2024), 33 groups x 6 ratios (`benchmarks/nso-2026.json`, table + page per figure); company ratios recomputed with the source's pre-tax, average-balance definitions. Refresh each October when the new edition is out

### P2 - Evidence
- [ ] Ground-truth set of 15-20 manually verified reports; measure field-level extraction accuracy
- [ ] (Later) Backtest flags against large pre/post-audit profit differences and qualified audit opinions on HOSE-listed firms

## Working style
- Small, reviewable commits. Explain financial logic in plain terms in PR descriptions.
- Add unit tests for every formula and identity check (use a fixture built from one real, public report).
- Do not invent financial data. If a line item is missing, return null and surface it in the UI.
