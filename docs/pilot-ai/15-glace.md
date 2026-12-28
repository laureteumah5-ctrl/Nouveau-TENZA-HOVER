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

## Le garde-fou : ne pas se rabattre sur la voiture qu'on double

Le seul choc de tous ces essais (trajet glacé 22810, version 4 comme candidate) : l'IA double une voiture lente sur une
route étroite, se rabat alors qu'elle est encore à côté, et la frôle. Le garde-fou ne surveillait ce mouvement que pour les
personnes et les planches. Depuis la 2.70 il le surveille aussi pour les véhicules : même trajet, aucun choc.

## Premier jugement : refusée (28 décembre 2026)

Mêmes 3 600 trajets glacés, avec le nouveau garde-fou, puis les deux examens habituels :

| | Trajets glacés | Sortis de la voie | Trop lents | Feux | Chocs | Examen normal | Examen difficile |
|---|---|---|---|---|---|---|---|
| Version 4 (dans le jeu) | 98,3 % | 21 | 38 | 2 | 0 | 99,9 % | 99,5 % |
| Candidate `ice2/round` | 99,0 % | 18 | 15 | 2 | 0 | 99,9 % | 99,3 % |

Le juge (tirage 20270105) l'a **refusée** : à l'examen difficile elle rate un trajet de plus sur 600. Mieux sur la glace,
un peu moins bien ailleurs : ce n'est pas assez. Il s'est arrêté là, sans passer aux trajets neufs. Les notes de l'examen
étaient connues avant (c'est toujours le même) : elle n'aurait pas dû lui être présentée.

## Deuxième essai : deux professeurs

Mélanger les deux IA (30, 50 ou 70 % de `round`) ne garde pas les notes de l'examen difficile (99,3 et 99,0 % pour les
deux premiers mélanges ; arrêté là). Nouvelle leçon, `train.py keep --icy <IA>` : on part de la version 4, qui reste son propre
professeur sur route sèche ; `ice2/round` ne lui répond que sur les trajets où la planche sent la glace.

Après 12 minutes, avec le garde-fou, mêmes trajets que plus haut :

| | Trajets glacés | Sortis de la voie | Trop lents | Feux | Chocs | Examen normal | Examen difficile |
|---|---|---|---|---|---|---|---|
| Version 4 | 98,3 % | 21 | 38 | 2 | 0 | 99,9 % | 99,5 % |
| Candidate `ice3/two` | 99,1 % | 17 | 15 | 2 | 0 | 99,8 % | 99,5 % |

## Version 5 : refusée, et choisie quand même (28 décembre 2026)

Le juge (tirage 20270106, toutes les épreuves jouées jusqu'au bout) l'a **refusée** :

- **3 chocs, contre 0 pour la version 4** : une personne sur les 200 trajets avec l'autopilote, et deux véhicules en 24 minutes
  de ville. C'est la première règle.
- Examen normal : un trajet de moins sur 1 200.
- Sur 2 400 trajets glacés jamais vus : 99,0 % contre 98,3 %, 26 gagnés et 8 perdus (un progrès sûr, pas un hasard).
- Tout le reste est pareil : 6 000 trajets neufs 99,6 % des deux côtés, distances, vitesse choisie, dépassements.

Le propriétaire du jeu avait demandé, avant de connaître ces chocs, de la publier même refusée. Elle est la **version 5**
depuis la 2.71. Le livre la note « refusée » et « choisie », jamais « acceptée » ; les règles du juge n'ont pas changé. Pour
revenir à la version 4 :

    npx tsx ai/learn/book.ts back --to 4 --why "…"
