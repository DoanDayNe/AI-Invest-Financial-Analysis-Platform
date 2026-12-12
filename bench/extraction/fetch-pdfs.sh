#!/usr/bin/env bash
# Downloads each ground-truth report and cuts out the statement pages (balance sheet, income
# statement, cash flow) with poppler (pdfseparate/pdfunite). PDFs are not committed.
# Usage: bash bench/extraction/fetch-pdfs.sh   (needs curl, python3 and poppler-utils)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/pdfs"; tmp="$(mktemp -d)"
mkdir -p "$out"
for f in "$here"/ground-truth/*.json; do
  read -r ticker url first last < <(python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["ticker"], d["source_url"], *d["statement_pages"])' "$f")
  [ -s "$out/$ticker.pdf" ] && { echo "$ticker: cached"; continue; }
  curl -sfL -o "$tmp/$ticker-full.pdf" "$url"
  pdfseparate -f "$first" -l "$last" "$tmp/$ticker-full.pdf" "$tmp/$ticker-%03d.pdf"
  pdfunite "$tmp/$ticker"-[0-9][0-9][0-9].pdf "$out/$ticker.pdf"
  echo "$ticker: pages $first-$last -> $(du -h "$out/$ticker.pdf" | cut -f1)"
done
rm -rf "$tmp"
