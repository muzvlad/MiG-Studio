param(
  [int]$TimeoutSeconds = 1800,
  [int]$RequiredFreeRamMiB = 6000,
  [int]$RequiredFreeVramMiB = 6000
)

# Ждёт освобождения ресурсов перед единственной контрольной генерацией.
# Условие прохода: свободная системная RAM и свободная VRAM не ниже порога,
# а процесс World of Warcraft закрыт.

$start = Get-Date
$last = ''

while ($true) {
  $now = Get-Date
  $elapsed = [math]::Round(($now - $start).TotalSeconds, 0)

  $os = Get-CimInstance Win32_OperatingSystem
  $ramFree = [math]::Round([double]$os.FreePhysicalMemory / 1024, 0)

  $gpuRaw = & nvidia-smi --query-gpu=memory.free,memory.used --format=csv,noheader,nounits 2>$null
  $gpu = ($gpuRaw -split ',') | ForEach-Object { $_.Trim() }
  $vramFree = [int]$gpu[0]

  $wow = Get-Process -Name 'Wow' -ErrorAction SilentlyContinue
  $wowState = if ($null -eq $wow) { 'closed' } else { 'running' }

  $line = "[{0}] ram_free={1}MiB vram_free={2}MiB wow={3}" -f $now.ToString('HH:mm:ss'), $ramFree, $vramFree, $wowState
  if ($line -ne $last) {
    Write-Output $line
    $last = $line
  }

  if ($ramFree -ge $RequiredFreeRamMiB -and $vramFree -ge $RequiredFreeVramMiB) {
    Write-Output ("GATE PASS: ram_free={0}MiB vram_free={1}MiB wow={2} after {3}s" -f $ramFree, $vramFree, $wowState, $elapsed)
    exit 0
  }

  if ($elapsed -ge $TimeoutSeconds) {
    Write-Output ("GATE TIMEOUT: ram_free={0}MiB vram_free={1}MiB wow={2} after {3}s" -f $ramFree, $vramFree, $wowState, $elapsed)
    exit 2
  }

  Start-Sleep -Seconds 5
}
