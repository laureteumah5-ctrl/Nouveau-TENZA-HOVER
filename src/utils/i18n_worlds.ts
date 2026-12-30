// Texts of the choice of world (components/WorldModal). German and Japanese
// use the English texts.
type Dict = Record<string, string>;
const fr: Dict = {
  world_menu: 'Monde', world_title: 'Choisis ton monde', world_sub: 'On passe d’un monde à l’autre en avion, depuis l’aéroport. Tu gardes tes planches, ton argent et ton niveau partout.',
  world_here: 'Tu es ici', world_start: 'Aller au point de départ',
  world_fly: 'Prendre l’avion · {price}', world_route: 'Itinéraire vers l’aéroport', world_route_note: 'L’avion part de : {name}. Billet : {price}.',
  flight_board: 'Embarquement', flight_leaving: 'Départ de', flight_landing: 'Arrivée à', flight_to: 'En vol vers {name}', flight_skip: 'Appuie sur une touche pour passer', flight_skip_touch: 'Touche l’écran pour passer',
  prompt_airport: 'Prendre l’avion', n_fly_wanted: 'La police te recherche : impossible d’embarquer.', n_chase_travel: 'La police te poursuit : impossible de voyager.', n_fly_money: 'Pas assez d’argent pour l’avion ({price} le billet).', n_fly_paid: 'Billet d’avion payé ({price}), bon voyage !', n_fly_refund: 'Vol annulé : ton billet est remboursé ({price}).', n_fly_route: 'Itinéraire : {name}', n_other_world: 'C’est dans un autre monde : prends l’avion à l’aéroport.',
  world_tenza: 'TENZA City', world_tenza_desc: 'Le centre inspiré de Chicago, l’autoroute A1, les Cèdres, les Érables et le Mont Givré.',
  world_yaounde: 'Yaoundé', world_yaounde_desc: 'La vraie ville, en taille réelle : ses rues, ses bâtiments, ses collines et ses taxis jaunes, d’après les cartes libres et les images satellite.',
  world_yaounde_facts: '15 × 16 km · 400 000 bâtiments · 3 000 km de rues',
  world_tenza_facts: 'Ville, autoroute, quartiers, montagne',
  world_loading: 'En route vers {name}…', world_loading_sub: 'Les rues, le relief et les bâtiments arrivent.',
  world_data: 'Données',
  n_world_ready: 'Bienvenue : {name}', n_world_error: 'Impossible de charger Yaoundé. Vérifie ta connexion et réessaie.',
};
const en: Dict = {
  world_menu: 'World', world_title: 'Choose your world', world_sub: 'You go from one world to the other by plane, from the airport. Your boards, your money and your level follow you everywhere.',
  world_here: 'You are here', world_start: 'Go to the starting point',
  world_fly: 'Take the plane · {price}', world_route: 'Directions to the airport', world_route_note: 'The plane leaves from: {name}. Ticket: {price}.',
  flight_board: 'Boarding', flight_leaving: 'Leaving', flight_landing: 'Arriving in', flight_to: 'Flying to {name}', flight_skip: 'Press a key to skip', flight_skip_touch: 'Tap the screen to skip',
  prompt_airport: 'Take the plane', n_fly_wanted: 'The police is looking for you: you cannot board.', n_chase_travel: 'The police is after you: you cannot travel.', n_fly_money: 'Not enough money for the plane ({price} a ticket).', n_fly_paid: 'Plane ticket paid ({price}), enjoy the trip!', n_fly_refund: 'Flight cancelled: your ticket is refunded ({price}).', n_fly_route: 'Directions: {name}', n_other_world: 'That is in another world: take the plane at the airport.',
  world_tenza: 'TENZA City', world_tenza_desc: 'The centre inspired by Chicago, the A1 highway, Les Cèdres, Les Érables and the Mont Givré.',
  world_yaounde: 'Yaoundé', world_yaounde_desc: 'The real city, life size: its streets, its buildings, its hills and its yellow taxis, from open maps and satellite pictures.',
  world_yaounde_facts: '15 × 16 km · 400,000 buildings · 3,000 km of streets',
  world_tenza_facts: 'City, highway, districts, mountain',
  world_loading: 'On the way to {name}…', world_loading_sub: 'The streets, the hills and the buildings are coming.',
  world_data: 'Data',
  n_world_ready: 'Welcome: {name}', n_world_error: 'Yaoundé could not be loaded. Check your connection and try again.',
};
const es: Dict = {
  world_menu: 'Mundo', world_title: 'Elige tu mundo', world_sub: 'Se pasa de un mundo a otro en avión, desde el aeropuerto. Conservas tus tablas, tu dinero y tu nivel en todas partes.',
  world_here: 'Estás aquí', world_start: 'Ir al punto de partida',
  world_fly: 'Tomar el avión · {price}', world_route: 'Ruta hacia el aeropuerto', world_route_note: 'El avión sale de: {name}. Billete: {price}.',
  flight_board: 'Embarque', flight_leaving: 'Salida de', flight_landing: 'Llegada a', flight_to: 'En vuelo hacia {name}', flight_skip: 'Pulsa una tecla para saltar', flight_skip_touch: 'Toca la pantalla para saltar',
  prompt_airport: 'Tomar el avión', n_fly_wanted: 'La policía te busca: no puedes embarcar.', n_chase_travel: 'La policía te persigue: no puedes viajar.', n_fly_money: 'No hay dinero suficiente para el avión ({price} el billete).', n_fly_paid: 'Billete de avión pagado ({price}), ¡buen viaje!', n_fly_refund: 'Vuelo cancelado: se te devuelve el billete ({price}).', n_fly_route: 'Ruta: {name}', n_other_world: 'Está en otro mundo: toma el avión en el aeropuerto.',
  world_tenza: 'TENZA City', world_tenza_desc: 'El centro inspirado en Chicago, la autopista A1, Les Cèdres, Les Érables y el Mont Givré.',
  world_yaounde: 'Yaundé', world_yaounde_desc: 'La ciudad real, a tamaño real: sus calles, sus edificios, sus colinas y sus taxis amarillos, según mapas libres e imágenes de satélite.',
  world_yaounde_facts: '15 × 16 km · 400 000 edificios · 3000 km de calles',
  world_tenza_facts: 'Ciudad, autopista, barrios, montaña',
  world_loading: 'Rumbo a {name}…', world_loading_sub: 'Las calles, el relieve y los edificios están llegando.',
  world_data: 'Datos',
  n_world_ready: 'Bienvenida: {name}', n_world_error: 'No se pudo cargar Yaundé. Comprueba tu conexión e inténtalo de nuevo.',
};
export const WORLDS_TRANSLATIONS: Record<'fr' | 'en' | 'es' | 'de' | 'ja', Dict> = { fr, en, es, de: en, ja: en };
