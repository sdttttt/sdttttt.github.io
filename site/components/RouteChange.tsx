'use client';

/**
 * 路由变化时的全站 DOM 清理（SPA 导航没有「整页重载」，<html> 上的 class
 * 不再被浏览器天然重置）：移动端菜单的展开态（html.open）需要在换页时
 * 手动收起，否则跳转后菜单overlay 卡在打开状态。dark / pt-bg-on 等
 * 持久性 class 刻意不动。
 */

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

export function RouteChange() {
  const pathname = usePathname();
  useEffect(() => {
    document.documentElement.classList.remove('open');
  }, [pathname]);
  return null;
}
