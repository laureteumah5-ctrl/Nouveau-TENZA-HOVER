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
