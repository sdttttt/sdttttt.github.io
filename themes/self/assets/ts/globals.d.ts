/* ---------------------------------------------------------------------------
 * 全局类型：这些脚本是 <script> 直接加载的**经典脚本**（不是 ES 模块），
 * 彼此只通过 window 上的 `ptWasm` 共享，所以类型也声明在全局里。
 * ------------------------------------------------------------------------- */

/** Rust 引擎的导出（裸 C-ABI，没有 wasm-bindgen 胶水） */
interface PtWasmExports {
  readonly memory: WebAssembly.Memory;

  /* 生命周期 */
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  build(
    ptr: number,
    imgW: number,
    imgH: number,
    canvasW: number,
    canvasH: number,
    pitch: number,
    sizeRatio: number,
    fitW: number,
    fitH: number,
    maxParticles: number,
    grain: number,
  ): number;
  tick(): number;
  settle(): void;
  resize(w: number, h: number, pitch: number): number;

  /* 动画开关（都是可选：老版本 wasm 没有） */
  ripple_on?(ax: number, ay: number, wavelength: number, period: number, mode: number): number;
  wobble_on?(ax: number, ay: number): number;
  seed_on?(seed: number): number;
  jitter_on?(amp: number): number;
  size_jitter_on?(amp: number): number;
  assemble_on?(frames: number): void;
  float_on?(amp: number, periodFrames: number): void;
  pointer_set?(x: number, y: number, radius: number, power: number): void;
  pointer_clear?(): void;

  /* framebuffer / 诊断 */
  fb_ptr(): number;
  fb_len(): number;
  fb_width(): number;
  fb_height(): number;
  particle_count?(): number;
  sample_step?(): number;
  particle_size?(): number;
}

/** 共享 wasm 加载器 + 公共工具（assets/js/pt-wasm.js 挂在 window 上；
 *  幂等 —— 同页被第二个 <script> 再次执行时保留首次实例） */
interface PtWasmLoader {
  /** 浏览器是否支持 WebAssembly 及所需的编译入口 */
  readonly supported: boolean;
  module(url: string): Promise<WebAssembly.Module>;
  /** 每次调用返回一个全新的 instance（内存互不干扰） */
  instance(url: string): Promise<PtWasmExports>;
  /** 引擎核心导出白名单（动画开关都是可选，不在检查之列） */
  coreExports(e: PtWasmExports): boolean;
  /** framebuffer → ImageData 视图；必须在 build()/resize() 之后调用 */
  makeFrame(e: PtWasmExports): ImageData | null;
  /** 用户偏好探测：reduce-motion / 省流量（探测失败按 false 处理） */
  prefers(): { reduced: boolean; saveData: boolean };
  /** 解码一张图片（decoding=async） */
  loadImage(src: string): Promise<HTMLImageElement>;
  /** 读 <script type="application/json"> 配置；缺元素 / 坏 JSON / 非对象 → {} */
  readJSON(el: HTMLElement | null): Record<string, unknown>;
  /** 配置里的字符串数组（如 images）：非数组一律 [] */
  asStringArray(v: unknown): string[];
  /** 固定步长渲染循环（行为契约见 pt-wasm.ts 的 fixedLoop 注释） */
  fixedLoop(stepMs: number, options: PtLoopOptions): PtLoop;
}

/** fixedLoop 的选项 */
interface PtLoopOptions {
  /** 循环是否还该活着；false 时停住（不再排帧），start() 也会拒绝 */
  alive(): boolean;
  /** 一个固定步长的物理推进；返回 false = 引擎静止，循环停住 */
  tick(): boolean;
  /** 有 tick 的那一帧结束后的渲染（ticks === 0 的帧不调用） */
  draw(): void;
  /** 可选：本帧暂停（跳过物理、重置累加器，但继续排帧） */
  suspended?(): boolean;
}

/** fixedLoop 的句柄；start / stop 都幂等 */
interface PtLoop {
  start(): void;
  stop(): void;
}

interface Window {
  ptWasm?: PtWasmLoader;
}

/** 省流量模式：navigator.connection 不是标准 lib.dom 的一部分 */
interface NetworkInformationLike {
  readonly saveData?: boolean;
}

interface Navigator {
  readonly connection?: NetworkInformationLike;
}

/* ---------------------------------------------------------------------------
 * 页面配置：都是模板写进 <script type="application/json"> 的，字段与
 * partials 里的 JSON 一一对应。全部可选 —— 脚本里每一项都有默认值。
 * ------------------------------------------------------------------------- */

/** <script id="pt-config"> —— /particles/ 页的两个引擎共用 */
interface PtParticlesConfig {
  images?: string[];
  targetCount?: number;
  sizeRatio?: number;
  pitchCss?: number;
  dprCap?: number;
  fitW?: number;
  fitH?: number;
  maxParticles?: number;
  grain?: boolean;
  /** 纯 Canvas 2D 降级脚本的 URL */
  fallback?: string;
  wasm?: string;
}

/** <script id="pt-title-config"> —— 首页 hero 标题 */
interface PtTitleConfig {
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
  wasm?: string;
}

/** <script id="pt-bg-config"> —— 待机屏保 */
interface PtBgConfig {
  images?: string[];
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
  wasm?: string;
}
