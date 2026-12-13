"use strict";
/* ---------------------------------------------------------------------------
 * 加载遮罩的移除逻辑 —— partials/loader.html 渲染的 #pt-loader。
 *
 * 遮罩 DOM 与样式全部内联在 loader.html(自足,main.css 没到也能显示),
 * 本文件只负责「什么时候让它走」:三个条件全部满足才淡出 ——
 *   1. window `load`(静态资源:图片、脚本、样式全下完);
 *   2. 字体就绪:document.fonts.ready,上限 3s(曾为 1s —— 中速网络下
 *      遮罩提前揭开、字体还在路上,访客先看到系统字再整体跳成像素字;
 *      3s 与下面的 3.5s 硬兜底衔接,揭开即成品);
 *   3. 最短展示 400ms:缓存全命中时遮罩不至于一闪而过。
 * 淡出靠 CSS 过渡(.pt-loader--out → opacity 0),0.35s 后移除 DOM。
 *
 * 兜底(绝不让遮罩困住访客,详见 loader.html 文件头):
 *   - JS 侧 3.5s 强制 hide(本文件);
 *   - 纯 CSS 7s 强制淡出(pt-loader-out 动画,loader.html 内联);
 *   - <noscript> 直接 display:none。
 * 页面没有 #pt-loader(理论上不会)时立即退出。
 * ------------------------------------------------------------------------- */
(function () {
    'use strict';
    var el = document.getElementById('pt-loader');
    if (!el)
        return;
    // 站内跳转(同标签页已见过一次):内联脚本已把遮罩 display:none,
    // 这里直接把节点摘掉,后面的就绪条件都不用等。
    if (document.documentElement.classList.contains('pt-loader-seen')) {
        el.remove();
        return;
    }
    var hidden = false;
    function hide() {
        if (hidden)
            return;
        hidden = true;
        el.classList.add('pt-loader--out');
        // 淡出过渡走完再移除节点(0.35s + 余量)
        setTimeout(function () {
            el.remove();
        }, 500);
    }
    var pageLoaded = document.readyState === 'complete'
        ? Promise.resolve()
        : new Promise(function (ok) {
            window.addEventListener('load', function () {
                ok();
            });
        });
    var fontsReady = document.fonts && document.fonts.ready
        ? Promise.race([
            document.fonts.ready,
            new Promise(function (ok) {
                setTimeout(ok, 3000);
            }),
        ])
        : Promise.resolve();
    var minShown = new Promise(function (ok) {
        setTimeout(ok, 400);
    });
    Promise.all([pageLoaded, fontsReady, minShown]).then(hide, hide);
    // 兜底 1:无论上面的 promise 发生什么,3.5s 后强制放行
    setTimeout(hide, 3500);
})();
