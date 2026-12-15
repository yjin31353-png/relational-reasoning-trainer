/**
 * 关系推理训练舱 · 本地服务
 * ------------------------------------------------------------------
 * 职责：
 *  1. 托管 public/ 静态资源（无构建、无 CDN 依赖，离线可跑）
 *  2. /api/polish 转发到 OpenCode 网关的 DeepSeek，给逻辑骨架做语言润色
 *
 * 零第三方依赖，只用 Node 内置模块。
 */

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

/* ------------------------------ 配置 ------------------------------ */

function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  const cfg = {};
  if (fs.existsSync(envPath)) {
    for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      cfg[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
    }
  }
  return {
    baseUrl: cfg.OPENCODE_BASE_URL || 'https://opencode.ai/zen/go/v1',
    apiKey: cfg.OPENCODE_API_KEY || process.env.OPENCODE_API_KEY || '',
    model: cfg.OPENCODE_MODEL || 'deepseek-v4.1-flash',
    port: Number(cfg.PORT || 5199),
  };
}

const CONFIG = loadEnv();
const SESSION_ID = randomUUID();
const CACHE = new Map();
const CACHE_LIMIT = 400;

/* ------------------------------ 工具 ------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 512 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/* ------------------------------ 上游调用 ------------------------------ */

function postJson(url, headers, payload, timeoutMs = 65000) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const data = Buffer.from(JSON.stringify(payload), 'utf8');
    const req = https.request(
      {
        hostname: target.hostname,
        port: target.port || 443,
        path: target.pathname + target.search,
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'Content-Length': data.length,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, text });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('upstream timeout'));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

/* ------------------------------ Prompt ------------------------------ */

function buildPrompt(req) {
  const { lines, dimension, mode, question } = req;
  const numbered = lines.map((l, i) => `${i + 1}. ${l}`).join('\n');

  const askLine =
    mode === 'B'
      ? 'question 字段固定写成：根据以上信息，以下哪一项必然成立？'
      : `question 字段：把「${question}」改写成更自然的问法，专名一字不改。`;

  return `你在为一款中文逻辑推理训练程序润色题干。

下面每一条都是已经被程序算死的逻辑事实，方向、否定、节点代号都不许动。
那些单个大写字母（A、B、C……）是节点代号，必须原样保留，不能换成别的字母，也不能写成"第一个""后者"这种指代。

================ 输入 ================
关系维度：${dimension}
事实条数：${lines.length}

${numbered}

================ 硬性要求 ================
1. lines 数组长度必须恰好 ${lines.length}，第 i 项对应第 i 条事实。
2. 改写后每句必须仍然出现该条事实涉及的**那两个**字母，并且不得掺入其它字母。
3. 逻辑方向不能变。原文里有「并非」「不」这类否定的，改写后必须保留同等强度的否定。
4. 句子要像正常人写的：自然、有变化。可以用「比……更……」「排在……前面」「要……一些」这类说法，但谁前谁后、谁大谁小不能动。
5. 每句控制在 8–20 个汉字之间，别写长句，也别加解释。
6. ${askLine}
7. 只输出一个 JSON 对象，不要 markdown 代码块，不要解释。

================ 输出格式 ================
{"lines":["第一句","第二句"],"question":"问句"}`;
}

/* ------------------------------ 校验 ------------------------------ */

function validatePolished(req, data) {
  const { lines, names, facts } = req;
  if (!data || typeof data !== 'object') return { ok: false, reason: 'not-object' };

  if (!Array.isArray(data.lines) || data.lines.length !== lines.length) {
    return { ok: false, reason: 'line-count' };
  }

  // 逐条校验：第 i 句必须同时包含该条事实的两个专名，且不得夹带别的专名
  for (let i = 0; i < lines.length; i++) {
    const text = String(data.lines[i] || '');
    if (text.length < 3) return { ok: false, reason: `line-empty-${i}` };
    // 读题长度受控：润色只改说法，不许把一句话写长
    if (text.length > 24) return { ok: false, reason: `line-long-${i}` };
    const f = facts[i];
    const needed = [names[f.a], names[f.b]].filter(Boolean);
    for (const w of needed) {
      if (!text.includes(w)) return { ok: false, reason: `line-miss-${i}` };
    }
    for (const n of req.nodes) {
      const w = names[n];
      if (!w || needed.includes(w)) continue;
      if (text.includes(w)) return { ok: false, reason: `line-extra-${i}` };
    }
  }

  const question = String(data.question || '').trim();
  if (question.length < 4) return { ok: false, reason: 'question-empty' };

  // A 型的问句必须提到问题涉及的那两个专名
  if (req.mode === 'A') {
    const mentioned = [...new Set((req.question || '').match(/[\u4e00-\u9fff]{2}/g) || [])];
    const targets = req.questionNodes || [];
    for (const n of targets) {
      const w = names[n];
      if (w && !question.includes(w)) return { ok: false, reason: 'question-node-miss' };
    }
  }

  return {
    ok: true,
    lines: data.lines.map((l) => String(l).trim()),
    question,
  };
}

