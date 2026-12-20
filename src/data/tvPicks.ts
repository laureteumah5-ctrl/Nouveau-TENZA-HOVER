// The home TV's own selection: well-known videos shown with their thumbnails
// when the server has no YouTube key (search and trending need one). The
// server checks each one with YouTube's oEmbed (no key: exists, may be
// embedded) and the TV hides any whose thumbnail does not load.
import type { TvCategory, TvVideo } from '../systems/tvBrowse';

type Pick = [id: string, title: string, channel: string];

const MUSIC: Pick[] = [
  ['kJQP7kiw5Fk', 'Despacito ft. Daddy Yankee', 'Luis Fonsi'],
  ['JGwWNGJdvx8', 'Shape of You', 'Ed Sheeran'],
  ['OPf0YbXqDm0', 'Uptown Funk ft. Bruno Mars', 'Mark Ronson'],
  ['RgKAFK5djSk', 'See You Again ft. Charlie Puth', 'Wiz Khalifa'],
  ['9bZkp7q19f0', 'GANGNAM STYLE', 'PSY'],
  ['hT_nvWreIhg', 'Counting Stars', 'OneRepublic'],
  ['YQHsXMglC9A', 'Hello', 'Adele'],
  ['60ItHLz5WEA', 'Faded', 'Alan Walker'],
  ['pRpeEdMmmQ0', 'Waka Waka (This Time for Africa)', 'Shakira'],
  ['4NRXx6U8ABQ', 'Blinding Lights', 'The Weeknd'],
  ['fJ9rUzIMcZQ', 'Bohemian Rhapsody', 'Queen'],
  ['djV11Xbc914', 'Take On Me', 'a-ha'],
  ['Zi_XLOBDo_Y', 'Billie Jean', 'Michael Jackson'],
  ['YykjpeuMNEk', 'Hymn For The Weekend', 'Coldplay'],
  ['e-ORhEE9VVg', 'Blank Space', 'Taylor Swift'],
  ['VHoT4N43jK8', 'Alors on danse', 'Stromae'],
  ['09R8_2nJtjg', 'Sugar', 'Maroon 5'],
  ['dQw4w9WgXcQ', 'Never Gonna Give You Up', 'Rick Astley'],
];

const GAMING: Pick[] = [
  ['QdBZY2fkU-0', 'Grand Theft Auto VI Trailer 1', 'Rockstar Games'],
  ['MmB9b5njVbA', 'Minecraft trailer', 'Minecraft'],
  ['uHGShqcAHlQ', 'The Legend of Zelda: Tears of the Kingdom', 'Nintendo'],
];

const FILMS: Pick[] = [
  ['aqz-KE-bpKQ', 'Big Buck Bunny', 'Blender'],
  ['eRsGyueVLvQ', 'Sintel', 'Blender'],
  ['R6MlUcmOul8', 'Tears of Steel', 'Blender'],
  ['WhXefyLs-uw', 'Spring', 'Blender'],
  ['Y-rmzh0PI3c', 'Cosmos Laundromat', 'Blender'],
  ['mN0zPOpADL4', 'Agent 327: Operation Barbershop', 'Blender'],
  ['SkVqJ1SGeL0', 'Caminandes 3: Llamigos', 'Blender'],
  ['TLkA0RELQ1g', 'Elephants Dream', 'Blender'],
];

const FUN: Pick[] = [
  ['QH2-TGUlwu4', 'Nyan Cat', 'saraj00n'],
  ['_OBlgSz8sSM', 'Charlie bit my finger', 'HDCYT'],
  ['dMH0bHeiRNg', 'Evolution of Dance', 'Judson Laipply'],
  ['J---aiyznGQ', 'Keyboard Cat', 'Charlie Schmidt'],
  ['jNQXAC9IVRw', 'Me at the zoo', 'jawed'],
  ['txqiwrbYGrs', 'David After Dentist', 'booba1234'],
];

const video = ([id, title, channel]: Pick): TvVideo => ({ id, title, channel, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, seconds: 0 });

/** The selection of a category (empty: none for it). */
export const TV_PICKS: Record<TvCategory, TvVideo[]> = {
  '': [...MUSIC.slice(0, 8), ...FILMS.slice(0, 3), ...FUN.slice(0, 2), ...GAMING.slice(0, 1), ...MUSIC.slice(8)].map(video),
  music: MUSIC.map(video),
  gaming: GAMING.map(video),
  sports: [],
  fun: FUN.map(video),
  films: FILMS.map(video),
};

/** Every video of the selection once (for the search without a key). */
export const TV_PICKS_ALL: TvVideo[] = [...MUSIC, ...GAMING, ...FILMS, ...FUN].map(video);

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** The selection's videos matching a search (title or channel, accents ignored). */
export function searchPicks(q: string): TvVideo[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return TV_PICKS_ALL.filter((v) => {
    const hay = fold(`${v.title} ${v.channel}`);
    return words.every((w) => hay.includes(w));
  });
}
