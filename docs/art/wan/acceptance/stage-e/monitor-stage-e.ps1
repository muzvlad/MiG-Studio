param(
  [Parameter(Mandatory = $true)][string]$OutCsv,
  [int]$IntervalSeconds = 2
)

# Сбор показателей оборудования во время контрольной генерации.
# Пишет CSV построчно: без перезаписи существующего файла.
#
# Числа записываются в инвариантной культуре (точка как десятичный разделитель),
# а показатели GPU читаются отдельными запросами nvidia-smi: иначе локальная
# культура добавляет разделители разрядов и ломает разбор CSV.

$ErrorActionPreference = 'Stop'
$invariant = [System.Globalization.CultureInfo]::InvariantCulture

$comfyPid = (Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
  Where-Object { $_.CommandLine -like '*ComfyUI*main.py*' } |
  Select-Object -First 1 -ExpandProperty ProcessId)

if (Test-Path $OutCsv) {
  Remove-Item $OutCsv -Force
}

'Timestamp,ElapsedSeconds,GpuMemoryUsedMiB,GpuMemoryTotalMiB,GpuUtilizationPercent,GpuTemperatureC,SystemRamUsedMiB,SystemRamFreeMiB,ComfyProcessRamMiB,ComfyCpuSeconds,SystemCpuLoadPercent,DiskEFreeBytes' |
  Set-Content -Path $OutCsv -Encoding utf8

$start = Get-Date
$rows = 0

while ($true) {
  $now = Get-Date
  $elapsed = [math]::Round(($now - $start).TotalSeconds, 1)

  $gpuUsed = ((& nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits 2>$null) -replace '[^\d]', '')
  $gpuTotal = ((& nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>$null) -replace '[^\d]', '')
  $gpuUtil = ((& nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits 2>$null) -replace '[^\d]', '')
  $gpuTemp = ((& nvidia-smi --query-gpu=temperature.gpu --format=csv,noheader,nounits 2>$null) -replace '[^\d]', '')

  $os = Get-CimInstance Win32_OperatingSystem
  $ramFreeKb = [double]$os.FreePhysicalMemory
  $ramTotalKb = [double]$os.TotalVisibleMemorySize

  $cpuLoad = 0
  try {
    $cpuLoad = [int](Get-CimInstance Win32_Processor).LoadPercentage
  } catch {
    $cpuLoad = -1
  }

  $comfyRam = 0
  $comfyCpu = 0
  if ($comfyPid -ne $null) {
    $proc = Get-Process -Id $comfyPid -ErrorAction SilentlyContinue
    if ($proc -ne $null) {
      $comfyRam = [math]::Round($proc.WorkingSet64 / 1MB, 1)
      $comfyCpu = [math]::Round($proc.CPU, 1)
    }
  }

  $diskFree = (Get-PSDrive E -ErrorAction SilentlyContinue).Free

  $values = @(
    $now.ToString('yyyy-MM-ddTHH:mm:ss.fff', $invariant),
    $elapsed,
    $gpuUsed,
    $gpuTotal,
    $gpuUtil,
    $gpuTemp,
    [math]::Round(($ramTotalKb - $ramFreeKb) / 1024, 1),
    [math]::Round($ramFreeKb / 1024, 1),
    $comfyRam,
    $comfyCpu,
    $cpuLoad,
    $diskFree
  ) | ForEach-Object { $_.ToString($invariant) }

  Add-Content -Path $OutCsv -Value ($values -join ',') -Encoding utf8
  $rows += 1

  if ($rows % 30 -eq 0) {
    Write-Output ("[{0}] gpu={1}MiB/{2}MiB {3}% ram_free={4}MiB" -f $now.ToString('HH:mm:ss'), $gpuUsed, $gpuTotal, $gpuUtil, [math]::Round($ramFreeKb / 1024, 1))
  }

  Start-Sleep -Seconds $IntervalSeconds
}
