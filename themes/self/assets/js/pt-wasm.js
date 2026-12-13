"use strict";
/* ---------------------------------------------------------------------------
 * 共享运行时层：WASM 加载器 + 三个消费脚本收敛出来的公共工具。
 * 挂在 window.ptWasm 上，由 partials/bg.html（全站）与 home-title.html /
 * particles.html（各自的页）以 defer 引入 —— 文档顺序保证先于所有消费方
 * （page-bg / home-title / particles-wasm）执行。
 *
 * 为什么共享 Module 而不共享 Instance：
 *   wasm 里的引擎是 `static mut ENGINE` 单例。待机屏保和 /particles/ 大画布
 *   可能同时出现在同一页，共用同一个 Instance 会互相覆盖彼此的状态。
 *   所以这里只共享「编译结果」，每个消费方各自 `new WebAssembly.Instance()`：
 *   代码只编译一次，线性内存各自独立。
 *
 * 幂等（2026-12-13）：home-title.html 和 bg.html 会**各自**输出一个
 * pt-wasm.js 的 <script>（首页两个都有），defer 按文档顺序执行，同一个文件
 * 因此会跑两遍 —— 如果已经挂上了 window.ptWasm 就直接保留首次实例。
 * 没有这个保护时，第二遍会重建一个空的 module cache：home-title.js 在第二遍
 * 之前就已经 instance() 过（落在旧 cache 里），而 page-bg 的 prewarm（22s 后）
 * 拿到的是重建后的新 loader —— 同一个 wasm 会被 fetch + 编译两次。
 *
 * 两个必须处理的现实情况：
 *   1. 浏览器可能**根本不支持 WASM**（老浏览器 / 极端裁剪的嵌入式内核）。
 *      这里做显式能力检测并暴露 `supported`，让调用方能在**发起网络请求之前**
 *      就决定降级，而不是等一个 404/编译失败。页面上表现为：直接用真实 PNG。
 *   2. compileStreaming / instantiateStreaming 要求服务器把 .wasm 标成
 *      `application/wasm`，否则会抛错 —— 失败时退回 arrayBuffer + compile。
 *
 * 下半部分的公共工具（2026-12-13 从消费方收敛，此前各有 2–3 份逐字重复）：
 *   coreExports   引擎核心导出白名单（原 page-bg / home-title 各一份）
 *   makeFrame     framebuffer → ImageData 视图（原三个消费方各一份，逐字相同）
 *   prefers       reduce-motion / saveData 探测（原 page-bg / home-title 各一份）
 *   loadImage     单张图片解码（原 page-bg / particles-wasm 各一份）
 *   readJSON      <script type="application/json"> 配置解析（原三处同模式）
 *   asStringArray 配置里 images 字段的数组校验（原两处逐字相同）
 *   fixedLoop     固定步长渲染循环（原 page-bg / home-title 各一份 30Hz 循环）
 * ------------------------------------------------------------------------- */
