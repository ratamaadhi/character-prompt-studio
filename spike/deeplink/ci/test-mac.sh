#!/usr/bin/env bash
# Usage: test-mac.sh <dist dir>. Installs the zip to ~/Applications and checks warm and cold callbacks.
set -u
dist="$1"; log="$HOME/promptstudio-spike.log"; app="$HOME/Applications/PromptStudio Deeplink Spike.app"
. "$(dirname "$0")/check.sh"
mkdir -p "$HOME/Applications"; ditto -x -k "$dist"/*.zip "$HOME/Applications/"; rm -f "$log"
open "$app"; sleep 6
open "promptstudio-spike://auth/callback#token=mac-warm"; sleep 4; check "macOS running app" mac-warm
osascript -e 'quit app "PromptStudio Deeplink Spike"'; sleep 4
open "promptstudio-spike://auth/callback#token=mac-cold"; sleep 8; check "macOS cold start" mac-cold
osascript -e 'quit app "PromptStudio Deeplink Spike"' || true
finish
