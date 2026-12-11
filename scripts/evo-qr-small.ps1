Add-Type -AssemblyName System.Drawing
$p = 'C:\Users\User\liciteagora\wa-evolution\qr.png'
$src = [System.Drawing.Image]::FromFile($p)
$dst = New-Object System.Drawing.Bitmap 240,240
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$g.DrawImage($src, 0, 0, 240, 240)
$g.Dispose(); $src.Dispose()
$dst.Save($p, [System.Drawing.Imaging.ImageFormat]::Png)
$dst.Dispose()
Invoke-Item $p
