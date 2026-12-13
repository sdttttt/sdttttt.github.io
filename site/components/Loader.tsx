/**
 * 加载遮罩（loader.html 平移）：body 首元素、样式内联自足（main.css 未到也
 * 可见）、RPG 像素方块 LOADING。/js/loader.js（loader.ts 编译产物）三条件
 * 移除（load + 字体≤3s + 最短 400ms），3.5s JS 兜底 + 7s CSS 动画兜底 +
 * noscript 直接隐藏。sessionStorage 标记让遮罩只在进站时显示：内联同步
 * 脚本给 html 打 pt-loader-seen，CSS display:none 首帧生效。
 */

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

export function Loader() {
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
      <script defer src="/js/loader.js" />
    </>
  );
}
