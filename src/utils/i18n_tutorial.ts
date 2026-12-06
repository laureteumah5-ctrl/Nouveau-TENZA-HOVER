// Texts of the interactive tutorial's goals. German and Japanese use the English texts.
type Dict = Record<string, string>;

const fr: Dict = {
  tut_goal_your_turn: 'À toi :',
  tut_goal_done: 'Bravo, c’est fait !',
  tut_goal_skip: 'Passer l’étape',
  tut_goal_move: 'monte sur la planche et avance de 15 m.',
  tut_goal_accel: 'monte le levier des gaz et atteins 15 km/h.',
  tut_goal_brake: 'roule puis freine jusqu’à l’arrêt.',
  tut_goal_regen: 'active ou coupe le freinage régénératif (Q).',
  tut_goal_camera: 'change de vue (C) ou tourne la caméra.',
  tut_goal_boost: 'déclenche le boost (MAJ, ou double tap à gauche sur écran tactile).',
  tut_goal_charge: 'branche-toi à une borne de recharge (ou passe l’étape).',
  tut_goal_assist: 'active le maintien de voie (J).',
  tut_goal_autopilot: 'pose une destination sur la carte (M) ou lance l’autopilote.',
};
const en: Dict = {
  tut_goal_your_turn: 'Your turn:',
  tut_goal_done: 'Well done!',
  tut_goal_skip: 'Skip step',
  tut_goal_move: 'get on the board and ride 15 m.',
  tut_goal_accel: 'push the throttle up and reach 15 km/h.',
  tut_goal_brake: 'ride, then brake to a stop.',
  tut_goal_regen: 'turn regenerative braking on or off (Q).',
  tut_goal_camera: 'switch the view (C) or turn the camera.',
  tut_goal_boost: 'fire the boost (SHIFT, or double tap on the left on a touch screen).',
  tut_goal_charge: 'plug in at a charging station (or skip the step).',
  tut_goal_assist: 'turn lane keeping on (J).',
  tut_goal_autopilot: 'set a destination on the map (M) or start the autopilot.',
};
const es: Dict = {
  tut_goal_your_turn: 'Te toca:',
  tut_goal_done: '¡Bien hecho!',
  tut_goal_skip: 'Saltar paso',
  tut_goal_move: 'súbete a la tabla y avanza 15 m.',
  tut_goal_accel: 'sube la palanca de gas y alcanza 15 km/h.',
  tut_goal_brake: 'rueda y luego frena hasta parar.',
  tut_goal_regen: 'activa o desactiva el frenado regenerativo (Q).',
  tut_goal_camera: 'cambia de vista (C) o gira la cámara.',
  tut_goal_boost: 'activa el boost (MAYÚS, o doble toque a la izquierda en pantalla táctil).',
  tut_goal_charge: 'conéctate a un punto de recarga (o salta el paso).',
  tut_goal_assist: 'activa el mantenimiento de carril (J).',
  tut_goal_autopilot: 'marca un destino en el mapa (M) o activa el piloto automático.',
};

export const TUTORIAL_TRANSLATIONS = { fr, en, es, de: en, ja: en };
