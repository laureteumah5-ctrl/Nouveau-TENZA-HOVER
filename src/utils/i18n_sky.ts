// Texts of the painted skies' setting (data/skybox). German and Japanese use
// the English texts.
type Dict = Record<string, string>;

const fr: Dict = {
  sky_title: 'Ciel',
  sky_auto: 'Auto',
  sky_matin: 'Matin',
  sky_midi: 'Midi',
  sky_soir: 'Soir',
  sky_classic: 'Classique',
  sky_desc_auto: 'Selon l’heure du jeu : matin de 5 h à midi, midi de 12 h à 18 h, soir de 18 h à 5 h. Maintenant : {now}.',
  sky_desc_fixed: 'Toujours ce ciel, à toute heure (plus sombre la nuit).',
  sky_desc_classic: 'L’ancien ciel du jeu : un dégradé, sans image.',
};
const en: Dict = {
  sky_title: 'Sky',
  sky_auto: 'Auto',
  sky_matin: 'Morning',
  sky_midi: 'Midday',
  sky_soir: 'Evening',
  sky_classic: 'Classic',
  sky_desc_auto: 'By the game’s time: morning from 5 am to noon, midday from 12 to 6 pm, evening from 6 pm to 5 am. Now: {now}.',
  sky_desc_fixed: 'Always this sky, at any hour (darker at night).',
  sky_desc_classic: 'The game’s former sky: a gradient, no picture.',
};
const es: Dict = {
  sky_title: 'Cielo',
  sky_auto: 'Auto',
  sky_matin: 'Mañana',
  sky_midi: 'Mediodía',
  sky_soir: 'Tarde',
  sky_classic: 'Clásico',
  sky_desc_auto: 'Según la hora del juego: mañana de 5 h a mediodía, mediodía de 12 h a 18 h, tarde de 18 h a 5 h. Ahora: {now}.',
  sky_desc_fixed: 'Siempre este cielo, a cualquier hora (más oscuro de noche).',
  sky_desc_classic: 'El antiguo cielo del juego: un degradado, sin imagen.',
};

export const SKY_TRANSLATIONS = { fr, en, es, de: en, ja: en };
