# Shared by the bash test scripts: check <label> <code> looks for the callback in the spike log.
# The URLs carry the code in the fragment, as Better Auth does (auth/callback#token=...). Matching on the
# fragment alone also tolerates Windows adding "/" before "?" or "#".
failures=0
check() {
  if grep -q "#token=$2\"" "$log" 2>/dev/null; then line="PASS  $1"; else line="FAIL  $1"; failures=$((failures + 1)); fi
  echo "$line"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- $line" >> "$GITHUB_STEP_SUMMARY"
}
finish() {
  echo "--- spike log"; cat "$log" 2>/dev/null
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && { echo '```'; cat "$log" 2>/dev/null; echo '```'; } >> "$GITHUB_STEP_SUMMARY"
  echo "$failures failure(s)"
}
