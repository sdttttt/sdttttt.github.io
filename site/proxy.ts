/**
 * 请求代理（Next 16 的 middleware 继任者）：旧 URL 别名 → 308 现地址。
 *
 * 别名表来自构建期生成的 lib/alias-map.json（静态 import，edge 安全）；
 * 语义与 Hugo 的别名页一致。next.config redirects 在 16.5.1 本地实测
 * 不应用（manifest 有条目但不生效），所以走这里。
 */

import { NextResponse, type NextRequest } from 'next/server';
import aliasMap from './lib/alias-map.json';

const entries = new Map<string, string>(Object.entries(aliasMap));

export default function proxy(request: NextRequest): NextResponse {
  let path = request.nextUrl.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // 非法编码路径直接放行走正常路由
  }
  // 别名表的键没有尾斜杠（Hugo URL 全部带，归一后再查）
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  const destination = entries.get(path);
  if (destination) {
    return NextResponse.redirect(new URL(destination, request.url), 308);
  }
  return NextResponse.next();
}

export const config = {
  // 静态资源与内部路径不进代理
  matcher: ['/((?!_next/static|_next/image|favicon|fonts/|images/|bg/|js/).*)'],
};
