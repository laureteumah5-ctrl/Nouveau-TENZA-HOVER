# TENZA PILOT AI — rouler sur la glace

Demandé le 28 décembre 2026 : « Reprendre avec la glace ». La glace est arrivée dans le jeu avec la 2.67 ; aucune IA ne
s'y était entraînée.

## La glace du laboratoire est celle du jeu

`ai/lab` se sert des mêmes règles : les plaques (`iceAt`, `src/systems/Climate.ts`), l'adhérence, les freins et la glissade
(`groundGrip`, `boardParams`), et la vitesse baissée sur les routes glacées. Les planches à 22 cm ou plus du sol ne sentent
rien, comme dans le jeu.

Nouveau type de trajet : `ice`. Ce sont les trajets habituels (virages, feux, circulation, piétons, côtes, ville, distances,
gens arrêtés) sur des routes glacées de 15 à 100 %, neuf fois sur dix avec une planche basse ou à roues. Parfois avec de la
neige, une pluie verglaçante ou du brouillard.

## Savoir que la glace arrive

Les freins à prévoir étaient ceux du sol **sous** la planche. Sur un bout sec avant une plaque, l'IA et le garde-fou
comptaient donc sur deux fois plus de freins qu'il n'y en aurait. `BoardParams.brakeAhead` donne maintenant les freins qui
restent sur la pire plaque de la route : le garde-fou s'en sert pour toutes ses distances, et l'IA le voit à la place des
freins du moment (mêmes nombres, même modèle : les versions d'avant roulent toujours).

Version 4, sans entraînement, mêmes 3 600 trajets glacés :

| | Réussis | Sortis de la voie | Trop lents | Chocs avec quelqu'un |
|---|---|---|---|---|
| Sans le savoir | 98,8 % | 25 | 19 | 0 |
| En le sachant | 98,6 % | 10 | 39 | 0 |

Moins de sorties de voie, mais elle s'arrête trop loin des lignes : elle ne l'avait pas appris. Dans le jeu, l'autopilote
la fait repartir (160 trajets en ville glacée : 158 réussis, 2 feux, aucun choc, avec ou sans).

## La règle du juge, écrite avant l'entraînement

Deux examens de plus, sur des trajets neufs à chaque tirage : 2 400 trajets glacés et 100 en ville glacée avec l'autopilote.
Ils comptent comme les autres : personne de touché, pas moins bien que l'IA du jeu, jamais au-dessus des vitesses. Réussir
plus de trajets sur la glace est aussi une preuve de progrès, demandée plus sévèrement que les autres (1 chance sur 100
que ce soit le hasard, au lieu de 1 sur 20), et sans rien perdre ailleurs. Les anciennes règles n'ont pas changé.
