import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// workspace 根显式定为仓库根：site 的构建期代码跨目录 import ../../scripts/**，
// 仓库根还有一个 bun.lock（多锁文件会让 Turbopack 自己推断并告警）
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

const nextConfig: NextConfig = {
  // Hugo 的 URL 全部带尾斜杠（/posts/2026-11-19/），必须保持一致。
  // 旧 URL 别名走 proxy.ts（redirects 在 16.5.1 本地实测不生效）。
  trailingSlash: true,
  turbopack: {
    root: repoRoot,
  },
};

export default nextConfig;
