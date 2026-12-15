/**
 * 关系推理训练舱 · 主流程
 * ------------------------------------------------------------------
 * 一轮只按一次「开始」：之后题目连续出现、计时自动开始、答完自动下一题。
 * 等级在一轮结束后最多调一级，保证一轮之内的难度完全一致。
 */

import {
  generatePuzzle,
  renderOptions,
  questionLine,
  chainPath,
  DIMENSIONS,
  DIMENSION_KEYS,
  MAX_LEVEL,
  N_START,
  N_CAP,
  Q_START,
  Q_CAP,
  T_START,
  T_FLOOR,
  READ_BASE,
  LEVELS,
  KNOB_LABEL,
  levelProfile,
  changeInto,
  nextChangeOf,
  clamp,
} from './engine.mjs';
import { makeNameMap, pickOpener, styleFact } from './wording.mjs';
import { PuzzlePool } from './polish.mjs';
import { loadState, saveState, addRecord, resetAll, exportJson, flushState, replaceAll } from './store.mjs';
import { renderLine, renderRadar } from './charts.mjs';

/* ============================ 主题 ============================ */

const THEMES = [
  { key: 'paper', name: '纸白', bg: '#efece4', dot: '#4a7c59' },
  { key: 'stone', name: '石墨', bg: '#f2f2f4', dot: '#3a3a42' },
  { key: 'blue', name: '雾蓝', bg: '#eef1f7', dot: '#3d6fd0' },
  { key: 'night', name: '夜', bg: '#141418', dot: '#7ea8f0' },
];

const VIEW_ICONS = {
  train:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="3.4"/></svg>',
  stats:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  levels:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h5V9H3zM9.5 18h5V5h-5zM16 18h5v-6h-5z"/></svg>',
};

/* ============================ 状态 ============================ */

const persisted = loadState();

const state = {
  level: clamp(persisted.level || 1, 1, MAX_LEVEL),
  best: clamp(persisted.best || 1, 1, MAX_LEVEL),
  theme: THEMES.some((t) => t.key === persisted.theme) ? persisted.theme : 'paper',
  lastLight: persisted.theme && persisted.theme !== 'night' && THEMES.some((t) => t.key === persisted.theme) ? persisted.theme : 'paper',
  mode: persisted.mode === 'lock' ? 'lock' : 'auto',
  polish: persisted.polish === true,
  view: 'train',
  phase: 'idle', // idle | play | feedback | result
  round: null,
  current: null,
  budget: 0,
  questionStart: 0,
  raf: 0,
  answerTimer: 0,
  sheetOpen: false,
  paused: false,
  pausedRemain: 0,
};

const params = new URLSearchParams(location.search);

/* ============================ DOM ============================ */

const $ = (id) => document.getElementById(id);

const dom = {
  app: $('app'),
  scroll: $('scroll'),
  sidebar: $('sidebar'),
  navFlag: $('navFlag'),
  navLevel: $('navLevel'),
  ssPhase: $('ssPhase'),
  ssBar: $('ssBar'),
  ssCount: $('ssCount'),
  ssAcc: $('ssAcc'),
  ssStreak: $('ssStreak'),
  levelCard: $('levelCard'),
  lcMode: $('lcMode'),
  lcNum: $('lcNum'),
  lcMax: $('lcMax'),
  kcN: $('kcN'),
  kcQ: $('kcQ'),
  kcT: $('kcT'),
  snList: $('snList'),
  btnSettings: $('btnSettings'),
  tbIcon: $('tbIcon'),
  tbTitle: $('tbTitle'),
  tbSub: $('tbSub'),
  roundRail: $('roundRail'),
  pillAcc: $('pillAcc'),
  pillStreak: $('pillStreak'),
  btnTheme: $('btnTheme'),
  viewTrain: $('viewTrain'),
  viewStats: $('viewStats'),
  viewLevels: $('viewLevels'),
  stateIdle: $('stateIdle'),
  statePlay: $('statePlay'),
  stateResult: $('stateResult'),
  idleLv: $('idleLv'),
  idleQ: $('idleQ'),
  idleN: $('idleN'),
  idleT: $('idleT'),
  idleDur: $('idleDur'),
  btnStart: $('btnStart'),
  hudIndex: $('hudIndex'),
  hudPace: $('hudPace'),
  hudSec: $('hudSec'),
  timebar: $('timebar'),
  timeFill: $('timeFill'),
  promptCard: $('promptCard'),
  stemLead: $('stemLead'),
  facts: $('facts'),
  ask: $('ask'),
  note: $('note'),
  options: $('options'),
  feedback: $('feedback'),
  fbVerdict: $('fbVerdict'),
  fbDetail: $('fbDetail'),
  fbChain: $('fbChain'),
  pauseVeil: $('pauseVeil'),
  playFootRight: $('playFootRight'),
  resultDonut: $('resultDonut'),
  donutBar: $('donutBar'),
  resultPct: $('resultPct'),
  resultKicker: $('resultKicker'),
  resultTitle: $('resultTitle'),
  resultSub: $('resultSub'),
  rsCorrect: $('rsCorrect'),
  rsAvg: $('rsAvg'),
  rsNode: $('rsNode'),
  rsTimeout: $('rsTimeout'),
  levelMove: $('levelMove'),
  resultNote: $('resultNote'),
  btnAgain: $('btnAgain'),
  btnToStats: $('btnToStats'),
  metricGrid: $('metricGrid'),
  chartLevel: $('chartLevel'),
  chartTime: $('chartTime'),
  chartRadar: $('chartRadar'),
  dimTable: $('dimTable'),
  radarLegend: $('radarLegend'),
  btnExport: $('btnExport'),
  btnReset: $('btnReset'),
  btnBackTrain: $('btnBackTrain'),
  lvNum: $('lvNum'),
  lvMax: $('lvMax'),
  lvDesc: $('lvDesc'),
  modeSeg: $('modeSeg'),
  modeTip: $('modeTip'),
  knobGrid: $('knobGrid'),
  ladderScroll: $('ladderScroll'),
  scrim: $('scrim'),
  sheet: $('sheet'),
  btnSheetClose: $('btnSheetClose'),
  themeGrid: $('themeGrid'),
  swPolish: $('swPolish'),
  polishStatus: $('polishStatus'),
  btnExport2: $('btnExport2'),
  btnReset2: $('btnReset2'),
  toast: $('toast'),
};

/* ============================ 题库池 ============================ */

const pool = new PuzzlePool({
  target: 6,
  concurrent: 2,
  useApi: state.polish,
  level: state.level,
  onUpdate() {
    updatePolishStatus();
  },
});

