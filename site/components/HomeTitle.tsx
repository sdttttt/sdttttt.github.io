'use client';

/**
 * 首页 hero 粒子标题：真实文字 + 绝对定位 canvas。粒子逻辑在
 * site/browser/home-title.ts，本组件负责 DOM 与挂载（config 直接 props 化，
 * 旧 #pt-title-config JSON 与三个 defer 脚本退役）。只在首页第 1 页渲染。
 * 字体栈 / 交叉淡入由 custom.css 的 .home-title 负责，JS 从 computed style
 * 读字体与颜色。
 */

import { useEffect, useRef } from 'react';
import { initHomeTitle, type HomeTitleConfig } from '../browser/home-title.ts';

const TITLE_CONFIG: HomeTitleConfig = {
  pitchCss: 1.5,
  sizeRatio: 0.8,
  maxParticles: 60000,
  dprCap: 2,
  ink: 0.6,
  waveAmpX: 0.8,
  waveAmpY: 2.2,
  wavelength: 140,
  jitter: 1.0,
  sizeJitter: 0.45,
  wobbleAmpX: 0.6,
  wobbleAmpY: 0.9,
  wavePeriod: 4200,
};

export function HomeTitle() {
  const hostRef = useRef<HTMLHeadingElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const text = host.querySelector<HTMLElement>('.home-title__text');
    if (!text) return;
    return initHomeTitle({ host, text, canvas }, TITLE_CONFIG);
  }, []);

  return (
    <h1 className="home-title" ref={hostRef}>
      <span className="home-title__text">海边</span>
      <canvas className="home-title__canvas" aria-hidden="true" ref={canvasRef} />
    </h1>
  );
}
