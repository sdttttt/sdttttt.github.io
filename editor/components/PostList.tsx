'use client';

/**
 * 文章列表：搜索过滤、draft 标记、git 未提交标记、新建 / 删除入口。
 * （Solid 版平移到 React 惯用法：signal→useState、createMemo→useMemo、
 * onSettled→useEffect、Show/For→条件渲染与 map。）
 */

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api-client.ts';
import type { PostSummary } from '@/lib/types.ts';

export function PostList() {
  const router = useRouter();
  const [posts, setPosts] = useState<PostSummary[] | null>(null);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [onlyDraft, setOnlyDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [p, g] = await Promise.all([api.listPosts(), api.gitDirty()]);
      setPosts(p.posts);
      setDirty(new Set(g.dirty.map((s) => s.replace(/^content\/posts\//, ''))));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (posts ?? []).filter((p) => {
      if (onlyDraft && !p.draft) return false;
      if (!q) return true;
      return p.title.toLowerCase().includes(q) || p.file.toLowerCase().includes(q);
    });
  }, [posts, query, onlyDraft]);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const { file } = await api.createPost();
      void refresh();
      router.push(`/edit/${file}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: PostSummary) => {
    if (
      !confirm(`确定删除「${p.title || p.file}」？\n该文件与它的线上别名会一并失效，且无法从编辑器恢复。`)
    )
      return;
    setError('');
    try {
      await api.deletePost(p.file);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section>
      <header className="list-head">
        <h1>文章管理</h1>
        <div className="list-tools">
          <input
            className="search"
            type="search"
            placeholder="搜索标题 / 文件名…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="toggle">
            <input
              type="checkbox"
              checked={onlyDraft}
              onChange={(e) => setOnlyDraft(e.target.checked)}
            />
            只看草稿
          </label>
          <button className="primary" disabled={busy} onClick={() => void create()}>
            新建文章
          </button>
        </div>
      </header>

      {error && <p className="error-line">{error}</p>}

      {posts === null ? (
        <p className="muted">加载中…</p>
      ) : filtered.length === 0 ? (
        <p className="muted">没有匹配的文章。</p>
      ) : (
        <ul className="post-list">
          {filtered.map((p) => (
            <li
              key={p.file}
              className={p.draft ? 'row draft' : 'row'}
              onClick={() => router.push(`/edit/${p.file}`)}
            >
              <span className="row-title">
                {dirty.has(p.file) && <span className="dot" title="未提交" />}
                {p.title || '(无标题)'}
              </span>
              <span className="row-file">{p.file}</span>
              <span className="row-date">{p.date.slice(0, 10)}</span>
              {p.draft && <span className="badge">草稿</span>}
              <span className="row-tags">{p.tags.join(' / ')}</span>
              <button
                className="danger"
                onClick={(e) => {
                  e.stopPropagation();
                  void remove(p);
                }}
              >
                删除
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
