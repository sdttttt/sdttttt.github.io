'use client';

/**
 * 全站打字机（原 /js/typewriter.js 的挂载点）：layout 渲染一次，effect 扫
 * [data-typewriter] 并接管。DOM 契约不变 —— 各页面仍在标题上写
 * data-typewriter，本组件是唯一的执行方。
 *
 * 依赖 pathname：SPA 导航（next/link）后新页面的标题是新 DOM 且默认被
 * CSS 藏着，必须重新扫描接管，否则新标题永远不可见。全页加载时代这个
 * 重扫由浏览器整页重载天然完成。
 */

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { initTypewriter } from '../browser/typewriter.ts';

export function SiteTypewriter() {
  const pathname = usePathname();
  useEffect(() => {
    return initTypewriter();
  }, [pathname]);
  return null;
}
