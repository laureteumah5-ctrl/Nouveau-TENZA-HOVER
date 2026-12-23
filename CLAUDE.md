# TENZA HOVER — notes pour Claude

## Historique du projet

- **Dépôt GitHub créé** : 25 septembre 2026 à 18 h 03 (heure de l'Est, UTC−4).
- **Premier prompt à Claude** : 25 septembre 2026 à 18 h 10 (heure de l'Est), dans la session
  « Tenza Hover reconstruction complète » (session_01HhRu8qSweSqQxUGmjrpZsS).
- **Premier commit de Claude** : 25 septembre 2026 à 21 h 00 (heure de l'Est).
- Au 9 décembre 2026 : 75 jours de projet, environ 65 à 75 heures de travail de Claude
  (estimé d'après les heures des commits), soit environ 3 jours en continu ou 8 à 9 journées de 8 h.

## Habitudes de travail

- Réponses et rapports en français ; textes du jeu en FR / EN / ES ; commentaires du code en anglais, courts.
- Mise en ligne automatique (demandé le 22 décembre 2026) : quand un travail est fini et que lint et
  tests passent, faire la PR et la fusion sans attendre « mets-la en ligne » ;
  ensuite, mise à jour de l'aperçu (artefact claude.ai).
- Avant chaque commit : `npm run lint` et `npm test` doivent passer.
- À chaque mise en ligne : monter la version de `package.json` (et `package-lock.json`) : 2.11 → 2.12…
  (c'est le numéro affiché dans « Nouvelle version disponible » et dans le menu pause).
- À chaque mise en ligne aussi : ajouter l'entrée de la version dans `src/data/changelog.ts` (FR / EN / ES, une ligne courte
  par nouveauté), puis `npx tsx scripts/changelog.ts` pour refaire `CHANGELOG.md` ; `scripts/test-changelog.ts` le vérifie.
