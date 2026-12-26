/**
 * Asks Windows to run the browser this process started at full speed. Windows guesses that a browser without a window is
 * background work and may move it to a laptop's efficiency cores, where the same work took 80 ms instead of 22 ms (Core Ultra 5
 * 226V), and it can change its mind in the middle of a benchmark. Other systems need nothing. The request ends with each process.
 */
import { execFileSync } from 'node:child_process'

const script = (root: number): string => `
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Speed {
  [StructLayout(LayoutKind.Sequential)] struct State { public uint Version, ControlMask, StateMask; }
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern bool SetProcessInformation(IntPtr handle, int kind, ref State state, int size);
  // ProcessPowerThrottling (4), PROCESS_POWER_THROTTLING_EXECUTION_SPEED (1) controlled and off: never throttled
  public static bool Full(int pid) {
    var handle = OpenProcess(0x0200, false, pid);
    if (handle == IntPtr.Zero) return false;
    var state = new State { Version = 1, ControlMask = 1, StateMask = 0 };
    var ok = SetProcessInformation(handle, 4, ref state, 12);
    CloseHandle(handle);
    return ok;
  }
}
'@
$all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CommandLine
$ids = @(${root})
do { $before = $ids.Count; $ids = @($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object { [int]$_.ProcessId }) | Select-Object -Unique) } while ($ids.Count -gt $before)
$done = @($all | Where-Object { $ids -contains $_.ProcessId -and $_.Name -match '^(chrome|msedge)\\.exe$' -and [Speed]::Full($_.ProcessId) } | ForEach-Object { if ($_.CommandLine -match '--type=([\\w-]+)') { $Matches[1] } else { 'browser' } })
$done -join ' '
`

/** Call once the page is open, so its renderer process exists. Throws when the drawing processes could not be set. */
export function runBrowserAtFullSpeed(): void {
  if (process.platform !== 'win32') return
  const encoded = Buffer.from(script(process.pid), 'utf16le').toString('base64')
  const kinds = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split(/\s+/)
  if (!kinds.includes('renderer') || !kinds.includes('gpu-process')) throw new Error('Windows did not accept the full-speed request for the browser')
}
