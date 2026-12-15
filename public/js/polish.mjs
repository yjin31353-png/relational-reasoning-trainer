/**
 * 题库缓冲池 + 可选的语言润色调度
 * ------------------------------------------------------------------
 * 题目的逻辑和难度参数全部在本地算死；润色只改句子，不改结构。
 * 不在答题时调 API：后台维持几道题的缓冲，先落地本地版，回来后就地升级。
 */

import { generatePuzzle, questionLine, MAX_LEVEL } from './engine.mjs';
import { makeNameMap, pickOpener, styleFact } from './wording.mjs';

const TARGET = 6;
const CONCURRENT = 2;
const MAX_WAIT_MS = 30000;

function buildLocal(puzzle, rand) {
  const names = makeNameMap(puzzle.nodes);
  const nameOf = (n) => names[n];
  return {
    puzzle,
    names,
    lines: puzzle.facts.map((f, i) => styleFact(f, nameOf, rand, i)),
    question: questionLine(puzzle, nameOf),
    opener: pickOpener(puzzle, rand),
    source: 'local',
    used: false,
    level: puzzle.level,
  };
}

async function requestPolish(item) {
  const { puzzle, names } = item;
  const body = {
    nodes: puzzle.nodes,
    names,
    facts: puzzle.facts.map((f) => ({ a: f.a, b: f.b, rel: f.rel, neg: f.neg, dim: f.dim })),
    lines: item.lines,
    dimension: puzzle.primaryKey,
    mode: puzzle.mode,
    question: puzzle.mode === 'A' ? item.question : '',
    questionNodes: puzzle.mode === 'A' ? [puzzle.question.a, puzzle.question.b] : [],
    level: puzzle.level,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MAX_WAIT_MS);
  try {
    const res = await fetch('/api/polish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.ok) return null;
    return data;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export class PuzzlePool {
  constructor(options = {}) {
    this.target = options.target ?? TARGET;
    this.concurrent = options.concurrent ?? CONCURRENT;
    this.useApi = options.useApi === true;
    this.items = [];
    this.pending = 0;
    this.level = options.level ?? 1;
    this.stopped = false;
    this.scheduling = false;
    this.onUpdate = options.onUpdate || (() => {});
  }

  setUseApi(on) {
    this.useApi = on === true;
    if (this.useApi) this.tick();
  }

  setLevel(level) {
    this.level = level;
    this.prune();
    this.tick();
  }

  /** 只留当前等级的题：一轮里的难度必须完全一致 */
  prune() {
    this.items = this.items.filter((i) => i.level === this.level);
  }

  tick() {
    if (this.stopped || this.scheduling) return;
    this.scheduling = true;
    setTimeout(() => {
      this.scheduling = false;
      this.fill();
    }, 0);
  }

  fill() {
    if (this.stopped) return;
    this.prune();
    let guard = 0;
    while (
      this.items.length + this.pending < this.target &&
      this.pending < this.concurrent &&
      guard++ < this.target + 4
    ) {
      this.spawn();
    }
  }

  async spawn() {
    this.pending++;
    const level = Math.max(1, Math.min(MAX_LEVEL, this.level));
    try {
      const puzzle = generatePuzzle(level, Math.random);
      const item = buildLocal(puzzle, Math.random);
      // 生成过程中等级可能已经变了，过期的题直接丢掉
      if (item.level !== this.level) return;
      this.items.push(item);
      this.onUpdate(this.items.length);

      if (!this.useApi) return;

      const data = await requestPolish(item);
      if (data && !item.used) {
        item.lines = data.lines;
        item.question = data.question;
        item.opener = '';
        item.source = 'api';
      }
    } catch {
      // 单题失败不影响队列
    } finally {
      this.pending--;
      this.tick();
    }
  }

  /** 只取当前等级的题；没有就返回 null，由调用方同步补一道 */
  takeExact(level) {
    const idx = this.items.findIndex((i) => i.level === level);
    if (idx < 0) {
      this.tick();
      return null;
    }
    const item = this.items.splice(idx, 1)[0];
    item.used = true;
    this.tick();
    return item;
  }

  get readyCount() {
    return this.items.length;
  }

  get apiCount() {
    return this.items.filter((i) => i.source === 'api').length;
  }
}
