param(
  [Parameter(Mandatory = $true)][int]$ProcessId,
  [Parameter(Mandatory = $true)][string]$Destination,
  [switch]$Cancel
)

$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DocinOwnedPicker {
  [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr hwnd, int id);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder value, int count);
  [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW", CharSet = CharSet.Unicode)]
  public static extern IntPtr Write(IntPtr hwnd, uint message, IntPtr wparam, string value, uint flags, uint timeout, out UIntPtr result);
  [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW", CharSet = CharSet.Unicode)]
  public static extern IntPtr Read(IntPtr hwnd, uint message, IntPtr wparam, StringBuilder value, uint flags, uint timeout, out UIntPtr result);
  [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")]
  public static extern IntPtr Command(IntPtr hwnd, uint message, IntPtr wparam, IntPtr lparam, uint flags, uint timeout, out UIntPtr result);
}
'@

$deadline = [DateTime]::UtcNow.AddSeconds(15)
$dialog = [IntPtr]::Zero
do {
  $main = (Get-Process -Id $ProcessId).MainWindowHandle
  $candidate = [DocinOwnedPicker]::GetLastActivePopup($main)
  $title = [Text.StringBuilder]::new(256)
  [void][DocinOwnedPicker]::GetWindowText($candidate, $title, 256)
  if ($title.ToString() -eq 'Select Folder') { $dialog = $candidate; break }
  Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)
if ($dialog -eq [IntPtr]::Zero) { throw 'The owned native folder picker did not open.' }

$result = [UIntPtr]::Zero
if ($Cancel) {
  $button = [DocinOwnedPicker]::GetDlgItem($dialog, 2)
  if ([DocinOwnedPicker]::Command($dialog, 0x111, [IntPtr]2, $button, 2, 5000, [ref]$result) -eq [IntPtr]::Zero) {
    throw 'The owned native picker did not acknowledge cancellation.'
  }
  exit 0
}

$path = [IO.Path]::GetFullPath($Destination)
if (-not [IO.Directory]::Exists($path)) { throw 'The synthetic destination must already exist.' }
$edit = [DocinOwnedPicker]::GetDlgItem($dialog, 1152)
$button = [DocinOwnedPicker]::GetDlgItem($dialog, 1)
if ($edit -eq [IntPtr]::Zero -or $button -eq [IntPtr]::Zero) {
  throw 'Expected controls were absent; refusing to accept the default folder.'
}
if ([DocinOwnedPicker]::Command($dialog, 0x28, $edit, [IntPtr]1, 2, 5000, [ref]$result) -eq [IntPtr]::Zero) {
  throw 'Could not focus the owned folder entry.'
}
if ([DocinOwnedPicker]::Write($edit, 0xC, [IntPtr]::Zero, $path, 2, 5000, [ref]$result) -eq [IntPtr]::Zero) {
  throw 'Could not enter the synthetic destination.'
}
$entered = [Text.StringBuilder]::new(32768)
if ([DocinOwnedPicker]::Read($edit, 0xD, [IntPtr]32768, $entered, 2, 5000, [ref]$result) -eq [IntPtr]::Zero) {
  throw 'Could not verify the native folder entry.'
}
if ($entered.ToString() -cne $path) {
  throw 'Native folder entry mismatch; refusing to accept the default folder.'
}
if ([DocinOwnedPicker]::Command($dialog, 0x28, $button, [IntPtr]1, 2, 5000, [ref]$result) -eq [IntPtr]::Zero) {
  throw 'Could not finish entering the synthetic destination.'
}
if ([DocinOwnedPicker]::Command($dialog, 0x111, [IntPtr]1, $button, 2, 5000, [ref]$result) -eq [IntPtr]::Zero) {
  throw 'The owned native picker did not acknowledge selection.'
}
Write-Output "Selected verified synthetic destination: $path"
