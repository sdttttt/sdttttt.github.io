/**
 * 站点内容访问层（构建期跑在 node，读仓库根的 content/）。
 *
 * 与 Hugo 的对齐口径：
 *   - mainSections = posts（首页 / 归档 / 搜索 / 前后篇导航都只取这个区）
 *   - draft: true（12 篇）与 build: list: never（5 篇私密）不进任何输出
 *   - 排序 = date 倒序（文章没有 weight 字段，即 Hugo 的默认序）
 *   - URL slug = 文件名去 .md（YYYY-MM-DD(-N)），trailing slash 由 next.config 负责
 *   - .Summary ≈ 渲染后的纯文本；搜索索引的 summary/body 截断与
 *     旧 Hugo 站点的 searchindex.json 一致（300 / 500 rune）
 */

import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseFrontMatter } from '../../scripts/lib/frontmatter.ts';
import { renderMarkdown, markdownToPlainText } from './markdown.ts';

export const SITE = {
  url: 'https://sdttttt.online',
  title: '海边',
  author: 'sdttttt',
  name: 'SDTTTTT',
  avatar: '/avatar.webp',
  description: 'sdttttt 的个人博客：编程笔记与生活随笔。',
  copyright: '© 2026, sdttttt',
  bgColor: '#f0eee6',
  pagerSize: 10, // Hugo [pagination] pagerSize 默认值
} as const;

export interface PostRecord {
  slug: string;
  title: string;
  /** front matter 的原始 date 串（YYYY-MM-DD 或带时刻），ISO 语境下字典序 = 时间序 */
  date: string;
  dateKey: string;
  description: string;
  tags: string[];
  aliases: string[];
  author: string;
  subtitle: string;
  lastmod: string;
  /** build: { list: never } —— 私密文章 */
  private: boolean;
}

export interface PostFull extends PostRecord {
  /** goldmark 对齐的渲染 HTML（rehype 管线） */
  html: string;
  /** 渲染后的纯文本（搜索索引用） */
  plain: string;
  /** front matter `typing: true` —— 正文整篇打字机输出（components/TypingBody） */
  typing: boolean;
}

function contentRoot(sub: string): string {
  // site/ 内构建/开发时 cwd=site，content 在上级；仓库根语境（vitest）直接用 cwd
  const local = join(process.cwd(), 'content');
  const fallback = join(process.cwd(), '..', 'content');
  return existsSync(local) ? join(local, sub) : join(fallback, sub);
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v === undefined || v === null ? fallback : String(v);
}

function parsePost(file: string, raw: string): PostRecord {
  const meta = parseFrontMatter(raw);
  const date = str(meta.date);
  return {
    slug: file.replace(/\.md$/, ''),
    title: str(meta.title, '(无标题)'),
    date,
    dateKey: date.slice(0, 10),
    description: str(meta.description),
    tags: Array.isArray(meta.tags) ? meta.tags.filter((t): t is string => typeof t === 'string') : [],
    aliases: Array.isArray(meta.aliases) ? meta.aliases.filter((a): a is string => typeof a === 'string') : [],
    author: str(meta.author),
    subtitle: str(meta.subtitle),
    lastmod: str(meta.lastmod),
    private: (meta.build as Record<string, unknown> | undefined)?.['list'] === 'never',
  };
}

/** 读一个内容目录的全部 .md（排除 _index.md），不筛 draft —— 筛选是调用方语义 */
async function readDirPosts(sub: string): Promise<{ file: string; raw: string }[]> {
  const dir = contentRoot(sub);
  let files: string[] = [];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const out: { file: string; raw: string }[] = [];
  for (const file of files) {
    if (!file.endsWith('.md') || file === '_index.md') continue;
    out.push({ file, raw: await readFile(join(dir, file), 'utf8') });
  }
  return out;
}

/** 发布的文章（去 draft、去私密），date 倒序 —— mainSections = posts 口径 */
export async function listPosts(): Promise<PostRecord[]> {
  const entries = await readDirPosts('posts');
  return entries
    .map(({ file, raw }) => {
      const meta = parseFrontMatter(raw);
      return { rec: parsePost(file, raw), draft: meta.draft === true };
    })
    .filter(({ draft, rec }) => !draft && !rec.private)
    .map(({ rec }) => rec)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug.localeCompare(b.slug)));
}

export async function getPost(slug: string): Promise<PostFull | null> {
  const path = join(contentRoot('posts'), `${slug}.md`);
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch {
    return null;
  }
  const meta = parseFrontMatter(raw);
  // draft 与私密文章绝不渲染（Hugo 从不输出草稿；generateStaticParams 之外
  // 的按需访问也走这里挡住）
  if (meta.draft === true || (meta.build as Record<string, unknown> | undefined)?.['list'] === 'never') {
    return null;
  }
  const rec = parsePost(`${slug}.md`, raw);
  const html = await renderMarkdown(stripFrontMatter(raw));
  const plain = markdownToPlainText(html);
  return { ...rec, html, plain, typing: meta.typing === true };
}

