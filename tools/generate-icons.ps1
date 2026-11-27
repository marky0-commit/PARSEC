#Requires -Version 5.1
<#
.SYNOPSIS
    Regenerates every PARSEC app icon (web + Android) from the master artwork.

.DESCRIPTION
    Single source of truth: <project root>/icon.jpg (1024x1024, black background,
    white mark). The artwork is measured once (glyph bounding box + furthest pixel
    radius from that centre) and every output is derived from that measurement, so
    the mark is optically centred and sized identically across platforms:

      web            square, no mask        mark fills ~84% of the canvas
                     favicons              ~90% (legibility at 16-32 px)
                     maskable              fits the 40% safe circle (r <= 0.36 w)
                     brand-mark            glyph only, white on transparent,
                                           fitted to r <= 0.44 w for the in-app
                                           circular HUD badge / loading screen
      android legacy square                ~84%
                     round                 fits the inscribed circle (r <= 0.40 w)
                     adaptive foreground   white on transparent, honours the
                                           66dp safe circle of the 108dp canvas

    Outputs are written to public/ (copied verbatim into dist/ by Vite) and to
    android/app/src/main/res/mipmap-*/ (legacy + adaptive launcher icons).

    Nothing but Windows PowerShell 5.1 and .NET's System.Drawing is required, so
    the build has no extra dependency. Re-run after replacing icon.jpg:

        powershell -ExecutionPolicy Bypass -File tools\generate-icons.ps1

    Then rebuild the web bundle and re-sync the native project:

        npm run build
        npx cap sync android
