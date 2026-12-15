/**
 * 本地存储 —— localStorage，单键、节流写盘
 * v2 记录带节点数，用于计算「单节点用时」。
 */

const KEY = 'rrt.v2';
const MAX_RECORDS = 4000;

const DEFAULTS = {
  level: 1,
  best: 1,
  theme: 'paper',
  mode: 'auto',
  polish: false,
  records: [],
  createdAt: Date.now(),
};

let cache = null;
let writeTimer = null;

export function loadState() {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch {
    cache = { ...DEFAULTS };
  }
  if (!Array.isArray(cache.records)) cache.records = [];
  if (cache.mode !== 'lock') cache.mode = 'auto';
  return cache;
}

function writeNow() {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(loadState()));
  } catch {
    try {
      const s = loadState();
      s.records = s.records.slice(Math.floor(s.records.length / 2));
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {}
  }
}

export function saveState(patch = {}) {
  const s = loadState();
  Object.assign(s, patch);
  if (s.records.length > MAX_RECORDS) {
    s.records = s.records.slice(s.records.length - MAX_RECORDS);
  }
  if (writeTimer) return;
  writeTimer = setTimeout(writeNow, 300);
}

export function flushState() {
  writeNow();
}

export function addRecord(record) {
  const s = loadState();
  s.records.push(record);
  saveState();
}

export function resetAll() {
  cache = { ...DEFAULTS, theme: loadState().theme, createdAt: Date.now() };
  writeNow();
}

/** 整批替换记录（用于导入 / 演示数据） */
export function replaceAll(records, extra = {}) {
  const s = loadState();
  cache = { ...s, ...extra, records };
  writeNow();
}

export function exportJson() {
  const s = loadState();
  return JSON.stringify(
    {
      app: 'relational-reasoning-trainer',
      version: 2,
      exportedAt: new Date().toISOString(),
      level: s.level,
      best: s.best,
      records: s.records,
    },
    null,
    2
  );
}
