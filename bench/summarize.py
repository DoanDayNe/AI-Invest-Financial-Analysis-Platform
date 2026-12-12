import json, glob, statistics as st, sys
# USD per 1M tokens (input, output incl. thinking). Sources noted in README.
PRICE = {"gemini-3.5-flash-lite": (0.30, 2.50), "gemini-2.5-flash": (0.30, 2.50), "gemini-3.5-flash": (1.50, 9.00),
         "gemini-3.6-flash": (0.75, 3.75), "gemini-4-hydrogen": (1.50, 7.50)}
rows = {}
for f in sorted(glob.glob(sys.argv[1] + "/results/results_*.jsonl")):
    for l in open(f):
        r = json.loads(l); key = (r["model"], r.get("thinking", "default")); rows.setdefault(key, []).append(r)
print("| Requested model | Served by | Thinking | OK runs | Retries | Accuracy (mean) | Wrong values | Identity pass | Latency s (median) | Output+thinking tokens | Est. paid USD/report |")
print("|---|---|---|---|---|---|---|---|---|---|---|")
for (m, t), rs in rows.items():
    ok = [r for r in rs if r.get("http") == 200 and "accuracy" in r]
    served = sorted({r.get("model_version") for r in ok})
    u = [r["usage"] for r in ok]
    outtok = st.mean(x.get("candidatesTokenCount", 0) + x.get("thoughtsTokenCount", 0) for x in u)
    intok = st.mean(x.get("promptTokenCount", 0) for x in u)
    pi, po = PRICE.get(served[0], PRICE[m])
    cost = (intok * pi + outtok * po) / 1e6
    print(f"| {m} | {', '.join(served)} | {t} | {len(ok)}/{len(rs)} | {sum(r.get('attempts',1)-1 for r in rs)} | "
          f"{st.mean(r['accuracy'] for r in ok):.1%} | {sum(r['wrong'] for r in ok)} | "
          f"{st.mean(r['identities_pass'] for r in ok):.1f}/{ok[0]['identities_total']} | {st.median(r['latency_s'] for r in ok):.0f} | "
          f"{outtok:,.0f} | ${cost:.3f} |")
miss = {}
for (m, t), rs in rows.items():
    for r in rs:
        for k in r.get("missing_keys", []): miss.setdefault(k, set()).add(f"{m}/{t}")
print("\nMissing cells (runs with raw saved):", {k: sorted(v) for k, v in miss.items()})
