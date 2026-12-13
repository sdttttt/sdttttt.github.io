import { NextResponse } from 'next/server';
import { createPost, listPosts } from '@/lib/posts.ts';
import { errorResponse } from '@/lib/http.ts';

export async function GET() {
  try {
    return NextResponse.json({ posts: await listPosts() });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST() {
  try {
    const { file } = await createPost();
    return NextResponse.json({ ok: true, file }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
