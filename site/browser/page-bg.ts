/**
 * 待机屏保：毛玻璃背景上的 2px 粒子人物。
 * 由 components/PageBg.tsx（client）挂载：元素走 ref、配置与图片清单走
 * props（旧 #pt-bg-config JSON 与 window.ptEngine / window.ptWasm 契约退役）。
 *
 * 行为
 *   - 页面加载后 **24 秒没有任何输入** → 进入待机：
 *       1. 22 秒时先解码一张图（引擎是纯 TS，创建即用，无需预热）；
 *       2. 24 秒时把图按 contain 画到**透明**画布上（只有人物是不透明的），
 *          按 2px 网格采样（粒子 1px、缝隙 1px），交给引擎；页面本身由 CSS
 *          的 backdrop-filter 做成毛玻璃，原博客内容仍然透出来；
 *       3. 引擎在 1.2 秒内按 hash01(i) 随机放行粒子，每颗从 build() 撒好的
 *          远处飞回目标位 —— 人物方块陆续出现、慢慢拼成图（约 3.5–4 秒）；
 *       4. 组装结束后 floatOn() 让每颗粒子绕自己的目标位持续漂浮，画面
 *          一直是「活的」；鼠标经过时 pointerSet() 让半径内粒子受到向外的
 *          径向斥力、从指针下方散开（alpha 不变），指针移开 / 离开窗口后
 *          弹簧把它们送回原位。
 *   - **只有点击 / 按键才退出**：pointermove 只负责推开粒子，不会关掉屏保；
 *     滚轮与触摸滚动被 wake 层吞掉。第一次点击会被吞掉，不会误点链接。
 *   - 每次进站只进入一次（SPA 导航不清待机计时：Background 常驻 layout，
 *     跨导航连续——有意行为）；退出后不会再被空闲重新拉起。
 *
 * 性能
 *   - backing store 用 CSS 像素、不乘 dpr，总像素上限 1.5MP；
 *   - 网格目标 2px，但屏幕大到网格数超过 maxBlocks 时自动放大（4K 约 4.6px）；
 *   - 固定 30Hz 仿真：60/120Hz 屏上组装时长一致，也把整屏 framebuffer 的
 *     上传成本压在约 150–180MB/s；
 *   - 漂浮让 tick() 永远返回 1，所以画面在待机期间持续跑 30Hz；退出或切后台
 *     才真正停下（不再有「落定后冻结」）。
 *
 * 降级
 *   - prefers-reduced-motion：不启动引擎，24 秒后直接淡入静态合成图；
 *   - saveData：不进入待机；
 *   - 图片失败：什么都不显示，页面完全不受影响；
 *   - 无 JS：组件的空层不会出现，页面照常。
 *
 * cleanup（StrictMode 双调用安全）：先 exit()（若在待机中）、停循环、
 * 清全部 timer、摘掉 window / document / wake 上的全部监听。
 *
 * 调试：URL 加 `?pt-bg=now` 可跳过 24 秒等待，直接进入待机。
 */

import { createEngine, type EngineInstance } from './engine.ts';
import { fixedLoop, type Loop } from './loop.ts';
import { loadImage, makeFrame, prefers } from './util.ts';

/** 原 #pt-bg-config JSON 的字段；images 由组件在构建期枚举后经 props 传入 */
export interface PageBgConfig {
  images: string[];
  idleMs?: number;
  prewarmMs?: number;
  blockPx?: number;
  maxBlocks?: number;
  maxPixels?: number;
  maxParticles?: number;
  assembleMs?: number;
  sizeRatio?: number;
  floatAmp?: number;
  floatPeriod?: number;
  scatterRadius?: number;
  scatterPower?: number;
}

export interface PageBgEls {
  /** div.page-bg */
  layer: HTMLElement;
  /** canvas.page-bg__canvas */
  canvas: HTMLCanvasElement;
  /** div.page-bg__wake */
  wake: HTMLElement;
}

interface Metrics {
  w: number;
  h: number;
  scale: number;
  pitch: number;
  blockCss: number;
  vw: number;
  vh: number;
}

