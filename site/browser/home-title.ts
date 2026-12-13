/**
 * 首页 hero 标题：字形蒙版 → 粒子 → 像海浪一样漫浮。
 * 由 components/HomeTitle.tsx（client）挂载，元素与配置都从组件传入
 * （旧 #pt-title-config JSON 与 window.ptEngine / window.ptWasm 契约退役）。
 *
 * 数据流
 *   1. 标题文字只存在于 DOM（.home-title__text），从这里读 textContent；
 *      字体 / 字号 / 字重 / 颜色也全部从它的 computed style 读 —— 样式只有一个
 *      来源（custom.css 的像素栈），这里不重复硬编码。
 *   2. 用离屏 canvas 把字形画成一张透明底 RGBA 蒙版（设备像素，1:1），
 *      额外描一圈 ink 宽的边：引擎按 alpha > 128 每 PITCH 个像素采样一次，
 *      像素字体的细横画不补一点墨就会漏在采样格之间。
 *   3. 蒙版喂给引擎（build）→ 粒子目标位就是蒙版上的不透明像素。
 *   4. **立刻 settle()**：标题画布很小，而 build() 会把粒子撒到 2.4 倍画布外，
 *      直接交叉淡入会先出现「文字没了、粒子还在几百 px 外」的空窗。所以这里
 *      不要飞入动画，改用「文字淡出 / 粒子淡入」作为入场（CSS 过渡）。
 *   5. rippleOn(..., mode 2) 打开沿 x 的行波：每颗粒子沿一个很扁的椭圆轨道
 *      转圈（横向 sin、纵向 cos），整体是一道从左向右滚过去的浪。
 *   6. 固定 30Hz：rAF 只攒时间，攒够 1/30s 才 tick + putImageData 一次。
 *
 * 为什么不用 DOM 文字做「背后一层」：粒子是独立方块、有缝隙，文字透出来会
 * 变成重影。文字只是无障碍 / SEO / 无 JS 的兜底，粒子生效后由 CSS 淡出。
 *
 * 降级
 *   - 无 JS / 模块抛错：纯文字，页面不受影响（canvas 默认 opacity 0）。
 *   - build 失败：保持纯文字并标 error。
 *   - prefers-reduced-motion：渲染一帧静态粒子，不启动波浪、不跑循环。
 *   - saveData：不启动粒子，保持纯文字。
 *   - ?pt-title=off：强制纯文字（调试 / 截图对比用）。
 *
 * 暂停：标签页隐藏、标题滚出视口、待机屏保盖住页面（html.pt-bg-on）时跳过
 * tick；恢复时重置时间累加器，不会一次补上几十帧。
 *
 * cleanup（StrictMode 双调用安全）：停 30Hz 循环、断开 MutationObserver /
 * IntersectionObserver、摘 resize 监听、清掉防抖定时器；字体等待中被清理
 * 则直接放弃 init。
 *
 * 调试：html[data-pt-title] = waiting / reduced / save-data / error / off；
 * html[data-pt-title-particles|step|size|jitter|sizeJitter|wobble] 是引擎的
 * 实际粒子数 / 采样步长 / 边长 / 目标位抖动 / 边长抖动 / 微动幅度（设备 px）。
 */

import { createEngine, type EngineInstance } from './engine.ts';
import { fixedLoop, type Loop } from './loop.ts';
import { makeFrame, prefers } from './util.ts';

/** 原 #pt-title-config JSON 的字段（全部可选，脚本里每项都有默认值） */
export interface HomeTitleConfig {
  pitchCss?: number;
  sizeRatio?: number;
  maxParticles?: number;
  dprCap?: number;
  ink?: number;
  waveAmpX?: number;
  waveAmpY?: number;
  wavelength?: number;
  wavePeriod?: number;
  jitter?: number;
  sizeJitter?: number;
  wobbleAmpX?: number;
  wobbleAmpY?: number;
}

export interface HomeTitleEls {
  /** h1.home-title */
  host: HTMLElement;
  /** span.home-title__text（文字与 computed style 的唯一来源） */
  text: HTMLElement;
  /** canvas.home-title__canvas */
  canvas: HTMLCanvasElement;
}

