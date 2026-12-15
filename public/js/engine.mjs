/**
 * 关系推理训练舱 · 逻辑内核 v3
 * ------------------------------------------------------------------
 * 纯函数模块，不依赖 DOM / 网络，浏览器与 Node 通用。
 *
 * 科学难度模型（控制变量法）
 *   三个旋钮：
 *     N  题目节点数     2 → 7      （工作记忆 7±2，封顶；最底一级只放 2 个）
 *     Q  每轮题数       5 → 15     （一轮的剂量，封顶）
 *     T  单节点限时     5.2 → 2.8 秒（几何递减，封顶）
 *   每一级只动其中一个旋钮，其余保持原样；
 *   节点数 / 维度 / 题型比例 / 干扰条数都与等级解耦，绝不跟着等级一起变。
 *
 * 计分
 *   限时 = 4 秒读题底时 + 节点数 × 单节点限时。
 *   节点数越多、单节点限时越短，平均到每个节点的思考时间就越少。
 *
 * 判定
 *   事实永远从同一个全序里长出来，答案现场跑可达性，不靠生成时记忆。
 */

/* ============================ 基础工具 ============================ */

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

/* ============================ 五个维度 ============================ */

export const DIMENSIONS = {
  spatial: {
    key: 'spatial',
    label: '空间方位',
    short: '空间',
    accent: '#4f83d6',
    rel: {
      lt: (a, b) => `${a} 位于 ${b} 的左侧`,
      gt: (a, b) => `${a} 位于 ${b} 的右侧`,
      eq: (a, b) => `${a} 与 ${b} 左右对齐`,
      // 「无法确定」故意写成短句：不能比其他选项长，否则选项字数就是提示
      unknown: () => `无法确定`,
    },
    ask: (a, b) => `${a} 与 ${b} 的左右关系是什么？`,
  },
  temporal: {
    key: 'temporal',
    label: '时间先后',
    short: '时间',
    accent: '#3f9a76',
    rel: {
      lt: (a, b) => `${a} 早于 ${b}`,
      gt: (a, b) => `${a} 晚于 ${b}`,
      eq: (a, b) => `${a} 与 ${b} 同时发生`,
      unknown: () => `无法确定`,
    },
    ask: (a, b) => `${a} 与 ${b} 的先后关系是什么？`,
  },
  magnitude: {
    key: 'magnitude',
    label: '大小比较',
    short: '大小',
    accent: '#c08a3e',
    rel: {
      lt: (a, b) => `${a} 小于 ${b}`,
      gt: (a, b) => `${a} 大于 ${b}`,
      eq: (a, b) => `${a} 与 ${b} 同样大`,
      unknown: () => `无法确定`,
    },
    ask: (a, b) => `${a} 与 ${b} 的大小关系是什么？`,
  },
  containment: {
    key: 'containment',
    label: '包含归属',
    short: '包含',
    accent: '#8f6bd6',
    rel: {
      lt: (a, b) => `${a} 归属于 ${b}`,
      gt: (a, b) => `${a} 包含 ${b}`,
      eq: (a, b) => `${a} 与 ${b} 处于同一层级`,
      unknown: () => `无法确定`,
    },
    ask: (a, b) => `${a} 与 ${b} 的归属关系是什么？`,
  },
  conditional: {
    key: 'conditional',
    label: '因果条件',
    short: '因果',
    accent: '#c2606a',
    rel: {
      lt: (a, b) => `${a} 导致 ${b}`,
      gt: (a, b) => `${a} 由 ${b} 导致`,
      eq: (a, b) => `${a} 与 ${b} 互为因果`,
      unknown: () => `无法确定`,
    },
    ask: (a, b) => `${a} 与 ${b} 的因果关系是什么？`,
  },
};

export const DIMENSION_KEYS = Object.keys(DIMENSIONS);
export const ANSWER_KEYS = ['lt', 'gt', 'eq', 'unknown'];

/* ============================ 难度阶梯 ============================ */

/** 读题底时：每道题固定 4 秒，只做阅读缓冲，不随等级变化 */
export const READ_BASE = 4.0;

