Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
if (-not ('AtalaiaDwmTheme' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AtalaiaDwmTheme {
    [DllImport("dwmapi.dll", ExactSpelling = true)]
    public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
}
'@
}
[Windows.Forms.Application]::EnableVisualStyles()

$base = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$dataDir = Join-Path $base 'data'
if (!(Test-Path -LiteralPath $dataDir)) { New-Item -ItemType Directory -Path $dataDir | Out-Null }
foreach ($name in @('.token', '.pid', '.atalaia-rune-page.json', 'porta.txt', 'atalaia-config.json', 'atalaia.log', 'ip.txt')) {
    $legacyPath = Join-Path $base $name
    $dataPath = Join-Path $dataDir $name
    if ((Test-Path -LiteralPath $legacyPath) -and !(Test-Path -LiteralPath $dataPath)) {
        Move-Item -LiteralPath $legacyPath -Destination $dataPath -ErrorAction Stop
    }
}
$pidPath = Join-Path $dataDir '.pid'
$portPath = Join-Path $dataDir 'porta.txt'
$tokenPath = Join-Path $dataDir '.token'
$configPath = Join-Path $dataDir 'atalaia-config.json'
$port = '3000'
$demoSetting = $false
if (Test-Path -LiteralPath $portPath) { $port = (Get-Content -LiteralPath $portPath -Raw).Trim() }
if (Test-Path -LiteralPath $configPath) { try { $demoSetting = [bool]((Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json).Demo) } catch {} }

# Atalaia palette
$bg         = [Drawing.Color]::FromArgb(12, 10, 29)
$topbarBg   = [Drawing.Color]::FromArgb(24, 21, 58)
$surface    = [Drawing.Color]::FromArgb(39, 35, 88)
$surfaceHi  = [Drawing.Color]::FromArgb(59, 52, 126)
$borderCol  = [Drawing.Color]::FromArgb(74, 67, 123)
$white      = [Drawing.Color]::FromArgb(243, 244, 255)
$muted      = [Drawing.Color]::FromArgb(156, 159, 196)
$blue       = [Drawing.Color]::FromArgb(91, 108, 255)
$blueHover  = [Drawing.Color]::FromArgb(137, 112, 255)
$blueDark   = [Drawing.Color]::FromArgb(73, 71, 194)
$violet     = [Drawing.Color]::FromArgb(155, 107, 255)
$green      = [Drawing.Color]::FromArgb(61, 220, 132)
$red        = [Drawing.Color]::FromArgb(255, 84, 112)

$form = New-Object Windows.Forms.Form
$form.Text = 'Atalaia'
$form.ClientSize = New-Object Drawing.Size(760, 560)
$form.MinimumSize = New-Object Drawing.Size(720, 540)
$form.StartPosition = 'CenterScreen'
$form.BackColor = $bg
$form.Opacity = 0
$form.ForeColor = $white
$form.Font = New-Object Drawing.Font('Segoe UI', 10)
$form.BackgroundImageLayout = [Windows.Forms.ImageLayout]::Stretch
$formBackground = New-Object Drawing.Bitmap(760, 560)
$bgGraphics = [Drawing.Graphics]::FromImage($formBackground)
$bgGraphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$bgBounds = New-Object Drawing.Rectangle(0, 0, 760, 560)
$bgFill = New-Object Drawing.Drawing2D.LinearGradientBrush($bgBounds, [Drawing.Color]::FromArgb(26, 22, 64), [Drawing.Color]::FromArgb(10, 8, 24), 90)
$bgGraphics.FillRectangle($bgFill, $bgBounds)
$glowPath = New-Object Drawing.Drawing2D.GraphicsPath
$glowPath.AddEllipse(480, -150, 410, 410)
$glow = New-Object Drawing.Drawing2D.PathGradientBrush($glowPath)
$glow.CenterColor = [Drawing.Color]::FromArgb(72, 91, 108, 255)
$glow.SurroundColors = [Drawing.Color[]]@([Drawing.Color]::FromArgb(0, 91, 108, 255))
$bgGraphics.FillPath($glow, $glowPath)
$glowPath2 = New-Object Drawing.Drawing2D.GraphicsPath
$glowPath2.AddEllipse(-210, 300, 480, 480)
$glow2 = New-Object Drawing.Drawing2D.PathGradientBrush($glowPath2)
$glow2.CenterColor = [Drawing.Color]::FromArgb(78, 155, 107, 255)
$glow2.SurroundColors = [Drawing.Color[]]@([Drawing.Color]::FromArgb(0, 155, 107, 255))
$bgGraphics.FillPath($glow2, $glowPath2)
$form.BackgroundImage = $formBackground
$bgFill.Dispose(); $glow.Dispose(); $glowPath.Dispose(); $glow2.Dispose(); $glowPath2.Dispose(); $bgGraphics.Dispose()
$form.Add_FormClosed({
    if ($formBackground) { $formBackground.Dispose() }
    if ($script:buttonGradient) { $script:buttonGradient.Dispose() }
    if ($script:buttonGradientHover) { $script:buttonGradientHover.Dispose() }
})

function Label($parent, $text, $x, $y, $w, $h, $size, $color, $bold=$false) {
    $c = New-Object Windows.Forms.Label
    $c.Text = $text; $c.Location = New-Object Drawing.Point($x, $y); $c.Size = New-Object Drawing.Size($w, $h)
    $c.ForeColor = $color; $c.BackColor = [Drawing.Color]::Transparent
    $style = [Drawing.FontStyle]::Regular; if ($bold) { $style = [Drawing.FontStyle]::Bold }
    $c.Font = New-Object Drawing.Font('Segoe UI', $size, $style)
    [void]$parent.Controls.Add($c); return $c
}

function Round-Control($control, $radius) {
    $w = $control.Width; $h = $control.Height; $d = $radius * 2
    $path = New-Object Drawing.Drawing2D.GraphicsPath
    $path.AddArc(0, 0, $d, $d, 180, 90)
    $path.AddArc(($w - $d), 0, $d, $d, 270, 90)
    $path.AddArc(($w - $d), ($h - $d), $d, $d, 0, 90)
    $path.AddArc(0, ($h - $d), $d, $d, 90, 90)
    $path.CloseFigure()
    $region = New-Object Drawing.Region($path)
    $path.Dispose()
    if ($control.Region) { $control.Region.Dispose() }
    $control.Region = $region
}

function Add-GradientSurface($control) {
    $control.BackColor = [Drawing.Color]::Transparent
    $control.Add_Paint({
        param($sender, $e)
        $g = $e.Graphics
        $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $bounds = New-Object Drawing.Rectangle(0, 0, ($sender.Width - 1), ($sender.Height - 1))
        $radius = 22; $diameter = $radius * 2
        $path = New-Object Drawing.Drawing2D.GraphicsPath
        $path.AddArc(0, 0, $diameter, $diameter, 180, 90)
        $path.AddArc(($sender.Width - $diameter - 1), 0, $diameter, $diameter, 270, 90)
        $path.AddArc(($sender.Width - $diameter - 1), ($sender.Height - $diameter - 1), $diameter, $diameter, 0, 90)
        $path.AddArc(0, ($sender.Height - $diameter - 1), $diameter, $diameter, 90, 90)
        $path.CloseFigure()
        $fill = New-Object Drawing.Drawing2D.LinearGradientBrush($bounds, [Drawing.Color]::FromArgb(238, 42, 38, 94), [Drawing.Color]::FromArgb(224, 29, 25, 68), 35)
        $edge = New-Object Drawing.Pen([Drawing.Color]::FromArgb(70, 180, 174, 255), 1)
        $g.FillPath($fill, $path)
        $g.DrawPath($edge, $path)
        $fill.Dispose(); $edge.Dispose(); $path.Dispose()
    })
}

function New-GradientBitmap($startColor, $endColor) {
    $bitmap = New-Object Drawing.Bitmap(240, 72)
    $g = [Drawing.Graphics]::FromImage($bitmap)
    $bounds = New-Object Drawing.Rectangle(0, 0, 240, 72)
    $fill = New-Object Drawing.Drawing2D.LinearGradientBrush($bounds, $startColor, $endColor, 0)
    $g.FillRectangle($fill, $bounds)
    $fill.Dispose(); $g.Dispose()
    return $bitmap
}
$script:buttonGradient = New-GradientBitmap $blue $violet
$script:buttonGradientHover = New-GradientBitmap $blueHover $violet

function NButton($parent, $text, $x, $y, $w, $h, $kind='normal') {
    $b = New-Object Windows.Forms.Button
    $b.Text = $text; $b.Location = New-Object Drawing.Point($x, $y); $b.Size = New-Object Drawing.Size($w, $h)
    $b.FlatStyle = 'Flat'; $b.Cursor = [Windows.Forms.Cursors]::Hand; $b.Tag = $kind
    if ($kind -eq 'primary') {
        $b.FlatAppearance.BorderSize = 0
        $b.BackColor = $blue; $b.ForeColor = [Drawing.Color]::White
        $b.BackgroundImage = $script:buttonGradient
        $b.BackgroundImageLayout = [Windows.Forms.ImageLayout]::Stretch
        $b.FlatAppearance.MouseDownBackColor = $blueDark
    } else {
        $b.FlatAppearance.BorderSize = 1; $b.FlatAppearance.BorderColor = $borderCol
        $b.BackColor = $surface; $b.ForeColor = $white
        $b.FlatAppearance.MouseDownBackColor = $surfaceHi
    }
    $b.Font = New-Object Drawing.Font('Segoe UI', 9.5, [Drawing.FontStyle]::Bold)
    [void]$parent.Controls.Add($b)
    Round-Control $b 12
    return $b
}

# ---------- Top Bar ----------
$topbar = New-Object Windows.Forms.Panel
$topbar.Location = New-Object Drawing.Point(0, 0); $topbar.Size = New-Object Drawing.Size(760, 66); $topbar.BackColor = $topbarBg
$topbar.Anchor = [Windows.Forms.AnchorStyles]::Top -bor [Windows.Forms.AnchorStyles]::Left -bor [Windows.Forms.AnchorStyles]::Right
[void]$form.Controls.Add($topbar)
$topbar.Add_Paint({ param($s, $e)
    $g = $e.Graphics
    $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $rect = New-Object Drawing.Rectangle(0, 0, $s.Width, $s.Height)
    $fill = New-Object Drawing.Drawing2D.LinearGradientBrush($rect, [Drawing.Color]::FromArgb(30, 26, 72), [Drawing.Color]::FromArgb(18, 15, 44), 0)
    $g.FillRectangle($fill, $rect)
    $p = New-Object Drawing.Pen([Drawing.Color]::FromArgb(72, 152, 143, 226), 1)
    $e.Graphics.DrawLine($p, 0, $s.Height - 1, $s.Width, $s.Height - 1)
    $fill.Dispose(); $p.Dispose()
})

$badge = New-Object Windows.Forms.Panel
$badge.Location = New-Object Drawing.Point(24, 13); $badge.Size = New-Object Drawing.Size(40, 40); $badge.BackColor = [Drawing.Color]::Transparent
[void]$topbar.Controls.Add($badge)
Round-Control $badge 20
$badge.Add_Paint({
    param($sender, $e)
    $g = $e.Graphics
    $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $rect = New-Object Drawing.Rectangle(1, 1, 38, 38)
    $fill = New-Object Drawing.Drawing2D.LinearGradientBrush($rect, [Drawing.Color]::FromArgb(53, 200, 184), [Drawing.Color]::FromArgb(89, 97, 232), 45)
    $glowBrush = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(55, 255, 243, 181))
    $beamBrush = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(220, 255, 224, 138))
    $softBeamBrush = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(175, 197, 255, 244))
    $whiteBrush = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(248, 252, 255))
    $bandBrush = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(66, 91, 207))
    $goldBrush = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(255, 184, 63))
    $ringPen = New-Object Drawing.Pen([Drawing.Color]::FromArgb(55, 245, 255, 255), 1)
    $wavePen = New-Object Drawing.Pen([Drawing.Color]::FromArgb(230, 201, 255, 244), 1.5)
    $mark = New-Object Drawing.Drawing2D.GraphicsPath
    $mark.AddPolygon([Drawing.Point[]]@(
        [Drawing.Point]::new(9, 32), [Drawing.Point]::new(17, 12),
        [Drawing.Point]::new(18, 9), [Drawing.Point]::new(22, 9),
        [Drawing.Point]::new(23, 12), [Drawing.Point]::new(31, 32),
        [Drawing.Point]::new(24, 32), [Drawing.Point]::new(20, 20),
        [Drawing.Point]::new(16, 32)
    ))
    $g.FillEllipse($fill, $rect)
    $g.FillEllipse($glowBrush, 13, 4, 20, 20)
    $g.DrawEllipse($ringPen, 2, 2, 36, 36)
    $g.FillPolygon($beamBrush, [Drawing.Point[]]@(
        [Drawing.Point]::new(18, 10), [Drawing.Point]::new(5, 6),
        [Drawing.Point]::new(5, 10), [Drawing.Point]::new(18, 15)
    ))
    $g.FillPolygon($softBeamBrush, [Drawing.Point[]]@(
        [Drawing.Point]::new(22, 10), [Drawing.Point]::new(37, 5),
        [Drawing.Point]::new(37, 10), [Drawing.Point]::new(22, 15)
    ))
    $g.FillPolygon($softBeamBrush, [Drawing.Point[]]@(
        [Drawing.Point]::new(23, 14), [Drawing.Point]::new(36, 16),
        [Drawing.Point]::new(36, 19), [Drawing.Point]::new(23, 17)
    ))
    $g.FillPath($whiteBrush, $mark)
    $g.FillPolygon($bandBrush, [Drawing.Point[]]@(
        [Drawing.Point]::new(14, 22), [Drawing.Point]::new(26, 23),
        [Drawing.Point]::new(25, 26), [Drawing.Point]::new(15, 25)
    ))
    $g.FillEllipse($goldBrush, 18, 7, 5, 5)
    $g.DrawBezier($wavePen, 5, 36, 9, 33, 13, 33, 17, 36)
    $g.DrawBezier($wavePen, 17, 36, 21, 39, 25, 39, 29, 36)
    $g.DrawBezier($wavePen, 29, 36, 33, 33, 36, 33, 38, 35)
    $fill.Dispose(); $glowBrush.Dispose(); $beamBrush.Dispose(); $softBeamBrush.Dispose()
    $whiteBrush.Dispose(); $bandBrush.Dispose(); $goldBrush.Dispose()
    $ringPen.Dispose(); $wavePen.Dispose(); $mark.Dispose()
})

