/** /posts/ 区列表（list.html 的 section 视角，同样分页） */

import { PostListPage } from '../../components/PostList.tsx';
import { listPosts, SITE } from '../../lib/content.ts';

export default async function PostsIndex() {
  const posts = await listPosts();
  const totalPages = Math.max(1, Math.ceil(posts.length / SITE.pagerSize));
  return <PostListPage posts={posts.slice(0, SITE.pagerSize)} page={1} totalPages={totalPages} basePath="/posts" />;
}
