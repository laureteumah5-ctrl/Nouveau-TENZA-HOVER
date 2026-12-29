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
