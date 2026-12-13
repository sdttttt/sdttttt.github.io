'use client';

/**
 * 文章列表：搜索过滤、draft 标记、git 未提交标记、新建 / 删除入口。
 * 删除走 ConfirmDialog（Headless UI Dialog），不再用原生 confirm()。
 */

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api-client.ts';
import type { PostSummary } from '@/lib/types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { Toggle } from './Toggle.tsx';
import { btnDangerOutline, btnPrimary, cardCls, inputCls } from './ui.ts';

const draftBadge =
  'inline-flex shrink-0 items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-400/10 dark:text-amber-300 dark:ring-amber-400/20';

export function PostList() {
  const router = useRouter();
  const [posts, setPosts] = useState<PostSummary[] | null>(null);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [onlyDraft, setOnlyDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<PostSummary | null>(null);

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
    setError('');
    try {
      await api.deletePost(p.file);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <div className="mx-auto max-w-5xl px-6 py-10">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            文章管理
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <svg
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
                />
              </svg>
              <input
                className={`${inputCls} w-60 py-1.5 pl-8`}
                type="search"
                placeholder="搜索标题 / 文件名…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <Toggle checked={onlyDraft} onChange={setOnlyDraft} label="只看草稿" />
            <button className={btnPrimary} disabled={busy} onClick={() => void create()}>
              新建文章
            </button>
          </div>
        </header>

        {error && (
          <div className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        {posts === null ? (
          <p className="text-sm text-slate-400">加载中…</p>
        ) : filtered.length === 0 ? (
          <div className={`${cardCls} p-10 text-center text-sm text-slate-400`}>
            没有匹配的文章。
          </div>
        ) : (
          <ul
            className={`${cardCls} divide-y divide-slate-100 overflow-hidden dark:divide-slate-800`}
          >
            {filtered.map((p) => (
              <li
                key={p.file}
                className="group flex cursor-pointer items-center gap-4 px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                onClick={() => router.push(`/edit/${p.file}`)}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {dirty.has(p.file) && (
                      <span className="size-1.5 shrink-0 rounded-full bg-amber-500" title="未提交" />
                    )}
                    <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {p.title || '(无标题)'}
                    </span>
                    {p.draft && <span className={draftBadge}>草稿</span>}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-400">
                    {p.file} · {p.date.slice(0, 10)}
                    {p.tags.length > 0 && ` · ${p.tags.join(' / ')}`}
                  </div>
                </div>
                <button
                  className={`${btnDangerOutline} px-2.5 py-1.5 text-xs opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPendingDelete(p);
                  }}
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除文章"
        description={
          <>
            确定删除「<span className="font-medium text-slate-700 dark:text-slate-200">{pendingDelete?.title || pendingDelete?.file}</span>
            」？该文件与它的线上别名会一并失效，且无法从编辑器恢复。
          </>
        }
        onConfirm={() => pendingDelete && void remove(pendingDelete)}
        onClose={() => setPendingDelete(null)}
      />
    </div>
  );
}