/* ------------------------------ 润色主流程 ------------------------------ */

function cacheKey(req) {
  return `${req.mode}|${req.dimension}|${req.lines.join('¶')}`;
}

async function polish(raw) {
  const req = normalizeRequest(raw);
  if (!req) return { ok: false, reason: 'bad-request' };

  const key = cacheKey(req);
  if (CACHE.has(key)) return { ...CACHE.get(key), cached: true };

  if (!CONFIG.apiKey) return { ok: false, reason: 'no-key' };

  const prompt = buildPrompt(req);
  const payload = {
    model: CONFIG.model,
    messages: [
      { role: 'system', content: '你只输出合法 JSON。不要输出 markdown 代码块，不要解释。' },
      { role: 'user', content: prompt },
    ],
    temperature: 0.85,
    max_tokens: 3000,
    reasoning_effort: 'minimal',
  };

  let lastReason = 'unknown';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await postJson(
        `${CONFIG.baseUrl.replace(/\/$/, '')}/chat/completions`,
        {
          Authorization: `Bearer ${CONFIG.apiKey}`,
          'x-opencode-session': SESSION_ID,
        },
        payload
      );
      if (res.status !== 200) {
        lastReason = `http-${res.status}`;
        continue;
      }
      const json = JSON.parse(res.text);
      const content = json?.choices?.[0]?.message?.content || '';
      const parsed = extractJson(content);
      if (!parsed) {
        lastReason = 'unparsable';
        continue;
      }
      const checked = validatePolished(req, parsed);
      if (!checked.ok) {
        lastReason = checked.reason;
        continue;
      }
      const result = {
        ok: true,
        lines: checked.lines,
        question: checked.question,
        model: CONFIG.model,
      };
      if (CACHE.size >= CACHE_LIMIT) CACHE.delete(CACHE.keys().next().value);
      CACHE.set(key, result);
      return result;
    } catch (err) {
      lastReason = err.message || 'network';
    }
  }
  return { ok: false, reason: lastReason };
}

function normalizeRequest(raw) {
  if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.facts)) return null;
  if (raw.nodes.length < 2 || raw.facts.length < 1) return null;
  const nodes = raw.nodes.map(String);
  const names = raw.names && typeof raw.names === 'object' ? raw.names : null;
  if (!names) return null;
  for (const n of nodes) {
    if (typeof names[n] !== 'string' || !names[n].trim()) return null;
  }
  const facts = raw.facts.map((f) => ({
    a: String(f.a),
    b: String(f.b),
    rel: f.rel,
    neg: Number(f.neg || 0),
    dim: String(f.dim),
  }));
  for (const f of facts) {
    if (!nodes.includes(f.a) || !nodes.includes(f.b)) return null;
  }
  return {
    nodes,
    facts,
    names,
    questionNodes: Array.isArray(raw.questionNodes) ? raw.questionNodes.map(String) : [],
    lines: (raw.lines || []).map(String),
    dimension: String(raw.dimension || ''),
    mode: raw.mode === 'B' ? 'B' : 'A',
    question: String(raw.question || ''),
  };
}

function extractJson(text) {
  if (!text) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {}
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {}
  }
  return null;
}

/* ------------------------------ 路由 ------------------------------ */

async function handleApi(req, res, url) {
  if (url.pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      hasKey: Boolean(CONFIG.apiKey),
      model: CONFIG.model,
      cache: CACHE.size,
    });
  }
  if (url.pathname === '/api/polish' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const raw = JSON.parse(body);
      const result = await polish(raw);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 200, { ok: false, reason: err.message || 'error' });
    }
  }
  return sendJson(res, 404, { ok: false, reason: 'not-found' });
}

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

/* ------------------------------ 启动 ------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  return serveStatic(req, res, url);
});

function listen(port, attempt = 0) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 12) {
      listen(port + 1, attempt + 1);
    } else {
      console.error('[server] 启动失败：', err.message);
      process.exit(1);
    }
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}/`;
    console.log('');
    console.log('  关系推理训练舱已启动');
    console.log(`  → ${url}`);
    console.log(`  模型：${CONFIG.model}    密钥：${CONFIG.apiKey ? '已配置' : '未配置（将使用本地文案）'}`);
    console.log('  关闭此窗口即停止');
    console.log('');
    try {
      fs.writeFileSync(path.join(__dirname, '.last-port'), String(port));
    } catch {}
    if (!process.env.RRT_NO_OPEN) {
      try {
        spawn('rundll32', ['url.dll,FileProtocolHandler', url], {
          detached: true,
          stdio: 'ignore',
        }).unref();
      } catch {}
    }
  });
}

listen(CONFIG.port);
