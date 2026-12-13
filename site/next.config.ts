import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Hugo 的 URL 全部带尾斜杠（/posts/2026-11-19/），必须保持一致。
  // 旧 URL 别名走 proxy.ts（redirects 在 16.5.1 本地实测不生效）。
  trailingSlash: true,
};

export default nextConfig;
