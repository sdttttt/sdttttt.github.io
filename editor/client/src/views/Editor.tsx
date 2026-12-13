/**
 * 编辑视图：front matter 表单 + Markdown 正文 + 右栏实时预览。
 *
 * - 保存走 PUT（服务端做校验 / prettier / rename 归一），改日期可能改名，
 *   通过 onRenamed 通知 App 跳到新文件名
 * - dirty 追踪：表单快照 vs 基线快照；autosave 快照进 localStorage（防崩溃丢稿，
 *   成功保存即清除），挂载时发现未保存快照则给恢复横幅
 * - 图片：拖拽 / 粘贴 → POST /api/images → 光标处插入 markdown
 * - 快捷键：Cmd/Ctrl+S 保存、Cmd/Ctrl+B 粗体、Cmd/Ctrl+I 斜体
 */

import { createEffect, createMemo, createSignal, flush, onSettled, Show } from 'solid-js';
import { api } from '../api.ts';
import { renderMarkdown } from '../md.ts';
import type { PostDetail } from '../types.ts';

/** 原始 date 值 → datetime-local 输入框的值（纯日期补 T00:00:00） */
function toInputDate(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${raw}T00:00:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return `${raw}:00`;
  return raw.slice(0, 19);
}

interface AutosavePayload {
  at: number;
  title: string;
  date: string;
  description: string;
  tags: string;
  draft: boolean;
  body: string;
}

