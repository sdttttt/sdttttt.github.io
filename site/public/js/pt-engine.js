"use strict";
/* ---------------------------------------------------------------------------
 * 纯 TS 粒子引擎(2026-12-13 自 wasm/particles 的 Rust 版整体移植)。
 *
 * 职责不变:把「源图 RGBA」变成「每帧渲染好的 RGBA 帧缓冲」。消费方只做两件
 * 事:build() 喂源图;每帧 tick() 后把 fb 交给 ImageData → putImageData。
 * 与 Rust 版的差异只有两点:
 *   - 不再是 wasm 单例:window.ptEngine.create() 每次返回全新实例(屏保与
 *     hero 可以同页共存,状态互不干扰 —— 对应原来「共享 Module、各自 Instance」);
 *   - framebuffer 直接是 JS 的 Uint8ClampedArray(不再有 fb_ptr / memory.grow
 *     detach 一说,消费方每次 build 后重新取 engine.fb 建 ImageData 即可)。
 *
 * 性能要点(继承自 Rust 版)
 *   - 光栅化直接往帧缓冲写字节,没有 Canvas 2D 的「每帧几万次 fillRect」;
 *   - tick() 内零堆分配:粒子状态全部是预先分配的 TypedArray;
 *   - 物理状态用 Float32Array(SoA),热循环里缓存本地引用;
 *   - 整数哈希(xorshift / imul)与 Rust 逐位一致 —— 测试可以直接断言序列值。
 *
 * 与消费方的固定时序(与 Rust 版一致):
 *   build() → (seedOn 须在 build 前)→ jitterOn/sizeJitterOn → settle()/动画开关
 *   → 每帧 tick()。
 * ------------------------------------------------------------------------- */
