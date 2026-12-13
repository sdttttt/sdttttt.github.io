/**
 * 编辑器后端的文章读写与保存管线（本地工具，非部署路径）。
 *
 * 核心不变式：**编辑器写出的文件永远能过 preflight**。保存不是"把文本写进文件"，
 * 而是走一遍 CI 同款规则：
 *   ① 校验 front matter（title / date / description 必填，判据复用 checkTitleAndDate）
 *   ② 序列化全部字段（未知字段原值保留，别名 / 私密标记不会丢）
 *   ③ prettier 格式化（与 format-markdown 同版本同默认值，输出逐字节一致）
 *   ④ 写盘后跑 rename 归一（复用 lib/rename-plan 的 buildReport / executePlan：
 *      改日期自动改名、同日重名 -2 后缀、旧 URL 自动进 aliases、git mv 保历史）
 *
 * 所有函数都接受 dir 参数（默认仓库的 content/posts）以便 vitest 在临时目录跑。
 * 不用任何 Bun 专属 API（node: + prettier 而已），vitest 的 node 运行时也能 import。
 */

import { access, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { format } from 'prettier';
import { checkTitleAndDate, parseFrontMatter } from '../../scripts/lib/frontmatter.ts';
import { POSTS_DIR } from '../../scripts/lib/paths.ts';
import { buildReport, detectCollisions, executePlan, findBlockingCollisions } from '../../scripts/lib/rename-plan.ts';

/** 编辑器只管理符合命名规范的文件（YYYY-MM-DD.md，同日多篇 -2/-3） */
export const POST_FILE_RE = /^\d{4}-\d{2}-\d{2}(-\d{1,2})?\.md$/;

export interface PostSummary {
  file: string;
  title: string;
  date: string;
  description: string;
  tags: string[];
  draft: boolean;
}

export interface PostDetail {
  file: string;
  meta: Record<string, unknown>;
  body: string;
}

export interface SaveResult {
  /** 保存后的最终文件名（改日期会被 rename 管线改名，客户端据此跳转） */
  file: string;
  renamed: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ─────────────────────────────────────────────────────────────
// front matter 序列化
// ─────────────────────────────────────────────────────────────

/** 纯日期 / 日期时刻（仓库现样式：裸值不引号） */
const DATEISH_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?$/;

function scalarToYaml(key: string, v: unknown): string {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'string') return DATEISH_RE.test(v) ? v : JSON.stringify(v);
  throw new ApiError(400, `front matter 字段 ${key} 的值类型不受支持（应为标量）`);
}

/**
 * 把 meta（parseFrontMatter 的产物 + 编辑器修改）序列化回 front matter 文本。
 *
 * 只支持仓库实际用到的 YAML 子集（标量 / 标量数组 / 一层嵌套对象）——与
 * scripts/lib/frontmatter.ts 的解析口径一致；更深的结构会**显式报错**而不是
 * 静默降级成字符串（那会毁数据）。字段顺序 = 对象键顺序 = 原文件顺序（编辑器
 * 只改值不重排），样式对齐 prettier 的 YAML 产物（双引号字符串、inline 数组），
 * 之后整体还要过一遍 prettier，这里只需要保证合法且值正确。
 */
export function serializeFrontMatter(meta: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      if (value.length === 0) {
        lines.push(`${key}: []`);
        continue;
      }
      const items = value.map((item) => scalarToYaml(key, item));
      lines.push(`${key}: [${items.join(', ')}]`);
    } else if (typeof value === 'object' && value !== null) {
      const entries = Object.entries(value as Record<string, unknown>);
      if (entries.length === 0) {
        lines.push(`${key}: {}`);
        continue;
      }
      lines.push(`${key}:`);
      for (const [subKey, subValue] of entries) {
        lines.push(`  ${subKey}: ${scalarToYaml(`${key}.${subKey}`, subValue)}`);
      }
    } else {
      lines.push(`${key}: ${scalarToYaml(key, value)}`);
    }
  }
  return `---\n${lines.join('\n')}\n---`;
}

/** 校验编辑器提交的 meta（保存前硬性把关，判据与 validate-posts / rename-posts 一致） */
export function validateMeta(meta: Record<string, unknown>): void {
  if (typeof meta !== 'object' || meta === null) {
    throw new ApiError(400, 'meta 必须是对象');
  }
  const issues = checkTitleAndDate(meta);
  if (issues.length > 0) {
    throw new ApiError(400, `front matter 校验失败：${issues.join('；')}`);
  }
  if (!('description' in meta) || typeof meta.description !== 'string') {
    throw new ApiError(400, 'front matter 校验失败：缺少 description（字符串，可为空串）');
  }
  if (meta.tags !== undefined) {
    if (
      !Array.isArray(meta.tags) ||
      meta.tags.some((t) => typeof t !== 'string')
    ) {
      throw new ApiError(400, 'tags 必须是字符串数组');
    }
  }
  if (meta.draft !== undefined && typeof meta.draft !== 'boolean') {
    throw new ApiError(400, 'draft 必须是布尔值');
  }
  // 序列化一遍：把不支持的深层结构在这一步挡下（不落盘）
  serializeFrontMatter(meta);
}

// ─────────────────────────────────────────────────────────────
// 读写
// ─────────────────────────────────────────────────────────────

