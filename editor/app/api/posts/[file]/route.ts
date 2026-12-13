import { NextResponse } from 'next/server';
import { ApiError, deletePost, POST_FILE_RE, readPost, savePost } from '@/lib/posts.ts';
import { errorResponse } from '@/lib/http.ts';

type Params = { params: Promise<{ file: string }> };

async function fileName(params: Params['params']): Promise<string> {
  const { file } = await params;
  const decoded = decodeURIComponent(file);
  if (!POST_FILE_RE.test(decoded)) throw new ApiError(400, `非法文件名：${decoded}`);
  return decoded;
}

export async function GET(_req: Request, { params }: Params) {
  try {
    const file = await fileName(params);
    const post = await readPost(file);
    if (!post) throw new ApiError(404, `文件不存在：${file}`);
    return NextResponse.json(post);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: Request, { params }: Params) {
  try {
    const file = await fileName(params);
    const payload = (await req.json()) as { meta?: unknown; body?: unknown };
    const result = await savePost(
      file,
      payload.meta as Record<string, unknown>,
      typeof payload.body === 'string' ? payload.body : '',
    );
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  try {
    const file = await fileName(params);
    await deletePost(file);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
