/** 站点页脚：只保留版权行（powered-by 区域已按站主要求移除） */

import { SITE } from '../lib/content.ts';

export function Footer() {
  return (
    <footer className="mx-auto flex h-[4.5rem] max-w-[--w] items-center px-8 text-xs tracking-wider uppercase">
      <div className="opacity-60">{SITE.copyright}</div>
    </footer>
  );
}