$null = Label $topbar 'ATALAIA' 76 11 150 27 15 $white $true
$null = Label $topbar 'LEAGUE COMPANION' 77 38 160 15 8 $muted $true

$script:activeNav = 'home'; $script:navButtons = @()
function New-NavTab($tag, $x, $w, $labelText) {
    $b = New-Object Windows.Forms.Button
    $b.Tag = $tag; $b.Text = $labelText; $b.Location = New-Object Drawing.Point($x, 0); $b.Size = New-Object Drawing.Size($w, 65)
    $b.Anchor = [Windows.Forms.AnchorStyles]::Top -bor [Windows.Forms.AnchorStyles]::Right
    $b.FlatStyle = 'Flat'; $b.FlatAppearance.BorderSize = 0; $b.BackColor = [Drawing.Color]::Transparent; $b.Cursor = [Windows.Forms.Cursors]::Hand
    $b.Font = New-Object Drawing.Font('Segoe UI', 9, [Drawing.FontStyle]::Bold)
    $b.ForeColor = $muted
    [void]$topbar.Controls.Add($b); $script:navButtons += ,$b
    $b.Add_Paint({ param($sender, $e)
        if ($sender.Tag -eq $script:activeNav) {
            $sender.ForeColor = $white
            $p = New-Object Drawing.Pen($blue, 2.5)
            $e.Graphics.DrawLine($p, 10, $sender.Height - 2, $sender.Width - 10, $sender.Height - 2)
            $p.Dispose()
        } else {
            $sender.ForeColor = $muted
        }
    })
    $b.Add_Click({ Set-Section $this.Tag })
    return $b
}
$homeNav = New-NavTab 'home' 456 82 'Início'
$pairNav = New-NavTab 'pair' 538 104 'Parear'
$settingsNav = New-NavTab 'settings' 642 94 'Ajustes'

