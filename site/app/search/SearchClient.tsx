'use client';

/**
 * 搜索页的客户端岛：input / status / results 三个元素 + 浏览器端过滤逻辑
 * （site/browser/search.ts）。页面主体（标题 / 简介 / 取数）仍在服务端
 * app/search/page.tsx；配置从 props 传入（旧 #search-config JSON 退役）。
 * 回车打开走 router.push（SPA 导航，省一次整页加载）。
 */

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { attachSearch, type SearchConfig } from '../../browser/search.ts';

export function SearchClient(props: SearchConfig) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!inputRef.current || !listRef.current || !statusRef.current) return;
    return attachSearch(
      { input: inputRef.current, list: listRef.current, status: statusRef.current },
      props,
      (href) => router.push(href),
    );
    // config 来自服务端构建期取数，挂载后不变
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <p className="search__field">
        <input
          ref={inputRef}
          className="search__input"
          id="search-input"
          type="search"
          placeholder="输入关键词，回车打开第一篇…"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          aria-label="站内搜索"
        />
      </p>
      <p className="search__status" ref={statusRef} id="search-status" role="status" aria-live="polite" />
      <ol className="search__results" ref={listRef} id="search-results" />
    </>
  );
}
