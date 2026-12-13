'use client';

/**
 * 正文打字机的客户端壳（front matter `typing: true` 的文章由 PostArticle
 * 条件渲染）：SSR 输出的正文始终完整（SEO / 无 JS），水合后由
 * site/browser/typing-body.ts 逐块清空再打出来。
 */

import { useEffect, useRef } from 'react';
import { initTypingBody } from '../browser/typing-body.ts';

export function TypingBody({ html }: { html: string }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    return initTypingBody(ref.current);
  }, []);

  return <section ref={ref} dangerouslySetInnerHTML={{ __html: html }} />;
}
