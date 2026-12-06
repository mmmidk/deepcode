#Requires -Version 5.1
[CmdletBinding()]
param(
  [string]$Source = $PSScriptRoot,
  [switch]$NoDesktop,
  [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'
$AppName    = 'deepcode'
$AppExe     = 'deepcode.exe'
$InstallDir = Join-Path $env:LOCALAPPDATA 'Programs\deepcode'
$TargetExe  = Join-Path $InstallDir $AppExe

function Write-Step([string]$Message) { Write-Host "  $Message" }

$running = Get-Process -Name 'deepcode' -ErrorAction SilentlyContinue
if ($running) {
  Write-Host 'deepcode is running. Close it and run this again.'
  exit 2
}

if (-not (Test-Path -LiteralPath (Join-Path $Source $AppExe))) {
  Write-Host "Source tree has no $AppExe : $Source"
  exit 3
}

Write-Host "Installing to $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$rc = Start-Process -FilePath 'robocopy.exe' -ArgumentList @(
  "`"$Source`"", "`"$InstallDir`"",
  '/E', '/COPY:DAT', '/R:2', '/W:2', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'
) -Wait -PassThru -NoNewWindow
if ($rc.ExitCode -ge 8) {
  Write-Host "Copy failed, robocopy exit code $($rc.ExitCode)"
  exit 4
}
Write-Step "files copied"

$shell = New-Object -ComObject WScript.Shell

function New-AppShortcut([string]$LinkPath) {
  $parent = Split-Path -Parent $LinkPath
  if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
  $lnk = $shell.CreateShortcut($LinkPath)
  $lnk.TargetPath       = $TargetExe
  $lnk.WorkingDirectory = $InstallDir
  $lnk.IconLocation     = "$TargetExe,0"
  $lnk.Description      = 'deepcode'
  $lnk.Save()
}

$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
New-AppShortcut (Join-Path $startMenu "$AppName.lnk")
Write-Step 'start menu shortcut'

if (-not $NoDesktop) {
  $desktop = [Environment]::GetFolderPath('Desktop')
  New-AppShortcut (Join-Path $desktop "$AppName.lnk")
  Write-Step 'desktop shortcut'
}

$pinnedDir = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
$repaired  = 0
if (Test-Path -LiteralPath $pinnedDir) {
  foreach ($file in Get-ChildItem -LiteralPath $pinnedDir -Filter *.lnk -ErrorAction SilentlyContinue) {
    try {
      $lnk = $shell.CreateShortcut($file.FullName)
      $isDeepcode = ($lnk.TargetPath -match 'deepcode') -or ($file.BaseName -match 'deepcode')
      if (-not $isDeepcode) { continue }
      if ($lnk.TargetPath -eq $TargetExe) { continue }
      $lnk.TargetPath       = $TargetExe
      $lnk.WorkingDirectory = $InstallDir
      $lnk.IconLocation     = "$TargetExe,0"
      $lnk.Save()
      $repaired++
    } catch { }
  }
}
if ($repaired -gt 0) { Write-Step "repaired $repaired taskbar pin(s)" }

Get-ChildItem -LiteralPath $InstallDir -Recurse -File -ErrorAction SilentlyContinue |
  Unblock-File -ErrorAction SilentlyContinue
Write-Step 'unblocked'

Write-Host "Done. Launch: $TargetExe"
if (-not $NoLaunch) {
  Start-Process -FilePath $TargetExe -WorkingDirectory $InstallDir
}
