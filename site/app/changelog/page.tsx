/** changelog 区列表（/changelog/，与文章列表同构，Agent 维护日志） */

import { PostListPage } from '../../components/PostList.tsx';
import { getChangelog, SITE } from '../../lib/content.ts';

export const metadata = { title: 'Changelog' };

export default async function ChangelogPage() {
  const posts = await getChangelog();
  const totalPages = Math.max(1, Math.ceil(posts.length / SITE.pagerSize));
  return (
    <PostListPage posts={posts.slice(0, SITE.pagerSize)} page={1} totalPages={totalPages} basePath="/changelog" />
  );
}
