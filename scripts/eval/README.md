# Prompt evaluation (A/B on a real report)

`eval-prompts.ts` runs the app's Gemini tasks on PV GAS FY2025 (audited, consolidated) with the
context-aware prompts in `src/finance/prompts.ts` and with the prompts on `main` before the rewrite
(`legacy-prompts.ts`, copied verbatim). Statements come from the hand-keyed fixture, i.e. the state
after the user has corrected the extraction; notes tasks read the full scanned PDF (68 pages).

```
GEMINI_API_KEY=... npx tsx scripts/eval/eval-prompts.ts /path/GAS_Baocaotaichinh_2025_Kiemtoan_Hopnhat.pdf scripts/eval/results
npx tsx scripts/eval/show-unmatched.ts <analysis.md> <prompt.txt>   # list numbers not traceable to code output
```

Metrics per analysis: numbers with a unit checked against the numbers the code supplied
(`src/finance/commentaryCheck.ts`, rounding-aware), required sections of the lens present,
industry vocabulary, and GAS-specific known errors. Every finding below was also read by hand.

## Results, 2026-12-11 (1 report, 1 run per cell: indicative, not a benchmark)

| Lens | Prompt | Served by | Numbers traceable to code | Lens sections | Notes |
|---|---|---|---|---|---|
| Investment | legacy | gemini-3.6-flash | 71/75 | 4/7 | |
| Investment | new, round 1 | gemini-3.6-flash | 108/111 | 7/7 | computed shares itself (74,7% current assets) |
| Investment | new, round 2 | gemini-4-hydrogen* | 129/129 | 7/7 | |
| Credit | legacy | gemini-3.6-flash | 86/94 | 1/7 | no collateral / repayment-capacity structure |
| Credit | new, round 1 | gemini-3.6-flash | 88/90 | 7/7 | pledged-asset cost misread; invented "DSCR covenant norm 1.2-1.3x" |
| Credit | new, round 2 | gemini-4-hydrogen* | 116/116 | 7/7 | pledged assets correct (319,6 bn cost, PDF p. 36) |

Lens sections: the legacy prompt asked for 3 generic sections and had no credit view at all, so its low score shows the missing structure, not a model failure.

\* gemini-3.6-flash returned 503 (high demand) and the gateway fell back to gemini-4-hydrogen, so
round 2 mixes a prompt change with a model change. A same-model round 3 was blocked by the free-tier
limit (20 requests/day/model). Profile detection (notes_facts): industry `utilities_power_gas_water`,
ticker GAS, quoted from note 1 (PDF p. 14), with no context given.

### Errors found by hand in round 1 and the prompt change that addressed them
1. Model computed shares and percentage-point changes itself -> code now supplies current-asset
   share, cash + short-term investments, and pp changes for every % ratio; rule 1 forbids the rest.
2. Negative net debt read awkwardly ("tiền mặt ròng -36.795 tỷ") -> the data line explains the sign.
3. Notes review took the cost of provisionally capitalised assets (12.679 bn) as the cost of pledged
   assets (319,6 bn), checked on the scan (note 13, PDF p. 36), and the credit analysis repeated it
   -> notes rule: each number must come from the sentence that describes it; PDF page numbers;
   analysis rule 9: user-checked footnote facts win over the AI notes summary.
4. Outside threshold ("ngưỡng cam kết thông lệ 1,2-1,3 lần") -> rule 8: no thresholds or norms that
   are not in the data.

## Round 3, 2026-12-12: same model for both prompts (gemini-3.6-flash, no fallback)

Numbers are now split three ways: **code** = matches a number the code computed or copied;
**AI notes** = found only in the AI-written notes summary that is fed back into the prompt
(copied faithfully, but the notes reader can misread the PDF); **untraceable** = matches nothing.

| Lens | Prompt | Numbers checked | Code | AI notes | Untraceable | Sections | Words |
|---|---|---|---|---|---|---|---|
| Investment | legacy | 106 | 54 | 32 | **20** | 4/7 | 2,165 |
| Investment | new | 81 | 72 | 9 | **0** | 7/7 | 1,142 |
| Credit | legacy (no credit view; 2nd sample) | 75 | 46 | 24 | **5** | 2/7 | 1,953 |
| Credit | new | 55 | 48 | 7 | **0** | 7/7 | 1,107 |

Read by hand:
- New prompt, both lenses: no untraceable number, no outside threshold, no buy/sell call, length
  within the limit.
- Legacy credit sample calls Altman/Beneish "reference only" and then "in the safe zone by
  international norms" in the same sentence; legacy investment has 20 numbers with no source.
- **Still wrong in the new credit view:** the AI notes summary gave the pledged tangible assets a
  carrying amount of 38.080.007.714 VND (digits of the 38.080 bn cost of fully depreciated assets,
  the line just above on PDF p. 36). The true figure is 33.400.501.839 VND, and the user-checked
  footnote fact had the right quote. The analysis copied the notes summary. Rounds 1 and 3 show the
  same failure mode: the notes reader mixes adjacent numbers in a dense paragraph.
  Fix in this change: the notes prompt now requires a verbatim quote for pledged assets, guarantees,
  bad debts and frozen deposits, and the result page counts numbers that come only from the AI notes
  separately, telling the user to check them against the report. Not yet re-measured (quota).

## Round 4, 2026-12-13: re-measure of the verbatim-quote rule (gemini-3.6-flash)

New prompts re-run (notes + analysis); legacy outputs reused from round 3 (same model).

| Lens | Prompt | Numbers checked | Code | AI notes | Untraceable | Sections | Pledged-asset figure |
|---|---|---|---|---|---|---|---|
| Investment | new | 90 | 80 | 10 | 0 | 7/7 | 33.400.501.839 VND, correct |
| Credit | new | 71 | 55 | 15 | 1 | 7/7 | 33,4 bn VND, correct |

- Both notes summaries now quote the PDF p. 36 sentence verbatim, with cost 319.639.035.653 VND
  and carrying amount 33.400.501.839 VND, and both analyses carry the correct figure. The rounds 1
  and 3 misread did not recur.
- The credit view added up two numbers itself: total borrowings (1.440 + 1.532 = 2.972 bn) and free
  cash flow ("hơn 10.700 tỷ", i.e. CFO 13.040 - capex 2.315). The checker flagged one of them as
  untraceable. Fix: the prompt now supplies total borrowings (BS 320 + 338) and a simple free cash
  flow (CF 20 + CF 21) computed in code. Not re-measured.

Sample outputs: `samples/gas-2025/` (`r3-*` = round 3, `r4-*` = round 4).
