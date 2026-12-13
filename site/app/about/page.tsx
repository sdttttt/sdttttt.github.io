/** About 页（content/about.md，page 类型：不显示日期；typing: true → 正文打字机） */

import type { Metadata } from 'next';
import { getStaticPage } from '@/lib/content.ts';
import { renderMarkdown } from '@/lib/markdown.ts';
import { TypingBody } from '@/components/TypingBody.tsx';

export async function generateMetadata(): Promise<Metadata> {
  const page = await getStaticPage('about');
  return { title: page?.title ?? 'About' };
}

export default async function AboutPage() {
  const page = await getStaticPage('about');
  if (!page) return null;
  const html = await renderMarkdown(page.markdown);
  return (
    <article>
      <header className="mb-14">
        <h1 className="my-0! pb-2.5" data-typewriter>
          {page.title}
        </h1>
      </header>
      {page.typing ? <TypingBody html={html} /> : <section dangerouslySetInnerHTML={{ __html: html }} />}
    </article>
  );
}
