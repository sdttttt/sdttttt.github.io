'use client';

/**
 * 全站打字机（原 /js/typewriter.js 的挂载点）：layout 渲染一次，
 * effect 扫 [data-typewriter] 并接管。DOM 契约不变 —— 各页面仍在
 * 标题上写 data-typewriter，本组件是唯一的执行方。
 */

import { useEffect } from 'react';
import { initTypewriter } from '../browser/typewriter.ts';

export function SiteTypewriter() {
  useEffect(initTypewriter, []);
  return null;
}