/* ============================ 小工具 ============================ */

const pct = (v) => `${Math.round(v * 100)}%`;

function fmtKnob(knob, value) {
  if (knob === 'T') return `${Number(value).toFixed(2)} 秒`;
  if (knob === 'Q') return `${value} 题`;
  return `${value} 个`;
}

function fmtDuration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} 秒`;
  return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}

function median(arr) {
  if (!arr.length) return 0;
  const a = arr.slice().sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

let toastTimer = 0;
function showToast(text) {
  dom.toast.textContent = text;
  dom.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.remove('show'), 1800);
}

function isRoundActive() {
  return state.phase === 'play' || state.phase === 'feedback';
}

/** 把句子里的节点代号单独包一层，方便一眼扫到 */
function fillNames(el, text, names) {
  el.textContent = '';
  if (!text) return;
  const list = (names || []).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!list.length) {
    el.appendChild(document.createTextNode(text));
    return;
  }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(list.map(esc).join('|'), 'g');
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
    const span = document.createElement('span');
    span.className = 'nm';
    span.textContent = m[0];
    el.appendChild(span);
    last = m.index + m[0].length;
  }
  if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
}

/* ============================ 主题 ============================ */

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  if (state.theme !== 'night') state.lastLight = state.theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  const t = THEMES.find((x) => x.key === state.theme) || THEMES[0];
  if (meta) meta.setAttribute('content', t.bg);
  renderThemeGrid();
}

function renderThemeGrid() {
  if (!dom.themeGrid) return;
  dom.themeGrid.innerHTML = '';
  for (const t of THEMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `theme-btn${t.key === state.theme ? ' on' : ''}`;
    btn.dataset.theme = t.key;
    btn.innerHTML = `<span class="theme-swatch" style="background:${t.bg};--sw-dot:${t.dot}"></span><span>${t.name}</span>`;
    btn.addEventListener('click', () => {
      state.theme = t.key;
      applyTheme();
      saveState({ theme: state.theme });
    });
    dom.themeGrid.appendChild(btn);
  }
}

/* ============================ 等级 / 界面同步 ============================ */

function updateLevelUI() {
  const p = levelProfile(state.level);
  dom.lcNum.textContent = String(p.level);
  dom.lcMax.textContent = String(MAX_LEVEL);
  dom.lcMode.textContent = state.mode === 'auto' ? '自动' : '锁定';
  dom.kcN.textContent = String(p.N);
  dom.kcQ.textContent = String(p.Q);
  dom.kcT.textContent = p.T.toFixed(1);
  dom.navLevel.textContent = `Lv ${p.level}`;
  dom.lvNum.textContent = String(p.level);
  dom.lvMax.textContent = String(MAX_LEVEL);
  dom.lvDesc.textContent = `节点 ${p.N} · 每轮 ${p.Q} 题 · 单节点 ${p.T.toFixed(2)} 秒`;

  dom.idleLv.textContent = String(p.level);
  dom.idleQ.textContent = String(p.Q);
  dom.idleN.textContent = String(p.N);
  dom.idleT.innerHTML = `${p.T.toFixed(2)}<small>s</small>`;
  dom.idleDur.innerHTML = `${(p.totalSeconds / 60).toFixed(1)}<small>分</small>`;
  dom.playFootRight.textContent = `本轮固定 Lv ${p.level}`;
  renderSideNext();
}

/** 侧栏「接下来三级」：下一级会动哪个旋钮、动到多少 */
function renderSideNext() {
  if (!dom.snList) return;
  const rows = [];
  for (let lv = state.level + 1; lv <= MAX_LEVEL && rows.length < 3; lv++) {
    const row = LEVELS[lv - 1];
    if (row.changed) rows.push(row);
  }
  if (!rows.length) {
    dom.snList.innerHTML = '<div class="sn-row max">已到封顶 · 三个旋钮都到上限</div>';
    return;
  }
  const short = { N: '节点', Q: '题数', T: '节拍' };
  dom.snList.innerHTML = rows
    .map((row) => {
      const k = row.changed;
      const val = k === 'T' ? `${Number(row.to).toFixed(2)}s` : k === 'Q' ? `${row.to} 题` : `${row.to} 个`;
      return `<div class="sn-row"><i class="${k.toLowerCase()}"></i><span class="sn-lv">Lv ${row.level}</span><span class="sn-lab">${short[k]}</span><b>${val}</b></div>`;
    })
    .join('');
}

function syncModeUI() {
  const auto = state.mode === 'auto';
  [...dom.modeSeg.children].forEach((b) => b.classList.toggle('on', b.dataset.mode === (auto ? 'auto' : 'lock')));
  dom.lcMode.textContent = auto ? '自动' : '锁定';
  dom.modeTip.textContent = auto
    ? '轮末按正确率和节拍最多调一级。'
    : '锁在当前等级，答对答错都不动。';
}

function updateNavFlag() {
  if (state.phase === 'idle') dom.navFlag.textContent = '待开始';
  else if (state.phase === 'result') dom.navFlag.textContent = '已结束';
  else dom.navFlag.textContent = `${Math.min(state.round.index + 1, state.round.q)}/${state.round.q}`;
}

function updatePills() {
  const r = state.round;
  const accSpan = dom.pillAcc.querySelector('span');
  const streakSpan = dom.pillStreak.querySelector('span');
  if (!r || state.phase === 'idle') {
    accSpan.textContent = '本轮 —';
    streakSpan.textContent = '连对 0';
    dom.pillAcc.className = 'pill';
    dom.pillStreak.className = 'pill';
    return;
  }
  const answered = r.answers.length;
  const acc = answered ? r.correct / answered : 0;
  const label = state.phase === 'result' ? '上轮' : '本轮';
  accSpan.textContent = answered ? `${label} ${pct(acc)}` : '本轮 —';
  dom.pillAcc.className = `pill${answered ? (acc >= 0.8 ? ' ok' : acc <= 0.5 ? ' bad' : '') : ''}`;
  streakSpan.textContent = `连对 ${r.streak}`;
  dom.pillStreak.className = `pill${r.streak >= 3 ? ' ok' : ''}`;
}

function updateSession() {
  const r = state.round;
  if (!r || state.phase === 'idle') {
    dom.ssPhase.textContent = '未开始';
    dom.ssBar.style.width = '0%';
    dom.ssCount.textContent = '—';
    dom.ssAcc.textContent = '—';
    dom.ssStreak.textContent = '0';
    return;
  }
  const answered = r.answers.length;
  const acc = answered ? r.correct / answered : 0;
  if (state.phase === 'result') dom.ssPhase.textContent = '已结束';
  else dom.ssPhase.textContent = `第 ${Math.min(r.index + 1, r.q)} / ${r.q} 题`;
  dom.ssBar.style.width = `${(answered / r.q) * 100}%`;
  dom.ssCount.textContent = `${answered}/${r.q}`;
  dom.ssAcc.textContent = answered ? pct(acc) : '—';
  dom.ssStreak.textContent = String(r.streak);
}

function clearRail(labelHtml) {
  dom.roundRail.innerHTML = '';
  if (labelHtml) {
    const span = document.createElement('span');
    span.className = 'rail-label';
    span.innerHTML = labelHtml;
    dom.roundRail.appendChild(span);
  }
}

function updateRail() {
  const r = state.round;
  if (!r) {
    clearRail(`<b>Lv ${state.level}</b> · ${levelProfile(state.level).N} 节点 · ${levelProfile(state.level).Q} 题/轮`);
    return;
  }
  dom.roundRail.innerHTML = '';
  const answered = r.answers.length;
  for (let i = 0; i < r.q; i++) {
    const bar = document.createElement('i');
    if (i < answered) bar.className = 'done';
    else if (i === answered && state.phase === 'play') bar.className = 'cur';
    dom.roundRail.appendChild(bar);
  }
  const label = document.createElement('span');
  label.className = 'rail-label';
  label.textContent = `${Math.min(answered + (state.phase === 'play' ? 1 : 0), r.q)} / ${r.q}`;
  dom.roundRail.appendChild(label);
}

function updateTopbar() {
  dom.tbIcon.innerHTML = VIEW_ICONS[state.view] || VIEW_ICONS.train;
  const p = levelProfile(state.level);

  if (state.view === 'train') {
    dom.tbTitle.textContent = '训练';
    if (state.phase === 'play' || state.phase === 'feedback') {
      dom.tbSub.textContent = `本轮固定 Lv ${state.round.level} · ${state.mode === 'auto' ? '自动升降' : '锁定'}`;
      updateRail();
    } else if (state.phase === 'result') {
      dom.tbSub.textContent = `本轮结束 · Lv ${state.level} · ${state.mode === 'auto' ? '自动升降' : '锁定'}`;
      updateRail();
    } else {
      dom.tbSub.textContent = `等待开始 · ${state.mode === 'auto' ? '自动升降' : '锁定 Lv ' + state.level}`;
      clearRail(`<b>Lv ${p.level}</b> · ${p.N} 节点 · ${p.Q} 题/轮`);
    }
  } else if (state.view === 'stats') {
    dom.tbTitle.textContent = '数据';
    const records = loadState().records;
    const total = records.length;
    const ok = records.filter((r) => r.ok).length;
    dom.tbSub.textContent = total ? `累计 ${total} 题 · 正确率 ${pct(ok / total)}` : '还没有训练记录';
    clearRail('每 5 题取一个点');
  } else {
    dom.tbTitle.textContent = '难度';
    dom.tbSub.textContent = `Lv ${p.level} / ${MAX_LEVEL} · 每级只动一个旋钮`;
    clearRail(`节点 <b>${p.N}</b> · 题数 <b>${p.Q}</b> · 节拍 <b>${p.T.toFixed(2)}s</b>`);
  }
  updatePills();
}

/* ============================ 视图切换 ============================ */

function switchView(name, force = false) {
  if (!force && isRoundActive() && name !== 'train') {
    showToast('本轮进行中，答完再切换');
    return;
  }
  if (!['train', 'stats', 'levels'].includes(name)) return;
  state.view = name;

  dom.viewTrain.classList.toggle('hidden', name !== 'train');
  dom.viewStats.classList.toggle('hidden', name !== 'stats');
  dom.viewLevels.classList.toggle('hidden', name !== 'levels');

  document.querySelectorAll('.nav-item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.view === name);
  });

  if (name === 'train') showTrainState();
  if (name === 'stats') renderStats();
  if (name === 'levels') renderLevels();

  dom.scroll.scrollTop = 0;
  updateTopbar();
}

function showTrainState() {
  dom.stateIdle.classList.toggle('hidden', state.phase !== 'idle');
  dom.statePlay.classList.toggle('hidden', !(state.phase === 'play' || state.phase === 'feedback'));
  dom.stateResult.classList.toggle('hidden', state.phase !== 'result');
}

/* ============================ 出题与作答 ============================ */

function makeLocalItem(puzzle) {
  const names = makeNameMap(puzzle.nodes);
  const nameOf = (n) => names[n];
  return {
    puzzle,
    names,
    lines: puzzle.facts.map((f, i) => styleFact(f, nameOf, Math.random, i)),
    question: questionLine(puzzle, nameOf),
    opener: pickOpener(puzzle),
    source: 'local',
    level: puzzle.level,
    budget: puzzle.profile.budgetMs,
  };
}

function buildRoundItems(level, count) {
  const items = [];
  for (let i = 0; i < count; i++) {
    let item = pool.takeExact(level);
    if (!item) item = makeLocalItem(generatePuzzle(level));
    item.budget = item.puzzle.profile.budgetMs || levelProfile(level).budgetMs;
    if (!item.options) {
      item.options = renderOptions(item.puzzle, (n) => item.names[n]);
    }
    items.push(item);
  }
  return items;
}

function startRound() {
  if (isRoundActive()) return;
  clearTimeout(state.answerTimer);
  cancelAnimationFrame(state.raf);

  const profile = levelProfile(state.level);
  pool.setLevel(state.level);
  const items = buildRoundItems(state.level, profile.Q);

  state.round = {
    level: state.level,
    profile,
    q: profile.Q,
    items,
    index: 0,
    answers: [],
    correct: 0,
    timeouts: 0,
    streak: 0,
    startedAt: performance.now(),
  };
  state.phase = 'play';

  showTrainState();
  updateNavFlag();
  updateSession();
  updateTopbar();
  presentQuestion();
}

function presentQuestion() {
  const r = state.round;
  if (!r || r.index >= r.items.length) {
    finishRound();
    return;
  }
  const item = r.items[r.index];
  state.current = item;
  state.phase = 'play';
  state.budget = item.budget;

  renderQuestion(item);
  showTrainState();
  updateNavFlag();
  updateSession();
  updateTopbar();
  startTimer(item.budget);
}

function renderQuestion(item) {
  const puzzle = item.puzzle;
  const nameList = Object.values(item.names || {});

  dom.hudIndex.textContent = `${state.round.index + 1} / ${state.round.q}`;
  dom.hudPace.textContent = `单节点 ${puzzle.profile.T.toFixed(2)}s`;

  dom.stemLead.textContent = item.opener || '';
  dom.facts.innerHTML = '';
  dom.facts.classList.toggle('compact', puzzle.facts.length >= 5);
  item.lines.forEach((line, i) => {
    const row = document.createElement('div');
    row.className = 'fact';
    const idx = document.createElement('span');
    idx.className = 'idx';
    idx.textContent = String(i + 1);
    const txt = document.createElement('span');
    fillNames(txt, line, nameList);
    row.append(idx, txt);
    dom.facts.appendChild(row);
  });

  fillNames(dom.ask, item.question, nameList);
  dom.note.textContent = puzzle.note || '';

  dom.options.innerHTML = '';
  item.options.forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.className = 'option';
    btn.type = 'button';
    const key = document.createElement('span');
    key.className = 'key';
    key.textContent = String(i + 1);
    const txt = document.createElement('span');
    txt.className = 'txt';
    fillNames(txt, opt.text, nameList);
    btn.append(key, txt);
    btn.addEventListener('click', () => answer(i));
    dom.options.appendChild(btn);
  });

  dom.promptCard.classList.remove('good', 'bad');
  dom.feedback.className = 'feedback';
  dom.fbVerdict.textContent = '';
  dom.fbDetail.textContent = '';
  dom.fbChain.textContent = '';
  dom.playFootRight.textContent = `本轮固定 Lv ${state.round.level}`;
  dom.timebar.classList.remove('warn');
  state.paused = false;
  state.pausedRemain = 0;
  dom.statePlay.classList.remove('paused');
}

/* ============================ 计时 ============================ */

function startTimer(budget) {
  cancelAnimationFrame(state.raf);
  state.budget = budget;
  state.questionStart = performance.now();
  state.paused = false;
  state.pausedRemain = 0;
  dom.timebar.classList.remove('warn');
  dom.statePlay.classList.remove('paused');
  updateTimer(budget, budget);
  runTimer();
}

function runTimer() {
  cancelAnimationFrame(state.raf);
  const tick = () => {
    if (state.phase !== 'play' || state.paused) return;
    const remain = state.budget - (performance.now() - state.questionStart);
    updateTimer(Math.max(0, remain), state.budget);
    if (remain <= 0) {
      onTimeout();
      return;
    }
    state.raf = requestAnimationFrame(tick);
  };
  state.raf = requestAnimationFrame(tick);
}

/** 空格暂停：冻结倒计时，继续时把停表那段时间补回去 */
function setPaused(on) {
  if (state.view !== 'train' || state.phase !== 'play' || !state.round) return;
  if (Boolean(on) === state.paused) return;
  if (on) {
    state.pausedRemain = Math.max(0, state.budget - (performance.now() - state.questionStart));
    state.paused = true;
    cancelAnimationFrame(state.raf);
    updateTimer(state.pausedRemain, state.budget);
    dom.statePlay.classList.add('paused');
  } else {
    state.paused = false;
    state.questionStart = performance.now() - (state.budget - state.pausedRemain);
    dom.statePlay.classList.remove('paused');
    runTimer();
  }
}

/** 反馈阶段空格：冻结「自动跳下一题」的等待，方便细看解析；再按一次继续倒计时 */
function setFeedbackPaused(on) {
  if (state.view !== 'train' || state.phase !== 'feedback' || !state.round) return;
  if (Boolean(on) === state.fbPaused) return;
  if (on) {
    const now = performance.now();
    state.fbRemain = Math.max(0, (state.fbDeadline || now) - now);
    clearTimeout(state.answerTimer);
    state.fbPaused = true;
    dom.statePlay.classList.add('paused');
  } else {
    state.fbPaused = false;
    state.fbDeadline = performance.now() + state.fbRemain;
    state.answerTimer = setTimeout(nextQuestion, state.fbRemain);
    dom.statePlay.classList.remove('paused');
  }
}

function updateTimer(remain, budget) {
  const ratio = budget > 0 ? clamp(remain / budget, 0, 1) : 0;
  dom.timeFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
  dom.hudSec.textContent = (remain / 1000).toFixed(1);
  dom.timebar.classList.toggle('warn', ratio < 0.3);
}

function onTimeout() {
  finishQuestion(-1, state.budget, true);
}

function answer(index) {
  if (state.phase !== 'play' || state.paused) return;
  const ms = Math.max(0, performance.now() - state.questionStart);
  finishQuestion(index, ms, false);
}

function finishQuestion(chosen, ms, timedOut) {
  if (state.phase !== 'play') return;
  state.phase = 'feedback';
  state.paused = false;
  dom.statePlay.classList.remove('paused');
  cancelAnimationFrame(state.raf);

  const r = state.round;
  const item = state.current;
  const opts = item.options;
  const answerIdx = opts.findIndex((o) => o.correct);
  const correct = !timedOut && chosen === answerIdx;

  [...dom.options.children].forEach((btn, i) => {
    btn.disabled = true;
    if (i === answerIdx) btn.classList.add('correct');
    else if (!timedOut && i === chosen) btn.classList.add('wrong');
    else btn.classList.add('dim');
  });
  dom.promptCard.classList.add(correct ? 'good' : 'bad');

  dom.feedback.className = `feedback ${correct ? 'good' : 'bad'}`;
  dom.fbVerdict.textContent = timedOut ? '时间到' : correct ? '判断正确' : '判断错误';
  dom.fbDetail.textContent = correct
    ? `用时 ${(ms / 1000).toFixed(1)} 秒`
    : `正确答案：${opts[answerIdx].text}`;

  if (item.puzzle.mode === 'A') {
    const { a, b } = item.puzzle.question;
    const ans = item.puzzle.answer;
    if (ans === 'unknown') {
      dom.fbChain.textContent = '推理链不连通，两者关系无法确定';
    } else {
      const path =
        ans === 'gt'
          ? chainPath(item.puzzle.facts, b, a, item.puzzle.primaryKey)
          : chainPath(item.puzzle.facts, a, b, item.puzzle.primaryKey);
      const sep = ans === 'eq' ? '＝' : '→';
      dom.fbChain.innerHTML = path
        .map((n, i) => `${i ? `<span class="chain-arrow">${sep}</span>` : ''}<span class="chain-node">${item.names[n]}</span>`)
        .join('');
    }
  } else {
    dom.fbChain.textContent = '';
  }

  r.answers.push({
    ms: Math.round(ms),
    budget: item.budget,
    ratio: timedOut ? 1 : clamp(ms / item.budget, 0, 1),
    ok: correct,
    timeout: timedOut,
  });
  if (correct) {
    r.correct += 1;
    r.streak += 1;
  } else {
    r.streak = 0;
  }
  if (timedOut) r.timeouts += 1;

  addRecord({
    t: Date.now(),
    lv: r.level,
    n: item.puzzle.profile.N,
    q: r.q,
    primary: item.puzzle.primaryKey,
    mode: item.puzzle.mode,
    ok: correct,
    ms: Math.round(ms),
    budget: item.budget,
    timeout: timedOut,
  });

  updateNavFlag();
  updateSession();
  updateRail();
  updateTopbar();

  clearTimeout(state.answerTimer);
  const fbDelay = correct ? 1050 : timedOut ? 2300 : 2200;
  state.fbPaused = false;
  state.fbDeadline = performance.now() + fbDelay;
  state.answerTimer = setTimeout(nextQuestion, fbDelay);
}

function nextQuestion() {
  clearTimeout(state.answerTimer);
  const r = state.round;
  if (!r) return;
  r.index += 1;
  if (r.index >= r.items.length) {
    finishRound();
    return;
  }
  presentQuestion();
}

/* ============================ 结算 ============================ */

function decideLevel(acc, ratio, timeouts) {
  if (state.mode !== 'auto') return { delta: 0, reason: 'lock' };
  // 封顶只挡住「继续升」，表现差仍然要能降下来
  if (acc <= 0.5 || timeouts >= 2) {
    if (state.level <= 1) return { delta: 0, reason: 'floor' };
    return { delta: -1, reason: 'down' };
  }
  if (state.level >= MAX_LEVEL) return { delta: 0, reason: 'max' };
  if (acc >= 0.8 && ratio <= 0.75 && timeouts === 0) return { delta: 1, reason: 'up' };
  return { delta: 0, reason: 'hold' };
}

function finishRound() {
  const r = state.round;
  if (!r) return;
  state.phase = 'result';
  cancelAnimationFrame(state.raf);
  clearTimeout(state.answerTimer);

  const q = r.answers.length;
  const acc = q ? r.correct / q : 0;
  const totalMs = r.answers.reduce((s, a) => s + a.ms, 0);
  const med = median(r.answers.map((a) => a.ratio));
  const beforeLevel = state.level;
  const beforeProfile = levelProfile(beforeLevel);
  const decision = decideLevel(acc, med, r.timeouts);

  if (decision.delta !== 0) {
    state.level = clamp(beforeLevel + decision.delta, 1, MAX_LEVEL);
    if (state.level > state.best) state.best = state.level;
    saveState({ level: state.level, best: state.best });
    pool.setLevel(state.level);
    updateLevelUI();
    syncModeUI();
  } else if (beforeLevel > state.best) {
    state.best = beforeLevel;
    saveState({ best: state.best });
  }

  const afterProfile = levelProfile(state.level);

  renderResult({ r, q, acc, totalMs, med, beforeLevel, beforeProfile, afterProfile, decision });

  state.phase = 'result';
  showTrainState();
  updateLevelUI();
  updateSession();
  updateNavFlag();
  updateTopbar();

  clearRail(
    `${state.level === beforeLevel ? `Lv ${state.level}` : `Lv ${beforeLevel} → ${state.level}`} · ${
      decision.delta > 0 ? '升一级' : decision.delta < 0 ? '降一级' : '保持'
    }`
  );
}

function renderResult({ r, q, acc, totalMs, med, beforeLevel, beforeProfile, afterProfile, decision }) {
  const pctNum = Math.round(acc * 100);
  dom.resultPct.textContent = String(pctNum);
  const C = 326.73;
  dom.donutBar.style.transition = 'none';
  dom.donutBar.style.strokeDashoffset = String(C);
  requestAnimationFrame(() => {
    dom.donutBar.style.transition = '';
    dom.donutBar.style.strokeDashoffset = String(C * (1 - acc));
  });

  dom.resultKicker.textContent =
    decision.delta > 0 ? 'LEVEL UP' : decision.delta < 0 ? 'LEVEL DOWN' : acc >= 0.8 ? 'ROUND CLEAR' : 'ROUND DONE';
  dom.resultTitle.textContent =
    decision.delta > 0 ? '这一轮达标了' : decision.delta < 0 ? '节奏收一收' : acc >= 0.9 ? '这一轮很稳' : '这一轮打完了';
  dom.resultSub.textContent = `${q} 题 · 用时 ${fmtDuration(totalMs)} · 中位用时是限时的 ${Math.round(med * 100)}%`;

  dom.rsCorrect.textContent = `${r.correct} / ${q}`;
  dom.rsAvg.textContent = q ? `${(totalMs / q / 1000).toFixed(1)}s` : '0.0s';
  const nodeSec = q ? totalMs / q / Math.max(1, r.profile.N) / 1000 : 0;
  dom.rsNode.textContent = `${nodeSec.toFixed(1)}s`;
  dom.rsTimeout.textContent = String(r.timeouts);

  dom.levelMove.className = `level-move ${
    decision.delta > 0 ? 'up' : decision.delta < 0 ? 'down' : 'hold'
  }`;

  const accText = pct(acc);
  const ratioText = med.toFixed(2);

  if (decision.reason === 'lock') {
    dom.levelMove.innerHTML = `<span class="lm-badge">锁定</span><div><b>Lv ${beforeLevel} · 本轮不调级</b><p>锁定模式只练当前等级；到「难度」页可以切回自动升降。</p></div>`;
  } else if (decision.reason === 'max') {
    dom.levelMove.innerHTML = `<span class="lm-badge">封顶</span><div><b>Lv ${MAX_LEVEL} · 已到最高级</b><p>三个旋钮都到上限：7 节点、每轮 15 题、单节点 2.8 秒。</p></div>`;
  } else if (decision.delta > 0) {
    const ch = changeInto(afterProfile.level);
    dom.levelMove.innerHTML = `<span class="lm-badge">+1</span><div><b>Lv ${beforeLevel} → ${afterProfile.level}</b><p>这一级只提高「${ch ? ch.label : KNOB_LABEL.N}」${
      ch ? `：${fmtKnob(ch.knob, ch.from)} → ${fmtKnob(ch.knob, ch.to)}` : ''
    }。正确率 ${accText}，节拍 ${ratioText}。</p></div>`;
  } else if (decision.delta < 0) {
    const ch = changeInto(beforeLevel);
    const why = r.timeouts >= 2 ? '超时次数过多' : '正确率不足 50%';
    dom.levelMove.innerHTML = `<span class="lm-badge">−1</span><div><b>Lv ${beforeLevel} → ${afterProfile.level}</b><p>回退一级，取消「${
      ch ? ch.label : '上一级'
    }」的那次提高。原因：${why}。</p></div>`;
  } else if (decision.reason === 'floor') {
    dom.levelMove.innerHTML = `<span class="lm-badge">最低</span><div><b>Lv 1 · 已经是最低等级</b><p>本轮正确率 ${accText}，节拍 ${ratioText}。下一轮继续从这里开始。</p></div>`;
  } else {
    dom.levelMove.innerHTML = `<span class="lm-badge">保持</span><div><b>Lv ${beforeLevel} · 本轮不调级</b><p>升级要同时满足：正确率 ≥ 80%，且平均用时 ≤ 限时的 75%。本轮 ${accText} / ${ratioText}。</p></div>`;
  }

  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const todayMs = loadState()
    .records.filter((rec) => rec.t >= dayStart.getTime())
    .reduce((s, rec) => s + (rec.ms || 0), 0);
  const todayMin = todayMs / 60000;
  const fatigueTip =
    todayMin >= 20
      ? `<br><span style="color:var(--warn, #c2606a)">今日已累计 ${todayMin.toFixed(0)} 分钟，建议适可而止，避免认知过载。</span>`
      : todayMin >= 15
      ? `<br>今日已累计 ${todayMin.toFixed(1)} 分钟（建议单日不超过 20 分钟）。`
      : '';

  dom.resultNote.innerHTML = `下一轮 <b>${afterProfile.Q} 题</b> · <b>${afterProfile.N} 节点</b> · 单节点 <b>${afterProfile.T.toFixed(
    2
  )} 秒</b> · 预计 ${(afterProfile.totalSeconds / 60).toFixed(1)} 分钟${fatigueTip}`;
}

/* ============================ 数据页 ============================ */

function renderStats() {
  const records = loadState().records;
  const total = records.length;
  const ok = records.filter((r) => r.ok).length;
  const acc = total ? ok / total : 0;
  const nodeTimes = records.map((r) => r.ms / 1000 / Math.max(1, r.n || 1));
  const avgNode = nodeTimes.length ? nodeTimes.reduce((s, v) => s + v, 0) / nodeTimes.length : 0;

  const metrics = [
    { label: '总题数', value: String(total), unit: '题' },
    { label: '整体正确率', value: total ? String(Math.round(acc * 100)) : '—', unit: total ? '%' : '' },
    { label: '单节点用时', value: total ? avgNode.toFixed(1) : '—', unit: total ? 's' : '' },
    { label: '最高等级', value: String(loadState().best), unit: '级' },
  ];
  dom.metricGrid.innerHTML = '';
  for (const m of metrics) {
    const box = document.createElement('div');
    box.className = 'stat-metric';
    box.innerHTML = `<div class="sm-label">${m.label}</div><div class="sm-value">${m.value}<small>${m.unit}</small></div>`;
    dom.metricGrid.appendChild(box);
  }

  // 等级轨迹
  const levelSeries = [];
  for (let i = 0; i < records.length; i += 5) {
    const chunk = records.slice(i, i + 5);
    levelSeries.push(chunk.reduce((s, r) => s + r.lv, 0) / chunk.length);
  }
  const lvValues = levelSeries.length ? levelSeries : [state.level];
  const lvLo = Math.max(0, Math.floor(Math.min(...lvValues)) - 1);
  const lvStep = Math.max(1, Math.ceil((Math.ceil(Math.max(...lvValues, state.level)) + 1 - lvLo) / 4));
  renderLine(dom.chartLevel, {
    values: levelSeries,
    color: 'var(--accent)',
    unit: '',
    minY: lvLo,
    maxY: lvLo + lvStep * 4,
    decimals: 0,
  });

  // 单节点用时
  const timeSeries = [];
  for (let i = 0; i < nodeTimes.length; i += 5) {
    const chunk = nodeTimes.slice(i, i + 5);
    timeSeries.push(chunk.reduce((s, v) => s + v, 0) / chunk.length);
  }
  renderLine(dom.chartTime, {
    values: timeSeries,
    color: 'var(--k-q)',
    unit: 's',
    decimals: 1,
  });

  // 雷达 + 明细
  const dims = DIMENSION_KEYS.map((key) => {
    const list = records.filter((r) => r.primary === key);
    const n = list.length;
    const okN = list.filter((r) => r.ok).length;
    const dimAcc = n ? okN / n : 0;
    const dimMs = n ? list.reduce((s, r) => s + r.ms / Math.max(1, r.n || 1), 0) / n : 0;
    const ratio = n ? list.reduce((s, r) => s + r.ms / Math.max(1, r.budget), 0) / n : 1;
    const speed = n ? clamp(1.15 - ratio, 0.03, 1) : 0;
    return { key, label: DIMENSIONS[key].label, n, acc: dimAcc, nodeMs: dimMs, speed };
  });

  if (total) {
    renderRadar(
      dom.chartRadar,
      dims.map((d) => ({
        label: d.label,
        primary: d.n ? d.acc : 0,
        secondary: d.n ? d.speed : 0,
      }))
    );
  } else {
    dom.chartRadar.innerHTML = '<div class="empty">做完一轮就有雷达图</div>';
  }
  if (dom.radarLegend) dom.radarLegend.classList.toggle('hidden', !total);

  dom.dimTable.innerHTML = '';
  if (!total) {
    dom.dimTable.innerHTML = '<div class="empty">还没有训练记录</div>';
    return;
  }
  const table = document.createElement('table');
  table.className = 'dim-table';
  table.innerHTML = `<thead><tr><th>维度</th><th>题数</th><th>正确率</th><th>秒/节点</th><th>速度</th></tr></thead>`;
  const tbody = document.createElement('tbody');
  for (const d of dims) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="name">${d.label}</td>
      <td>${d.n}</td>
      <td><div class="bar-wrap"><div class="bar-bg"><div class="bar-fill" style="width:${(d.acc * 100).toFixed(
        1
      )}%"></div></div><div class="bar-txt">${d.n ? Math.round(d.acc * 100) : '—'}%</div></div></td>
      <td>${d.n ? (d.nodeMs / 1000).toFixed(1) + 's' : '—'}</td>
      <td>${d.n ? Math.round(d.speed * 100) : '—'}</td>`;
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  dom.dimTable.appendChild(table);
}

