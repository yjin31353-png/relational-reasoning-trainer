$ErrorActionPreference = 'SilentlyContinue'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 5199
$url = "http://127.0.0.1:$port/"

function Test-Port([int]$p) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $p, $null, $null)
    $ok = $iar.AsyncWaitHandle.WaitOne(300)
    $connected = $client.Connected
    $client.Close()
    return ($ok -and $connected)
  } catch {
    return $false
  }
}

# 主路径：Electron 外壳。系统标题栏没有了，顶栏和窗口按钮都由页面自己画。
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
$appDir = Join-Path $root 'desktop'

if (Test-Path $electron) {
  # 这台机器上别的地方可能设了 ELECTRON_RUN_AS_NODE（DSH 自己就是 Electron），
  # 带着它启动 electron.exe 会变成跑 node，界面根本不出来。
  Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
  Start-Process -FilePath $electron -ArgumentList @($appDir) -WorkingDirectory $appDir
  exit
}

# 兜底：Electron 没装好时退回 Chrome 应用模式（会带系统标题栏）
if (-not (Test-Port $port)) {
  $env:RRT_NO_OPEN = '1'
  Start-Process -FilePath "node" -ArgumentList "server.mjs" -WorkingDirectory $root -WindowStyle Hidden
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 250
    if (Test-Port $port) { break }
  }
}

$profileDir = Join-Path $env:LOCALAPPDATA "RelationalTrainer\profile"
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

$candidates = @(
  "C:\Program Files\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
)

$exe = $null
foreach ($c in $candidates) {
  if (Test-Path $c) { $exe = $c; break }
}

if ($exe) {
  Start-Process -FilePath $exe -ArgumentList @(
    "--app=$url",
    "--window-size=1520,900",
    "--window-position=0,0",
    "--user-data-dir=$profileDir",
    "--no-first-run",
    "--no-default-browser-check"
  )
} else {
  Start-Process $url
}
