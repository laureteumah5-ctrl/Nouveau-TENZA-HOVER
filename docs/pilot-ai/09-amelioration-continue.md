# TENZA PILOT AI — phase 8 : l'amélioration continue

**Toutes les 4 heures, jour et nuit** (six séances par jour depuis le 25 décembre 2026, une seule avant), une copie du pilote du jeu s'entraîne, puis un juge la compare au pilote du jeu. Meilleure : une proposition
est ouverte sur GitHub. Sinon : rien ne change. **Le pilote qui conduit les joueurs n'apprend jamais pendant qu'il
conduit, et rien n'arrive dans le jeu sans une fusion.**

## Une séance

1. **Où il rate** : le pilote actuel roule 84 trajets de chaque sorte ; ce qu'il rate reviendra plus souvent.
2. **Ce qui rate en jeu** : le serveur dit, en public, quelles sortes de situations ratent le plus chez les joueurs qui
   ont accepté (`GET /api/experiences/needs`). Des nombres seulement, jamais une conduite ; rien sous 20 situations.
3. **Entraînement** d'une copie (90 minutes), avec une façon d'apprendre différente d'une séance à l'autre.
4. **Jugement**, dans le code même du jeu (`ai/learn/judge.ts`), les deux pilotes sur les mêmes trajets.
5. **Accepté** : la nouvelle version est rangée, exportée pour le jeu, testée, et la proposition est ouverte.

## Le juge

| Test | Trajets |
|---|---|
| Les deux examens de toujours, à 10 images/s | 1 800 |
| Les mêmes, à 60 images/s | 1 800 |
| Plusieurs IA sur la même route (60 routes, 4 IA) | 240 |
| En ville avec l'autopilote du jeu | 200 |
| **Trajets nouveaux, tirés à chaque séance** | 6 000 |
| PNJ en ville avec la circulation | 8 tirages de 3 minutes |

Trois conditions, toutes obligatoires :

1. **aucun véhicule et aucune personne touchés**, dans aucun test ;
2. **pas moins bon** que le pilote actuel : aux examens, sur les trajets nouveaux, pour chaque sorte de trajet, pour la
   douceur de conduite, pour les freinages du garde-fou, pour les PNJ en ville ;
