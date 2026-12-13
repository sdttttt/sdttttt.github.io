import type { MetadataRoute } from 'next';
import { SITE } from '../lib/content.ts';

/** robots.txt 覆写（对齐 themes/self/layouts/robots.txt：补 Sitemap 行） */
// 静态导出（SITE_EXPORT=1）要求显式声明；部署模式下本就是构建期产物，无行为差异
export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