$content = New-Object Windows.Forms.Panel
$content.Location = New-Object Drawing.Point(24, 84); $content.Size = New-Object Drawing.Size(712, 456); $content.BackColor = [Drawing.Color]::Transparent
$content.Anchor = [Windows.Forms.AnchorStyles]::Top -bor [Windows.Forms.AnchorStyles]::Bottom -bor [Windows.Forms.AnchorStyles]::Left -bor [Windows.Forms.AnchorStyles]::Right
[void]$form.Controls.Add($content)
$homePage = New-Object Windows.Forms.Panel; $pairPage = New-Object Windows.Forms.Panel; $settingsPage = New-Object Windows.Forms.Panel
foreach ($page in @($homePage, $pairPage, $settingsPage)) {
    $page.Location = New-Object Drawing.Point(0, 0); $page.Size = $content.Size; $page.BackColor = [Drawing.Color]::Transparent
    $page.Anchor = [Windows.Forms.AnchorStyles]::Top -bor [Windows.Forms.AnchorStyles]::Bottom -bor [Windows.Forms.AnchorStyles]::Left -bor [Windows.Forms.AnchorStyles]::Right
    [void]$content.Controls.Add($page)
}
$pairPage.Visible = $false; $settingsPage.Visible = $false

function Set-Section($section) {
    $script:activeNav = $section
    $homePage.Visible = ($section -eq 'home')
    $pairPage.Visible = ($section -eq 'pair')
    $settingsPage.Visible = ($section -eq 'settings')
    foreach ($item in $script:navButtons) { $item.Invalidate() }
    if ($section -eq 'pair') { Show-Pairing }
}