export const N_START = 2;
export const N_CAP = 7;
export const Q_START = 5;
export const Q_CAP = 15;
export const T_START = 5.2;
export const T_FLOOR = 2.8;

/** 阶梯总级数：5 次节点 + 10 次题数 + 24 次节拍 = 39 次调整，从 1 级起共 40 级 */
export const MAX_LEVEL = 40;

const N_STEPS = N_CAP - N_START; // 5
const Q_STEPS = Q_CAP - Q_START; // 10
const T_STEPS = MAX_LEVEL - 1 - N_STEPS - Q_STEPS; // 24

/**
 * 调整节奏：先松节拍 → 加题量 → 再松节拍 → 加节点。
 * 每格只走一步，节点跳升之间至少隔着三级的适应期。
 */
const CYCLE = ['T', 'Q', 'T', 'N'];

export const KNOB_LABEL = { N: '节点数', Q: '每轮题数', T: '单节点限时' };
export const KNOB_UNIT = { N: '个', Q: '题', T: '秒' };

/** 单节点限时按等比压缩：前段每级约 0.13 秒，后段约 0.07 秒，不会突然跳崖 */
function tAt(step) {
  if (step <= 0) return T_START;
  if (step >= T_STEPS) return T_FLOOR;
  const v = T_START * Math.pow(T_FLOOR / T_START, step / T_STEPS);
  return Math.round(v * 100) / 100;
}

function buildLevels() {
  const rows = [];
  let n = N_START;
  let q = Q_START;
  let tStep = 0;
  let cursor = 0;

  rows.push({ level: 1, N: n, Q: q, T: tAt(0), changed: null, from: null, to: null });

  while (rows.length < MAX_LEVEL) {
    let picked = null;
    let offset = 0;
    for (let k = 0; k < CYCLE.length; k++) {
      const knob = CYCLE[(cursor + k) % CYCLE.length];
      if (knob === 'N' && n < N_CAP) { picked = knob; offset = k; break; }
      if (knob === 'Q' && q < Q_CAP) { picked = knob; offset = k; break; }
      if (knob === 'T' && tStep < T_STEPS) { picked = knob; offset = k; break; }
    }
    if (!picked) break;

    cursor = (cursor + offset + 1) % CYCLE.length;
    const prevT = tAt(tStep);
    const from = picked === 'N' ? n : picked === 'Q' ? q : prevT;

    if (picked === 'N') n += 1;
    else if (picked === 'Q') q += 1;
    else tStep += 1;

    const to = picked === 'N' ? n : picked === 'Q' ? q : tAt(tStep);
    rows.push({ level: rows.length + 1, N: n, Q: q, T: tAt(tStep), changed: picked, from, to });
  }

  return rows;
}

export const LEVELS = buildLevels();

/** 某一级的完整参数 */
export function levelProfile(level) {
  const lv = clamp(Math.round(level), 1, MAX_LEVEL);
  const row = LEVELS[lv - 1];
  const budget = Math.round((READ_BASE + row.N * row.T) * 1000);
  return {
    ...row,
    budgetMs: budget,
    budgetSeconds: budget / 1000,
    steps: row.N - 1,
    totalSeconds: row.Q * (budget / 1000 + 1.3),
  };
}

/** 下一个会动某个旋钮的等级；到顶返回 null */
export function nextChangeOf(level, knob) {
  for (let lv = Math.max(1, Math.round(level)) + 1; lv <= MAX_LEVEL; lv++) {
    const row = LEVELS[lv - 1];
    if (row.changed === knob) {
      return { level: lv, from: row.from, to: row.to };
    }
  }
  return null;
}

/** 某一级是从哪一级、动了哪个旋钮上来的 */
export function changeInto(level) {
  const lv = clamp(Math.round(level), 1, MAX_LEVEL);
  const row = LEVELS[lv - 1];
  if (!row.changed) return null;
  return { knob: row.changed, from: row.from, to: row.to, label: KNOB_LABEL[row.changed] };
}

/* ============================ 判定器 ============================ */

