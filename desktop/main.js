'use strict';
/**
 * 关系推理训练舱 · 桌面外壳
 * ------------------------------------------------------------------
 * 去掉系统标题栏（frame:false），顶栏和最小化/最大化/关闭按钮由页面自己画，
 * 页面里只负责发指令，真正动窗口的是这里。
 *
 * 页面本身还是本地服务托管的那一套（http://127.0.0.1:5199），
 * 所以训练记录仍按原来的源（origin）存，不用搬家。
 */

const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const APP_NAME = '关系推理训练舱';
const PORT = 5199;
const URL = `http://127.0.0.1:${PORT}/`;
const ROOT = path.join(__dirname, '..');
const BG = '#efece4';

let win = null;
let serverChild = null;

app.setName(APP_NAME);
app.setAppUserModelId('com.jinyuchen.rrt');

// 用户数据放英文路径，别在 Roaming 下建中文目录
app.setPath('userData', path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'RelationalTrainer', 'electron'));

/* ---------------------------- 旧记录迁移 ---------------------------- */

// 以前是 Chrome --app 打开的，localStorage 在 Chrome 的 profile 里。
// 第一次启动把这几个库拷过来，等级和作答记录才不会凭空消失。
function prepareData() {
  const dataDir = app.getPath('userData');
  try { fs.mkdirSync(dataDir, { recursive: true }); } catch (e) {}
  const marker = path.join(dataDir, '.migrated');
  if (fs.existsSync(marker)) return;
  const chromeProfile = path.join(process.env.LOCALAPPDATA || '', 'RelationalTrainer', 'profile', 'Default');
  for (const name of ['Local Storage', 'IndexedDB', 'Session Storage']) {
    const src = path.join(chromeProfile, name);
    const dst = path.join(dataDir, name);
    if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
    try {
      fs.cpSync(src, dst, { recursive: true });
      console.log('[migrate] ' + name);
    } catch (e) {
      console.error('[migrate] ' + name + ' -> ' + e.message);
    }
  }
  try { fs.writeFileSync(marker, new Date().toISOString()); } catch (e) {}
}

/* ---------------------------- 本地服务 ---------------------------- */

function probe() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 700 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

async function ensureServer() {
  if (await probe()) return true;
  try {
    // 直接起 node，不套 cmd：多一层 cmd 就多一个控制台窗口的隐患
    serverChild = spawn('node', ['server.mjs'], {
      cwd: ROOT,
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
      env: Object.assign({}, process.env, { RRT_NO_OPEN: '1' }),
    });
    serverChild.unref();
  } catch (e) {
    console.error('[server] ' + e.message);
  }
  for (let i = 0; i < 48; i++) {
    await new Promise((r) => setTimeout(r, 250));
    if (await probe()) return true;
  }
  return false;
}

/* ---------------------------- 窗口 ---------------------------- */

function sendWinState() {
  if (win && !win.isDestroyed()) win.webContents.send('win:state', win.isMaximized());
}

function createWindow(serverOk) {
  win = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1040,
    minHeight: 660,
    show: false,
    frame: false,
    backgroundColor: BG,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    title: APP_NAME,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  if (serverOk) {
    win.loadURL(URL);
  } else {
    const msg = encodeURIComponent(
      '<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;display:grid;place-items:center;' +
        'font:15px/1.8 \'Microsoft YaHei UI\';background:#efece4;color:#2b2722">' +
        '<div style="text-align:center"><b style="font-size:18px">本地服务没起来</b>' +
        '<p style="color:#6a6357">' + URL + ' 连不上。<br>在项目目录里手动跑一次 <code>node server.mjs</code> 再打开。</p></div></body>'
    );
    win.loadURL('data:text/html;charset=utf-8,' + msg);
  }

  win.once('ready-to-show', () => win.show());
  win.on('maximize', sendWinState);
  win.on('unmaximize', sendWinState);
  win.webContents.on('did-finish-load', sendWinState);
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('show', sendWinState);
}

/* ---------------------------- IPC ---------------------------- */

ipcMain.on('win:min', () => { if (win) win.minimize(); });
ipcMain.on('win:max', () => {
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.on('win:close', () => { if (win) win.close(); });

/* ---------------------------- 启动 ---------------------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    prepareData();
    const ok = await ensureServer();
    createWindow(ok);

    // 调试用：RRT_EVAL=表达式 跑一段页面脚本，RRT_SHOT=路径 截一张图
    if (process.env.RRT_EVAL || process.env.RRT_SHOT) {
      win.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          if (process.env.RRT_EVAL) {
            try {
              const out = await win.webContents.executeJavaScript(process.env.RRT_EVAL);
              console.log('EVAL ' + JSON.stringify(out));
            } catch (e) {
              console.log('EVAL-ERR ' + e.message);
            }
          }
          if (process.env.RRT_SHOT) {
            try {
              await new Promise((r) => setTimeout(r, Number(process.env.RRT_SHOT_DELAY || 700)));
              const img = await win.webContents.capturePage();
              fs.writeFileSync(process.env.RRT_SHOT, img.toPNG());
              console.log('SHOT ' + process.env.RRT_SHOT);
            } catch (e) {
              console.log('SHOT-ERR ' + e.message);
            }
          }
          if (!process.env.RRT_KEEP) app.quit();
        }, Number(process.env.RRT_DELAY || 1800));
      });
    }
  });

  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', () => {
    if (serverChild) {
      // 服务是 detached 起的，留着下次秒开，这里不动它
      serverChild = null;
    }
  });
}
