/**
 * 待机屏保层的服务端半边：构建期枚举 site/public/bg 的图片清单（原来 Hugo
 * readDir static/bg），交给客户端的 PageBg 挂粒子逻辑。清单为空时不渲染
 * 任何层（无 JS / 无图时页面完全不受影响）。
 */

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PageBg } from './PageBg.tsx';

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

export function Background() {
  const images = bgImages();
  if (images.length === 0) return null;
  return <PageBg images={images} />;
}