/**
 * 在给定事实集中判定 a 与 b 的关系。
 * 只在指定维度内推理；other 维度的事实一律不参与。
 */
export function solve(facts, a, b, dim) {
  const pool = dim ? facts.filter((f) => f.dim === dim) : facts;

  const ids = new Map();
  const list = [];
  const idOf = (x) => {
    if (!ids.has(x)) {
      ids.set(x, list.length);
      list.push(x);
    }
    return ids.get(x);
  };
  for (const f of pool) {
    idOf(f.a);
    idOf(f.b);
  }
  idOf(a);
  idOf(b);

  const parent = list.map((_, i) => i);
  const find = (x) => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    while (parent[x] !== r) {
      const nx = parent[x];
      parent[x] = r;
      x = nx;
    }
    return r;
  };
  const union = (x, y) => {
    const rx = find(x);
    const ry = find(y);
    if (rx !== ry) parent[rx] = ry;
  };

  for (const f of pool) if (f.rel === 'eq') union(idOf(f.a), idOf(f.b));

  const adj = new Map();
  for (const f of pool) {
    let rel = f.rel;
    // 否定一次 → 关系反向；否定两次 → 回到原方向
    if ((f.neg || 0) % 2 === 1) {
      if (rel === 'lt') rel = 'gt';
      else if (rel === 'gt') rel = 'lt';
    }
    if (rel === 'eq') continue;
    let from = f.a;
    let to = f.b;
    if (rel === 'gt') [from, to] = [to, from];
    const u = find(idOf(from));
    const v = find(idOf(to));
    if (u === v) continue;
    if (!adj.has(u)) adj.set(u, []);
    adj.get(u).push(v);
  }

  const reach = (from, to) => {
    if (from === to) return true;
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length) {
      const cur = stack.pop();
      const nxt = adj.get(cur);
      if (!nxt) continue;
      for (const n of nxt) {
        if (n === to) return true;
        if (!seen.has(n)) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
    return false;
  };

  const ra = find(idOf(a));
  const rb = find(idOf(b));
  if (ra === rb) return 'eq';
  if (reach(ra, rb)) return 'lt';
  if (reach(rb, ra)) return 'gt';
  return 'unknown';
}

/** 沿指定维度从 a 到 b 的最短步数（自动处理 lt/gt/eq 方向）；不可达返回 0 */
export function pathLength(facts, a, b, dim) {
  const rel = solve(facts, a, b, dim);
  if (rel === 'unknown') return 0;
  const path = rel === 'gt' ? chainPath(facts, b, a, dim) : chainPath(facts, a, b, dim);
  return path.length > 0 ? path.length - 1 : 0;
}

/** 沿指定维度从 a 到 b 的路径（用于答错时的推理链展示，支持 eq 等价边） */
export function chainPath(facts, a, b, dim) {
  const adj = new Map();
  const addEdge = (u, v) => {
    if (!adj.has(u)) adj.set(u, []);
    adj.get(u).push(v);
  };

  for (const f of facts) {
    if (dim && f.dim !== dim) continue;
    if (f.rel === 'eq') {
      addEdge(f.a, f.b);
      addEdge(f.b, f.a);
      continue;
    }
    let rel = f.rel;
    if ((f.neg || 0) % 2 === 1) {
      if (rel === 'lt') rel = 'gt';
      else if (rel === 'gt') rel = 'lt';
    }
    let from = f.a;
    let to = f.b;
    if (rel === 'gt') [from, to] = [to, from];
    addEdge(from, to);
  }

  const prev = new Map([[a, null]]);
  const queue = [a];
  while (queue.length) {
    const cur = queue.shift();
    if (cur === b) break;
    for (const n of adj.get(cur) || []) {
      if (!prev.has(n)) {
        prev.set(n, cur);
        queue.push(n);
      }
    }
  }
  if (!prev.has(b)) return [];
  const out = [];
  let cur = b;
  while (cur != null) {
    out.push(cur);
    cur = prev.get(cur);
  }
  return out.reverse();
}

/* ============================ 生成器 ============================ */

const MODE_B_RATE = 0.35; // 题型比例恒定，不随等级变化