# ---------- Aba Início ----------
$statusCard = New-Object Windows.Forms.Panel
$statusCard.Location = New-Object Drawing.Point(0, 10); $statusCard.Size = New-Object Drawing.Size(712, 140); $statusCard.BackColor = [Drawing.Color]::Transparent
[void]$homePage.Controls.Add($statusCard)
Round-Control $statusCard 22
Add-GradientSurface $statusCard

$dot = New-Object Windows.Forms.Panel; $dot.Location = New-Object Drawing.Point(22, 28); $dot.Size = New-Object Drawing.Size(10, 10); $dot.BackColor = $muted
[void]$statusCard.Controls.Add($dot)
Round-Control $dot 5

$status = Label $statusCard 'Verificando status…' 42 20 620 27 14 $white $true
$lolStatus = Label $statusCard 'League of Legends: verificando…' 22 59 650 22 10 $muted $false
$hint = Label $statusCard 'PC e celular na mesma rede Wi-Fi para parear.' 22 91 650 24 9.5 $muted

$start = NButton $homePage 'INICIAR ATALAIA' 0 164 712 52 'primary'
$openWeb = NButton $homePage 'Abrir painel web' 0 230 350 44 'normal'
$stop = NButton $homePage 'Parar servidor' 362 230 350 44 'normal'
$homeFootnote = Label $homePage 'Filas · bans e picks · runas e builds, com o League aberto no PC.' 0 292 712 34 9 $muted

