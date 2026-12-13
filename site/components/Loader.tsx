'use client';

/**
 * 加载遮罩（loader.html 平移）：body 首元素、样式内联自足（main.css 未到也
 * 可见）、RPG 像素方块 LOADING。移除条件与旧 /js/loader.js 相同 —— 三条件
 * 全满足才淡出：window load + 字体就绪（≤3s）+ 最短 400ms；3.5s JS 兜底 +
 * 7s CSS 动画兜底 + noscript 直接隐藏。sessionStorage 标记让遮罩只在进站时
 * 显示：内联同步脚本给 html 打 pt-loader-seen，CSS display:none 首帧生效。
 *
 * 移除逻辑现在就是本组件的 effect（旧 ScriptChain 也是水合后执行，时序等价）。
 * 注意类名是 pt-loader-out（单横线）—— 旧 loader.js 加的是 pt-loader--out，
 * 与这里的 CSS 选择器失配，淡出从未生效过（遮罩 500ms 后瞬间消失）；
 * 2026-12-13 重构时修正。
 */

import { useEffect } from 'react';

const INLINE_STYLE = `
#pt-loader{position:fixed;inset:0;z-index:200;background:var(--bg,#f0eee6);display:flex;align-items:center;justify-content:center;transition:opacity .25s ease}
#pt-loader.pt-loader-out{opacity:0;pointer-events:none}
.pt-loader__blocks{display:flex;gap:6px}
.pt-loader__block{width:12px;height:12px;background:#191919;animation:pt-loader-bounce 1s ease-in-out infinite}
.pt-loader__block:nth-child(2){animation-delay:.15s}
.pt-loader__block:nth-child(3){animation-delay:.3s}
@keyframes pt-loader-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
html.pt-loader-seen #pt-loader{display:none}
@media (prefers-reduced-motion: reduce){.pt-loader__block{animation:none}}
@keyframes pt-loader-css-out{to{opacity:0;visibility:hidden}}
html:not(.pt-loader-js) #pt-loader{animation:pt-loader-css-out .3s ease 7s both}
`;

const INLINE_SCRIPT = `
try {
  if (sessionStorage.getItem('pt-loader-seen')) {
    document.documentElement.classList.add('pt-loader-seen');
  } else {
    sessionStorage.setItem('pt-loader-seen', '1');
  }
} catch (e) {}
`;

/** 三条件移除 #pt-loader。返回 cleanup（StrictMode 双调用安全：
 *  第一遍的兜底定时器被清掉，第二遍重新挂。 */
function removeLoader(): () => void {
  const el = document.getElementById('pt-loader');
  if (!el) return () => {};

  // 站内跳转(同标签页已见过一次):内联脚本已把遮罩 display:none,
  // 这里直接把节点摘掉,后面的就绪条件都不用等。
  if (document.documentElement.classList.contains('pt-loader-seen')) {
    el.remove();
    return () => {};
  }

  let disposed = false;
  let hidden = false;

  function hide(): void {
    if (disposed || hidden) return;
    hidden = true;
    el!.classList.add('pt-loader-out');
    // 淡出过渡走完再移除节点(0.25s + 余量)
    setTimeout(function (): void {
      if (!disposed) el!.remove();
    }, 500);
  }

  const pageLoaded =
    document.readyState === 'complete'
      ? Promise.resolve()
      : new Promise<void>(function (ok): void {
          window.addEventListener('load', function (): void {
            ok();
          });
        });

  const fontsReady =
    document.fonts && document.fonts.ready
      ? Promise.race([
          document.fonts.ready,
          new Promise<void>(function (ok): void {
            setTimeout(ok, 3000);
          }),
        ])
      : Promise.resolve();

  const minShown = new Promise<void>(function (ok): void {
    setTimeout(ok, 400);
  });

  void Promise.all([pageLoaded, fontsReady, minShown]).then(hide, hide);
  // 兜底 1:无论上面的 promise 发生什么,3.5s 后强制放行
  const bail = setTimeout(hide, 3500);

  return function (): void {
    disposed = true;
    clearTimeout(bail);
  };
}

export function Loader() {
  useEffect(removeLoader, []);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: INLINE_STYLE }} />
      <script dangerouslySetInnerHTML={{ __html: INLINE_SCRIPT }} />
      <div id="pt-loader" aria-hidden="true">
        <div className="pt-loader__blocks">
          <span className="pt-loader__block" />
          <span className="pt-loader__block" />
          <span className="pt-loader__block" />
        </div>
      </div>
      <noscript>
        <style>{'#pt-loader{display:none!important}'}</style>
      </noscript>
    </>
  );
}
