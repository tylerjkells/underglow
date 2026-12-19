# Runs one of iBaila's helpers that expect iBaila's host (agents.ps1, which hands each its $IBailaIn and $IBailaOut) on
# its own, over this process's console: Underglow starts one process per helper.
#   run.ps1 -Helper loopback|effects
param([Parameter(Mandatory = $true)][ValidateSet('loopback', 'effects')][string]$Helper)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$IBailaIn = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$IBailaOut = [Console]::Out
. (Join-Path $PSScriptRoot "$Helper.ps1")