/* ============================ 难度页 ============================ */

function renderLevels() {
  const p = levelProfile(state.level);
  dom.lvNum.textContent = String(p.level);
  dom.lvMax.textContent = String(MAX_LEVEL);
  dom.lvDesc.textContent = `节点 ${p.N} · 每轮 ${p.Q} 题 · 单节点 ${p.T.toFixed(2)} 秒`;
  syncModeUI();
  renderKnobs(p);
  renderLadder();
}

function renderKnobs(p) {
  const defs = [
    {
      key: 'N',
      label: '题目节点数',
      value: p.N,
      unit: '个',
      desc: '题面里出现的对象数量。封顶 7，对应工作记忆 7±2 的上限。',
      count: N_CAP - N_START + 1,
      on: p.N - N_START + 1,
    },
    {
      key: 'Q',
      label: '每轮题数',
      value: p.Q,
      unit: '题',
      desc: '一轮连续作答的题量。封顶 15，控制单轮时长和注意力消耗。',
      count: Q_CAP - Q_START + 1,
      on: p.Q - Q_START + 1,
    },
    {
      key: 'T',
      label: '单节点限时',
      value: p.T.toFixed(2),
      unit: '秒',
      desc: '每增加一个节点，允许的思考时间。按等比压缩，不会突然跳崖。',
      count: 10,
      on: Math.round((1 - (p.T - T_FLOOR) / (T_START - T_FLOOR)) * 10),
    },
  ];

  dom.knobGrid.innerHTML = '';
  for (const d of defs) {
    const next = nextChangeOf(state.level, d.key);
    const isNext = next && next.level === state.level + 1;
    const isChanged = p.changed === d.key;
    const card = document.createElement('div');
    card.className = `knob${isChanged ? ' changed' : ''}${isNext ? ' next' : ''}`;

    const ticks = Array.from({ length: d.count }, (_, i) => `<i class="${i < d.on ? 'on' : ''}"></i>`).join('');
    const nextLine = next
      ? `下次调整 Lv ${next.level} → ${fmtKnob(d.key, next.to)}`
      : '已到上限';

    card.innerHTML = `
      <div class="knob-head"><i class="${d.key.toLowerCase()}"></i>${d.label}</div>
      <div class="knob-val"><b>${d.value}</b><span>${d.unit}</span></div>
      <p class="knob-desc">${d.desc}</p>
      <div class="ticks">${ticks}</div>
      <div class="next-line"><span>${nextLine}</span><b>${isChanged ? '本级 +' : isNext ? '下一级' : ''}</b></div>`;
    dom.knobGrid.appendChild(card);
  }
}

