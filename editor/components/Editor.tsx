'use client';

/**
 * 编辑视图：front matter 表单 + Markdown 正文 + 右栏实时预览。
 *
 * - 保存走 PUT（服务端做校验 / prettier / rename 归一）；改日期可能改名，
 *   改名后 router.replace 到新文件名，加载 effect 依赖 file 自动重读
 * - dirty 追踪：表单快照 vs 基线快照；autosave 快照进 localStorage（防崩溃
 *   丢稿，成功保存即清除），挂载时发现未保存快照则给恢复横幅
 * - 图片：拖拽 / 粘贴 → POST /api/images → 光标处插入 markdown
 * - 快捷键：Cmd/Ctrl+S 保存、Cmd/Ctrl+B 粗体、Cmd/Ctrl+I 斜体
 * - 删除走 ConfirmDialog（Headless UI Dialog）；草稿开关是 Headless UI Switch
 */

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api-client.ts';
import { renderMarkdown } from '@/lib/md.ts';
import type { PostDetail } from '@/lib/types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { Toggle } from './Toggle.tsx';
import { btnDangerOutline, btnPrimary, btnSecondary, cardCls, inputCls } from './ui.ts';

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

const fieldLabel = 'mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300';

export function Editor() {
  const router = useRouter();
  const params = useParams<{ file: string }>();
  const file = params.file;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [title, setTitle] = useState('');
  const [dateInput, setDateInput] = useState('');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [draft, setDraft] = useState(false);
  const [body, setBody] = useState('');

  const [baseline, setBaseline] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [restore, setRestore] = useState<AutosavePayload | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 渲染间要保持的可变值：ref（普通 let 每次渲染都会重置）
  const otherRef = useRef<Record<string, unknown>>({});
  const originalDateRef = useRef('');
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelection = useRef<[number, number] | null>(null);

  const autosaveKey = `editor-draft:${file}`;

  const currentForm = (): AutosavePayload => ({
    at: Date.now(),
    title,
    date: dateInput,
    description,
    tags: tagsText,
    draft,
    body,
  });
  const formJson = JSON.stringify(currentForm());
  const dirty = baseline !== '' && formJson !== baseline;

  // 挂载 / 文件名变化（改名跳转）：读文章 + 检查 localStorage 未保存快照
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setRestore(null);
    void (async () => {
      try {
        const post = await api.readPost(file);
        if (cancelled) return;
        otherRef.current = { ...post.meta };
        originalDateRef.current =
          typeof post.meta.date === 'string' ? post.meta.date : String(post.meta.date ?? '');
        delete otherRef.current['title'];
        delete otherRef.current['date'];
        delete otherRef.current['description'];
        delete otherRef.current['tags'];
        delete otherRef.current['draft'];
        const loaded = {
          title: typeof post.meta.title === 'string' ? post.meta.title : '',
          date: toInputDate(originalDateRef.current),
          description: typeof post.meta.description === 'string' ? post.meta.description : '',
          tags: Array.isArray(post.meta.tags)
            ? post.meta.tags.filter((t): t is string => typeof t === 'string').join(', ')
            : '',
          draft: post.meta.draft === true,
          body: post.body,
        };
        setTitle(loaded.title);
        setDateInput(loaded.date);
        setDescription(loaded.description);
        setTagsText(loaded.tags);
        setDraft(loaded.draft);
        setBody(loaded.body);
        setBaseline(
          JSON.stringify({
            at: 0,
            title: loaded.title,
            date: loaded.date,
            description: loaded.description,
            tags: loaded.tags,
            draft: loaded.draft,
            body: loaded.body,
          }),
        );
        setLoading(false);
        const stored = localStorage.getItem(`editor-draft:${file}`);
        if (stored) {
          try {
            const parsed = JSON.parse(stored) as AutosavePayload;
            const loadedJson = JSON.stringify({ ...loaded, at: 0 });
            if (JSON.stringify({ ...parsed, at: 0 }) !== loadedJson) {
              if (!cancelled) setRestore(parsed);
            } else {
              localStorage.removeItem(`editor-draft:${file}`);
            }
          } catch {
            localStorage.removeItem(`editor-draft:${file}`);
          }
        }
      } catch (e) {
        if (cancelled) return;
        setLoadError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在文件名变化时重读；表单状态由 apply 逻辑整体覆写
  }, [file]);

  // autosave：表单变化 800ms 后写 localStorage（成功保存时清除）
  useEffect(() => {
    if (baseline === '') return;
    const timer = setTimeout(() => localStorage.setItem(autosaveKey, formJson), 800);
    return () => clearTimeout(timer);
  }, [formJson, baseline, autosaveKey]);

  // 有未保存改动时拦截离开
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const effectiveDate = (): string => {
    if (dateInput === toInputDate(originalDateRef.current)) return originalDateRef.current;
    return dateInput.length === 16 ? `${dateInput}:00` : dateInput;
  };

  const parseTags = (): string[] =>
    tagsText
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    setMsg('');
    try {
      const meta: Record<string, unknown> = { ...otherRef.current };
      meta['title'] = title.trim();
      meta['date'] = effectiveDate();
      meta['description'] = description;
      meta['tags'] = parseTags();
      if (draft) meta['draft'] = true;
      else delete meta['draft'];

      const result = await api.savePost(file, meta, body);
      localStorage.removeItem(autosaveKey);
      setBaseline(JSON.stringify({ ...currentForm(), at: 0 }));
      if (result.renamed) {
        setMsg(`已保存，文件改名为 ${result.file}`);
        router.replace(`/edit/${result.file}`);
      } else {
        setMsg('已保存');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  // 全局 Cmd/Ctrl+S：经 ref 拿最新 save，避免闭包过期
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const remove = async () => {
    try {
      await api.deletePost(file);
      localStorage.removeItem(autosaveKey);
      router.push('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // ── 图片上传（拖拽 / 粘贴）──
  const insertAtCursor = (text: string) => {
    const ta = bodyRef.current;
    if (!ta) {
      setBody(body + text);
      return;
    }
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    setBody(body.slice(0, s) + text + body.slice(e));
    pendingSelection.current = [s + text.length, s + text.length];
  };

  const upload = async (fileList: File[]) => {
    const files = fileList.filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    setUploading(true);
    setError('');
    try {
      const slug = file.replace(/\.md$/, '');
      const { saved } = await api.uploadImages(slug, files);
      for (const img of saved) insertAtCursor(`![图片说明](${img.url})\n`);
      setMsg(`已上传 ${saved.length} 张图片（git 提交时记得带上 static/images/）`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  };

  // 选区包裹（粗体 / 斜体）：状态更新后由下面的 effect 恢复选区
  const wrapSelection = (marker: string) => {
    const ta = bodyRef.current;
    if (!ta) return;
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    const selected = body.slice(s, e);
    setBody(body.slice(0, s) + marker + selected + marker + body.slice(e));
    pendingSelection.current = [s + marker.length, s + marker.length + selected.length];
  };

  useEffect(() => {
    if (pendingSelection.current && bodyRef.current) {
      const [s, e] = pendingSelection.current;
      bodyRef.current.focus();
      bodyRef.current.setSelectionRange(s, e);
      pendingSelection.current = null;
    }
  }, [body]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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

  const previewHtml = useMemo(() => renderMarkdown(body), [body]);
  const charCount = body.replace(/\s/g, '').length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <div className="mx-auto max-w-[1500px] px-6 py-8">
        <header className="mb-5 flex flex-wrap items-center gap-3">
          <button className={btnSecondary} onClick={() => router.push('/')}>
            ← 返回列表
          </button>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-slate-900 dark:text-white">{file}</span>
            {dirty && !saving && <span className="size-1.5 rounded-full bg-amber-500" title="未保存" />}
          </div>
          <div className="flex-1" />
          {msg && <span className="text-xs text-slate-400">{msg}</span>}
          {uploading && <span className="text-xs text-slate-400">图片上传中…</span>}
          <a
            className="text-xs text-slate-500 transition-colors hover:text-slate-800 dark:hover:text-slate-200"
            href={`http://localhost:3000/posts/${file.replace(/\.md$/, '')}/`}
            target="_blank"
            rel="noreferrer"
            title="需要同时在另一个终端跑 bun run site:dev"
          >
            站点预览 ↗
          </a>
          <button className={btnDangerOutline} onClick={() => setConfirmDelete(true)}>
            删除
          </button>
          <button className={btnPrimary} disabled={saving} onClick={() => void save()}>
            {saving ? '保存中…' : '保存 (⌘S)'}
          </button>
        </header>

        {error && (
          <div className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        {restore && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-400/10 dark:text-amber-300">
            <span>检测到上次未保存的草稿（{new Date(restore.at).toLocaleTimeString()}）。</span>
            <button
              className="font-semibold text-indigo-600 transition-colors hover:text-indigo-500 dark:text-indigo-400"
              onClick={() => {
                setTitle(restore.title);
                setDateInput(restore.date);
                setDescription(restore.description);
                setTagsText(restore.tags);
                setDraft(restore.draft);
                setBody(restore.body);
                setRestore(null);
              }}
            >
              恢复
            </button>
            <button
              className="font-semibold text-slate-500 transition-colors hover:text-slate-700 dark:hover:text-slate-300"
              onClick={() => {
                localStorage.removeItem(autosaveKey);
                setRestore(null);
              }}
            >
              丢弃
            </button>
          </div>
        )}

        {loading && <p className="text-sm text-slate-400">加载中…</p>}
        {loadError && (
          <div className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-950/40 dark:text-red-300">
            {loadError}
            <button className={btnSecondary + ' ml-3'} onClick={() => router.push('/')}>
              返回列表
            </button>
          </div>
        )}

        {!loading && !loadError && (
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className={`${cardCls} p-5`}>
              <div className="space-y-4">
                <label className="block">
                  <span className={fieldLabel}>标题</span>
                  <input
                    className={`${inputCls} !text-base !font-semibold`}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="文章标题"
                  />
                </label>
                <div className="flex items-end justify-between gap-6">
                  <label className="block min-w-0 flex-1">
                    <span className={fieldLabel}>日期</span>
                    <input
                      className={inputCls}
                      type="datetime-local"
                      step="1"
                      value={dateInput}
                      onChange={(e) => setDateInput(e.target.value)}
                    />
                  </label>
                  <div className="pb-1">
                    <Toggle checked={draft} onChange={setDraft} label="草稿（不发布）" />
                  </div>
                </div>
                <label className="block">
                  <span className={fieldLabel}>描述</span>
                  <input
                    className={inputCls}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="OG / Twitter 卡片摘要"
                  />
                </label>
                <label className="block">
                  <span className={fieldLabel}>标签</span>
                  <input
                    className={inputCls}
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="逗号分隔，如：前端, 随笔"
                  />
                </label>
              </div>

              <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  className={btnSecondary + ' px-2.5 py-1 text-xs font-bold'}
                  title="粗体 (⌘B)"
                  onClick={() => wrapSelection('**')}
                >
                  B
                </button>
                <button
                  className={btnSecondary + ' px-2.5 py-1 text-xs italic'}
                  title="斜体 (⌘I)"
                  onClick={() => wrapSelection('*')}
                >
                  I
                </button>
                <span className="ml-1 text-xs text-slate-400">{charCount} 字</span>
                <span className="ml-auto text-xs text-slate-400">拖拽 / 粘贴图片到正文即可上传</span>
              </div>

              <textarea
                ref={bodyRef}
                className="mt-3 block h-[52vh] min-h-80 w-full resize-y rounded-lg border-0 bg-slate-50 p-3.5 font-mono text-[13px] leading-7 text-slate-900 ring-1 ring-inset ring-slate-200 transition-shadow placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-inset focus:ring-indigo-600 dark:bg-slate-950 dark:text-slate-100 dark:ring-slate-800 dark:focus:bg-slate-900"
                spellCheck={false}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={onKeyDown}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void upload([...e.dataTransfer.files]);
                }}
                onPaste={(e) => {
                  const files = [...e.clipboardData.files];
                  if (files.some((f) => f.type.startsWith('image/'))) {
                    e.preventDefault();
                    void upload(files);
                  }
                }}
                placeholder="正文（Markdown）…"
              />
            </div>

            <div className={`${cardCls} sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto`}>
              <div className="sticky top-0 z-10 border-b border-slate-100 bg-white/90 px-5 py-2.5 text-xs font-medium text-slate-400 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
                预览（近似，最终以站点渲染为准）
              </div>
              <div className="preview-body" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="删除文章"
        description={
          <>
            确定删除「<span className="font-medium text-slate-700 dark:text-slate-200">{title || file}</span>
            」？该文件与它的线上别名会一并失效，且无法从编辑器恢复。
          </>
        }
        onConfirm={() => void remove()}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
