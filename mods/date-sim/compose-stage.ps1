# Draws each character card over its background: powershell -File compose-stage.ps1 <jobs.json>
# jobs.json: [{ "background": "<png>", "card": "<png>", "out": "<png>" }]. The result has the
# background's size; a card of another shape is scaled to cover it, centred (same shape: exact).
# Used by import-cast.cjs. Prints nothing on success; stops at the first error.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
# Windows PowerShell's ConvertFrom-Json gives a JSON array as one object: foreach enumerates it.
$jobs = Get-Content -LiteralPath $args[0] -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($job in $jobs) {
  $bg = [System.Drawing.Image]::FromFile($job.background)
  $card = [System.Drawing.Image]::FromFile($job.card)
  try {
    $w = $bg.Width; $h = $bg.Height
    $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      $g.DrawImage($bg, 0, 0, $w, $h)
      $scale = [Math]::Max($w / $card.Width, $h / $card.Height)
      $cw = $card.Width * $scale; $ch = $card.Height * $scale
      $g.DrawImage($card, [single](($w - $cw) / 2), [single](($h - $ch) / 2), [single]$cw, [single]$ch)
    } finally { $g.Dispose() }
    $dir = Split-Path -Parent $job.out
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $bmp.Save($job.out, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
  } finally { $bg.Dispose(); $card.Dispose() }
}