(function () {
    'use strict';
    const TAU = 6.2831855;
    const MAX_STEP = 24;
    // hash01k 的通道盐:互不相同的质数即可,只要求同一条链路上稳定
    const SALT_JITTER_X = 0;
    const SALT_JITTER_Y = 104729;
    const SALT_SIZE = 31337;
    const SALT_WOBBLE_X1 = 7919;
    const SALT_WOBBLE_X2 = 15485863;
    const SALT_WOBBLE_Y1 = 32452843;
    const SALT_WOBBLE_Y2 = 49979687;
    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }
    /** Bhaskara I 正弦近似(最大绝对误差 ~1.6e-3),够做视觉动效。 */
    function fastSin(x) {
        let t = x / TAU;
        t = t - Math.floor(t);
        let sign = 1;
        if (t > 0.5) {
            t -= 0.5;
            sign = -1;
        }
        const u = t * TAU; // 折叠到 [0, π)
        const p = u * (Math.PI - u);
        return sign * ((16 * p) / (5 * Math.PI * Math.PI - 4 * p));
    }
    /** 由粒子索引得到稳定的 [0,1)。逐帧稳定:同一索引每帧同一个值。 */
    function hash01(i) {
        const h = Math.imul(i, 2654435761) >>> 0;
        return ((h >>> 8) & 0xffff) / 65536;
    }
    /** 由采样格坐标 + 种子得到稳定的 [0,1)(见 Rust 版 hash01k 的长注释:
     *  用坐标而不是索引,蒙版变化导致索引平移时同一格子拿到同一套随机数)。 */
    function hash01k(seed, key, salt) {
        let h = (Math.imul(key, 2654435761) +
            Math.imul(salt, 0x27d4eb2d) +
            Math.imul(seed, 0x85ebca6b)) >>>
            0;
        h ^= h >>> 15;
        h = Math.imul(h, 0x2c1b3c6d) >>> 0;
        h ^= h >>> 13;
        return ((h >>> 8) & 0xffff) / 65536;
    }
    /** 源图采样坐标打包成「格子身份」(低 16 位 x、高 16 位 y)。 */
    function keyOf(x, y) {
        return (x & 0xffff) | ((y & 0xffff) << 16);
    }
    class Engine {
        constructor() {
            this.n = 0;
            // 物理状态:当前位置 / 速度 / 目标位置
            this.px = new Float32Array(0);
            this.py = new Float32Array(0);
            this.vx = new Float32Array(0);
            this.vy = new Float32Array(0);
            this.tx = new Float32Array(0);
            this.ty = new Float32Array(0);
            // 颜色打包 u32(位布局 = [r, g, b, 255])
            this.col = new Uint32Array(0);
            // 每颗粒子的格子身份(hash01k 的 key)
            this.key = new Uint32Array(0);
            // 帧缓冲(设备像素 RGBA);build 后重新分配
            this.fb = new Uint8ClampedArray(0);
            this.fbW = 0;
            this.fbH = 0;
            this.size = 0;
            // 逐粒子边长(sizeJitterOn 填;null = 全部用 size)
            this.psize = null;
            // 源图备份:resize 时按新画布重新布局
            this.src = new Uint8Array(0);
            this.srcW = 0;
            this.srcH = 0;
            this.maxParticles = 0;
            this.ratio = 0;
            this.sizeMode = 0;
            this.fitW = 0;
            this.fitH = 0;
            this.step = 0;
            // jitterOn 一次性标记;build 重置
            this.jittered = false;
            this.hashSeed = 0;
            // ---- 常驻漂浮(逐粒子独立相位,floatOn 开关)----
            // 偏移量与目标位置分开存:弹簧只收 px/py 到 tx/ty,漂浮在光栅化时叠加。
            this.fx = new Float32Array(0);
            this.fy = new Float32Array(0);
            this.fvx = new Float32Array(0);
            this.fvy = new Float32Array(0);
            this.fAmp = 0;
            this.fWx = 0;
            this.fWy = 0;
            // ---- 常驻水波(相干位移场,rippleOn 开关;与漂浮共用 fx/fy)----
            this.wAmpX = 0;
            this.wAmpY = 0;
            this.wK = 0;
            this.wW = 0;
            this.wMode = 0;
            this.wPhase = 0;
            // ---- 逐粒子独立相位的微动(wobbleOn)----
            this.wobAmpX = 0;
            this.wobAmpY = 0;
            this.wobPhase = 0;
            // ---- 自上而下的显现闸门(wipeOn;当前站点无人调用,保留备用)----
            this.wipeStep = 0;
            this.wipeFront = 0;
            this.wipeBand = 0;
            this.wipeDrop = 0;
            this.wipeGate = 0;
            // ---- 待机屏保的随机放行闸门(assembleOn)----
            this.asmElapsed = 0;
            this.asmFrames = 0;
            this.asmGate = 0;
            // ---- 指针散开场(pointerSet / pointerClear)----
            this.ptrOn = 0;
            this.ptrX = 0;
            this.ptrY = 0;
            this.ptrR = 0;
            this.ptrPush = 0;
            // xorshift32 状态:每个实例独立(对应原来「各自 Instance」)
            this.seed = 0x9e3779b9;
            // 未 build 的实例对应 Rust 版的 ENGINE = None:全部入口返回 0/-1
            this.built = false;
        }
        rnd() {
            let s = this.seed;
            s ^= s << 13;
            s >>>= 0;
            s ^= s >>> 17;
            s ^= s << 5;
            s >>>= 0;
            this.seed = s;
            return (s >>> 8) / 16777216;
        }
        /** 单位圆上的均匀随机点(拒绝采样,不用三角函数)。 */
        unitCircle() {
            for (;;) {
                const u = this.rnd() * 2 - 1;
                const v = this.rnd() * 2 - 1;
                const r2 = u * u + v * v;
                if (r2 > 1e-4 && r2 <= 1.0) {
                    const r = Math.sqrt(r2);
                    return [u / r, v / r];
                }
            }
        }
        /** 建(或重建)漂浮的相位表。只在 build / resize / 开关时调用。
         *  初值是简谐运动的精确解:位置 a·u/r、速度 -a·ω·v/r(圆上),恒定振幅。 */
        initFloat(amp, wx, wy) {
            const n = this.n;
            this.fAmp = amp > 0 && isFinite(amp) ? amp : 0;
            this.fWx = wx;
            this.fWy = wy;
            this.fx = new Float32Array(n);
            this.fy = new Float32Array(n);
            this.fvx = new Float32Array(n);
            this.fvy = new Float32Array(n);
            if (this.fAmp === 0)
                return;
            for (let i = 0; i < n; i++) {
                const a = this.fAmp * (0.55 + 0.45 * this.rnd());
                let uv = this.unitCircle();
                this.fx[i] = a * uv[0];
                this.fvx[i] = -a * wx * uv[1];
                uv = this.unitCircle();
                this.fy[i] = a * uv[0];
                this.fvy[i] = -a * wy * uv[1];
            }
        }
        /** 设定水波参数。与漂浮共用 fx/fy:谁先开谁分配。 */
        initRipple(ampX, ampY, k, w, mode) {
            const on = ampX !== 0 || ampY !== 0;
            if (!on) {
                this.wAmpX = 0;
                this.wAmpY = 0;
                this.wPhase = 0;
                this.fx.fill(0);
                this.fy.fill(0);
                return;
            }
            if (this.fx.length !== this.n) {
                const n = this.n;
                this.fx = new Float32Array(n);
                this.fy = new Float32Array(n);
                this.fvx = new Float32Array(n);
                this.fvy = new Float32Array(n);
            }
            this.wAmpX = ampX;
            this.wAmpY = ampY;
            this.wK = k;
            this.wW = w;
            this.wMode = mode;
            this.wPhase = 0;
        }
        /** 布置「自上而下逐行显现」的起始位与波前。 */
        initWipe(drop, frames, band) {
            this.wipeBand = isFinite(band) && band > 0 ? band : 0;
            const ok = isFinite(drop) && drop >= 0 && isFinite(frames) && frames > 0;
            this.wipeDrop = ok ? drop : 0;
            if (!ok) {
                this.wipeGate = 0;
                this.wipeFront = 0;
                this.wipeStep = 0;
                return;
            }
            const h = this.fbH;
            this.wipeFront = -this.wipeBand;
            this.wipeStep = (h + this.wipeBand * 2) / frames;
            this.wipeGate = 1;
            for (let i = 0; i < this.n; i++) {
                // 出现前的起始位:只整体上移,x 一分不差 → 相对位移恒 0,不会裂缝
                this.px[i] = this.tx[i];
                this.py[i] = this.ty[i] - this.wipeDrop;
                this.vx[i] = 0;
                this.vy[i] = 0;
            }
        }
        /** 软件光栅化:清屏 + 每颗粒子写一个 size×size 色块。零堆分配。 */
        rasterize() {
            const fb = this.fb;
            fb.fill(0);
            const w = this.fbW;
            const h = this.fbH;
            const n = this.n;
            const px = this.px;
            const py = this.py;
            const tx = this.tx;
            const ty = this.ty;
            const col = this.col;
            const psize = this.psize;
            const baseSize = this.size;
            const floating = (this.fAmp > 0 ||
                this.wAmpX !== 0 ||
                this.wAmpY !== 0 ||
                this.wobAmpX !== 0 ||
                this.wobAmpY !== 0) &&
                this.fx.length === n;
            const fx = this.fx;
            const fy = this.fy;
            const gating = this.wipeGate !== 0;
            const front = this.wipeFront;
            const band = this.wipeBand;
            const assembling = this.asmGate !== 0;
            const asmElapsed = this.asmElapsed;
            const asmFrames = this.asmFrames;
            for (let i = 0; i < n; i++) {
                if (gating && ty[i] + (hash01(i) - 0.5) * band > front)
                    continue;
                if (assembling && hash01(i) * asmFrames > asmElapsed)
                    continue;
                let ox = 0;
                let oy = 0;
                if (floating) {
                    ox = fx[i];
                    oy = fy[i];
                }
                const s = psize ? psize[i] : baseSize;
                if (s <= 0)
                    continue;
                const half = s >> 1;
                const x0 = Math.round(px[i] + ox) - half;
                const y0 = Math.round(py[i] + oy) - half;
                const c = col[i];
                const r = c & 0xff;
                const g = (c >>> 8) & 0xff;
                const b = (c >>> 16) & 0xff;
                const y1 = y0 + s < h ? y0 + s : h;
                const x1 = x0 + s < w ? x0 + s : w;
                for (let yy = y0 < 0 ? 0 : y0; yy < y1; yy++) {
                    const row = yy * w;
                    for (let xx = x0 < 0 ? 0 : x0; xx < x1; xx++) {
                        const idx = (row + xx) * 4;
                        fb[idx] = r;
                        fb[idx + 1] = g;
                        fb[idx + 2] = b;
                        fb[idx + 3] = 255;
                    }
                }
            }
        }
        /** 从源图构建引擎状态(build 与 resize 共用)。 */
        make(src, sw, sh, cw, ch, pitch, ratio, fitW, fitH, maxParticles, sizeMode) {
            // 等比适配画布并居中
            const scale = Math.min((cw * fitW) / sw, (ch * fitH) / sh);
            const ox = (cw - sw * scale) / 2;
            const oy = (ch - sh * scale) / 2;
            // 按网格间距反推采样步长(带安全阀)
            let step = scale <= 0 ? MAX_STEP : clamp(Math.round(pitch / scale), 1, MAX_STEP);
            const cap = clamp(maxParticles, 200, 400000);
            const countOpaque = (st) => {
                let cnt = 0;
                for (let y = 0; y < sh; y += st) {
                    for (let x = 0; x < sw; x += st) {
                        if (src[(y * sw + x) * 4 + 3] > 128)
                            cnt++;
                    }
                }
                return cnt;
            };
            while (step < MAX_STEP && countOpaque(step) > cap)
                step++;
            // 粒子边长(设备像素)。0 = floor 留缝、1 = round、2 = 无缝(出血模式)
            const spacing = step * scale;
            const rawSize = spacing * ratio;
            const size = clamp(sizeMode === 0
                ? Math.max(1, Math.floor(rawSize))
                : sizeMode === 1
                    ? Math.max(1, Math.round(rawSize))
                    : Math.max(1, Math.ceil(spacing) + Math.round(ratio)), 1, 64);
            const spreadX = cw * 2.4;
            const spreadY = ch * 2.4;
            const xs = [];
            const ys = [];
            const cols = [];
            const keys = [];
            for (let y = 0; y < sh; y += step) {
                for (let x = 0; x < sw; x += step) {
                    const i = (y * sw + x) * 4;
                    if (src[i + 3] > 128) {
                        const dx = ox + x * scale;
                        const dy = oy + y * scale;
                        xs.push(dx);
                        ys.push(dy);
                        // 起始位置:画布外随机散布 → 飞入聚合
                        xs.push(dx + (this.rnd() - 0.5) * spreadX);
                        ys.push(dy + (this.rnd() - 0.5) * spreadY);
                        cols.push((src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | 0xff000000) >>> 0);
                        keys.push(keyOf(x, y));
                    }
                }
            }
            // 上面的 push 交错写入了 (tx, px) 两份,拆回四个数组
            const n = xs.length / 2;
            const px = new Float32Array(n);
            const py = new Float32Array(n);
            const tx = new Float32Array(n);
            const ty = new Float32Array(n);
            const col = new Uint32Array(n);
            const key = new Uint32Array(n);
            for (let i = 0; i < n; i++) {
                tx[i] = xs[i * 2];
                ty[i] = ys[i * 2];
                px[i] = xs[i * 2 + 1];
                py[i] = ys[i * 2 + 1];
                col[i] = cols[i];
                key[i] = keys[i];
            }
            this.n = n;
            this.px = px;
            this.py = py;
            this.tx = tx;
            this.ty = ty;
            this.vx = new Float32Array(n);
            this.vy = new Float32Array(n);
            this.col = col;
            this.key = key;
            this.fb = new Uint8ClampedArray(cw * ch * 4);
            this.fbW = cw;
            this.fbH = ch;
            this.size = size;
            this.psize = null;
            this.src = src.slice();
            this.srcW = sw;
            this.srcH = sh;
            this.maxParticles = maxParticles;
            this.ratio = ratio;
            this.sizeMode = sizeMode;
            this.fitW = fitW;
            this.fitH = fitH;
            this.step = step;
            this.jittered = false;
            // 漂浮 / 水波 / 闸门默认关闭:飞入等相干阶段期间没有第二套物理
            this.fx = new Float32Array(0);
            this.fy = new Float32Array(0);
            this.fvx = new Float32Array(0);
            this.fvy = new Float32Array(0);
            this.fAmp = 0;
            this.fWx = 0;
            this.fWy = 0;
            this.wAmpX = 0;
            this.wAmpY = 0;
            this.wK = 0;
            this.wW = 0;
            this.wMode = 0;
            this.wPhase = 0;
            this.wobAmpX = 0;
            this.wobAmpY = 0;
            this.wobPhase = 0;
            this.wipeStep = 0;
            this.wipeFront = 0;
            this.wipeBand = 0;
            this.wipeDrop = 0;
            this.wipeGate = 0;
            this.asmElapsed = 0;
            this.asmFrames = 0;
            this.asmGate = 0;
            this.ptrOn = 0;
            this.ptrX = 0;
            this.ptrY = 0;
            this.ptrR = 0;
            this.ptrPush = 0;
            this.built = true;
        }
        build(src, sw, sh, cw, ch, pitch, ratio, fitW, fitH, maxParticles, sizeMode) {
            if (!src || sw === 0 || sh === 0 || cw === 0 || ch === 0)
                return -1;
            this.make(src, sw, sh, cw, ch, pitch, ratio, fitW, fitH, maxParticles, sizeMode);
            return 0;
        }
        /** 画布尺寸变了:按新画布重建布局(复用缓存的源图),保留漂浮 / 水波状态。 */
        resize(cw, ch, pitch) {
            if (!this.built || cw === 0 || ch === 0)
                return -1;
            const src = this.src;
            if (!src.length)
                return -1;
            const sw = this.srcW;
            const sh = this.srcH;
            const ratio = this.ratio;
            const fitW = this.fitW;
            const fitH = this.fitH;
            const maxParticles = this.maxParticles;
            const sizeMode = this.sizeMode;
            const fAmp = this.fAmp;
            const fWx = this.fWx;
            const fWy = this.fWy;
            const wAmpX = this.wAmpX;
            const wAmpY = this.wAmpY;
            const wK = this.wK;
            const wW = this.wW;
            const wMode = this.wMode;
            const hashSeed = this.hashSeed;
            const ptr = this.ptrOn
                ? { x: this.ptrX, y: this.ptrY, r: this.ptrR, p: this.ptrPush }
                : null;
            this.make(src, sw, sh, cw, ch, pitch, ratio, fitW, fitH, maxParticles, sizeMode);
            // 顺序要紧:先水波后漂浮(initRipple 关闭时会清空 fx/fy)
            this.initRipple(wAmpX, wAmpY, wK, wW, wMode);
            this.initFloat(fAmp, fWx, fWy);
            this.hashSeed = hashSeed;
            if (ptr) {
                this.ptrX = ptr.x;
                this.ptrY = ptr.y;
                this.ptrR = ptr.r;
                this.ptrPush = ptr.p;
                this.ptrOn = 1;
            }
            return 0;
        }
        /** 推进一帧:物理积分 + 光栅化。返回 1 = 还在动,0 = 已静止。 */
        tick() {
            if (!this.built)
                return 0;
            // 注意:这里不像别处那样对 n=0 早退 —— 空引擎上漂浮 / 水波仍然是
            // 「开启」状态,Rust 版的行为是 tick() 报 1(空数组上的积分是零次循环)
            const n = this.n;
            const spring = 0.08;
            const damp = 0.86;
            let maxV = 0;
            // 显现闸门:波前自上而下扫;扫动期间必须报「还在动」
            const rising = this.wipeGate !== 0;
            let gating = rising;
            const assembling = this.asmGate !== 0;
            if (rising) {
                this.wipeFront += this.wipeStep;
                if (this.wipeFront >= this.fbH + this.wipeBand) {
                    this.wipeFront = 0;
                    this.wipeStep = 0;
                    this.wipeGate = 0;
                    gating = false;
                }
            }
            if (assembling) {
                this.asmElapsed += 1;
                if (this.asmElapsed >= this.asmFrames)
                    this.asmGate = 0;
            }
            const front = this.wipeFront;
            const band = this.wipeBand;
            const asmElapsed = this.asmElapsed;
            const asmFrames = this.asmFrames;
            // 指针散开场:径向斥力,按目标位算距离(力场固定在空间里)
            const ptrOn = this.ptrOn !== 0;
            const ptrX = this.ptrX;
            const ptrY = this.ptrY;
            const ptrR = this.ptrR;
            const ptrPush = this.ptrPush;
            const ptrR2 = ptrR * ptrR;
            const px = this.px;
            const py = this.py;
            const vx = this.vx;
            const vy = this.vy;
            const tx = this.tx;
            const ty = this.ty;
            for (let i = 0; i < n; i++) {
                // 还没轮到的粒子:冻在起始位(也不画)
                if (gating && ty[i] + (hash01(i) - 0.5) * band > front)
                    continue;
                if (assembling && hash01(i) * asmFrames > asmElapsed)
                    continue;
                const targetX = tx[i];
                const targetY = ty[i];
                let vX = vx[i] + (targetX - px[i]) * spring;
                let vY = vy[i] + (targetY - py[i]) * spring;
                if (ptrOn && ptrPush > 0) {
                    let dx = targetX - ptrX;
                    let dy = targetY - ptrY;
                    // 目标位正好落在指针上:用索引哈希给一个稳定的微小方向
                    if (dx * dx + dy * dy < 1e-6) {
                        dx += (hash01(i) - 0.5) * 0.01;
                        dy += (hash01(i + 1) - 0.5) * 0.01;
                    }
                    const d2 = dx * dx + dy * dy;
                    if (d2 < ptrR2) {
                        const d = Math.max(Math.sqrt(d2), 1e-3);
                        const fall = 1 - d / ptrR;
                        // 力度与方向带哈希抖动(逐帧稳定),否则粒子排成规整的环
                        const jitter = 0.55 + hash01(i) * 0.9;
                        const twist = (hash01(i + 97) - 0.5) * 0.7;
                        const push = ptrPush * fall * fall * jitter;
                        const ux = dx / d;
                        const uy = dy / d;
                        const ct = fastSin(twist + TAU * 0.25);
                        const st = fastSin(twist);
                        vX += (ux * ct - uy * st) * push;
                        vY += (ux * st + uy * ct) * push;
                    }
                }
                vX *= damp;
                vY *= damp;
                vx[i] = vX;
                vy[i] = vY;
                px[i] += vX;
                py[i] += vY;
                const v = Math.abs(vX) + Math.abs(vY);
                if (v > maxV)
                    maxV = v;
            }
            // 漂浮:逐粒子简谐积分(半隐式欧拉),只动 fx/fy 不动 px/py
            const floating = this.fAmp > 0 && this.fx.length === n;
            if (floating) {
                const wx2 = this.fWx * this.fWx;
                const wy2 = this.fWy * this.fWy;
                const fx = this.fx;
                const fy = this.fy;
                const fvx = this.fvx;
                const fvy = this.fvy;
                for (let i = 0; i < n; i++) {
                    fvx[i] -= fx[i] * wx2;
                    fx[i] += fvx[i];
                    fvy[i] -= fy[i] * wy2;
                    fy[i] += fvy[i];
                }
            }
            // 水波:确定性位移场,每帧从粒子位置重算
            const rippling = (this.wAmpX !== 0 || this.wAmpY !== 0) && this.fx.length === n;
            if (rippling) {
                const k = this.wK;
                const phase = this.wPhase;
                const ax = this.wAmpX;
                const ay = this.wAmpY;
                const fx = this.fx;
                const fy = this.fy;
                const mode = this.wMode;
                if (mode === 0) {
                    // 横向剪切:位移只随 y,行距分毫不变,结构上不可能裂缝
                    for (let i = 0; i < n; i++) {
                        const t = py[i] * k + phase;
                        const s = fastSin(t) + 0.45 * fastSin(t * 0.61 + 1.3);
                        fx[i] = ax * s;
                        fy[i] = ay * s;
                    }
                }
                else if (mode === 2) {
                    // 行波(首页标题):相位只随目标位 x;相位取 kx − phase(减!)
                    // → 浪向右推。横 sin / 纵 cos:每颗粒子沿扁椭圆轨道转圈。
                    for (let i = 0; i < n; i++) {
                        const t = tx[i] * k - phase;
                        const s = fastSin(t) + 0.45 * fastSin(t * 0.61 + 1.3);
                        const c = fastSin(t + TAU * 0.25) + 0.45 * fastSin(t * 0.61 + 1.3 + TAU * 0.25);
                        fx[i] = ax * s;
                        fy[i] = ay * c;
                    }
                }
                else {
                    // 径向涟漪:沿半径向外推,靠波长 >> 采样间距压住位移梯度
                    const cx = this.fbW * 0.5;
                    const cy = this.fbH * 0.5;
                    const invFall = 1 / (this.fbH * 0.6);
                    for (let i = 0; i < n; i++) {
                        const dx = px[i] - cx;
                        const dy = py[i] - cy;
                        const r = Math.max(Math.sqrt(dx * dx + dy * dy), 1.0);
                        const s = fastSin(r * k - phase) + 0.4 * fastSin(r * k * 0.53 - phase * 0.7);
                        const a = s / (1 + r * invFall);
                        fx[i] = ax * a * (dx / r);
                        fy[i] = ay * a * (dy / r);
                    }
                }
                this.wPhase += this.wW;
                if (this.wPhase > TAU)
                    this.wPhase -= TAU;
            }
            // 逐粒子微动:独立相位轻抖,叠在行波之上
            const wobbling = (this.wobAmpX !== 0 || this.wobAmpY !== 0) && this.fx.length === n;
            if (wobbling) {
                this.wobPhase += TAU / 90; // 30Hz 下 3s 一循环
                if (this.wobPhase > TAU)
                    this.wobPhase -= TAU;
                const ax = this.wobAmpX;
                const ay = this.wobAmpY;
                const phase = this.wobPhase;
                const seed = this.hashSeed;
                const keys = this.key;
                const fx = this.fx;
                const fy = this.fy;
                if (!rippling && this.fAmp === 0) {
                    fx.fill(0);
                    fy.fill(0);
                }
                for (let i = 0; i < n; i++) {
                    const key = keys[i];
                    const x1 = phase + hash01k(seed, key, SALT_WOBBLE_X1) * TAU;
                    const x2 = phase * 2 + hash01k(seed, key, SALT_WOBBLE_X2) * TAU;
                    const y1 = phase + hash01k(seed, key, SALT_WOBBLE_Y1) * TAU;
                    const y2 = phase * 2 + hash01k(seed, key, SALT_WOBBLE_Y2) * TAU;
                    fx[i] += ax * (0.6 * fastSin(x1) + 0.4 * fastSin(x2));
                    fy[i] += ay * (0.6 * fastSin(y1) + 0.4 * fastSin(y2));
                }
            }
            this.rasterize();
            return rising || assembling || maxV > 0.05 || floating || rippling || wobbling ? 1 : 0;
        }
        /** 直接放到目标位(reduced-motion / 静态成品),一并解除显现闸门。 */
        settle() {
            if (!this.built)
                return;
            const n = this.n;
            const px = this.px;
            const py = this.py;
            const vx = this.vx;
            const vy = this.vy;
            const tx = this.tx;
            const ty = this.ty;
            for (let i = 0; i < n; i++) {
                px[i] = tx[i];
                py[i] = ty[i];
                vx[i] = 0;
                vy[i] = 0;
            }
            this.wipeGate = 0;
            this.wipeStep = 0;
            this.wipeFront = 0;
            this.asmGate = 0;
            this.asmElapsed = 0;
            this.asmFrames = 0;
            this.rasterize();
        }
        /** 播种「按坐标取哈希」的序列。须在 build() 前调用(make 快照)。 */
        seedOn(seed) {
            this.hashSeed = seed >>> 0;
            return 1;
        }
        /** 目标位确定性抖动(一次性;build 后、settle 前调用)。 */
        jitterOn(amp) {
            if (!this.built || !isFinite(amp) || amp <= 0)
                return 0;
            if (this.jittered)
                return 1;
            const a = Math.min(amp, 8);
            const seed = this.hashSeed;
            const maxX = Math.max(this.fbW - 1, 0);
            const maxY = Math.max(this.fbH - 1, 0);
            const n = this.n;
            const key = this.key;
            const tx = this.tx;
            const ty = this.ty;
            for (let i = 0; i < n; i++) {
                const jx = (hash01k(seed, key[i], SALT_JITTER_X) * 2 - 1) * a;
                const jy = (hash01k(seed, key[i], SALT_JITTER_Y) * 2 - 1) * a;
                tx[i] = clamp(tx[i] + jx, 0, maxX);
                ty[i] = clamp(ty[i] + jy, 0, maxY);
            }
            this.jittered = true;
            return 1;
        }
        /** 逐粒子随机边长(首页标题专用);amp = 0 清掉回到统一大小。 */
        sizeJitterOn(amp) {
            if (!this.built || !isFinite(amp) || amp < 0)
                return 0;
            if (amp === 0) {
                this.psize = null;
                return 1;
            }
            const n = this.n;
            const base = this.size;
            const a = Math.min(amp, 8);
            const seed = this.hashSeed;
            const keys = this.key;
            const sizes = new Uint8Array(n);
            for (let i = 0; i < n; i++) {
                const delta = (hash01k(seed, keys[i], SALT_SIZE) * 2 - 1) * a;
                sizes[i] = clamp(Math.round(base + delta), 1, 64);
            }
            this.psize = sizes;
            return 1;
        }
        /** 逐粒子独立相位的微动(可与 rippleOn 同时开;不积分、无额外数组)。 */
        wobbleOn(ampX, ampY) {
            if (!this.built || !isFinite(ampX) || !isFinite(ampY))
                return 0;
            const ax = clamp(ampX, 0, 16);
            const ay = clamp(ampY, 0, 16);
            if (ax === 0 && ay === 0) {
                this.wobAmpX = 0;
                this.wobAmpY = 0;
                return 1;
            }
            if (this.fx.length !== this.n) {
                const n = this.n;
                this.fx = new Float32Array(n);
                this.fy = new Float32Array(n);
            }
            this.wobAmpX = ax;
            this.wobAmpY = ay;
            this.wobPhase = 0;
            return 1;
        }
        /** 从 (x, y) 向外的一次性径向冲量(冲量只写 vx/vy,回位交给弹簧)。 */
        burst(x, y, radius, power) {
            if (!this.built || !(radius > 0) || !isFinite(power))
                return 0;
            const r2 = radius * radius;
            let hit = 0;
            const n = this.n;
            const px = this.px;
            const py = this.py;
            const vx = this.vx;
            const vy = this.vy;
            for (let i = 0; i < n; i++) {
                const dx = px[i] - x;
                const dy = py[i] - y;
                const d2 = dx * dx + dy * dy;
                if (d2 > r2)
                    continue;
                const d = Math.max(Math.sqrt(d2), 0.001);
                const f = power * (1 - d / radius);
                vx[i] += (dx / d) * f;
                vy[i] += (dy / d) * f;
                hit++;
            }
            return hit;
        }
        /** 设置指针散开场:坐标 / 半径 / 力度都是设备像素。 */
        pointerSet(x, y, radius, push) {
            if (!this.built ||
                !isFinite(x) ||
                !isFinite(y) ||
                !(radius > 0) ||
                !isFinite(radius) ||
                !isFinite(push) ||
                push < 0) {
                this.ptrOn = 0;
                return 0;
            }
            this.ptrX = x;
            this.ptrY = y;
            this.ptrR = radius;
            this.ptrPush = push;
            this.ptrOn = 1;
            return 1;
        }
        pointerClear() {
            if (!this.built)
                return 0;
            this.ptrOn = 0;
            return 1;
        }
        /** 随机放行闸门:frames 帧内按索引哈希陆续放出粒子(屏保组装)。 */
        assembleOn(frames) {
            if (!this.built || !isFinite(frames) || frames <= 0) {
                this.asmGate = 0;
                this.asmElapsed = 0;
                this.asmFrames = 0;
                return 0;
            }
            this.asmFrames = Math.min(frames, 1000000);
            this.asmElapsed = 0;
            this.asmGate = 1;
            return 1;
        }
        /** 显现闸门:水平波前自上而下扫过(备用,当前站点无人调用)。 */
        wipeOn(drop, frames, band) {
            if (!this.built || !isFinite(drop) || drop < 0 || !isFinite(frames) || frames <= 0) {
                this.initWipe(0, 0, 0);
                return 0;
            }
            this.initWipe(drop, frames, band);
            return 1;
        }
        wipeOff() {
            if (!this.built)
                return 0;
            this.wipeGate = 0;
            this.wipeStep = 0;
            this.wipeFront = 0;
            return 1;
        }
        /** 常驻漂浮:逐粒子小幅简谐,永不停止(amp 设备像素,period 帧)。 */
        floatOn(amp, period) {
            if (!this.built || !(amp > 0) || !isFinite(amp) || !(period > 0) || !isFinite(period)) {
                this.initFloat(0, 0, 0);
                return 0;
            }
            const p = clamp(period, 30, 100000);
            const wx = TAU / p;
            const wy = TAU / (p * 1.37);
            // 漂浮与水波互斥(共用 fx/fy):先关水波
            this.wAmpX = 0;
            this.wAmpY = 0;
            this.wMode = 0;
            this.wPhase = 0;
            this.initFloat(amp, wx, wy);
            return 1;
        }
        floatOff() {
            if (!this.built)
                return 0;
            this.initFloat(0, 0, 0);
            return 1;
        }
        /** 常驻水波:相干位移场。mode 0 = 横向剪切、1 = 径向涟漪、2 = 向右行波。 */
        rippleOn(ampX, ampY, wavelength, period, mode) {
            if (!this.built ||
                !(wavelength > 0) ||
                !isFinite(wavelength) ||
                !(period > 0) ||
                !isFinite(period)) {
                this.initRipple(0, 0, 0, 0, 0);
                return 0;
            }
            const p = clamp(period, 30, 100000);
            const ax = isFinite(ampX) ? ampX : 0;
            const ay = isFinite(ampY) ? ampY : 0;
            this.fAmp = 0; // 与漂浮互斥
            this.initRipple(ax, ay, TAU / wavelength, TAU / p, mode);
            return 1;
        }
        rippleOff() {
            if (!this.built)
                return 0;
            this.initRipple(0, 0, 0, 0, 0);
            return 1;
        }
        /** 距目标位的最大距离(诊断)。 */
        maxOffset() {
            if (!this.built)
                return 0;
            let m = 0;
            const n = this.n;
            const px = this.px;
            const py = this.py;
            const tx = this.tx;
            const ty = this.ty;
            for (let i = 0; i < n; i++) {
                const dx = px[i] - tx[i];
                const dy = py[i] - ty[i];
                const d = dx * dx + dy * dy;
                if (d > m)
                    m = d;
            }
            return Math.sqrt(m);
        }
        particleCount() {
            return this.n;
        }
        sampleStep() {
            return this.step;
        }
        particleSize() {
            return this.size;
        }
        fbWidth() {
            return this.fbW;
        }
        fbHeight() {
            return this.fbH;
        }
    }
    window.ptEngine = {
        create() {
            return new Engine();
        },
        /** 测试后门(对应 Rust 测试直读私有字段的模式):纯函数逐位断言用 */
        _internals: { TAU, MAX_STEP, fastSin, hash01, hash01k, keyOf },
    };
})();
