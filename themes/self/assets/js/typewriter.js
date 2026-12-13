"use strict";
/* ---------------------------------------------------------------------------
 * 打字机效果 —— 标题与关键文案([data-typewriter])。
 *
 * 用法:给元素加 data-typewriter;可选 data-typewriter-speed(ms/字,默认
 * 80)。typewriter.js 全站 defer 引入(baseof.html),页面没有标记时本文件
 * 立即退出。
 *
 * 渐进增强红线:DOM 里的文字**永远完整**(SEO / 读屏 / 无 JS 不受影响)。
 * JS 启动后才把每个字符包进 span(visibility:hidden)按序显形;容器同时
 * 写 aria-label = 完整原文,读屏读 label,不逐字读 span。
 *
 * 降级
 *   - 无 JS / 脚本失败:纯文本,无光标、无隐藏;
 *   - prefers-reduced-motion:不启动,文字原生完整;
 *   - 字体未就绪:document.fonts.ready(或 1.5s 超时兜底)后才包字,避免
 *     fallback 字体 → 像素字体切换时打字抖动;
 *   - 起跑延迟 800ms(2026-12-13):站内跳转没有加载遮罩,页面瞬间就绪,
 *     立刻开打的话标题还没进入视线动画就结束了;先让页面落位再看动画。
 *   - 视口外:IntersectionObserver 延迟到滚进视口才打;
 *   - 同屏多个目标:按进入视口的先后错开(进行中个数 × 350ms),不全乱打。
 *
 * 光标:"▌" 伪元素,steps(1) 硬切换闪烁(无过渡 = 像素感);打完停 1.6s
 * 由 CSS 移除(.tw-done),页面最终静止。样式在 custom.css 的打字机段。
 * ------------------------------------------------------------------------- */
(function () {
    'use strict';
    var nodes = document.querySelectorAll('[data-typewriter]');
    if (!nodes.length)
        return;
    var reduced = false;
    try {
        reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    catch (e) { }
    if (reduced)
        return;
    var active = 0; // 正在打字的目标个数(同屏错开用)
    function typeOne(el) {
        var speed = parseInt(el.dataset.typewriterSpeed || '', 10);
        if (!(speed >= 10))
            speed = 80;
        var text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text)
            return;
        el.setAttribute('aria-label', text);
        // 逐字包 span;空格保持纯文本节点(span 拆空白没有意义,还破坏换行)
        var frag = document.createDocumentFragment();
        var chars = [];
        for (var i = 0; i < text.length; i++) {
            var ch = text.charAt(i);
            if (ch === ' ') {
                frag.appendChild(document.createTextNode(' '));
                continue;
            }
            var s = document.createElement('span');
            s.className = 'tw-char';
            s.setAttribute('aria-hidden', 'true');
            s.textContent = ch;
            frag.appendChild(s);
            chars.push(s);
        }
        el.textContent = '';
        el.appendChild(frag);
        el.classList.add('tw');
        var startDelay = active * 350;
        active++;
        var shown = 0;
        setTimeout(function tick() {
            if (shown < chars.length) {
                chars[shown].classList.add('tw-char--on');
                shown++;
                setTimeout(tick, speed);
                return;
            }
            active--;
            // 全部显形后光标再闪 1.6s,然后由 .tw-done 移除
            setTimeout(function () {
                el.classList.add('tw-done');
            }, 1600);
        }, startDelay);
    }
    function observeAll() {
        if (!('IntersectionObserver' in window)) {
            // 老浏览器没有 IO:直接全部开打(标题级文字量,一次性成本可忽略)
            Array.prototype.forEach.call(nodes, typeOne);
            return;
        }
        var io = new IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i++) {
                var entry = entries[i];
                if (!entry.isIntersecting)
                    continue;
                io.unobserve(entry.target);
                typeOne(entry.target);
            }
        }, { threshold: 0.2 });
        Array.prototype.forEach.call(nodes, function (el) {
            io.observe(el);
        });
    }
    // 等字体(最长 1.5s):包字是同步重排,在像素字体就位后开始,避免打到
    // 一半整体换字形。之后再固定推迟 800ms —— 站内跳转没有加载遮罩,页面
    // 瞬间就绪,立刻开打的话标题还没进入视线动画就结束了。
    var fontsReady = document.fonts && document.fonts.ready
        ? document.fonts.ready
        : Promise.resolve();
    var capped = new Promise(function (ok) {
        setTimeout(ok, 1500);
    });
    var settled = new Promise(function (ok) {
        setTimeout(ok, 800);
    });
    Promise.all([Promise.race([fontsReady, capped]), settled]).then(function () {
        observeAll();
    }, function () {
        observeAll();
    });
})();
