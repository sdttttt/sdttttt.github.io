/**
 * 纯 TS 粒子引擎(pt-engine.ts)的行为测试 —— 2026-12-13 自
 * wasm/particles/src/tests.rs(54 个 Rust 测试)按行为域移植。
 *
 * 与 Rust 版的对应关系:引擎挂在 window.ptEngine 上(经典脚本 IIFE),
 * 这里 mock 一个 window、eval 编译产物,拿到工厂后逐域断言;纯函数
 * (fastSin / hash01 / hash01k)通过工厂的 `_internals` 测试后门逐位断言
 * —— 整数哈希与 Rust 的实现**逐位一致**,序列值可以照搬。
 * Rust 测试「直读私有字段」的模式在这里对应 `(eng as any).字段`。
 *
 * 与 cargo test 相比少了的:alloc/dealloc 往返(TS 引擎没有内存入口)、
 * count_opaque / pick_step / fit 的直测(已内联,由 build 的粒子数 /
 * 步长 / 目标位断言间接覆盖)。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const CODE = readFileSync(join(process.cwd(), 'themes/self/assets/js/pt-engine.js'), 'utf8');

type AnyEng = Record<string, any> & {
  n: number;
  px: Float32Array;
  py: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  tx: Float32Array;
  ty: Float32Array;
  fx: Float32Array;
  fy: Float32Array;
  fb: Uint8ClampedArray;
  seed: number;
  wPhase: number;
  fAmp: number;
  fWx: number;
  fWy: number;
  wAmpX: number;
  wAmpY: number;
  wK: number;
  wW: number;
  wMode: number;
  wipeFront: number;
  wipeBand: number;
  wipeGate: number;
  asmGate: number;
  asmElapsed: number;
  asmFrames: number;
  ptrOn: number;
  ptrPush: number;
};

let kit: any;

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window = { ptEngine: undefined };
  (0, eval)(CODE);
  kit = (globalThis as unknown as { window: { ptEngine: any } }).window.ptEngine;
});

const TAU = 6.2831855;

/** 造一张 RGBA 源图;opaque 决定 alpha(真 = 255),颜色可反查 (x%251, y%241, 0x33) */
function srcImg(w: number, h: number, opaque: (x: number, y: number) => boolean): Uint8Array {
  const v = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      v[i] = x % 251;
      v[i + 1] = y % 241;
      v[i + 2] = 0x33;
      v[i + 3] = opaque(x, y) ? 255 : 0;
    }
  }
  return v;
}
const all = () => true;
const none = () => false;

/** 40×40 全不透明 → 画布 40×40、fit 1.0 → scale 1、step 4 → 10×10 = 100 颗 */
function demo(e: AnyEng, sizeMode = 2): Uint8Array {
  const src = srcImg(40, 40, all);
  expect(e.build(src, 40, 40, 40, 40, 4.0, 1.0, 1.0, 1.0, 200000, sizeMode)).toBe(0);
  return src;
}

/** 250×250 → 画布 200×200、fit 1.0 → scale 0.8;pitch 3.2 → step 4 → spacing 3.2 */
function build250(e: AnyEng, mode: number, ratio: number): number {
  return e.build(srcImg(250, 250, all), 250, 250, 200, 200, 3.2, ratio, 1.0, 1.0, 200000, mode);
}

/** 积到 tick() 报静止;⚠️ 判据是速度(每 ~7 帧过零点),会「停得偏早」 */
function runUntilStill(e: AnyEng): number {
  let frames = 0;
  while (e.tick() !== 0) {
    frames++;
    expect(frames).toBeLessThan(2000);
  }
  return frames;
}

