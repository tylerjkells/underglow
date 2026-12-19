# Underglow's own helper for the system widget (main/system.js): the graphics card's load and the network's speed, read
# from Windows' performance counters every two seconds, one JSON line each: { "gpu": 12.5, "down": 1024, "up": 80 }
# (percent, and bytes a second). It reads nothing else, and ends by itself when Underglow does.
param([int]$Parent = 0)
$ErrorActionPreference = 'SilentlyContinue'

# The network cards in use: their counters are named after their descriptions, with ( ) # \ / changed.
function Get-Cards {
  $cards = @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object {
    ($_.InterfaceDescription -replace '\(', '[' -replace '\)', ']' -replace '#', '_' -replace '[\\/]', '_').ToLowerInvariant()
  })
  return ,$cards
}

$paths = @(
  '\GPU Engine(*engtype_3D)\Utilization Percentage',
  '\Network Interface(*)\Bytes Received/sec',
  '\Network Interface(*)\Bytes Sent/sec'
)

while ($true) {
  $cards = Get-Cards
  # The counters' list of instances is read once per run: run again every 30 seconds, so programs started since (each
  # has its own GPU engines) are counted too.
  Get-Counter -Counter $paths -SampleInterval 2 -MaxSamples 15 | ForEach-Object {
    if ($Parent -and -not (Get-Process -Id $Parent)) { exit }
    $byCard = @{}
    $down = 0.0; $up = 0.0; $downAll = 0.0; $upAll = 0.0
    foreach ($sample in $_.CounterSamples) {
      $path = $sample.Path.ToLowerInvariant()
      if ($path -like '*\gpu engine(*') {
        # Engines of the same card add up; with two cards, the busier one is said.
        $card = if ($sample.InstanceName -match 'luid_(0x[0-9a-f]+_0x[0-9a-f]+)') { $Matches[1] } else { 'one' }
        $byCard[$card] = [double]($byCard[$card]) + $sample.CookedValue
      } elseif ($path -like '*bytes received/sec') {
        $downAll += $sample.CookedValue
        if ($cards -contains $sample.InstanceName.ToLowerInvariant()) { $down += $sample.CookedValue }
      } elseif ($path -like '*bytes sent/sec') {
        $upAll += $sample.CookedValue
        if ($cards -contains $sample.InstanceName.ToLowerInvariant()) { $up += $sample.CookedValue }
      }
    }
    if ($down -eq 0 -and $up -eq 0) { $down = $downAll; $up = $upAll }
    $gpu = $null
    if ($byCard.Count) { $gpu = [math]::Round([math]::Min(100, ($byCard.Values | Measure-Object -Maximum).Maximum), 1) }
    try {
      [Console]::Out.WriteLine((@{ gpu = $gpu; down = [math]::Round($down); up = [math]::Round($up) } | ConvertTo-Json -Compress))
      [Console]::Out.Flush()
    } catch { exit }
  }
  if ($Parent -and -not (Get-Process -Id $Parent)) { exit }
}
