# Model benchmark: extracting VAS statements from a real audited report

Which Gemini model should extract figures for AI Invest, measured on a real report instead of a synthetic fixture.

## Setup
- **Report:** PV GAS (GAS), consolidated FY2025, audited by Deloitte, disclosed 2026-03-04 ([PDF](https://static2.vietstock.vn/data/HOSE/2025/BCTC/VN/NAM/GAS_Baocaotaichinh_2025_Kiemtoan_Hopnhat.pdf)). The PDF is a **scan with no text layer**, so the model must read images. The PDF is not committed.
- **Input:** PDF pages 9-13 only (balance sheet, income statement, cash flow), 2,828 prompt tokens.
- **Ground truth:** `fixtures/gas-2025-consolidated.json`, 124 lines keyed by Ma so x 2 periods = 248 cells, hand-keyed from the PDF. All 34 subtotal and cross-statement identities pass on both periods, which verifies the transcription.
- **Scoring:** a cell is correct only if it matches to the last VND. The extraction is then run through `identities.py` (the same kind of checks as P0 design rule 3).
- **Runs:** 3 per configuration, `temperature: 0`, JSON schema output, run on 2026-12-08 on a free-tier key.

Reproduce: `GEMINI_API_KEY=... python3 -I bench/run_bench.py statements.pdf out.jsonl gemini-3.6-flash 3 low`, then `python3 -I bench/summarize.py bench`.

## Results
| Requested model | Served by | Thinking | OK runs | Retries | Accuracy (mean) | Wrong values | Identity pass | Latency s (median) | Output+thinking tokens | Est. paid USD/report |
|---|---|---|---|---|---|---|---|---|---|---|
| gemini-2.5-flash | gemini-3.5-flash-lite | default | 3/3 | 3 | 98.5% | 5 | 64.3/68 | 26 | 7,705 | $0.020 |
| gemini-3.5-flash | gemini-3.6-flash | default | 3/3 | 0 | 99.3% | 0 | 66.3/68 | 77 | 15,214 | $0.059 |
| gemini-3.6-flash | gemini-3.6-flash | default | 3/3 | 0 | 99.6% | 0 | 67.0/68 | 155 | 17,102 | $0.066 |
| gemini-3.6-flash | gemini-3.6-flash | low | 3/3 | 0 | 99.5% | 2 | 67.3/68 | 27 | 6,072 | $0.025 |
| gemini-4-hydrogen | gemini-4-hydrogen | default | 3/3 | 3 | 99.2% | 2 | 66.3/68 | 53 | 12,649 | $0.100 |
| gemini-4-hydrogen | gemini-4-hydrogen | low | 3/3 | 4 | 100.0% | 0 | 68.0/68 | 31 | 9,279 | $0.075 |

Notes on the columns:
- **Served by** is the `modelVersion` the API returned. Google now serves `gemini-2.5-flash` requests with `gemini-3.5-flash-lite`, and `gemini-3.5-flash` requests with `gemini-3.6-flash`.
- **Accuracy** counts 248 cells. Two cells are a dash ("-") in the report (BS 417 and CF 16, prior year). Most runs returned null for them, which costs up to 0.8 points without being a misread. **Wrong values** is the cleaner measure of misreads.
- **Identity pass** is out of 68. A run that returns null for a dash cannot score more than 67.
- **Est. paid USD/report** is the price if the same call ran on a paid key. On the free tier it is $0, and the real limits are the daily quota and availability (**Retries** counts 429/503 responses before success).
- **Prices** (USD per 1M input/output tokens; output includes thinking): 3.5-flash-lite $0.30/$2.50 and 3.5-flash $1.50/$9.00 come from [Google's pricing page](https://ai.google.dev/gemini-api/docs/pricing). 3.6-flash $0.75/$3.75 and 4-hydrogen $1.50/$7.50 come from a [third-party tracker](https://www.morphllm.com/gemini-api-pricing), because Google's page did not list them when read.

## What the misreads look like
| Config | Line | True | Extracted | Caught by identities? |
|---|---|---|---|---|
| 2.5-flash (3.5-flash-lite) | BS 336, 3 of 3 runs | 17,230,329,623 | 17,230,392,623 | Yes: BS 330 |
| 2.5-flash (3.5-flash-lite) | IS 11 | 118,078,501,968,730 | 118,078,501,969,730 | Yes: IS 20 |
| 2.5-flash (3.5-flash-lite) | IS 51 prior | 2,561,813,069,323 | 2,561,813,063,323 | Yes: IS 60 |
| 4-hydrogen default | BS 322, 2 runs | 717,542,774,773 | 617,542,774,773 | 1 of 2 runs |
| 3.6-flash low | BS 212 and BS 216 | 66,106,076,719 and 1,057,604,916,861 | +1,000,000 and -1,000,000 | **No**: the two errors cancel inside BS 210 |

In plain terms:
- Every misread is a single digit (OCR-type), not a hallucinated line.
- The identity checks caught most of them, which is the reason design rule 3 exists.
- **Identity checks are not enough on their own.** Two errors that cancel out leave every subtotal intact. One 4-hydrogen run also passed BS 310 with a wrong BS 322; the raw output of that round was not saved, so the cause cannot be checked.

## Recommendation (performance per cost)
1. **Default: `gemini-3.6-flash` with `thinkingLevel: low`.** It is close to the best accuracy at about 40% of the cost of default thinking, and it is the fastest (median 27 s versus 155 s with default thinking).
2. **Escalate when an identity check fails:** re-extract that report with `gemini-4-hydrogen` (`thinkingLevel: low`). It had 0 wrong cells in 3 runs, but needed 4 retries because of 503 "high demand" responses, so it is a poor default on a free key.
3. **Close the cancelling-error gap:** add cell-level cross-checks, for example the BS 110 = CF 70 tie that already exists, plus a two-run agreement check on lines that sit under the same subtotal.
4. **Drop `gemini-2.5-flash`:** it is already rerouted, and it misread BS 336 in every run.

## Limits of this evidence
- One report and 3 runs per configuration (18 calls in total). This is enough to rank configurations on this report, and not enough to quote a general accuracy figure. P2 (15 to 20 reports) is the step that makes such a figure defensible.
- Each model's own `thinkingLevel` default is not documented here. "default" means no `thinkingConfig` was sent.
- Model routing and prices change often. Re-run before relying on these numbers.
