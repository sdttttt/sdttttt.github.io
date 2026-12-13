/**
 * 本地文章编辑器 — 后端入口（只在本地运行，bind 127.0.0.1）。
 *
 * 浏览器前端（editor/client，vite 构建到 client/dist）+ Bun.serve 后端：
 *   - 静态：/ 与 /assets/* 从 client/dist 提供（产物提交进仓库，clone 即可用）
 *   - API：/api/*（列表 / 读 / 写 / 删 / 传图 / git 状态），逻辑在 posts.ts /
 *     images.ts / gitinfo.ts，保存管线复用仓库脚本（见 posts.ts 头注释）
 *
 * 跑法：
 *   bun run editor        # 构建产物 + API，一个进程，日常使用
 *   bun run editor:dev    # vite dev（HMR，:5173，/api 代理到本进程）+ 本进程
 *
 * 必须从仓库根启动（bun run editor 就是）：posts 管线复用的脚本全部按
 * 相对路径 content/posts 工作。启动时检查一次并给出明确报错。
 */

import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { file } from 'bun';
import { ApiError, createPost, deletePost, listPosts, readPost, savePost, POST_FILE_RE } from './posts.ts';
import { saveImages } from './images.ts';
import { dirtyEditorPaths } from './gitinfo.ts';

const DIST = join(import.meta.dir, '..', 'client', 'dist');
const port = Number(process.env.EDITOR_PORT ?? 7331);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

async function serveStatic(pathname: string): Promise<Response> {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const abs = join(DIST, rel);
  // 防路径穿越（URL 解析已规范掉 ".."，这里是纵深防御）
  if (!abs.startsWith(DIST + '/')) return new Response('Not found', { status: 404 });
  const f = file(abs);
  // file() 是惰性的，缺失文件要显式查存在性（否则落到 500 而不是 404）
  if (!(await f.exists())) return new Response('Not found', { status: 404 });
  const type = MIME[abs.slice(abs.lastIndexOf('.'))] ?? 'application/octet-stream';
  return new Response(f, { headers: { 'content-type': type } });
}

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

async function handleApi(req: Request, pathname: string): Promise<Response> {
  try {
    if (pathname === '/api/posts' && req.method === 'GET') {
      return json({ posts: await listPosts() });
    }
    if (pathname === '/api/posts' && req.method === 'POST') {
      await createPost();
      return json({ ok: true }, 201);
    }
    if (pathname.startsWith('/api/posts/')) {
      const fileName = decodeURIComponent(pathname.slice('/api/posts/'.length));
      if (!POST_FILE_RE.test(fileName)) return json({ error: `非法文件名：${fileName}` }, 400);
      if (req.method === 'GET') {
        const post = await readPost(fileName);
        return post ? json(post) : json({ error: `文件不存在：${fileName}` }, 404);
      }
      if (req.method === 'PUT') {
        const payload = (await req.json()) as { meta?: unknown; body?: unknown };
        const result = await savePost(
          fileName,
          payload.meta as Record<string, unknown>,
          typeof payload.body === 'string' ? payload.body : '',
        );
        return json(result);
      }
      if (req.method === 'DELETE') {
        await deletePost(fileName);
        return json({ ok: true });
      }
    }
    if (pathname === '/api/images' && req.method === 'POST') {
      const form = await req.formData();
      const slug = String(form.get('slug') ?? '');
      // instanceof 过滤 + 断言：bun 全局 File 与 FormData 类型里的 buffer.File
      // 是两个身份（同一运行时对象），类型谓词写不出来
      const files = form.getAll('files').filter((f) => f instanceof File) as File[];
      if (files.length === 0) return json({ error: '没有收到图片' }, 400);
      return json(await saveImages(slug, files));
    }
    if (pathname === '/api/git' && req.method === 'GET') {
      return json({ dirty: await dirtyEditorPaths() });
    }
    return json({ error: 'not found' }, 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
}

Bun.serve({
  port,
  hostname: '127.0.0.1',
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith('/api/')) return handleApi(req, pathname);
    return serveStatic(pathname);
  },
});

console.log(`文章编辑器：http://127.0.0.1:${port}`);
console.log('  dev 模式（HMR）：bun run editor:dev 后打开 http://localhost:5173');

// 启动自检：posts 管线复用的脚本按相对路径工作，必须从仓库根启动
await access('content/posts').catch(() => {
  console.error('✗ 找不到 content/posts/ —— 请从仓库根启动（bun run editor）');
  process.exit(1);
});
