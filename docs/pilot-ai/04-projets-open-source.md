# TENZA PILOT AI — Étude des cinq projets open source

Étude du 23 décembre 2026, demandée avant toute modification du jeu. **Rien n'a été ajouté au jeu.**

## En bref

| Projet | Version, licence | Avis pour Tenza Hover |
|---|---|---|
| Stable-Baselines3 | 2.9.2, MIT, actif | Utile hors du jeu, pour comparer nos résultats. Pas nécessaire pour entraîner. |
| Gymnasium | 1.4.0, MIT, actif | Garder un petit adaptateur, pour rester compatible avec les autres outils. |
| CleanRL | 1.2.0 (2023), MIT | À lire comme référence. Pas fait pour être importé, demande Python < 3.11. |
| imitation | 1.0.1 (janvier 2025), MIT | Reprendre les idées, pas le paquet : il est incompatible avec Stable-Baselines3 actuel. |
| ONNX Runtime | `onnxruntime-web` 1.31.1, MIT, actif | La seule dépendance à ajouter au jeu, en phase 4. |

Le dépôt `onnxruntime-inference-examples` n'est pas accessible depuis cette session. L'étude porte sur le paquet officiel
`onnxruntime-web`, pas sur ces exemples. Leur licence reste à vérifier avant d'en copier une ligne.

## 1. Fonctionnalités utiles

- **Stable-Baselines3** : PPO et SAC éprouvés, sauvegarde des modèles, recette documentée vers ONNX.
- **Gymnasium** : une façon commune de décrire un environnement (observer, agir, récompense).
- **CleanRL** : chaque méthode tient dans un seul fichier, facile à relire et à comparer au nôtre.
- **imitation** : clonage de comportement, DAgger, GAIL, AIRL, apprentissage par préférences.
- **ONNX Runtime Web** : fait tourner un modèle entraîné dans le navigateur, sans serveur.

## 2. Éléments à réutiliser

- Notre laboratoire, qui utilise la **vraie physique du jeu** : aucun des cinq projets ne la remplace.
- `onnxruntime-web` tel quel, en version processeur (`wasm`).
- Stable-Baselines3 tel quel, seulement pour les comparaisons.

## 3. Éléments à adapter

- Un petit adaptateur entre le laboratoire et Gymnasium / Stable-Baselines3. Il a été essayé : le même pilote y obtient
  la même note (93,45 %).
- Le clonage de comportement, pour apprendre plus tard de la conduite des joueurs : à écrire chez nous, en citant
  `imitation` (licence MIT) si du code en est repris.

## 4. Incompatibilités

- `imitation` exige `stable-baselines3~=2.2.1` et `gymnasium~=0.29` : installation impossible avec les versions actuelles.
- CleanRL demande un Python plus ancien que le nôtre (3.12).
- Stable-Baselines3 n'exporte pas en ONNX tout seul : il faut suivre sa recette.
- Aucun des outils Python ne peut tourner dans le jeu ni sur l'offre gratuite de Render : l'entraînement reste à part.

## 5. Dépendances et ressources

| Où | Quoi | Poids |
|---|---|---|
| Entraînement | PyTorch (processeur) | déjà en place |
| Entraînement, facultatif | Stable-Baselines3, Gymnasium | 4 à 6 Mo |
| Jeu, phase 4 | `onnxruntime-web` | 3,8 Mo compressés, téléchargés seulement si l'IA sert |

Mesuré ici : 80 planches décidées en 0,2 ms avec une seule session ONNX ; environ 0,25 s pour la préparer.

### Essais réels

Même laboratoire, mêmes récompenses, même examen de 504 trajets :

| Méthode | Durée | Réussite |
|---|---|---|
| Point de départ (imitation) | — | 93,5 % |
| **Notre PPO** | 14 min | **96,4 %**, 2 chocs avec une personne ou un véhicule |
| PPO de Stable-Baselines3 | 15 min | 96,4 % au mieux, 95,6 % à la fin, 9 chocs à la fin |
| SAC de Stable-Baselines3, sans imitation | 8,5 min | 0,2 % |

- Les deux PPO se valent : changer d'outil n'apporterait pas de gain net. Un seul essai chacun, l'écart n'est pas
  significatif.
- SAC partait de zéro et n'a vu que 160 000 décisions, contre 14 millions pour PPO. L'essai montre qu'il est trop lent sur cette
  machine, **pas** qu'il est mauvais en général.

## 6. Architecture recommandée

```
Laboratoire (physique du jeu) ── adaptateur ── Python : imitation → PPO → examens
                                                              │
                              ai/brain : versions, notes, refus, retour en arrière
                                                              │ export ONNX, vérifié
Jeu : observation → UNE session ONNX partagée → gaz et direction → règles de sécurité
                    (joueur en autopilote et PNJ, décidés ensemble)
```

1. Garder notre laboratoire et notre PPO ; Stable-Baselines3 sert de contrôle.
2. Dans le jeu, une seule session ONNX pour tout le monde, chargée à la demande. L'autopilote actuel reste en secours et
   garde toujours le dernier mot sur la sécurité.
3. Le modèle ne change jamais pendant qu'il conduit. Les expériences des joueurs, anonymes et avec leur accord, servent
   à entraîner une nouvelle version à part.
4. Une nouvelle version ne remplace l'ancienne que si elle fait au moins aussi bien aux examens.

## Ce qui attend une validation

Les phases 4 et suivantes touchent au jeu et ne commencent qu'après accord. Avant la phase 5, il faut aussi que le modèle
s'améliore : la version 1 est encore moins sûre que le conducteur écrit à la main (voir `03-premier-modele.md`).
