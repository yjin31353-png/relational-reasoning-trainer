/**
 * 本地文案层 —— 题面的确定性写法
 * 只负责把抽象事实拼成自然中文；字数受控，读题负担不会忽大忽小。
 */

import { DIMENSIONS } from './engine.mjs';

/**
 * 节点代号：顺序大写字母 A、B、C……
 * 最简单、最不容易看错，也是标准逻辑题的写法。
 */
export function makeNameMap(nodes) {
  const map = {};
  nodes.forEach((n, i) => {
    map[n] = String.fromCharCode(65 + (i % 26));
  });
  return map;
}

/** 每个维度一句短开场白，长度控制在 10–14 字 */
const OPENERS = {
  spatial: ['几条方位记录如下。', '场地平面图上留下这些记录。'],
  temporal: ['几条时间记录如下。', '事件的先后顺序留有记录。'],
  magnitude: ['几条大小记录如下。', '量具读数之间留下这些关系。'],
  containment: ['几条归属记录如下。', '收纳层级里有这些记录。'],
  conditional: ['几条因果记录如下。', '事件之间的触发关系如下。'],
};

/** 每个维度几套同义句式，避免本地文案像模板 */
const STYLES = {
  spatial: {
    lt: ['{a} 在 {b} 的左边', '{a} 位于 {b} 左侧', '{a} 比 {b} 更靠左'],
    gt: ['{a} 在 {b} 的右边', '{a} 位于 {b} 右侧', '{a} 比 {b} 更靠右'],
    eq: ['{a} 与 {b} 左右对齐', '{a} 和 {b} 处在同一条竖线上'],
  },
  temporal: {
    lt: ['{a} 早于 {b}', '{a} 比 {b} 先发生', '{a} 排在 {b} 之前'],
    gt: ['{a} 晚于 {b}', '{a} 比 {b} 后发生', '{a} 排在 {b} 之后'],
    eq: ['{a} 与 {b} 同时发生', '{a} 和 {b} 是同一时刻'],
  },
  magnitude: {
    lt: ['{a} 小于 {b}', '{a} 比 {b} 小', '{a} 的数值低于 {b}'],
    gt: ['{a} 大于 {b}', '{a} 比 {b} 大', '{a} 的数值高于 {b}'],
    eq: ['{a} 与 {b} 一样大', '{a} 和 {b} 的数值相同'],
  },
  containment: {
    lt: ['{a} 归属于 {b}', '{a} 属于 {b}', '{a} 被收在 {b} 里面'],
    gt: ['{a} 包含 {b}', '{a} 把 {b} 包在里面'],
    eq: ['{a} 与 {b} 处于同一层级', '{a} 和 {b} 在同一层'],
  },
  conditional: {
    lt: ['{a} 导致 {b}', '{a} 使得 {b} 出现'],
    gt: ['{a} 由 {b} 导致'],
    eq: ['{a} 与 {b} 互为因果'],
  },
};

/** 本地句式渲染：同义轮换 + 否定包裹；offset 用来让同一题内的句式错开 */
export function styleFact(fact, nameOf, rand = Math.random, offset = 0) {
  const dim = STYLES[fact.dim] || STYLES.temporal;
  const list = dim[fact.rel] || dim.lt || ['{a} 与 {b} 有关'];
  const idx = (Math.floor(rand() * list.length) + offset) % list.length;
  const tpl = list[idx];
  const text = tpl.replace(/\{a\}/g, nameOf(fact.a)).replace(/\{b\}/g, nameOf(fact.b));
  if (fact.neg === 1) return `并非「${text}」`;
  if (fact.neg === 2) return `并非「并非「${text}」」`;
  return text;
}

/** 挑一句场景开场白 */
export function pickOpener(puzzle, rand = Math.random) {
  const dim = DIMENSIONS[puzzle.primaryKey];
  const list = OPENERS[dim.key] || OPENERS.temporal;
  return list[Math.floor(rand() * list.length)];
}