/** 文章正文（去 front matter）—— markdown 渲染入口用 */
export function stripFrontMatter(raw: string): string {
  const m = raw.match(/^---\n[\s\S]*?\n---\n?/);
  return m ? raw.slice(m[0].length).replace(/^\n+/, '') : raw;
}

export async function getChangelog(): Promise<PostRecord[]> {
  const entries = await readDirPosts('changelog');
  return entries
    .map(({ file, raw }) => {
      const meta = parseFrontMatter(raw);
      return { rec: parsePost(file, raw), draft: meta.draft === true };
    })
    .filter(({ draft, rec }) => !draft && !rec.private)
    .map(({ rec }) => rec)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug.localeCompare(b.slug)));
}

/** changelog 单篇（与 getPost 同构，读 changelog 目录） */
export async function getChangelogPost(slug: string): Promise<PostFull | null> {
  let raw: string;
  try {
    raw = await readFile(join(contentRoot('changelog'), `${slug}.md`), 'utf8');
  } catch {
    return null;
  }
  const meta = parseFrontMatter(raw);
  if (meta.draft === true) return null;
  const rec = parsePost(`${slug}.md`, raw);
  const html = await renderMarkdown(stripFrontMatter(raw));
  const plain = markdownToPlainText(html);
  return { ...rec, html, plain, typing: meta.typing === true };
}

export interface StaticPage {
  name: string;
  title: string;
  markdown: string;
  description: string;
  /** front matter `typing: true` —— 正文整篇打字机输出（components/TypingBody） */
  typing: boolean;
}

/** content/ 根的独立页（about / search / archives；particles 是草稿不迁移） */
export async function getStaticPage(name: string): Promise<StaticPage | null> {
  let raw: string;
  try {
    raw = await readFile(join(contentRoot('.'), `${name}.md`), 'utf8');
  } catch {
    return null;
  }
  const meta = parseFrontMatter(raw);
  if (meta.draft === true) return null;
  return {
    name,
    title: str(meta.title, name),
    description: str(meta.description),
    markdown: stripFrontMatter(raw),
    typing: meta.typing === true,
  };
}

/** 标签聚合（发布文章），按文章数降序、同名按字典序 */
export async function listTags(): Promise<{ tag: string; count: number }[]> {
  const posts = await listPosts();
  const counts = new Map<string, number>();
  for (const p of posts) for (const t of p.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh'));
}

export async function postsByTag(tag: string): Promise<PostRecord[]> {
  return (await listPosts()).filter((p) => p.tags.includes(tag));
}

/** /searchindex.json —— 与旧 Hugo 站点的搜索索引同构 */
export interface SearchEntry {
  title: string;
  url: string;
  date: string;
  tags: string[];
  summary: string;
  body: string;
}

function cut(s: string, n: number): string {
  return [...s].length > n ? [...s].slice(0, n).join('') : s;
}

export async function buildSearchIndex(): Promise<SearchEntry[]> {
  const posts = await listPosts();
  const out: SearchEntry[] = [];
  for (const rec of posts) {
    const full = await getPost(rec.slug);
    if (!full) continue;
    out.push({
      title: rec.title,
      url: `/posts/${rec.slug}/`,
      date: rec.dateKey,
      tags: rec.tags,
      summary: cut(full.plain, 300),
      body: cut(full.plain, 500),
    });
  }
  return out;
}

/** zh 语境的 :date_medium（2026年11月19日） */
export function formatZhDate(date: string): string {
  const y = date.slice(0, 4);
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  return `${y}年${String(m).padStart(2, '0')}月${String(d).padStart(2, '0')}日`;
}

/** 归档页：按年 → 月分组（月内已按时间倒序） */
export interface ArchiveYear {
  year: string;
  months: { label: string; posts: PostRecord[] }[];
}

export async function buildArchives(): Promise<{ total: number; span: string; years: ArchiveYear[] } | null> {
  const posts = await listPosts();
  if (posts.length === 0) return null;
  const yearsMap = new Map<string, Map<string, PostRecord[]>>();
  for (const p of posts) {
    const year = p.dateKey.slice(0, 4);
    const month = p.dateKey.slice(5, 7);
    const months = yearsMap.get(year) ?? new Map();
    months.set(month, [...(months.get(month) ?? []), p]);
    yearsMap.set(year, months);
  }
  const years: ArchiveYear[] = [...yearsMap.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([year, months]) => ({
      year,
      months: [...months.entries()]
        .sort((a, b) => (a[0] < b[0] ? 1 : -1))
        .map(([month, list]) => ({ label: `${Number(month)}月`, posts: list })),
    }));
  return {
    total: posts.length,
    span: `${years[years.length - 1]!.year}–${years[0]!.year}`,
    years,
  };
}
