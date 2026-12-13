/** /searchindex.json —— 构建期产出的静态路由（等价 Hugo 的 home JSON 输出格式） */

import { buildSearchIndex } from '../../lib/content.ts';

export const dynamic = 'force-static';

export async function GET(): Promise<Response> {
  const index = await buildSearchIndex();
  return Response.json(index);
}
