/* ---------------------------------------------------------------------------
 * 全局类型：这些脚本是 <script> 直接加载的**经典脚本**（不是 ES 模块），
 * 彼此只通过 window 上的 `ptWasm`（共享工具）与 `ptEngine`（粒子引擎工厂）
 * 共享，所以类型也声明在全局里。
 * ------------------------------------------------------------------------- */

/**
 * 纯 TS 粒子引擎实例（assets/js/pt-engine.js，window.ptEngine.create() 造）。
 * 2026-12-13 前这里是 Rust/wasm 的 PtWasmExports（裸 C-ABI 导出面），接口
 * 形状与语义一一对应地翻译成了方法；差异：
 *   - 不再有 alloc/dealloc / fb_ptr / fb_len —— build 直接收 Uint8Array，
 *     framebuffer 暴露为只读的 `fb`（每次 build 后引用会换，消费方重建 ImageData）；
 *   - 方法名 camelCase（rippleOn / floatOn / pointerSet …）；
 *   - 与 JS 同版本发布，不存在「老 wasm 缺导出」的防御需求。
 */
interface PtEngineInstance {
  /** 帧缓冲（设备像素 RGBA）；每次 build() / resize() 后引用更换 */
  readonly fb: Uint8ClampedArray;
  /** 返回 0 = 成功，<0 = 参数非法（非法时不替换当前状态） */
  build(
    src: Uint8Array | Uint8ClampedArray,
    sw: number,
    sh: number,
    cw: number,
    ch: number,
    pitch: number,
    ratio: number,
    fitW: number,
    fitH: number,
    maxParticles: number,
    sizeMode: number,
  ): number;
  /** 按新画布重建布局（复用缓存的源图），保留漂浮 / 水波 / 指针状态 */
  resize(cw: number, ch: number, pitch: number): number;
  /** 推进一帧：物理积分 + 光栅化。1 = 还在动，0 = 已静止 */
  tick(): number;
  /** 直接放到目标位并渲染成品帧（reduced-motion / 静态） */
  settle(): void;

  /* 动画开关（build 之后调用） */
  /** 播种「按采样格坐标取哈希」的序列；**须在 build() 之前调用** */
  seedOn(seed: number): number;
  /** 目标位确定性抖动（一次性，重复调用幂等） */
  jitterOn(amp: number): number;
  /** 逐粒子随机边长；0 = 清掉回到统一大小 */
  sizeJitterOn(amp: number): number;
  /** 逐粒子独立相位的微动（可与 rippleOn 同时开） */
  wobbleOn(ampX: number, ampY: number): number;
  /** 常驻漂浮（简谐；与水波互斥）。period 单位是帧 */
  floatOn(amp: number, period: number): number;
  floatOff(): number;
  /** 常驻水波。mode：0 = 横向剪切、1 = 径向涟漪、2 = 向右行波。period 单位是帧 */
  rippleOn(
    ampX: number,
    ampY: number,
    wavelength: number,
    period: number,
    mode: number,
  ): number;
  rippleOff(): number;
  /** 随机放行闸门（屏保组装）：frames 帧内按索引哈希陆续放出粒子 */
  assembleOn(frames: number): void;
  /** 显现闸门（自上而下逐行显现；当前站点无人调用，保留备用） */
  wipeOn(drop: number, frames: number, band: number): number;
  wipeOff(): number;

  /* 交互力 */
  /** 从 (x, y) 向外的一次性径向冲量；返回受影响粒子数 */
  burst(x: number, y: number, radius: number, power: number): number;
  /** 指针散开场（坐标 / 半径 / 力度都是设备像素） */
  pointerSet(x: number, y: number, radius: number, push: number): number;
  pointerClear(): number;

  /* 诊断 / 只读 */
  maxOffset(): number;
  particleCount(): number;
  sampleStep(): number;
  particleSize(): number;
  fbWidth(): number;
  fbHeight(): number;
}

/** 粒子引擎工厂（assets/js/pt-engine.js 挂在 window 上） */
interface PtEngineFactory {
  /** 每次调用返回全新实例（屏保与 hero 同页共存、状态互不干扰） */
  create(): PtEngineInstance;
  /** 测试后门：纯函数逐位断言用（对应 Rust 测试直读私有字段的模式） */
  _internals: {
    TAU: number;
    MAX_STEP: number;
    fastSin(x: number): number;
    hash01(i: number): number;
    hash01k(seed: number, key: number, salt: number): number;
    keyOf(x: number, y: number): number;
  };
}

/** 共享工具集（assets/js/pt-wasm.js 挂在 window 上；幂等——同页被第二个
 *  <script> 再次执行时保留首次实例）。历史命名：它原来是 wasm 加载器，
 *  2026-12-13 引擎 TS 化后只剩公共工具。 */
interface PtWasmLoader {
  /** 用户偏好探测：reduce-motion / 省流量（探测失败按 false 处理） */
  prefers(): { reduced: boolean; saveData: boolean };
  /** 解码一张图片（decoding=async） */
  loadImage(src: string): Promise<HTMLImageElement>;
  /** 读 <script type="application/json"> 配置；缺元素 / 坏 JSON / 非普通对象 → {} */
  readJSON(el: HTMLElement | null): Record<string, unknown>;
  /** 配置里的字符串数组（如 images）：非数组一律 [] */
  asStringArray(v: unknown): string[];
  /** framebuffer → ImageData 视图；必须在 build()/resize() 之后调用。
   *  TS 引擎的 fb 永不 detach，长度校验只是防御。 */
  makeFrame(e: PtEngineInstance): ImageData | null;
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
  ptEngine?: PtEngineFactory;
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
}
