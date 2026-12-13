import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '../editor.css';

export const metadata: Metadata = {
  title: '文章编辑器',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