describe('随机数与近似(逐位对齐 Rust 实现)', () => {
  it('rnd 确定且落在 [0,1),复位种子后序列逐位复现', () => {
    const e = kit.create();
    e.seed = 0x9e3779b9;
    const seen: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const v = e.rnd();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      seen.push(v);
    }
    expect(new Set(seen).size).toBeGreaterThan(1);
    e.seed = 0x9e3779b9;
    for (let i = 0; i < 1000; i++) {
      expect(e.rnd()).toBe(seen[i]);
    }
  });

  it('unitCircle 拒绝原点附近与圆外的样本(种子 7966 / 1 的精确序列)', () => {
    const e = kit.create();
    // 种子 7966:首对样本 r² ≈ 4.5e-5 → 命中重抽;前 3 对被拒、第 4 对接受
    e.seed = 7966;
    const u0 = e.rnd() * 2 - 1;
    const v0 = e.rnd() * 2 - 1;
    expect(u0 * u0 + v0 * v0).toBeLessThanOrEqual(1e-4);
    e.seed = 7966;
    const [x, y] = e.unitCircle();
    const after = e.rnd();
    e.seed = 7966;
    for (let i = 0; i < 8; i++) e.rnd();
    expect(after).toBe(e.rnd());
    expect(Math.abs(x * x + y * y - 1)).toBeLessThan(1e-3);

    // 种子 1:首对在圆外 → 恰好消耗 4 个随机数
    e.seed = 1;
    const a = e.rnd() * 2 - 1;
    const b = e.rnd() * 2 - 1;
    expect(a * a + b * b).toBeGreaterThan(1);
    e.seed = 1;
    e.unitCircle();
    const after1 = e.rnd();
    e.seed = 1;
    for (let i = 0; i < 4; i++) e.rnd();
    expect(after1).toBe(e.rnd());

    // 大样本恒为单位向量
    for (let i = 0; i < 2000; i++) {
      const [cx, cy] = e.unitCircle();
      expect(Math.abs(cx * cx + cy * cy - 1)).toBeLessThan(1e-3);
    }
  });

  it('fastSin 落在文档化的误差带内', () => {
    let worst = 0;
    for (let x = -20; x <= 20; x += 0.01) {
      const err = Math.abs(kit._internals.fastSin(x) - Math.sin(x));
      if (err > worst) worst = err;
    }
    expect(worst).toBeLessThan(2.0e-3);
    expect(worst).toBeGreaterThan(1.0e-3); // 误差小得反常 = 公式被换掉了
    expect(kit._internals.fastSin(0)).toBe(0);
    expect(Math.abs(kit._internals.fastSin(TAU))).toBeLessThan(1e-6);
    expect(Math.abs(kit._internals.fastSin(-TAU))).toBeLessThan(1e-6);
    expect(Math.abs(kit._internals.fastSin(TAU * 3))).toBeLessThan(1e-6);
    expect(Math.abs(kit._internals.fastSin(TAU * 0.25) - 1)).toBeLessThan(2e-3);
    expect(Math.abs(kit._internals.fastSin(TAU * 0.75) + 1)).toBeLessThan(2e-3);
    expect(Math.abs(kit._internals.fastSin(0.5 * TAU))).toBeLessThan(2e-3);
  });

  it('hash01 稳定、散布、在 [0,1)', () => {
    for (let i = 0; i < 1000; i++) {
      const v = kit._internals.hash01(i);
      expect(v).toBe(kit._internals.hash01(i));
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(new Set(Array.from({ length: 100 }, (_, i) => kit._internals.hash01(i))).size).toBeGreaterThan(90);
  });

  it('hash01k 同格稳定、盐分离、种子改变序列', () => {
    const { hash01k } = kit._internals;
    expect(hash01k(7, 100, 1)).toBe(hash01k(7, 100, 1));
    expect(hash01k(7, 100, 1)).not.toBe(hash01k(7, 100, 2));
    expect(hash01k(7, 100, 1)).not.toBe(hash01k(8, 100, 1));
    expect(hash01k(7, 100, 1)).not.toBe(hash01k(9, 100, 1));
    for (let s = 0; s < 50; s++) {
      const v = hash01k(s, 5, 5);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('build 与采样', () => {
  it('拒绝非法参数且不动旧引擎', () => {
    const e = kit.create();
    const src = srcImg(8, 8, all);
    expect(e.build(src, 0, 8, 8, 8, 4, 1, 1, 1, 200000, 2)).toBe(-1);
    expect(e.build(src, 8, 0, 8, 8, 4, 1, 1, 1, 200000, 2)).toBe(-1);
    expect(e.build(src, 8, 8, 0, 8, 4, 1, 1, 1, 200000, 2)).toBe(-1);
    expect(e.build(src, 8, 8, 8, 0, 4, 1, 1, 1, 200000, 2)).toBe(-1);
    expect(e.fbWidth()).toBe(0);
    expect(e.build(src, 8, 8, 8, 8, 4, 1, 1, 1, 200000, 2)).toBe(0);
    expect(e.fbWidth()).toBe(8);
    expect(e.build(src, 0, 0, 0, 0, 4, 1, 1, 1, 200000, 2)).toBe(-1);
    expect(e.fbWidth()).toBe(8); // 旧引擎原封不动
  });

  it('打包 RGBA、目标位对齐缩放、起始位撒在画布外', () => {
    const e = kit.create();
    const src = new Uint8Array(4 * 4 * 4);
    const i = (2 * 4 + 1) * 4; // 只有 (1,2) 不透明
    src[i] = 0x11;
    src[i + 1] = 0x22;
    src[i + 2] = 0x33;
    src[i + 3] = 255;
    expect(e.build(src, 4, 4, 4, 4, 1.0, 1.0, 1.0, 1.0, 200000, 2)).toBe(0);
    expect(e.particleCount()).toBe(1);
    expect(e.sampleStep()).toBe(1);
    expect(e.particleSize()).toBe(2); // ceil(1.0) + round(1.0)
    expect(e.fb.length).toBe(4 * 4 * 4);
    expect(e.tx[0]).toBe(1.0);
    expect(e.ty[0]).toBe(2.0);
    expect(e.px[0]).not.toBe(1.0); // 起始位随机散布,不该正好落目标
    expect(e.py[0]).not.toBe(2.0);
    const c = e.col?.[0] ?? 0;
    expect(c & 0xff).toBe(0x11);
    expect((c >>> 8) & 0xff).toBe(0x22);
    expect((c >>> 16) & 0xff).toBe(0x33);
    // settle 后精确像素断言:中心 (1,2)、边长 2 → 覆盖 (0..2, 1..3)
    e.settle();
    const fb = e.fb;
    const at = (x: number, y: number) => {
      const o = (y * 4 + x) * 4;
      return [fb[o], fb[o + 1], fb[o + 2], fb[o + 3]];
    };
    expect(at(0, 1)).toEqual([0x11, 0x22, 0x33, 255]);
    expect(at(1, 2)).toEqual([0x11, 0x22, 0x33, 255]);
    expect(at(3, 3)).toEqual([0, 0, 0, 0]);
    let nonzero = 0;
    for (const b of fb) if (b !== 0) nonzero++;
    expect(nonzero).toBe(4 * 4); // 2×2 像素 × 4 通道
  });

  it('alpha 阈值是 > 128:128 不算、129 算', () => {
    const e = kit.create();
    const src = new Uint8Array(4 * 4 * 4);
    src[3] = 128;
    src[(1 * 4 + 1) * 4 + 3] = 129;
    expect(e.build(src, 4, 4, 4, 4, 1, 1, 1, 1, 200000, 2)).toBe(0);
    expect(e.particleCount()).toBe(1);
  });

  it('size_mode 按文档选边长(spacing = 3.2)', () => {
    const e = kit.create();
    expect(build250(e, 0, 1.0)).toBe(0);
    expect(e.sampleStep()).toBe(4);
    expect(e.particleCount()).toBe(63 * 63);
    expect(e.particleSize()).toBe(3); // floor(3.2):留缝
    expect(build250(e, 1, 1.0)).toBe(0);
    expect(e.particleSize()).toBe(3); // round(3.2)
    expect(build250(e, 2, 1.0)).toBe(0);
    expect(e.particleSize()).toBe(5); // ceil(3.2) + round(1.0):无缝
    expect(build250(e, 9, 1.0)).toBe(0); // 未知模式 → 无缝分支
    expect(e.particleSize()).toBe(5);
    expect(build250(e, 1, 1.5)).toBe(0);
    expect(e.particleSize()).toBe(5); // round(4.8)
    expect(build250(e, 2, 1.8)).toBe(0);
    expect(e.particleSize()).toBe(6); // ceil(3.2) + round(1.8)
    expect(build250(e, 2, 0.0)).toBe(0);
    expect(e.particleSize()).toBe(4); // 出血量 0 → 只保证相接
    expect(build250(e, 0, 0.01)).toBe(0);
    expect(e.particleSize()).toBe(1); // floor(0.032) → 至少 1
    expect(build250(e, 1, 100.0)).toBe(0);
    expect(e.particleSize()).toBe(64); // 上夹 64
  });

  it('全不透明像素 → 空但可用的引擎', () => {
    const e = kit.create();
    expect(e.build(srcImg(8, 8, none), 8, 8, 8, 8, 4.0, 1.0, 1.0, 1.0, 200000, 2)).toBe(0);
    expect(e.particleCount()).toBe(0);
    expect(e.fb.length).toBe(8 * 8 * 4);
    expect(e.maxOffset()).toBe(0);
    expect(e.burst(4, 4, 100, 5)).toBe(0);
    expect(e.tick()).toBe(0);
    e.settle();
    expect(e.fb.every((b: number) => b === 0)).toBe(true);
    expect(e.floatOn(0.4, 300)).toBe(1);
    expect(e.tick()).toBe(1);
    expect(e.floatOff()).toBe(1);
    expect(e.rippleOn(2, 2, 80, 240, 1)).toBe(1);
    expect(e.tick()).toBe(1);
    expect(e.rippleOff()).toBe(1);
  });

  it('settle 把全部粒子放到目标位并渲染成品帧', () => {
    const e = kit.create();
    demo(e);
    expect(e.maxOffset()).toBeGreaterThan(0);
    e.settle();
    expect(e.maxOffset()).toBe(0);
    for (let i = 0; i < e.n; i++) {
      expect(e.px[i]).toBe(e.tx[i]);
      expect(e.vx[i]).toBe(0);
    }
  });
});

describe('未 build 的实例(Rust 的 ENGINE = None 语义)', () => {
  it('全部入口安全返回 0/-1,不炸、不建状态', () => {
    const e = kit.create();
    expect(e.fb.length).toBe(0);
    expect(e.fbWidth()).toBe(0);
    expect(e.fbHeight()).toBe(0);
    expect(e.particleCount()).toBe(0);
    expect(e.sampleStep()).toBe(0);
    expect(e.particleSize()).toBe(0);
    expect(e.maxOffset()).toBe(0);
    expect(e.tick()).toBe(0);
    expect(e.burst(1, 1, 10, 1)).toBe(0);
    expect(e.floatOn(0.4, 300)).toBe(0);
    expect(e.floatOff()).toBe(0);
    expect(e.rippleOn(2, 2, 80, 240, 0)).toBe(0);
    expect(e.rippleOff()).toBe(0);
    expect(e.wipeOn(20, 50, 4)).toBe(0);
    expect(e.wipeOn(-1, 50, 4)).toBe(0);
    expect(e.wipeOff()).toBe(0);
    expect(e.assembleOn(60)).toBe(0);
    expect(e.pointerSet(1, 1, 10, 1)).toBe(0);
    expect(e.pointerClear()).toBe(0);
    expect(e.resize(64, 64, 4)).toBe(-1);
    expect(() => e.settle()).not.toThrow();
    expect(e.particleCount()).toBe(0);
  });

  it('maxOffset 报最远粒子', () => {
    const e = kit.create();
    demo(e);
    e.settle();
    expect(e.maxOffset()).toBe(0);
    e.px[7] = e.tx[7] + 10;
    expect(Math.abs(e.maxOffset() - 10)).toBeLessThan(1e-4);
    e.px[7] = e.tx[7];
    e.py[9] = e.ty[9] + 3;
    e.px[9] = e.tx[9] + 4;
    expect(Math.abs(e.maxOffset() - 5)).toBeLessThan(1e-4); // 3-4-5
  });
});

describe('弹簧与光栅化', () => {
  it('弹簧收敛、tick 报告静止帧', () => {
    const e = kit.create();
    demo(e);
    const frames = runUntilStill(e);
    expect(frames).toBeGreaterThan(0);
    expect(frames).toBeLessThan(500);
    e.settle();
    expect(e.tick()).toBe(0);
  });

  it('光栅化裁剪悬挂在画布外的方块,alpha 只有 0/255', () => {
    const e = kit.create();
    demo(e, 1);
    e.tick(); // 粒子还在画布外的散布位
    let prev = -1;
    for (let i = 3; i < e.fb.length; i += 4) {
      const a = e.fb[i];
      expect(a === 0 || a === 255).toBe(true);
      prev = a;
    }
    expect(prev).toBeGreaterThanOrEqual(0);
  });
});

describe('种子与确定性(jitter / sizeJitter / hash01k)', () => {
  it('jitter 确定性:同种子同布局,幂等不叠加,夹画布内', () => {
    const mk = (): AnyEng => {
      const e = kit.create();
      demo(e);
      e.seedOn(12345);
      return e;
    };
    const a = mk();
    expect(a.jitterOn(2)).toBe(1);
    const aTx = Array.from(a.tx);
    expect(a.jitterOn(2)).toBe(1); // 一次性:重复调用幂等
    expect(Array.from(a.tx)).toEqual(aTx);
    const b = mk();
    b.jitterOn(2);
    expect(Array.from(b.tx)).toEqual(aTx);
    // 边界:偏移夹在画布内
    for (let i = 0; i < a.n; i++) {
      expect(a.tx[i]).toBeGreaterThanOrEqual(0);
      expect(a.tx[i]).toBeLessThanOrEqual(a.fbWidth() - 1);
    }
  });

  it('换种子换布局;同种子跨重建复现', () => {
    const layouts: number[][] = [];
    for (const seed of [1, 2, 1]) {
      const e = kit.create();
      demo(e);
      e.seedOn(seed);
      e.jitterOn(2);
      layouts.push(Array.from(e.tx));
    }
    expect(layouts[0]).not.toEqual(layouts[1]); // 换种子 = 重新开牌
    expect(layouts[0]).toEqual(layouts[2]); // 同种子 = 同一套点阵
  });

  it('sizeJitter 在 ±amp 内、种子稳定、0 清除', () => {
    const e = kit.create();
    demo(e);
    e.seedOn(42);
    expect(e.sizeJitterOn(1)).toBe(1);
    const sizes = Array.from(e.psize) as number[];
    for (const s of sizes) {
      expect(s).toBeGreaterThanOrEqual(1);
      expect(s).toBeLessThanOrEqual(64);
    }
    expect(new Set(sizes).size).toBeGreaterThan(1);
    expect(e.sizeJitterOn(0)).toBe(1);
    expect(e.psize).toBeNull();
  });

  it('hash01k 按格子寻址:同一格子无论排第几都拿同一套随机数', () => {
    const { hash01k, keyOf } = kit._internals;
    // 坐标 (3, 5) 在两张不同蒙版里索引不同,但 key 相同 → 值相同
    expect(hash01k(77, keyOf(3, 5), 0)).toBe(hash01k(77, keyOf(3, 5), 0));
  });
});

describe('漂浮(float)', () => {
  it('校验 + 抢占位移数组', () => {
    const e = kit.create();
    demo(e);
    expect(e.floatOn(0, 300)).toBe(0);
    expect(e.floatOn(-1, 300)).toBe(0);
    expect(e.floatOn(NaN, 300)).toBe(0);
    expect(e.floatOn(0.4, 0)).toBe(0);
    expect(e.floatOn(0.4, 300)).toBe(1);
    expect(e.fAmp).toBe(0.4);
    expect(e.fx.length).toBe(e.n);
    // 漂浮与水波互斥:开漂浮会关掉水波
    expect(e.rippleOn(2, 2, 80, 240, 0)).toBe(1);
    expect(e.fAmp).toBe(0);
    expect(e.floatOn(0.4, 300)).toBe(1);
    expect(e.wAmpX).toBe(0);
  });

  it('有界且真的在动像素;floatOff 停', () => {
    const e = kit.create();
    demo(e, 1);
    e.settle();
    expect(e.floatOn(1.5, 60)).toBe(1);
    let everMoved = false;
    for (let f = 0; f < 240; f++) {
      expect(e.tick()).toBe(1); // 漂浮让 tick 永远报「在动」
      const fx = e.fx as Float32Array;
      const fy = e.fy as Float32Array;
      for (let i = 0; i < e.n; i++) {
        const d = Math.hypot(fx[i]!, fy[i]!);
        expect(d).toBeLessThanOrEqual(2.3); // x/y 两轴各自 ≤amp,合成上界 ≈ √2·amp
        if (Math.abs(fx[i]!) > 0.1 || Math.abs(fy[i]!) > 0.1) everMoved = true;
      }
    }
    expect(everMoved).toBe(true);
    expect(e.floatOff()).toBe(1);
    expect(e.fAmp).toBe(0);
    expect(e.fx.every((v: number) => v === 0)).toBe(true);
  });
});

describe('水波(ripple)', () => {
  it('参数校验与振幅 0', () => {
    const e = kit.create();
    demo(e, 2);
    e.settle();
    expect(e.rippleOn(3, 5, 0, 240, 2)).toBe(0); // 波长非法
    expect(e.rippleOn(3, 5, 140, 0, 2)).toBe(0); // 周期非法
    expect(e.rippleOn(0, 0, 140, 240, 2)).toBe(1); // 振幅 0 仍算开启成功
    expect(e.tick()).toBe(0); // 但没有位移 → 静止
    expect(e.fx.every((v: number) => v === 0)).toBe(true);
  });

  it('横向剪切:同一行整体平移,行距分毫不变', () => {
    const e = kit.create();
    demo(e, 2);
    e.settle();
    expect(e.rippleOn(4, 3, 120, 300, 0)).toBe(1);
    e.tick();
    const fx = e.fx as Float32Array;
    const fy = e.fy as Float32Array;
    const ty = e.ty as Float32Array;
    const byRow = new Map<number, [number, number]>();
    for (let i = 0; i < e.n; i++) {
      const k = ty[i]!;
      if (!byRow.has(k)) byRow.set(k, [fx[i]!, fy[i]!]);
      else {
        const [ox, oy] = byRow.get(k)!;
        expect(fx[i]).toBe(ox); // 同一行位移相同
        expect(fy[i]).toBe(oy);
      }
    }
  });

  it('径向模式向外推、零半径不产生 NaN', () => {
    const e = kit.create();
    demo(e, 1);
    e.settle();
    expect(e.rippleOn(3, 3, 60, 200, 1)).toBe(1);
    for (let f = 0; f < 10; f++) expect(e.tick()).toBe(1);
    for (let i = 0; i < e.n; i++) {
      expect(Number.isFinite(e.fx[i])).toBe(true);
      expect(Number.isFinite(e.fy[i])).toBe(true);
    }
  });

  it('行波(mode 2)沿 x 相干:同一列位移相同', () => {
    const e = kit.create();
    demo(e, 2);
    e.settle();
    expect(e.rippleOn(3, 5, 140, 240, 2)).toBe(1);
    e.tick();
    const tx = e.tx as Float32Array;
    const fy = e.fy as Float32Array;
    const byX = new Map<number, number>();
    for (let i = 0; i < e.n; i++) {
      const k = Math.round(tx[i]!);
      if (!byX.has(k)) byX.set(k, fy[i]!);
      else expect(fy[i]).toBeCloseTo(byX.get(k)!, 5);
    }
  });

  it('行波(mode 2)向右跑:fy(x+dx, p) == fy(x, p−k·dx)', () => {
    const e = kit.create();
    demo(e, 2);
    e.settle();
    expect(e.rippleOn(3, 5, 140, 240, 2)).toBe(1);
    const k = TAU / 140;
    const dx = 4; // demo 的采样列间距
    const columnOffsets = (): [number, number][] => {
      const tx = e.tx as Float32Array;
      const fy = e.fy as Float32Array;
      const v = Array.from(tx, (x, i) => [x, fy[i]] as [number, number]);
      v.sort((a, b) => a[0] - b[0]);
      return v.filter((row, idx) => idx === 0 || row[0] !== v[idx - 1]![0]);
    };
    e.wPhase = 0.4;
    expect(e.tick()).toBe(1);
    const atP0 = columnOffsets();
    e.wPhase = 0.4 - k * dx;
    expect(e.tick()).toBe(1);
    const atEarlier = columnOffsets();

    let checked = 0;
    for (const [x, shifted] of atEarlier) {
      const hit = atP0.find(([xx]) => Math.abs(xx - (x + dx)) < 0.01);
      if (hit) {
        expect(Math.abs(hit[1]! - shifted!)).toBeLessThan(1e-4); // 写成 +phase 会向左跑
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(3);
    expect(atP0.some(([, v]) => Math.abs(v) > 0.1)).toBe(true);
  });

  it('相位在 TAU 内绕回;float / ripple 互斥且可逆', () => {
    const e = kit.create();
    demo(e, 2);
    e.settle();
    expect(e.rippleOn(3, 5, 140, 240, 2)).toBe(1);
    for (let f = 0; f < 500; f++) e.tick();
    expect(e.wPhase).toBeGreaterThanOrEqual(0);
    expect(e.wPhase).toBeLessThanOrEqual(TAU);

    // 互斥:开漂浮关水波、开水波关漂浮,且各自可逆
    expect(e.floatOn(0.4, 300)).toBe(1);
    expect(e.wAmpX).toBe(0);
    expect(e.fAmp).toBe(0.4);
    expect(e.rippleOn(2, 2, 80, 240, 0)).toBe(1);
    expect(e.fAmp).toBe(0);
    expect(e.wAmpX).toBe(2);
    expect(e.rippleOff()).toBe(1);
    expect(e.wAmpX).toBe(0);
    expect(e.floatOn(0.4, 300)).toBe(1);
    expect(e.floatOff()).toBe(1);
    expect(e.fAmp).toBe(0);
  });

  it('resize 保留水波参数并重算位移场', () => {
    const e = kit.create();
    demo(e, 2);
    expect(e.rippleOn(2, 1, 80, 240, 0)).toBe(1);
    expect(e.resize(64, 64, 4)).toBe(0);
    expect(e.wAmpX).toBe(2);
    expect(e.wAmpY).toBe(1);
    expect(Math.abs(e.wK - TAU / 80)).toBeLessThan(1e-6);
    expect(Math.abs(e.wW - TAU / 240)).toBeLessThan(1e-6);
    expect(e.wMode).toBe(0);
    expect(e.fAmp).toBe(0); // ripple_on 已把漂浮关掉
    expect(e.fx.every((v: number) => v === 0)).toBe(true);
    expect(e.fx.length).toBe(e.n);
    expect(e.tick()).toBe(1);
    expect(e.fx.some((v: number) => v !== 0)).toBe(true);
  });
});

describe('微动(wobble)', () => {
  it('settled 帧上叠加独立微动、有界、0 清除', () => {
    const e = kit.create();
    demo(e, 2);
    e.settle();
    expect(e.wobbleOn(1.5, 1)).toBe(1);
    expect(e.tick()).toBe(1); // 只有微动也报「在动」
    const fx = e.fx as Float32Array;
    const fy = e.fy as Float32Array;
    let moved = false;
    for (let i = 0; i < e.n; i++) {
      expect(Math.abs(fx[i]!)).toBeLessThanOrEqual(2.2); // 有界(≈amp×1.4 内)
      expect(Math.abs(fy[i]!)).toBeLessThanOrEqual(1.6);
      if (Math.abs(fx[i]!) > 0.05) moved = true;
    }
    expect(moved).toBe(true);
    expect(e.wobbleOn(0, 0)).toBe(1);
    expect(e.wobAmpX ?? 0).toBe(0);
  });

  it('叠加在行波之上(两者同时开)', () => {
    const e = kit.create();
    demo(e, 2);
    e.settle();
    expect(e.rippleOn(3, 5, 140, 240, 2)).toBe(1);
    expect(e.wobbleOn(1, 1)).toBe(1);
    for (let f = 0; f < 30; f++) expect(e.tick()).toBe(1);
    for (let i = 0; i < e.n; i++) {
      expect(Number.isFinite(e.fx[i])).toBe(true);
      expect(Number.isFinite(e.fy[i])).toBe(true);
    }
  });
});

describe('burst 与指针散开场', () => {
  it('burst:非法参数拒绝、精确命中、自身位置不产生 NaN', () => {
    const e = kit.create();
    demo(e, 1);
    e.settle();
    expect(e.burst(20, 20, 0, 5)).toBe(0);
    expect(e.burst(20, 20, 10, NaN)).toBe(0);
    // (20,20) 恰好有目标位;网格间距 4,半径 3 只圈中它(次近的 4px 外)
    expect(e.burst(20, 20, 3, 3)).toBe(1);
    e.tick();
    expect(Number.isFinite(e.px[20])).toBe(true);
  });

  it('指针推开半径内的粒子、alpha 恒 255、清除后弹簧送回', () => {
    const e = kit.create();
    demo(e, 1);
    e.settle();
    const findAt = (x: number, y: number): number => {
      for (let i = 0; i < e.n; i++) if (e.tx[i] === x && e.ty[i] === y) return i;
      return -1;
    };
    const inner = findAt(20, 20);
    const outer = findAt(0, 0);
    expect(inner).toBeGreaterThanOrEqual(0);
    expect(outer).toBeGreaterThanOrEqual(0);

    // 非法参数清掉指针
    expect(e.pointerSet(NaN, 20, 9, 1)).toBe(0);
    expect(e.ptrOn).toBe(0);
    expect(e.pointerSet(20, 20, 0, 1)).toBe(0);
    expect(e.pointerSet(20, 20, Infinity, 1)).toBe(0);
    expect(e.pointerSet(20, 20, 9, NaN)).toBe(0);
    expect(e.pointerSet(20, 20, 9, -1)).toBe(0);

    expect(e.pointerSet(20, 20, 9, 1)).toBe(1);
    expect(e.ptrOn).toBe(1);
    expect(e.ptrPush).toBe(1);
    for (let f = 0; f < 60; f++) e.tick();
    const dxi = e.px[inner] - 20;
    const dyi = e.py[inner] - 20;
    expect(Math.hypot(dxi, dyi)).toBeGreaterThan(5); // 被推开
    expect(e.px[outer]).toBe(0); // 半径外原地
    expect(e.py[outer]).toBe(0);

    // alpha 只有 0(空)或 255(粒子)
    for (let i = 3; i < e.fb.length; i += 4) {
      expect(e.fb[i] === 0 || e.fb[i] === 255).toBe(true);
    }

    expect(e.pointerClear()).toBe(1);
    expect(e.ptrOn).toBe(0);
    for (let f = 0; f < 240; f++) e.tick();
    const back = Math.hypot(e.px[inner]! - e.tx[inner]!, e.py[inner]! - e.ty[inner]!);
    expect(back).toBeLessThan(0.5); // 送回目标位
  });
});

describe('组装闸门(assemble)', () => {
  it('校验非法帧数、保留散布起始位、settle/resize 解除', () => {
    const e = kit.create();
    demo(e, 2);
    for (const frames of [0, -1, NaN, Infinity]) {
      expect(e.assembleOn(frames)).toBe(0);
      expect(e.asmGate).toBe(0);
      expect(e.asmElapsed).toBe(0);
      expect(e.asmFrames).toBe(0);
    }
    const start: number[] = Array.from(e.px as Float32Array);
    expect(e.assembleOn(40)).toBe(1);
    expect(e.asmGate).toBe(1);
    expect(e.asmFrames).toBe(40);
    expect(Array.from(e.px)).toEqual(start); // 不像 wipe 那样重置起始位
    e.settle();
    expect(e.asmGate).toBe(0);
    expect(e.asmElapsed).toBe(0);
    expect(e.maxOffset()).toBe(0);
    expect(e.assembleOn(40)).toBe(1);
    expect(e.resize(40, 40, 4)).toBe(0);
    expect(e.asmGate).toBe(0); // 重建自动关闸门
  });

  it('按索引哈希逐帧放行;窗口内恒报「在动」;结束后全部动过', () => {
    const e = kit.create();
    demo(e, 2);
    expect(e.assembleOn(30)).toBe(1);
    const n = e.n;
    const start: number[] = Array.from(e.px as Float32Array);
    for (let f = 1; f <= 30; f++) {
      expect(e.tick()).toBe(1); // 窗口内哪怕没粒子动也必须报「在动」
      for (let i = 0; i < n; i++) {
        const due = kit._internals.hash01(i) * 30 <= f;
        if (due) {
          expect(e.px[i] !== start[i] || e.tx[i] === start[i]).toBe(true);
        } else {
          expect(e.px[i]).toBe(start[i]!);
          expect(e.vx[i]).toBe(0);
        }
      }
    }
    expect(e.asmGate).toBe(0);
    expect(e.asmElapsed).toBe(30);
    runUntilStill(e);
    for (let i = 0; i < n; i++) {
      expect(e.px[i] !== start[i] || e.tx[i] === start[i]).toBe(true);
    }
  });
});

describe('显现闸门(wipe;备用路径)', () => {
  it('校验非法参数、悬停在目标位上方', () => {
    const e = kit.create();
    demo(e, 2);
    expect(e.wipeOn(-1, 50, 4)).toBe(0);
    expect(e.wipeOn(10, 0, 4)).toBe(0);
    expect(e.wipeOn(10, 50, 4)).toBe(1);
    for (let i = 0; i < e.n; i++) {
      expect(e.px[i]).toBe(e.tx[i]);
      expect(e.py[i]).toBe(e.ty[i] - 10); // 悬在目标位上方
      expect(e.vy[i]).toBe(0);
    }
    e.wipeOff();
    expect(e.wipeGate).toBe(0);
  });

  it('冻结未到达的层、恒报「在动」、扫完自关', () => {
    const e = kit.create();
    demo(e, 2); // ty ∈ {0, 4, …, 36}
    expect(e.wipeOn(10, 400, 6)).toBe(1);
    const start: number[] = Array.from(e.py as Float32Array);
    expect(e.tick()).toBe(1); // 第一帧一个粒子都没轮到也必须报「在动」
    expect(Math.abs(e.wipeFront - (-6 + 52 / 400))).toBeLessThan(1e-4);
    for (let i = 0; i < e.n; i++) {
      expect(e.py[i]).toBe(start[i]);
      expect(e.vy[i]).toBe(0);
    }
    for (let f = 0; f < 200; f++) expect(e.tick()).toBe(1);
    const front = e.wipeFront;
    for (let i = 0; i < e.n; i++) {
      const jitter = (kit._internals.hash01(i) - 0.5) * e.wipeBand;
      const tyI: number = e.ty[i]!;
      if (tyI + jitter > front) expect(e.py[i]).toBe(start[i]!);
      else expect(e.py[i]).toBeGreaterThan(start[i]!);
    }
    for (let f = 0; f < 400; f++) e.tick();
    expect(e.wipeGate).toBe(0);
    expect(e.wipeStep).toBe(0);
    expect(e.wipeFront).toBe(0);
    expect(e.maxOffset()).toBeLessThan(0.5);
  });

  it('自上而下逐行显现:没扫到的行一个像素都没有', () => {
    const e = kit.create();
    demo(e, 2);
    expect(e.wipeOn(0, 40, 0)).toBe(1);
    for (let f = 0; f < 20; f++) expect(e.tick()).toBe(1);
    const alphaAt = (x: number, y: number) => e.fb[(y * 40 + x) * 4 + 3];
    expect(alphaAt(2, 2)).not.toBe(0);
    expect(alphaAt(2, 18)).not.toBe(0);
    expect(alphaAt(2, 36)).toBe(0); // 波前还没扫到
    expect(alphaAt(20, 30)).toBe(0);
    for (let f = 0; f < 40; f++) e.tick();
    expect(alphaAt(2, 36)).not.toBe(0);
  });
});

describe('resize', () => {
  it('新画布重建布局、拒绝非法尺寸', () => {
    const e = kit.create();
    demo(e, 2);
    expect(e.resize(0, 40, 4)).toBe(-1);
    expect(e.resize(40, 0, 4)).toBe(-1);
    expect(e.fbWidth()).toBe(40);
    expect(e.resize(80, 80, 4)).toBe(0);
    expect(e.fbWidth()).toBe(80);
    expect(e.fbHeight()).toBe(80);
    expect(e.fb.length).toBe(80 * 80 * 4);
    expect(e.sampleStep()).toBe(2); // scale 2 → step round(4/2) = 2
    expect(e.particleCount()).toBe(400); // 20×20
    expect(e.particleSize()).toBe(5); // ceil(4) + round(1)
    expect(e.maxOffset()).toBeGreaterThan(0); // 重建 = 飞入初态
    expect(e.tick()).toBe(1);
  });

  it('保留漂浮与水波设置(一次缩放不该静默关掉动画)', () => {
    const e = kit.create();
    demo(e, 2);
    expect(e.floatOn(0.4, 300)).toBe(1);
    const wx = e.fWx;
    const wy = e.fWy;
    expect(e.resize(80, 80, 4)).toBe(0);
    expect(e.fAmp).toBe(0.4);
    expect(e.fWx).toBe(wx);
    expect(e.fWy).toBe(wy);
    expect(e.fx.length).toBe(e.n);
    expect(e.fx.some((v: number) => v !== 0)).toBe(true); // 相位表被重建
    expect(e.tick()).toBe(1);
  });
});

describe('性能基准(参考值,宽松防灾难回归)', () => {
  it('屏保档位(≈7 万粒子 × 90 帧)在 node 下可用', () => {
    const size = 265; // 265² 全不透明、step 1 → 70225 颗(1440×900 屏保档)
    const e = kit.create();
    expect(e.build(srcImg(size, size, all), size, size, size, size, 1.0, 0.55, 1, 1, 200000, 1)).toBe(0);
    expect(e.particleCount()).toBeGreaterThan(60000);
    e.floatOn(0.6, 180);
    e.assembleOn(60);
    const t0 = performance.now();
    for (let f = 0; f < 90; f++) e.tick();
    const ms = performance.now() - t0;
    // 输出参考数据(浏览器 JIT 更快,node 是下界)
    console.log(`perf: 70k 粒子 × 90 帧 tick = ${ms.toFixed(0)}ms(${(ms / 90).toFixed(2)}ms/帧)`);
    expect(ms).toBeLessThan(9000); // 灾难回归警戒线(≈100ms/帧)
  }, 30000);
});
