# TENZA PILOT AI — ne plus rester bloqué

Demandé : continuer les entraînements. Les cinq séances du robot des 25 au 27 décembre 2026 avaient toutes été refusées.

## Pourquoi elles échouaient

- **Des chocs que le garde-fou laissait passer** : la planche dérive de côté vers quelqu'un d'arrêté, ou deux
  hoverboards côte à côte se rapprochent.
- **Une IA bloquée** derrière quelqu'un d'arrêté : 47 trajets sur 600, alors que le conducteur de référence en rate 1.
  La pratique seule ne le lui apprend pas.

## Le garde-fou (`src/ai/guard.ts`)

Il protège tout de suite les joueurs, avec la version 3 aussi. Il regarde maintenant la courbe de la planche près des
gens arrêtés et des hoverboards voisins, limite l'accélération au départ tout près de quelqu'un, et compte le dixième
de seconde avant la réponse suivante. Version 3, mêmes 3 360 trajets à plusieurs :

| | Chocs | Réussis |
|---|---|---|
| Ancien garde-fou | 7 | 3 211 |
| Nouveau garde-fou | 2 | 3 227 |

## La leçon (`train.py keep --round`)

Le conducteur de référence montre comment passer quelqu'un d'arrêté, et comment avancer quand la planche s'est arrêtée
trop tôt devant une ligne. Qui attend au feu devant nous n'est plus à contourner.

## Les trois jugements (chaque IA jugée une seule fois, règles inchangées)

| IA | Tirage | Chocs (IA / version 3) | Décision |
|---|---|---|---|
| Leçon + 25 min de pratique | 20270102 | 0 / 0 | refusée : progrès trop petit pour être sûr |
| Encore une leçon + 26 min | 20270103 | 1 / 1 | refusée : un choc |
| 22 min de plus | 20270104 | 2 / 1 | refusée : deux chocs |

La dernière, contre la version 3 : 99,2 % contre 93,8 % à plusieurs, 97,5 % contre 95 % près des gens arrêtés, et moins
de va-et-vient. **Le jeu avait donc gardé la version 3** : personne de touché reste la première règle. L'un des deux chocs
est une voiture qui surgit de côté à 48 km/h, à 8 m ; l'autre, en ville, n'a pas pu être rejoué.

## La version 4 : choisie malgré le refus

Le 27 décembre 2026, le propriétaire du jeu a choisi de publier la dernière IA quand même, en connaissant ses deux chocs
(2 trajets sur 10 916 ; la version 3 en a eu 1 au même examen). Elle est la **version 4** depuis la 2.57. Le livre des
versions la note « refusée » et « choisie » (`brain.py add … --chosen "pourquoi"`), jamais « acceptée » : les règles du
juge n'ont pas changé. Le garde-fou reste actif, et la version 3 est gardée :

    npx tsx ai/learn/book.ts back --to 3 --why "…"

## Le robot

Ses séances automatiques sont arrêtées depuis le 27 décembre 2026, à la demande du propriétaire (GitHub › Actions ›
TENZA PILOT › Enable workflow pour reprendre). Il partirait alors de la version 4. Un fichier `ai/brain/ahead-v4.pt`,
s'il existait, serait pris comme départ à sa place.
