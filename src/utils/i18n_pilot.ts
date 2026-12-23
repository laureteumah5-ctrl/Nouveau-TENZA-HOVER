// Texts of TENZA PILOT (engine/PilotRide). German and Japanese use the English texts.
type Dict = Record<string, string>;

const fr: Dict = {
  tp_name: 'TENZA Pilote',
  tp_off: 'L’IA au volant',
  tp_loading: 'Chargement…',
  tp_none: 'Indisponible ici',
  tp_pilot: 'L’IA conduit',
  tp_usual: 'Autopilote Pro',
  tp_locked: 'Avec Elite Ultra',
  n_tp_on: '🧠 TENZA Pilote activé : l’IA tient le volant et la vitesse, sous la surveillance de l’autopilote.',
  n_tp_on_later: '🧠 TENZA Pilote prêt : il conduira dès que vous activerez l’autopilote.',
  n_tp_off: 'TENZA Pilote désactivé : l’autopilote habituel conduit.',
  n_tp_locked: '🔒 TENZA Pilote est réservé à l’Assurance Elite Ultra.',
};
const en: Dict = {
  tp_name: 'TENZA Pilot',
  tp_off: 'AI at the wheel',
  tp_loading: 'Loading…',
  tp_none: 'Not available here',
  tp_pilot: 'AI driving',
  tp_usual: 'Pro autopilot',
  tp_locked: 'With Elite Ultra',
  n_tp_on: '🧠 TENZA Pilot on: the AI steers and sets the speed, watched by the autopilot.',
  n_tp_on_later: '🧠 TENZA Pilot ready: it will drive as soon as you switch the autopilot on.',
  n_tp_off: 'TENZA Pilot off: the usual autopilot drives.',
  n_tp_locked: '🔒 TENZA Pilot comes only with the Elite Ultra insurance.',
};
const es: Dict = {
  tp_name: 'TENZA Piloto',
  tp_off: 'La IA al volante',
  tp_loading: 'Cargando…',
  tp_none: 'No disponible aquí',
  tp_pilot: 'Conduce la IA',
  tp_usual: 'Autopiloto Pro',
  tp_locked: 'Con Elite Ultra',
  n_tp_on: '🧠 TENZA Piloto activado: la IA lleva el volante y la velocidad, vigilada por el autopiloto.',
  n_tp_on_later: '🧠 TENZA Piloto listo: conducirá en cuanto actives el autopiloto.',
  n_tp_off: 'TENZA Piloto desactivado: conduce el autopiloto habitual.',
  n_tp_locked: '🔒 TENZA Piloto está reservado al seguro Elite Ultra.',
};
export const PILOT_TRANSLATIONS: Record<'fr' | 'en' | 'es' | 'de' | 'ja', Dict> = { fr, en, es, de: en, ja: en };