export function Editor(props: {
  file: string;
  onBack: () => void;
  onRenamed: (file: string) => void;
  onDeleted: () => void;
}) {
  const [loading, setLoading] = createSignal(true);
  const [loadError, setLoadError] = createSignal('');
  const [title, setTitle] = createSignal('');
  const [dateInput, setDateInput] = createSignal('');
  const [description, setDescription] = createSignal('');
  const [tagsText, setTagsText] = createSignal('');
  const [draft, setDraft] = createSignal(false);
  const [body, setBody] = createSignal('');

  const [baseline, setBaseline] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [uploading, setUploading] = createSignal(false);
  const [msg, setMsg] = createSignal('');
  const [error, setError] = createSignal('');
  const [restore, setRestore] = createSignal<AutosavePayload | null>(null);

  let originalDateRaw = '';
  let other: Record<string, unknown> = {};
  let bodyRef: HTMLTextAreaElement | undefined;

  const autosaveKey = `editor-draft:${props.file}`;
  const currentForm = (): AutosavePayload => ({
    at: Date.now(),
    title: title(),
    date: dateInput(),
    description: description(),
    tags: tagsText(),
    draft: draft(),
    body: body(),
  });
  const dirty = () => baseline() !== '' && JSON.stringify(currentForm()) !== baseline();

  const applyDetail = (post: PostDetail) => {
    other = { ...post.meta };
    originalDateRaw = typeof post.meta.date === 'string' ? post.meta.date : String(post.meta.date ?? '');
    delete other['title'];
    delete other['date'];
    delete other['description'];
    delete other['tags'];
    delete other['draft'];
    setTitle(typeof post.meta.title === 'string' ? post.meta.title : '');
    setDateInput(toInputDate(originalDateRaw));
    setDescription(typeof post.meta.description === 'string' ? post.meta.description : '');
    setTagsText(
      Array.isArray(post.meta.tags)
        ? post.meta.tags.filter((t): t is string => typeof t === 'string').join(', ')
        : '',
    );
    setDraft(post.meta.draft === true);
    setBody(post.body);
    setBaseline(JSON.stringify(currentForm()));
  };

  onSettled(() => {
    // 挂载：读文章 + 检查 localStorage 里有没有没保存过的快照
    void (async () => {
      try {
        const post = await api.readPost(props.file);
        applyDetail(post);
        setLoading(false);
        const stored = localStorage.getItem(autosaveKey);
        if (stored) {
          try {
            const parsed = JSON.parse(stored) as AutosavePayload;
            if (JSON.stringify({ ...parsed, at: 0 }) !== JSON.stringify({ ...currentForm(), at: 0 })) {
              setRestore(parsed);
            } else {
              localStorage.removeItem(autosaveKey);
            }
          } catch {
            localStorage.removeItem(autosaveKey);
          }
        }
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    })();

    // Cmd/Ctrl+S 全局保存
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // autosave：表单变化 800ms 后写 localStorage（成功保存时清除）
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  createEffect(
    () => (baseline() === '' ? '' : JSON.stringify(currentForm())),
    (json) => {
      if (json === '') return;
      clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => localStorage.setItem(autosaveKey, json), 800);
      return () => clearTimeout(autosaveTimer);
    },
  );

  // 有未保存改动时拦截离开
  createEffect(
    () => dirty(),
    (d) => {
      const handler = (e: BeforeUnloadEvent) => {
        e.preventDefault();
        e.returnValue = '';
      };
      window.onbeforeunload = d ? handler : null;
      return () => {
        window.onbeforeunload = null;
      };
    },
  );

  const preview = createMemo(() => renderMarkdown(body()));
  const charCount = createMemo(() => body().replace(/\s/g, '').length);

  const effectiveDate = (): string => {
    const input = dateInput();
    if (input === toInputDate(originalDateRaw)) return originalDateRaw;
    return input.length === 16 ? `${input}:00` : input;
  };

  const parseTags = (): string[] =>
    tagsText()
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

  const save = async () => {
    if (saving()) return;
    setSaving(true);
    setError('');
    setMsg('');
    try {
      const meta: Record<string, unknown> = { ...other };
      meta['title'] = title().trim();
      meta['date'] = effectiveDate();
      meta['description'] = description();
      meta['tags'] = parseTags();
      if (draft()) meta['draft'] = true;
      else delete meta['draft'];

      const result = await api.savePost(props.file, meta, body());
      localStorage.removeItem(autosaveKey);
      setBaseline(JSON.stringify(currentForm()));
      setMsg(result.renamed ? `已保存，文件改名为 ${result.file}` : '已保存');
      if (result.renamed) props.onRenamed(result.file);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm(`确定删除「${title() || props.file}」？\n该文件与它的线上别名会一并失效，且无法从编辑器恢复。`)) return;
    try {
      await api.deletePost(props.file);
      localStorage.removeItem(autosaveKey);
      props.onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // ── 图片上传（拖拽 / 粘贴）──
  const insertAtCursor = (text: string) => {
    const ta = bodyRef;
    if (!ta) {
      setBody(body() + text);
      return;
    }
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    setBody(body().slice(0, s) + text + body().slice(e));
    flush();
    ta.setSelectionRange(s + text.length, s + text.length);
    ta.focus();
  };

  const upload = async (fileList: File[]) => {
    const files = fileList.filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    setUploading(true);
    setError('');
    try {
      const slug = props.file.replace(/\.md$/, '');
      const { saved } = await api.uploadImages(slug, files);
      for (const img of saved) insertAtCursor(`![图片说明](${img.url})\n`);
      setMsg(`已上传 ${saved.length} 张图片（git 提交时记得带上 static/images/）`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  };

  // ── 选区包裹（粗体 / 斜体）──
  const wrapSelection = (marker: string) => {
    const ta = bodyRef;
    if (!ta) return;
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    const selected = body().slice(s, e);
    setBody(body().slice(0, s) + marker + selected + marker + body().slice(e));
    flush();
    ta.setSelectionRange(s + marker.length, s + marker.length + selected.length);
    ta.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'b') {
      e.preventDefault();
      wrapSelection('**');
    } else if (k === 'i') {
      e.preventDefault();
      wrapSelection('*');
    }
  };

  return (
    <section class="editor">
      <header class="editor-head">
        <button onClick={props.onBack}>← 返回列表</button>
        <span class="editor-file">
          {props.file}
          <Show when={dirty() && !saving()}>
            <span class="dot" title="未保存" />
          </Show>
        </span>
        <span class="editor-status">
          <Show when={msg()}>{msg()}</Show>
          <Show when={uploading()}>
            <span class="muted">图片上传中…</span>
          </Show>
        </span>
        <a class="hugo-link" href={`http://localhost:1313/posts/${props.file.replace(/\.md$/, '')}/`} target="_blank" rel="noreferrer">
          hugo 预览
        </a>
        <button class="danger" onClick={() => void remove()}>
          删除
        </button>
        <button class="primary" disabled={saving()} onClick={() => void save()}>
          {saving() ? '保存中…' : '保存 (⌘S)'}
        </button>
      </header>

      <Show when={error()}>
        <p class="error-line">{error()}</p>
      </Show>

      <Show when={restore()} keyed>
        {(r) => (
          <div class="restore-banner">
            <span>检测到上次未保存的草稿（{new Date(r.at).toLocaleTimeString()}）。</span>
            <button
              onClick={() => {
                setTitle(r.title);
                setDateInput(r.date);
                setDescription(r.description);
                setTagsText(r.tags);
                setDraft(r.draft);
                setBody(r.body);
                setRestore(null);
              }}
            >
              恢复
            </button>
            <button
              onClick={() => {
                localStorage.removeItem(autosaveKey);
                setRestore(null);
              }}
            >
              丢弃
            </button>
          </div>
        )}
      </Show>

      <Show when={loading()}>
        <p class="muted">加载中…</p>
      </Show>
      <Show when={loadError()}>
        <p class="error-line">
          {loadError()} <button onClick={props.onBack}>返回列表</button>
        </p>
      </Show>

      <Show when={!loading() && !loadError()}>
        <div class="editor-grid">
          <div class="editor-form">
            <label>
              标题
              <input
                class="field-title"
                value={title()}
                onInput={(e) => setTitle(e.currentTarget.value)}
                placeholder="文章标题"
              />
            </label>
            <div class="field-row">
              <label>
                日期
                <input
                  type="datetime-local"
                  step="1"
                  value={dateInput()}
                  onInput={(e) => setDateInput(e.currentTarget.value)}
                />
              </label>
              <label class="toggle">
                <input
                  type="checkbox"
                  checked={draft()}
                  onChange={(e) => setDraft(e.currentTarget.checked)}
                />
                草稿（不发布）
              </label>
            </div>
            <label>
              描述
              <input
                value={description()}
                onInput={(e) => setDescription(e.currentTarget.value)}
                placeholder="OG / Twitter 卡片摘要"
              />
            </label>
            <label>
              标签
              <input
                value={tagsText()}
                onInput={(e) => setTagsText(e.currentTarget.value)}
                placeholder="逗号分隔，如：前端, 随笔"
              />
            </label>
            <div class="body-tools">
              <button title="粗体 (⌘B)" onClick={() => wrapSelection('**')}>
                B
              </button>
              <button title="斜体 (⌘I)" onClick={() => wrapSelection('*')}>
                <i>I</i>
              </button>
              <span class="muted">{charCount()} 字</span>
              <span class="muted">拖拽 / 粘贴图片到正文即可上传</span>
            </div>
            <textarea
              ref={(el) => (bodyRef = el)}
              class="body-input"
              spellcheck={false}
              value={body()}
              onInput={(e) => setBody(e.currentTarget.value)}
              onKeyDown={onKeyDown}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void upload([...(e.dataTransfer?.files ?? [])]);
              }}
              onPaste={(e) => {
                const files = [...(e.clipboardData?.files ?? [])];
                if (files.some((f) => f.type.startsWith('image/'))) {
                  e.preventDefault();
                  void upload(files);
                }
              }}
              placeholder="正文（Markdown）…"
            />
          </div>
          <div class="editor-preview">
            <div class="preview-title muted">预览（近似，最终以 hugo 渲染为准）</div>
            <div class="preview-body" innerHTML={preview()} />
          </div>
        </div>
      </Show>
    </section>
  );
}
