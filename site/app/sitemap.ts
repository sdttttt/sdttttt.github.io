import type { MetadataRoute } from 'next';
import { getChangelog, listPosts, listTags, SITE } from '../lib/content.ts';

/** sitemap.xml（Next 原生 metadata 路由，替代 Hugo 内置 sitemap 模板） */
// 静态导出（SITE_EXPORT=1）要求显式声明；部署模式下本就是构建期产物，无行为差异
export const dynamic = 'force-static';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await listPosts();
  const changelog = await getChangelog();
  const tags = await listTags();
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: `${SITE.url}/`, lastModified: now },
    { url: `${SITE.url}/posts/`, lastModified: now },
    { url: `${SITE.url}/archives/`, lastModified: now },
    { url: `${SITE.url}/search/`, lastModified: now },
    { url: `${SITE.url}/about/`, lastModified: now },
    { url: `${SITE.url}/tags/`, lastModified: now },
    { url: `${SITE.url}/changelog/`, lastModified: now },
    ...posts.map((p) => ({
      url: `${SITE.url}/posts/${p.slug}/`,
      lastModified: new Date(p.date),
    })),
    ...tags.map(({ tag }) => ({ url: `${SITE.url}/tags/${tag}/`, lastModified: now })),
    ...changelog.map((p) => ({
      url: `${SITE.url}/changelog/${p.slug}/`,
      lastModified: new Date(p.date),
    })),
  ];
  return entries;
}
