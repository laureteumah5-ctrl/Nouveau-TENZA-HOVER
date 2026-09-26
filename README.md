# TENZA HOVER — Complete Futuristic Hoverboard Open World

Jeu de hoverboard futuriste en monde ouvert 3D dans le navigateur
(React 19 · TypeScript · Three.js · Vite · Tailwind).

Application AI Studio d'origine : https://ai.studio/apps/ede014f3-c836-454b-b1b0-0ae97a48f1bb

## Lancer le jeu

Prérequis : Node.js 20+

```bash
npm install
npm run dev        # serveur de développement (Express + Vite)
npm run lint       # vérification TypeScript
npm test           # règles de jeu + planificateur d'itinéraires de l'autopilote
npm run build      # build de production dans dist/
npm start          # sert le build de production
```

`GEMINI_API_KEY` (dans `.env.local`) n'est pas nécessaire pour jouer.

## Commandes

| Hoverboard | | Souris | |
|---|---|---|---|
| W / Z / ↑ | accélérer | mouvement | caméra (clic dans le jeu pour capturer la souris) |
| S / ↓ | freiner puis marche arrière | **clic molette ×1 / ×2 / ×3** | gaz 0 % / 100 % / −50 % (seule commande souris qui fait avancer la planche) |
| A / Q / ← · D / → | tourner | molette (défilement) | zoom caméra |
| MAJ | Overdrive (boost) | Ctrl + glisser clic droit | orbite caméra |
| ESPACE | sauter | I / O | zoom caméra |
| E | interagir · monter / descendre · rappeler le board | | |
| F | allumer / éteindre le board | **Général** | |
| R · + / − | régulateur de vitesse (réglage au km/h, maintenir pour défiler) | M | carte / GPS |
| P | autopilote (module Pro offert sur la planche de départ) | G | musique |
| X | autopilote : prendre la prochaine sortie d'autoroute | H | aide des commandes |
| V | mode ECO / STANDARD / SPORT | Échap | pause / fermer la fenêtre |
| L | phares | ; | activer / désactiver la souris pour le jeu (elle ne sert alors qu'à l'interface) |
| C | vue drone | | |
| K | heure du jour | | |

Les clics gauche / droit de la souris ne font pas tourner la planche.
Autopilote actif : en ville A/D imposent le prochain virage, sur l'autoroute
A/D choisissent la voie et X prend la prochaine sortie ; S freine d'urgence.

## Autopilote et GPS

Placez un repère sur la carte (clic) ou choisissez une station / un
personnage, puis appuyez sur **P**. La planche de départ (Tenza Début) inclut
gratuitement le module Pro ; pour les autres hoverboards, un module Basic,
Advanced ou Pro s'achète dans Boutique › Hoverboards.

- Itinéraire calculé sur le vrai réseau : rues (virages et demi-tours),
  bretelles, voie extérieure et voie intérieure de l'autoroute dans leur sens,
  demi-tours aux ouvertures du terre-plein, aires de repos.
- Départ possible depuis un trottoir, une place, un parc ou à contresens.
- Arrivée au bord du trottoir devant un immeuble, face aux bornes d'une
  station ou devant un personnage.
- Conduite : vitesse adaptée aux virages, distance de sécurité (réglable),
  feux, piétons, cède-le-passage, dépassement sur autoroute (Pro), manœuvre
  de dégagement et nouvel itinéraire en cas de blocage.
- Sans repère, le module Pro fait une **balade automatique** : il choisit
  lui-même son itinéraire (rues, virages, autoroute) et roule sans s'arrêter ;
  A/D imposent un virage, X fait sortir de l'autoroute à la prochaine bretelle.
  Avec les modules Basic et Advanced, il roule tout droit et tourne sur demande.
- Changements de voie (dépassement, choix de voie, approche d'une bretelle) :
  l'autopilote laisse d'abord passer la voiture qui arrive derrière dans
  l'autre voie.
- Régulateur de vitesse précis : **+ / −** changent la consigne de 1 km/h
  exactement (boutons −1 / +1 dans le HUD), tenue au km/h près. Avec
  l'autopilote, deux consignes : ville (jusqu'à 50 km/h) et autoroute
  (20 → 130 km/h selon le module) ; + / − règlent celle de la route en cours.
