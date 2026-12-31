// What is new in each version of the game, the newest first: the "What's new"
// window (components/ChangelogModal) and CHANGELOG.md (scripts/changelog.ts).
// Each update adds its entry here: the tests ask for one for package.json's version.

export type ChangeKind = 'new' | 'better' | 'fix';
export interface Change { kind: ChangeKind; fr: string; en: string; es: string }
export interface Release { version: string; /** the day it went live (Eastern time) */ date: string; changes: Change[] }

const c = (kind: ChangeKind, fr: string, en: string, es: string): Change => ({ kind, fr, en, es });

export const CHANGELOG: Release[] = [
  {
    version: '2.91',
    date: '2026-12-31',
    changes: [
      c('better', 'Dakar : même moteur que Yaoundé et TENZA City (routes et trottoirs, voies, carrefours et priorités)', 'Dakar: same engine as Yaoundé and TENZA City (roads and pavements, lanes, junctions and right of way)', 'Dakar: mismo motor que Yaundé y TENZA City (calles y aceras, carriles, cruces y prioridades)'),
      c('better', 'Dakar : voitures, taxis et charrettes sur les vraies voies ; les taxis s’arrêtent pour ceux qui les hèlent', 'Dakar: cars, taxis and carts on the real lanes; taxis stop for people who hail them', 'Dakar: coches, taxis y carretas en los carriles reales; los taxis paran a quien les llama'),
      c('better', 'Dakar : habitants qui marchent le long des rues, aux étals et au bord de la route', 'Dakar: people walk along the streets, at the stalls and by the roadside', 'Dakar: la gente camina por las calles, junto a los puestos y al borde de la vía'),
      c('better', 'Dakar : autopilote, boue sur les rues en sable quand il pleut, caméra sur les collines', 'Dakar: autopilot, mud on sand streets in the rain, camera on the hills', 'Dakar: piloto automático, barro en las calles de arena con lluvia, cámara en las colinas'),
    ],
  },
  { version: '2.90', date: '2026-12-31', changes: [
    c('fix', 'Horizon : plus de silhouette blanche de bâtiments sur le ciel bleu ni de bande marron, la brume fond dans le ciel', 'Horizon: no more white skyline of buildings on the blue sky nor brown band, the haze melts into the sky', 'Horizonte: ya no hay silueta blanca de edificios sobre el cielo azul ni franja marrón, la bruma se funde en el cielo'),
    c('new', 'Dakar : 50 TENZA Store dans les rues, du Plateau vers les quartiers', 'Dakar: 50 TENZA Stores in the streets, from the Plateau outwards', 'Dakar: 50 TENZA Store en las calles, del Plateau hacia los barrios'),
    c('new', 'Dakar et Yaoundé : leurs vrais hôpitaux et cliniques, avec un panneau et un guichet de soins ; on se réveille au plus proche', 'Dakar and Yaoundé: their real hospitals and clinics, with a sign and a care desk; you wake up at the nearest one', 'Dakar y Yaundé: sus hospitales y clínicas reales, con un letrero y una ventanilla de atención; despiertas en el más cercano'),
  ] },
  { version: '2.89', date: '2026-12-31', changes: [
    c('new', 'Dakar refait avec les vraies cartes ouvertes, comme Yaoundé : rues, 260 000 bâtiments à leur vraie hauteur, relief, image satellite', 'Dakar rebuilt from the real open maps, like Yaoundé: streets, 260,000 buildings at their real height, relief, satellite image', 'Dakar rehecha con los mapas abiertos reales, como Yaundé: calles, 260 000 edificios a su altura real, relieve, imagen satelital'),
    c('new', 'Dakar : la mer tout autour de la presqu’île, les Mamelles, le Plateau, Gorée et le vrai aéroport de Yoff', 'Dakar: the sea all round the peninsula, the Mamelles, the Plateau, Gorée and the real Yoff airport', 'Dakar: el mar alrededor de la península, las Mamelles, el Plateau, Gorée y el verdadero aeropuerto de Yoff'),
    c('better', 'Dakar : vrais lieux et vraies rues dans NaviCity, circulation et habitants sur les nouvelles rues', 'Dakar: real places and streets in NaviCity, traffic and people on the new streets', 'Dakar: lugares y calles reales en NaviCity, tráfico y habitantes en las nuevas calles'),
  ] },
  { version: '2.88', date: '2026-12-31', changes: [
    c('fix', 'Menu « Monde » : les boutons des cartes étaient coupés (on ne voyait pas « Prendre l’avion » pour Yaoundé)', '“World” menu: the cards’ buttons were cut off (“Take the plane” to Yaoundé was hidden)', 'Menú « Mundo »: los botones de las tarjetas estaban cortados (no se veía « Tomar el avión » a Yaundé)'),
  ] },
  { version: '2.87', date: '2026-12-31', changes: [
    c('fix', 'Aéroport de Dakar : les maisons construites sur la piste et devant le terminal sont retirées', 'Dakar airport: the houses built on the runway and in front of the terminal are gone', 'Aeropuerto de Dakar: se quitaron las casas construidas sobre la pista y delante de la terminal'),
  ] },
  { version: '2.86', date: '2026-12-31', changes: [
    c('new', 'Dakar (Sénégal) est ouverte à tous : vraies rues, maisons, taxis, cars rapides, charrettes et habitants. On y va en avion', 'Dakar (Senegal) is open to everyone: real streets, houses, taxis, cars rapides, carts and people. Fly there', 'Dakar (Senegal) está abierta a todos: calles reales, casas, taxis, cars rapides, carretas y habitantes. Se va en avión'),
    c('better', 'Page de test des admins : après la connexion, on joue avec son compte admin ; le bouton « Profil » fonctionne', 'Admin test page: after signing in you play as your admin account; the “Profile” button works', 'Página de prueba de administradores: tras conectarte juegas con tu cuenta de admin; el botón « Perfil » funciona'),
  ] },
  { version: '2.85', date: '2026-12-31', changes: [
    c('better', 'En coulisses : Dakar (page de test) a ses routes, ses trottoirs et ses habitants', 'Behind the scenes: Dakar (test page) gets its roads, pavements and people', 'Entre bastidores: Dakar (página de prueba) ya tiene sus calles, aceras y habitantes'),
  ] },
  { version: '2.84', date: '2026-12-31', changes: [
    c('better', 'En coulisses : la ville de Dakar est en préparation sur une page de test réservée aux admins', 'Behind the scenes: the city of Dakar is being prepared on an admin-only test page', 'Entre bastidores: la ciudad de Dakar se prepara en una página de prueba solo para administradores'),
    c('better', 'Une lumière dorée en début et en fin de journée, dans tous les mondes', 'A golden light early and late in the day, in every world', 'Una luz dorada al principio y al final del día, en todos los mundos'),
  ] },
  { version: '2.83', date: '2026-12-29', changes: [
    c('better', 'En coulisses : des règles écrites pour les IA qui aident à créer le jeu', 'Behind the scenes: written rules for the AIs that help make the game', 'Entre bastidores: reglas escritas para las IA que ayudan a crear el juego'),
  ] },
  { version: '2.82', date: '2026-12-29', changes: [
    c('new', 'Traces de pas en relief dans la neige de TENZA City et dans la terre mouillée de Yaoundé (graphismes élevé et ultra), avec GroundsJS de Max Liebscher', 'Raised footprints in TENZA City’s snow and in Yaoundé’s wet earth (high and ultra graphics), with GroundsJS by Max Liebscher', 'Huellas en relieve en la nieve de TENZA City y en la tierra mojada de Yaundé (gráficos alto y ultra), con GroundsJS de Max Liebscher'),
    c('new', 'À pied, on va un peu moins vite dans la neige et la boue', 'On foot, you go a little slower in snow and mud', 'A pie, vas un poco más lento en la nieve y el barro'),
  ] },
  { version: '2.81', date: '2026-12-29', changes: [
    c('new', 'Yaoundé : 50 TENZA Store au bord des rues ; la boutique s’ouvre à leur porte (carte et NaviCity aussi)', 'Yaoundé: 50 TENZA Stores beside its streets; the shop opens at their door (on the map and NaviCity too)', 'Yaundé: 50 TENZA Store junto a sus calles; la tienda se abre en su puerta (también en el mapa y NaviCity)'),
  ] },
  { version: '2.80', date: '2026-12-29', changes: [
    c('fix', 'Aéroport de TENZA City : la route devant lui n’est plus cachée sous le gazon', 'TENZA City airport: the road in front of it is no longer hidden under the lawn', 'Aeropuerto de TENZA City: la carretera de delante ya no queda tapada por el césped'),
  ] },
  { version: '2.79', date: '2026-12-29', changes: [
    c('better', 'Police : tant qu’elle te poursuit, tu ne peux pas voyager (avion, téléportation, métro, retour au départ)', 'Police: while it is after you, you cannot travel (plane, teleport, metro, back to the start)', 'Policía: mientras te persigue, no puedes viajar (avión, teletransporte, metro, volver al inicio)'),
  ] },
  { version: '2.78', date: '2026-12-29', changes: [
    c('new', 'Yaoundé a sa propre météo : ciel dégagé, pluie ou brouillard, jamais de neige ni de glace', 'Yaoundé has its own weather: a clear sky, rain or fog, never snow nor ice', 'Yaundé tiene su propio tiempo: cielo despejado, lluvia o niebla, nunca nieve ni hielo'),
    c('new', 'À Yaoundé il fait de 20 °C la nuit à 40 °C l’après-midi, un peu plus frais sous la pluie', 'In Yaoundé it is 20 °C at night up to 40 °C in the afternoon, a little cooler in the rain', 'En Yaundé hace de 20 °C de noche a 40 °C por la tarde, algo más fresco con lluvia'),
    c('better', 'Là-bas, l’écran, les messages et l’app Météo montrent la météo de Yaoundé', 'Over there, the screen, the messages and the Weather app show Yaoundé’s weather', 'Allí, la pantalla, los mensajes y la app Tiempo muestran el tiempo de Yaundé'),
  ] },
  { version: '2.77', date: '2026-12-29', changes: [
    c('fix', 'Yaoundé se charge aussi dans l’aperçu en ligne du jeu', 'Yaoundé also loads in the online preview of the game', 'Yaundé también se carga en la vista previa en línea del juego'),
  ] },
  { version: '2.76', date: '2026-12-29', changes: [
    c('new', 'Nouveau monde : Yaoundé, la vraie ville à sa vraie taille (rues, bâtiments, collines et image satellite réels)', 'New world: Yaoundé, the real city at its real size (real streets, buildings, hills and satellite image)', 'Nuevo mundo: Yaundé, la ciudad real a su tamaño real (calles, edificios, colinas e imagen de satélite reales)'),
    c('new', 'À Yaoundé : motos-taxis, taxis jaunes, minibus, marchés et habitants, avec plus de trafic sur les grandes routes et aux heures de pointe', 'In Yaoundé: moto-taxis, yellow taxis, minibuses, markets and people, with more traffic on the main roads and at rush hour', 'En Yaundé: mototaxis, taxis amarillos, minibuses, mercados y habitantes, con más tráfico en las grandes calles y en hora punta'),
    c('new', 'Menu › Monde : choisis ton monde ; pour y aller, rends-toi à l’aéroport', 'Menu › World: choose your world; to go there, head to the airport', 'Menú › Mundo: elige tu mundo; para ir, ve al aeropuerto'),
    c('new', 'Voyage en avion (250 $, rendu si le vol échoue) : décollage, caméra qui s’éloigne en 3 temps, atterrissage ; des passants avec valises prennent l’avion aussi', 'Plane trip ($250, refunded if the flight fails): take-off, the camera pulls back in 3 steps, landing; passers-by with suitcases fly too', 'Viaje en avión (250 $, devueltos si el vuelo falla): despegue, la cámara se aleja en 3 pasos, aterrizaje; transeúntes con maletas también vuelan'),
    c('better', 'Graphismes selon la qualité : en élevé et ultra, lampes, néons, phares et soleil brillent, couleurs plus riches et images plus nettes', 'Graphics by quality: on high and ultra, lamps, neons, headlights and the sun glow, with richer colours and sharper pictures', 'Gráficos según la calidad: en alta y ultra, farolas, neones, faros y sol brillan, con colores más ricos e imagen más nítida'),
    c('better', 'Moteur d’optimisation TOE : le décor lointain et l’autre monde sont rangés, l’essentiel du jeu jamais ; il s’adapte à la vitesse de ton appareil', 'TOE optimization engine: far decor and the other world are put away, never what the game needs; it adapts to your device’s speed', 'Motor de optimización TOE: el decorado lejano y el otro mundo se guardan, nunca lo esencial del juego; se adapta a la velocidad de tu equipo'),
    c('fix', 'En ligne : une voiture de police qui allait faire le plein n’apparaît plus en double chez les autres joueurs', 'Online: a police car on its way to refuel no longer shows up twice for other players', 'En línea: un coche de policía que iba a repostar ya no aparece duplicado para los demás jugadores'),
    c('better', 'Police : pour un feu rouge grillé en ville aussi, l’agent demande tes papiers et donne l’amende, sans menottes', 'Police: for running a red light in town too, the officer asks for your papers and gives the fine, without handcuffs', 'Policía: también por saltarse un semáforo en rojo en la ciudad, el agente pide tus papeles y pone la multa, sin esposas'),
  ] },
  { version: '2.75', date: '2026-12-29', changes: [
    c('new', 'Police : arrêté pour excès de vitesse, ou sur l’autoroute, l’agent demande d’abord ton permis et ta carte d’identité, les regarde, puis te regarde, comme au cinéma', 'Police: stopped for speeding, or on the highway, the officer first asks for your licence and identity card, looks at them, then at you, like in a movie', 'Policía: si te paran por exceso de velocidad, o en la autopista, el agente pide primero tu permiso y tu carné de identidad, los mira y luego te mira, como en el cine'),
    c('better', 'Tu ressembles à ta photo : amende normale. Tu ne lui ressembles pas : amende au moins deux fois plus chère', 'You look like your photo: the normal fine. You do not: a fine at least twice as high', 'Te pareces a tu foto: multa normal. No te pareces: una multa al menos el doble de cara'),
    c('better', 'Les menottes, dans ces cas-là, c’est seulement pour le plus grave : quelqu’un ou un véhicule percuté, ou une fuite', 'In those cases the handcuffs are only for the most serious: someone or a vehicle hit, or running away', 'En esos casos, las esposas son solo para lo más grave: alguien o un vehículo golpeado, o una huida'),
  ] },
  { version: '2.74', date: '2026-12-29', changes: [
    c('new', 'Autopilote et TENZA Pilote : quand la police poursuit un autre joueur et arrive derrière toi, ils se rangent à droite, ralentissent, la laissent passer, puis reprennent ta voie', 'Autopilot and TENZA Pilot: when the police chases another player and comes up behind you, they move to the right, slow down, let it past, then go back to your lane', 'Piloto automático y TENZA Piloto: cuando la policía persigue a otro jugador y llega por detrás, se apartan a la derecha, reducen, la dejan pasar y vuelven a tu carril'),
    c('new', 'Personnaliser : 4 pièces qui améliorent vraiment ta planche : lames à glace (elle glisse 55 % de moins), petit réacteur (+8 % de vitesse), batterie d’appoint (+20 % d’autonomie), aileron (+12 % de maniabilité)', 'Customise: 4 parts that really improve your board: ice cutters (it slides 55% less), small jet (+8% speed), spare battery (+20% range), spoiler (+12% handling)', 'Personalizar: 4 piezas que mejoran de verdad tu tabla: cuchillas de hielo (resbala un 55 % menos), pequeño reactor (+8 % de velocidad), batería extra (+20 % de autonomía), alerón (+12 % de manejo)'),
    c('fix', 'Le vissage s’entend : l’objet se pose, la visseuse tourne, puis un « clac »', 'The screwing can be heard: the object lands, the screwdriver whirs, then a “clack”', 'El atornillado se oye: el objeto se posa, el atornillador gira y luego un «clac»'),
    c('better', 'L’autopilote est réservé aux abonnés (assurance en cours) et à la planche Tenza Début ; la TENZA ÉCLAT du Pack Supporter garde le sien', 'The autopilot is for subscribers (running insurance) and for the Tenza Début board; the Supporter Pack’s TENZA ÉCLAT keeps its own', 'El piloto automático es para los abonados (seguro activo) y para la tabla Tenza Début; la TENZA ÉCLAT del Pack Supporter conserva el suyo'),
  ] },
  { version: '2.73', date: '2026-12-28', changes: [
    c('new', 'Police : change de tenue et de planche hors de sa vue, elle te reconnaît beaucoup plus difficilement', 'Police: change clothes and board out of its sight and it finds it much harder to recognise you', 'Policía: cambia de ropa y de tabla sin que te vea y le costará mucho más reconocerte'),
    c('new', 'Autoroute : sous 60 km/h (110 à gauche), la police t’arrête et demande tes papiers', 'Highway: under 60 km/h (110 in the left lane), the police stops you and asks for your papers', 'Autopista: a menos de 60 km/h (110 a la izquierda), la policía te para y te pide los papeles'),
    c('new', 'Contrôles, débuts de poursuite et arrestations filmés comme au cinéma, en 16:9', 'Checks, chase openings and arrests filmed like a movie, in 16:9', 'Controles, inicios de persecución y detenciones filmados como en el cine, en 16:9'),
    c('new', 'Ta carte d’identité avec ta photo, dans l’appli TENZA', 'Your identity card with your photo, in the TENZA app', 'Tu carné de identidad con tu foto, en la app TENZA'),
    c('new', '« Personnaliser » est de retour : vise un endroit sur ta planche ou ton skate, et regarde l’objet se faire visser (phare, panier, drapeau…)', '“Customise” is back: aim at a place on your board or skateboard and watch the object being screwed on (light, basket, flag…)', 'Vuelve «Personalizar»: apunta a un sitio de tu tabla o skate y mira cómo se atornilla el objeto (faro, cesta, bandera…)'),
    c('new', 'Les autres joueurs voient les objets vissés sur ta planche', 'Other players see the objects screwed on your board', 'Los demás jugadores ven los objetos atornillados en tu tabla'),
    c('new', 'L’étang des Érables devient un parc : allée tout autour de l’eau, bancs, lanternes, kiosque, tables de pique-nique, fleurs et promeneurs', 'The pond of Les Érables becomes a park: a path all round the water, benches, lanterns, a bandstand, picnic tables, flowers and strollers', 'El estanque de Les Érables se convierte en un parque: un camino alrededor del agua, bancos, farolas, un quiosco, mesas de pícnic, flores y paseantes'),
    c('new', 'NavCity : nouvelle destination « Parc de l’Étang des Mésanges »', 'NavCity: new destination “Parc de l’Étang des Mésanges”', 'NavCity: nuevo destino «Parc de l’Étang des Mésanges»'),
  ] },
  { version: '2.72', date: '2026-12-28', changes: [
    c('better', 'Autopilote et TENZA Pilote : ils tiennent vraiment la distance choisie (5 à 60 m) et la vitesse demandée, même au-dessus de 200 km/h', 'Autopilot and TENZA Pilot: they really hold the distance you chose (5 to 60 m) and the speed you asked for, even above 200 km/h', 'Piloto automático y TENZA Piloto: mantienen de verdad la distancia elegida (de 5 a 60 m) y la velocidad pedida, incluso por encima de 200 km/h'),
    c('new', 'On peut mourir de froid : quand la température ressentie est trop basse, mets des gants et une visière, ou entre te réchauffer', 'You can die of cold: when the temperature you feel is too low, wear gloves and a visor, or go inside to warm up', 'Puedes morir de frío: cuando la sensación térmica es demasiado baja, ponte guantes y visera, o entra a calentarte'),
    c('new', 'Laissé dehors longtemps, ton hoverboard ou ton skate prend jusqu’à 4 couches de glace : plus il y en a, plus c’est long à casser', 'Left outside for long, your hoverboard or skateboard gets up to 4 layers of ice: the more there are, the longer it takes to break', 'Si dejas fuera mucho tiempo tu hoverboard o tu skate, acumula hasta 4 capas de hielo: cuantas más hay, más se tarda en romperlo'),
    c('better', 'Panneaux de route bien plus grands, lisibles de loin', 'Much bigger road signs, readable from afar', 'Señales de tráfico mucho más grandes, legibles de lejos'),
    c('new', 'Essuie-glaces à l’avant et à l’arrière des véhicules : ils chassent la pluie et la neige, plus vite quand il en tombe plus', 'Front and rear wipers on the vehicles: they clear rain and snow, faster the harder it falls', 'Limpiaparabrisas delante y detrás de los vehículos: quitan la lluvia y la nieve, más rápido cuanto más cae'),
    c('better', 'La glace suit la forme de chaque planche', 'The ice follows the shape of each board', 'El hielo sigue la forma de cada tabla'),
    c('better', 'Skate électrique : à pied à côté de lui, la touche E l’allume', 'Electric skateboard: standing next to it, the E key switches it on', 'Skate eléctrico: de pie a su lado, la tecla E lo enciende'),
    c('new', 'Station-service : l’agent Lucas sort de la voiture de police pour faire le plein', 'Gas station: Officer Lucas gets out of the police car to fill it up', 'Gasolinera: el agente Lucas sale del coche de policía para llenar el depósito'),
    c('fix', 'Les noms du tunnel et de l’arche des Érables se voient enfin', 'The names of the tunnel and of the Les Érables arch can be seen at last', 'Por fin se ven los nombres del túnel y del arco de Les Érables'),
    c('fix', 'Mont Givré : plus de mur invisible au sommet, on peut monter et redescendre', 'Mont Givré: no more invisible wall at the summit, you can go up and come back down', 'Mont Givré: ya no hay un muro invisible en la cima, se puede subir y volver a bajar'),
    c('fix', 'Les Érables : l’entrée du métro est sur le gazon, les voitures de la station-service ne la heurtent plus', 'Les Érables: the metro entrance is on the grass, cars leaving the gas station no longer hit it', 'Les Érables: la entrada del metro está en el césped, los coches de la gasolinera ya no chocan con ella'),
    c('better', 'Aux carrefours, une voiture qui tourne laisse passer le hoverboard qui roule à côté d’elle ; un piéton qui te contourne ne revient plus sur toi', 'At junctions, a turning car lets the hoverboard beside it go first; someone walking round you no longer steps back onto you', 'En los cruces, un coche que gira deja pasar al hoverboard que va a su lado; un peatón que te rodea ya no vuelve hacia ti'),
  ] },
  { version: '2.71', date: '2026-12-28', changes: [
    c('new', 'TENZA Pilote, version 5 : la nouvelle IA a appris à rouler sur la glace ; elle y réussit plus de trajets et reste moins souvent bloquée', 'TENZA Pilot, version 5: the new AI has learned to ride on ice; it completes more trips there and gets stuck less often', 'TENZA Piloto, versión 5: la nueva IA ha aprendido a circular sobre hielo; allí completa más trayectos y se queda parada menos a menudo'),
  ] },
  { version: '2.70', date: '2026-12-28', changes: [
    c('better', 'Police : de l’autre côté de la route, elle ne te poursuit plus et ne te retrouve plus ; tes étoiles finissent par s’éteindre', 'Police: from the other side of the road, it no longer chases you nor finds you; your stars go out in the end', 'Policía: desde el otro lado de la carretera ya no te persigue ni te encuentra; tus estrellas acaban por apagarse'),
    c('better', 'Dès qu’une voiture de police est sur ta voie, elle te retrouve et la poursuite recommence', 'As soon as a police car is on your side of the road, it finds you and the chase starts again', 'En cuanto un coche de policía está en tu lado de la carretera, te encuentra y la persecución vuelve a empezar'),
    c('better', 'Les voitures de police font de vrais demi-tours, freinent avant les virages et ne restent plus coincées dans les jardins', 'Police cars make real U-turns, brake before bends and no longer get stuck in the gardens', 'Los coches de policía dan la vuelta de verdad, frenan antes de las curvas y ya no se quedan atascados en los jardines'),
    c('fix', 'Autoroute : une voiture de police devant toi ne s’enfuit plus, elle te laisse passer puis te suit', 'Highway: a police car ahead of you no longer drives away, it lets you past and then follows you', 'Autopista: un coche de policía delante de ti ya no se aleja, te deja pasar y luego te sigue'),
    c('better', 'TENZA Pilote : quand l’IA double une voiture, sa sécurité l’empêche de se rabattre trop tôt', 'TENZA Pilot: when the AI goes past a car, its safety keeps it from moving back over too early', 'TENZA Piloto: cuando la IA adelanta un coche, su seguridad le impide volver a su sitio demasiado pronto'),
  ] },
  { version: '2.69', date: '2026-12-28', changes: [
    c('fix', 'Sauvegarde : ton compte a enfin la même partie sur ton téléphone et ton PC ; avant, chaque appareil gardait la sienne', 'Save: your account has the same game on your phone and your PC at last; before, each device kept its own', 'Guardado: tu cuenta tiene por fin la misma partida en tu teléfono y tu PC; antes, cada dispositivo guardaba la suya'),
    c('new', 'Deux parties différentes sur un même compte : le jeu te demande laquelle garder, et l’autre reste dans l’app Profil', 'Two different games on the same account: the game asks which one to keep, and the other one stays in the Profile app', 'Dos partidas diferentes en una misma cuenta: el juego te pregunta cuál guardar, y la otra queda en la app Perfil'),
    c('better', 'Chaque appareil garde ses graphismes, son volume et ses commandes', 'Each device keeps its own graphics, volume and controls', 'Cada dispositivo conserva sus gráficos, su volumen y sus controles'),
    c('new', 'Sur écran tactile : un bouton « Quitter » ferme le téléphone du jeu depuis n’importe quelle app', 'On touch screens: a “Close” button puts the game’s phone away from any app', 'En pantalla táctil: un botón «Salir» cierra el teléfono del juego desde cualquier app'),
    c('better', 'TENZA Pilote : sur une route glacée, l’IA et sa sécurité comptent sur les freins de la glace avant d’arriver dessus', 'TENZA Pilot: on an icy road, the AI and its safety count on the brakes of the ice before getting onto it', 'TENZA Piloto: en una carretera helada, la IA y su seguridad cuentan con los frenos del hielo antes de llegar a él'),
  ] },
  { version: '2.68', date: '2026-12-28', changes: [
    c('better', 'Les planches qui lévitent à 22 cm ou plus ne touchent plus la glace, la neige ni l’eau : adhérence, accélération, vitesse et freinage restent normaux', 'Boards that hover at 22 cm or more no longer touch the ice, the snow or the water: grip, acceleration, speed and brakes stay normal', 'Las tablas que levitan a 22 cm o más ya no tocan el hielo, la nieve ni el agua: agarre, aceleración, velocidad y frenos siguen normales'),
    c('better', 'Les planches basses et celles à roues glissent toujours ; l’app Météo te dit si la tienne glisse', 'Low boards and boards on wheels still slide; the Weather app tells you whether yours does', 'Las tablas bajas y las de ruedas siguen resbalando; la app del Tiempo te dice si la tuya resbala'),
    c('fix', 'App Météo : la température ne déborde plus sur les petits écrans', 'Weather app: the temperature no longer sticks out on small screens', 'App del Tiempo: la temperatura ya no se sale en las pantallas pequeñas'),
  ] },
  { version: '2.67', date: '2026-12-28', changes: [
    c('new', 'Températures : elles changent chaque jour et chaque heure, de −20° à 15° ; elles s’affichent à côté de la météo', 'Temperatures: they change every day and every hour, from −20° to 15°; they are shown next to the weather', 'Temperaturas: cambian cada día y cada hora, de −20° a 15°; se muestran junto al tiempo'),
    c('new', 'Glace : quand il gèle, l’eau et la neige fondue deviennent de la glace ; tu glisses, à pied comme sur ta planche, et les voitures aussi', 'Ice: when it freezes, water and slush turn to ice; you slide, on foot and on your board, and so do the cars', 'Hielo: cuando hiela, el agua y la nieve derretida se vuelven hielo; resbalas, a pie y sobre tu tabla, y los coches también'),
    c('new', 'Pluie verglaçante : une planche laissée dehors est prise dans la glace et ses ventilateurs se bloquent ; casse la glace (touche E) pour repartir', 'Freezing rain: a board left outside gets stuck in the ice and its fans jam; break the ice (E key) to ride off again', 'Lluvia helada: una tabla que se queda fuera queda atrapada en el hielo y sus ventiladores se bloquean; rompe el hielo (tecla E) para volver a salir'),
    c('new', 'Froid : rouler vite par grand froid te fait grelotter, puis perdre de la santé ; ralentis, mets des gants et une visière ou entre au chaud', 'Cold: riding fast in severe cold makes you shiver, then lose health; slow down, wear gloves and a visor or go inside', 'Frío: ir rápido con mucho frío te hace tiritar y luego perder salud; frena, ponte guantes y visera o entra en un sitio cálido'),
    c('new', 'App Météo dans le téléphone : la météo en cours, la température ressentie, l’état des routes, les prochaines heures et les prochains jours', 'Weather app on the phone: the current weather, what it feels like, the state of the roads, the next hours and days', 'App del Tiempo en el teléfono: el tiempo actual, la sensación térmica, el estado de las carreteras, las próximas horas y días'),
  ] },
  { version: '2.66', date: '2026-12-28', changes: [
    c('new', 'Neige : ta planche s’y enfonce, la neige fraîche freine, et repasser dans une trace déjà faite va plus vite', 'Snow: your board sinks into it, fresh snow slows you down, and riding in a track already made is faster', 'Nieve: tu tabla se hunde, la nieve fresca frena, y volver a pasar por una huella ya hecha es más rápido'),
    c('new', 'Étang des Érables : la planche flotte sur les vagues ; à pied, on entre dans l’eau et on marche moins vite', 'The pond of Les Érables: the board floats on the waves; on foot, you wade in and walk more slowly', 'Estanque de Les Érables: la tabla flota sobre las olas; a pie, entras en el agua y caminas más despacio'),
    c('new', 'Graphismes Élevé et Ultra : traces dans la neige (planches, pneus, bottes), poudreuse, vagues, sillages et rides dans les flaques', 'High and Ultra graphics: tracks in the snow (boards, tyres, boots), powder, waves, wakes and ripples in the puddles', 'Gráficos Alto y Ultra: huellas en la nieve (tablas, neumáticos, botas), nieve en polvo, olas, estelas y ondas en los charcos'),
    c('better', 'Graphismes Mobile et Léger : aucun de ces effets n’est calculé, le jeu reste aussi léger qu’avant', 'Mobile and Light graphics: none of these effects is worked out, the game stays as light as before', 'Gráficos Móvil y Ligero: no se calcula ninguno de estos efectos, el juego sigue igual de ligero que antes'),
    c('fix', 'Fontaines des parcs : on voit enfin l’eau dans le bassin', 'Park fountains: the water in the basin can be seen at last', 'Fuentes de los parques: por fin se ve el agua en el pilón'),
  ] },
  { version: '2.65', date: '2026-12-27', changes: [
    c('fix', 'Police : ses voitures ne rentrent plus dans les autres voitures ; elles freinent à temps et passent du côté libre', 'Police: their cars no longer go into other cars; they brake in time and pass on the free side', 'Policía: sus coches ya no se meten en los demás; frenan a tiempo y pasan por el lado libre'),
    c('fix', 'Police : elle ne te percute plus de face dans un virage ou à un carrefour', 'Police: they no longer run into you head-on in a bend or at a junction', 'Policía: ya no te embiste de frente en una curva o en un cruce'),
    c('better', 'Les voitures voient de loin une poursuite devant elles et freinent ; à l’arrêt, elles ne pivotent plus d’un coup sur le côté', 'Cars see a chase ahead of them from far away and brake; standing still, they no longer flip sideways', 'Los coches ven de lejos una persecución delante de ellos y frenan; parados, ya no giran de golpe hacia un lado'),
  ] },
  { version: '2.64', date: '2026-12-27', changes: [
    c('new', 'En ligne : tu vois le policier courir vers les autres joueurs et leur passer les menottes, et eux voient ton arrestation', 'Online: you see the police officer run up to the other players and put the handcuffs on them, and they see your arrest', 'En línea: ves al policía correr hacia los demás jugadores y ponerles las esposas, y ellos ven tu detención'),
    c('better', 'On entend la portière et les menottes quand un joueur se fait arrêter près de toi', 'You hear the car door and the handcuffs when a player is arrested near you', 'Se oyen la puerta del coche y las esposas cuando detienen a un jugador cerca de ti'),
  ] },
  { version: '2.63', date: '2026-12-27', changes: [
    c('new', 'Police : l’agent Lucas sort de sa voiture, court vers toi, te passe les menottes, puis l’amende arrive ; repars avant qu’il t’attrape pour fuir', 'Police: Officer Lucas gets out of his car, runs up to you and puts the handcuffs on, then the fine comes; ride off before he catches you to flee', 'Policía: el agente Lucas sale de su coche, corre hacia ti y te pone las esposas; luego llega la multa; arranca antes de que te atrape para huir'),
    c('new', 'Métro payant : 3 $ par trajet, pris aux portillons ; ils s’ouvrent en vert quand c’est payé, et sortir est gratuit', 'The metro is no longer free: $3 per trip, taken at the gates; they open in green once it is paid, and going out is free', 'El metro es de pago: 3 $ por trayecto, cobrados en los torniquetes; se abren en verde al pagar, y salir es gratis'),
    c('fix', 'Métro : les trains avancent sans à-coups', 'Metro: the trains run smoothly', 'Metro: los trenes avanzan sin tirones'),
    c('fix', 'Police : un joueur à pied est bien arrêté, même quand la voiture s’arrête un peu loin', 'Police: a player on foot does get arrested, even when the car stops a little way off', 'Policía: un jugador a pie sí es detenido, aunque el coche pare un poco lejos'),
  ] },
  { version: '2.62', date: '2026-12-27', changes: [
    c('new', 'Métro souterrain : 20 stations en 3D en ville, aux Érables, aux Cèdres, au Mont Givré et sur l’autoroute A1 ; on descend l’escalier (touche E) et on prend le train', 'Underground metro: 20 stations in 3D in the city, Les Érables, Les Cèdres, on Mont Givré and along the A1; go down the stairs (E key) and take the train', 'Metro subterráneo: 20 estaciones en 3D en la ciudad, Les Érables, Les Cèdres, el Mont Givré y la autopista A1; baja la escalera (tecla E) y toma el tren'),
    c('new', 'Les trains passent toutes les 22 secondes, les mêmes pour tous les joueurs en ligne', 'Trains come every 22 seconds, the same for all players online', 'Los trenes pasan cada 22 segundos, los mismos para todos los jugadores en línea'),
    c('new', 'Hoverboards interdits dans le métro : on y va à pied, ta planche t’attend à la sortie', 'No hoverboards in the metro: you go on foot, your board waits for you at the exit', 'Hoverboards prohibidos en el metro: se va a pie, tu tabla te espera a la salida'),
    c('better', 'Carte et NaviCity : les stations de métro sont marquées d’un M', 'Map and NaviCity: metro stations are marked with an M', 'Mapa y NaviCity: las estaciones de metro llevan una M'),
  ] },
  { version: '2.61', date: '2026-12-27', changes: [
    c('new', 'Stations-service : on entre dans la boutique, avec ses rayons, ses frigos, son coin café et quelqu’un à la caisse', 'Gas stations: walk into the shop, with its shelves, fridges, coffee corner and someone at the till', 'Gasolineras: entra en la tienda, con sus estantes, neveras, rincón de café y alguien en la caja'),
  ] },
  { version: '2.60', date: '2026-12-27', changes: [
    c('new', 'Le centre-ville devient le Loop, le cœur de Chicago : 46 vrais pâtés de maisons, avec la Willis Tower et ses deux antennes', 'Downtown becomes the Loop, the heart of Chicago: 46 real blocks, with the Willis Tower and its two antennas', 'El centro se convierte en el Loop, el corazón de Chicago: 46 manzanas reales, con la Willis Tower y sus dos antenas'),
    c('new', 'Les rues du centre portent leurs vrais noms : State Street, Michigan Avenue, LaSalle Street…', 'The streets downtown have their real names: State Street, Michigan Avenue, LaSalle Street…', 'Las calles del centro llevan sus nombres reales: State Street, Michigan Avenue, LaSalle Street…'),
    c('better', 'NaviCity : va voir la Willis Tower et le Chicago Board of Trade (À visiter)', 'NaviCity: go and see the Willis Tower and the Chicago Board of Trade (Sights)', 'NaviCity: visita la Willis Tower y el Chicago Board of Trade (Para visitar)'),
  ] },
  { version: '2.59', date: '2026-12-27', changes: [
    c('new', 'Autopilote : bouton « Dépasser » (touche F ou bouton à l’écran) ; la planche double quand la voie est libre, puis revient dans sa voie', 'Autopilot: “Overtake” button (F key or on-screen button); the board goes past when the lane is clear, then returns to its lane', 'Piloto automático: botón «Adelantar» (tecla F o botón en pantalla); la tabla adelanta cuando el carril está libre y vuelve a su carril'),
    c('better', 'Les voitures suivent, freinent et changent de voie avec les règles de l’autopilote : elles regardent plus loin et vérifient les angles morts', 'Cars follow, brake and change lanes by the autopilot’s rules: they look further ahead and check their blind spots', 'Los coches siguen, frenan y cambian de carril con las reglas del piloto automático: miran más lejos y comprueban los ángulos muertos'),
    c('better', 'Les PNJ en hoverboard roulent tous en pilote automatique, et deux fois plus d’entre eux avec l’IA TENZA Pilote près de toi', 'All NPC hoverboarders now ride on autopilot, twice as many of them with the TENZA Pilot AI near you', 'Todos los PNJ en hoverboard van en piloto automático, y el doble de ellos con la IA TENZA Piloto cerca de ti'),
    c('new', 'Les voitures de police sont des étoiles sur la mini-carte et la grande carte ; elles clignotent quand elles te poursuivent', 'Police cars are stars on the minimap and the big map; they flash when they are after you', 'Los coches de policía son estrellas en el minimapa y el mapa grande; parpadean cuando te persiguen'),
  ] },
  { version: '2.58', date: '2026-12-27', changes: [
    c('new', 'La planche et le skate s’appellent dans l’app TENZA du téléphone (la touche E sert seulement à monter et descendre)', 'The board and the skate are called in the phone’s TENZA app (the E key only gets on and off)', 'La tabla y el skate se llaman en la app TENZA del teléfono (la tecla E solo sirve para subir y bajar)'),
    c('new', 'La planche s’allume et s’éteint avec le bouton de l’app TENZA (plus avec la touche F)', 'The board is switched on and off with the button in the TENZA app (no longer with the F key)', 'La tabla se enciende y se apaga con el botón de la app TENZA (ya no con la tecla F)'),
  ] },
  { version: '2.57', date: '2026-12-27', changes: [
    c('new', 'TENZA Pilote, version 4 : la nouvelle IA roule mieux avec les autres hoverboards, contourne mieux les gens arrêtés et zigzague moins', 'TENZA Pilot, version 4: the new AI rides better among other hoverboards, gets around people standing still better and zigzags less', 'TENZA Piloto, versión 4: la nueva IA circula mejor entre otros hoverboards, rodea mejor a la gente parada y zigzaguea menos'),
  ] },
  { version: '2.56', date: '2026-12-27', changes: [
    c('fix', 'TENZA Pilote freine mieux quand il passe tout près de quelqu’un ou roule côte à côte avec un autre hoverboard', 'TENZA Pilot brakes better when passing very close to someone or riding side by side with another hoverboard', 'TENZA Piloto frena mejor al pasar muy cerca de alguien o al circular junto a otro hoverboard'),
    c('better', 'L’IA apprend maintenant à ne plus rester bloquée derrière quelqu’un d’arrêté ; elle arrivera dans le jeu quand elle sera vraiment meilleure', 'The AI now learns not to stay stuck behind someone standing still; it will enter the game once it is truly better', 'La IA aprende ahora a no quedarse bloqueada detrás de alguien parado; llegará al juego cuando sea realmente mejor'),
  ] },
  { version: '2.55', date: '2026-12-25', changes: [
    c('better', 'TENZA Pilote s’entraîne maintenant à plusieurs IA sur la même route, pour mieux rouler avec les autres', 'TENZA Pilot now trains with several AIs on the same road, to ride better among others', 'TENZA Piloto entrena ahora con varias IA en la misma carretera, para circular mejor con los demás'),
  ] },
  { version: '2.54', date: '2026-12-25', changes: [
    c('better', 'TENZA Pilote s’entraîne maintenant six fois par jour au lieu d’une ; un nouveau pilote n’arrive dans le jeu que s’il est vraiment meilleur', 'TENZA Pilot now trains six times a day instead of once; a new pilot only enters the game when it is truly better', 'TENZA Piloto entrena ahora seis veces al día en lugar de una; un nuevo piloto solo entra en el juego si es realmente mejor'),
  ] },
  { version: '2.53', date: '2026-12-24', changes: [
    c('new', 'Autopilote, mode Auto : l’IA conduit sur l’autoroute, l’autopilote habituel en ville et ailleurs (Assurance Elite Ultra)', 'Autopilot, Auto mode: the AI drives on the highway, the usual autopilot in town and elsewhere (Elite Ultra insurance)', 'Autopiloto, modo Auto: la IA conduce en la autopista, el autopiloto habitual en la ciudad y en el resto (Seguro Elite Ultra)'),
    c('better', 'Le mode Auto peut aussi choisir selon la longueur du trajet, comme avant : l’IA sous 20 km', 'Auto mode can also go by the length of the trip, as before: the AI under 20 km', 'El modo Auto también puede elegir según la longitud del trayecto, como antes: la IA hasta 20 km'),
  ] },
  { version: '2.52', date: '2026-12-24', changes: [
    c('new', 'Autopilote, mode Auto : l’IA conduit les trajets de moins de 20 km, l’autopilote habituel les plus longs, et le changement se fait tout seul (Assurance Elite Ultra)', 'Autopilot, Auto mode: the AI drives trips under 20 km, the usual autopilot the longer ones, and it switches by itself (Elite Ultra insurance)', 'Autopiloto, modo Auto: la IA conduce los trayectos de menos de 20 km, el autopiloto habitual los más largos, y el cambio se hace solo (Seguro Elite Ultra)'),
    c('better', 'Choisissez qui conduit : Autopilote, Auto ou IA (panneau Autopilot ou app TENZA)', 'Choose who drives: Autopilot, Auto or AI (Autopilot panel or TENZA app)', 'Elige quién conduce: Autopiloto, Auto o IA (panel Autopilot o app TENZA)'),
  ] },
  { version: '2.51', date: '2026-12-24', changes: [
    c('new', 'Votre hoverboard a de vraies caméras et des capteurs : ceux de TENZA Pilote, allumés en vert quand l’IA conduit (Assurance Elite Ultra)', 'Your hoverboard has real cameras and sensors: those of TENZA Pilot, lit green while the AI rides (Elite Ultra insurance)', 'Tu hoverboard tiene cámaras y sensores de verdad: los de TENZA Piloto, en verde cuando la IA conduce (Seguro Elite Ultra)'),
    c('new', '« Ce que l’IA voit » : un radar à l’écran montre les gens et les véhicules repérés autour de vous (panneau Autopilot ou app TENZA)', '“What the AI sees”: a radar on screen shows the people and vehicles spotted around you (Autopilot panel or TENZA app)', '«Lo que ve la IA»: un radar en pantalla muestra las personas y los vehículos detectados a tu alrededor (panel Autopilot o app TENZA)'),
    c('better', 'TENZA Pilote roule bien plus droit : il ne se dandine presque plus', 'TENZA Pilot rides much straighter: it hardly sways any more', 'TENZA Piloto va mucho más recto: casi ya no se balancea'),
    c('better', 'TENZA Pilote est plus courageux : il repart plus vite et n’attend plus pour rien quand la voie est libre', 'TENZA Pilot is bolder: it sets off sooner and no longer waits for nothing when the way is clear', 'TENZA Piloto es más valiente: arranca antes y ya no espera por nada cuando el camino está libre'),
    c('better', 'Entraînement : une IA qui zigzague trop est refusée et recommence sa leçon', 'Training: an AI that zigzags too much is refused and starts its lesson again', 'Entrenamiento: una IA que zigzaguea demasiado se rechaza y repite su lección'),
    c('fix', 'TENZA Pilote freine plus tôt si un virage l’amène vers un piéton qui marche', 'TENZA Pilot brakes earlier when a bend takes it towards someone walking', 'TENZA Piloto frena antes si una curva lo lleva hacia un peatón que camina'),
    c('fix', 'TENZA Pilote freine aussi pour un véhicule qui coupe la route en venant de l’arrière', 'TENZA Pilot also brakes for a vehicle cutting across from behind', 'TENZA Piloto también frena ante un vehículo que se cruza viniendo desde atrás'),
  ] },
  { version: '2.50', date: '2026-12-24', changes: [
    c('new', 'TENZA Pilote, version 3 : la nouvelle IA respecte la distance de sécurité que vous choisissez, de 5 à 60 m', 'TENZA Pilot, version 3: the new AI keeps the safety distance you choose, from 5 to 60 m', 'TENZA Piloto, versión 3: la nueva IA respeta la distancia de seguridad que eliges, de 5 a 60 m'),
    c('new', 'TENZA Pilote dépasse les véhicules lents quand la voie de gauche est libre', 'TENZA Pilot overtakes slow vehicles when the left lane is free', 'TENZA Piloto adelanta a los vehículos lentos cuando el carril izquierdo está libre'),
    c('new', 'TENZA Pilote contourne un piéton immobile au lieu d’attendre derrière', 'TENZA Pilot goes around a motionless pedestrian instead of waiting behind', 'TENZA Piloto rodea a un peatón inmóvil en lugar de esperar detrás'),
    c('better', 'TENZA Pilote garde la vitesse que vous choisissez, sans jamais viser plus que la limite', 'TENZA Pilot holds the speed you choose, never aiming above the limit', 'TENZA Piloto mantiene la velocidad que eliges, sin apuntar nunca por encima del límite'),
    c('fix', 'Autopilote : changer de voie d’autoroute à un feu rouge en ville ne fait plus passer au rouge', 'Autopilot: changing the highway lane at a red light in town no longer runs the light', 'Autopiloto: cambiar el carril de autopista en un semáforo en rojo en la ciudad ya no hace saltarse la luz'),
  ] },
  { version: '2.49', date: '2026-12-23', changes: [
    c('new', 'Apprendre à l’IA (app TENZA › Moi) : faites une leçon de conduite, voyez ce qui est bon, puis donnez-la à TENZA Pilote ou effacez-la', 'Teach the AI (TENZA app › Me): do a riding lesson, see what is good, then give it to TENZA Pilot or erase it', 'Enseñar a la IA (app TENZA › Yo): haz una lección de conducción, mira lo que está bien y dásela a TENZA Piloto o bórrala'),
  ] },
  { version: '2.48', date: '2026-12-23', changes: [
    c('better', 'TENZA Pilote est maintenant récompensé quand il roule vite sans dépasser les limites ; ses prochains entraînements en tiennent compte', 'TENZA Pilot is now rewarded for riding quickly without breaking the limits; its next trainings take it into account', 'TENZA Piloto ahora recibe recompensas por ir rápido sin superar los límites; sus próximos entrenamientos lo tienen en cuenta'),
  ] },
  { version: '2.47', date: '2026-12-23', changes: [
    c('better', 'TENZA Pilote s’entraîne chaque nuit ; un nouveau pilote n’arrive dans le jeu que s’il est vraiment meilleur', 'TENZA Pilot trains every night; a new pilot only enters the game when it is truly better', 'TENZA Piloto entrena cada noche; un piloto nuevo solo entra en el juego si es realmente mejor'),
  ] },
  { version: '2.46', date: '2026-12-23', changes: [
    c('new', 'Aidez TENZA Pilote à apprendre : envoyez des moments de conduite anonymes, seulement si vous dites oui (Paramètres › Interface, désactivé au départ)', 'Help TENZA Pilot learn: send anonymous moments of riding, only if you say yes (Settings › Interface, off at first)', 'Ayuda a TENZA Piloto a aprender: envía momentos de conducción anónimos, solo si dices que sí (Ajustes › Interfaz, desactivado al principio)'),
  ] },
  { version: '2.45', date: '2026-12-23', changes: [
    c('new', 'TENZA PILOT chez les PNJ : près de vous, l’IA entraînée conduit leurs hoverboards avec la vraie physique (qualité Standard et plus)', 'TENZA PILOT for the NPCs: near you, the trained AI rides their hoverboards with the real physics (Standard quality and up)', 'TENZA PILOT para los PNJ: cerca de ti, la IA entrenada conduce sus hoverboards con la física real (calidad Estándar o más)'),
    c('better', 'TENZA Pilote freine aussi pour les véhicules qui coupent la route', 'TENZA Pilot also brakes for vehicles cutting across', 'TENZA Piloto también frena ante los vehículos que se cruzan'),
    c('fix', 'Un PNJ qui tourne à gauche n’attend plus sans fin un joueur arrêté dans la rue', 'An NPC turning left no longer waits forever for a player standing in the street', 'Un PNJ que gira a la izquierda ya no espera sin fin a un jugador parado en la calle'),
  ] },
  { version: '2.44', date: '2026-12-23', changes: [
    c('new', 'TENZA Pilote : une IA entraînée tient le volant de votre autopilote (Assurance Elite Ultra)', 'TENZA Pilot: a trained AI takes the wheel of your autopilot (Elite Ultra insurance)', 'TENZA Piloto: una IA entrenada lleva el volante de tu autopiloto (seguro Elite Ultra)'),
    c('new', 'Feu rouge grillé devant un policier : une étoile, et il vous prend en chasse', 'Run a red light in front of the police: one star, and they chase you', 'Saltarse un semáforo ante la policía: una estrella, y te persigue'),
    c('better', 'Les voitures de police se cognent aux murs, aux objets et aux véhicules, et freinent pour les gens', 'Police cars run into walls, objects and vehicles, and brake for people', 'Los coches de policía chocan con muros, objetos y vehículos, y frenan ante la gente'),
    c('fix', 'La police n’apparaît plus et ne disparaît plus sous vos yeux', 'The police no longer appear or vanish before your eyes', 'La policía ya no aparece ni desaparece ante tus ojos'),
    c('new', 'Ce journal des nouveautés, à lire après chaque mise à jour ou depuis le menu pause', 'This list of what is new, after each update or from the pause menu', 'Esta lista de novedades, tras cada actualización o desde el menú de pausa'),
  ] },
  { version: '2.43', date: '2026-12-23', changes: [
    c('better', 'Police : pas d’amende tant qu’elle ne vous a pas arrêté', 'Police: no fine until they have arrested you', 'Policía: sin multa hasta que te arreste'),
  ] },
  { version: '2.42', date: '2026-12-23', changes: [
    c('new', 'NavCity : nouvelle interface, recherche, dix catégories, favoris et dernières destinations', 'NavCity: new interface, search, ten categories, favourites and last destinations', 'NavCity: nueva interfaz, búsqueda, diez categorías, favoritos y últimos destinos'),
    c('new', 'Tous les lieux du jeu sont des destinations', 'Every place in the game is a destination', 'Todos los lugares del juego son destinos'),
  ] },
  { version: '2.41', date: '2026-12-23', changes: [
    c('new', 'Quatre stations-service dans les quartiers : trois aux Cèdres, une aux Érables', 'Four gas stations in the districts: three in the Cèdres, one in Les Érables', 'Cuatro gasolineras en los barrios: tres en los Cèdres, una en Les Érables'),
  ] },
  { version: '2.40', date: '2026-12-23', changes: [
    c('new', 'À 5 étoiles, tous les policiers en service vous poursuivent', 'At 5 stars, every police car on duty chases you', 'Con 5 estrellas, toda la policía de servicio te persigue'),
    c('new', 'En ligne, les autres joueurs voient la poursuite et vos étoiles', 'Online, the other players see the chase and your stars', 'En línea, los demás jugadores ven la persecución y tus estrellas'),
  ] },
  { version: '2.39', date: '2026-12-23', changes: [
    c('new', 'Police : étoiles de 1 à 5, patrouilles, poursuites et arrestations', 'Police: 1 to 5 stars, patrols, chases and arrests', 'Policía: de 1 a 5 estrellas, patrullas, persecuciones y arrestos'),
    c('new', '92 radars de vitesse et six postes de police', '92 speed cameras and six police stations', '92 radares de velocidad y seis comisarías'),
  ] },
  { version: '2.38', date: '2026-12-23', changes: [
    c('new', 'Laboratoire d’entraînement de l’IA TENZA PILOT, hors du jeu', 'Training lab of the TENZA PILOT AI, outside the game', 'Laboratorio de entrenamiento de la IA TENZA PILOT, fuera del juego'),
  ] },
  { version: '2.37', date: '2026-12-23', changes: [
    c('new', 'La TENZA NEW YEAR 2027 se précommande', 'The TENZA NEW YEAR 2027 can be pre-ordered', 'La TENZA NEW YEAR 2027 se puede reservar'),
    c('better', 'Les PNJ se cognent au décor et aux voitures ; klaxonnés, ils accélèrent ou changent de voie', 'NPCs bump into the scenery and the cars; honked at, they hurry or change lane', 'Los PNJ chocan con el decorado y los coches; si les pitas, aceleran o cambian de carril'),
  ] },
  { version: '2.36', date: '2026-12-23', changes: [
    c('new', 'Effet de vitesse animé : lignes, paliers de 100 à 300 km/h, voitures frôlées et records', 'Animated speed effect: lines, steps from 100 to 300 km/h, near misses and records', 'Efecto de velocidad animado: líneas, niveles de 100 a 300 km/h, roces y récords'),
  ] },
  { version: '2.35', date: '2026-12-23', changes: [
    c('better', 'Jet d’eau des lavages bien visible en plein soleil', 'The car washes’ water jet, easy to see in full sun', 'Chorro de agua de los lavaderos bien visible a pleno sol'),
  ] },
  { version: '2.34', date: '2026-12-23', changes: [
    c('new', 'Les voitures et les PNJ utilisent les lavages', 'Cars and NPCs use the car washes', 'Los coches y los PNJ usan los lavaderos'),
  ] },
  { version: '2.33', date: '2026-12-23', changes: [
    c('new', 'Quatre stations de lavage au Quartier des Cèdres', 'Four car washes in the Quartier des Cèdres', 'Cuatro lavaderos en el Quartier des Cèdres'),
  ] },
  { version: '2.32', date: '2026-12-23', changes: [
    c('new', 'Forte pluie : route glissante ; la neige mouillée devient de la gadoue', 'Hard rain: slippery roads; wet snow turns to slush', 'Lluvia fuerte: carretera resbaladiza; la nieve mojada se vuelve aguanieve'),
    c('better', 'Nouveaux sons de la météo', 'New weather sounds', 'Nuevos sonidos del tiempo'),
  ] },
  { version: '2.31', date: '2026-12-22', changes: [
    c('new', 'Pluie, rafales, flaques, éclairs et tonnerre plus vivants', 'Livelier rain, gusts, puddles, lightning and thunder', 'Lluvia, ráfagas, charcos, rayos y truenos más vivos'),
    c('new', 'La neige s’accumule sur les véhicules et les toits ; borne de recharge dans votre maison', 'Snow builds up on vehicles and roofs; a charger in your home', 'La nieve se acumula en vehículos y tejados; cargador en tu casa'),
    c('fix', 'Les voitures ne se bloquent plus au milieu des carrefours', 'Cars no longer block one another in junctions', 'Los coches ya no se bloquean en los cruces'),
  ] },
  { version: '2.30', date: '2026-12-22', changes: [
    c('better', 'Une maison par joueur, et un seul propriétaire par maison', 'One home per player, and one owner per home', 'Una casa por jugador, y un solo dueño por casa'),
  ] },
  { version: '2.29', date: '2026-12-22', changes: [
    c('better', 'La vitesse maximale des planches : en mode SPORT seulement', 'The boards’ top speed: in SPORT mode only', 'La velocidad máxima de las tablas: solo en modo SPORT'),
  ] },
  { version: '2.28', date: '2026-12-22', changes: [
    c('new', 'TENZA ÉCLAT, la planche exclusive du Pack Supporter (315 km/h)', 'TENZA ÉCLAT, the Supporter Pack’s exclusive board (315 km/h)', 'TENZA ÉCLAT, la tabla exclusiva del Pack Supporter (315 km/h)'),
  ] },
  { version: '2.27', date: '2026-12-22', changes: [
    c('new', 'Badge SUPPORTER visible en ligne ; skin néon sur les planches premium et Hoverboard-X', 'SUPPORTER badge seen online; neon skin on premium and Hoverboard-X boards', 'Insignia SUPPORTER visible en línea; skin neón en tablas premium y Hoverboard-X'),
  ] },
  { version: '2.26', date: '2026-12-22', changes: [
    c('new', 'Douze stations de recharge aux Cèdres, aux Érables et au Mont Givré', 'Twelve charging stations in the Cèdres, Les Érables and the Mont Givré', 'Doce estaciones de carga en los Cèdres, Les Érables y el Mont Givré'),
  ] },
  { version: '2.25', date: '2026-12-22', changes: [
    c('new', 'Quatre stations-service en ville : les voitures y font le plein', 'Four gas stations in the city: cars fill up there', 'Cuatro gasolineras en la ciudad: los coches repostan allí'),
  ] },
  { version: '2.24', date: '2026-12-22', changes: [
    c('new', 'Collisions entre joueurs et PNJ, nouvelles chutes, app Commentaires', 'Collisions between players and NPCs, new falls, Comments app', 'Colisiones entre jugadores y PNJ, nuevas caídas, app Comentarios'),
    c('better', 'Personnages refaits, tutoriel plus simple, jeu fluide sur les appareils faibles', 'Characters redone, simpler tutorial, smooth game on weak devices', 'Personajes rehechos, tutorial más simple, juego fluido en equipos modestos'),
  ] },
  { version: '2.23', date: '2026-12-20', changes: [
    c('better', 'Sonix : la musique sort toujours du hoverboard', 'Sonix: the music always comes out of the hoverboard', 'Sonix: la música siempre sale del hoverboard'),
  ] },
  { version: '2.22', date: '2026-12-20', changes: [
    c('new', 'Maisons : verrou, sonnette, télé partagée en ligne, commandes au téléphone', 'Homes: lock, doorbell, shared TV online, phone controls', 'Casas: cerradura, timbre, tele compartida en línea, control desde el teléfono'),
    c('better', 'Vous revenez là où vous étiez parti', 'You come back where you left', 'Vuelves donde lo dejaste'),
  ] },
  { version: '2.21', date: '2026-12-20', changes: [
    c('better', 'Télé : si YouTube ne répond pas, la sélection TENZA s’affiche et la raison est dite', 'TV: when YouTube does not answer, the TENZA picks are shown and the reason is given', 'Tele: si YouTube no responde, se muestra la selección TENZA y el motivo'),
  ] },
  { version: '2.20', date: '2026-12-20', changes: [
    c('new', 'TENZA TV : recherche YouTube, tendances et télécommande', 'TENZA TV: YouTube search, trending and a remote', 'TENZA TV: búsqueda en YouTube, tendencias y mando'),
  ] },
  { version: '2.19', date: '2026-12-19', changes: [
    c('new', 'Sonix : liens de musique de toutes les plateformes ; la vidéo joue sur la télé 3D', 'Sonix: music links from any platform; the video plays on the 3D TV', 'Sonix: enlaces de música de cualquier plataforma; el vídeo se ve en la tele 3D'),
  ] },
  { version: '2.18', date: '2026-12-19', changes: [
    c('better', 'Vrais aperçus des quatre dernières planches en boutique', 'Real previews of the four latest boards in the shop', 'Vistas reales de las cuatro últimas tablas en la tienda'),
  ] },
  { version: '2.17', date: '2026-12-19', changes: [
    c('better', 'Le téléphone se pose sur la planche, à l’arrêt, et s’y voit en 3D', 'The phone lies on the board, when stopped, and shows in 3D', 'El teléfono se posa en la tabla, parado, y se ve en 3D'),
  ] },
  { version: '2.16', date: '2026-12-19', changes: [
    c('new', 'Télécommande de planche, plusieurs planches sorties à la fois, boucles du km 10 dans les deux sens', 'Board remote, several boards out at once, km 10 loops both ways', 'Mando de la tabla, varias tablas fuera a la vez, bucles del km 10 en ambos sentidos'),
    c('new', 'Maisons meublées, télé et visite de 2 min 30', 'Furnished homes, TV and a 2 min 30 visit', 'Casas amuebladas, tele y visita de 2 min 30'),
  ] },
  { version: '2.15', date: '2026-12-19', changes: [
    c('new', 'Pack Supporter ; hôpital et santé ; planche abîmée qui fume puis brûle ; ciels peints', 'Supporter Pack; hospital and health; damaged boards smoke then burn; painted skies', 'Pack Supporter; hospital y salud; tablas dañadas que humean y arden; cielos pintados'),
  ] },
  { version: '2.14', date: '2026-12-13', changes: [
    c('new', 'A1 Nord : l’Aire des Cèdres au km 12, avec bornes de recharge', 'A1 Nord: the Aire des Cèdres at km 12, with chargers', 'A1 Nord: el área de los Cèdres en el km 12, con cargadores'),
  ] },
  { version: '2.13', date: '2026-12-13', changes: [
    c('new', 'Quartier des Cèdres : 20 km d’autoroute au nord, des maisons à acheter et à visiter', 'Quartier des Cèdres: 20 km of highway to the north, homes to buy and visit', 'Quartier des Cèdres: 20 km de autopista al norte, casas para comprar y visitar'),
  ] },
  { version: '2.12', date: '2026-12-13', changes: [
    c('new', 'Sac à dos TENZA en trois raretés ; boucle « Retour ville » au km 10', 'TENZA backpack in three rarities; "Back to the city" loop at km 10', 'Mochila TENZA en tres rarezas; bucle «Vuelta a la ciudad» en el km 10'),
  ] },
  { version: '2.11', date: '2026-12-13', changes: [
    c('new', 'Autoroute A1, quartier des Érables et Route du Mont Givré', 'A1 highway, Les Érables district and the Mont Givré road', 'Autopista A1, barrio de Les Érables y carretera del Mont Givré'),
    c('new', 'HOVERBOARD-X, E-SKATE, NEW YEAR 2027 et NOËL 2026 ; visière et gants TENZA', 'HOVERBOARD-X, E-SKATE, NEW YEAR 2027 and NOËL 2026; TENZA visor and gloves', 'HOVERBOARD-X, E-SKATE, NEW YEAR 2027 y NOËL 2026; visera y guantes TENZA'),
    c('new', 'Neige, tempêtes et déneigeuses ; jeu installable et jouable hors ligne', 'Snow, blizzards and snowplows; the game can be installed and played offline', 'Nieve, ventiscas y quitanieves; el juego se instala y se juega sin conexión'),
  ] },
  { version: '2.10', date: '2026-11-09', changes: [
    c('new', 'Neuf TENZA Store en ville, téléphone 3D et ses apps', 'Nine TENZA Stores in the city, the 3D phone and its apps', 'Nueve TENZA Store en la ciudad, el teléfono 3D y sus apps'),
    c('better', 'Qualité adaptée aux ordinateurs faibles', 'Quality adapted to weak computers', 'Calidad adaptada a ordenadores modestos'),
  ] },
];

const num = (v: string) => v.split('.').slice(0, 2).map(Number) as [number, number];
/** -1 / 0 / 1: which of two versions is older ("2.9" < "2.10"; the patch number does not count). */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [num(a), num(b)];
  return Math.sign(x[0] - y[0] || x[1] - y[1]);
}
/** The releases newer than `since`, up to `now`. */
export const releasesSince = (since: string, now: string): Release[] => CHANGELOG.filter((r) => compareVersions(r.version, since) > 0 && compareVersions(r.version, now) <= 0);
export const changeText = (x: Change, lang: string): string => (lang === 'fr' ? x.fr : lang === 'es' ? x.es : x.en);
