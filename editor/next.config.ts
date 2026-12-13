import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // 本地工具只跑 next dev，不产出构建
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
      },
    },
  },
};

export default nextConfig;
