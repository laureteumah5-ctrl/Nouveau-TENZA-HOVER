// Texts of the « HoverHome » phone app (buying a home in the Quartier des
// Cèdres). German and Japanese use the English texts.
type Dict = Record<string, string>;

const fr: Dict = {
  app_d_home: 'Acheter, visiter et revendre une maison au Quartier des Cèdres',
  app_o_home: 'Maisons',
  hh_tab_sale: 'À vendre', hh_tab_mine: 'Ma maison',
  hh_intro: 'Maisons modernes du Quartier des Cèdres, au bout de l’A1 Nord : séjour sous 6 m de plafond, mezzanine, chambre, bureau, garage pour tes planches. Revente à 80 % du prix.',
  hh_count: '{n} maisons à vendre',
  hh_facts: '{area} m² · 2 niveaux · terrain {land} m²',
  hh_pool: 'Piscine', hh_hedge: 'Haie',
  hh_accent_rouge: 'Cadre rouge', hh_accent_ardoise: 'Cadre ardoise', hh_accent_bleu: 'Cadre bleu', hh_accent_sauge: 'Cadre sauge',
  hh_buy: 'Acheter', hh_go: 'Y aller', hh_sell: 'Revendre {amount}', hh_resale: 'Revente : {amount}', hh_back: 'Liste',
  hh_err_money: 'Il te manque {amount}.', hh_err_own_one: 'Tu as déjà une maison : revends-la d’abord (onglet « Ma maison »).', hh_err_not_for_sale: 'Cette maison n’est plus à vendre.',
  hh_bought: '🏡 Bienvenue chez toi : {address} !', hh_sold: '🏡 Maison vendue : {address} (+{amount}).', hh_route_set: 'GPS : itinéraire vers {address}.',
  hh_sell_confirm: 'Revendre {address} pour {amount} ?', hh_confirm: 'Confirmer', hh_cancel: 'Annuler',
  hh_none: 'Tu n’as pas encore de maison. Choisis-en une dans « À vendre » : tu peux la visiter avant (la porte s’ouvre devant toi).',
  hh_owner_hint: 'La porte d’entrée s’ouvre devant toi ; E ouvre le garage, où t’attendent tes planches.',
  hh_paid: 'Payée {amount}',
  hh_prev_facade: 'Façade', hh_prev_trois_quarts: 'Vue 3/4', hh_prev_coupe: 'Coupe', hh_prev_sejour: 'Séjour', hh_prev_garage: 'Garage',
  hh_prev_plan_rdc: 'Plan · rez-de-chaussée', hh_prev_plan_etage: 'Plan · étage',
};
const en: Dict = {
  app_d_home: 'Buy, visit and sell back a home in the Quartier des Cèdres',
  app_o_home: 'Homes',
  hh_tab_sale: 'For sale', hh_tab_mine: 'My home',
  hh_intro: 'Modern homes in the Quartier des Cèdres, at the end of the A1 North: a 6 m high living room, a mezzanine, a bedroom, an office, a garage for your boards. Sold back at 80 % of the price.',
  hh_count: '{n} homes for sale',
  hh_facts: '{area} m² · 2 floors · {land} m² lot',
  hh_pool: 'Pool', hh_hedge: 'Hedge',
  hh_accent_rouge: 'Red frame', hh_accent_ardoise: 'Slate frame', hh_accent_bleu: 'Blue frame', hh_accent_sauge: 'Sage frame',
  hh_buy: 'Buy', hh_go: 'Go there', hh_sell: 'Sell back {amount}', hh_resale: 'Resale: {amount}', hh_back: 'List',
  hh_err_money: 'You are {amount} short.', hh_err_own_one: 'You already have a home: sell it back first (« My home » tab).', hh_err_not_for_sale: 'This home is no longer for sale.',
  hh_bought: '🏡 Welcome home: {address}!', hh_sold: '🏡 Home sold: {address} (+{amount}).', hh_route_set: 'GPS: route to {address}.',
  hh_sell_confirm: 'Sell back {address} for {amount}?', hh_confirm: 'Confirm', hh_cancel: 'Cancel',
  hh_none: 'You have no home yet. Pick one under « For sale »: you can visit it first (its door opens for you).',
  hh_owner_hint: 'The front door opens before you; E opens the garage, where your boards wait for you.',
  hh_paid: 'Paid {amount}',
  hh_prev_facade: 'Front', hh_prev_trois_quarts: '3/4 view', hh_prev_coupe: 'Cutaway', hh_prev_sejour: 'Living room', hh_prev_garage: 'Garage',
  hh_prev_plan_rdc: 'Plan · ground floor', hh_prev_plan_etage: 'Plan · upper floor',
};
const es: Dict = {
  app_d_home: 'Comprar, visitar y revender una casa en el Quartier des Cèdres',
  app_o_home: 'Casas',
  hh_tab_sale: 'En venta', hh_tab_mine: 'Mi casa',
  hh_intro: 'Casas modernas del Quartier des Cèdres, al final de la A1 Norte: salón de 6 m de altura, entreplanta, dormitorio, despacho, garaje para tus tablas. Reventa al 80 % del precio.',
  hh_count: '{n} casas en venta',
  hh_facts: '{area} m² · 2 plantas · terreno de {land} m²',
  hh_pool: 'Piscina', hh_hedge: 'Seto',
  hh_accent_rouge: 'Marco rojo', hh_accent_ardoise: 'Marco pizarra', hh_accent_bleu: 'Marco azul', hh_accent_sauge: 'Marco salvia',
  hh_buy: 'Comprar', hh_go: 'Ir', hh_sell: 'Revender {amount}', hh_resale: 'Reventa: {amount}', hh_back: 'Lista',
  hh_err_money: 'Te faltan {amount}.', hh_err_own_one: 'Ya tienes una casa: revéndela primero (pestaña « Mi casa »).', hh_err_not_for_sale: 'Esta casa ya no está en venta.',
  hh_bought: '🏡 ¡Bienvenido a casa: {address}!', hh_sold: '🏡 Casa vendida: {address} (+{amount}).', hh_route_set: 'GPS: ruta hacia {address}.',
  hh_sell_confirm: '¿Revender {address} por {amount}?', hh_confirm: 'Confirmar', hh_cancel: 'Cancelar',
  hh_none: 'Aún no tienes casa. Elige una en « En venta »: puedes visitarla antes (la puerta se abre ante ti).',
  hh_owner_hint: 'La puerta de entrada se abre ante ti; E abre el garaje, donde te esperan tus tablas.',
  hh_paid: 'Pagada {amount}',
  hh_prev_facade: 'Fachada', hh_prev_trois_quarts: 'Vista 3/4', hh_prev_coupe: 'Corte', hh_prev_sejour: 'Salón', hh_prev_garage: 'Garaje',
  hh_prev_plan_rdc: 'Plano · planta baja', hh_prev_plan_etage: 'Plano · planta alta',
};

export const HOME_TRANSLATIONS = { fr, en, es, de: en, ja: en };
