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
6. **Analysis.** The final prompt receives the code-computed ratios and the check results, and is told to use those numbers rather than recompute them.

## Accounting identities checked

| Statement | Identity |
|---|---|
| Balance sheet | 100 = 110 + 120 + 130 + 140 + 150 · 200 = 210 + … + 260 · 270 = 100 + 200 · 300 = 310 + 330 · 400 = 410 + 430 · 440 = 300 + 400 · **270 = 440** |
| Income statement | 10 = 01 − 02 · 20 = 10 − 11 · 30 = 20 + 21 − 22 + 24 − 25 − 26 · 40 = 31 − 32 · 50 = 30 + 40 · 60 = 50 − 51 − 52 |
| Cash flow | 50 = 20 + 30 + 40 · 70 = 50 + 60 + 61 |
| Cross-statement | Cash flow 70 = balance sheet 110 (both periods) · cash flow 60 = opening balance sheet 110 · cash flow 01 = income statement 50 (indirect method) |

Line codes follow Circular 200/2014/TT-BTC (and Circular 202/2014/TT-BTC for consolidated statements, which adds line 24). Absent component lines are treated as zero and listed next to the check. Rounding tolerance is one unit per term or one part per million of the total, whichever is larger.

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
| `npm test` | Unit tests for the parser, mapper, checks and ratios |
| `npm run lint` | TypeScript type check |
| `npm run build && npm start` | Production build served by Express |

## Project structure

```
server/index.ts          Express server, Gemini proxy (API key stays here)
src/finance/parse.ts     VAS number and code parsing
src/finance/mapper.ts    Extracted sheets -> canonical statements keyed by Mã số
src/finance/checks.ts    Accounting identity checks with failure hints
src/finance/ratios.ts    Ratio engine and chart data
src/finance/__tests__/   Unit tests (synthetic fixture)
src/lib/gemini.ts        Browser client for /api/generate
src/utils/pdfParser.ts   Statement page detection
src/components/          React UI
```

## Limitations

- The test fixture is synthetic. Accuracy on real reports has not been measured yet.
- Banks, insurers and securities companies use different statement templates and codes; the engine targets corporates under Circular 200.
- The first numeric column is read as the current period and the second as the prior period, which is the standard VAS layout.
- The notes review is qualitative AI commentary and is labelled as such in the UI.

## Roadmap

- Credit module: DSCR, Altman Z''-score (emerging markets), credit-proposal style summary
- Forensic module: Beneish M-score, Sloan accruals, receivables growth vs revenue growth
- Ground-truth set of 15 to 20 manually verified reports to measure field-level extraction accuracy

## Tech stack

React 19, TypeScript, Vite, Tailwind CSS, Recharts, Express, Gemini REST API (`gemini-3.6-flash`, fallback `gemini-4-hydrogen`; see `server/gemini.ts`), `pdfjs-dist`, ExcelJS, Vitest.