export function initPageBg(els: PageBgEls, cfgRaw: PageBgConfig): () => void {
  const { layer, canvas, wake } = els;
  if (!canvas.getContext) return () => {};

  const root = document.documentElement;

  const IMAGES = cfgRaw.images;
  if (!IMAGES.length) return () => {};

  const eng: EngineInstance = createEngine();

  const cfg = cfgRaw;
  const IDLE_MS = cfg.idleMs == null ? 24000 : Math.max(0, cfg.idleMs);
  let PREWARM_MS = cfg.prewarmMs == null ? 22000 : Math.max(0, cfg.prewarmMs);
  // 预热必须留出一点余量，否则会和进入待机同一拍触发，等于没预热
  if (PREWARM_MS > IDLE_MS - 1000) PREWARM_MS = Math.max(0, IDLE_MS - 1000);

  const BLOCK_PX = (cfg.blockPx || 0) > 0 ? cfg.blockPx! : 2;
  const MAX_BLOCKS = Math.max(1000, cfg.maxBlocks || 400000);
  const MAX_PIXELS = Math.max(100000, cfg.maxPixels || 1500000);
  const MAX_PARTICLES = Math.max(1000, cfg.maxParticles || 180000);
  const ASSEMBLE_MS = Math.max(0, cfg.assembleMs == null ? 1200 : cfg.assembleMs);

  // 2px 网格里的 1px 方块（0.55 × 2 = 1.1 → round 1）：粒子之间留 1px 缝。
  let RATIO = cfg.sizeRatio == null ? 0.55 : cfg.sizeRatio;
  if (!(RATIO > 0) || !isFinite(RATIO)) RATIO = 0.55;
  RATIO = Math.min(RATIO, 1);

  // 持续漂浮。amp 是 CSS px（内部乘 backing 缩放），period 是墙钟毫秒。
  const FLOAT_AMP = cfg.floatAmp == null ? 0.6 : Math.max(0, cfg.floatAmp);
  const FLOAT_PERIOD = cfg.floatPeriod == null ? 6000 : Math.max(100, cfg.floatPeriod);

  // 鼠标经过时的径向斥力：半径 CSS px，power 是每帧冲量（内部乘 backing 缩放）。
  const SCATTER_RADIUS = cfg.scatterRadius == null ? 240 : Math.max(1, cfg.scatterRadius);
  const SCATTER_POWER = cfg.scatterPower == null ? 7 : Math.max(0, cfg.scatterPower);

  // 固定仿真步长：所有「帧」参数都按这个速率换算成墙钟时间。
  const STEP_MS = 1000 / 30;

  let DEBUG = false;
  try {
    DEBUG = /(?:^|[?&])pt-bg=now(?:&|$)/.test(window.location.search);
  } catch {
    // location 不可用时按非调试处理
  }

  const ctx = canvas.getContext('2d')!;
  let sourceImg: HTMLImageElement | null = null;

  let frame: ImageData | null = null; // 当前帧（引擎 framebuffer 的 ImageData 视图）
  let active = false; // 待机层是否正在显示
  let done = false; // 本次加载是否已经进入过待机（只进一次）
  let building = false;
  let settled = false;
  let loop: Loop | null = null; // 30Hz 渲染循环（startBuild 时创建）
  let idleTimer = 0;
  let hideTimer = 0;
  let assembleTimer = 0;
  let lastActivity = performance.now();
  let prewarmed = false;
  let prewarmPromise: Promise<boolean> | null = null;
  let swallowClick = false;
  let swallowTimer = 0;
  let lastIndex = -1;
  let floatingOn = false;
  let disposed = false;

  const prefs0 = prefers();
  const reduced = prefs0.reduced;
  const saveData = prefs0.saveData;

  try {
    const saved = parseInt(window.sessionStorage.getItem('pt-bg-last') || '', 10);
    if (saved >= 0 && saved < IMAGES.length) lastIndex = saved;
  } catch {
    // sessionStorage 不可用（隐私模式）：不记忆上次图序
  }

  /* 把当前渲染路径写到 html[data-pt-engine] 上，方便排查：
     waiting  还没开始预热
     prewarm  图片解码中
     wasm     粒子引擎正在跑（组装阶段；历史命名）
     floating 组装完成，持续漂浮 / 可被鼠标推开（正常待机态）
     settled  漂浮不可用 → 静态粒子
     reduced  减少动态效果 → 静态图
     error    图片 / 构建失败
     save-data 用户开启了省流量 → 不进入待机 */
  function mark(engine: string): void {
    root.dataset.ptEngine = engine;
  }

  /* ------------------------------------------------------------ 小工具 */

  function hideMs(): number {
    let ms = 0;
    try {
      const parts = (getComputedStyle(layer).transitionDuration || '').split(',');
      for (let i = 0; i < parts.length; i++) {
        const s = parts[i]!.replace(/^\s+|\s+$/g, '');
        let n = parseFloat(s) || 0;
        if (/ms$/.test(s)) n /= 1000;
        if (n > ms) ms = n;
      }
    } catch {
      // computed style 拿不到：按 0 处理
    }
    return ms * 1000;
  }

  /* 画布 backing store 的尺寸 / 间距。
   *
   * blockCss 是「希望看起来多大」，但屏幕大到网格数超过 maxBlocks 时会放大：
   *   blockCss = max(blockPx, sqrt(视口面积 / maxBlocks))
   * 1440×900 → 2px；1920×1080 → 约 2.3px（backing 0.85 + step 2）；
   * 2560×1440 → 约 3.0px；4K → 约 4.6px。
   *
   * scale 是 backing store 相对 CSS 像素的缩放，**永远 ≤ 1**（不乘 dpr）。
   * 1.5MP × 4 字节 × 30fps ≈ 180MB/s，是这套软件光栅化能接受的上限；
   * dpr2 的全屏 buffer 是 20.7MB/帧，30fps 要 620MB/s，直接不可行。
   */
  function metrics(): Metrics {
    const vw = document.documentElement.clientWidth || window.innerWidth || 1;
    const vh = document.documentElement.clientHeight || window.innerHeight || 1;
    const area = vw * vh;
    const blockCss = Math.max(BLOCK_PX, Math.sqrt(area / MAX_BLOCKS));
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / area));
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));
    return {
      w: w,
      h: h,
      scale: scale,
      pitch: Math.max(1, blockCss * scale),
      blockCss: blockCss,
      vw: vw,
      vh: vh,
    };
  }

  /* ------------------------------------------------------------ 图片 */

  function orderImages(): string[] {
    const n = IMAGES.length;
    let start = Math.floor(Math.random() * n);
    if (n > 1 && start === lastIndex) {
      start = (start + 1 + Math.floor(Math.random() * (n - 1))) % n;
    }
    lastIndex = start;
    try {
      window.sessionStorage.setItem('pt-bg-last', String(start));
    } catch {
      // sessionStorage 不可用：不记忆
    }
    return IMAGES.slice(start).concat(IMAGES.slice(0, start));
  }

  function tryLoad(list: string[], i: number): Promise<HTMLImageElement> {
    if (i >= list.length) return Promise.reject(new Error('no image'));
    return loadImage(list[i]!).then(undefined, function () {
      return tryLoad(list, i + 1);
    });
  }

  /* 把图按 contain 画到**透明**画布上：只有人物是不透明的，其余 alpha = 0。
     引擎按 alpha > 128 采样，所以背景不会变成粒子；页面本身由 CSS 的
     `backdrop-filter` 做成毛玻璃透出来。合成图与 backing store 1:1，后面
     getImageData 喂给引擎时 fit 系数 1.0 → 2px 网格不会二次缩放。 */
  function compose(img: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const c = off.getContext('2d')!;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;

    // 四周留 6% 呼吸空间（竖屏也留，避免人物贴边）
    const contain = Math.min(w / iw, h / ih) * 0.94;
    const dw = iw * contain;
    const dh = ih * contain;
    c.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);

    return off;
  }

  /* ------------------------------------------------------------ 预热 */

  /* 22 秒预热：解码一张图。引擎是纯 TS、创建即用，不再有 wasm 的网络
     加载与编译环节；24 秒到点时图已在内存里，组装可以立刻开始。
     失败就标记 error，页面不受影响。 */
  function prewarm(): Promise<boolean> {
    if (prewarmed) return Promise.resolve(true);
    if (prewarmPromise) return prewarmPromise;
    mark('prewarm');
    prewarmPromise = tryLoad(orderImages(), 0)
      .then(function (img) {
        sourceImg = img;
        prewarmed = !!sourceImg;
        if (!prewarmed) mark('error');
        return prewarmed;
      })
      .catch(function () {
        mark('error');
        return false;
      });
    return prewarmPromise;
  }

  function blit(): void {
    if (!frame) return;
    ctx.putImageData(frame, 0, 0);
  }

  /* ------------------------------------------------------------ 渲染循环 */

  /* 固定 30Hz 的循环本体在 loop.ts 的 fixedLoop()：rAF 只负责把时间攒
     起来，攒够一个 STEP_MS 才调一次 tick()，60Hz / 120Hz 屏上的组装时长
     完全一致；单帧 dt 上限 / 补拍上限 / 暂停语义也都在那边。这里的语义：
     - alive：hidden / 已退出 / 帧没建好都算「不该活着」，由它统一停循环
       （visibilitychange 恢复时重新 startLoop()，不补后台积压的帧）；
     - tick：引擎返回 0（落定且无漂浮）时标记 settled 并就此停住。
     loop 在 startBuild 时才创建；在此之前 startLoop / stopLoop 都是空操作
     （enter() 先置 active=true，用户可能在 prewarm 完成前就点击退出）。 */
  function startLoop(): void {
    if (loop) loop.start();
  }

  function stopLoop(): void {
    if (loop) loop.stop();
  }

  function makeLoop(): void {
    loop = fixedLoop(STEP_MS, {
      alive: function (): boolean {
        return !disposed && active && !!frame && !!eng && !document.hidden;
      },
      tick: function (): boolean {
        const busy = eng!.tick() !== 0;
        if (!busy && !settled) {
          settled = true;
          floatingOn = false;
          mark('settled');
        }
        return busy;
      },
      draw: blit,
    });
    loop.start();
  }

  /* ------------------------------------------------------------ 进入 / 退出 */

  function fail(engine?: string): void {
    mark(engine || 'error');
    active = false;
    building = false;
    settled = false;
    floatingOn = false;
    root.classList.remove('pt-bg-on');
    stopLoop();
  }

  function drawStatic(): void {
    const m = metrics();
    const comp = compose(sourceImg!, m.w, m.h);
    canvas.width = m.w;
    canvas.height = m.h;
    ctx.clearRect(0, 0, m.w, m.h);
    ctx.drawImage(comp, 0, 0);
    root.classList.add('pt-bg-on');
    building = false;
    floatingOn = false;
  }

  function startBuild(): void {
    if (disposed || !active || !eng || !sourceImg) {
      building = false;
      return;
    }
    const m = metrics();
    const comp = compose(sourceImg, m.w, m.h);
    let rgba: Uint8ClampedArray;
    try {
      rgba = comp.getContext('2d')!.getImageData(0, 0, m.w, m.h).data;
    } catch {
      fail('error');
      return;
    }

    canvas.width = m.w;
    canvas.height = m.h;

    const rc = eng.build(rgba, m.w, m.h, m.w, m.h, m.pitch, RATIO, 1.0, 1.0, MAX_PARTICLES, 1);
    if (rc !== 0) {
      fail('error');
      return;
    }

    frame = makeFrame(eng);
    if (!frame) {
      fail('error');
      return;
    }

    // 诊断：实际粒子数 / 采样步长 / 边长（2px 网格下确认没被 maxParticles 推粗）
    root.dataset.ptParticles = String(eng.particleCount());
    root.dataset.ptBlock = String(eng.sampleStep());
    root.dataset.ptSize = String(eng.particleSize());

    // 随机放行：窗口内每颗粒子只在自己那一拍之后才出现 / 起跑。
    eng.assembleOn(ASSEMBLE_MS / STEP_MS);

    // 持续漂浮：必须在 build 之后、第一帧之前。floatOn 让 tick() 永远返回 1，
    // 所以 30Hz 的循环会一直跑，直到 exit() / 切后台。amp 写 CSS px，
    // 内部乘 backing 缩放（1440 下 scale = 1）。
    if (FLOAT_AMP > 0) {
      eng.floatOn(FLOAT_AMP * m.scale, FLOAT_PERIOD / STEP_MS);
      floatingOn = true;
    }

    // 先 tick 一帧再显示，避免淡入的第一帧是全透明的；这一次 tick 同时把
    // 随机闸门推进一格、让漂浮开始积分。
    eng.tick();
    blit();
    root.classList.add('pt-bg-on');
    mark('wasm');
    building = false;
    makeLoop();

    // 组装窗口 + 弹簧尾巴走完后，把诊断标记从 wasm 换成 floating。
    clearTimeout(assembleTimer);
    assembleTimer = window.setTimeout(function () {
      if (active && floatingOn) mark('floating');
    }, ASSEMBLE_MS + 2500);
  }

  function enter(): void {
    if (disposed || active || done || saveData) return;
    done = true;
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = 0;
    }
    active = true;
    settled = false;
    building = true;
    floatingOn = false;
    void prewarm().then(function (ok) {
      if (disposed || !active) return;
      if (!ok) {
        fail('error');
        return;
      }
      if (reduced) {
        drawStatic();
        mark('reduced');
        return;
      }
      startBuild();
    });
  }

  function exit(): void {
    if (!active) return;
    clearPointer();
    active = false;
    settled = false;
    building = false;
    floatingOn = false;
    stopLoop();
    root.classList.remove('pt-bg-on');
    if (hideTimer) clearTimeout(hideTimer);
    // 等淡出走完再抹帧：否则淡出中途会先变成透明，像闪了一下
    hideTimer = window.setTimeout(function () {
      hideTimer = 0;
      if (active) return;
      frame = null;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }, hideMs() + 60);
  }

  /* ------------------------------------------------------------ 空闲计时 */

  /* 每 250ms 看一次「最后一次输入到现在」——比每次 pointermove 都重建
     setTimeout 便宜，也不会被高频 mousemove 拖慢。 */
  function checkIdle(): void {
    idleTimer = 0;
    if (disposed || done) return;
    if (saveData) {
      mark('save-data');
      return;
    }
    if (!document.hidden) {
      const idle = performance.now() - lastActivity;
      if (idle >= PREWARM_MS) void prewarm();
      if (idle >= IDLE_MS) {
        enter();
        return;
      }
    }
    idleTimer = window.setTimeout(checkIdle, 250);
  }

  function scheduleIdle(): void {
    if (!idleTimer) idleTimer = window.setTimeout(checkIdle, 250);
  }

  function noteActivity(): void {
    if (!disposed && !done) lastActivity = performance.now();
  }

  /* ------------------------------------------------------------ 输入 / 退出 */

  /* 把指针位置换算到 backing px，交给引擎的斥力场。半径内的粒子会在
     随后的 tick 里被推离指针；指针离开（或下一次移动出界）时
     clearPointer()，弹簧再把它们送回去。坐标 / 半径都是 backing px，
     乘缩放后屏幕上的观感与 CSS px 一致。 */
  function pointerAt(e: PointerEvent): { x: number; y: number; s: number } | null {
    if (!eng) return null;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
      return null;
    }
    const sx = canvas.width / r.width;
    const sy = canvas.height / r.height;
    const s = (sx + sy) * 0.5;
    const x = (e.clientX - r.left) * sx;
    const y = (e.clientY - r.top) * sy;
    eng.pointerSet(x, y, SCATTER_RADIUS * s, SCATTER_POWER * s);
    return { x: x, y: y, s: s };
  }

  function clearPointer(): void {
    eng.pointerClear();
  }

  /* 鼠标移动只把粒子推开，不关闭屏保；只有 pointerdown / 按键退出。 */
  function onPointerMove(e: PointerEvent): void {
    if (!active) {
      noteActivity();
      return;
    }
    const p = pointerAt(e);
    if (!p) clearPointer();
  }

  function onPointerDown(): void {
    if (active) {
      exit();
      return;
    }
    noteActivity();
  }

  function onPassive(): void {
    if (!active) noteActivity();
  }

  /* wake 层的 pointerdown / touchstart：关闭屏保；吞掉紧随其后的一次
     click：pointerdown 被取消后浏览器仍可能补发 click，而那时 wake 层
     已经被摘掉，点击就会落到下面的链接上。 */
  function closeScreen(e: Event): void {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    swallowClick = true;
    if (swallowTimer) clearTimeout(swallowTimer);
    swallowTimer = window.setTimeout(function () {
      swallowClick = false;
      swallowTimer = 0;
    }, 700);
    exit();
  }

  /* 滚轮 / 触摸滚动只被吞掉，不关闭屏保 —— 用户明确要求「点击才关闭」。 */
  function blockScroll(e: Event): void {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
  }

  /* 捕获阶段吞掉 closeScreen 摘层后补发的 click。 */
  function onWindowClickCapture(e: MouseEvent): void {
    if (!swallowClick) return;
    swallowClick = false;
    e.preventDefault();
    e.stopPropagation();
  }

  /* 键盘：组合键 / F5 / F12 交给浏览器（别把刷新、地址栏、DevTools 锁死）；
     其余按键在屏保中只负责关掉屏保（捕获阶段），避免键盘用户被困住。 */
  function onKeydownCapture(e: KeyboardEvent): void {
    if (active) {
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== 'F5' && e.key !== 'F12';
      if (plain) {
        e.preventDefault();
        e.stopPropagation();
      }
      exit();
      return;
    }
    noteActivity();
  }

  function onResize(): void {
    if (active) {
      exit();
      return;
    }
    noteActivity();
  }

  function onPointerLeaveDoc(): void {
    clearPointer();
  }

  function onVisibilityChange(): void {
    if (document.hidden) {
      clearPointer();
      stopLoop();
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = 0;
      }
      return;
    }
    // 回来重新计 24 秒，不搞「切回来突然出现」
    lastActivity = performance.now();
    if (active && !settled) startLoop();
    else if (!active && !done) scheduleIdle();
  }

  wake.addEventListener('pointerdown', closeScreen, { passive: false });
  wake.addEventListener('touchstart', closeScreen, { passive: false });
  wake.addEventListener('wheel', blockScroll, { passive: false });
  wake.addEventListener('touchmove', blockScroll, { passive: false });
  wake.addEventListener('pointerleave', clearPointer);

  window.addEventListener('click', onWindowClickCapture, true);
  window.addEventListener('keydown', onKeydownCapture, true);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('wheel', onPassive, { passive: true });
  window.addEventListener('touchstart', onPassive, { passive: true });
  window.addEventListener('touchmove', onPassive, { passive: true });
  window.addEventListener('scroll', onPassive, { passive: true });
  window.addEventListener('resize', onResize);
  document.addEventListener('pointerleave', onPointerLeaveDoc);
  document.addEventListener('visibilitychange', onVisibilityChange);

  /* ------------------------------------------------------------ 启动 */

  mark('waiting');
  if (!document.hidden) scheduleIdle();

  // 开发用：?pt-bg=now 直接进待机，省得每次等 24 秒
  if (DEBUG) {
    lastActivity = -1e9;
    setTimeout(enter, 50);
  }

  return function (): void {
    disposed = true;
    if (active) exit();
    stopLoop();
    if (idleTimer) clearTimeout(idleTimer);
    if (hideTimer) clearTimeout(hideTimer);
    if (swallowTimer) clearTimeout(swallowTimer);
    clearTimeout(assembleTimer);
    root.classList.remove('pt-bg-on');

    wake.removeEventListener('pointerdown', closeScreen);
    wake.removeEventListener('touchstart', closeScreen);
    wake.removeEventListener('wheel', blockScroll);
    wake.removeEventListener('touchmove', blockScroll);
    wake.removeEventListener('pointerleave', clearPointer);

    window.removeEventListener('click', onWindowClickCapture, true);
    window.removeEventListener('keydown', onKeydownCapture, true);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('wheel', onPassive);
    window.removeEventListener('touchstart', onPassive);
    window.removeEventListener('touchmove', onPassive);
    window.removeEventListener('scroll', onPassive);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('pointerleave', onPointerLeaveDoc);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