/**
 * 生成一道题。
 * mode 'A' = 问两个端点节点的关系；'B' = 四条陈述选一条必然成立。
 * B 型要求 N>=4：三个节点的题总共只有三个关系对，干扰池撑不起四选一，
 * 硬凑出来的干扰项必然是「题面原话反着说」，一眼排除，等于白给。
 */
export function generatePuzzle(level, rand = Math.random) {
  const profile = levelProfile(level);
  const wantB = profile.N >= 4 && rand() < MODE_B_RATE;
  for (let attempt = 0; attempt < 140; attempt++) {
    const p = buildPuzzle(profile, wantB, rand);
    if (p) return p;
  }
  return fallbackPuzzle(profile);
}

function buildPuzzle(profile, wantB, rand) {
  const { N } = profile;
  const nodes = Array.from({ length: N }, (_, i) => `N${i + 1}`);
  const dims = shuffle(DIMENSION_KEYS.slice(), rand);
  const primaryKey = dims[0];

  const order = shuffle(Array.from({ length: N }, (_, i) => i), rand);
  const topoRoll = rand();
  const topo = N < 3 ? 'chain' : topoRoll < 0.55 ? 'chain' : topoRoll < 0.80 ? 'branch' : 'equiv';

  const makeDirectedEdge = (u, v, neg = 0) => {
    if (rand() < 0.5) return { a: u, b: v, rel: 'lt', neg, dim: primaryKey };
    return { a: v, b: u, rel: 'gt', neg, dim: primaryKey };
  };

  const facts = [];
  if (topo === 'chain') {
    for (let k = 0; k < N - 1; k++) {
      facts.push(makeDirectedEdge(nodes[order[k]], nodes[order[k + 1]]));
    }
  } else if (topo === 'equiv') {
    // N>=4 时有概率造两条等价边（三个节点同层），这样才存在「需要一步传递才能看出相等」的间接等价对；
    // 只造一条时，等价对永远在题面上直接写着，问它就是复述题
    const eqCount = N >= 4 && rand() < 0.35 ? 2 : 1;
    const eqIdx = Math.floor(rand() * (N - eqCount));
    for (let k = 0; k < N - 1; k++) {
      if (k === eqIdx || (eqCount === 2 && k === eqIdx + 1)) {
        const flip = rand() < 0.5;
        facts.push({
          a: nodes[order[flip ? k + 1 : k]],
          b: nodes[order[flip ? k : k + 1]],
          rel: 'eq',
          neg: 0,
          dim: primaryKey,
        });
      } else {
        facts.push(makeDirectedEdge(nodes[order[k]], nodes[order[k + 1]]));
      }
    }
  } else {
    // branch：从主链分出旁枝或拆成两段不连通子链，制造真正的「无法确定」与旁枝干扰
    const split = 1 + Math.floor(rand() * (N - 2)); // 1 .. N-2
    for (let k = 0; k < split; k++) {
      facts.push(makeDirectedEdge(nodes[order[k]], nodes[order[k + 1]]));
    }
    // 拆成两段独立子链的前提是两段都至少 2 个节点（第二段节点数 = N-1-split），
    // 否则会出现一个题面从未提及任何关系的「孤儿节点」，问它就是白送分的「无法确定」
    const connectToMain = rand() < 0.55 || split > N - 3;
    if (connectToMain) {
      // 从主链某个中间/起点分出旁枝，末端与主链其余节点不可比
      const anchor = Math.floor(rand() * split);
      facts.push(makeDirectedEdge(nodes[order[anchor]], nodes[order[split + 1]]));
      for (let k = split + 1; k < N - 1; k++) {
        facts.push(makeDirectedEdge(nodes[order[k]], nodes[order[k + 1]]));
      }
    } else {
      // 两段独立子链
      for (let k = split + 1; k < N - 1; k++) {
        facts.push(makeDirectedEdge(nodes[order[k]], nodes[order[k + 1]]));
      }
    }
  }

  // N >= 3 时适度引入单重否定（每题最多 1 条，且只用于 lt/gt 边）
  let hasNeg = false;
  if (N >= 3 && rand() < 0.22) {
    const candidates = facts.filter((f) => f.rel === 'lt' || f.rel === 'gt');
    if (candidates.length) {
      candidates[Math.floor(rand() * candidates.length)].neg = 1;
      hasNeg = true;
    }
  }

  // 不再掺跨维度噪声事实：问归属却给一句「位于左侧」，对推理毫无贡献，
  // 玩家只会把它当成废话——题目里的每一行都必须对作答有用。

  const listed = shuffle(facts, rand);
  const extraMs = (wantB ? 1500 : 0) + (hasNeg ? 600 : 0);

  // 动态规则注：只写本题真正需要的公理，别每题复读一大段。
  // 互异是「逐对默认」：题面写明相同的那一对才算相同，其余对一律互异——
  // 这样「并非 A<B ⇒ A>B」在等价类题里也严格成立，不与等价事实矛盾。
  // 否定示例按本题维度给词，别拿「早于」去解释归属维度的题。
  const NEG_PAIR = {
    spatial: ['在左侧', '在右侧'],
    temporal: ['早于', '晚于'],
    magnitude: ['小于', '大于'],
    containment: ['归属于', '包含'],
    conditional: ['导致', '由它导致'],
  };
  const negPair = NEG_PAIR[primaryKey] || NEG_PAIR.temporal;
  const noteText = hasNeg
    ? `注：没写「同时 / 一样 / 同层」的对象一律互异；「并非${negPair[0]}」即「${negPair[1]}」，反之亦然。`
    : topo === 'equiv'
      ? '注：写明「同时 / 一样 / 同层」的对象在该维度上视为相等；其余对象一律互异。'
      : '注：没写「同时 / 一样 / 同层」的对象，一律视为不同。';
  const effectiveProfile = extraMs
    ? {
        ...profile,
        budgetMs: profile.budgetMs + extraMs,
        budgetSeconds: (profile.budgetMs + extraMs) / 1000,
      }
    : profile;

  if (!wantB) {
    const allPairs = [];
    for (const x of nodes) {
      for (const y of nodes) {
        if (x === y) continue;
        const rel = solve(listed, x, y, primaryKey);
        const len = pathLength(listed, x, y, primaryKey);
        allPairs.push({ a: x, b: y, rel, len });
      }
    }

    let picked = null;
    const minSteps = Math.min(2, N - 1);
    const deepOrdered = allPairs.filter((p) => (p.rel === 'lt' || p.rel === 'gt') && p.len >= minSteps);
    const unknownPairs = allPairs.filter((p) => p.rel === 'unknown');
    // 等价对只问「间接等价」（题面上没直接写的那部分）：
    // 直接把题面某一行复述成问题的题，零推理量，就是玩家说的「废话题」
    const eqPairs = allPairs.filter((p) => p.rel === 'eq' && p.len >= 2);

    // 深推理对优先挑链长的：先洗牌再按步数稳定降序，同长度内保持随机，
    // 前 55% 入池，避免最长链霸屏形成新的套路
    const deepPool = shuffle(deepOrdered, rand)
      .sort((x, y) => y.len - x.len)
      .slice(0, Math.max(1, Math.ceil(deepOrdered.length * 0.55)));

    if (topo === 'branch' && unknownPairs.length && (rand() < 0.5 || !deepOrdered.length)) {
      picked = unknownPairs[Math.floor(rand() * unknownPairs.length)];
    } else if (topo === 'equiv' && eqPairs.length && rand() < 0.5) {
      picked = eqPairs[Math.floor(rand() * eqPairs.length)];
    } else if (deepPool.length) {
      picked = deepPool[Math.floor(rand() * deepPool.length)];
    } else if (unknownPairs.length) {
      picked = unknownPairs[Math.floor(rand() * unknownPairs.length)];
    }

    if (!picked) return null;

    return finalize({
      id: makeId(rand),
      mode: 'A',
      level: profile.level,
      profile: effectiveProfile,
      primaryKey,
      dimensionsUsed: [primaryKey],
      nodes,
      facts: listed,
      question: { a: picked.a, b: picked.b },
      answer: picked.rel,
      optionOrder: shuffle(ANSWER_KEYS.slice(), rand),
      steps: picked.len,
      tags: [primaryKey, topo],
      note: noteText,
    });
  }

  const built = buildStatements(listed, primaryKey, nodes, rand);
  if (!built) return null;

  return finalize({
    id: makeId(rand),
    mode: 'B',
    level: profile.level,
    profile: effectiveProfile,
    primaryKey,
    dimensionsUsed: [primaryKey],
    nodes,
    facts: listed,
    question: null,
    statements: built.statements,
    answerIndex: built.answerIndex,
    optionOrder: null,
    steps: built.steps,
    tags: [primaryKey, topo, 'inference'],
    note: noteText,
  });
}

