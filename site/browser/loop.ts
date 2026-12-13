/**
 * 固定步长渲染循环（原 pt-wasm.js 的 fixedLoop，2026-12-13 模块化）。
 *
 * rAF 只负责攒时间，攒够 stepMs 才 tick 一次 —— 60Hz / 120Hz 屏上单位
 * 时间内的物理拍数一致；
 * - 单帧 dt 上限 250ms、最多补 4 拍 —— 切后台回来不会一次补几十帧；
 * - suspended()（可选）为 true 的帧跳过物理、重置累加器，但继续排帧
 *   （home-title 的「滚出视口 / 屏保盖住」暂停语义）；
 * - tick() 返回 false = 引擎报告静止，循环就此停住、不再排帧
 *   （page-bg 的「落定且无漂浮」语义）；
 * - alive() 为 false 时同样停住；start() 也会拒绝（消费方的 active /
 *   hidden 之类的检查都收进这里）。
 * start() / stop() 都幂等；stop() 顺带重置累加器（下次恢复不补帧）。
 */

export interface LoopOptions {
  /** 循环是否还该活着；false 时停住（不再排帧），start() 也会拒绝 */
  alive(): boolean;
  /** 一个固定步长的物理推进；返回 false = 引擎静止，循环停住 */
  tick(): boolean;
  /** 有 tick 的那一帧结束后的渲染（ticks === 0 的帧不调用） */
  draw(): void;
  /** 可选：本帧暂停（跳过物理、重置累加器，但继续排帧） */
  suspended?(): boolean;
}

/** 句柄；start / stop 都幂等 */
export interface Loop {
  start(): void;
  stop(): void;
}

export function fixedLoop(stepMs: number, o: LoopOptions): Loop {
  let raf = 0;
  let lastT = 0;
  let acc = 0;

  function run(now: number): void {
    raf = 0;
    if (!o.alive()) return;
    if (o.suspended && o.suspended()) {
      // 暂停期间不推进物理；恢复时从零攒时间，不会一次补几十帧。
      lastT = 0;
      acc = 0;
      raf = requestAnimationFrame(run);
      return;
    }
    if (!lastT) lastT = now;
    acc += Math.min(now - lastT, 250);
    lastT = now;
    let ticks = 0;
    let moving = true;
    while (acc >= stepMs && ticks < 4) {
      moving = o.tick();
      acc -= stepMs;
      ticks++;
    }
    if (ticks) o.draw();
    if (!moving) return; // 引擎报告静止 → 停(不排下一帧)
    raf = requestAnimationFrame(run);
  }

  return {
    start(): void {
      if (raf || !o.alive()) return;
      lastT = 0;
      acc = 0;
      raf = requestAnimationFrame(run);
    },
    stop(): void {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      lastT = 0;
      acc = 0;
    },
  };
}
