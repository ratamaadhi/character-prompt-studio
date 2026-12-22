# Usage: test-windows.ps1 <dist dir>. Silent NSIS install, then warm and cold callbacks via ShellExecute.
param([string]$Dist)
$log = Join-Path $HOME "promptstudio-spike.log"
$failures = 0
function Check($label, $code) {
  $found = (Test-Path $log) -and (Select-String -Path $log -SimpleMatch "#token=$code`"" -Quiet)
  $line = if ($found) { "PASS  $label" } else { $script:failures++; "FAIL  $label" }
  Write-Output $line; if ($env:GITHUB_STEP_SUMMARY) { Add-Content $env:GITHUB_STEP_SUMMARY "- $line" }
}
function Stop-Spike { Get-Process | Where-Object { $_.Path -like "*PromptStudio Deeplink Spike*" } | Stop-Process -Force; Start-Sleep 3 }

$installer = Get-ChildItem $Dist -Filter "*.exe" | Select-Object -First 1
Start-Process $installer.FullName -ArgumentList "/S" -Wait
Start-Sleep 3; Stop-Spike
$exe = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter "PromptStudio Deeplink Spike.exe" | Select-Object -First 1
Write-Output "installed: $($exe.FullName)"
Write-Output "registry: $((Get-ItemProperty 'HKCU:\Software\Classes\promptstudio-spike\shell\open\command' -ErrorAction SilentlyContinue).'(default)')"
Remove-Item $log -ErrorAction SilentlyContinue

Start-Process $exe.FullName; Start-Sleep 8
Start-Process "promptstudio-spike://auth/callback#token=win-warm"; Start-Sleep 5; Check "Windows NSIS running app" "win-warm"
Stop-Spike
Start-Process "promptstudio-spike://auth/callback#token=win-cold"; Start-Sleep 10; Check "Windows NSIS cold start" "win-cold"
Stop-Spike

Write-Output "--- spike log"; Get-Content $log -ErrorAction SilentlyContinue
if ($env:GITHUB_STEP_SUMMARY) { Add-Content $env:GITHUB_STEP_SUMMARY '```'; Get-Content $log -ErrorAction SilentlyContinue | Add-Content $env:GITHUB_STEP_SUMMARY; Add-Content $env:GITHUB_STEP_SUMMARY '```' }
Write-Output "$failures failure(s)"