# ---------- Aba Pareamento ----------
$null = Label $pairPage 'Conectar celular' 0 4 360 28 15 $white $true
$pairInfo = Label $pairPage 'Escaneie o QR code com a câmera do celular na mesma rede Wi-Fi.' 0 34 680 22 9.5 $muted
$pairWeb = New-Object Windows.Forms.WebBrowser
$pairWeb.Location = New-Object Drawing.Point(0, 66); $pairWeb.Size = New-Object Drawing.Size(712, 330)
$pairWeb.ScriptErrorsSuppressed = $true; $pairWeb.IsWebBrowserContextMenuEnabled = $false
$pairWeb.WebBrowserShortcutsEnabled = $false; $pairWeb.AllowWebBrowserDrop = $false; $pairWeb.ScrollBarsEnabled = $true
[void]$pairPage.Controls.Add($pairWeb)
$pairWeb.Add_DocumentCompleted({ try { $qrElement = $pairWeb.Document.GetElementById('qr'); if ($qrElement) { $qrElement.ScrollIntoView($true) } } catch {} })
$refreshPair = NButton $pairPage 'Atualizar QR' 562 410 150 38 'normal'

# ---------- Aba Ajustes ----------
$settingsCard = New-Object Windows.Forms.Panel
$settingsCard.Location = New-Object Drawing.Point(0, 10); $settingsCard.Size = New-Object Drawing.Size(712, 256); $settingsCard.BackColor = [Drawing.Color]::Transparent
[void]$settingsPage.Controls.Add($settingsCard)
Round-Control $settingsCard 22
Add-GradientSurface $settingsCard

