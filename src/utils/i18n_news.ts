// Texts of the "What's new" window. German and Japanese use the English texts.
type Dict = Record<string, string>;
const fr: Dict = { news_title: 'Nouveautés', news_updated: 'Le jeu a été mis à jour', news_now: 'Votre version', news_new: 'Nouveau', news_better: 'Amélioré', news_fix: 'Corrigé', news_all: 'Voir toutes les mises à jour', news_ok: 'Jouer', news_close: 'Fermer' };
const en: Dict = { news_title: 'What’s new', news_updated: 'The game has been updated', news_now: 'Your version', news_new: 'New', news_better: 'Better', news_fix: 'Fixed', news_all: 'See every update', news_ok: 'Play', news_close: 'Close' };
const es: Dict = { news_title: 'Novedades', news_updated: 'El juego se ha actualizado', news_now: 'Tu versión', news_new: 'Nuevo', news_better: 'Mejorado', news_fix: 'Corregido', news_all: 'Ver todas las actualizaciones', news_ok: 'Jugar', news_close: 'Cerrar' };
export const NEWS_TRANSLATIONS: Record<'fr' | 'en' | 'es' | 'de' | 'ja', Dict> = { fr, en, es, de: en, ja: en };
