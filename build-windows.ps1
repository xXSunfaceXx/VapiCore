#Requires -Version 5.1
[CmdletBinding(DefaultParameterSetName='Build')]
param(
    [Parameter(Position=0)][ValidateSet('nsis','portable')][string]$Format = 'nsis',
    [Parameter(ParameterSetName='Check')][switch]$Check,
    [Parameter(ParameterSetName='Install')][switch]$Install
)
$mode = @()
if ($Install) { $mode += '-Install' }
if ($Check) { $mode += '-Check' }
& (Join-Path $PSScriptRoot 'build-windows.cmd') $Format @mode
if ($LASTEXITCODE -ne 0) { throw 'Build or prerequisite check failed. See BUILDING.md.' }