/** B 型：四条陈述里恰有一条能从事实推出 */
function buildStatements(facts, primaryKey, nodes, rand) {
  const pairs = [];
  const unknownPairs = [];
  const eqPairs = [];
  for (const x of nodes) {
    for (const y of nodes) {
      if (x === y) continue;
      const rel = solve(facts, x, y, primaryKey);
      if (rel === 'lt' || rel === 'gt') {
        pairs.push({ a: x, b: y, rel, len: pathLength(facts, x, y, primaryKey) });
      } else if (rel === 'unknown') {
        unknownPairs.push({ a: x, b: y });
      } else if (rel === 'eq') {
        const len = pathLength(facts, x, y, primaryKey);
        // 只收间接等价：题面直接写过的等价关系当正解就是复述题
        if (len >= 2) eqPairs.push({ a: x, b: y, rel: 'eq', len });
      }
    }
  }

  // 正解必须至少两步，不能把题面里直接写着的边当答案；
  // 间接等价（题面没写的「同层」）也够格当正解，让答案类型不只有大小方向
  const deep = pairs.filter((p) => p.len >= 2);
  const pool = shuffle(deep.concat(eqPairs), rand).sort((p, q) => q.len - p.len);
  if (!pool.length) return null;
  const top = pool.slice(0, Math.max(1, Math.ceil(pool.length * 0.55)));
  const correct = top[Math.floor(rand() * top.length)];

  const statements = [{ a: correct.a, b: correct.b, rel: correct.rel, dim: primaryKey, correct: true }];
  const used = new Set([pairKey(correct.a, correct.b)]);

  const add = (a, b, rel) => {
    if (statements.length >= 4) return;
    const key = pairKey(a, b);
    if (used.has(key) || a === b) return;
    if (solve(facts, a, b, primaryKey) === rel) return; // 只收假陈述
    used.add(key);
    statements.push({ a, b, rel, dim: primaryKey, correct: false });
  };

  // 干扰一：把正解方向颠倒（正解是等价时颠倒仍是等价，add 会自动跳过）
  add(correct.b, correct.a, correct.rel);

  // 干扰二：如果有不可达的节点对，把它们硬说成有大小关系（防止靠反向猜测）
  for (const u of shuffle(unknownPairs.slice(), rand)) {
    if (statements.length >= 3) break;
    add(u.a, u.b, rand() < 0.5 ? 'lt' : 'gt');
  }

  // 干扰三：其它节点对方向取反。只用「两步以上」的深关系对——
  // 直接边取反是「题面原话反着说」，扫一眼就能排除，等于免费提示；
  // 深对凑不齐三条干扰时宁可放弃这道题重新生成，也不拿浅对凑数
  const deepPairs = pairs.filter((p) => p.len >= 2);
  for (const p of shuffle(deepPairs, rand).sort((x, y) => y.len - x.len)) {
    if (statements.length >= 4) break;
    add(p.a, p.b, p.rel === 'lt' ? 'gt' : 'lt');
  }

  if (statements.length < 4) return null;

  const mixed = shuffle(statements, rand);
  const answerIndex = mixed.findIndex((s) => s.correct);
  if (answerIndex < 0) return null;
  if (mixed.filter((s) => s.correct).length !== 1) return null;

  return { statements: mixed, answerIndex, steps: correct.len };
}

