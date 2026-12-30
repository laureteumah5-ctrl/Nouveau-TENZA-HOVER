# TENZA HOVER — règles pour les IA (Codex, Copilot, Jules, Muse Code, Kimi Code, etc.)

Lis d'abord `CLAUDE.md` : historique, langues, tests, version et journal des mises à jour.

## Publier

`main` part automatiquement en ligne, chez les joueurs. **Ne fusionne rien dans `main` sans
l'accord du propriétaire** (la mise en ligne automatique de `CLAUDE.md` ne vaut que pour Claude) :
travaille sur une branche et propose une « Pull request ».

Avant chaque commit : `npm run lint` et `npm test` doivent passer.

## Jeu et joueurs

- Préserve toutes les fonctionnalités existantes ; ne remplace pas un système sans nécessité.
- Ne modifie pas les données des joueurs et n'efface jamais une progression.
- Aucun secret, mot de passe, clé API, lien de paiement ni code valide dans le dépôt (il est public).
  Les clés Stripe restent dans les variables d'environnement du serveur.
- N'invente aucune API. Si tu n'es pas sûr, dis-le et propose une vérification.
- Vérifie la licence avant de réutiliser du code ou des fichiers ; évite les dépendances inutiles.

## Pilote automatique IA (`ai/`, `docs/pilot-ai/`)

- **Ne lance aucun entraînement** sans demande du propriétaire. Ne réactive pas
  `.github/workflows/tenza-pilot.yml`.
- Ne simule et n'invente jamais un résultat d'entraînement. Ne dis pas qu'une compétence est
  apprise sans l'avoir vérifiée.
- Juge chaque nouveau pilote **une seule fois** (`ai/learn/judge.ts`). Ne change jamais les règles
  du juge après avoir vu un résultat ; un pilote refusé n'est pas rejugé.
- Ne remplace jamais un modèle par un moins bon.
- Toutes les conduites des joueurs ne sont pas bonnes : l'IA doit distinguer les bonnes décisions
  des mauvaises.
- Données des joueurs : seulement avec leur consentement, et anonymisées.
- L'IA ne modifie pas ses poids pendant qu'elle pilote : elle apprend dans un environnement
  contrôlé, puis elle est validée avant d'être mise en jeu.
- Dans le jeu, une seule session ONNX partagée (jamais une par PNJ).
- Avance étape par étape ; avant de remplacer un système principal, présente ton analyse et
  attends la validation.
