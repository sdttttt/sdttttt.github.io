import { NextResponse } from 'next/server';
import { ApiError } from '@/lib/posts.ts';
import { saveImages } from '@/lib/images.ts';
import { errorResponse } from '@/lib/http.ts';

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const slug = String(form.get('slug') ?? '');
    const files: File[] = [];
    for (const entry of form.getAll('files')) {
      if (typeof entry !== 'string') files.push(entry);
    }
    if (files.length === 0) throw new ApiError(400, '没有收到图片');
    return NextResponse.json(await saveImages(slug, files));
  } catch (e) {
    return errorResponse(e);
  }
}