interface Geometry {
  w: number;
  h: number;
  dpr: number;
}

interface TitleStyle {
  weight: string;
  family: string;
  size: number;
  color: string;
  spacing: string;
}

export function initHomeTitle(els: HomeTitleEls, cfgRaw: HomeTitleConfig): () => void {
  const { host, text: textEl, canvas } = els;
  if (!canvas.getContext) return () => {};

  const root = document.documentElement;

  function mark(state: string): void {
    root.dataset.ptTitle = state;
  }

  if (/(?:^|[?&])pt-title=off(?:&|$)/.test(window.location.search)) {
    mark('off');
    return () => {};
  }

  const TITLE = (textEl.textContent || '').replace(/\s+/g, ' ').trim();
  if (!TITLE) {
    mark('off');
    return () => {};
  }

  const eng: EngineInstance = createEngine();

  const cfg = cfgRaw;
  const PITCH_CSS = (cfg.pitchCss || 0) > 0 ? cfg.pitchCss! : 2;
  const RATIO = (cfg.sizeRatio || 0) > 0 ? cfg.sizeRatio! : 0.8;
  const MAX_PARTICLES = Math.max(1000, cfg.maxParticles || 60000);
  const DPR_CAP = (cfg.dprCap || 0) > 0 ? cfg.dprCap! : 2;
  const INK = cfg.ink != null && cfg.ink >= 0 ? cfg.ink : 0.6;
  const AMP_X = cfg.waveAmpX != null && cfg.waveAmpX >= 0 ? cfg.waveAmpX : 0.8;
  const AMP_Y = cfg.waveAmpY != null && cfg.waveAmpY >= 0 ? cfg.waveAmpY : 2.2;
  const WAVELENGTH = (cfg.wavelength || 0) > 0 ? cfg.wavelength! : 140;
  const WAVE_PERIOD = (cfg.wavePeriod || 0) > 0 ? cfg.wavePeriod! : 4200;
  const JITTER = cfg.jitter != null && cfg.jitter >= 0 ? cfg.jitter : 1;
  const SIZE_JITTER = cfg.sizeJitter != null && cfg.sizeJitter >= 0 ? cfg.sizeJitter : 0.45;
  const WOBBLE_X = cfg.wobbleAmpX != null && cfg.wobbleAmpX >= 0 ? cfg.wobbleAmpX : 0.6;
  const WOBBLE_Y = cfg.wobbleAmpY != null && cfg.wobbleAmpY >= 0 ? cfg.wobbleAmpY : 0.9;

  /* 每次打开换一把随机种子。
     引擎里点阵的落点、边长、微动相位都取自「按采样格坐标取哈希」这条序列 ——
     同一个格子永远给同一个值，换一把种子才是另一套随机排布。用坐标而不是粒子
     索引，是因为索引会随蒙版变化而平移（深色下文字颜色不同，gamma 校正的抗锯齿
     会让几个格子的 alpha 翻到采样阈值另一侧），那样换主题时点阵会轻微重洗。
     不播种时序列也是确定的，于是每次刷新标题都长得一模一样。 */
  function randomSeed(): number {
    let s = 0;
    try {
      if (window.crypto && window.crypto.getRandomValues) {
        const buf = new Uint32Array(1);
        window.crypto.getRandomValues(buf);
        s = buf[0]! >>> 0;
      }
    } catch {
      s = 0;
    }
    if (!s && typeof Math.random === 'function') {
      s = (Math.random() * 0xffffffff) >>> 0;
    }
    return s || 1; // 0 是「不播种」的保留值
  }
  const SEED = randomSeed();
  root.dataset.ptTitleSeed = String(SEED);

  // 固定仿真步长：波浪周期与暂停恢复都按这个速率换算 / 对齐。
  const STEP_MS = 1000 / 30;

  const prefs0 = prefers();
  const reduced = prefs0.reduced;
  const saveData = prefs0.saveData;

  if (saveData) {
    mark('save-data');
    return () => {};
  }

  const ctx = canvas.getContext('2d')!;
  let frame: ImageData | null = null;
  let loop: Loop | null = null; // 30Hz 行波循环（init 成功后创建）
  let visible = true;
  let disposed = false;
  const current: Geometry = { w: 0, h: 0, dpr: 1 };
  let resizeTimer = 0;
  const cleanups: (() => void)[] = [];

  /* ------------------------------------------------------------ 几何 / 样式 */

  /* 画布盒子由 CSS 决定（左右贴齐 h1，上下各外扩 0.6rem 给波浪留空间）。
     注意不能给 canvas 用 display:none —— 那样 getBoundingClientRect() 全是 0，
     JS 永远量不到尺寸。默认态是 opacity:0。 */
  function geometry(): Geometry {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    return {
      w: Math.max(1, Math.round(rect.width * dpr)),
      h: Math.max(1, Math.round(rect.height * dpr)),
      dpr: dpr,
    };
  }

  function styleInfo(): TitleStyle {
    const cs = window.getComputedStyle(textEl);
    return {
      weight: cs.fontWeight || '400',
      family: cs.fontFamily || 'serif',
      size: parseFloat(cs.fontSize) || 48,
      color: cs.color || '#000',
      spacing: cs.letterSpacing || 'normal',
    };
  }

  /* 把标题画成透明底的字形蒙版。颜色用 currentColor 的 computed 值：
     深色模式下文字是白的，粒子也跟着是白的，重建时不需要另一套配色。 */
  function renderMask(g: Geometry, st: TitleStyle): Uint8ClampedArray | null {
    const off = document.createElement('canvas');
    off.width = g.w;
    off.height = g.h;
    const c = off.getContext('2d', { willReadFrequently: true });
    if (!c) return null;

    let size = st.size * g.dpr;
    function applyFont(px: number): void {
      c!.font = st.weight + ' ' + px.toFixed(2) + 'px ' + st.family;
      if ('letterSpacing' in c!) {
        (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = st.spacing;
      }
    }
    applyFont(size);

    // 站名变长时按宽度缩字号；标题文字本身仍是 DOM 里的那一份。
    let m = c.measureText(TITLE);
    const maxW = g.w - 4;
    if (m.width > maxW && m.width > 0) {
      size *= maxW / m.width;
      applyFont(size);
      m = c.measureText(TITLE);
    }

    c.fillStyle = st.color;
    c.strokeStyle = st.color;
    c.lineJoin = 'round';
    c.lineWidth = Math.max(0, INK) * g.dpr * 2;
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';

    // 与 DOM 文字共用**同一条基线**：布局用 line-height 与字体 ascent/descent
    // 算半行距，canvas 里按同一基线落笔，0.35s 交叉淡入时不会上下跳。
    // （旧做法把墨迹包围盒在画布居中，实测粒子比 DOM 文字高 3.4 CSS px ——
    // 画布上下各外扩了 0.6rem，而 CJK 字形在行盒里并不居中。）
    const asc = m.fontBoundingBoxAscent;
    const desc = m.fontBoundingBoxDescent;
    const lh = parseFloat(window.getComputedStyle(textEl).lineHeight);
    let y: number;
    if (isFinite(asc) && isFinite(desc) && isFinite(lh)) {
      const spanTop = textEl.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
      y = spanTop * g.dpr + ((lh - (asc + desc) / g.dpr) / 2) * g.dpr + asc;
    } else {
      // 老浏览器没有 fontBoundingBox*：退回墨迹居中，只是可能差 1–2px。
      const iAsc = m.actualBoundingBoxAscent;
      const iDesc = m.actualBoundingBoxDescent;
      y = g.h / 2;
      if (isFinite(iAsc) && isFinite(iDesc)) y += (iAsc - iDesc) / 2;
    }
    const x = 2;

    if (c.lineWidth > 0) c.strokeText(TITLE, x, y);
    c.fillText(TITLE, x, y);

    try {
      return c.getImageData(0, 0, g.w, g.h).data;
    } catch {
      return null;
    }
  }

  /* ------------------------------------------------------------ 引擎 */

  function buildEngine(g: Geometry, st: TitleStyle): boolean {
    const rgba = renderMask(g, st);
    if (!rgba) return false;

    canvas.width = g.w;
    canvas.height = g.h;

    // 蒙版与画布同尺寸、fit 1:1：pitch 直接就是画布上的采样间距，
    // step = round(pitch)，粒子边长 = floor(step × ratio)。
    //
    // 小字号特例（当前 6rem / 4.5rem 不会触发，留给更小的自定义字号）：
    // 1.5px 网格在 dpr 2 下是 step 3 / 边长 2，36px 左右的细横画只占
    // 2–3 个设备像素，采出来会碎成噪点；step 2 的 1px 圆点又太淡。所以这时
    // 退到 **2px 无缝网格**（step 2、边长 2）：方块彼此相接、仍是逐粒子点阵，
    // 但字形可辨。桌面 96px / 窄屏 72px（step 3 / 边长 2）与 dpr 3 手机
    // （step 5 / 边长 4）都保留缝隙。
    const dense = st.size < 40 && g.dpr >= 2 && Math.round(PITCH_CSS * g.dpr) <= 3;
    const pitchDev = dense ? 2 : PITCH_CSS * g.dpr;
    const ratio = dense ? 1 : RATIO;
    // 播种：把「按格子坐标取哈希」的序列换成这一页的随机种子，落点 / 边长 /
    // 微动相位随之换一套。须在 build 之前（引擎在 make 时快照种子）。
    eng.seedOn(SEED);
    const rc = eng.build(rgba, g.w, g.h, g.w, g.h, pitchDev, ratio, 1, 1, MAX_PARTICLES, 0);
    if (rc !== 0) return false;

    // 打散严格网格：给每颗粒子的目标位加一次抖动（build 后、settle 前）。
    // 偏移取自带种子的哈希，所以每次打开落点都不同；同一页面内重建时
    // 种子不变，点阵保持原样。设备像素下限 1，dpr 1 的屏幕上也能看出参差；
    // 0 则保持原来的整齐点阵。
    if (JITTER > 0) {
      const jitterDev = Math.max(1, JITTER * g.dpr);
      if (eng.jitterOn(jitterDev) === 1) {
        root.dataset.ptTitleJitter = String(jitterDev);
      }
    }

    // 随机边长：不再是一水儿的 2px 方块。设备像素下限 0.6，dpr 1 也有一点参差。
    if (SIZE_JITTER > 0) {
      const sizeJitterDev = Math.max(0.6, SIZE_JITTER * g.dpr);
      if (eng.sizeJitterOn(sizeJitterDev) === 1) {
        root.dataset.ptTitleSizeJitter = String(sizeJitterDev);
      }
    }

    frame = makeFrame(eng); // build 会重新分配 fb，视图要跟着重建
    if (!frame) return false;

    root.dataset.ptTitleParticles = String(eng.particleCount());
    root.dataset.ptTitleStep = String(eng.sampleStep());
    root.dataset.ptTitleSize = String(eng.particleSize());
    return true;
  }

  /* 落位 + 开波 + 画第一帧。rebuild（缩放 / 换主题）也走这里：
     重建后粒子位置与首次一致（同一种子），settle() 直接摆到目标位，
     不重播飞入。 */
  function arm(g: Geometry): boolean {
    if (!frame || !eng) return false;
    eng.settle();
    if (!reduced) {
      eng.rippleOn(
        AMP_X * g.dpr,
        AMP_Y * g.dpr,
        WAVELENGTH * g.dpr,
        WAVE_PERIOD / STEP_MS,
        2,
      );
    }
    // 逐粒子微动叠加在行波上：每颗点按自己的相位轻轻呼吸。
    if (!reduced && (WOBBLE_X > 0 || WOBBLE_Y > 0)) {
      const wobX = WOBBLE_X * g.dpr;
      const wobY = WOBBLE_Y * g.dpr;
      if (eng.wobbleOn(wobX, wobY) === 1) {
        root.dataset.ptTitleWobble = wobX.toFixed(2) + ',' + wobY.toFixed(2);
      }
    }
    eng.tick();
    ctx.putImageData(frame, 0, 0);
    return true;
  }

  /* ------------------------------------------------------------ 渲染循环 */

  /* 30Hz 固定步长的循环本体在 loop.ts 的 fixedLoop()；这里的语义：
     - alive：引擎还没建好（eng/frame 为空）时停；
     - suspended：标签页隐藏 / 标题滚出视口 / 待机屏保盖住页面 —— 跳过物理、
       重置累加器，但循环继续排帧，恢复时从零攒时间（不补帧）；
     - tick 恒返回 true：行波永远在跑，循环不自停（页面卸载才是终点）。 */
  function paused(): boolean {
    if (document.hidden || !visible) return true;
    return root.classList.contains('pt-bg-on');
  }

  /* 创建即启动（只在 init 成功路径上调用一次；rebuild 不重建循环 ——
     行波参数在 arm() 里重新开，循环本身不用动）。 */
  function makeLoop(): void {
    if (disposed) return;
    loop = fixedLoop(STEP_MS, {
      alive: function (): boolean {
        return !disposed && !!eng && !!frame;
      },
      suspended: paused,
      tick: function (): boolean {
        eng!.tick();
        return true;
      },
      draw: function (): void {
        if (frame) ctx.putImageData(frame, 0, 0);
      },
    });
    loop.start();
  }

  /* ------------------------------------------------------------ 初始化 */

  function init(): void {
    if (disposed) return;
    const g = geometry();
    current.w = g.w;
    current.h = g.h;
    current.dpr = g.dpr;
    if (!buildEngine(g, styleInfo())) {
      mark('error');
      return;
    }
    if (!arm(g)) {
      mark('error');
      return;
    }
    mark(reduced ? 'reduced' : 'wasm');
    host.classList.add('is-particle');
    if (!reduced) makeLoop();
  }

  /* ------------------------------------------------------------ 重建 */

  function rebuild(force: boolean): void {
    if (disposed || !eng || !frame) return;
    const g = geometry();
    if (!force && g.w === current.w && g.h === current.h && g.dpr === current.dpr) return;
    current.w = g.w;
    current.h = g.h;
    current.dpr = g.dpr;
    if (!buildEngine(g, styleInfo())) {
      mark('error');
      host.classList.remove('is-particle');
      return;
    }
    if (!arm(g)) {
      mark('error');
      host.classList.remove('is-particle');
      return;
    }
    if (reduced) mark('reduced');
    else mark('wasm');
  }

  /* ------------------------------------------------------------ 监听 */

  function onResize(): void {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      rebuild(false);
    }, 150);
  }
  window.addEventListener('resize', onResize);
  cleanups.push(function () {
    clearTimeout(resizeTimer);
    window.removeEventListener('resize', onResize);
  });

  // 深色切换：文字颜色变了，字形蒙版必须重画（不能只改 canvas 的 CSS）。
  // 同时监听 class 的 pt-bg-on 变化，但只在 dark 真正翻转时才重建。
  if ('MutationObserver' in window) {
    let isDark = root.classList.contains('dark');
    const mo = new MutationObserver(function () {
      const next = root.classList.contains('dark');
      if (next === isDark) return;
      isDark = next;
      rebuild(true);
    });
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
    cleanups.push(function () {
      mo.disconnect();
    });
  }

  // 滚出视口（首页标题通常在最上面，滚下去就看不到）→ 暂停 tick。
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      function (entries) {
        visible = entries[0]!.isIntersecting;
      },
      { threshold: 0 },
    );
    io.observe(host);
    cleanups.push(function () {
      io.disconnect();
    });
  }

  /* ------------------------------------------------------------ 启动 */

  mark('waiting');
  const fontsReady =
    document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  fontsReady.then(init, function () {
    if (!disposed) mark('error');
  });

  return function (): void {
    disposed = true;
    if (loop) loop.stop();
    for (const fn of cleanups) fn();
    cleanups.length = 0;
  };
}