function pairKey(a, b) {
  return `${a}>${b}`;
}

function makeId(rand) {
  return `${Date.now().toString(36)}${Math.floor(rand() * 1e6).toString(36)}`;
}

function finalize(p) {
  if (!p.optionOrder && p.mode === 'A') p.optionOrder = shuffle(ANSWER_KEYS.slice(), Math.random);
  return p;
}

function fallbackPuzzle(profile) {
  const N = profile.N;
  const nodes = Array.from({ length: N }, (_, i) => `N${i + 1}`);
  const facts = [];
  for (let i = 0; i < N - 1; i++) {
    facts.push({ a: nodes[i], b: nodes[i + 1], rel: 'lt', neg: 0, dim: 'spatial' });
  }
  return {
    id: `fallback-${Date.now()}`,
    mode: 'A',
    level: profile.level,
    profile,
    primaryKey: 'spatial',
    dimensionsUsed: ['spatial'],
    nodes,
    facts,
    question: { a: nodes[0], b: nodes[N - 1] },
    answer: 'lt',
    optionOrder: ['lt', 'gt', 'eq', 'unknown'],
    steps: N - 1,
    tags: ['spatial', 'chain'],
    note: '注：没写「同时 / 一样 / 同层」的两个对象，一律视为不同。',
  };
}

