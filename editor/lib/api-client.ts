/** 浏览器侧 fetch 封装：统一 JSON 解析与错误信息提取 */

import type { PostDetail, PostSummary, SaveResult, SavedImage } from './types.ts';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // 非 JSON（理论上只有网络层错误）
  }
  if (!res.ok) {
    const message =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `请求失败：${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

export const api = {
  listPosts: () => request<{ posts: PostSummary[] }>('/api/posts'),

  readPost: (file: string) => request<PostDetail>(`/api/posts/${encodeURIComponent(file)}`),

  createPost: () => request<{ ok: true; file: string }>('/api/posts', { method: 'POST' }),

  savePost: (file: string, meta: Record<string, unknown>, body: string) =>
    request<SaveResult>(`/api/posts/${encodeURIComponent(file)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ meta, body }),
    }),

  deletePost: (file: string) =>
    request<{ ok: true }>(`/api/posts/${encodeURIComponent(file)}`, { method: 'DELETE' }),

  uploadImages: async (slug: string, files: File[]) => {
    const form = new FormData();
    form.append('slug', slug);
    for (const f of files) form.append('files', f);
    return request<{ saved: SavedImage[] }>('/api/images', { method: 'POST', body: form });
  },

  gitDirty: () => request<{ dirty: string[] }>('/api/git'),
};
