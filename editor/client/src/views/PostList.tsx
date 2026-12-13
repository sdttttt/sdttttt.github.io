/** 文章列表：搜索过滤、draft 标记、git 未提交标记、新建 / 删除入口 */

import { createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { api } from '../api.ts';
import type { PostSummary } from '../types.ts';

export function PostList(props: { onOpen: (file: string) => void; onChanged: () => void }) {
  const [posts, setPosts] = createSignal<PostSummary[] | null>(null);
  const [dirty, setDirty] = createSignal<Set<string>>(new Set());
  const [query, setQuery] = createSignal('');
  const [onlyDraft, setOnlyDraft] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  const refresh = async () => {
    try {
      const [p, g] = await Promise.all([api.listPosts(), api.gitDirty()]);
      setPosts(p.posts);
      setDirty(new Set(g.dirty.map((s) => s.replace(/^content\/posts\//, ''))));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  onSettled(() => void refresh());

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    return (posts() ?? []).filter((p) => {
      if (onlyDraft() && !p.draft) return false;
      if (!q) return true;
      return p.title.toLowerCase().includes(q) || p.file.toLowerCase().includes(q);
    });
  });

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      await api.createPost();
      await refresh();
      // 新建的都是当天最新的，取过滤后第一条打开
      const first = filtered()[0];
      if (first) props.onOpen(first.file);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: PostSummary) => {
    if (!confirm(`确定删除「${p.title || p.file}」？\n该文件与它的线上别名会一并失效，且无法从编辑器恢复。`)) return;
    setError('');
    try {
      await api.deletePost(p.file);
      await refresh();
      props.onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section>
      <header class="list-head">
        <h1>文章管理</h1>
        <div class="list-tools">
          <input
            class="search"
            type="search"
            placeholder="搜索标题 / 文件名…"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <label class="toggle">
            <input
              type="checkbox"
              checked={onlyDraft()}
              onChange={(e) => setOnlyDraft(e.currentTarget.checked)}
            />
            只看草稿
          </label>
          <button class="primary" disabled={busy()} onClick={create}>
            新建文章
          </button>
        </div>
      </header>

      <Show when={error()}>
        <p class="error-line">{error()}</p>
      </Show>

      <Show
        when={posts() !== null}
        fallback={<p class="muted">加载中…</p>}
      >
        <Show when={filtered().length > 0} fallback={<p class="muted">没有匹配的文章。</p>}>
          <ul class="post-list">
            <For each={filtered()}>
              {(p) => (
                <li class={p.draft ? 'row draft' : 'row'} onClick={() => props.onOpen(p.file)}>
                  <span class="row-title">
                    {dirty().has(p.file) && <span class="dot" title="未提交" />}
                    {p.title || '(无标题)'}
                  </span>
                  <span class="row-file">{p.file}</span>
                  <span class="row-date">{p.date.slice(0, 10)}</span>
                  <Show when={p.draft}>
                    <span class="badge">草稿</span>
                  </Show>
                  <span class="row-tags">{p.tags.join(' / ')}</span>
                  <button
                    class="danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      void remove(p);
                    }}
                  >
                    删除
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
    </section>
  );
}
