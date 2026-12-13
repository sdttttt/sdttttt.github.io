import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// workspace 根显式定为仓库根：site 的构建期代码跨目录 import ../../scripts/**，
// 仓库根还有一个 bun.lock（多锁文件会让 Turbopack 自己推断并告警）
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

const nextConfig: NextConfig = {
  // Hugo 的 URL 全部带尾斜杠（/posts/2026-11-19/），必须保持一致。
  trailingSlash: true,
  // 双模式（见 AGENTS.md「构建模式」）：
  // - 默认 = 部署模式：Vercel 用 Next 构建部署，旧链接走 proxy.ts 308；
  // - SITE_EXPORT=1 = 静态导出：Hugo 式纯静态生成，产出 out/ 目录（HTML +
  //   资产 + tools/gen-alias-pages.ts 的别名页），可部署到任意静态主机。
  //   Proxy 与 export 互斥（官方不支持清单），导出模式由静态别名页接手。
  ...(process.env.SITE_EXPORT === '1' ? { output: 'export' as const } : {}),
  turbopack: {
    root: repoRoot,
  },
};

export default nextConfig;
