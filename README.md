# AI Invest - Financial Statements Analysis

AI Invest reads Vietnamese company financial statements (VAS format, PDF or image), turns them into editable tables, checks that the numbers reconcile, computes financial ratios, and writes an analysis.

The design principle: **the language model reads and writes, the code calculates.** Gemini extracts the figures and drafts the commentary. Every ratio and every accounting check is computed in TypeScript from VAS line codes ("Mã số"), so each number can be traced back to a line in the report.

![Accounting identity check flagging a misread total](docs/identity-check-demo.png)

*Demo on a synthetic dataset: total assets (code 270) was misread as 6,700 instead of 6,600, so two identities fail and the row is highlighted. Correcting the cell turns all checks green.*

## How it works

```mermaid
flowchart LR
    A[PDF / image] --> B[pdfParser.ts<br/>find B01, B02, B03 pages<br/>and the notes]
    B --> C[Gemini 3.6 Flash, fallback 4 Hydrogen<br/>extract tables + VAS codes]
    C --> D[User review<br/>editable sheets]
    D --> E[mapper.ts<br/>canonical schema by Mã số]
    E --> F[checks.ts<br/>accounting identities]
    E --> G[ratios.ts<br/>deterministic ratios]
    B --> H[Gemini<br/>notes review, qualitative]
    F --> I[Gemini<br/>written analysis using<br/>code-computed numbers]
    G --> I
    H --> I
```

1. **Page detection.** `src/utils/pdfParser.ts` scans the PDF text for the statement headers (B01-DN, B02-DN, B03-DN) and sends only those pages to the model as images, plus up to 30 pages of notes as text. Scanned PDFs fall back to sending the whole file.
2. **Extraction.** Gemini returns each statement as rows with the VAS code kept in a separate field, the reporting unit, and the statement type. The model is told not to compute anything.
3. **Mapping.** `src/finance/mapper.ts` keys every line by its code (for example 270 total assets, 440 total liabilities and equity, 10 net revenue, 60 profit after tax). It also recovers codes left in a "Mã số" column and ignores note-reference columns.
4. **Accounting checks.** `src/finance/checks.ts` runs 43 identities on both periods (85 checks): the top-level totals, every balance-sheet sub-group (e.g. 130 = 131 + ... + 139) and the cash-flow sections, plus links between statements. Tolerance is one reported unit per line, so a one-digit misread of any detail line is caught. On the audited PV GAS FY2025 report all 79 applicable checks pass. A failed check names the line that does not reconcile, and when the gap equals one component (or twice it) it suggests a missing line or a sign error. Checks update live as the user edits a cell.
5. **Ratios.** `src/finance/ratios.ts` computes liquidity, leverage and debt service, profitability, efficiency and cash-quality ratios. Ratios that need average balances are only shown for the current period.
6. **Self-check.** If any identity fails after extraction, the server asks the stronger model (`gemini-4-hydrogen`) for a second reading and keeps the one with fewer failed checks.
7. **Scores and flags.** `scores.ts` (credit and forensic scores), `footnotes.ts` (footnote red flags) and `nso.ts` / `peers.ts` / `benchmarks.ts` (industry comparison) all run in code. Every score is withheld while an identity check fails.
8. **Analysis (optional step).** The user confirms the company profile (ticker, industry, consolidated or separate, investment or credit lens). The final prompt receives the code-computed numbers and is told not to recompute them. `commentaryCheck.ts` then checks every number in the AI text against the numbers the code supplied.

The UI follows four steps: upload, verify (edit cells, confirm the company profile), results (code only, no LLM call), AI commentary (optional, labelled as unverified).

## Accounting identities checked

| Statement | Identity |
|---|---|
| Balance sheet | 100 = 110 + 120 + 130 + 140 + 150 · 200 = 210 + … + 260 · 270 = 100 + 200 · 300 = 310 + 330 · 400 = 410 + 430 · 440 = 300 + 400 · **270 = 440** · every sub-group (110, 120, 130, 140, 150, 210, 220, 221, 224, 227, 230, 240, 250, 260, 310, 330, 410, 421, 430) equals the sum of its lines |
| Income statement | 10 = 01 − 02 · 20 = 10 − 11 · 30 = 20 + 21 − 22 + 24 − 25 − 26 · 40 = 31 − 32 · 50 = 30 + 40 · 60 = 50 − 51 − 52 · 60 = 61 + 62 |
| Cash flow | 08 and 20 (indirect or direct method), 30 and 40 equal the sum of their lines · 50 = 20 + 30 + 40 · 70 = 50 + 60 + 61 |
| Cross-statement | Cash flow 70 = balance sheet 110 (both periods) · cash flow 60 = opening balance sheet 110 · cash flow 01 = income statement 50 (indirect method) |

Line codes follow Circular 200/2014/TT-BTC (and Circular 202/2014/TT-BTC for consolidated statements, which adds line 24). Absent component lines are treated as zero and listed next to the check. Rounding tolerance is one reported unit per term (VAS statements are rounded line by line). A wider allowance of one part per million of the total was dropped: on PV GAS (total assets about 93,568 billion VND) it would have let a 93-million-VND gap pass.

## Ratios

![Code-computed ratios](docs/ratios-demo.png)

| Group | Ratios |
|---|---|
| Liquidity | Current, quick, cash ratio |
| Leverage and debt service | Liabilities/assets, borrowings/equity, net debt, interest coverage (EBIT/interest), net debt/EBITDA |
| Profitability | Gross, operating and net margin, ROA, ROE (average balances) |
| Efficiency | Asset turnover, DSO, DIO, DPO, cash conversion cycle |
| Cash quality | CFO/net income, EBITDA |

