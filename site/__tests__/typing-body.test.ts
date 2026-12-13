/**
 * site/browser/typing-body.ts 的纯函数测试（DOM 引擎本身靠构建 + 浏览器验收）：
 * - computeOffsets：各段长度 → 全局偏移表
 * - blockDuration：单块时长按字数线性、[350, 2200] 夹住
 */

import { describe, expect, it } from 'vitest';
import { blockDuration, computeOffsets } from '../browser/typing-body.ts';

describe('computeOffsets', () => {
  it('各段长度折成连续的全局偏移', () => {
    expect(computeOffsets([3, 5, 2])).toEqual([
      { start: 0, len: 3 },
      { start: 3, len: 5 },
      { start: 8, len: 2 },
    ]);
  });

  it('空段占位不推进偏移（如空文本节点）', () => {
    expect(computeOffsets([4, 0, 6])).toEqual([
      { start: 0, len: 4 },
      { start: 4, len: 0 },
      { start: 4, len: 6 },
    ]);
  });

  it('空数组 → 空表', () => {
    expect(computeOffsets([])).toEqual([]);
  });
});

describe('blockDuration', () => {
  it('短块不闪：低于下限夹到 350ms', () => {
    expect(blockDuration(0)).toBe(350);
    expect(blockDuration(10)).toBe(350); // 60ms < 350
  });

  it('中块按字数线性（6ms/字）', () => {
    expect(blockDuration(100)).toBe(600);
    expect(blockDuration(300)).toBe(1800);
  });

  it('长块不等太久：高于上限夹到 2200ms', () => {
    expect(blockDuration(1000)).toBe(2200);
    expect(blockDuration(99999)).toBe(2200);
  });
});
