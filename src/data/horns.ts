// Horns (K): the board's classic two-tone horn, and the sounds bought in the
// shop (Personnalisation → Klaxon, per board), from the player's sound pack
// "Goofy ahh sounds" (public/horns). Each clip starts where its sound starts
// and is levelled (gain) so that all of them are about as loud.
export interface HornModel {
  id: string;
  name: string;
  /** Sound file (relative to the page); null: the synthesised classic horn. */
  file: string | null;
  /** Price before tax ($). */
  price: number;
  /** Where the sound starts / ends in the file (s), and its level. */
  start: number;
  end: number;
  gain: number;
}

export const DEFAULT_HORN = 'classic';

export const HORN_MODELS: HornModel[] = [
  { id: 'classic', name: 'TENZA', file: null, price: 0, start: 0, end: 0.75, gain: 1 },
  { id: 'vine_boom', name: "Vine Boom", file: 'horns/vine-boom.mp3', price: 120, start: 0.06, end: 1.25, gain: 0.49 },
  { id: 'goofy_slip', name: "Goofy Slip", file: 'horns/goofy-slip.mp3', price: 90, start: 0.15, end: 2.18, gain: 0.36 },
  { id: 'dang', name: "Dang", file: 'horns/dang.mp3', price: 60, start: 0.21, end: 1.07, gain: 0.37 },
  { id: 'oh_my_god', name: "Oh My God", file: 'horns/oh-my-god.mp3', price: 70, start: 0.00, end: 1.53, gain: 0.42 },
  { id: 'dog_doin', name: "What Da Dog Doin", file: 'horns/dog-doin.mp3', price: 90, start: 0.10, end: 1.23, gain: 0.91 },
  { id: 'what_da_hell', name: "What Da Hell", file: 'horns/what-da-hell.mp3', price: 110, start: 0.09, end: 7.38, gain: 1.24 },
  { id: 'aguhhhh', name: "Aguhhhh", file: 'horns/aguhhhh.mp3', price: 80, start: 0.44, end: 10.06, gain: 0.56 },
  { id: 'raaaah', name: "Raaaah", file: 'horns/raaaah.mp3', price: 60, start: 0.32, end: 1.72, gain: 1.86 },
  { id: 'gugugugu', name: "Gugugugu", file: 'horns/gugugugu.mp3', price: 70, start: 0.13, end: 1.96, gain: 0.65 },
  { id: 'goofy_yell', name: "Goofy Yell", file: 'horns/goofy-yell.mp3', price: 70, start: 0.03, end: 2.05, gain: 1.25 },
  { id: 'goofy_runnin', name: "Goofy Runnin'", file: 'horns/goofy-runnin.mp3', price: 80, start: 0.02, end: 1.71, gain: 1.00 },
  { id: 'ahhhhh_run', name: "Ahhhhh Run", file: 'horns/ahhhhh-run.mp3', price: 80, start: 0.03, end: 1.70, gain: 0.41 },
  { id: 'hahaha', name: "Hahaha", file: 'horns/hahaha.mp3', price: 100, start: 0.00, end: 9.72, gain: 1.25 },
  { id: 'life_be_like', name: "My Life Be Like", file: 'horns/life-be-like.mp3', price: 70, start: 0.00, end: 1.02, gain: 1.14 },
  { id: 'life_be_like_2', name: "My Life Be Like 2", file: 'horns/life-be-like-2.mp3', price: 70, start: 0.16, end: 1.09, gain: 2.73 },
  { id: 'na_na_naa', name: "Na Na Naa", file: 'horns/na-na-naa.mp3', price: 90, start: 0.28, end: 2.59, gain: 1.31 },
  { id: 'kitchen_violin', name: "Kitchen Violin", file: 'horns/kitchen-violin.mp3', price: 110, start: 0.30, end: 3.70, gain: 1.18 },
  { id: 'piano_riff', name: "Piano Riff", file: 'horns/piano-riff.mp3', price: 90, start: 0.78, end: 2.96, gain: 1.13 },
  { id: 'goofy_phone', name: "Goofy Phone", file: 'horns/goofy-phone.mp3', price: 80, start: 0.00, end: 2.51, gain: 1.35 },
  { id: 'goofy_ringtone', name: "Goofy Ringtone", file: 'horns/goofy-ringtone.mp3', price: 100, start: 0.22, end: 2.74, gain: 1.30 },
  { id: 'goofy_samsung', name: "Goofy Samsung", file: 'horns/goofy-samsung.mp3', price: 80, start: 0.19, end: 2.69, gain: 1.37 },
  { id: 'samsung_notif', name: "Samsung Notif", file: 'horns/samsung-notif.mp3', price: 60, start: 0.02, end: 1.61, gain: 1.35 },
  { id: 'goofy_notif', name: "Goofy Notification", file: 'horns/goofy-notif.mp3', price: 60, start: 0.00, end: 1.17, gain: 0.77 },
  { id: 'spongebob', name: "Goofy SpongeBob", file: 'horns/spongebob.mp3', price: 100, start: 0.00, end: 3.38, gain: 0.89 },
  { id: 'siren_warning', name: "Siren Warning", file: 'horns/siren-warning.mp3', price: 150, start: 0.28, end: 6.32, gain: 0.71 },
  { id: 'goofy_fart', name: "Goofy Fart", file: 'horns/goofy-fart.mp3', price: 50, start: 0.00, end: 0.34, gain: 0.81 },
  { id: 'fart_reverb', name: "Fart Reverb", file: 'horns/fart-reverb.mp3', price: 70, start: 0.41, end: 4.91, gain: 1.30 },
  { id: 'quick_fart', name: "Quick Fart", file: 'horns/quick-fart.mp3', price: 50, start: 1.70, end: 2.84, gain: 3.00 },
  { id: 'wet_fart', name: "Wet Fart", file: 'horns/wet-fart.mp3', price: 60, start: 0.05, end: 1.53, gain: 1.66 },
];

/** The horn of this id (the classic one when unknown). */
export function getHorn(id: string | null | undefined): HornModel {
  return HORN_MODELS.find((h) => h.id === id) ?? HORN_MODELS[0];
}

/** Customisation key of a horn (shop, per board). */
export const hornKey = (id: string) => `horn_${id}`;

/** A horn id as another player may send it. */
export const HORN_ID_RE = /^[a-z0-9_]{1,24}$/;
