'use client';

/**
 * 按序脚本注入（React 19 水合兼容）。
 *
 * 直接在 JSX 里渲染 <script src> 会被 React 19 提升去重，hydration 时兄弟
 * 节点错位（实测 dev 报 mismatch）。这里改成水合完成后按数组顺序 appendChild：
 * `async = false` 清掉强制异步标志，动态脚本按插入顺序执行（规范行为），
 * pt-wasm → pt-engine → 消费方的顺序因此有保证。
 *
 * 站点导航是全页加载（<a>，不用 next/link），每次导航都是新文档，effect
 * 重新跑一遍 —— 与 Hugo 的"每次页面加载脚本从头执行"生命周期一致。
 */

import { useEffect } from 'react';

export function ScriptChain({ srcs }: { srcs: string[] }) {
  useEffect(() => {
    for (const src of srcs) {
      const el = document.createElement('script');
      el.src = src;
      el.async = false; // 清掉 force-async：按插入顺序执行
      document.body.appendChild(el);
    }
  }, [srcs]);
  return null;
}
