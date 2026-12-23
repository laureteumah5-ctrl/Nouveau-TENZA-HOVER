// The city's people: what the one beside you is up to (the label above the
// nearest passer-by), the TENZA car parks.
type Dict = Record<string, string>;

const fr: Dict = {
  npc_goal_home: 'rentre à la maison',
  npc_goal_work: 'va au bureau',
  npc_goal_store: 'va au TENZA Store',
  npc_goal_browse: 'regarde les planches',
  npc_goal_car: 'rejoint sa voiture',
  npc_goal_park: 'se promène au parc',
  npc_goal_stroll: 'se balade',
  npc_goal_water: 'arrose son jardin',
  npc_goal_fuel: 'fait le plein',
  npc_goal_play: 'joue au parc',
  npc_goal_jog: 'fait son jogging',
  npc_goal_ride: 'file vers {street}',
  npc_goal_charge: 'va recharger sa planche',
  npc_goal_charging: 'recharge sa planche · {pct} %',
  npc_goal_light: 'attend le feu',
  npc_goal_out: 'sort et s’en va',
  st_prompt_lot: 'Garer ta planche sur une place',
  st_n_lot_parked: 'Planche garée au parking TENZA.',
  map_lot: 'Parking TENZA',
};

const en: Dict = {
  npc_goal_home: 'heading home',
  npc_goal_work: 'off to work',
  npc_goal_store: 'going to the TENZA Store',
  npc_goal_browse: 'looking at the boards',
  npc_goal_car: 'walking to their car',
  npc_goal_park: 'walking in the park',
  npc_goal_stroll: 'out for a walk',
  npc_goal_water: 'watering the garden',
  npc_goal_fuel: 'filling up the car',
  npc_goal_play: 'playing in the park',
  npc_goal_jog: 'out for a run',
  npc_goal_ride: 'riding to {street}',
  npc_goal_charge: 'going to charge their board',
  npc_goal_charging: 'charging their board · {pct}%',
  npc_goal_light: 'waiting for the light',
  npc_goal_out: 'heading out',
  st_prompt_lot: 'Park your board in a bay',
  st_n_lot_parked: 'Board parked at the TENZA car park.',
  map_lot: 'TENZA car park',
};

const es: Dict = {
  npc_goal_home: 'vuelve a casa',
  npc_goal_work: 'va al trabajo',
  npc_goal_store: 'va a la TENZA Store',
  npc_goal_browse: 'mira las tablas',
  npc_goal_car: 'va a su coche',
  npc_goal_park: 'pasea por el parque',
  npc_goal_stroll: 'da un paseo',
  npc_goal_water: 'riega su jardín',
  npc_goal_fuel: 'llena el depósito',
  npc_goal_play: 'juega en el parque',
  npc_goal_jog: 'sale a correr',
  npc_goal_ride: 'va hacia {street}',
  npc_goal_charge: 'va a cargar su tabla',
  npc_goal_charging: 'carga su tabla · {pct} %',
  npc_goal_light: 'espera el semáforo',
  npc_goal_out: 'sale y se va',
  st_prompt_lot: 'Aparca tu tabla en una plaza',
  st_n_lot_parked: 'Tabla aparcada en el parking TENZA.',
  map_lot: 'Parking TENZA',
};

export const NPC_TRANSLATIONS = { fr, en, es, de: en, ja: en };
