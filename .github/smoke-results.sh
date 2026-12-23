#!/usr/bin/env bash
# Decides whether the smoke legs of a desktop run allow a draft release (desktop.yml, job release).
# Every leg must succeed, except "smoke macOS arm64" when GitHub never started it: cancelled with no
# steps, which is what "not acquired by Runner of type hosted" leaves behind.
# Usage: smoke-results.sh <jobs API path>   (or SMOKE_JOBS_TSV=<file> to read conclusion/steps/name rows)
set -euo pipefail
if [ -n "${SMOKE_JOBS_TSV:-}" ]; then
  rows=$(cat "$SMOKE_JOBS_TSV")
else
  rows=$(gh api "$1" --jq '.jobs[] | select(.name | startswith("smoke ")) | "\(.conclusion)\t\(.steps | length)\t\(.name)"')
fi
[ -n "$rows" ] || { echo "::error::No smoke jobs found"; exit 1; }
printf '%s\n' "$rows" | awk -F'\t' '
  $1 == "success" { print "ok: " $3; next }
  $3 == "smoke macOS arm64" && $1 == "cancelled" && $2 == 0 {
    print "::warning::" $3 " never got a runner; the draft goes ahead without it. Test that installer by hand."; next
  }
  { print "::error::" $3 " ended " $1 " after " $2 " steps"; bad = 1 }
  END { exit bad }'
