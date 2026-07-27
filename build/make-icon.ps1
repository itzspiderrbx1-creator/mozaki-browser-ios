Add-Type -AssemblyName System.Drawing

function New-IconBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)

    $blue = [System.Drawing.Color]::FromArgb(255, 0, 120, 212)
    $brush = New-Object System.Drawing.SolidBrush $blue
    $g.FillEllipse($brush, 0, 0, $size, $size)

    $penWidth = [Math]::Max(2, [int]($size * 0.09))
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), $penWidth
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

    $m = $size * 0.28
    $mid = $size * 0.5
    $top = $size * 0.35
    $bottom = $size * 0.68

    $points = @(
        (New-Object System.Drawing.PointF ($m), ($bottom)),
        (New-Object System.Drawing.PointF ($m), ($top)),
        (New-Object System.Drawing.PointF ($mid), ($bottom)),
        (New-Object System.Drawing.PointF ($size - $m), ($top)),
        (New-Object System.Drawing.PointF ($size - $m), ($bottom))
    )
    $g.DrawLines($pen, $points)

    $g.Dispose()
    return $bmp
}

$sizes = @(16, 32, 48, 64, 128, 256)
$bitmaps = @()
foreach ($s in $sizes) {
    $bitmaps += New-IconBitmap $s
}

# Сохраняем крупный PNG для использования в приложении/трее
$bitmaps[-1].Save("$PSScriptRoot\icon.png", [System.Drawing.Imaging.ImageFormat]::Png)

# Собираем многоразмерный .ico вручную (формат ICONDIR)
$icoPath = "$PSScriptRoot\icon.ico"
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)

$bw.Write([UInt16]0)      # reserved
$bw.Write([UInt16]1)      # type = icon
$bw.Write([UInt16]$bitmaps.Count)

$imageDataList = @()
foreach ($bmp in $bitmaps) {
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $imageDataList += ,($ms.ToArray())
}

$headerSize = 6 + (16 * $bitmaps.Count)
$offset = $headerSize
for ($i = 0; $i -lt $bitmaps.Count; $i++) {
    $size = $sizes[$i]
    $byteSize = if ($size -ge 256) { 0 } else { $size }
    $bw.Write([byte]$byteSize)   # width
    $bw.Write([byte]$byteSize)   # height
    $bw.Write([byte]0)           # color palette
    $bw.Write([byte]0)           # reserved
    $bw.Write([UInt16]1)         # color planes
    $bw.Write([UInt16]32)        # bits per pixel
    $bw.Write([UInt32]$imageDataList[$i].Length)
    $bw.Write([UInt32]$offset)
    $offset += $imageDataList[$i].Length
}
foreach ($data in $imageDataList) {
    $bw.Write($data)
}
$bw.Close()
$fs.Close()

foreach ($bmp in $bitmaps) { $bmp.Dispose() }

Write-Host "Icon created: $icoPath"