$null = Label $settingsCard 'Preferências' 22 18 380 28 14 $white $true
$null = Label $settingsCard 'Porta do servidor' 22 62 170 24 10 $white
$portBox = New-Object Windows.Forms.TextBox; $portBox.Text = $port; $portBox.Location = New-Object Drawing.Point(180, 57); $portBox.Size = New-Object Drawing.Size(92, 28)
$portBox.BackColor = $bg; $portBox.ForeColor = $white; $portBox.BorderStyle = 'FixedSingle'; [void]$settingsCard.Controls.Add($portBox)

$demo = New-Object Windows.Forms.CheckBox; $demo.Text = 'Modo demonstração (sem League aberto)'; $demo.Location = New-Object Drawing.Point(22, 105); $demo.Size = New-Object Drawing.Size(420, 26)
$demo.Checked = $demoSetting; $demo.ForeColor = $white; $demo.BackColor = [Drawing.Color]::Transparent; [void]$settingsCard.Controls.Add($demo)
$null = Label $settingsCard 'Simula fila, partida encontrada, draft 5v5 e guia ao vivo.' 22 136 620 20 9 $muted

$save = NButton $settingsCard 'Salvar ajustes' 22 178 190 42 'primary'
$desktop = NButton $settingsCard 'Criar atalho' 226 178 180 42 'normal'
$note = Label $settingsCard 'As alterações valem na próxima inicialização.' 22 232 620 22 9 $muted

function Update-Layout {
    $formWidth = $form.ClientSize.Width
    $formHeight = $form.ClientSize.Height
    $topbar.Size = New-Object Drawing.Size($formWidth, 66)
    $content.Location = New-Object Drawing.Point(24, 84)
    $content.Size = New-Object Drawing.Size(($formWidth - 48), ($formHeight - 104))
    $pageSize = $content.ClientSize
    foreach ($page in @($homePage, $pairPage, $settingsPage)) { $page.Size = $pageSize }

    $w = $content.ClientSize.Width
    $h = $content.ClientSize.Height
    $statusCard.Size = New-Object Drawing.Size($w, 140)
    $status.Size = New-Object Drawing.Size(($w - 64), 27)
    $lolStatus.Size = New-Object Drawing.Size(($w - 44), 22)
    $hint.Size = New-Object Drawing.Size(($w - 44), 24)
    $start.Size = New-Object Drawing.Size($w, 52)
    $buttonWidth = [Math]::Floor(($w - 12) / 2)
    $openWeb.Size = New-Object Drawing.Size($buttonWidth, 44)
    $stop.Location = New-Object Drawing.Point(($buttonWidth + 12), 230)
    $stop.Size = New-Object Drawing.Size($buttonWidth, 44)
    $homeFootnote.Size = New-Object Drawing.Size($w, 34)

    $pairInfo.Size = New-Object Drawing.Size($w, 24)
    $pairWeb.Size = New-Object Drawing.Size($w, [Math]::Max(180, ($h - 124)))
    $refreshPair.Location = New-Object Drawing.Point(($w - $refreshPair.Width), ($h - $refreshPair.Height - 8))

    $settingsCard.Size = New-Object Drawing.Size($w, 256)
    $demo.Size = New-Object Drawing.Size([Math]::Max(340, ($w - 44)), 26)
    $note.Size = New-Object Drawing.Size(($w - 44), 22)
    Round-Control $statusCard 22
    Round-Control $settingsCard 22
    foreach ($button in @($start, $openWeb, $stop, $refreshPair, $save, $desktop)) { Round-Control $button 14 }
}
$form.Add_Resize({ Update-Layout })
Update-Layout