Definitions: EBIT = profit before tax (50) + interest expense (23). EBITDA = EBIT + depreciation from cash flow line 02 (indirect method only). Borrowings = lines 320 + 338. Day counts assume a 12-month period.

## Credit, forensic and footnote checks

| Module | What it computes | Source |
|---|---|---|
| Cash DSCR | (EBITDA − tax paid) / (interest paid + principal repaid) | Corporate lending practice |
| Altman Z'' (emerging markets) | Shown for reference only, no safe/distress label | Altman, Hartzell & Peck (1995); Altman (2000) |
| Beneish M (8 variables) | Shown for reference only, no manipulator label | Beneish (1999) |
| Sloan accruals | (NPAT − CFO) / average total assets | Sloan (1996) |
| Receivables vs sales, other receivables, CIP | Growth gap and shares of total assets | Screening heuristics, labelled as such |
| Footnote red flags (7) | Audit opinion, pre/post-audit NPAT gap, related parties, other receivables, pledged assets, guarantees. The model copies facts with page numbers; code computes the flags | VSA 705/706, Circular 96/2020/TT-BTC, VAS 18 |

Altman and Beneish cut-offs were fitted on US firms and have not been validated against Vietnamese defaults, so the app shows the values without a verdict. Output is indicative analysis, not a credit rating (Decree 88/2014/ND-CP).

## Industry comparison

- **Official baseline:** General Statistics Office (Cục Thống kê), *Sách trắng doanh nghiệp Việt Nam 2026*, data year 2024: 6 ratios for 33 groups, each figure with its table and page (`src/finance/benchmarks/nso-2026.json`). Company ratios are recomputed on the source's definitions (pre-tax profit, average balances).
- **Peer median:** median and interquartile range of peers run through the same engine (at least 5 peers, all identity checks passing, analysed company excluded).
- **Website figures:** typed in by hand with URL, date and period; no scraping.

## Measured results

| What | Result | Where |
|---|---|---|
| Extraction accuracy, 6 audited FY2025 reports (DGC, FPT, GAS, HPG, MWG, VNM), 1,506-cell hand-verified answer key, 3 runs each | 4,515 / 4,518 cells exact to the VND after self-check (99.93%); 0 wrong cells missed by every identity check | `bench/extraction/` |
| Live extraction of PV GAS FY2025 | 79 / 79 applicable identity checks pass | PR #5, #6 |
| Prompt A/B on PV GAS FY2025 (1 report, 1 run per cell, indicative) | Numbers not traceable to code output: 20/106 → 0/81 (investment), 5/75 → 0/55 (credit) | `scripts/eval/` |

Only measured results are reported here. Methods and limits are in each folder's README.

## Getting started

Requirements: Node.js 20 or later.

```bash
git clone https://github.com/DoanDayNe/AI-Invest-Financial-Analysis-Platform.git
cd AI-Invest-Financial-Analysis-Platform
npm install
cp .env.example .env.local   # then put your Gemini API key in .env.local
npm run dev                  # http://localhost:3000
```

The Gemini key is read only by `server/index.ts`. The browser calls `/api/generate` and never sees the key.

| Command | What it does |
|---|---|
| `npm run dev` | Express server with Vite middleware |
| `npm test` | Unit tests for the engine, scores, flags, benchmarks, prompts and the extraction scorer |
| `npm run lint` | TypeScript type check |
| `npm run build && npm start` | Production build served by Express |

## Project structure

```
server/index.ts          Express server, Gemini proxy (API key stays here)
src/finance/parse.ts     VAS number and code parsing
src/finance/mapper.ts    Extracted sheets -> canonical statements keyed by Mã số
src/finance/checks.ts    Accounting identity checks with failure hints
src/finance/ratios.ts    Ratio engine and chart data
src/finance/scores.ts    Credit and forensic scores
src/finance/footnotes.ts Footnote red flags
src/finance/nso.ts, peers.ts, benchmarks.ts   Industry comparison
src/finance/prompts.ts, industries.ts         Gemini prompts and industry profiles
src/finance/commentaryCheck.ts                Checks numbers in the AI text
src/finance/__tests__/   Unit tests (synthetic fixture + PV GAS FY2025 audited report)
server/gemini.ts         Gemini gateway (model choice, fallback); api/generate.ts on Vercel
bench/extraction/        Extraction accuracy benchmark (6-report answer key)
src/lib/gemini.ts        Browser client for /api/generate
src/utils/pdfParser.ts   Statement page detection
src/components/          React UI
```

## Limitations

- Extraction accuracy is measured on 6 reports; that is a small sample, not a general accuracy claim.
- Two errors that cancel out inside the same sub-group, or a 1-VND last-digit misread, pass every identity check.
- Some layouts trigger false identity failures on correct data: MWG prints expenses in parentheses and uses cash flow code 28; VNM repeats cash flow codes 02 and 05 and uses code 62. An engine fix is planned.
- Circular 99/2025/TT-BTC renumbers line codes from FY2026 (e.g. total assets 270 → 280). The mapper currently follows Circular 200/202.
- Banks, insurers and securities companies use different statement templates and codes; the engine targets corporates under Circular 200.
- The first numeric column is read as the current period and the second as the prior period, which is the standard VAS layout.
- The notes review is qualitative AI commentary and is labelled as such in the UI.

## Roadmap

- Handle the MWG / VNM layout differences in the engine
- Map line codes by accounting regime (Circular 200/202 and Circular 99)
- Extend the answer key towards 15 to 20 reports
- Backtest footnote flags against large pre/post-audit profit gaps and qualified audit opinions

## Tech stack

React 19, TypeScript, Vite, Tailwind CSS, Recharts, Express, Gemini REST API (`gemini-3.6-flash`, fallback `gemini-4-hydrogen`; see `server/gemini.ts`), `pdfjs-dist`, ExcelJS, Vitest.
