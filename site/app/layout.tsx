import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Background } from '../components/Background.tsx';
import { Footer } from '../components/Footer.tsx';
import { Header } from '../components/Header.tsx';
import { Loader } from '../components/Loader.tsx';
import { ScriptChain } from '../components/ScriptChain.tsx';
import { SITE_SCRIPTS } from '../components/scripts.ts';
import { SITE } from '../lib/content.ts';
import '../styles/fonts.css';
import './globals.css';
import '../styles/app.css';
import '../styles/custom.css';
import '../styles/dracula.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: SITE.title,
    // head.html：非首页 `<title> - site.Title`
    template: `%s - ${SITE.title}`,
  },
  description: SITE.description,
  authors: [{ name: SITE.author }],
  icons: {
    icon: '/favicon.svg',
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    siteName: SITE.title,
    type: 'website',
    locale: 'zh_CN',
  },
};

export const viewport: Viewport = {
  themeColor: SITE.bgColor, // header 内联脚本按暗色切换为 #191919
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // not-ready：uno 的过渡类等首帧后再启用（header 内联脚本 10ms 后移除）
    <html lang="zh-CN" className="not-ready lg:text-base" style={{ '--bg': SITE.bgColor } as React.CSSProperties} suppressHydrationWarning>
      <body className="bg-[--bg] text-black antialiased duration-200 ease-out [-webkit-tap-highlight-color:transparent] dark:text-white">
        <noscript>
          {/* 打字机把标题默认藏起来了（CSS）；无 JS 的访客必须能直接读到 */}
          <style>{'[data-typewriter]{visibility:visible!important}'}</style>
        </noscript>
        <Loader />
        <Header />
        <main className="prose prose-neutral dark:prose-invert relative mx-auto min-h-[calc(100vh-9rem)] max-w-[--w] px-8 pt-14 pb-16">
          {children}
        </main>
        <Footer />
        <Background />
        {/* 打字机等全站脚本按序注入（React 19 不能在 JSX 里渲染 src 脚本） */}
        <ScriptChain srcs={SITE_SCRIPTS} />
      </body>
    </html>
  );
}