$tips = New-Object Windows.Forms.ToolTip
$tips.SetToolTip($start, 'Inicia o servidor local do Atalaia.')
$tips.SetToolTip($openWeb, 'Abre a interface para acompanhar pelo PC.')
$tips.SetToolTip($stop, 'Encerra o servidor local do Atalaia.')
$tips.SetToolTip($refreshPair, 'Atualiza o QR de pareamento.')

# ---------- Funções ----------
function Get-AtalaiaProcess {
    if (!(Test-Path -LiteralPath $pidPath)) { return $null }
    try {
        $rows = Get-Content -LiteralPath $pidPath; $target = 0
        if ($rows.Count -eq 0 -or ![int]::TryParse([string]$rows[0], [ref]$target)) { return $null }
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $target" -ErrorAction SilentlyContinue
        if ($proc -and $proc.Name -match '^node(\.exe)?$' -and $proc.CommandLine -match 'agent\.js') {
            if ($rows.Count -gt 1) { $expected = [IO.Path]::GetFullPath([string]$rows[1]); if ($proc.CommandLine.IndexOf($expected, [StringComparison]::OrdinalIgnoreCase) -lt 0) { return $null } }
            return $proc
        }
    } catch {}
    return $null
}

function Get-LeagueRunning {
    try { return [bool](Get-Process -Name 'LeagueClientUx' -ErrorAction SilentlyContinue) } catch { return $false }
}

function Refresh-Status {
    $running = [bool](Get-AtalaiaProcess)
    $script:serverActive = $running
    if ($running) {
        $status.Text = 'Servidor ativo'; $status.ForeColor = $white; $dot.BackColor = $green
        $hint.Text = 'Tudo pronto. Abra o painel web ou escaneie o QR em Parear.'
    } else {
        $status.Text = 'Servidor parado'; $status.ForeColor = $white; $dot.BackColor = $muted
        $hint.Text = 'Clique em INICIAR ATALAIA para conectar ao League e ao celular.'
    }
    if (Get-LeagueRunning) {
        $lolStatus.Text = 'League of Legends: conectado'; $lolStatus.ForeColor = $green
    } else {
        $lolStatus.Text = 'League of Legends: aguardando client abrir'; $lolStatus.ForeColor = $muted
    }
}

function Show-Pairing {
    if (!(Get-AtalaiaProcess)) { $pairInfo.Text = 'Inicie o Atalaia na aba Início para gerar o QR.'; $pairWeb.Visible = $false; return }
    $p = 3000; if (Test-Path -LiteralPath $portPath) { [void][int]::TryParse((Get-Content -LiteralPath $portPath -Raw).Trim(), [ref]$p) }
    $pairInfo.Text = 'Escaneie o QR usando o celular na mesma rede Wi-Fi.'; $pairWeb.Visible = $true
    $pairWeb.Navigate("http://localhost:$p/pareamento")
}

$save.Add_Click({
    $n = 0
    if (![int]::TryParse($portBox.Text.Trim(), [ref]$n) -or $n -lt 1 -or $n -gt 65535) {
        [Windows.Forms.MessageBox]::Show('Informe uma porta entre 1 e 65535.', 'Porta inválida', 'OK', 'Warning') | Out-Null; return
    }
    Set-Content -LiteralPath $portPath -Value $n -NoNewline -Encoding ASCII
    @{ Demo = [bool]$demo.Checked } | ConvertTo-Json | Set-Content -LiteralPath $configPath -Encoding UTF8
    $note.Text = 'Ajustes salvos.'; $note.ForeColor = $green
})

$start.Add_Click({
    $savePort = 0
    if (![int]::TryParse($portBox.Text.Trim(), [ref]$savePort)) { $savePort = 0 }
    if ($savePort -gt 0 -and $savePort -le 65535) { Set-Content -LiteralPath $portPath -Value $savePort -NoNewline -Encoding ASCII }
    @{ Demo = [bool]$demo.Checked } | ConvertTo-Json | Set-Content -LiteralPath $configPath -Encoding UTF8
    if (Get-AtalaiaProcess) { Refresh-Status; return }
    $arg = ' interface'; if ($demo.Checked) { $arg = ' demo' }
    Start-Process -FilePath 'wscript.exe' -ArgumentList ('"' + (Join-Path $PSScriptRoot 'iniciar.vbs') + '"' + $arg) -WorkingDirectory $base
    Start-Sleep -Milliseconds 700; Refresh-Status
})

