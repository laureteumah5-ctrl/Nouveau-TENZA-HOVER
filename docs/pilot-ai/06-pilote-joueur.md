# TENZA PILOT AI — Phase 5 : l'IA au volant du joueur

Le modèle entraîné peut tenir le hoverboard d'un joueur. **Réservé à l'Assurance Elite Ultra**, éteint tant que le
joueur ne l'allume pas (panneau de l'autopilote, ou app TENZA → Conduite).

## Qui fait quoi

| Rôle | Qui | Fichier |
|---|---|---|
| La route, les feux, les STOP, les voies, la vitesse à ne pas dépasser | l'autopilote habituel | `AutopilotSystem.ts` |
| Le volant et les pédales, sous cette vitesse | **le modèle** | `src/ai/CoPilot.ts` |
| Freiner si une personne, un véhicule, un obstacle, un feu ou un virage arrive trop vite | le garde-fou (règles simples) | `src/ai/guard.ts` |
| Tout, quand le modèle ne peut pas répondre ou sort de ce qu'il a appris | l'autopilote habituel | |

Le garde-fou ne fait qu'enlever de la vitesse : il n'accélère pas et ne tourne pas. Le laboratoire et le jeu utilisent
exactement le même.

L'autopilote habituel reprend la main : modèle pas encore chargé ou en panne, réponse trop vieille (0,35 s), planche en
l'air, plus de 120 km/h, sortie de la ligne, manœuvre de dégagement, poteau esquivé, voie gardée pour une voiture.
Le modèle revient après une seconde de calme.

## Le mode Auto : qui conduit, et quand

Trois choix (panneau de l'autopilote, ou app TENZA → Conduite) : **Autopilote** (l'habituel), **Auto**, **IA**.
En Auto (`src/game/engine/PilotTrip.ts`), deux règles au choix.

**Autoroute ou ville** (au départ) : l'IA sur l'autoroute, ses bretelles et ses aires ; l'autopilote habituel partout
ailleurs (ville, quartiers, montagne). Il faut 1,5 s de l'autre côté pour changer de conducteur : rouler au bord ne fait
pas de va-et-vient. Le joueur est prévenu à chaque changement. Au-dessus de 120 km/h, l'autopilote habituel garde la main.

**Longueur du trajet** :

| Trajet | Qui conduit |
|---|---|
| Moins de 20 km | l'IA |
| 20 km et plus | l'autopilote habituel |
| Sans destination | l'IA ; après 20 km roulés, l'autopilote habituel |

La longueur est celle de la route prévue, mesurée une seule fois : quand l'autopilote part, ou quand la destination
change. On ne change donc pas de conducteur en approchant de l'arrivée, ni après une chute. Éteindre puis rallumer
l'autopilote commence un nouveau trajet. Le joueur est prévenu une fois par trajet. Tests : `scripts/test-pilot-trip.ts`.

## Ses caméras et ses capteurs

Le modèle perçoit le monde par `src/ai/observation.ts` ; `src/ai/sensors.ts` dit ces mêmes sens sous forme d'appareils
posés sur la planche. Rien n'est ajouté à ce que le modèle reçoit.

| Appareil | Combien | Ce qu'il voit |
|---|---|---|
| Caméras (avant, droite, arrière, gauche) | 4, 90° chacune : 360° | personnes et véhicules à moins de 70 m ; le modèle lit les 5 plus proches |
| Capteurs de distance | 16, un par rayon | le premier obstacle fixe, de 6 à 60 m selon la direction |

- **Sur la planche** (`BoardSensors.ts`) : visibles avec l'Elite Ultra, posés au bord de la planche montrée, quelle qu'elle
  soit. Voyant vert quand l'IA conduit, éteint sinon. Qualité « légère » : les caméras seules ; « mobile » : rien.
- **À l'écran** : « Ce que l'IA voit » (panneau de l'autopilote, ou app TENZA → Conduite), fermé tant que le joueur ne
  l'ouvre pas. Point jaune : une personne ; bloc bleu : un véhicule ; plein : lu par le modèle ; creux : vu, mais trop
  loin dans la liste. Une personne à vélo ou sur une planche compte comme une personne : le modèle ne connaît que la taille.

**Depuis le 28 décembre 2026, le jeu a la version 5** (la glace : 15-glace.md) ; avant elle, la version 4 (14-ne-plus-rester-bloque.md) ; la version 3, du 24 décembre, apportait : distance de sécurité, vitesse choisie, dépassements, piétons immobiles.
Ses mesures sont dans `11-distances-de-securite.md` ; rouler droit, avec courage : `12-rouler-droit.md`. Celles qui suivent sont celles de la version 2.

## Mesures (version 2, 23 décembre 2026)

L'entraînement a repris avec le garde-fou du jeu et une petite pénalité quand le pilote attend sans raison : la version 1
restait parfois arrêtée près d'une personne ou d'un obstacle.

**Examens du laboratoire**, le modèle seul avec le garde-fou (1 200 trajets normaux, 600 difficiles) :

| | Normal | Difficile | Véhicules touchés | Personnes touchées |
|---|---|---|---|---|
| Conducteur de référence (règles) | 99,8 % | 97,0 % | 0 | 0 |
| Version 1 | 99,0 % | 94,0 % | 3 | 0 |
| **Version 2** | **99,4 %** | **98,3 %** | 3 | 0 |

Seul, le modèle n'est donc pas encore meilleur que les règles partout : il touche 3 véhicules sur 1 800 trajets.

**Comme dans le jeu**, l'autopilote habituel décidant de la route et de la vitesse maximale (`ai/lab/compare.ts`,
400 trajets en ville) :

| | Trajets réussis | Véhicules touchés | Feux rouges | Écart moyen à la ligne |
|---|---|---|---|---|
| Autopilote habituel | 393 / 400 | 1 | 5 | 0,06 à 0,18 m |
| TENZA Pilote | 394 / 400 | 1 | 5 | 0,23 à 0,35 m |

L'IA tient le volant 94 % du temps ; l'autopilote habituel garde le reste. Elle est un peu moins précise sur la ligne.

**Autoroute, Érables, Cèdres** (`ai/lab/compare2.ts`, 8 trajets chacun) : 8, 8 et 7 sur 8, comme l'autopilote habituel
(le même trajet des Cèdres est trop long pour les deux).

À refaire avant chaque nouvelle version : `python ai/train/brain.py add …`, `python ai/train/export.py`, puis les deux
comparaisons. Pas encore mesuré sur un vrai téléphone.

Depuis la phase 6, le garde-fou voit aussi les véhicules qui coupent la route : 0 véhicule touché sur les mêmes trajets
(voir `07-pnj.md`, avec ce qui a changé dans le laboratoire).
