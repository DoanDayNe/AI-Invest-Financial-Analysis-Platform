"""Benchmark Gemini models on extracting VAS line items (Ma so) from a scanned audited FS.
Usage: python3 -I bench/run_bench.py <statements.pdf> <out.jsonl> <model> [runs] [thinking_level]
Key from env GEMINI_API_KEY."""
import sys, os, json, time, base64, requests
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ground_truth import GT
from identities import check

PROMPT = """You are extracting a Vietnamese consolidated financial statement (VAS, Circular 200/202).
The PDF contains: balance sheet (BS), income statement (IS), cash flow statement (CF, indirect method).
Return EVERY line that has a "Ma so" code, for both columns (current year first column, prior year second column).
Rules:
- statement: "BS", "IS" or "CF". code: the Ma so exactly as printed (e.g. "421a", "01").
- Values are integers in VND exactly as printed, removing thousand separators (dots).
- A value in parentheses is negative. A dash "-" means 0.
- Do not compute, round, or infer any value. If a cell is unreadable, return null."""

SCHEMA = {"type": "OBJECT", "properties": {"lines": {"type": "ARRAY", "items": {"type": "OBJECT",
  "properties": {"statement": {"type": "STRING", "enum": ["BS", "IS", "CF"]}, "code": {"type": "STRING"},
                 "current": {"type": "NUMBER", "nullable": True}, "prior": {"type": "NUMBER", "nullable": True}},
  "required": ["statement", "code", "current", "prior"]}}}, "required": ["lines"]}

def call(model, pdf_b64, key, thinking=None):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {"contents": [{"parts": [{"inline_data": {"mime_type": "application/pdf", "data": pdf_b64}}, {"text": PROMPT}]}],
            "generationConfig": {"responseMimeType": "application/json", "responseSchema": SCHEMA, "temperature": 0}}
    if thinking: body["generationConfig"]["thinkingConfig"] = {"thinkingLevel": thinking}
    t = time.time()
    r = requests.post(url, headers={"x-goog-api-key": key}, json=body, timeout=300)
    return r, time.time() - t

def score(lines):
    ext = {}
    for l in lines:
        k = f"{l['statement']}.{l['code'].strip()}"
        cv = lambda v: None if v is None else int(round(v))
        ext.setdefault(k, (cv(l.get('current')), cv(l.get('prior'))))
    total = correct = missing = 0; errors = []
    for k, (a, b) in GT.items():
        for i, gv in enumerate((a, b)):
            total += 1
            ev = ext.get(k, (None, None))[i]
            if ev is None: missing += 1
            elif ev == gv: correct += 1
            else: errors.append((k, i, gv, ev))
    idp = [check(ext, i) for i in (0, 1)]
    flat = [x for r in idp for x in r]
    miss = [f"{k}[{i}]" for k, (a, b) in GT.items() for i in (0, 1) if ext.get(k, (None, None))[i] is None]
    return dict(missing_keys=miss, fields=total, correct=correct, missing=missing, wrong=len(errors), accuracy=correct / total,
                extra=len([k for k in ext if k not in GT]), identities_pass=sum(1 for x in flat if x[1]),
                identities_total=len(flat), identities_failed=[x[0] for x in flat if x[1] is False],
                errors=errors[:15])

if __name__ == "__main__":
    pdf, out, model = sys.argv[1:4]; runs = int(sys.argv[4]) if len(sys.argv) > 4 else 3
    thinking = sys.argv[5] if len(sys.argv) > 5 else None
    key = os.environ["GEMINI_API_KEY"]; b64 = base64.b64encode(open(pdf, "rb").read()).decode()
    for run in range(runs):
        rec = {"model": model, "thinking": thinking or "default", "run": run}
        try:
            for attempt in range(4):
                r, dt = call(model, b64, key, thinking)
                if r.status_code not in (429, 500, 503): break
                time.sleep(20 * (attempt + 1))
            rec["attempts"] = attempt + 1; rec["latency_s"] = round(dt, 1); rec["http"] = r.status_code
            d = r.json()
            if r.status_code != 200: rec["error"] = d.get("error", {}).get("message", "")[:200]
            else:
                rec["usage"] = d.get("usageMetadata", {}); rec["model_version"] = d.get("modelVersion")
                txt = "".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
                rec["raw"] = txt
                rec.update(score(json.loads(txt)["lines"]))
        except Exception as e:
            rec["error"] = f"{type(e).__name__}: {str(e)[:200]}"
        print(json.dumps({k: v for k, v in rec.items() if k not in ("errors", "raw")}), flush=True)
        open(out, "a").write(json.dumps(rec) + "\n")
        time.sleep(5)
