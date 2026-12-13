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
 */

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api-client.ts';
import { renderMarkdown } from '@/lib/md.ts';
import type { PostDetail } from '@/lib/types.ts';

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
        setTitle(typeof post.meta.title === 'string' ? post.meta.title : '');
        setDateInput(toInputDate(originalDateRef.current));
        setDescription(typeof post.meta.description === 'string' ? post.meta.description : '');
        setTagsText(
          Array.isArray(post.meta.tags)
            ? post.meta.tags.filter((t): t is string => typeof t === 'string').join(', ')
            : '',
        );
        setDraft(post.meta.draft === true);
        setBody(post.body);
        const loaded = JSON.stringify({
          at: 0,
          title: typeof post.meta.title === 'string' ? post.meta.title : '',
          date: toInputDate(originalDateRef.current),
          description: typeof post.meta.description === 'string' ? post.meta.description : '',
          tags: Array.isArray(post.meta.tags)
            ? post.meta.tags.filter((t): t is string => typeof t === 'string').join(', ')
            : '',
          draft: post.meta.draft === true,
          body: post.body,
        });
        setBaseline(JSON.stringify({ ...currentForm(), at: 0 }));
        setLoading(false);
        const stored = localStorage.getItem(`editor-draft:${file}`);
        if (stored) {
          try {
            const parsed = JSON.parse(stored) as AutosavePayload;
            if (JSON.stringify({ ...parsed, at: 0 }) !== loaded) {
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
    if (!confirm(`确定删除「${title || file}」？\n该文件与它的线上别名会一并失效，且无法从编辑器恢复。`))
      return;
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
    <section className="editor">
      <header className="editor-head">
        <button onClick={() => router.push('/')}>← 返回列表</button>
        <span className="editor-file">
          {file}
          {dirty && !saving && <span className="dot" title="未保存" />}
        </span>
        <span className="editor-status">
          {msg}
          {uploading && <span className="muted">图片上传中…</span>}
        </span>
        <a
          className="hugo-link"
          href={`http://localhost:1313/posts/${file.replace(/\.md$/, '')}/`}
          target="_blank"
          rel="noreferrer"
        >
          hugo 预览
        </a>
        <button className="danger" onClick={() => void remove()}>
          删除
        </button>
        <button className="primary" disabled={saving} onClick={() => void save()}>
          {saving ? '保存中…' : '保存 (⌘S)'}
        </button>
      </header>

      {error && <p className="error-line">{error}</p>}

      {restore && (
        <div className="restore-banner">
          <span>检测到上次未保存的草稿（{new Date(restore.at).toLocaleTimeString()}）。</span>
          <button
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
            onClick={() => {
              localStorage.removeItem(autosaveKey);
              setRestore(null);
            }}
          >
            丢弃
          </button>
        </div>
      )}

      {loading && <p className="muted">加载中…</p>}
      {loadError && (
        <p className="error-line">
          {loadError} <button onClick={() => router.push('/')}>返回列表</button>
        </p>
      )}

      {!loading && !loadError && (
        <div className="editor-grid">
          <div className="editor-form">
            <label>
              标题
              <input
                className="field-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="文章标题"
              />
            </label>
            <div className="field-row">
              <label>
                日期
                <input
                  type="datetime-local"
                  step="1"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                />
              </label>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={draft}
                  onChange={(e) => setDraft(e.target.checked)}
                />
                草稿（不发布）
              </label>
            </div>
            <label>
              描述
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="OG / Twitter 卡片摘要"
              />
            </label>
            <label>
              标签
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="逗号分隔，如：前端, 随笔"
              />
            </label>
            <div className="body-tools">
              <button title="粗体 (⌘B)" onClick={() => wrapSelection('**')}>
                B
              </button>
              <button title="斜体 (⌘I)" onClick={() => wrapSelection('*')}>
                <i>I</i>
              </button>
              <span className="muted">{charCount} 字</span>
              <span className="muted">拖拽 / 粘贴图片到正文即可上传</span>
            </div>
            <textarea
              ref={bodyRef}
              className="body-input"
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
          <div className="editor-preview">
            <div className="preview-title muted">预览（近似，最终以 hugo 渲染为准）</div>
            <div className="preview-body" dangerouslySetInnerHTML={{ __html: previewHtml }} />
          </div>
        </div>
      )}
    </section>
  );
}
