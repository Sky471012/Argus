<#
.SYNOPSIS
  Registers the Argus agent to start automatically at Windows logon.

.DESCRIPTION
  Creates a scheduled task "ArgusAgent" that runs `node src/index.js run`
  in the agent directory whenever the current user signs in. The agent keeps
  its enrollment state in agent/data/state.json, so it reconnects with the
  same device identity after every reboot — no re-enrollment needed.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File install-autostart.ps1
#>
param(
  [string]$AgentDir = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'

$node = (Get-Command node -ErrorAction Stop).Source
$runner = Join-Path $AgentDir 'src\index.js'
if (-not (Test-Path $runner)) {
  throw "Cannot find $runner — run this script from the agent directory."
}

$action = New-ScheduledTaskAction -Execute $node -Argument "`"$runner`" run" -WorkingDirectory $AgentDir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName 'ArgusAgent' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host "Scheduled task 'ArgusAgent' registered — the agent will start at next logon."
Write-Host "Start it now with: Start-ScheduledTask -TaskName 'ArgusAgent'"
