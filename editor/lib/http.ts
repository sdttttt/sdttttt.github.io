/** 路由处理器的统一错误出口 */

import { NextResponse } from 'next/server';
import { ApiError } from './posts.ts';

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof ApiError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error(e);
  return NextResponse.json({ error: String(e instanceof Error ? e.message : e) }, { status: 500 });
}
