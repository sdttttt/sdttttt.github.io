/** 文章页：/posts/YYYY-MM-DD(-N)/ */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PostArticle } from '@/components/PostArticle.tsx';
import { getPost, listPosts, SITE } from '@/lib/content.ts';

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const posts = await listPosts();
  return posts.map((p) => ({ slug: p.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) return {};
  return {
    title: post.title,
    description: post.description || SITE.description,
    alternates: { canonical: `/posts/${post.slug}` },
    openGraph: {
      title: post.title,
      description: post.description || SITE.description,
      url: `/posts/${post.slug}/`,
      type: 'article',
      publishedTime: post.date,
    },
  };
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) notFound();
  const posts = await listPosts();
  const index = posts.findIndex((p) => p.slug === slug);
  return (
    <PostArticle
      post={post}
      newer={index > 0 ? posts[index - 1]! : null}
      older={index >= 0 && index < posts.length - 1 ? posts[index + 1]! : null}
    />
  );
}
