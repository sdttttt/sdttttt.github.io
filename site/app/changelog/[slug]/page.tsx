/** changelog 单页：/changelog/YYYY-MM-DD/ */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PostArticle } from '@/components/PostArticle.tsx';
import { getChangelog, getChangelogPost } from '@/lib/content.ts';

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const posts = await getChangelog();
  return posts.map((p) => ({ slug: p.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = await getChangelogPost(slug);
  return { title: post?.title ?? slug };
}

export default async function ChangelogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getChangelogPost(slug);
  if (!post) notFound();
  return <PostArticle post={post} newer={null} older={null} />;
}
