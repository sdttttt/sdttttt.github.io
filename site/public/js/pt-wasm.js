"use strict";
/* ---------------------------------------------------------------------------
 * 共享运行时层:公共工具。挂在 window.ptWasm 上,由 partials/bg.html
 * (全站)以 defer 引入 —— 文档顺序保证先于所有消费脚本执行。
 * (历史命名:它原来是 wasm 加载器,2026-12-13 引擎整体移植成纯 TS 后,
 * 加载器退役,只剩从三个消费脚本收敛出来的公共工具。粒子引擎在
 * assets/ts/pt-engine.ts,挂 window.ptEngine。)
 *
 * 幂等:home-title.html 和 bg.html 会**各自**输出一个 pt-wasm.js 的
 * <script>(首页两个都有),defer 按文档顺序执行,同一个文件因此会跑两遍
 * —— 如果已经挂上了 window.ptWasm 就直接保留首次实例。
 *
 * 下半部分的公共工具(2026-12-13 从消费方收敛,此前各有 2–3 份逐字重复):
 *   makeFrame     framebuffer → ImageData 视图(原三个消费方各一份,逐字相同)
 *   prefers       reduce-motion / saveData 探测(原 page-bg / home-title 各一份)
 *   loadImage     单张图片解码(原 page-bg / particles-wasm 各一份)
 *   readJSON      <script type="application/json"> 配置解析(原三处同模式)
 *   asStringArray 配置里 images 字段的数组校验(原两处逐字相同)
 *   fixedLoop     固定步长渲染循环(原 page-bg / home-title 各一份 30Hz 循环)
 * ------------------------------------------------------------------------- */
(function () {
    'use strict';
    // 幂等:同页被第二个 <script> 再次执行时,保留首次实例。
    if (window.ptWasm)
        return;
    /** 读 <script id="..." type="application/json"> 的配置;缺元素 / 坏 JSON / 非普通对象都给 {} */
    function readJSON(el) {
        if (!el)
            return {};
        try {
            var v = JSON.parse(el.textContent || '{}');
            return v && typeof v === 'object' && !Array.isArray(v)
                ? v
                : {};
        }
        catch (e) {
            return {};
        }
    }
    /** 配置里的字符串数组(如 images):非数组一律 [] */
    function asStringArray(v) {
        return Object.prototype.toString.call(v) === '[object Array]' ? v : [];
    }
    /** 用户偏好:reduce-motion 与省流量。两处探测都可能抛(老环境缺 API),各自吞掉。 */
    function prefers() {
        var reduced = false;
        var saveData = false;
        try {
            reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        }
        catch (e) { }
        try {
            saveData = !!(navigator.connection && navigator.connection.saveData);
        }
        catch (e) { }
        return { reduced: reduced, saveData: saveData };
    }
    /** 解码一张图片(decoding=async,同源才不会 taint 画布) */
    function loadImage(src) {
        return new Promise(function (ok, no) {
            var img = new Image();
            img.decoding = 'async';
            img.onload = function () {
                ok(img);
            };
            img.onerror = no;
            img.src = src;
        });
    }
    /* 把引擎 framebuffer 包成 ImageData 视图。必须在 build()/resize() 之后
       调用:那两处会重新分配 fb(引用更换)。TS 引擎的 fb 是 JS 对象,永不
       detach;长度校验只是防御(与 putImageData 的尺寸要求对齐)。 */
    function makeFrame(e) {
        var len = e.fb.length;
        var w = e.fbWidth();
        var h = e.fbHeight();
        if (!len || !w || !h || len !== w * h * 4)
            return null;
        try {
            // 引擎的 fb 由 new Uint8ClampedArray(len) 分配,背后一定是普通
            // ArrayBuffer(不存在 SharedArrayBuffer 路径);断言只为过 ImageData
            // 的类型门(lib.dom 要求 <ArrayBuffer> 泛型)。
            return new ImageData(e.fb, w, h);
        }
        catch (err) {
            return null;
        }
    }
    /* ---------------------------------------------------- 固定步长渲染循环 */
    /* 固定步长仿真循环的共享实现(原 page-bg / home-title 各一份,同构):
       - rAF 只负责攒时间,攒够 stepMs 才 tick 一次 —— 60Hz / 120Hz 屏上单位
         时间内的物理拍数一致;
       - 单帧 dt 上限 250ms、最多补 4 拍 —— 切后台回来不会一次补几十帧;
       - suspended()(可选)为 true 的帧跳过物理、重置累加器,但继续排帧
         (home-title 的「滚出视口 / 屏保盖住」暂停语义);
       - tick() 返回 false = 引擎报告静止,循环就此停住、不再排帧
         (page-bg 的「落定且无漂浮」语义);
       - alive() 为 false 时同样停住;start() 也会拒绝(消费方的 active /
         hidden 之类的检查都收进这里)。
       start() / stop() 都幂等;stop() 顺带重置累加器(下次恢复不补帧)。 */
    function fixedLoop(stepMs, o) {
        var raf = 0;
        var lastT = 0;
        var acc = 0;
        function run(now) {
            raf = 0;
            if (!o.alive())
                return;
            if (o.suspended && o.suspended()) {
                // 暂停期间不推进物理;恢复时从零攒时间,不会一次补几十帧。
                lastT = 0;
                acc = 0;
                raf = requestAnimationFrame(run);
                return;
            }
            if (!lastT)
                lastT = now;
            acc += Math.min(now - lastT, 250);
            lastT = now;
            var ticks = 0;
            var moving = true;
            while (acc >= stepMs && ticks < 4) {
                moving = o.tick();
                acc -= stepMs;
                ticks++;
            }
            if (ticks)
                o.draw();
            if (!moving)
                return; // 引擎报告静止 → 停(不排下一帧)
            raf = requestAnimationFrame(run);
        }
        return {
            start: function () {
                if (raf || !o.alive())
                    return;
                lastT = 0;
                acc = 0;
                raf = requestAnimationFrame(run);
            },
            stop: function () {
                if (raf) {
                    cancelAnimationFrame(raf);
                    raf = 0;
                }
                lastT = 0;
                acc = 0;
            },
        };
    }
    window.ptWasm = {
        prefers: prefers,
        loadImage: loadImage,
        readJSON: readJSON,
        asStringArray: asStringArray,
        makeFrame: makeFrame,
        fixedLoop: fixedLoop,
    };
})();
