# Builds every icon size from public\icon-original.png (your picture).
# The picture's own pixels are used; only the white background is cut away.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$pub = Join-Path (Split-Path $PSScriptRoot) 'public'
$src = [Drawing.Bitmap]::FromFile("$pub\icon-original.png")

# Find the gem's outline: the bounds of everything that isn't near-white.
$minX = $src.Width; $minY = $src.Height; $maxX = 0; $maxY = 0
$leftTop = $src.Height; $leftBottom = 0
for ($y = 0; $y -lt $src.Height; $y++) {
  for ($x = 0; $x -lt $src.Width; $x++) {
    $p = $src.GetPixel($x, $y)
    if ($p.R -lt 200) {
      if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
      if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
    }
  }
}
for ($y = 0; $y -lt $src.Height; $y++) {
  if ($src.GetPixel($minX + 2, $y).R -lt 200) {
    if ($y -lt $leftTop) { $leftTop = $y }; if ($y -gt $leftBottom) { $leftBottom = $y }
  }
}
"Gem bounds: x $minX-$maxX, y $minY-$maxY, side edge y $leftTop-$leftBottom"

function New-GemBitmap([int]$size, [double]$pad, $background) {
  $bmp = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  if ($background) { $g.Clear($background) }
  $h = $maxY - $minY; $scale = $size * (1 - 2 * $pad) / $h
  $cx = ($minX + $maxX) / 2; $cy = ($minY + $maxY) / 2
  # Scale the picture onto its own layer, then fill the gem outline with it.
  $layer = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $lg = [Drawing.Graphics]::FromImage($layer)
  $lg.InterpolationMode = 'HighQualityBicubic'; $lg.PixelOffsetMode = 'HighQuality'
  $lg.Clear([Drawing.Color]::White)
  $lg.DrawImage($src, [Drawing.RectangleF]::new($size / 2 - $cx * $scale, $size / 2 - $cy * $scale, $src.Width * $scale, $src.Height * $scale))
  $lg.Dispose()
  $i = 1.6 # inset in source pixels, hides the white fringe
  $pts = @(
    @($cx, ($minY + $i)), @(($maxX - $i), ($leftTop + $i)), @(($maxX - $i), ($leftBottom - $i)),
    @($cx, ($maxY - $i)), @(($minX + $i), ($leftBottom - $i)), @(($minX + $i), ($leftTop + $i))
  ) | ForEach-Object { [Drawing.PointF]::new($size / 2 + ($_[0] - $cx) * $scale, $size / 2 + ($_[1] - $cy) * $scale) }
  $brush = New-Object Drawing.TextureBrush $layer
  $g.FillPolygon($brush, [Drawing.PointF[]]$pts)
  $brush.Dispose(); $layer.Dispose(); $g.Dispose()
  return $bmp
}

foreach ($s in 512, 192) { $b = New-GemBitmap $s 0.04 $null; $b.Save("$pub\icon-$s.png", 'Png'); $b.Dispose() }
$b = New-GemBitmap 180 0.14 ([Drawing.Color]::White); $b.Save("$pub\apple-touch-icon.png", 'Png'); $b.Dispose()
$b = New-GemBitmap 512 0.2 ([Drawing.Color]::White); $b.Save("$pub\icon-maskable.png", 'Png'); $b.Dispose()

# Windows .ico with several sizes
$sizes = 16, 24, 32, 48, 64, 128, 256; $blobs = @()
foreach ($s in $sizes) {
  $b = New-GemBitmap $s 0.02 $null; $m = New-Object IO.MemoryStream
  $b.Save($m, 'Png'); $blobs += , $m.ToArray(); $b.Dispose()
}
$fs = [IO.File]::Create("$pub\sapphire.ico"); $w = New-Object IO.BinaryWriter $fs
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$off = 6 + 16 * $sizes.Count
for ($k = 0; $k -lt $sizes.Count; $k++) {
  $d = [byte]($sizes[$k] % 256)
  $w.Write($d); $w.Write($d); $w.Write([byte]0); $w.Write([byte]0)
  $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$blobs[$k].Length); $w.Write([uint32]$off)
  $off += $blobs[$k].Length
}
foreach ($x in $blobs) { $w.Write([byte[]]$x) }
$w.Close(); $src.Dispose()
'Icons written.'
