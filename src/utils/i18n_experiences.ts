// Texts of the player's agreement to help TENZA PILOT learn (components/ExperienceSettings). German and Japanese use the English texts.
type Dict = Record<string, string>;

const fr: Dict = {
  xp_title: 'Aider TENZA Pilote à apprendre',
  xp_what: 'Si vous êtes d’accord, le jeu garde de temps en temps quelques secondes de conduite (vitesse, virages, freinage, distance des obstacles et des véhicules), surtout les moments difficiles, et les envoie au serveur du jeu pour les prochains entraînements de l’IA.',
  xp_never: 'Jamais envoyés : votre nom, votre compte, votre appareil, l’endroit où vous êtes, l’heure, vos messages ou votre voix. Rien n’est gardé quand un autre joueur est près de vous.',
  xp_agree: 'J’accepte d’envoyer des moments de conduite anonymes',
  xp_off: 'Désactivé : rien n’est enregistré, rien n’est envoyé.',
  xp_on: 'Activé. Envoyés aujourd’hui : {n} sur {max} au plus. Merci !',
  xp_full: 'Limite du jour atteinte ({max}) : rien de plus n’est enregistré aujourd’hui.',
  xp_closed: 'La collecte n’est pas disponible ici pour le moment : rien n’est enregistré.',
  xp_saver: 'Votre appareil économise les données : rien n’est enregistré.',
  xp_rights: 'Vous pouvez arrêter à tout moment : ce qui attendait est effacé aussitôt. Le serveur efface tout après 180 jours. Comme rien ne dit qu’un moment vient de vous, ceux déjà envoyés ne peuvent pas être retrouvés pour vous être rendus ou retirés un par un.',
};
const en: Dict = {
  xp_title: 'Help TENZA Pilot learn',
  xp_what: 'If you agree, the game now and then keeps a few seconds of riding (speed, turns, braking, distance to obstacles and vehicles), mostly the hard moments, and sends them to the game’s server for the AI’s next trainings.',
  xp_never: 'Never sent: your name, your account, your device, where you are, the time, your messages or your voice. Nothing is kept when another player is near you.',
  xp_agree: 'I agree to send anonymous moments of riding',
  xp_off: 'Off: nothing is recorded, nothing is sent.',
  xp_on: 'On. Sent today: {n} of {max} at most. Thank you!',
  xp_full: 'Today’s limit is reached ({max}): nothing more is recorded today.',
  xp_closed: 'The collection is not available here for now: nothing is recorded.',
  xp_saver: 'Your device is saving data: nothing is recorded.',
  xp_rights: 'You can stop at any time: what was waiting is erased at once. The server erases everything after 180 days. As nothing says that a moment comes from you, those already sent cannot be found again to be given back or removed one by one.',
};
const es: Dict = {
  xp_title: 'Ayudar a TENZA Piloto a aprender',
  xp_what: 'Si estás de acuerdo, el juego guarda de vez en cuando unos segundos de conducción (velocidad, giros, frenadas, distancia a los obstáculos y vehículos), sobre todo los momentos difíciles, y los envía al servidor del juego para los próximos entrenamientos de la IA.',
  xp_never: 'Nunca se envían: tu nombre, tu cuenta, tu dispositivo, el lugar donde estás, la hora, tus mensajes ni tu voz. No se guarda nada cuando otro jugador está cerca de ti.',
  xp_agree: 'Acepto enviar momentos de conducción anónimos',
  xp_off: 'Desactivado: no se graba ni se envía nada.',
  xp_on: 'Activado. Enviados hoy: {n} de {max} como máximo. ¡Gracias!',
  xp_full: 'Límite del día alcanzado ({max}): hoy no se graba nada más.',
  xp_closed: 'La recogida no está disponible aquí por ahora: no se graba nada.',
  xp_saver: 'Tu dispositivo está ahorrando datos: no se graba nada.',
  xp_rights: 'Puedes parar en cualquier momento: lo que esperaba se borra enseguida. El servidor lo borra todo a los 180 días. Como nada indica que un momento sea tuyo, los ya enviados no se pueden encontrar para devolvértelos o quitarlos uno por uno.',
};
export const EXPERIENCE_TRANSLATIONS: Record<'fr' | 'en' | 'es' | 'de' | 'ja', Dict> = { fr, en, es, de: en, ja: en };