#>
param(
    [string]$Source = (Join-Path (Split-Path -Parent $PSScriptRoot) 'icon.jpg'),
    [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$code = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;

public static class ParsecIcons
{
    // Master artwork, opaque as authored, plus a white+alpha copy used for the
    // adaptive foreground (alpha = luminance, with the JPEG's near-black noise
    // clipped to fully transparent).
    private static Bitmap Src;
    private static Bitmap SrcAlpha;
    private static int W, H;
    private static double Cx, Cy, Rmax, BboxW, BboxH;
    private static Color Bg = Color.FromArgb(1, 1, 1);
    private static string Root = ".";
    private static bool Neutral;
    private static readonly List<string> Written = new List<string>();

    public static void Run(string sourcePath, string projectRoot)
    {
        Root = projectRoot;
        Load(sourcePath);
        Console.WriteLine(string.Format(
            "source {0}x{1} | glyph bbox {2}x{3} centred at ({4:0.0},{5:0.0}) rmax {6:0.0} | background #{7:X2}{8:X2}{9:X2}",
            W, H, BboxW, BboxH, Cx, Cy, Rmax, Bg.R, Bg.G, Bg.B));

        // ---------------- web ----------------
        WriteOpaque("public/icon.png", Square(1024, 0.84, false, false));
        WriteOpaque("public/icon-512.png", Square(512, 0.84, false, false));
        WriteOpaque("public/icon-192.png", Square(192, 0.84, false, false));
        WriteOpaque("public/apple-touch-icon.png", Square(180, 0.84, false, false));
        WriteOpaque("public/maskable-512.png", RmaxFit(512, 0.36, false, false));
        WriteOpaque("public/favicon-16x16.png", Square(16, 0.90, false, false));
        WriteOpaque("public/favicon-32x32.png", Square(32, 0.90, false, false));
        WriteOpaque("public/favicon-48x48.png", Square(48, 0.90, false, false));

        var icoSizes = new[] { 16, 32, 48 };
        var icoPngs = new List<byte[]>();
        foreach (int s in icoSizes)
        {
            using (var b = Square(s, 0.90, false, false))
            using (var ms = new MemoryStream())
            {
                b.Save(ms, ImageFormat.Png);
                icoPngs.Add(ms.ToArray());
            }
        }
        WriteIco("public/favicon.ico", icoSizes, icoPngs);

        // ---------------- in-app brand mark ----------------
        // The HUD badge and the loading screen show the glyph alone, not the
        // plate: CSS supplies the dark disc and the ring, so this stays white on
        // transparent. Same mask rule as the Android round icon (r <= 0.44 w), so
        // a circular badge can never clip the arrow tip. 192 px covers the 28 px
        // header badge at every DPR and the 56 px loading mark on a 3x screen.
        WriteAlpha("public/brand-mark.png", RmaxFit(192, 0.44, true, false));

        // ---------------- android launcher ----------------
        // Legacy (pre-Android 8) icons: opaque, full-bleed background.
        foreach (var d in Densities)
        {
            WriteOpaque("android/app/src/main/res/mipmap-" + d.Key + "/ic_launcher.png",
                Square(d.Value, 0.84, false, false));
            WriteAlpha("android/app/src/main/res/mipmap-" + d.Key + "/ic_launcher_round.png",
                RmaxFit(d.Value, 0.40, false, true));
        }

        // Adaptive foreground: 108dp canvas, content inside the 66dp safe circle.
        const double AdaptiveSafeFraction = 33.0 / 108.0;
        foreach (var d in ForegroundDensities)
        {
            WriteAlpha("android/app/src/main/res/mipmap-" + d.Key + "/ic_launcher_foreground.png",
                RmaxFit(d.Value, AdaptiveSafeFraction, true, false));
        }

        Console.WriteLine();
        foreach (string line in Written) Console.WriteLine(line);
        Console.WriteLine();
        Console.WriteLine("wrote " + Written.Count + " files");
    }

    private static readonly KeyValuePair<string, int>[] Densities = new[]
    {
        new KeyValuePair<string, int>("mdpi", 48),
        new KeyValuePair<string, int>("hdpi", 72),
        new KeyValuePair<string, int>("xhdpi", 96),
        new KeyValuePair<string, int>("xxhdpi", 144),
        new KeyValuePair<string, int>("xxxhdpi", 192)
    };

    private static readonly KeyValuePair<string, int>[] ForegroundDensities = new[]
    {
        new KeyValuePair<string, int>("mdpi", 108),
        new KeyValuePair<string, int>("hdpi", 162),
        new KeyValuePair<string, int>("xhdpi", 216),
        new KeyValuePair<string, int>("xxhdpi", 324),
        new KeyValuePair<string, int>("xxxhdpi", 432)
    };

    private static void Load(string path)
    {
        using (var raw = new Bitmap(path))
        {
            W = raw.Width;
            H = raw.Height;
            Src = new Bitmap(W, H, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(Src)) g.DrawImage(raw, 0, 0, W, H);
        }

        var rect = new Rectangle(0, 0, W, H);
        BitmapData data = Src.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var bytes = new byte[data.Stride * H];
        System.Runtime.InteropServices.Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
        Src.UnlockBits(data);

        int x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (int y = 0; y < H; y++)
        {
            int row = y * data.Stride;
            for (int x = 0; x < W; x++)
            {
                if (Lum(bytes, row + x * 4) > 32.0)
                {
                    if (x < x0) x0 = x;
                    if (x > x1) x1 = x;
                    if (y < y0) y0 = y;
                    if (y > y1) y1 = y;
                }
            }
        }
        if (x1 < 0) throw new InvalidOperationException("icon artwork has no visible (bright) pixels: " + path);

        BboxW = x1 - x0 + 1;
        BboxH = y1 - y0 + 1;
        Cx = (x0 + x1) / 2.0;
        Cy = (y0 + y1) / 2.0;

        // Background sampled just inside the corner so fills match the art exactly.
        Bg = Src.GetPixel(Math.Max(1, Math.Min(3, W - 1)), Math.Max(1, Math.Min(3, H - 1)));

        // Furthest glyph pixel from the bbox centre - this (not the bbox) decides
        // whether a circular / maskable / adaptive mask would clip the artwork.
        Rmax = 0;
        for (int y = y0; y <= y1; y++)
        {
            int row = y * data.Stride;
            for (int x = x0; x <= x1; x++)
            {
                if (Lum(bytes, row + x * 4) > 32.0)
                {
                    double dx = x - Cx, dy = y - Cy;
                    double r = Math.Sqrt(dx * dx + dy * dy);
                    if (r > Rmax) Rmax = r;
                }
            }
        }

        SrcAlpha = BuildAlphaCopy(bytes, data.Stride);

        // Is the artwork effectively neutral (black plate + white mark)? If so the
        // opaque outputs can be stored as 8-bit grayscale PNGs, which GDI+ writes
        // at roughly half the size of the 32-bit original; a coloured logo keeps
        // the full RGBA path automatically.
        int spread = 0;
        for (int y = 0; y < H; y += 3)
        {
            int row = y * data.Stride;
            for (int x = 0; x < W; x += 3)
            {
                int i = row + x * 4;
                int r = bytes[i + 2], g = bytes[i + 1], b = bytes[i];
                int mx = Math.Max(r, Math.Max(g, b));
                int mn = Math.Min(r, Math.Min(g, b));
                if (mx - mn > spread) spread = mx - mn;
            }
        }
        Neutral = spread <= 24;
    }

    private static double Lum(byte[] b, int i)
    {
        return 0.299 * b[i + 2] + 0.587 * b[i + 1] + 0.114 * b[i];
    }

    // White glyph on transparent, alpha ramped from luminance. Keying at full
    // resolution (rather than per output size) keeps the antialiased edges clean
    // and stops the near-black JPEG noise from turning into a grey halo.
    private static Bitmap BuildAlphaCopy(byte[] bytes, int stride)
    {
        var bmp = new Bitmap(W, H, PixelFormat.Format32bppArgb);
        BitmapData dst = bmp.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        var outBytes = new byte[dst.Stride * H];
        for (int y = 0; y < H; y++)
        {
            int row = y * stride;
            int orow = y * dst.Stride;
            for (int x = 0; x < W; x++)
            {
                int i = row + x * 4;
                int o = orow + x * 4;
                double a = (Lum(bytes, i) - 16.0) / 224.0;
                if (a < 0) a = 0; else if (a > 1) a = 1;
                outBytes[o] = 255;
                outBytes[o + 1] = 255;
                outBytes[o + 2] = 255;
                outBytes[o + 3] = (byte)Math.Round(a * 255.0);
            }
        }
        System.Runtime.InteropServices.Marshal.Copy(outBytes, 0, dst.Scan0, outBytes.Length);
        bmp.UnlockBits(dst);
        return bmp;
    }

    // Square icon: the glyph's longest bbox side spans bboxFraction of the canvas.
    private static Bitmap Square(int size, double bboxFraction, bool transparent, bool circle)
    {
        return Render(size, bboxFraction * size / Math.Max(BboxW, BboxH), transparent, circle);
    }

    // Mask-safe icon: the glyph's furthest pixel sits rmaxFraction*size from the
    // centre, so a circular mask of radius 0.5*size can never clip the artwork.
    private static Bitmap RmaxFit(int size, double rmaxFraction, bool transparent, bool circle)
    {
        return Render(size, rmaxFraction * size / Rmax, transparent, circle);
    }

    private static Bitmap Render(int size, double scale, bool transparent, bool circle)
    {
        var bmp = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.CompositingQuality = CompositingQuality.HighQuality;
            g.CompositingMode = CompositingMode.SourceOver;

            // Centre on the glyph's bbox centre, not the artboard centre, so a
            // slightly off-centre master still produces a concentric icon.
            var dest = new RectangleF(
                (float)(size / 2.0 - Cx * scale),
                (float)(size / 2.0 - Cy * scale),
                (float)(W * scale),
                (float)(H * scale));

            Bitmap art = transparent ? SrcAlpha : Src;
            if (circle)
            {
                using (var path = new GraphicsPath())
                {
                    path.AddEllipse(0, 0, size - 1, size - 1);
                    g.SetClip(path);
                    using (var brush = new SolidBrush(Bg)) g.FillRectangle(brush, 0, 0, size, size);
                    g.DrawImage(art, dest);
                }
                return bmp;
            }
            if (!transparent)
            {
                using (var brush = new SolidBrush(Bg)) g.FillRectangle(brush, 0, 0, size, size);
            }
            g.DrawImage(art, dest);
        }
        return bmp;
    }

    private static void Write(string relativePath, Bitmap bmp)
    {
        using (bmp)
        {
            string full = Path.Combine(Root, relativePath.Replace('/', Path.DirectorySeparatorChar));
            Directory.CreateDirectory(Path.GetDirectoryName(full));
            bmp.Save(full, ImageFormat.Png);
            var info = new FileInfo(full);
            Written.Add(string.Format("{0,-66} {1,4}x{1,-4} {2,7} B", relativePath, bmp.Width, info.Length));
        }
    }

    // Opaque icons: 8-bit grayscale when the artwork is neutral, RGBA otherwise.
    private static void WriteOpaque(string relativePath, Bitmap bmp)
    {
        WriteAs(relativePath, bmp, Neutral);
    }

    // Icons that must keep transparency outside the glyph (round + adaptive foreground).
    private static void WriteAlpha(string relativePath, Bitmap bmp)
    {
        WriteAs(relativePath, bmp, false);
    }

    private static void WriteAs(string relativePath, Bitmap bmp, bool indexed)
    {
        using (bmp)
        {
            string full = Path.Combine(Root, relativePath.Replace('/', Path.DirectorySeparatorChar));
            Directory.CreateDirectory(Path.GetDirectoryName(full));
            if (indexed) SaveGrayscale(bmp, full);
            else bmp.Save(full, ImageFormat.Png);
            var info = new FileInfo(full);
            Written.Add(string.Format("{0,-66} {1,4}x{1,-4} {2,7} B {3}",
                relativePath, bmp.Width, info.Length, indexed ? "g8" : "rgba"));
        }
    }

    // 8-bit grayscale PNG on a 256-step ramp: half the payload of GDI+'s 32-bit
    // encoder for a black-plate/white-mark icon, with the antialiased edges intact.
    private static void SaveGrayscale(Bitmap source, string path)
    {
        int w = source.Width, h = source.Height;
        var rect = new Rectangle(0, 0, w, h);
        using (var indexed = new Bitmap(w, h, PixelFormat.Format8bppIndexed))
        {
            ColorPalette palette = indexed.Palette;
            for (int i = 0; i < 256; i++) palette.Entries[i] = Color.FromArgb(255, i, i, i);
            indexed.Palette = palette;
            BitmapData src = source.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            BitmapData dst = indexed.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format8bppIndexed);
            var srcBytes = new byte[src.Stride * h];
            var dstBytes = new byte[dst.Stride * h];
            System.Runtime.InteropServices.Marshal.Copy(src.Scan0, srcBytes, 0, srcBytes.Length);
            for (int y = 0; y < h; y++)
            {
                int srcRow = y * src.Stride;
                int dstRow = y * dst.Stride;
                for (int x = 0; x < w; x++)
                {
                    dstBytes[dstRow + x] = (byte)Math.Round(Lum(srcBytes, srcRow + x * 4));
                }
            }
            System.Runtime.InteropServices.Marshal.Copy(dstBytes, 0, dst.Scan0, dstBytes.Length);
            source.UnlockBits(src);
            indexed.UnlockBits(dst);
            indexed.Save(path, ImageFormat.Png);
        }
    }

    // ICO container carrying PNG payloads (Vista+): 16/32/48 in a single file.
    private static void WriteIco(string relativePath, int[] sizes, List<byte[]> pngs)
    {
        string full = Path.Combine(Root, relativePath.Replace('/', Path.DirectorySeparatorChar));
        Directory.CreateDirectory(Path.GetDirectoryName(full));
        using (var fs = new FileStream(full, FileMode.Create))
        using (var bw = new BinaryWriter(fs))
        {
            bw.Write((ushort)0);                        // reserved
            bw.Write((ushort)1);                        // type: icon
            bw.Write((ushort)pngs.Count);
            int offset = 6 + 16 * pngs.Count;
            for (int i = 0; i < pngs.Count; i++)
            {
                int s = sizes[i];
                bw.Write((byte)(s >= 256 ? 0 : s));     // width
                bw.Write((byte)(s >= 256 ? 0 : s));     // height
                bw.Write((byte)0);                      // palette entries
                bw.Write((byte)0);                      // reserved
                bw.Write((ushort)1);                    // colour planes
                bw.Write((ushort)32);                   // bits per pixel
                bw.Write(pngs[i].Length);
                bw.Write(offset);
                offset += pngs[i].Length;
            }
            foreach (byte[] png in pngs) bw.Write(png);
        }
        var info = new FileInfo(full);
        Written.Add(string.Format("{0,-66} {1,4}x<multi> {2,7} B", relativePath, sizes[0], info.Length));
    }
}
'@

Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing -Language CSharp

if (-not (Test-Path -LiteralPath $Source)) {
    throw "Master artwork not found: $Source (pass -Source <path>)"
}
try {
    [ParsecIcons]::Run((Resolve-Path -LiteralPath $Source).Path, (Resolve-Path -LiteralPath $ProjectRoot).Path)
}
catch {
    if ($_.Exception.InnerException) {
        Write-Host '--- inner exception ---'
        Write-Host $_.Exception.InnerException.ToString()
    }
    throw
}
