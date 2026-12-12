<#
.SYNOPSIS
  Removes the ArgusAgent scheduled task (agent stops auto-starting at logon).
  The running process is NOT killed and enrollment state is kept.
#>
Unregister-ScheduledTask -TaskName 'ArgusAgent' -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "Scheduled task 'ArgusAgent' removed."
