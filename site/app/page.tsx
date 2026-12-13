/** 首页 = 文章列表第 1 页（hero 粒子标题只在这一页出现） */

import { PostListPage } from '../components/PostList.tsx';
import { HomeTitle } from '../components/HomeTitle.tsx';
import { listPosts, SITE } from '../lib/content.ts';

export default async function Home() {
  const posts = await listPosts();
  const totalPages = Math.max(1, Math.ceil(posts.length / SITE.pagerSize));
  return (
    <>
      <HomeTitle />
      <PostListPage posts={posts.slice(0, SITE.pagerSize)} page={1} totalPages={totalPages} basePath="/" />
    </>
  );
}
