# 16. Tenir la distance et la vitesse demandées

## La règle

- **Vitesse** : le pilote roule à la vitesse demandée par le joueur, jusqu'au maximum de sa planche (308 km/h vérifiés), si son assurance permet d'aller au-dessus de la limite.
- **Distance** : à partir de 20 km/h, l'écart derrière un véhicule est la distance demandée, en mètres (5 à 60 m), à toutes les vitesses. Avant, l'écart grandissait avec la vitesse : 5 m demandés pouvaient devenir 35 m.
- La même règle (`wantedGap`, `gapSpeed` dans `src/ai/follow.ts`) sert à l'autopilote habituel, au TENZA Pilote et à son garde-fou.

## Le test

`scripts/test-pilot-distance.ts` tire au hasard une distance (5 à 60 m) et une vitesse (de 20 km/h au maximum de la planche), les demande aux deux autopilotes derrière un véhicule, et mesure. Pire écart mesuré : 1,7 km/h et 0,4 m.

## Les chocs de la version 5

- **Le piéton** : la planche attendait à côté de quelqu'un, qui revenait sur elle. Le garde-fou regarde maintenant la courbe que suit la planche, et l'autopilote continue quand la personne est à côté de sa route.
- **Les véhicules** : une voiture qui tournait coupait la route d'une planche qui roulait tout droit à côté d'elle. Elle la laisse passer. Deux séries de trajets en ville (100 et 154 minutes) : aucun véhicule touché.

## Changements du simulateur

Le simulateur a été rapproché du jeu ; **les règles du juge n'ont pas changé**.

- Un piéton arrêté par la planche fait un pas de côté (1,2 m), comme dans le jeu, et ne se rabat qu'une fois passé.
- Un modèle jugé avant ce changement n'est pas rejugé.

Aucune nouvelle IA n'est entraînée dans cette version : le modèle reste la version 5.

## Candidate pour la version 6 (29 décembre 2026) : refusée

Partie de la version 5, 22 minutes d'entraînement (112 millions d'instants) pour freiner plus tôt près des gens et des véhicules. Jugée une fois, tirage 20270107.

| Épreuve | Candidate | Version 5 |
|---|---|---|
| Examen difficile, 60 images par seconde | 99,3 % | 99,5 % |
| Trajets jamais vus (6000) | 99,6 % | 99,7 % |
| Ville, 8 séries : véhicules touchés | 0 | 0 |

Elle perd 6 trajets que la version 5 réussit (3 en ville, 2 autour d'obstacles, 1 dans le trafic) et n'en gagne aucun : le jeu garde la version 5. Un entraînement qui insiste sur ces trajets est lancé ensuite.

## Deuxième essai pour la version 6 (29 décembre 2026) : refusé

Partie de la version 5, une heure de plus sur la ville, les obstacles et les virages serrés, avec le garde-fou du jeu. Jugée une fois, tirage 20270108.

| Épreuve | Candidate | Version 5 |
|---|---|---|
| Examen difficile | 99,3 % | 99,5 % |
| Glace (2400) | 98,5 % | 99,0 % |
| Trajets jamais vus (6000) | 99,5 % | 99,6 % |
| dont les STOP (500) | 98,2 % | 100 % |
| Plusieurs IA sur la même route | 99,2 % | 97,9 % |
| Ville, 8 séries : véhicules touchés | 0 | 0 |

À trop insister sur quelques trajets, elle a oublié les autres : elle reste figée à 9 STOP et derrière des gens arrêtés (« trop long »). Et le choix du meilleur moment de l'entraînement regardait surtout la récompense : il a gardé une version qui réussit 98,9 % des trajets d'essai, contre 99,2 % au départ.

Corrigé dans `ai/train/train.py` : avec `--steady`, un moment de l'entraînement n'est choisi que s'il ne réussit pas moins de trajets que le pilote donné (celui du jeu), en tout et pour chaque sorte de trajet (un seul de moins au plus par sorte). Les règles du juge ne changent pas. L'essai suivant reprend le mélange habituel de trajets.

## Troisième essai pour la version 6 (29 décembre 2026) : pas montré au juge

90 minutes sur le mélange habituel, avec `--steady` : aucun des 58 moments regardés ne passe ce tri, le juge n'a donc rien eu à juger. Le meilleur (n° 54, 1040 trajets d'essai) :

