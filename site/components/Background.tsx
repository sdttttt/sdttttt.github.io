/**
 * 待机屏保层（bg.html 平移）：固定视口层（毛玻璃 + 粒子画布 + wake 命中层）。
 * 图片清单在构建期从 site/public/bg 枚举（原来 Hugo readDir static/bg），
 * 经 pt-bg-config JSON 交给 /js/page-bg.js；pt-wasm / pt-engine / page-bg
 * 三个 defer 脚本与首页 hero 共享（幂等 / 工厂式，重复加载无副作用）。
 */

import { readdirSync } from 'node:fs';
import { join } from 'node:path';

function bgImages(): string[] {
  // 只在 Next 构建/开发期运行（cwd 恒为 site/）；静态路径避免 Turbopack 全项目追踪
  const dir = join(process.cwd(), 'public', 'bg');
  try {
    return readdirSync(dir)
      .filter((f) => (f.endsWith('.avif') || f.endsWith('.webp')) && !f.startsWith('.'))
      .map((f) => `bg/${f}`);
  } catch {
    return [];
  }
}

const BG_CONFIG = {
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

export function Background() {
  const images = bgImages();
  if (images.length === 0) return null;
  const config = JSON.stringify({ images, ...BG_CONFIG });
  return (
    <div className="page-bg" aria-hidden="true">
      <canvas className="page-bg__canvas" />
      <div className="page-bg__wake" />
      <script
        id="pt-bg-config"
        type="application/json"
        dangerouslySetInnerHTML={{ __html: config }}
      />
      <script defer src="/js/pt-wasm.js" />
      <script defer src="/js/pt-engine.js" />
      <script defer src="/js/page-bg.js" />
    </div>
  );
}
