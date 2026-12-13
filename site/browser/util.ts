/**
 * 粒子消费方的公共工具（原 pt-wasm.js 的下半部分，2026-12-13 模块化；
 * readJSON / asStringArray 随配置 props 化退役）。
 */

import type { EngineInstance } from './engine.ts';

/** 用户偏好：reduce-motion 与省流量。两处探测都可能抛(老环境缺 API),各自吞掉。 */
export function prefers(): { reduced: boolean; saveData: boolean } {
  let reduced = false;
  let saveData = false;
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    // 老环境缺 matchMedia：按不开启处理
  }
  try {
    // navigator.connection 不是 lib.dom 的标准成员,结构化断言取
    const conn = (navigator as { connection?: { saveData?: boolean } }).connection;
    saveData = !!conn?.saveData;
  } catch {
    // 探测失败：按不开启处理
  }
  return { reduced: reduced, saveData: saveData };
}

/** 解码一张图片(decoding=async,同源才不会 taint 画布) */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>(function (ok, no) {
    const img = new Image();
    img.decoding = 'async';
    img.onload = function () {
      ok(img);
    };
    img.onerror = no;
    img.src = src;
  });
}

/** 把引擎 framebuffer 包成 ImageData 视图。必须在 build()/resize() 之后
    调用:那两处会重新分配 fb(引用更换)。TS 引擎的 fb 是 JS 对象,永不
    detach;长度校验只是防御(与 putImageData 的尺寸要求对齐)。 */
export function makeFrame(e: EngineInstance): ImageData | null {
  const len = e.fb.length;
  const w = e.fbWidth();
  const h = e.fbHeight();
  if (!len || !w || !h || len !== w * h * 4) return null;
  try {
    // 引擎的 fb 由 new Uint8ClampedArray(len) 分配,背后一定是普通
    // ArrayBuffer(不存在 SharedArrayBuffer 路径);断言只为过 ImageData
    // 的类型门(lib.dom 要求 <ArrayBuffer> 泛型)。
    return new ImageData(e.fb as Uint8ClampedArray<ArrayBuffer>, w, h);
  } catch {
    return null;
  }
}
