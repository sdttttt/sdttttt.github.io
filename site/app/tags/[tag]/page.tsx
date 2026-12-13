/** 标签页：/tags/<tag>/（list.html 的 tags 分支：h1 "#tag" + 文章列表） */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PostListItem } from '@/components/PostList.tsx';
import { listTags, postsByTag } from '@/lib/content.ts';

export async function generateStaticParams(): Promise<{ tag: string }[]> {
  const tags = await listTags();
  return tags.map(({ tag }) => ({ tag }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ tag: string }> }): Promise<Metadata> {
  const { tag } = await params;
  return { title: `#${decodeURIComponent(tag)}` };
}

export default async function TagPage({ params }: { params: Promise<{ tag: string }> }) {
  const { tag: raw } = await params;
  const tag = decodeURIComponent(raw);
  const posts = await postsByTag(tag);
  if (posts.length === 0) notFound();
  return (
    <>
      <h1 className="mb-14" data-typewriter>
        #{tag}
      </h1>
      {posts.map((post) => (
        <PostListItem key={post.slug} post={post} />
      ))}
    </>
  );
}