$openWeb.Add_Click({
    if (!(Get-AtalaiaProcess)) {
        [Windows.Forms.MessageBox]::Show('Inicie o Atalaia primeiro antes de abrir no navegador.', 'Atalaia', 'OK', 'Information') | Out-Null; return
    }
    $p = 3000; if (Test-Path -LiteralPath $portPath) { [void][int]::TryParse((Get-Content -LiteralPath $portPath -Raw).Trim(), [ref]$p) }
    $tok = ''; if (Test-Path -LiteralPath $tokenPath) { $tok = (Get-Content -LiteralPath $tokenPath -Raw).Trim() }
    $url = if ($tok) { "http://localhost:$p/?t=$tok" } else { "http://localhost:$p/" }
    Start-Process $url
})

$stop.Add_Click({
    Start-Process -FilePath (Join-Path $PSScriptRoot 'parar.bat') -ArgumentList '/silent' -WindowStyle Hidden -Wait
    Refresh-Status; if ($pairPage.Visible) { Show-Pairing }
})

$refreshPair.Add_Click({ Show-Pairing })

$desktop.Add_Click({
    try {
        $shell = New-Object -ComObject WScript.Shell
        $shortcut = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Atalaia.lnk'))
        $shortcut.TargetPath = Join-Path $base 'Atalaia.bat'; $shortcut.WorkingDirectory = $base; $shortcut.Description = 'Abrir o Atalaia'; $shortcut.Save()
        [Windows.Forms.MessageBox]::Show('Atalho criado na área de trabalho.', 'Atalaia', 'OK', 'Information') | Out-Null
    } catch {
        [Windows.Forms.MessageBox]::Show('Não foi possível criar o atalho: ' + $_.Exception.Message, 'Atalaia', 'OK', 'Warning') | Out-Null
    }
})

foreach ($button in @($start, $openWeb, $stop, $refreshPair, $save, $desktop)) {
    $button.Add_MouseEnter({
        if ($this.Tag -eq 'primary') { $this.BackgroundImage = $script:buttonGradientHover; $this.BackColor = $blueHover }
        else { $this.BackColor = $surfaceHi }
    })
    $button.Add_MouseLeave({
        if ($this.Tag -eq 'primary') { $this.BackgroundImage = $script:buttonGradient; $this.BackColor = $blue }
        else { $this.BackColor = $surface }
    })
}

$timer = New-Object Windows.Forms.Timer; $timer.Interval = 2000; $timer.Add_Tick({ Refresh-Status }); $timer.Start()
$fade = New-Object Windows.Forms.Timer; $fade.Interval = 16; $fade.Add_Tick({ $form.Opacity = [Math]::Min(1.0, $form.Opacity + 0.08); if ($form.Opacity -ge 1) { $fade.Stop() } })
$pulse = New-Object Windows.Forms.Timer; $pulse.Interval = 500; $pulse.Add_Tick({
    if ($script:serverActive) {
        if ($dot.Width -eq 10) { $dot.Size = New-Object Drawing.Size(12, 12); $dot.Location = New-Object Drawing.Point(21, 29); Round-Control $dot 6 }
        else { $dot.Size = New-Object Drawing.Size(10, 10); $dot.Location = New-Object Drawing.Point(22, 30); Round-Control $dot 5 }
    }
})
$form.Add_Shown({
    if ([Environment]::OSVersion.Version.Major -ge 10) {
        $darkTitleBar = 1
        $result = [AtalaiaDwmTheme]::DwmSetWindowAttribute($form.Handle, 20, [ref]$darkTitleBar, 4)
        if ($result -ne 0) { [void][AtalaiaDwmTheme]::DwmSetWindowAttribute($form.Handle, 19, [ref]$darkTitleBar, 4) }
    }
    Refresh-Status; $fade.Start(); $pulse.Start()
})
[void]$form.ShowDialog()
