import { NextResponse } from 'next/server';
import { dirtyEditorPaths } from '@/lib/gitinfo.ts';
import { errorResponse } from '@/lib/http.ts';

export async function GET() {
  try {
    return NextResponse.json({ dirty: await dirtyEditorPaths() });
  } catch (e) {
    return errorResponse(e);
  }
}
