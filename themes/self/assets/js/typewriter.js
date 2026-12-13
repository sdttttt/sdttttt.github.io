"use strict";
/* ---------------------------------------------------------------------------
 * 打字机效果 —— 标题与关键文案([data-typewriter])。
 *
 * 用法:给元素加 data-typewriter;可选 data-typewriter-speed(ms/字,默认
 * 80)。typewriter.js 全站 defer 引入(baseof.html),页面没有标记时本文件
 * 立即退出。
 *
 * 显视契约(2026-12-13 起):标题默认由 CSS 视觉隐藏(custom.css 的
 * `[data-typewriter] { visibility: hidden }`,布局保留、零 CLS),打字机
 * 负责让它出现 —— 脚本执行时**立即**包字接管(元素转可见、字符 span 隐藏、
 * aria-label 写全文),再等字体 + 800ms 开始逐字显形。不存在「先看到完整
 * 标题、又消失重打」的怪象。
 *
 * DOM 里的文字**仍然完整**(SEO / 爬虫快照不受影响);读屏走 aria-label。
 *
 * 降级四重
 *   - 无 JS:<noscript>(baseof)强制标题可见;
 *   - 脚本加载失败:CSS 动画 tw-fallback-show 6s 后强制可见;
 *   - prefers-reduced-motion:不逐字,立即恢复可见、文字原生完整;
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
    if (reduced) {
        // 不打字,但必须把 CSS 藏起来的标题放出来:文字原生完整
        Array.prototype.forEach.call(nodes, function (el) {
            el.style.visibility = 'visible';
        });
        return;
    }
    var active = 0; // 正在打字的目标个数(同屏错开用)
    /** 立即接管:包字 + 元素转可见 + aria-label。脚本执行时同步调用 ——
     *  CSS 里标题默认 visibility:hidden,不接管它就一直藏着。 */
    function prepare(el) {
        var speed = parseInt(el.dataset.typewriterSpeed || '', 10);
        if (!(speed >= 10))
            speed = 80;
        var text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text) {
            // 空标题:直接放行,别让它藏着
            el.style.visibility = 'visible';
            return;
        }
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
        el.style.visibility = 'visible'; // 元素可见;字符 span 仍逐个隐藏
        el.dataset.typewriterSpeed = String(speed);
    }
    /** 逐字显形(prepare 之后的第二段)。 */
    function play(el) {
        var speed = parseInt(el.dataset.typewriterSpeed || '', 10);
        if (!(speed >= 10))
            speed = 80;
        var chars = Array.prototype.slice.call(el.querySelectorAll('.tw-char'));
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
            Array.prototype.forEach.call(nodes, play);
            return;
        }
        var io = new IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i++) {
                var entry = entries[i];
                if (!entry.isIntersecting)
                    continue;
                io.unobserve(entry.target);
                play(entry.target);
            }
        }, { threshold: 0.2 });
        Array.prototype.forEach.call(nodes, function (el) {
            io.observe(el);
        });
    }
    // 接管是同步的(CSS 藏着的标题不能等);逐字显形等两件事:
    // 字体就绪(最长 1.5s,避免打到一半整体换字形)+ 固定 800ms 落位延迟
    // (站内跳转没有加载遮罩,页面瞬间就绪,立刻开打来不及看动画)。
    Array.prototype.forEach.call(nodes, function (el) {
        prepare(el);
    });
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