| Trajets ratés | Moment n° 54 | Version 5 |
|---|---|---|
| En tout (1040) | 6 | 7 |
| Virages serrés (102) | 3 | 1 |
| Imprévus (102) | 2 | 3 |
| Gens arrêtés (60) | 0 | 2 |
| Plusieurs IA (96) | 1 | 0 |
| STOP et glace (222) | 0 | 0 |

Il ne reste plus figé, mais il sort plus souvent de la voie dans les virages serrés. L'essai suivant repart de lui, avec plus de ces virages, et le tri compare toujours à la version 5.

## Quatrième et cinquième essais (29 décembre 2026)

**Quatrième** : une heure de plus depuis le moment n° 54, avec plus de virages serrés. Aucun des 40 moments ne passe le tri, rien n'a été montré au juge.

**Pourquoi elle se figeait aux STOP** : elle s'arrêtait 3,5 à 5,2 m avant la ligne, et un arrêt ne compte qu'à moins de 3,5 m. À l'entraînement, le hasard ajouté à ses gestes la débloque toujours : elle ne pouvait pas l'apprendre. (Dans le jeu, l'autopilote la fait avancer : `waiting` dans `CoPilot.ts`.)

**Cinquième** : 12 minutes de la leçon `keep --careful` (avancer jusqu'à la ligne), depuis le moment n° 39 du quatrième. Jugée une fois, tirage 20270109 : **refusée**.

| Épreuve | Candidate | Version 5 |
|---|---|---|
| Examen difficile, 60 images par seconde (600) | **99,2 %** | 99,5 % |
| Examen difficile (600) | 99,5 % | 99,5 % |
| Glace (2400) | 99,4 % | 98,8 % |
| Gens arrêtés (200) | 97,5 % | 96,5 % |
| Trajets jamais vus (6000) | 99,7 % | 99,7 % |
| Se dandine (m/s de côté, trajets jamais vus) | 0,168 | 0,186 |
| Ville, 8 séries : véhicules touchés | 0 | 0 |

## Une erreur du laboratoire, corrigée

Les « sorties de voie » dans les virages serrés n'étaient pas des fautes de conduite. Quand la route fait un lacet et revient près d'elle-même, le laboratoire cherchait la planche jusqu'à 25 m plus loin sur la ligne et pouvait la croire sur l'autre branche, 24 m plus loin et dans l'autre sens. L'IA, à qui l'on disait soudain qu'elle roulait à contresens, freinait et tournait à fond.

`LabEnv.step` ne la cherche plus que là où elle a pu rouler. Sur les 600 trajets de l'examen difficile et 300 autres virages serrés (60 images par seconde) : version 5, 3 ratés sur 900 ; cinquième candidate, 1 ; aucune sortie de voie. Dans le jeu, 13 340 trajets du GPS ont été regardés : deux endroits seulement passent aussi près d'eux-mêmes.

Les règles du juge ne changent pas, et la cinquième candidate n'est pas rejugée : l'essai suivant repart d'elle, dans le laboratoire corrigé.

## Sixième essai (29 décembre 2026) : refusé

45 minutes dans le laboratoire corrigé, depuis la cinquième candidate. Jugée une fois, tirage 20270110.

| Épreuve | Candidate | Version 5 |
|---|---|---|
| Examen difficile (600) | **99,3 %** | 100 % |
| Examen difficile, 60 images par seconde (600) | **99,5 %** | 100 % |
| Ville, 8 séries : feux grillés | **4** | 1 |
| Ville, 8 séries : véhicules touchés | 0 | 0 |
| Plusieurs IA sur la même route (240) | 97,9 % | 99,2 % |
| Glace (2400) | 99,1 % | 99,2 % |
| Trajets jamais vus (6000) | 99,7 % | 99,8 % |
| Se dandine (m/s de côté, trajets jamais vus) | 0,165 | 0,183 |

Mesurée sans l'erreur des lacets, la version 5 réussit tout l'examen difficile. Elle est près du plafond de ce que ces trajets demandent : un entraînement de plus sur les mêmes a peu de chances de la battre. La suite utile serait d'apprendre quelque chose de nouveau (d'autres trajets, d'autres situations du jeu), pas de recommencer.