3. **meilleur** sur les trajets nouveaux, au-delà de la chance (moins d'une fois sur 20 par hasard).

« Aussi bon » ne suffit plus : on ne remplace pas pour rien ce qui marche. Les trajets nouveaux évitent qu'un modèle,
à force d'essais séance après séance, finisse par passer parce qu'il a de la chance sur des trajets connus.

Six séances par jour, c'est aussi plus d'occasions d'avoir de la chance : chaque séance a son numéro, donc ses propres
trajets, et une proposition acceptée est **jugée une deuxième fois sur d'autres trajets avant d'être fusionnée**.

Prix : rien. Le dépôt est public, les machines ordinaires de GitHub Actions y sont gratuites.

## Revenir en arrière

Le fichier exact de chaque pilote qui a roulé dans le jeu est gardé dans `ai/brain/` avec son empreinte. Pas
d'entraînement ni de calcul pour y revenir.

| Depuis GitHub : Actions › TENZA PILOT › Run workflow | En ligne de commande |
|---|---|
| `retour` : le pilote d'avant | `npx tsx ai/learn/book.ts back --why "…"` |
| `arreter` : plus aucun modèle, l'autopilote et les PNJ habituels | `npx tsx ai/learn/book.ts stop --why "…"` |
| `reprendre` : le pilote actuel conduit de nouveau | `npx tsx ai/learn/book.ts resume` |
| `ameliorer` : une séance tout de suite | `python ai/train/nightly.py --minutes 60 --file` |

Aujourd'hui, un seul modèle a roulé dans le jeu (la version 2). « Retour » veut donc dire « arrêt » : la version 1 n'a
jamais été assez sûre pour le jeu. Ce sera un vrai retour dès qu'une version 3 sera acceptée.

`ai/brain/journal.json` garde chaque décision : acceptée, refusée (en ligne de commande), retour, arrêt, avec la raison.

## La première séance (23 décembre 2026, tirage 20261223)

Un vrai entraînement de 15 minutes à partir de la version 2. Le candidat est **refusé** ; le jeu garde la version 2.

| Test | Candidat | Version 2 | Véhicules ou personnes touchés |
|---|---|---|---|
| Examen normal (1 200 trajets) | 99,6 % | 99,5 % | 0 / 0 |
| Examen difficile (600) | **98,3 %** | 98,7 % | 0 / 0 |
| Examen normal, 60 images/s | 99,6 % | 99,5 % | 0 / 0 |
| Examen difficile, 60 images/s | 98,7 % | 98,5 % | 0 / 0 |
| En ville avec l'autopilote (200) | 99,5 % | 99,5 % | 0 / 0 |
| Trajets nouveaux (6 000) | 99,2 % | 99,2 % | 0 / 0 |
| PNJ en ville (8 × 3 minutes) | – | – | **1** / 0 |

Le juge s'était arrêté à l'examen difficile. Poussé jusqu'au bout pour voir (`--all`, 5 minutes 18), il a trouvé pire :
un véhicule touché en ville.

Essayé aussi, sur les vrais fichiers :

- la version 1 proposée à la place de la version 2 : refusée (refait à chaque `npm test`) ;
- dans une copie jetable du projet, avec un rapport truqué exprès : la version 3 entre dans le jeu, puis « retour »
  remet la version 2, octet pour octet. Un rapport partiel ou fait pour un autre modèle est rejeté ;
- « arrêter », dans le vrai jeu : l'autopilote et les PNJ roulent sans modèle.

## Récompenses : respecter les limites, et rouler vite (2.48)

Avant, avancer rapportait au mètre : lent ou rapide, un trajet valait la même chose. Dépasser la limite de moins de 5 %
ne coûtait rien, et rouler jusqu'à 10 % au-dessus rapportait même un peu plus. Résultat mesuré : la version 2 passe 13 à
17 % de son temps au-dessus de la limite affichée.

| | Avant | Maintenant |
|---|---|---|
| Rouler vite sans dépasser | rien | `pace` : 0,06 par décision à la vitesse permise, moins si plus lent (au carré) |
| Dépasser un peu | gratuit jusqu'à 5 % | la prime de vitesse fond, puis disparaît à 5 % au-dessus |
| Dépasser davantage | 0,3 | 0,6, dès 2 % |
| Chocs, chutes, feux grillés | | un tiers plus chers : aller vite ne doit pas rendre un choc « rentable » |

« Vitesse permise » veut dire la limite affichée, ou moins dans un virage. Le juge mesure maintenant la vitesse moyenne et
le temps passé au-dessus de la limite, et refuse un candidat qui dépasse plus souvent que le pilote actuel.

Premier entraînement avec ce barème (25 minutes, tirage 20261224) : **refusé**. Il a appris ce qui était demandé, mais il sort
un peu plus souvent de la route aux difficultés les plus hautes. Le jeu garde la version 2.

| | Candidat | Version 2 |
|---|---|---|
| Examen normal : réussite | 99,8 % | 99,5 % |
| Examen normal : temps au-dessus de la limite | 0,1 % | 14,9 % |
| Examen normal : vitesse moyenne | 27,7 km/h | 28,4 km/h |
| Examen difficile : réussite | **97,7 %** | 98,7 % |
| Véhicules ou personnes touchés | 0 | 0 |

## Les données et les clés

- Aucune clé et aucun mot de passe dans GitHub. Le robot n'a que le droit d'écrire une branche et une proposition ici.
- Les conduites des joueurs ne vont pas sur GitHub, car le dépôt est public. Pour s'en servir comme exemples, il faut les
  télécharger dans `/admin` et lancer une séance à la main avec `--session` (voir la phase 7).
- Les rapports des séances restent 30 jours dans Actions, visibles par tous comme le reste du dépôt.

## Le robot sur GitHub

Premier essai (23 décembre 2026) : arrêté par une erreur. Le serveur du jeu, en plein redémarrage, a répondu une page web au
lieu des nombres de `/api/experiences/needs`. Depuis la 2.48, une réponse inattendue est ignorée et la séance continue.

## Limites

- Un pilote déjà réussi à 99 % progresse lentement : la plupart des séances finiront par « refusé ». C'est normal.
- Zéro choc dans ces tests ne garantit pas zéro choc pour toujours.
- Le juge mesure le laboratoire et la ville simulée du jeu, pas des joueurs réels.
- GitHub met en pause les tâches planifiées d'un dépôt public resté 60 jours sans activité.
