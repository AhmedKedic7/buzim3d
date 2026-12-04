import type { NextRequest } from 'next/server';
import type { WikiSummary } from '@/lib/map/types';

// GET /api/wiki?t=bs:Bužimska tvrđava  ->  summary, image and English link (cached for a day)
const HEADERS = { 'User-Agent': 'Buzim3D/1.0 (3D map of Buzim, BiH)', Accept: 'application/json' };
const ONE_DAY = 86400;

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get('t') ?? '';
  const m = /^([a-z]{2,3}):(.{1,200})$/.exec(t);
  if (!m) return Response.json({ error: 'Expected t=<lang>:<title>' }, { status: 400 });
  const [, lang, rawTitle] = m;
  const title = rawTitle.split('#')[0];
  const slug = encodeURIComponent(title.replace(/ /g, '_'));
  const base = `https://${lang}.wikipedia.org`;

  const [summary, langlinks] = await Promise.all([
    fetch(`${base}/api/rest_v1/page/summary/${slug}`, { headers: HEADERS, next: { revalidate: ONE_DAY } })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch(
      `${base}/w/api.php?action=query&prop=langlinks&lllang=en&llprop=url&format=json&titles=${encodeURIComponent(title)}`,
      { headers: HEADERS, next: { revalidate: ONE_DAY } },
    )
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  if (!summary) return Response.json({ error: 'Article not found' }, { status: 404 });

  const pages = langlinks?.query?.pages ?? {};
  const page = Object.values(pages)[0] as { langlinks?: { url?: string }[] } | undefined;
  const original = summary.originalimage;

  const body: WikiSummary = {
    title: summary.title ?? title,
    description: summary.description ?? null,
    extract: summary.extract ?? null,
    image: original && original.width < 1400 ? original.source : summary.thumbnail?.source ?? null,
    url: summary.content_urls?.desktop?.page ?? `${base}/wiki/${slug}`,
    en: lang === 'en' ? null : page?.langlinks?.[0]?.url ?? null,
  };
  return Response.json(body, {
    headers: { 'Cache-Control': `public, s-maxage=${ONE_DAY}, stale-while-revalidate=${ONE_DAY * 7}` },
  });
}