(function () {
    'use strict';
    // 幂等：同页被第二个 <script> 再次执行时，保留首次实例（cache 不重建）。
    if (window.ptWasm)
        return;
    // 显式能力检测：不能只看 `window.WebAssembly` 存不存在 ——
    // 有些环境对象在但缺 compile / instantiate。
    var supported = typeof window.WebAssembly === 'object' &&
        window.WebAssembly !== null &&
        typeof window.WebAssembly.compile === 'function' &&
        typeof window.WebAssembly.instantiate === 'function';
    var cache = {};
    function fetchBytes(url) {
        return fetch(url).then(function (r) {
            if (!r.ok)
                throw new Error('wasm ' + r.status);
            return r.arrayBuffer();
        });
    }
    function compile(url) {
        if (!supported)
            return Promise.reject(new Error('WebAssembly unsupported'));
        // 包一层 Promise.resolve().then()：把「同步抛错」（例如某个环境没有
        // fetch，或 WebAssembly.compile 本身抛）统一变成 rejection。
        // 这样调用方只需要 .catch，不用担心冒泡成未捕获错误。
        return Promise.resolve().then(function () {
            if (!window.WebAssembly.compileStreaming) {
                return fetchBytes(url).then(function (b) {
                    return window.WebAssembly.compile(b);
                });
            }
            return window.WebAssembly.compileStreaming(fetch(url)).catch(function () {
                // 常见原因：服务器没把 .wasm 标成 application/wasm
                return fetchBytes(url).then(function (b) {
                    return window.WebAssembly.compile(b);
                });
            });
        });
    }
    /** 取（并缓存）编译好的 Module —— 同一 URL 只编译一次 */
    function module(url) {
        if (!cache[url])
            cache[url] = compile(url);
        return cache[url];
    }
    /** 每次调用返回一个**全新的独立 instance**，直接拿到 exports */
    function instance(url) {
        return module(url).then(function (m) {
            return new window.WebAssembly.Instance(m, {}).exports;
        });
    }
    /* ---------------------------------------------- 引擎接口 / framebuffer */
    /** 引擎必须具备的核心导出（动画开关都是可选，不在此列） */
    function coreExports(e) {
        return (typeof e.build === 'function' &&
            typeof e.tick === 'function' &&
            typeof e.settle === 'function' &&
            typeof e.alloc === 'function' &&
            typeof e.fb_ptr === 'function' &&
            typeof e.fb_len === 'function' &&
            typeof e.fb_width === 'function' &&
            typeof e.fb_height === 'function');
    }
    /* 把 wasm framebuffer 包成 ImageData 视图。必须在 build()/resize() 之后
       调用：那两处会重新分配，可能触发 memory.grow —— grow 之后 memory.buffer
       换了一块，旧的视图全部 detach（byteLength 变 0）。 */
    function makeFrame(e) {
        var len = e.fb_len();
        var w = e.fb_width();
        var h = e.fb_height();
        if (!len || !w || !h || len !== w * h * 4)
            return null;
        var view = new Uint8ClampedArray(e.memory.buffer, e.fb_ptr(), len);
        if (view.length !== len)
            return null; // detach 了
        try {
            return new ImageData(view, w, h);
        }
        catch (e) {
            return null;
        }
    }
    /* -------------------------------------------------------- 配置 / 探测 */
    /** 读 <script id="..." type="application/json"> 的配置；缺元素 / 坏 JSON / 非普通对象都给 {} */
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
    /** 配置里的字符串数组（如 images）：非数组一律 [] */
    function asStringArray(v) {
        return Object.prototype.toString.call(v) === '[object Array]' ? v : [];
    }
    /** 用户偏好：reduce-motion 与省流量。两处探测都可能抛（老环境缺 API），各自吞掉。 */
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
    /** 解码一张图片（decoding=async，同源才不会 taint 画布） */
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
    /* ---------------------------------------------------- 固定步长渲染循环 */
    /* 固定步长仿真循环的共享实现（原 page-bg / home-title 各一份，同构）：
       - rAF 只负责攒时间，攒够 stepMs 才 tick 一次 —— 60Hz / 120Hz 屏上单位
         时间内的物理拍数一致；
       - 单帧 dt 上限 250ms、最多补 4 拍 —— 切后台回来不会一次补几十帧；
       - suspended()（可选）为 true 的帧跳过物理、重置累加器，但继续排帧
         （home-title 的「滚出视口 / 屏保盖住」暂停语义）；
       - tick() 返回 false = 引擎报告静止，循环就此停住、不再排帧
         （page-bg 的「落定且无漂浮」语义）；
       - alive() 为 false 时同样停住；start() 也会拒绝（消费方的 active /
         hidden 之类的检查都收进这里）。
       start() / stop() 都幂等；stop() 顺带重置累加器（下次恢复不补帧）。 */
    function fixedLoop(stepMs, o) {
        var raf = 0;
        var lastT = 0;
        var acc = 0;
        function run(now) {
            raf = 0;
            if (!o.alive())
                return;
            if (o.suspended && o.suspended()) {
                // 暂停期间不推进物理；恢复时从零攒时间，不会一次补几十帧。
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
                return; // 引擎报告静止 → 停（不排下一帧）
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
        supported: supported,
        module: module,
        instance: instance,
        coreExports: coreExports,
        makeFrame: makeFrame,
        prefers: prefers,
        loadImage: loadImage,
        readJSON: readJSON,
        asStringArray: asStringArray,
        fixedLoop: fixedLoop,
    };
})();
