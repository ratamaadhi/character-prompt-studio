#!/usr/bin/env bash
# Usage: test-linux.sh <dist dir>. Runs the AppImage under Xvfb and opens callbacks with xdg-open, first
# relying on app.setAsDefaultProtocolClient alone (variant A), then with a self-written .desktop file (B).
set -u
dist="$1"; log="$HOME/promptstudio-spike.log"
. "$(dirname "$0")/check.sh"
appimage="$(ls "$dist"/*.AppImage)"; chmod +x "$appimage"
Xvfb :99 -screen 0 1280x800x24 >/dev/null 2>&1 & export DISPLAY=:99; sleep 2
rm -f "$log"

# Without a desktop environment xdg-open runs the handler in the foreground, so it is detached and capped.
# The AppImage is stopped by killing its FUSE runtime, so bash reports a harmless "Bus error" for it.
open_url() { timeout 30 xdg-open "$1" >>/tmp/xdg-open.out 2>&1 & }

stop() { pkill -f "$appimage" || true; pkill -f promptstudio-spike || true; sleep 3; }

"$appimage" --no-sandbox >/tmp/spike-a.out 2>&1 & sleep 8
open_url "promptstudio-spike://auth/callback#token=linux-a-warm"; sleep 5; check "AppImage A (setAsDefaultProtocolClient) running app" linux-a-warm
stop
open_url "promptstudio-spike://auth/callback#token=linux-a-cold"; sleep 10; check "AppImage A (setAsDefaultProtocolClient) cold start" linux-a-cold
stop
echo "xdg-mime default after A: $(xdg-mime query default x-scheme-handler/promptstudio-spike)"

SPIKE_APPIMAGE_DESKTOP=1 "$appimage" --no-sandbox >/tmp/spike-b.out 2>&1 & sleep 8
echo "xdg-mime default after B: $(xdg-mime query default x-scheme-handler/promptstudio-spike)"
open_url "promptstudio-spike://auth/callback#token=linux-b-warm"; sleep 5; check "AppImage B (own .desktop file) running app" linux-b-warm
stop
open_url "promptstudio-spike://auth/callback#token=linux-b-cold"; sleep 10; check "AppImage B (own .desktop file) cold start" linux-b-cold
stop
echo "--- xdg-open output"; cat /tmp/xdg-open.out 2>/dev/null; cat "$HOME/.local/share/applications/promptstudio-spike.desktop" 2>/dev/null
echo "--- app stderr A"; tail -20 /tmp/spike-a.out; echo "--- app stderr B"; tail -20 /tmp/spike-b.out
finish