/* ============================ 渲染 ============================ */

export function factText(fact, nameOf) {
  const dim = DIMENSIONS[fact.dim] || DIMENSIONS.temporal;
  const a = nameOf(fact.a);
  const b = nameOf(fact.b);
  let base;
  if (fact.rel === 'eq') base = dim.rel.eq(a, b);
  else base = fact.rel === 'lt' ? dim.rel.lt(a, b) : dim.rel.gt(a, b);
  if (fact.neg === 1) return `并非「${base}」`;
  if (fact.neg === 2) return `并非「并非「${base}」」`;
  return base;
}

/** 返回 [{ text, correct }] */
export function renderOptions(puzzle, nameOf) {
  if (puzzle.mode === 'B') {
    return puzzle.statements.map((s) => {
      const dim = DIMENSIONS[s.dim];
      const a = nameOf(s.a);
      const b = nameOf(s.b);
      const text =
        s.rel === 'eq' ? dim.rel.eq(a, b) : s.rel === 'lt' ? dim.rel.lt(a, b) : dim.rel.gt(a, b);
      return { text, correct: s.correct };
    });
  }
  const dim = DIMENSIONS[puzzle.primaryKey];
  const a = nameOf(puzzle.question.a);
  const b = nameOf(puzzle.question.b);
  const map = {
    lt: dim.rel.lt(a, b),
    gt: dim.rel.gt(a, b),
    eq: dim.rel.eq(a, b),
    unknown: dim.rel.unknown(a, b),
  };
  return puzzle.optionOrder.map((k) => ({ text: map[k], correct: k === puzzle.answer }));
}

export function questionLine(puzzle, nameOf) {
  if (puzzle.mode === 'B') return '根据以上信息，以下哪一项必然成立？';
  const dim = DIMENSIONS[puzzle.primaryKey];
  return dim.ask(nameOf(puzzle.question.a), nameOf(puzzle.question.b));
}

/** 题干字符数（仅用于调试与文案长度检查） */
export function estimateChars(puzzle, nameOf) {
  let n = 0;
  for (const f of puzzle.facts) n += factText(f, nameOf).length;
  n += questionLine(puzzle, nameOf).length;
  return n;
}

/* ============================ 自检 ============================ */

export function validatePuzzle(p) {
  const nameOf = (x) => x;
  if (p.mode === 'B') {
    const opts = renderOptions(p, nameOf);
    const truths = p.statements.filter((s) => solve(p.facts, s.a, s.b, s.dim) === s.rel).length;
    return { ok: truths === 1 && opts.filter((o) => o.correct).length === 1, truths };
  }
  const ans = solve(p.facts, p.question.a, p.question.b, p.primaryKey);
  return { ok: ans === p.answer, solved: ans, declared: p.answer };
}
