"""Load the hand-keyed ground-truth fixture as {"BS.270": (current, prior), ...}."""
import json, os

def load(path=os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "gas-2025-consolidated.json")):
    d = json.load(open(path, encoding="utf-8"))
    return {f"{l['statement']}.{l['code']}": (l["current"], l["prior"]) for l in d["lines"]}

GT = load()
