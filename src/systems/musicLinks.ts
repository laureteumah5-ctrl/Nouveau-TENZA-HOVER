// Sonix: a music link from any platform. The big ones play in their own
// official embedded player (no API key); a direct audio file plays as is;
// any other link is kept and opened on its site (new tab).
import { youtubeEmbedUrl, youtubeVideo } from './youtube';

export type MusicPlatform = 'youtube' | 'spotify' | 'soundcloud' | 'deezer' | 'apple' | 'vimeo' | 'mixcloud' | 'audio' | 'web';

export interface MusicLink {
  platform: MusicPlatform;
  /** How it plays: an embedded player, an audio file, or only opened on its site. */
  kind: 'embed' | 'audio' | 'open';
  /** The link as pasted (normalised to https). */
  url: string;
  /** What is loaded in the game: the embed's address, the audio file, or the link itself. */
  src: string;
  /** The embedded player's height (px, 300 wide). */
  height: number;
  /** A name to show before one is given (the site, or the file's name). */
  label: string;
}

export const PLATFORM_NAMES: Record<MusicPlatform, string> = {
  youtube: 'YouTube', spotify: 'Spotify', soundcloud: 'SoundCloud', deezer: 'Deezer', apple: 'Apple Music',
  vimeo: 'Vimeo', mixcloud: 'Mixcloud', audio: 'Audio', web: 'Web',
};

const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba)$/i;

const embed = (platform: MusicPlatform, url: string, src: string, height: number): MusicLink =>
  ({ platform, kind: 'embed', url, src, height, label: PLATFORM_NAMES[platform] });

/** What a pasted link is, or null when it is not a web link at all. */
export function musicLink(input: string): MusicLink | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (u.protocol === 'http:') u.protocol = 'https:';
  if (u.protocol !== 'https:' || !u.hostname.includes('.')) return null;
  const url = u.toString();
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const parts = u.pathname.split('/').filter(Boolean);

  // YouTube and YouTube Music
  const yt = youtubeVideo(url);
  // (its JS API on: the dock sets its volume by the distance to the board)
  if (yt) return embed('youtube', url, youtubeEmbedUrl(yt, { api: true }), 169);
  // Spotify: open.spotify.com/(intl-xx/)track|album|playlist|episode|show|artist/<id>
  if (host === 'open.spotify.com') {
    const p = parts[0]?.startsWith('intl-') ? parts.slice(1) : parts;
    const [type, id] = p;
    if (['track', 'album', 'playlist', 'episode', 'show', 'artist'].includes(type ?? '') && /^[A-Za-z0-9]{10,40}$/.test(id ?? '')) {
      return embed('spotify', url, `https://open.spotify.com/embed/${type}/${id}`, type === 'track' || type === 'episode' ? 152 : 352);
    }
  }
  // SoundCloud: the widget reads the track's or the playlist's own page
  if (host === 'soundcloud.com' && parts.length >= 2) {
    const q = new URLSearchParams({ url: `https://soundcloud.com/${parts.join('/')}`, auto_play: 'true', visual: 'false' });
    return embed('soundcloud', url, `https://w.soundcloud.com/player/?${q.toString()}`, parts[1] === 'sets' ? 300 : 166);
  }
  // Deezer: deezer.com/(xx/)track|album|playlist/<number>
  if (host === 'deezer.com') {
    const p = /^[a-z]{2}$/.test(parts[0] ?? '') ? parts.slice(1) : parts;
    const [type, id] = p;
    if (['track', 'album', 'playlist'].includes(type ?? '') && /^\d+$/.test(id ?? '')) {
      return embed('deezer', url, `https://widget.deezer.com/widget/dark/${type}/${id}`, type === 'track' ? 150 : 300);
    }
  }
  // Apple Music: the same address on its embed host
  if (host === 'music.apple.com' && /^[a-z]{2}$/.test(parts[0] ?? '') && ['album', 'playlist', 'song'].includes(parts[1] ?? '')) {
    return embed('apple', url, `https://embed.music.apple.com${u.pathname}${u.search}`, u.searchParams.has('i') || parts[1] === 'song' ? 175 : 450);
  }
  // Vimeo: vimeo.com/<number>
  if (host === 'vimeo.com' && /^\d+$/.test(parts[0] ?? '')) {
    return embed('vimeo', url, `https://player.vimeo.com/video/${parts[0]}?autoplay=1`, 169);
  }
  // Mixcloud: mixcloud.com/<user>/<show>/
  if (host === 'mixcloud.com' && parts.length >= 2) {
    const feed = `/${parts.slice(0, 2).join('/')}/`;
    return embed('mixcloud', url, `https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&mini=1&autoplay=1&feed=${encodeURIComponent(feed)}`, 60);
  }
  // A direct audio file (any site that serves it)
  if (AUDIO_EXT.test(u.pathname)) {
    const file = decodeURIComponent(parts[parts.length - 1] ?? '').replace(AUDIO_EXT, '');
    return { platform: 'audio', kind: 'audio', url, src: url, height: 54, label: file || host };
  }
  // Any other platform: kept, opened on its site
  return { platform: 'web', kind: 'open', url, src: url, height: 0, label: host };
}

/** The volume message a platform's embedded player takes (0..1), or null when it has none. */
export function linkVolumeMessage(link: MusicLink, gain: number): { origin: string; data: string }[] | null {
  const g = Math.max(0, Math.min(1, gain));
  switch (link.platform) {
    case 'youtube': {
      const origin = new URL(link.src).origin;
      return [
        { origin, data: JSON.stringify({ event: 'listening', id: 'tenza-link', channel: 'widget' }) },
        { origin, data: JSON.stringify({ event: 'command', func: 'setVolume', args: [Math.round(g * 100)], id: 'tenza-link', channel: 'widget' }) },
      ];
    }
    case 'soundcloud': return [{ origin: 'https://w.soundcloud.com', data: JSON.stringify({ method: 'setVolume', value: Math.round(g * 100) }) }];
    case 'vimeo': return [{ origin: 'https://player.vimeo.com', data: JSON.stringify({ method: 'setVolume', value: Math.round(g * 100) / 100 }) }];
    default: return null;
  }
}