export async function listPosts(dir = POSTS_DIR): Promise<PostSummary[]> {
  const entries = await readdir(dir);
  const files = entries.filter((f) => f.endsWith('.md') && f !== '_index.md');
  const posts: PostSummary[] = [];
  for (const file of files) {
    const raw = await readFile(join(dir, file), 'utf8');
    const meta = parseFrontMatter(raw);
    posts.push({
      file,
      title: typeof meta.title === 'string' ? meta.title : '',
      date: typeof meta.date === 'string' || typeof meta.date === 'number' ? String(meta.date) : '',
      description: typeof meta.description === 'string' ? meta.description : '',
      tags: Array.isArray(meta.tags) ? meta.tags.filter((t): t is string => typeof t === 'string') : [],
      draft: meta.draft === true,
    });
  }
  // ISO 日期字符串的字典序 = 时间序，倒序即最新在前
  posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.file.localeCompare(b.file)));
  return posts;
}

export async function readPost(file: string, dir = POSTS_DIR): Promise<PostDetail | null> {
  if (!POST_FILE_RE.test(file)) throw new ApiError(400, `非法文件名：${file}`);
  const path = join(dir, file);
  if (!(await exists(path))) return null;
  const raw = await readFile(path, 'utf8');
  const meta = parseFrontMatter(raw);
  const block = raw.match(/^---\n[\s\S]*?\n---\n?/);
  // 正文两侧的空行都压掉（写回时 savePost 会统一补），textarea 里不留隐形尾空行
  const body = block ? raw.slice(block[0]!.length).replace(/^\n+/, '').replace(/\n+$/, '') : raw.trimEnd();
  return { file, meta, body };
}

export async function deletePost(file: string, dir = POSTS_DIR): Promise<void> {
  if (!POST_FILE_RE.test(file)) throw new ApiError(400, `非法文件名：${file}`);
  const path = join(dir, file);
  if (!(await exists(path))) throw new ApiError(404, `文件不存在：${file}`);
  await rm(path);
}

// ─────────────────────────────────────────────────────────────
// 保存管线
// ─────────────────────────────────────────────────────────────

/** prettier 格式化（与 format-markdown 任务同版本同默认配置，逐字节一致） */
export async function formatMarkdown(content: string): Promise<string> {
  return format(content, { parser: 'markdown' });
}

/**
 * 写盘后把全目录的文件名归一到 YYYY-MM-DD(-N).md 规范。
 *
 * 复用 lib/rename-plan 的计划 / 守卫 / 执行三件套：目标名被现存文件占用或计划之间
 * 同名冲突时保守报错（数据安全优先），其余情况正常改名 + 追加旧 URL 进 aliases
 * （executePlan 内部优先 git mv 保历史）。返回 旧文件名 → 新文件名 映射。
 */
async function normalizeNames(): Promise<Map<string, string>> {
  const { plans, files } = await buildReport();
  if (plans.length === 0) return new Map();
  const blocking = findBlockingCollisions(plans, files);
  if (blocking.size > 0) {
    const detail = [...blocking].map(([name, olds]) => `${name} ← ${olds.join(', ')}`).join('；');
    throw new ApiError(409, `改名目标被现存文件占用，已放弃改名（文件已保存但文件名未归一）：${detail}`);
  }
  const collisions = detectCollisions(plans);
  if (collisions.size > 0) {
    throw new ApiError(409, `改名计划内部同名冲突，已放弃改名（文件已保存但文件名未归一）`);
  }
  const moved = new Map<string, string>();
  for (const plan of plans) {
    await executePlan(plan);
    moved.set(basename(plan.oldPath), basename(plan.newPath));
  }
  return moved;
}

/**
 * 保存文章：校验 → 序列化 → prettier → 写盘 → rename 归一。
 * 返回最终文件名（改日期会被改名，客户端要跳到新名字）。
 */
export async function savePost(
  file: string,
  meta: Record<string, unknown>,
  body: string,
  dir = POSTS_DIR,
): Promise<SaveResult> {
  if (!POST_FILE_RE.test(file)) throw new ApiError(400, `非法文件名：${file}`);
  validateMeta(meta);

  const front = serializeFrontMatter(meta);
  const content = `${front}\n\n${body.replace(/^\n+/, '').replace(/\n+$/, '')}\n`;
  const formatted = await formatMarkdown(content);
  await writeFile(join(dir, file), formatted, 'utf8');

  const moved = await normalizeNames();
  const finalFile = moved.get(file) ?? file;
  return { file: finalFile, renamed: finalFile !== file };
}

/** 本地时间 → `YYYY-MM-DDTHH:mm:ss`（datetime-local 同款，无时区后缀） */
export function toLocalDateTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * 新建文章：模板 + 现在的时刻，draft: true（写完再发布，防误上线）。
 * 文件名取当天日期，被占用时依次找 -2、-3…（规范仓库里首个空位 = 排序正确位）。
 */
export async function createPost(dir = POSTS_DIR, now = new Date()): Promise<{ file: string }> {
  await mkdir(dir, { recursive: true });
  const day = toLocalDateTime(now).slice(0, 10);
  let name = '';
  for (let i = 1; i <= 99; i++) {
    const candidate = i === 1 ? `${day}.md` : `${day}-${i}.md`;
    if (!(await exists(join(dir, candidate)))) {
      name = candidate;
      break;
    }
  }
  if (!name) throw new ApiError(409, `今天（${day}）的文章位已用完`);
  const meta: Record<string, unknown> = {
    title: '无标题',
    date: toLocalDateTime(now),
    description: '',
    tags: [],
    draft: true,
  };
  const content = await formatMarkdown(`${serializeFrontMatter(meta)}\n\n`);
  await writeFile(join(dir, name), content, 'utf8');
  // 自愈：万一目录里已有不合规范的文件名，这次新建顺带归一
  const moved = await normalizeNames();
  return { file: moved.get(name) ?? name };
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