function renderLadder() {
  const wrap = dom.ladderScroll;
  const table = document.createElement('table');
  table.className = 'ladder';
  table.innerHTML = `<thead><tr><th>等级</th><th>节点</th><th>每轮</th><th>单节点</th><th>全题限时</th><th>本级变化</th></tr></thead>`;
  const tbody = document.createElement('tbody');

  for (const row of LEVELS) {
    const tr = document.createElement('tr');
    tr.dataset.level = String(row.level);
    if (row.level === state.level) tr.className = 'current';
    const chg = row.changed
      ? `<span class="chg ${row.changed}"><i></i>${KNOB_LABEL[row.changed]}</span>`
      : '<span class="chg none">起点</span>';
    tr.innerHTML = `<td class="lv">Lv ${row.level}</td><td>${row.N}</td><td>${row.Q}</td><td>${row.T.toFixed(
      2
    )}s</td><td>${(READ_BASE + row.N * row.T).toFixed(1)}s</td><td>${chg}</td>`;
    tr.addEventListener('click', () => jumpToLevel(row.level));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.innerHTML = '';
  wrap.appendChild(table);

  const current = tbody.querySelector('tr.current');
  if (current) {
    const wrapRect = wrap.getBoundingClientRect();
    const rowRect = current.getBoundingClientRect();
    const rowTop = rowRect.top - wrapRect.top + wrap.scrollTop;
    wrap.scrollTop = Math.max(0, rowTop - wrap.clientHeight / 2 + rowRect.height / 2);
  }
}

function jumpToLevel(level) {
  if (isRoundActive()) {
    showToast('本轮进行中，答完再跳级');
    return;
  }
  const lv = clamp(Math.round(level), 1, MAX_LEVEL);
  state.level = lv;
  if (lv > state.best) state.best = lv;
  state.mode = 'lock';
  saveState({ level: lv, best: state.best, mode: 'lock' });
  pool.setLevel(lv);
  updateLevelUI();
  syncModeUI();
  renderLevels();
  updateTopbar();
  updateSession();
  showToast(`已锁定在 Lv ${lv}`);
}

function setMode(mode, quiet = false) {
  if (isRoundActive()) {
    showToast('本轮进行中，答完再改');
    return;
  }
  state.mode = mode === 'lock' ? 'lock' : 'auto';
  saveState({ mode: state.mode });
  syncModeUI();
  updateLevelUI();
  updateTopbar();
  if (state.view === 'levels') renderLevels();
  if (!quiet) showToast(state.mode === 'auto' ? '已切到自动升降' : `已锁定 Lv ${state.level}`);
}

/* ============================ 设置 / 数据操作 ============================ */

function openSheet() {
  state.sheetOpen = true;
  dom.scrim.classList.add('show');
  dom.sheet.classList.add('show');
  dom.sheet.setAttribute('aria-hidden', 'false');
  updatePolishStatus();
}

function closeSheet() {
  state.sheetOpen = false;
  dom.scrim.classList.remove('show');
  dom.sheet.classList.remove('show');
  dom.sheet.setAttribute('aria-hidden', 'true');
}

function updatePolishStatus() {
  if (!dom.polishStatus) return;
  if (state.polish) {
    const ready = pool.readyCount;
    const api = pool.apiCount;
    dom.polishStatus.textContent = `AI 润色 · 缓冲 ${ready} 题，其中已润色 ${api} 题`;
  } else {
    dom.polishStatus.textContent = '本地文案 · 长度可控，计时更准';
  }
  dom.swPolish.setAttribute('aria-checked', String(state.polish));
}

function togglePolish() {
  state.polish = !state.polish;
  saveState({ polish: state.polish });
  pool.setUseApi(state.polish);
  updatePolishStatus();
  showToast(state.polish ? '已开启 AI 润色（后台生成）' : '已关闭 AI 润色');
}

function exportData() {
  const blob = new Blob([exportJson()], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `关系推理记录-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast('已导出 JSON');
}

function resetData() {
  if (!confirm('确定清空全部训练记录？此操作不可撤销。')) return;
  resetAll();
  state.level = 1;
  state.best = 1;
  state.round = null;
  state.phase = 'idle';
  state.current = null;
  cancelAnimationFrame(state.raf);
  clearTimeout(state.answerTimer);
  saveState({ level: 1, best: 1 });
  pool.setLevel(1);
  updateLevelUI();
  updateSession();
  updateTopbar();
  updateNavFlag();
  showTrainState();
  if (state.view === 'stats') renderStats();
  if (state.view === 'levels') renderLevels();
  showToast('记录已清空');
}

/* ============================ 事件 ============================ */

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

dom.levelCard.addEventListener('click', () => switchView('levels'));
dom.btnBackTrain.addEventListener('click', () => switchView('train'));
dom.btnToStats.addEventListener('click', () => switchView('stats'));
dom.btnStart.addEventListener('click', startRound);
dom.btnAgain.addEventListener('click', startRound);

dom.btnTheme.addEventListener('click', () => {
  if (state.theme === 'night') state.theme = state.lastLight || 'paper';
  else state.theme = 'night';
  applyTheme();
  saveState({ theme: state.theme });
  showToast(state.theme === 'night' ? '夜间模式' : `${THEMES.find((t) => t.key === state.theme)?.name || '纸白'}模式`);
});

dom.modeSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mode]');
  if (!btn) return;
  setMode(btn.dataset.mode);
});

dom.btnSettings.addEventListener('click', () => {
  if (isRoundActive()) {
    showToast('本轮进行中，答完再打开设置');
    return;
  }
  openSheet();
});
dom.btnSheetClose.addEventListener('click', closeSheet);
dom.scrim.addEventListener('click', closeSheet);
dom.swPolish.addEventListener('click', togglePolish);
dom.btnExport.addEventListener('click', exportData);
dom.btnExport2.addEventListener('click', exportData);
dom.btnReset.addEventListener('click', resetData);
dom.btnReset2.addEventListener('click', resetData);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.sheetOpen) {
      closeSheet();
      return;
    }
    if (state.view !== 'train') {
      switchView('train');
      return;
    }
  }
  if (state.sheetOpen) return;

  // 做题中按空格暂停 / 继续；反馈阶段按空格冻结自动翻页，方便细看解析
  if (e.code === 'Space' && state.view === 'train' && (state.phase === 'play' || state.phase === 'feedback')) {
    e.preventDefault();
    if (state.phase === 'play') setPaused(!state.paused);
    else setFeedbackPaused(!state.fbPaused);
    return;
  }

  const tag = document.activeElement && document.activeElement.tagName;
  const focusedButton = tag === 'BUTTON' || tag === 'INPUT';

  if (!focusedButton && (e.code === 'Space' || e.key === 'Enter')) {
    if (state.view === 'train' && (state.phase === 'idle' || state.phase === 'result')) {
      e.preventDefault();
      startRound();
      return;
    }
  }

  if (state.phase === 'play' && state.view === 'train' && !state.sheetOpen) {
    if (e.key >= '1' && e.key <= '4') {
      const idx = Number(e.key) - 1;
      if (state.current && idx < state.current.options.length) {
        e.preventDefault();
        answer(idx);
      }
    }
  }
});

/* ============================ 桌面窗口按钮（Electron 自绘顶栏） ============================ */

function initWindowControls() {
  const desktop = window.rrc;
  if (!desktop) return;
  document.body.classList.add('is-desktop');
  const minBtn = $('wcMin');
  const maxBtn = $('wcMax');
  const closeBtn = $('wcClose');
  if (!minBtn || !maxBtn || !closeBtn) return;
  minBtn.addEventListener('click', () => desktop.minimize());
  maxBtn.addEventListener('click', () => desktop.toggleMax());
  closeBtn.addEventListener('click', () => desktop.close());
  desktop.onMaximizeState((max) => {
    document.body.classList.toggle('win-max', Boolean(max));
    maxBtn.title = max ? '还原' : '最大化';
    maxBtn.setAttribute('aria-label', max ? '还原' : '最大化');
  });
}

window.addEventListener('beforeunload', () => {
  flushState();
  pool.stopped = true;
});

// 窗口被最小化 / 切走时自动暂停，免得回来直接判超时
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.phase === 'play' && !state.paused && state.view === 'train') {
    setPaused(true);
  }
});

/* ============================ 开发预览数据 ============================ */

function seedDemo() {
  const records = [];
  let lv = 4;
  for (let i = 0; i < 120; i++) {
    const p = levelProfile(lv);
    const primary = DIMENSION_KEYS[Math.floor(Math.random() * DIMENSION_KEYS.length)];
    const ok = Math.random() < 0.72;
    const budget = p.budgetMs;
    records.push({
      t: Date.now() - (120 - i) * 34000,
      lv,
      n: p.N,
      q: p.Q,
      primary,
      mode: Math.random() < 0.35 ? 'B' : 'A',
      ok,
      ms: Math.round(budget * (0.45 + Math.random() * 0.65)),
      budget,
      timeout: false,
    });
    lv = clamp(lv + (ok ? (Math.random() < 0.45 ? 1 : 0) : Math.random() < 0.5 ? -1 : 0), 1, 22);
  }
  replaceAll(records, { level: lv, best: Math.max(...records.map((r) => r.lv)) });
}

/* ============================ 启动 ============================ */

function boot() {
  const forcedTheme = params.get('theme');
  if (forcedTheme && THEMES.some((t) => t.key === forcedTheme)) state.theme = forcedTheme;
  if (params.get('local') === '1') state.polish = false;

  applyTheme();
  initWindowControls();
  updateLevelUI();
  syncModeUI();
  updateSession();
  updateNavFlag();
  syncSwitchUI();
  updatePolishStatus();

  if (params.get('demo') === '1') {
    seedDemo();
    state.level = clamp(loadState().level || 1, 1, MAX_LEVEL);
    updateLevelUI();
    switchView('stats');
  } else {
    const initial = params.get('view');
    switchView(['stats', 'levels'].includes(initial) ? initial : 'train');
  }

  pool.setLevel(state.level);
  pool.tick();

  if (params.get('play') === '1') startRound();

  // 开发调试：?debug=1 时暴露内部状态，方便自动化验收
  if (params.get('debug') === '1') {
    window.__rrt = { state, decideLevel, levelProfile, pool, startRound };
  }
}

function syncSwitchUI() {
  dom.swPolish.setAttribute('aria-checked', String(state.polish));
}

boot();

