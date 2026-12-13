/**
 * 站点头部件（自旧 Hugo 主题的 header.html 平移，2026-12-13 迁移）。
 *
 * 暗色默认 + localStorage 持久化的内联脚本原样保留（ignore
 * prefers-color-scheme，2026-12-13 起默认暗色）；身份块 = 32px 头像 + 名字，
 * 右侧 theme.svg 明暗切换（dark:invert）。导航菜单与旧 hugo.toml 的
 * [menu.main] 一致。移动端菜单开关由同一份内联脚本驱动（html.open）。
 *
 * 站内链接走 next/link（SPA 导航，prefetch 懒加载）；布局常驻，本组件
 * 不会在导航时重挂载，内联脚本因此只在首载执行一次（语义不变）。移动端
 * 菜单的展开态由 components/RouteChange.tsx 在路由变化时收起。
 */

import Link from 'next/link';

const DARK_SCRIPT = `
const htmlClass = document.documentElement.classList;
setTimeout(() => { htmlClass.remove('not-ready'); }, 10);
const btnMenu = document.querySelector('.btn-menu');
btnMenu.addEventListener('click', () => { htmlClass.toggle('open'); });
const metaTheme = document.querySelector('meta[name="theme-color"]');
const lightBg = '#f0eee6';
const setDark = (isDark) => {
  metaTheme.setAttribute('content', isDark ? '#191919' : lightBg);
  htmlClass[isDark ? 'add' : 'remove']('dark');
  localStorage.setItem('dark', isDark);
};
const darkVal = localStorage.getItem('dark');
setDark(darkVal ? darkVal === 'true' : true);
const btnDark = document.querySelector('.btn-dark');
btnDark.addEventListener('click', () => { setDark(localStorage.getItem('dark') !== 'true'); });
`;

const MENU = [
  { name: 'Posts', url: '/posts/' },
  { name: 'Archive', url: '/archives/' },
  { name: 'Search', url: '/search/' },
  { name: 'Source', url: 'https://github.com/sdttttt/sdttttt.github.io' },
  { name: 'About', url: '/about/' },
];

const isInternal = (url: string): boolean => url.startsWith('/');

export function Header() {
  return (
    <header className="mx-auto flex h-[4.5rem] max-w-[--w] px-8 whitespace-nowrap lg:justify-center">
      <div className="relative z-50 flex items-center ltr:mr-auto rtl:ml-auto">
        <Link className="-translate-y-[1px] flex items-center text-2xl font-medium" href="/">
          <img
            className="site-avatar mr-3 h-8 w-8 shrink-0"
            src="/avatar.webp"
            alt=""
            width={32}
            height={32}
            decoding="async"
          />
          <span>SDTTTTT</span>
        </Link>
        <div
          className="btn-dark text-[0px] ltr:ml-4 rtl:mr-4 h-6 w-6 shrink-0 cursor-pointer [background:url(/theme.svg)_left_center/cover_no-repeat] dark:invert dark:[background-position:right]"
          role="button"
          aria-label="Dark"
        />
      </div>

      <div
        className="btn-menu relative z-50 flex h-[4.5rem] w-[5rem] shrink-0 cursor-pointer flex-col items-center justify-center gap-2.5 lg:hidden ltr:-mr-8 rtl:-ml-8"
        role="button"
        aria-label="Menu"
      />

      <script dangerouslySetInnerHTML={{ __html: DARK_SCRIPT }} />

      <div className="nav-wrapper fixed inset-x-0 top-full z-40 flex h-full flex-col justify-center bg-[--bg] pb-16 duration-200 select-none lg:static lg:h-auto lg:flex-row lg:bg-transparent! lg:pb-0 lg:transition-none">
        <nav className="lg:ml-12 lg:flex lg:flex-row lg:items-center lg:space-x-10 rtl:space-x-reverse">
          {MENU.map((item) =>
            isInternal(item.url) ? (
              <Link
                key={item.url}
                className="block text-center text-xl leading-[5rem] lg:text-base lg:font-normal"
                href={item.url}
              >
                {item.name}
              </Link>
            ) : (
              <a
                key={item.url}
                className="block text-center text-xl leading-[5rem] lg:text-base lg:font-normal"
                href={item.url}
              >
                {item.name}
              </a>
            ),
          )}
        </nav>
      </div>
    </header>
  );
}
