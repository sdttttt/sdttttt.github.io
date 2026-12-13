/** 首页分页（Hugo：/page/2/ …；无 hero） */

import { notFound } from 'next/navigation';
import { PostListPage } from '@/components/PostList.tsx';
import { listPosts, SITE } from '@/lib/content.ts';

export async function generateStaticParams(): Promise<{ page: string }[]> {
  const posts = await listPosts();
  const totalPages = Math.max(1, Math.ceil(posts.length / SITE.pagerSize));
  return Array.from({ length: Math.max(0, totalPages - 1) }, (_, i) => ({
    page: String(i + 2),
  }));
}

export const dynamicParams = false;

export default async function HomePagerPage({ params }: { params: Promise<{ page: string }> }) {
  const { page: pageStr } = await params;
  const page = Number(pageStr);
  const posts = await listPosts();
  const totalPages = Math.max(1, Math.ceil(posts.length / SITE.pagerSize));
  if (!Number.isInteger(page) || page < 2 || page > totalPages) notFound();
  const start = (page - 1) * SITE.pagerSize;
  return (
    <PostListPage posts={posts.slice(start, start + SITE.pagerSize)} page={page} totalPages={totalPages} basePath="/" />
  );
}
