import type { MetadataRoute } from 'next';
import { SITE } from '../lib/content.ts';

/** robots.txt 覆写（对齐 themes/self/layouts/robots.txt：补 Sitemap 行） */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
