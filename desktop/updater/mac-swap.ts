// The helper script that replaces the macOS bundle after the app has quit (D18; proven in the stage 0
// prototype). It runs detached from the app: waits for the app's PID to exit, moves the old bundle
// aside, moves the staged bundle into place, checks it (executable present, expected version), rolls
// back on any failure, relaunches whichever bundle is in place, and removes the staging folder.
// Paths and the version arrive as positional arguments, never spliced into the script text.
// The outcome (installed / rolled-back / skipped / restore-failed) is written as JSON to the result
// file, which the app reads on its next start. If restoring the old bundle fails, the staging folder
// (holding previous.app) is kept and marked KEEP instead of deleted.
// SWAP_OPEN and SWAP_SETTLE exist for tests only (relaunch command, pause before cleanup).

export const SWAP_SCRIPT = `#!/bin/sh
# args: <pid> <bundle> <staged bundle> <staging dir> <expected version> <log file> <result file>
PID="$1"; APP="$2"; NEW="$3"; STAGE="$4"; EXPECT="$5"; LOG="$6"; RESULT="$7"
exec >>"$LOG" 2>&1
echo "== $(date '+%Y-%m-%d %H:%M:%S') swap to $EXPECT"
result() { printf '{"version":"%s","outcome":"%s"}\n' "$EXPECT" "$1" > "$RESULT"; }
i=0
while kill -0 "$PID" 2>/dev/null; do
  i=$((i+1))
  if [ $i -gt 600 ]; then echo "app did not exit within 60s; update skipped"; result skipped; rm -rf "$STAGE"; exit 1; fi
  sleep 0.1
done
plist_value() { /usr/bin/plutil -extract "$2" raw "$1/Contents/Info.plist" 2>/dev/null; }
BAK="$STAGE/previous.app"
KEEP=""
if ! mv "$APP" "$BAK"; then
  echo "could not move the current app aside; update skipped"
  result skipped
elif ! mv "$NEW" "$APP"; then
  echo "could not move the new app into place; restoring"
  if mv "$BAK" "$APP"; then result rolled-back; else KEEP=1; fi
else
  EXE="$(plist_value "$APP" CFBundleExecutable)"
  VERSION="$(plist_value "$APP" CFBundleShortVersionString)"
  if [ -z "$EXE" ] || [ ! -x "$APP/Contents/MacOS/$EXE" ] || [ "$VERSION" != "$EXPECT" ]; then
    echo "new app failed its check (exe='$EXE' version='$VERSION'); restoring"
    if mv "$APP" "$STAGE/rejected.app" && mv "$BAK" "$APP"; then result rolled-back; else KEEP=1; fi
  else
    echo "swap ok"
    result installed
  fi
fi
if [ -n "$KEEP" ]; then
  # Never delete the only copy: leave the staging folder (with previous.app) for manual recovery.
  echo "RESTORE FAILED: the previous app is kept in $BAK"
  : > "$STAGE/KEEP"
  result restore-failed
  exit 1
fi
"\${SWAP_OPEN:-/usr/bin/open}" -n "$APP"
echo "relaunch rc=$?"
sleep "\${SWAP_SETTLE:-2}"
rm -rf "$STAGE"
`;

/** Arguments for SWAP_SCRIPT, in order. */
export function swapArgs(input: {
  pid: number;
  bundlePath: string;
  stagedBundlePath: string;
  stagingDir: string;
  expectedVersion: string;
  logFile: string;
  resultFile: string;
}): string[] {
  return [
    String(input.pid),
    input.bundlePath,
    input.stagedBundlePath,
    input.stagingDir,
    input.expectedVersion,
    input.logFile,
    input.resultFile,
  ];
}
