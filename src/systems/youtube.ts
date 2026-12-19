// A YouTube link (or a bare video id) pasted on the home's TV: the video's id
// and where to start, for YouTube's own embedded player (no API key needed).

export interface YoutubeVideo {
  id: string;
  /** Where to start (s), from `t=` / `start=` (0: the beginning). */
  start: number;
}

const ID = /^[A-Za-z0-9_-]{11}$/;

/** Seconds from « 90 », « 90s », « 1m30s », « 1h2m3s » (0 if unreadable). */
function seconds(v: string | null): number {
  if (!v) return 0;
  if (/^\d+$/.test(v)) return Number(v);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v);
  if (!m || !m[0]) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/** The video of a link (youtube.com/watch?v=, youtu.be/, /shorts/, /embed/, /live/, m. and music.), or of a bare id; null otherwise. */
export function youtubeVideo(input: string): YoutubeVideo | null {
  const text = input.trim();
  if (ID.test(text)) return { id: text, start: 0 };
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'watch') id = url.searchParams.get('v');
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0] ?? '')) id = parts[1] ?? null;
  }
  if (!id || !ID.test(id)) return null;
  return { id, start: seconds(url.searchParams.get('t') ?? url.searchParams.get('start')) };
}

/** YouTube's embedded player for a video (privacy-enhanced domain). */
export function youtubeEmbedUrl(v: YoutubeVideo): string {
  const q = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1' });
  if (v.start > 0) q.set('start', String(Math.floor(v.start)));
  return `https://www.youtube-nocookie.com/embed/${v.id}?${q.toString()}`;
}

/** A search on YouTube itself (opened in a new tab: the embedded player cannot search). */
export function youtubeSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query.trim())}`;
}
