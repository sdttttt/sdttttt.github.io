/**
 * 编辑器的图片上传：把拖进编辑器的图片落到 site/public/images/posts/<slug>/，
 * 返回站内绝对 URL（markdown 直接引用）。
 *
 * 目录口径：新图放 site/public/images/posts/<slug>/ 并提交进仓库（Next 的 public 目录）。
 * slug 用文章文件名去掉 .md（日期天然稳定，不需要给中文标题做 slugify）。
 */

import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ApiError } from './posts.ts';

const SLUG_RE = /^\d{4}-\d{2}-\d{2}(-\d{1,2})?$/;
const EXT_RE = /^\.(png|jpe?g|gif|webp|avif|svg)$/i;

export interface SavedImage {
  /** 仓库相对路径（site/public/images/posts/…） */
  file: string;
  /** 站内绝对 URL（/images/posts/…） */
  url: string;
}

/** 文件名白名单化：保留中英文、数字、点、连字符、下划线，其余压成连字符 */
function safeName(name: string): string {
  const base = name.replace(/[\\/\s]+/g, '-');
  const cleaned = base.replace(/[^\w.一-鿿-]/g, '-').replace(/-{2,}/g, '-');
  return cleaned.replace(/^[-.]+/, '') || 'image';
}

export async function saveImages(
  slug: string,
  files: File[],
  root = '.',
): Promise<{ saved: SavedImage[] }> {
  if (!SLUG_RE.test(slug)) throw new ApiError(400, `非法 slug：${slug}`);
  const dir = join(root, 'site', 'public', 'images', 'posts', slug);
  await mkdir(dir, { recursive: true });

  const saved: SavedImage[] = [];
  for (const file of files) {
    const ext = file.name.match(/\.[a-z0-9]+$/i)?.[0] ?? '';
    if (!EXT_RE.test(ext)) {
      throw new ApiError(400, `不支持的图片格式：${file.name}（仅 png/jpg/gif/webp/avif/svg）`);
    }
    let name = safeName(file.name.replace(/\.[a-z0-9]+$/i, '')) + ext.toLowerCase();
    let path = join(dir, name);
    // 同名不覆盖：加时间戳区分
    if (await exists(path)) {
      const stamp = Date.now().toString(36);
      name = `${stamp}-${name}`;
      path = join(dir, name);
    }
    await writeFile(path, Buffer.from(await file.arrayBuffer()));
    saved.push({
      file: `site/public/images/posts/${slug}/${name}`,
      url: `/images/posts/${slug}/${name}`,
    });
  }
  return { saved };
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
