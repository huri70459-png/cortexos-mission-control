import { NextResponse } from 'next/server';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export const dynamic = 'force-dynamic';

const DOCS_DIR = path.join(process.cwd(), 'docs');

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get('slug');

  try {
    if (slug) {
      if (!/^[a-z0-9-]+\.md$/.test(slug)) {
        return NextResponse.json({ error: 'Invalid slug' }, { status: 400 });
      }
      const content = await readFile(path.join(DOCS_DIR, slug), 'utf8');
      return NextResponse.json({ slug, content });
    }

    const files = (await readdir(DOCS_DIR)).filter((f) => f.endsWith('.md')).sort();
    const docs = await Promise.all(
      files.map(async (file) => {
        const content = await readFile(path.join(DOCS_DIR, file), 'utf8');
        const title =
          content.match(/^#\s+(.+)$/m)?.[1]?.trim() ??
          file.replace(/\.md$/, '').replace(/-/g, ' ');
        return { slug: file, title };
      }),
    );
    return NextResponse.json({ docs });
  } catch {
    return NextResponse.json({ error: 'Docs unavailable' }, { status: 500 });
  }
}