- En rejoignant ou en traversant une voie d'autoroute, l'autopilote attend un
  vrai créneau (voiture rapide : temps d'arrivée calculé, 3 s de marge).

Roulez sur la **voie bleue des hoverboards** (au bord de la route) : les
voitures contournent un rider arrêté sur leur voie et ne klaxonnent que si
elles restent bloquées (option « Klaxons des voitures » dans les paramètres).
À pied : WASD/ZQSD pour marcher, MAJ pour courir.

## Contenu

- 14 hoverboards (vitesse, accélération, autonomie, maniabilité, lévitation,
  phares, batterie, rareté), chargeurs, accessoires, améliorations,
  personnalisation (LED, motifs, tuyères, phares).
- Physique de lévitation : suspension sur sondes de hauteur, inertie, glisse,
  inclinaison, équilibre, saut, chutes avec relevage automatique, collisions
  selon la force d'impact, usure des pièces (tuyères, lévitation, coupleur).
- Ville de 1,2 km (centre, quartiers, résidentiel, parcs), autoroute
  périphérique avec bretelles et aires de repos, 17 stations de recharge,
  feux tricolores (vert 20 s, orange 3 s, rouge intégral 2 s, onde verte
  vers le sud et l'est, piétons qui ne traversent que s'ils ont le temps),
  trafic, piétons, cyclistes, 5 PNJ, orbes à collecter.
- Jour/nuit, météo (dégagé, pluie, brouillard), routes mouillées,
  éclairage des rues et de l'autoroute, phares du hoverboard avec faisceau
  projeté sur la route (portée selon la planche et le niveau de phares).
- Batterie par planche, recharge facturée au kWh (22 → 500 kW), atelier de
  réparation, économie, défis journaliers, statistiques et odomètre, assurance
  (formules, prélèvements, historique, résiliation), autopilote
  basic/advanced/pro avec GPS, minimap et grande carte.
- Comptes locaux (mots de passe hachés) et mode invité, tutoriel en 10 étapes,
  interface en français, anglais, espagnol, allemand et japonais.

## Musique

- Bande-son (dossier `public/music`) : *Midnight Apex Slide*, *After Hours
  Rush* et *Nitro Bounce* sont la musique de fond des menus (démarrage,
  connexion, pause) et les morceaux de base du lecteur (touche **G**) ; on peut
  toujours importer ses MP3 et écouter la radio.
- En jeu, la musique sort du hoverboard : son spatialisé placé sur la planche
  (plein volume en roulant, atténué et orienté quand on s'en éloigne à pied).
- Touche **E** loin de la planche : elle vole jusqu'au joueur (planche lointaine :
  disparition dans un flash puis retour par les airs).

## Qualité graphique

Pause › Paramètres : **LIGHT** (portables, sans ombres), **STANDARD**,
**HIGH**, **ULTRA**. Densité du trafic et des piétons réglable.
`Afficher FPS / télémétrie` affiche FPS, draw calls et triangles.

## Sauvegarde

Sauvegarde automatique (toutes les 15 s, après chaque changement important et
à la fermeture) dans `localStorage` sous la clé
`TENZA_HOVER_SAVE_V1_<UTILISATEUR>` (`…_GUEST` en invité). Le format est
versionné (`{ version, savedAt, state }`) : les anciennes sauvegardes sont
migrées, les valeurs invalides corrigées, et une sauvegarde illisible est
copiée dans `…_CORRUPTED_BACKUP` avant de repartir des valeurs par défaut.

## Architecture

```
src/
  App.tsx                 état du jeu, fenêtres, actions clavier, autosave
  game/
    Game3D.tsx            pont React ↔ moteur
    engine/               GameEngine (boucle, orchestration), physique,
                          collisions (grille spatiale), caméra, entrées,
                          environnement (ciel, météo, lumières), trafic,
                          piétons/PNJ, orbes, autopilote, joueur, effets
    world/                génération de la ville (géométrie fusionnée par
                          chunk, InstancedMesh), autoroute, stations,
                          textures procédurales, feux
  systems/                GameRules (règles pures), SaveSystem,
                          AccountSystem, télémétrie
  data/                   hoverboards, accessoires, chargeurs, améliorations,
                          défis, stations, PNJ, constantes du monde
  components/             HUD, cockpit, minimap, fenêtres
  utils/                  audio, i18n, statistiques, navigation, assurance
scripts/test-rules.ts     tests des règles de jeu (npm test)
scripts/test-planner.ts   trajets d'autopilote, balades et sorties vérifiés (npm test)
scripts/test-autopilot.ts décisions de l'autopilote : balade, sortie, voies (npm test)
docs/AUDIT.md             audit du projet d'origine
```

Le moteur Three.js tourne hors de React : React lit l'état via une référence,
reçoit un résumé de simulation 4 fois par seconde et des événements
(collision, chute, collecte…) ; les valeurs rapides du HUD (vitesse,
équilibre…) passent par un store de télémétrie à 20 Hz.

En console du navigateur, `__TENZA_DEBUG__()` renvoie FPS, temps de
simulation/rendu, draw calls, triangles, position et vitesse.
