# Builds the site pages from _build/*.html into the site folders, using layout.html.
# Run from anywhere: powershell -File _build\build.ps1
$root = Split-Path -Parent $PSScriptRoot
$layout = [IO.File]::ReadAllText("$PSScriptRoot\layout.html")
$pages = @{ "index" = ""; "privacy" = "privacy"; "terms" = "terms"; "support" = "support"; "delete-account" = "delete-account"; "u" = "u"; "print" = "print"; "account" = "account"; "beta" = "beta"; "404" = "" }
foreach ($name in $pages.Keys) {
  $src = [IO.File]::ReadAllText("$PSScriptRoot\$name.html")
  $title = [regex]::Match($src, '<!-- title: (.*?) -->').Groups[1].Value
  $desc = [regex]::Match($src, '<!-- desc: (.*?) -->').Groups[1].Value
  $body = [regex]::Replace($src, '<!-- (title: .*?|desc: .*?|noindex) -->\r?\n', '').Trim()
  $html = $layout.Replace('{{TITLE}}', $title).Replace('{{DESC}}', $desc).Replace('{{BODY}}', $body)
  if ($src.Contains('<!-- noindex -->')) { $html = $html.Replace('</head>', "<meta name=`"robots`" content=`"noindex`">`n</head>") }
  $file = if ($name -eq '404') { '404.html' } else { 'index.html' }
  $dir = if ($pages[$name]) { Join-Path $root $pages[$name] } else { $root }
  New-Item -ItemType Directory -Force $dir | Out-Null
  [IO.File]::WriteAllText((Join-Path $dir $file), $html, (New-Object Text.UTF8Encoding $false))
  Write-Output "built $name"
}
