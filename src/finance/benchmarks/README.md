# Industry benchmarks

`industry.json` holds industry averages copied by hand from financial data websites
(Vietstock, FiinPro, CafeF...). It starts empty on purpose: the app never ships a figure
nobody has read from a source.

Each entry follows `IndustryBenchmark` in `src/finance/benchmarks.ts`:

```json
{
  "industry": "Industry name as the source writes it (with ICB code if shown)",
  "sourceName": "Vietstock",
  "url": "https://... (the exact page the figures were read from)",
  "retrievedAt": "YYYY-MM-DD",
  "period": "2025",
  "definitionNote": "How the source defines ROE etc., if it says",
  "values": { "current_ratio": "1,35", "roe": "12,5%", "dso": "45" }
}
```

Keys of `values` are ratio ids from `src/finance/ratios.ts` listed in `BENCHMARK_METRICS`.
Entries can also be typed in the app ("So sánh ngành" tab), kept in the browser, and exported
as JSON to paste here. Entries missing a source URL or date are rejected.

## Self-computed peer median (`peers.json`)

Because no Vietnamese industry-average source was both usable and documented, the app can
compute its own median: run each peer's audited report through the app, then save it in the
"So sánh ngành" tab with its ticker and industry. A peer is saved only if every accounting
identity passes. "Xuất JSON" exports the saved peers; paste them into `peers.json` to share them.
The median needs at least 5 peers per ratio. Refresh when new audited annual reports are out.
