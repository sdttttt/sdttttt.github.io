'use client';

/**
 * 待机屏保层的客户端半边：.page-bg 固定视口层（毛玻璃 + 粒子画布 + wake
 * 命中层）+ site/browser/page-bg.ts 的挂载。图片清单由服务端半边
 * （Background.tsx）构建期枚举 site/public/bg 后经 props 传入 —— 旧
 * #pt-bg-config JSON 退役。
 */

import { useEffect, useRef } from 'react';
import { initPageBg, type PageBgConfig } from '../browser/page-bg.ts';

const BG_CONFIG: Omit<PageBgConfig, 'images'> = {
  idleMs: 24000,
  prewarmMs: 22000,
  blockPx: 2,
  maxBlocks: 400000,
  maxPixels: 1500000,
  maxParticles: 180000,
  assembleMs: 1200,
  sizeRatio: 0.55,
  floatAmp: 0.6,
  floatPeriod: 6000,
  scatterRadius: 240,
  scatterPower: 7,
};

export function PageBg({ images }: { images: string[] }) {
  const layerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wakeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    const canvas = canvasRef.current;
    const wake = wakeRef.current;
    if (!layer || !canvas || !wake || images.length === 0) return;
    return initPageBg({ layer, canvas, wake }, { images, ...BG_CONFIG });
  }, [images]);

  return (
    <div className="page-bg" aria-hidden="true" ref={layerRef}>
      <canvas className="page-bg__canvas" ref={canvasRef} />
      <div className="page-bg__wake" ref={wakeRef} />
    </div>
  );
}
