# TENZA HOVER — Complete Futuristic Hoverboard Open World

Jeu de hoverboard futuriste en monde ouvert 3D dans le navigateur
(React 19 · TypeScript · Three.js · Vite · Tailwind).

Application AI Studio d'origine : https://ai.studio/apps/ede014f3-c836-454b-b1b0-0ae97a48f1bb

## Lancer le jeu

Prérequis : Node.js 20+

```bash
npm install
npm run dev        # serveur de développement (Express + Vite, relais multijoueur sur /mp)
npm run lint       # vérification TypeScript
npm test           # règles, itinéraires, autopilote, trafic, maintien de voie, PNJ (et leur IA), parkings, multijoueur
npm run build      # build de production dans dist/
npm start          # sert le build de production (relais multijoueur compris, port $PORT ou 3000)
```

`GEMINI_API_KEY` (dans `.env.local`) n'est pas nécessaire pour jouer.

## Image et logos

- Écran de chargement : l'image du jeu (`public/splash.webp`), affichée par la page pendant le téléchargement du code puis par l'écran d'intro avec sa barre de progression.
- Logo TENZA (bouclier bleu) imprimé sur le dessus de toutes les planches : la planche du joueur, celles des autres joueurs et des PNJ, la VOLT-X et la RIDE-X (`src/game/engine/BoardLogo.ts`, `src/assets/brand/tenza-deck-logo.webp`, fond noir rendu transparent).
- Logo du jeu (TENZA écrit à la main) : icônes de l'application et de l'écran d'accueil (`public/icons/`) et en tête du menu pause.

## Commandes

Le compteur ne mesure que la vitesse du hoverboard : à pied (ou éjecté de la planche) il affiche 0, et seuls les trajets en hoverboard comptent pour les kilomètres, les gains et la vitesse max.

La planche se pilote **uniquement à la souris** :

| Souris | |
|---|---|
| molette | levier de gaz (−100 % → 100 %) : monter pour accélérer, descendre pour ralentir, sous 0 % pour freiner puis reculer (−100 % = marche arrière à fond). Avec le freinage régénératif (Q) : accélérateur, la lâcher freine (voir plus bas) |
| clic gauche / droit | pression du pied gauche / droit (tourner) |
| clic molette ×1 / ×2 / ×3 | gaz 0 % / 100 % (+ suralimentation avec l'amélioration) / −100 % (marche arrière à fond). Avec le freinage régénératif (Q) : ×1 maintenir les gaz où ils sont (la molette les règle encore) · ×2 gaz remis à 0 % (et plus maintenus) |
| mouvement | caméra (clic dans le jeu pour capturer la souris) |
| Ctrl + glisser clic droit | orbite caméra |

| Clavier | | Général | |
|---|---|---|---|
| W A S D / Z Q S D | marcher à pied (pilotent la planche seulement si la souris est désactivée avec **;**) | M | carte / GPS |
| MAJ | Overdrive (boost) · courir à pied | G | musique |
| ESPACE | sauter | H | aide des commandes |
| E | interagir · monter / descendre (à moins de 3,5 m) | Échap | pause / fermer la fenêtre |
| Tab › app TENZA | **appeler** la planche ou le skate, l'**allumer / éteindre** (ni E ni F ne le font) | I / O | zoom caméra |
| R · + / − | régulateur de vitesse (+1 / −1 km/h par appui) | ; | afficher le curseur (la souris ne pilote plus le jeu) / rendre la souris au jeu |
| P P | autopilote : deux appuis rapides pour l'activer, un seul pour l'arrêter (module Pro offert sur la planche de départ) | N | vitesse des panneaux (autopilote / régulateur) |
| J | maintien de voie automatique + distance de sécurité (toutes les planches) ; A / D : virage au prochain carrefour | | |
| Q | freinage régénératif (recharge la batterie) | ↓ · ↑ | distance de sécurité plus courte (↓ ne sert qu'à ça : il ne freine ni ne recule) · plus longue (souris aux commandes) |
| Z · X | voie de gauche · voie de droite (autopilote en ville, maintien de voie ; X avec l'autopilote sur l'autoroute : prochaine sortie) | U | autopilote en ville : prendre l'autoroute (bretelle la plus proche) |
| V · L · Y | mode ECO / STANDARD / SPORT · phares · heure du jour | C · F8 / B | vue 1re personne (les yeux du pilote) / 3e personne · caméra libre (ZQSD / WASD, Espace / C monter / descendre, Shift / X plus vite / plus lent, molette = vitesse, souris = regarder, R = derrière le joueur, I / O = zoom ; les touches du hoverboard ne font rien tant qu’elle est active) |
| K | klaxon (celui du board, choisi dans la boutique), aussi longtemps que la touche est maintenue | | |
| F9 · F10 | **mode tournage** : plus aucune interface à l'écran · plan de caméra suivant (voir « Mode tournage ») | | |
| E maintenu 1 s | TENZA E-SKATE : allumer / éteindre (à l'arrêt) | 1 · 2 · 3 · 4 · 5 | TENZA E-SKATE (X-REMOTE) : télécommande · mode ECO / STREET / SPORT · LED · direction avant / arrière (à l'arrêt) · position regular / goofy |

Autopilote actif : en ville A/D imposent le prochain virage et Z/X changent de
voie (voies des hoverboards comprises), sur l'autoroute A/D choisissent la voie
et X prend la prochaine sortie ; U (en ville) prend l'autoroute par la bretelle
la plus rapide à rejoindre, puis continue dessus dans la voie choisie ; tout
droit à la porte est, il rejoint aussi l'autoroute par la route d'accès ; S freine d'urgence. À destination, la planche
s'arrête et reste à 0 km/h (levier des gaz remis à 0 %).

**Maintien de voie (J)**, sur toutes les planches : vous gérez la vitesse
(levier, régulateur), la planche se dirige seule pour rester dans sa voie, en
ville (voies des hoverboards et voies des voitures) comme sur l'autoroute
(voie de gauche / de droite, courbes comprises). Z / X changent de voie ; le
changement attend que la voie d'à côté soit libre (angle mort, voiture plus
rapide qui arrive). Comme un régulateur adaptatif, elle ralentit derrière qui
la précède dans sa voie (voiture, rider, piéton qui traverse), s'arrête si
besoin et repart à votre vitesse dès que la voie est libre. En ville, A / D
(les lettres A et D, ou ← / →) demandent un virage au prochain carrefour :
la planche ralentit, tourne et reprend la même voie dans la nouvelle rue ; au
bout d'une rue, elle tourne toute seule. Les pieds (clic gauche / droit)
reprennent la main ; relâchés, la planche garde la voie où elle se trouve. Le
voyant « MAINTIEN DE VOIE » du cockpit indique la voie, le virage demandé et
quand elle suit / freine.

**Distance de sécurité** : flèche ↓ = plus courte (c'est son seul rôle :
elle ne freine plus et ne fait plus reculer), ↑ = plus longue quand la
souris pilote (5 à
60 m, par pas de 5 m ; 20 m ≈ 1,1 s derrière le véhicule). Elle règle le
maintien de voie, le régulateur adaptatif des planches qui en ont un et
l'autopilote ; le voyant DISTANCE du cockpit l'affiche.

**Freinage régénératif (Q ou le voyant RÉGÉN du cockpit)** : chaque freinage
(levier sous 0 %, autopilote, maintien de voie) et le simple fait de lâcher
les gaz (la planche ralentit alors d'elle-même, comme un frein moteur)
recharge réellement la batterie : voyant vert, batterie affichée à une
décimale, total récupéré dans le voyant. Un arrêt depuis la vitesse maximale
rend jusqu'à 3 % de la batterie ; on ne récupère jamais plus de 60 % de
l'énergie consommée (pas d'énergie gratuite en freinant en boucle).
Tant qu'il est activé, **la molette devient un accélérateur** : la monter
ouvre les gaz ; dès qu'on la lâche (plus aucun cran pendant un peu moins
d'une demi-seconde), le levier revient tout seul à 0 % en 0,6 s et la
planche freine en rechargeant la batterie, jusqu'à l'arrêt complet (elle
reste arrêtée tant qu'on ne remonte pas la molette). Le régulateur (R) garde
sa vitesse comme d'habitude. Le clic molette change alors : un clic garde
les gaz où ils sont (la molette ne revient plus à 0 % toute seule) ; un double
clic les remet à 0 %. Freinage régénératif désactivé, il reprend ses
raccourcis : ×1 gaz à 0 %, ×2 gaz à fond, ×3 marche arrière à fond.

Le compteur affiche « max N km/h » : la vitesse que la planche peut vraiment
atteindre maintenant (mode ECO / STANDARD / SPORT, usure, mode dégradé,
overdrive). **La vitesse maximale annoncée d'une planche n'est atteinte qu'en
mode SPORT** : STANDARD s'arrête à 85 %, ECO à 70 % (accélération inchangée
dans chaque mode), et l'overdrive ne dépasse pas 95 % hors SPORT. L'e-skate
garde ses vitesses (15 / 35 / 55 km/h). Les gains de distance sont versés tous
les 10 mètres.

Pour changer de hoverboard (boutique), descendez d'abord de la planche (E).
Pour recharger, éteignez-la (app TENZA, ou le bouton de la borne) sur une station ou une borne : le coût estimé
affiché par la borne est exactement celui facturé.

## Téléphone et tablette (Android Chrome, iOS Safari)

Le jeu se joue au doigt : tout passe par des gestes sur des zones invisibles, plus un grand bouton rond sur le bord gauche pour monter ou descendre (visible sur tout écran tactile, sauf si les commandes tactiles sont réglées sur « jamais ») (les boutons du HUD restent). Le PC (clavier + souris) ne change pas ; une tablette sur laquelle on utilise une vraie souris ou un clavier repasse en commandes PC pour la session.

**Côté gauche = vitesse et boost, côté droit = diriger, sauter, caméra.**

| Geste | Effet |
|---|---|
| Glisser ↑ / ↓, moitié gauche | **vitesse** : levier des gaz, comme la molette de la souris : 1 cran (12,5 %) tous les 22 px, quelle que soit la vitesse du doigt ; il reste où on le met ; sous 0 % il freine puis **recule** |
| Double tap, moitié gauche | boost éclair |
| Double tap maintenu, moitié gauche | boost tant que le doigt reste posé (il bouge aussi le levier) |
| Deux doigts vers le haut / maintenus, moitié gauche | boost maintenu / klaxon |
| Glisser le pouce ← →, bas de la moitié droite | **diriger** (joystick invisible là où le pouce se pose) — ou pencher l'appareil (gyroscope, en option) |
| Glisser, haut de la moitié droite | **tourner la caméra** (le pouce qui dirige en bas continue de diriger) |
| Double tap, moitié droite | **sauter** |
| Accélération automatique (option, Pause › Paramètres › Tactile) | la planche accélère toute seule tant qu'aucun doigt n'est sur la moitié gauche ; un doigt à gauche reprend la vitesse à la main (levier) |
| Deux doigts · pincer | tourner la caméra · zoom |
| Tap à trois doigts | vue 1re / 3e personne |
| Glisser depuis le bord haut, ou quatre doigts | pause |
| Tap au centre | interagir (borne, PNJ, monter / descendre de la planche à l'arrêt) |
| Boutons en haut (sur la planche) | **Régul.** (maintien de vitesse : prend la vitesse du moment), **Auto** (autopilote ; cadenas sans module), **Voie** (maintien de voie) ; régulateur ou autopilote actif : petit affichage **− vitesse +** à côté (1 km/h par appui, maintenu = défile) |
| Maintien de voie ou autopilote actif : boutons **◀ Voie ▶** en haut | une voie à gauche / à droite (autopilote en ville), ou la voie à tenir sur l'autoroute |
| Grand bouton rond à gauche (à droite en mode gaucher) | **Monter / Descendre** (planche loin ou éteinte : le bouton ouvre l'app TENZA, qui l'appelle et l'allume ; pour descendre, il faut être presque arrêté, sous 5 km/h). Pas de bouton Éteindre / Allumer à l'écran : c'est dans l'app TENZA du téléphone |
| Téléphone du jeu : bouton **Quitter** de sa barre | ranger le téléphone, depuis n'importe quelle app |
| Téléphone du jeu : bouton rond ○ de sa barre | appui court = accueil ; **maintenu 3 s = ranger le téléphone** (un anneau se remplit) |
| À pied / caméra libre | moitié gauche = marcher / voler (joystick), moitié droite = regarder ; à pied : double tap à droite = sauter, tap à deux doigts = caméra derrière le joueur ; caméra libre : deux doigts ↑ ↓ = monter / descendre, pincer = vitesse, tap à 2 / 3 doigts = derrière le joueur / sortir |

- Tablette tenue à deux mains : un doigt ou une paume posé sans bouger ne prend plus la direction (ni le levier, ni le klaxon) ; le pouce qui arrive ensuite dirige. Deux doigts ne forment une paire (caméra, pincer) que s'ils se posent ensemble (moins de 0,4 s d'écart). Avec l'inclinaison activée, le pouce glissé sur le côté dirige quand même.
- Tablette : les distances des gestes (joystick, levier, tap, double tap, glissements) grandissent avec l'écran (×1 sur téléphone, jusqu'à ×1,5 sur une grande tablette), pour qu'un même mouvement du pouce fasse la même chose ; sinon un glissement normal sur tablette faisait sauter le levier de 6 à 8 crans et braquait à fond.
- Réglages (Pause › Paramètres › Tactile) : commandes tactiles auto / toujours / jamais, direction en glissant ou en penchant (sur iOS l'autorisation du gyroscope est demandée au moment du choix ; sans gyroscope, retour au glissement), accélération automatique (désactivée par défaut), sensibilité, mode gaucher (moitiés inversées), vibrations, revoir le tutoriel.
- Premier tap : plein écran et paysage verrouillé (quand le navigateur le permet). Le jeu se joue **uniquement en paysage** : tenu droit, un écran « Tourne ton appareil » couvre tout et le jeu est en pause jusqu'au retour en paysage (téléphone et tablette). Sur écran tactile, les puces sous le compteur n'affichent plus de touches du clavier. Installation sur l'écran d'accueil : voir *Application installée* ci-dessous. **iPhone** : Safari ne sait ni passer en plein écran ni verrouiller le paysage ; l'écran « Tourne ton appareil » explique de désactiver le verrouillage de la rotation (Centre de contrôle) et d'ajouter le jeu à l'écran d'accueil (Partager › Sur l'écran d'accueil) pour jouer en plein écran.
- Petits téléphones vérifiés en paysage : 568 × 320 (iPhone SE 1re gén.), 640 × 360, 667 × 375 (iPhone SE), 740 × 360, 844 × 390, 912 × 420 (iPhone Air) : la zone de direction (bas de la moitié droite) reste libre, les boutons ronds descendent sous l'heure sur les écrans de 340 px de haut ou moins ; à pied, le pouce gauche fait marcher et le droit regarder.
- Tutoriel des gestes en 3 écrans à la place de l'avertissement PC, indices fantômes pendant les 2 premières parties. Pause › Commandes liste les gestes.
- Performance : qualité *light* (téléphone) ou *standard* (tablette) au premier lancement tant que le joueur n'en a pas choisi une, profil *mobile* encore plus léger ; la résolution baisse par paliers sous 40 i/s (jusqu'à 0,6) et remonte au-dessus de 55, puis la qualité baisse d'un cran si ça rame encore ; rendu, sons et musique en pause quand l'app passe en arrière-plan.
- **Appareils très faibles** (profils *mobile* et *light*) : éclairage simplifié (`src/game/engine/liteShading.ts`), modèles allégés au loin et rien de dessiné hors de l'image (`farView.ts`, `cityLods.ts` ; `npx tsx scripts/make-lods.ts` régénère les modèles allégés après un changement des modèles de la ville). Très lent (moins de 14 i/s) : la qualité baisse d'un cran sans attendre. Testé par `scripts/test-light.ts`.
- Code : `src/utils/device.ts`, `src/game/engine/touchGestures.ts` (fonctions pures, testées par `scripts/test-touch.ts`), `src/game/engine/TouchInput.ts`, `src/components/MobileShell.tsx`, `src/components/TouchSettings.tsx`.
- Tester : `npm run dev`, Chrome DevTools en émulation d'appareil (paysage ; en portrait : l'écran « Tourne ton appareil »), puis un vrai téléphone sur le même Wi-Fi via `http://<IP-du-PC>:3000`. Le gyroscope sur iOS demande du HTTPS (le déploiement Render).

### Application installée (PWA) et jeu hors ligne

- **Installer** : bouton **Installer le jeu** dans le menu pause et sur l'écran de démarrage (jamais pendant la conduite). Android / PC Chrome ou Edge : la fenêtre d'installation du navigateur s'ouvre au clic. iPhone / iPad : trois étapes s'affichent (Partager › Sur l'écran d'accueil › Ajouter ; sur Chrome iOS 16.4+, le bouton Partager est en haut à droite). Firefox Android et autres : menu du navigateur › Installer. Un seul rappel après la 2e partie (5 min de jeu), « Plus tard » = 14 jours (`TENZA_PWA_INSTALL_SNOOZE_UNTIL`), plus jamais une fois installé. Le bouton disparaît quand le jeu tourne déjà en application. Raccourcis de l'icône : **Jouer**, **Multijoueur** (`/?source=pwa&open=mp` ouvre la fenêtre multijoueur après le démarrage).
- L'application s'ouvre en plein écran paysage (`display: fullscreen`, repli standalone / minimal-ui) ; le premier tap ne redemande pas le plein écran, seulement le verrouillage du paysage. Sur iPhone, l'écran « Tourne ton appareil » reste (pas de verrouillage possible) avec un texte adapté à l'application installée.
- **Hors ligne** : après un premier chargement avec réseau, le jeu solo démarre sans réseau (page, scripts, styles, sons du jeu, icônes, manifest en cache). Les modèles 3D, textures, musiques et klaxons sont gardés la première fois qu'ils servent (cache `tenza-media`, 60 Mo max, les plus anciens partent) ; **Pause › Rendre disponible hors ligne** les télécharge tous d'un coup (progression affichée, stockage persistant demandé). Badge **Hors ligne** dans le HUD ; multijoueur, comptes et cadeaux affichent « Indisponible hors ligne ». Jamais en cache : `/api/*`, `/admin`, `/mp`, le WebSocket multijoueur, les autres sites (sauf Google Fonts).
- **Mises à jour** : le service worker vérifie une nouvelle version au retour sur l'app et toutes les heures, mais ne l'active jamais seul. Dans le menu pause ou sur l'écran de démarrage : « Nouvelle version disponible : v2.11 du 13 déc. 2026 — **Redémarrer** » (le numéro et le jour de build de la version qui attend, lus dans son service worker : `CACHE_VERSION` = version de `package.json`, jour, empreinte ; la version de `package.json` monte à chaque mise en ligne) (sauvegarde, bascule, un seul rechargement). La version du cache est affichée à côté de la version du jeu dans le menu pause.
- **Vider le cache** : Chrome / Edge : icône du cadenas › Paramètres du site › Effacer les données (ou `chrome://serviceworker-internals`) ; Android : Paramètres › Applications › TENZA HOVER › Stockage ; iPhone : supprimer l'icône puis Réglages › Safari › Avancé › Données de sites. La sauvegarde locale est effacée aussi (un compte la garde en ligne).
- Code : `public/manifest.webmanifest`, `src/pwa/sw.ts` (service worker), `src/pwa/swRoutes.ts` (routage pur, testé par `scripts/test-pwa.ts`), `src/pwa/registerSW.ts`, `src/pwa/install.ts`, `src/pwa/offlineAssets.ts`, `src/components/PwaControls.tsx`. `dist/sw.js` est construit par le plugin local `scripts/vite-sw-plugin.ts` avec esbuild (aucune dépendance ajoutée) : liste des fichiers à mettre en cache et `CACHE_VERSION = version-hash`. En dev, le service worker n'est enregistré qu'avec `?sw=1`. Icônes maskables : `node scripts/pwa-icons.mjs` ; captures et image de démarrage iPad : `node scripts/pwa-shots.mjs` (serveur lancé). Test hors ligne dans un vrai navigateur : `node scripts/test-pwa-offline.mjs` (après `npm run build`, hors `npm test`).
- Serveur (production) : `sw.js`, `manifest.webmanifest` et `index.html` en `no-cache`, `/assets/*` en cache un an (`immutable`), un fichier manquant répond 404 (jamais la page).

## Pavé tactile d'ordinateur portable (sans souris ni clavier)

Choisir **Pavé tactile** dans la fenêtre de démarrage (Souris / Pavé tactile / Clavier) ou dans Pause › Paramètres › Pavé tactile. En mode souris, un pavé tactile est reconnu à ses défilements fins et le jeu propose une seule fois de passer en mode pavé tactile (jamais tout seul). Aucun bouton n'apparaît pendant la conduite ; les modes souris et clavier ne changent pas. **Pas de drift.**

| Geste | Effet (sur la planche) |
|---|---|
| Premier tap | capture le curseur (mouvement brut quand le navigateur le permet) |
| Glisser un doigt ← → | guidon (110 px pour braquer à fond × sensibilité, jusqu'à 1,6 × plus de course à 60 km/h pour plus de finesse ; courbe douce au centre, lissé ; tient 0,3 s quand le doigt se pose puis revient doucement au centre, désactivable). Une jauge au-dessus du tableau de bord montre le braquage. |
| Défiler à deux doigts ↑ / ↓ | levier des gaz (1 cran tous les 40 px ; le sens est calibré dans le tutoriel) |
| Défiler à deux doigts ← → | tourner la caméra ; avec le maintien de voie : un glissé = une voie à gauche / à droite |
| Clic maintenu · double tap | boost · boost éclair |
| Glisser vite vers le haut | sauter |
| Clic à deux doigts ×1 / ×2 / ×3 | gaz 0 % / 100 % / −100 % (comme le clic molette ; en régénération : ×1 maintient, ×2 remet à zéro) |
| Pincer | zoom de la caméra |
| Tap | interagir (borne, PNJ, monter / descendre) |
| Appui long à deux doigts (600 ms) | menu radial (le jeu ralentit ×0,3 en solo) : pause, vue, caméra libre, phares, autopilote, régulateur, klaxon, « plus » → allumer / éteindre, maintien de voie, régénération, mode de conduite, heure, limite de vitesse, carte, chat, aide |
| À pied | un doigt = regarder, clic maintenu = marcher (double tap maintenu = courir), défiler à deux doigts = marcher / pas de côté |
| Caméra libre | un doigt = regarder, clic maintenu = avancer, défiler à deux doigts = voler / pas de côté, clic maintenu + glisser vite ↑ ↓ = monter / descendre, pincer = vitesse, double tap = revenir derrière le joueur |

- Si le navigateur refuse la capture du curseur (page intégrée), la direction suit la position du curseur sur l'écran (centre = tout droit).
- Pendant le jeu, les gestes du navigateur sont bloqués (retour arrière à deux doigts, zoom de la page, menu contextuel) ; les appuis de paume sont ignorés.
- Réglages : commandes au pavé tactile, sensibilité, « défiler vers le haut = accélérer », retour automatique du guidon, revoir le tutoriel. Pause › Commandes liste les gestes et propose toutes les actions du clavier en boutons.
- Tutoriel interactif en 4 étapes au premier lancement, indices pendant les 2 premières parties.
- Le **tutoriel de conduite** (tous les modes, Pause › Tutoriel) a 10 étapes d'une phrase, avec les commandes de l'appareil utilisé ; chaque objectif suit la vitesse de pointe de la planche et se coche tout seul (`src/systems/tutorialGoals.ts`, `src/utils/i18n_tutorial.ts`, testé par `scripts/test-tutorial.ts`).
- Code : `src/game/engine/touchpadGestures.ts` (fonctions pures, testées par `scripts/test-touchpad.ts`), `src/game/engine/TouchpadInput.ts`, `src/game/engine/middleClick.ts`, `src/components/TouchpadShell.tsx`.

## Le téléphone TENZA (dans le jeu)

**Tab** ou **²** (bouton téléphone du HUD, ou geste au doigt) sort le téléphone : en bas à droite sur ordinateur, en grand sur tablette, plein écran sur téléphone. Applications : TENZA (garage, personnalisation, atelier, entretien, recharge, conduite, localiser, stats, assurance, **Boutique** : accessoires et klaxons), Carte, Défis, Pit Stop, VoltMap, Compteur, Assur'Hover, HoverBank, Sonix, Crew, Messages, Gifty, Profil, Paramètres, Manuel, Pause… ; recherche (aussi par les anciens noms des menus), dock de 4 apps, centre de contrôle, notifications, fonds d'écran.

- **Cadre** (Paramètres › Affichage) : **turquoise TENZA** par défaut (aluminium turquoise, encoche en pilule, boutons latéraux), noir, blanc, titane ou couleur de la planche.
- **Téléphone en main (3D)** : le pilote le sort de sa poche avant droite (0,35 s), le tient devant la poitrine (bras droit en IK), baisse la tête vers l'écran et relève les yeux vers la route de temps en temps à vitesse ou en pilote automatique ; une chute le range aussitôt. Une nouvelle notification fait clignoter la LED (3 fois). La nuit, l'écran éclaire le visage. Les autres joueurs voient votre téléphone (drapeau `ph` du multijoueur).
- **1re personne** (C) : le téléphone est tenu devant les yeux, la caméra vise son écran et **l'interface du téléphone s'affiche directement sur l'écran du téléphone 3D** (ordinateur et tablette ; plein écran sur téléphone pour rester lisible). Réglages : « Téléphone en main », « Baisser la tête en 1re personne ».
- **Modèle 3D** : `src/game/engine/PhoneModel.ts`. Le téléphone du rendu (dos mat, module photo vertical à deux objectifs, ≡ cyan lumineux, « TENZA ») est construit par le jeu tant que le modèle du designer n'est pas converti ; mêmes pièces, ancres (`ANC_Prise`, `ANC_Ecran`, `ANC_Pouce`, `ANC_Poche`) et noms de matériaux (`Cadre_Metal`, `Emissif_Lisere`, `Emissif_Notif`, `Ecran`…). LOD0 ≤ 2 500 triangles (téléphone du joueur dès la qualité moyenne), LOD1 ≤ 150 (qualité légère / mobile, autres joueurs ; LOD0 à moins de 4 m en haute / ultra). Coque : accessoire « Coque TENZA pour téléphone » ; la dragonne reste cachée.
- **Intégrer `tenza_phone.glb`** (sortie de `phone.py` dans Blender) : `node scripts/phone-asset.mjs chemin/vers/tenza_phone.glb` écrit `src/assets/models/phoneModel.ts` (sans outil à installer) : garde noms, extras (`kind`, `id`, `rot_x/y/z`) et ancres, ne garde les UV que sur `PHONE_Ecran` / `PHONE_LOD1_Ecran`, refuse Draco / meshopt / KTX2 et vérifie ancres, budgets de triangles et UV de l'écran. Le jeu le lit ensuite tout seul (repli : le téléphone construit par le jeu).
- Tests : `scripts/test-phone.ts` (réglages, horloge, recherche, pose, 1re personne, LOD, LED, convertisseur et lecture du .glb sur un petit téléphone construit dans le test).

## Codes (app du téléphone)

L'app **Codes** du téléphone permet d'entrer un code pour gagner une récompense. Majuscules, accents et espaces ne comptent pas (« noël », « NOEL », « New Year » marchent). Chaque code ne marche **qu'une fois par compte** (gardé dans la sauvegarde, donc aussi en ligne). **Tous les codes expirent le 11 janvier 2027** (ils marchent jusqu'au 11 janvier à 23 h 59, heure de l'appareil).

| Code | Récompense | Quand |
|---|---|---|
| `NOËL` | le **TENZA NOËL 2026** gratuit, ajouté au garage | à partir de la semaine de Noël (lundi 21 décembre 2026) jusqu'au 11 janvier 2027 ; si le joueur l'a déjà, le code n'est pas consommé |
| `NEW-YEAR` | le prix de **tout ce qui est achetable** dans le jeu (planches, chargeurs, accessoires, atelier, klaxons, tenues, personnalisation), taxes comprises, arrondi à la dizaine de milliers au-dessus : aujourd'hui **270 000 $** (219 968 $ hors taxes) ; le montant suit les prix si des objets sont ajoutés | jusqu'au 11 janvier 2027 |

Ajouter un code : `src/systems/Codes.ts` (testé par `scripts/test-codes.ts`).

## Pack Supporter TENZA (paiement unique)

Un pack pour soutenir le jeu : **4,99 $ CAD, paiement unique**, contenu exact affiché avant l'achat (pas de boîte à butin). Il contient :

- la **planche exclusive TENZA ÉCLAT** (id 20) : 315 km/h, 600 km d'autonomie, accélération et maniabilité 10/10, sauts × 3,5, Autopilot Pro inclus, aucune assurance obligatoire. Elle n'est ni en vente, ni revendable, ni offrable, et elle est reprise si le pack est remboursé. Modèle du créateur (Blender) en deux fichiers : `public/models/tenza-eclat-supporter.glb` (88 028 triangles) et `tenza-eclat-supporter-leger.glb` (14 958 triangles, export de `TENZA_Eclat_Leger.blend`), pris par les qualités légères (« mobile » et « léger ») où ses pièces fixes sont réunies par matériau (`PremiumBoardModel.ts`) ;
- le **skin « Néon Supporter »** : coque noire, motif et logo TENZA néon cyan (sur toutes les planches, premium et Hoverboard-X comprises ; seule la TENZA Noël garde son look). Cosmétique, comme la visière, la traînée et le badge ;
- la **visière TENZA Supporter** (modèle 3D du créateur, reflet animé) ;
- la **traînée lumineuse Supporter** derrière la planche (cyan puis vert, plus visible avec la vitesse ; coupée en qualité « mobile ») ;
- le **badge « SUPPORTER »** sur le profil (app Profil, à côté du nom en haut de l'écran, fenêtre Statistiques) et **en ligne** (au-dessus du joueur, liste des joueurs, messages), que l'on peut **afficher ou masquer** (app Profil, ou la carte du pack) ;
- un **crédit de 10 000 $** à dépenser **seulement en personnalisation** (donné une seule fois, payé avant l'argent du joueur, hors valeur de revente).

Chaque objet reste débloqué pour toujours et peut être équipé ou retiré : Garage (planche), Personnalisation (skin, traînée), Accessoires (visière), Profil (badge). Sans le pack, ces objets sont visibles avec un cadenas « Pack Supporter ».

**Acheter** : boutique › onglet **Supporter** › « Acheter le Pack Supporter » ouvre la page de paiement (Stripe). Après le paiement, la page `/supporter/merci` du serveur affiche le **code** (TENZA-XXXX-XXXX-XXXX). **Activer** : « J'ai déjà un code » (boutique) ou l'app **Codes**, avec un **compte en ligne** : le pack est lié au compte.

**Serveur** (variables d'environnement de Render, jamais dans le code ni dans GitHub) : `DATABASE_URL`, `SUPPORTER_CODE_SECRET`, `SUPPORTER_PACK_PAYMENT_URL` (le lien de paiement), `STRIPE_SECRET_KEY` (vérifier le paiement). Dans Stripe, la redirection après paiement : `https://tenza-hover.onrender.com/supporter/merci?session_id={CHECKOUT_SESSION_ID}`. Les codes sont gardés seulement sous forme d'empreinte, à usage unique, avec des limites d'essais ; un administrateur peut aussi en créer sur la page `/admin`.

Code : `server/supporter.ts`, `src/data/supporter.ts`, `src/systems/Supporter.ts`, `src/systems/useSupporter.ts`, `src/components/SupporterPack.tsx`, `src/game/engine/SupporterTrail.ts`, textes `src/utils/i18n_supporter.ts` ; tests `scripts/test-supporter.ts` (serveur) et `scripts/test-supporter-game.ts` (jeu).

## Le Loop : le centre de Chicago (2.60)

Les 8 × 8 pâtés du milieu de la ville sont ceux du Loop, de Wacker Drive à Michigan Avenue et à Van Buren Street :
vrais bâtiments (environ quatre fois plus petits au sol, deux fois moins hauts) et vrais noms de rues. Les stores, bornes, stations, parcs,
l'hôpital et la police du jeu gardent leur place. `src/data/loopBoxes.ts` est fabriqué par `scripts/chicago/loop.py`.

Données : © les contributeurs d'OpenStreetMap et Overture Maps Foundation, sous licence
[ODbL](https://www.openstreetmap.org/copyright) (`src/data/loopBoxes.ts` est lui aussi sous ODbL) ; une partie des hauteurs vient de l'USGS (domaine public).

Neige et eau : adaptées de [wobble-fx](https://github.com/dxu/wobble-fx) (MIT, © 2026 dxu, `docs/licences/wobble-fx.txt`).
Elles sont dessinées en qualité Élevée et Ultra (une petite part en Standard, rien en Mobile et Léger) :
`src/systems/snowRide.ts`, `src/systems/waterSurface.ts`, `src/game/engine/GroundPhysics.ts`.

## Autoroute : une voie lente, une voie rapide

- **Voie de droite : de 6 à 110 km/h. Voie de gauche : de 110 à 220 km/h.** Les panneaux le disent (110 sur le bord droit, 220 sur le terre-plein central), et le tableau de bord affiche la limite de la voie où l'on est, plus un panneau bleu « 110 » (vitesse minimale) dans la voie de gauche, qui clignote si l'on y roule trop lentement.
- **PNJ** : les voitures calmes ou normales roulent à droite (60 à 108 km/h), les pressées à gauche (112 à 200 km/h) ; les PNJ en hoverboard aussi (à gauche seulement si leur planche dépasse 110 km/h ; ceux qui arrivent par la bretelle restent à droite, et seuls ceux de droite prennent les sorties).
- **Autopilote** : il respecte la voie choisie (Z / X) : au plus 110 à droite (+30 % avec l'option Advanced au-delà des panneaux), et au moins 110 à gauche si la planche le peut.
- Code : `HW_FAST_LIMIT` / `outerMinSpeed` dans `src/data/highway.ts`, `minSpeedAt` dans `src/data/speedLimits.ts`, `laneForCruise` dans `src/game/engine/NpcSpeeds.ts` (testés par `scripts/test-traffic.ts`).

## Échangeurs « Retour ville » au km 10 de l'A1 et de l'A1 Nord (dans les deux sens)

- **Où** : au **km 10** de l'A1 (pont exactement au km 10), dans le sens vers Les Érables. L'Aire de la Plaine, qui était au km 10, est passée au **km 11** (à 11,3 km, pour laisser la place aux deux boucles ; bornes `STATION-HW-11A/B`).
- **Annonce** : portiques bleus « A1 → SORTIE · RETOUR VILLE » à 1 000 m et 500 m, panneau « ↗ RETOUR VILLE » au début de la sortie, flèches au sol sur la voie de décélération.
- **Tracé** : voie de décélération (marquages, glissière), rampe douce (pente ≤ 3,5 %), **grande boucle de 270°** (rayon 55 m, 60 km/h, glissières des deux côtés, lampadaires), **pont au-dessus de l'A1** (≈ 7 m, piles et culées), descente en courbe douce, **voie d'accélération** de 150 m qui rejoint l'A1 vers le centre-ville (panneau « A1 · CENTRE-VILLE »). Panneaux solaires et arbres dans la boucle.
- **Collisions** : glissières, piles et culées du pont ; on roule sur le tablier ou dessous, selon la hauteur.
- **GPS / autopilote** : l'itinéraire passe par l'échangeur quand on fait demi-tour vers la ville après le km 10 (et le suivi de voie J le suit). **Carte** NaviCity : la boucle est tracée, avec l'étiquette « ↻ Retour ville · km 10 ».
- **PNJ** : environ une voiture sur quatre de la voie de droite (celles qui n'ont pas de trajet à elles) fait demi-tour par l'échangeur, sans s'arrêter ni rouler à contresens, et passe sur le pont (pas dessous).
- **Le même au km 10 de l'A1 Nord** : dans le sens vers le quartier des Cèdres (chaussée B), sortie à droite, boucle, pont au-dessus de l'A1 Nord et retour sur la chaussée vers la ville. Mêmes portiques (« A1 NORD → SORTIE · RETOUR VILLE »), limites, glissières, carte (« ↻ Retour ville · A1 Nord km 10 »), GPS / autopilote et PNJ.
- **Et dans l'autre sens** (une boucle par sens sur chaque autoroute, le même échangeur retourné, son pont 180 m plus loin) :
  - **A1, vers la ville → retour vers Les Érables** : sortie à droite de la chaussée B (portiques « A1 → SORTIE · RETOUR LES ÉRABLES » à 1 500 m et 300 m, placés autour de l'Aire de la Plaine), boucle, pont, retour sur la chaussée A (panneau « A1 · LES ÉRABLES »). Carte : « ↻ Retour Les Érables · km 10 ».
  - **A1 Nord, vers la ville → retour vers le quartier des Cèdres** : sortie à droite de la chaussée A (portiques « A1 NORD → SORTIE · RETOUR CÈDRES » à 1 000 m et 500 m), boucle, pont, retour sur la chaussée B (panneau « A1 NORD · QUARTIER DES CÈDRES »). Carte : « ↻ Retour Cèdres · A1 Nord km 10 ». Le portique « CENTRE-VILLE » qui était sur sa bretelle est passé juste après les boucles (km 8,9).
  - Les deux boucles d'une même autoroute restent à plus de 50 m l'une de l'autre ; GPS / autopilote, PNJ, limites (60), glissières et carte les prennent comme les premières.
- **Boucles bien rondes partout** : la boucle est tracée comme un vrai cercle (rayon 55 m), même dans la grande courbe de l'A1 Nord.
- Code : `UTURNS` (les quatre échangeurs ; `UT` / `UT_OUT` / `UT_BACK` / `UT_PATH` = celui de l'A1 vers la ville ; `UT.pair` = l'écart entre les deux ponts) dans `src/data/highway.ts`, `uTurn(u)` dans `src/game/world/HighwayBuilder.ts`, liens `UT` / `UTN` / `UTE` / `UTC` dans `src/game/engine/OuterNet.ts`, `spawnIntoUTurn` dans `src/game/engine/TrafficSystem.ts` ; tests dans `scripts/test-highway.ts`, `scripts/test-planner.ts`, `scripts/test-npc.ts`.

## Trajets entre Les Érables et la ville

Les voitures font de vrais trajets entre les deux : **40 % des voitures des Érables partent en ville** (elles prennent la route qui monte, la chaussée vers la ville, et sortent toujours à l'échangeur pour entrer en ville par la boucle et le pont) ; **60 % des voitures qui quittent la ville par l'autoroute rentrent chez elles aux Érables** (au bout de l'autoroute, la route qui descend, puis leur rue, jusqu'à leur maison où elles disparaissent dans le garage, sans éclair). Les itinéraires sont calculés sur le réseau des routes (`nextHop`, `cityEntry`, `erablesHomes` dans `src/game/engine/TrafficSystem.ts`, testés par `scripts/test-traffic.ts`).

## Collisions des PNJ, chutes et commentaires

- **Collisions** : un PNJ percuté par un joueur, ou par un autre PNJ, vacille (petit choc) ou tombe (à partir d'environ 1,2 m/s face à un joueur, 2,2 m/s entre PNJ). Les passants s'écartent les uns des autres ; seuls les distraits (environ une rencontre sur cinq) se cognent. Code : `knock`, `collidePlayer`, `collideOthers`, `collideNpcs` dans `src/game/engine/PedestrianSystem.ts`.
- **Décor et véhicules** : les PNJ (à pied, à vélo, en hoverboard) contournent les arbres, poteaux, bancs et murs qu'ils voient ; environ un objet sur huit n'est pas vu : ils se cognent (vacillent, ou tombent s'ils vont vite). Ils se cognent aussi aux voitures. Code : `collideThings` dans `PedestrianSystem.ts`.
- **Klaxon derrière une planche** : le PNJ devant (18 m en ville, 32 m sur l'autoroute) roule 8 km/h plus vite pendant 4 s puis ralentit un moment, ou change de voie si celle d'à côté est libre et revient ensuite. Code : `honkedAt`, `hurried`, `changeLane`, `shiftLane`.
- **Collisions sur un appareil lent** : ce qui bouge (voitures, passants, joueurs) est vérifié à chaque petit pas de la planche (moins de 0,9 m), jamais sauté par une image lente. À pied, les voitures sont solides aussi.
- **Corps et visages** : sculptés par le code (`src/game/engine/PeopleShapes.ts`), visage et vêtements peints par le shader (`PeopleModels.ts` : yeux qui clignent, barbe, sept genres de vêtements), une version légère au loin.
- **Chute** : tout le corps bascule d'un bloc sous son poids (en avant, en arrière ou sur le côté selon le choc), rebondit un peu, glisse, puis se relève en passant à genoux ; la même pour le joueur et les PNJ. Code : `src/game/engine/FallMotion.ts`. En monde partagé, le sens de la chute n'est pas transmis : chez les autres joueurs, les PNJ tombent en avant.
- **Prénoms** : le corps, les cheveux et le prénom d'un PNJ vont ensemble (`nameOf`, `bodyOf` dans `NpcBrain.ts`).
- **Commentaires** : téléphone › *Commentaires* (ou le menu pause) : sujet, étoiles, texte (1000 caractères au plus). Les administrateurs les lisent, les marquent comme lus ou les suppriment sur `/admin` et dans l'app *Admin*. Gardés avec les comptes (`DATABASE_URL`, sinon `./data`), 5000 au plus ; 5 envois par 10 minutes et par adresse ; seuls le texte, le sujet, la note, le nom affiché, la version, la langue et la date sont enregistrés. Code : `server/comments.ts`, tests `scripts/test-comments.ts`.

## Neige au sol, Érables, PNJ et musique sauvegardée

- **Neige au sol** : quand il neige, la neige s'accumule peu à peu sur le sol et les routes (ville, trottoirs, parcs, autoroute et ses abords, Les Érables, pied de la montagne), en couche blanche un peu irrégulière, plus mince sur les routes (la circulation la tasse), puis fond lentement après. Elle **réduit l'adhérence** jusqu'à 45 % quand tout est couvert (les planches qui flottent bas la sentent davantage). Code : `src/game/engine/SnowLayer.ts`, `groundGrip` dans `src/systems/Grime.ts`.
- **Les Érables** : les voitures garées devant les maisons sont les mêmes modèles qu'en ville (dessinées par le trafic), et les habitants ont, comme les PNJ de la ville, leur nom et ce qu'ils font au-dessus de la tête (« se balade », « arrose son jardin », « joue au parc »).
- **PNJ en hoverboard** : ils peuvent avoir **toutes les planches du jeu** (de la Tenza Début aux Godmode et à l'Hyperion, VOLT-X, RIDE-X, HOVERBOARD-X), **sauf NOËL 2026 et NEW YEAR 2027** (réservées au joueur) et l'e-skate (ce n'est pas un hoverboard) ; les planches simples sont les plus courantes, les plus chères plus rares mais toutes se voient ; les 6 plus proches du joueur (à moins de 55 m) sont dessinés avec le **vrai modèle** de leur planche, les autres avec la planche simple (pour rester fluide).
- **Musique dans la sauvegarde** : le lecteur de musique garde dans la sauvegarde (donc aussi en ligne) son volume, le muet, la répétition, l'aléatoire, le morceau choisi et sa position, les favoris et les morceaux de la bande-son retirés. Les fichiers importés restent sur l'appareil (trop lourds pour la sauvegarde).

## Blizzard, neige profonde et déneigeuses

- **Météo Blizzard** (nouvelle, après Neige dans le bouton météo ; FR « Blizzard », EN « Blizzard », ES « Ventisca ») : neige forte poussée par le vent en rafales, mur blanc à quelques dizaines de mètres, vent qui hurle. Les jours de neige (J3, J6, J9…), environ 3 chutes de neige sur 10 sont un blizzard, et la neige peut tourner au blizzard. **Un blizzard dure toute une journée** : 24 h de jeu à partir de son début (20 min de jeu avec le jour et la nuit qui défilent, 24 h réelles en « Heure en direct » ; l'heure arrêtée l'arrête aussi), sans s'arrêter à l'aube ni aux changements de météo ; ensuite le ciel se dégage (ou il neige si c'est encore un jour de neige). On peut toujours changer la météo à la main. Son début est gardé dans la sauvegarde (`blizzardSince`) ; partagé en multijoueur.
- **Neige profonde** : quand il neige longtemps sur un sol déjà blanc, la neige s'accumule en profondeur (environ 4 min pour le maximum, 1 min 40 en blizzard) puis fond en ~10 min. Sur les routes non dégagées, elle **ralentit toutes les voitures** (jusqu'à −72 % : **bouchons**) et coûte beaucoup d'adhérence (jusqu'à −65 %).
- **Déneigeuses** (modèle `public/models/camion-deneigeur.glb`) : **3 sortent pendant un blizzard** autour du joueur, 2 après la neige tant qu'elle reste épaisse sur les routes (6 au plus en tout en multijoueur). Elles passent **partout sur les routes** : en ville, sur l'autoroute (voie de droite), sur les bretelles d'entrée et de sortie, sur la route de la montagne et dans les rues des Érables, et vont d'une route à l'autre ; elles ne s'arrêtent jamais aux aires de repos ni aux stations de lavage. Elles roulent à **60 km/h** au plus (moins là où la route est plus lente : ville, Les Érables, bretelles), **feux de détresse** (tous les feux ambre clignotent ensemble) et gyrophares allumés, ne changent jamais de voie : les PNJ les **dépassent** par l'autre voie. Leur **lame s'oriente selon la voie** : dans la voie de droite elle pousse la neige vers la droite, dans la voie de gauche vers la gauche (elle pivote doucement en changeant de voie) ; la neige projetée part du même côté. Elles **dégagent la neige des routes et des trottoirs** peu à peu (la neige qui tombe les recouvre, plus vite en blizzard) : la couche blanche s'efface et l'adhérence revient. Code : `src/game/engine/SnowPlowModel.ts`, `plows` / `snowSlow` dans `TrafficSystem.ts`, `snowDepth` / `roadClear` / `blizzardFactor` dans `Environment.ts`, tests `scripts/test-winter-music.ts`.

## Police et journal des nouveautés (2.44)

- Les voitures de police qui poursuivent se cognent aux murs, aux poteaux, aux objets et aux véhicules (bruit, étincelles), les contournent, reculent quand elles sont coincées et freinent pour les gens.
- Elles n'apparaissent et ne disparaissent que hors de vue : à 230 m ou plus, ou à 60 m ou plus si un bâtiment les cache entièrement.
- **Notre côté de la route (2.70)** : pendant une poursuite, un policier ne compte que s'il est sur la même route **et du même côté** que le joueur. De l'autre côté (l'autre sens de l'avenue, les voies d'en face de l'autoroute), il ne le poursuit pas : les étoiles clignotent, le HUD dit « Police de l'autre côté » et elles finissent par s'éteindre. Dès qu'une voiture de police revient sur notre voie, elle nous a retrouvés et la poursuite repart de zéro (« La police vous a retrouvé »). Pareil pour la patrouille qui revient plus tard. Hors des routes (parc, place), il n'y a pas de côté : elle voit comme avant. Code : `src/data/roadSide.ts`.
- Pour cela, les voitures de police font un vrai demi-tour sur la route, freinent avant les virages et ne traversent jamais le terre-plein de l'autoroute ; devant le joueur sur l'autoroute, elles le laissent passer par l'autre voie puis le suivent.
- Feu rouge grillé devant un policier : une étoile et une poursuite (150 $ de plus à l'amende si on est arrêté). Pas à l'orange, ni sous autopilote, ni si la police vous poursuit déjà. Code : `src/game/engine/PoliceSystem.ts`, testé par `scripts/test-police.ts`.
- Fenêtre « Nouveautés » : une fois après chaque mise à jour, et dans le menu pause. Les textes sont dans `src/data/changelog.ts` ; `CHANGELOG.md` est écrit par `npx tsx scripts/changelog.ts`.

## Effet de vitesse animé (2.36)

- **Lignes de vitesse** façon anime dès 50 km/h, à fond vers 210 km/h, plus fortes avec l'Overdrive ; blanches, encre, et à la couleur du palier. Elles partent du point vers lequel on roule (`src/game/engine/SpeedLines.ts`) ; 44 à 190 lignes selon la qualité, rien de dessiné en dessous de 50 km/h.
- **Paliers** 100, 150, 200, 250, 300 km/h (60 à 180 mph) : onde, bannière, coup de champ de vision et notes qui montent. **Voitures frôlées** à moins de 1,1 m sans les toucher : « Frôlé ! ×2, ×3… ». **Nouveau record** de vitesse. Rien ne rapporte d'argent. Règles : `src/systems/SpeedRush.ts`, test : `scripts/test-speed.ts`.
- **Réglage** : Pause › Graphismes › « Effet de vitesse animé » ; éteint d'office si l'appareil demande moins d'animations. Les lignes défilent, l'écran ne clignote pas.
- **Sources des sons**, en **CC0 1.0** sur Freesound : coup grave [755054](https://freesound.org/people/AudioPapkin/sounds/755054/) (AudioPapkin) ; souffles [877978](https://freesound.org/people/Qvantor/sounds/877978/) (Qvantor) et [536017](https://freesound.org/people/BaDoink/sounds/536017/) (BaDoink). Coupés et mélangés ; les notes sont calculées dans `src/utils/audio.ts`.

## Météo dynamique (2.31)

- **Qualités standard, haute et ultra** : averses et rafales qui montent et retombent, pluie penchée par le vent, ronds dans l'eau, flaques sur les routes, ciel d'orage gris, éclairs dessinés, blizzard dont le mur se rapproche avec les rafales. Les quantités sont par qualité dans `src/game/engine/quality.ts` ; mobile et léger gardent une météo simple.
- **Sons enregistrés** (`src/assets/sounds/weather-*.mp3`, `thunder-*.mp3`) : pluie, pluie sur la visière, vent, blizzard, tonnerre proche et lointain. Lus seulement quand il le faut ; le tonnerre arrive après l'éclair (343 m/s) ; tout est étouffé à l'intérieur. Jamais deux éclairs à moins de 5 s.
- **Sources des sons** (2.32), toutes en **CC0 1.0** (domaine public, usage commercial permis), sur Freesound : pluie [234317](https://freesound.org/people/nick121087/sounds/234317/) (nick121087) ; visière [663947](https://freesound.org/people/deadrobotmusic/sounds/663947/) (deadrobotmusic) ; vent [876000](https://freesound.org/people/SignatureSoundsOrg/sounds/876000/) (SignatureSoundsOrg) ; blizzard [505999](https://freesound.org/people/DBlover/sounds/505999/) (DBlover, ses sources sont aussi en CC0) ; tonnerre proche [534023](https://freesound.org/people/Fission9/sounds/534023/) et [505113](https://freesound.org/people/Fission9/sounds/505113/) (Fission9, coupé avant le cri d'oiseau) ; tonnerre lointain [570334](https://freesound.org/people/freemanwalking/sounds/570334/) (freemanwalking). Extraits, mis en boucle et ajustés en volume.
- **Neige en texture** sur les véhicules (elle s'accumule pendant qu'il neige, tient moins en roulant vite, puis fond) et sur les toits : `src/game/engine/SnowLayer.ts`.
- **Route glissante sous la forte pluie** (2.32) : quand l'averse est forte, l'eau reste sur la route en ~30 s et l'adhérence baisse (jusqu'à −36 % en allant vite, comme l'aquaplanage), puis l'eau s'écoule en ~90 s ; une petite pluie mouille seulement. Virages, accélération et freinage en dépendent, et les accessoires de pluie aident.
- **Gadoue** (2.32) : la pluie détrempe la neige au sol en gadoue grise et trouée, plus glissante que la neige sèche (jusqu'à −60 %), qui freine un peu et fond plus de deux fois plus vite ; elle lave aussi la neige des voitures, et le trafic ralentit. Règles dans `src/systems/Grime.ts`, affichage « Adhérence 56 % · gadoue ».
- **Carrefours** : une voiture n'entre que si sa sortie et son chemin sont libres ; deux voitures face à face se départagent. Test : `scripts/test-junctions.ts`.
- **Borne à la maison** : dans le garage, à côté de l'établi ; 22 ou 150 kW, au tarif habituel, seulement pour le propriétaire (`HOME_CHARGER` dans `src/data/curbChargers.ts`).

## Centre de déneigement (garage des déneigeuses)

Un îlot de la ville lui est réservé, au nord-est (x 450, z −450 ; sur la carte « 🚚 Centre de déneigement ») : la cour en béton avec trois places marquées, le garage au fond (trois portes, l'enseigne lumineuse « CENTRE DE DÉNEIGEMENT »), le dôme à sel et un tas de neige. **Les déneigeuses qui ne sont pas sur les routes attendent dans la cour** (feux éteints) : elles en partent pendant un blizzard, et **leur travail fini** (plus de neige épaisse sur les routes), **elles y rentrent** : en ville par le plus court chemin dans les rues, jusqu'à la rue au sud du garage, roulant vers l'ouest, où elles entrent par le portail ; depuis l'autoroute, Les Érables ou la montagne, elles reviennent d'abord en ville. Code : `src/data/plowDepot.ts`, `src/game/world/PlowDepotBuilder.ts`, `depotTurn` dans `TrafficSystem.ts`, test dans `scripts/test-npc.ts`.

## TENZA E-SKATE : taille longboard

Le plateau de l'e-skate est agrandi à la taille d'un **longboard** : 1,42 m de long (56 po, au lieu de 1,16 m) et 33 cm de large, empattement plus long ; les détails (bandes LED, bouton, batterie, logo) suivent. Code : `src/game/engine/ESkateModel.ts`.

### Virages de l'e-skate

Dans un virage, le **plateau penche** vers l'intérieur (jusqu'à environ 15°, plus fort quand on va vite et qu'on tourne serré) et les **trucks braquent** comme sur un vrai skate : l'avant vers l'intérieur du virage, l'arrière vers l'extérieur. Le mouvement est lissé, et le plateau revient à plat en ligne droite. Code : `ESkateModel.ts` (`DECK_LEAN`, `TRUCK_STEER`).

### Rappeler l'e-skate

Avec l'e-skate équipé, les textes parlent du **skate** : « Monter sur le skate », « Rappeler le skate », « Le skate arrive… », les notifications (« Skate rappelé : il roule jusqu'à vous… », « Skate arrivé ») et l'app TENZA (« Appeler le skate »). Rappelé (app TENZA), il ne vole pas : il **roule au sol** jusque devant le joueur (environ 32 km/h, il accélère puis freine, roues qui tournent, bip BOARD READY au départ). Arrivant de derrière, il contourne le joueur par le côté, puis se met dans son sens. Si la route est bloquée ou s'il est à plus de 60 m, il apparaît sur un point dégagé à 15 m et roule de là. Code : `rollSkate` et `updateSummon` dans `GameEngine.ts`.

## Télécommande et planches sorties

Dans l'app TENZA du téléphone, **Accueil › Télécommande** pilote une planche à distance, à pied : on **maintient les flèches** (Avancer, Reculer, Gauche, Droite) et la planche roule doucement (9 km/h en avant, 4 km/h en arrière), jusqu'à **80 m** du joueur. Elle s'arrête net contre un mur, avant le joueur et avant les autres planches (vues du dessus comme une capsule de 2,3 m de long). Un radar vu du dessus montre le joueur au centre et les planches autour. On peut piloter sa planche équipée (garée, déverrouillée, avec de la batterie) ou une planche sortie. Le jeu ne se met pas en pause sur cet écran.

**Planches sorties** : en plus de la planche équipée, on peut faire apparaître **jusqu'à 3 autres planches** qu'on possède, posées à côté du joueur (sur un endroit dégagé, au même niveau). On s'approche de l'une d'elles et on appuie sur **E** (« Monter sur … ») : elle devient la planche équipée (avec sa batterie et ses pièces), et l'ancienne reste là où elle était garée. « Ranger » la renvoie au garage (elle quitte le monde). **Avec le Pack Supporter**, la limite de 3 saute : on peut faire apparaître **toutes ses planches**, une par une ou d'un coup avec « Tout faire apparaître » (rangées côte à côte autour du joueur, autant qu'il y a de place) ; si le pack est retiré, les 3 premières restent sorties et les autres rentrent au garage. Les planches sorties et leur place sont gardées dans la sauvegarde ; une planche vendue ou équipée depuis le garage n'est plus sortie, et elle n'est plus sur le râtelier de la maison tant qu'elle est sortie. Pas pendant un essai en magasin. Code : `systems/BoardsOut.ts` (règles), `game/engine/OutBoards.ts` (affichage, pas de la télécommande), `components/phone/tenza/RemoteScreen.tsx` (écran), test `scripts/test-remote.ts`.

## Lévitation selon la vitesse

Toutes les planches qui lévitent (celle du joueur, celles des PNJ en ville et sur la route du Mont Givré) **lévitent bas à basse vitesse**, puis **montent progressivement** en prenant de la vitesse : environ **la moitié** de leur hauteur de lévitation (fiche de la boutique) à l'arrêt et au pas, et jusqu'à **1,3 fois** cette hauteur à leur vitesse de pointe (dès 100 km/h pour les planches plus rapides). Elles redescendent en ralentissant. Exemple : une planche de 60 cm lévite à ~30 cm à l'arrêt et à ~78 cm à fond. Les planches à roues (RIDE-X, e-skate, Nouvel An) et une planche sous 15 % qui frotte la route ne changent pas ; une planche garée garde sa hauteur habituelle. Code : `src/game/engine/hoverLift.ts` (`HOVER_LOW`, `HOVER_HIGH`, `HOVER_FULL_KMH`), testé dans `scripts/test-rules.ts`.

**Au-dessus du sol** : une planche qui lévite à **22 cm ou plus** (fiche de la boutique) ne touche ni la glace, ni la neige, ni l'eau : elle garde toute son adhérence, son accélération, sa vitesse et son freinage. Plus bas, elle les perd peu à peu ; à 8 cm et sur roues, elle les perd autant que possible. Une planche dont la lévitation est abîmée flotte plus bas : elle peut glisser de nouveau.

## Nouveau personnage TENZA

Le pilote (le joueur, les autres joueurs et l'aperçu de la boutique) est le **personnage TENZA du créateur** (`perso_01_modele.py` sous Blender) : veste technique noire à **liserés néon cyan**, t-shirt noir sous le **plastron blanc au logo TENZA vert**, **visière cyan**, cheveux courts, pantalon cargo gris foncé avec sangles, poches et **genouillères**, gants mitaines avec bracelet, **baskets blanches à semelles lumineuses** cyan ; 1,80 m. Le modèle du créateur étant très mince, le jeu lui donne une **carrure humaine** : chaque partie est épaissie autour de son os (torse ×1,22 en largeur et ×1,18 en épaisseur, bras ×1,25 / ×1,2, cuisses ×1,22, mollets ×1,2 ; mains ×1,06 et baskets ×1,08 seulement), épaules et hanches élargies d'autant (les bras et les jambes suivent) ; la taille (1,80 m) et la tête ne changent pas (`BODY_X`, `BODY_Z`, `THICK` dans `PilotModel.ts`). Il n'est plus découpé en morceaux rigides : **une seule peau sur 12 os** (torse, tête, bras, avant-bras, cuisses, tibias, pieds) porte les poids du créateur (ses 51 os regroupés sur ceux du jeu), si bien que la veste et le pantalon **se plient** aux épaules, aux coudes, aux hanches et aux genoux ; les lèvres et la bouche sont dessinées sur le visage comme dans le modèle. Les postures (planche de profil, RIDE-X de face, marche, téléphone, chute) sont les mêmes, recalées sur ses articulations ; casque, lunettes, sac à dos et wingsuit sont mis à sa taille ; sous un casque, les cheveux sont cachés. **Couleurs par défaut** (boutique › Personnage) : celles du personnage (peau #8a5a3b, veste noire, t-shirt noir, pantalon gris foncé, baskets blanches, néon cyan) ; les anciennes couleurs par défaut ne sont plus proposées, et les sauvegardes qui les avaient prennent les nouvelles (les couleurs choisies ou achetées restent). Le modèle est embarqué dans le code (24 058 triangles, 17 matériaux, ~290 Ko) : export `scripts/pilot-export.py` (Blender, ajoute les 12 os), puis `node scripts/pilot-asset.mjs tenza_perso.glb`. Code : `src/game/engine/PilotModel.ts`, couleurs `src/data/character.ts`, tests `scripts/test-rules.ts`.

## Accessoire n°1 : la visière (3 raretés)

Nouvelle catégorie d'accessoire **Visière** (boutique › Accessoires, magasin TENZA et app TENZA du téléphone), en **trois raretés** affichées sur la fiche :

| Rareté | Nom | Prix | Look | Effet |
|---|---|---|---|---|
| Commun | **Visière TENZA Core** | 750 TC | verre miroir cyan, monture en plastique mat, charnières acier, LED cyan douces | pluie −25 % |
| Rare | **Visière TENZA Pulse** | 2 500 TC | carbone, argent brossé, LED cyan vives, LED de statut verte, **HUD** vitesse et batterie sur le verre | pluie −40 %, virages +8 % |
| Légendaire | **Visière TENZA Aurora** | 9 900 TC | verre irisé cyan / violet / or, or brossé, **LED arc-en-ciel qui défilent**, HUD doré et **balayage holographique animé** | pluie −60 %, virages +12 % |

« Pluie » réduit la perte d'adhérence sous la pluie. On ne porte **qu'une visière à la fois** (en choisir une autre remplace la première) ; elle se porte avec le casque, le bouclier Quantum et les autres accessoires. La visière est fixée sur la **tête** du personnage (elle suit ses mouvements) et recouvre entièrement sa visière cyan, qui reste inchangée dessous ; avec un casque, la bande du casque est cachée pour ne pas la traverser. Au magasin, les trois sont exposées sur un présentoir (verre de la couleur de leur rareté). Les modèles sont ceux du créateur (`Visiere_3_Raretes.blend`, 2 064 / 2 180 / 2 418 triangles, textures en WebP dans chaque fichier, 95 à 155 Ko) : `public/models/visiere-commun.glb`, `visiere-rare.glb`, `visiere-legendaire.glb` (avec l'animation `Visiere_Scan_Holo`), exportés par `scripts/visiere-export.py`, et téléchargés pour jouer hors ligne. Code : `src/game/engine/VisorModel.ts`, `src/data/accessories.ts` (ids 8, 9, 10), tests `scripts/test-rules.ts`.

**HUD en direct** (Pulse et Aurora) : l'affichage du verre montre la **vraie vitesse** (km/h, jusqu'à 3 chiffres), la **batterie** de la planche (en % et sur 4 barres) et une jauge de 16 cases (part de la vitesse max ; arc-en-ciel sur l'Aurora), redessinés à l'identique du HUD du créateur (chiffres en points, couleurs cyan ou or) seulement quand une valeur change. À pied : 0 km/h. Code : `src/game/engine/VisorHud.ts`.

## Accessoire n°2 : les gants sans doigts (3 raretés)

Nouvelle catégorie d'accessoire **Gants** (boutique › Accessoires, magasin TENZA et app TENZA du téléphone), en **trois raretés** :

| Rareté | Nom | Prix | Look | Effet |
|---|---|---|---|---|
| Commun | **Gants TENZA Grip** | 650 TC | néoprène, coutures grises, grip en picots, plaque en plastique mat, coussinets en caoutchouc, un filet néon doux sur la sangle | équilibre +10 % |
| Rare | **Gants TENZA Pulse** | 2 200 TC | coutures cyan, plaque carbone cerclée de néon avec le triangle TENZA vert, renforts en titane brossé avec LED, LED de statut verte | équilibre +18 %, relevé après chute −15 % |
| Légendaire | **Gants TENZA Aurora** | 8 900 TC | coutures or, panneau et renforts en or brossé, **néons arc-en-ciel qui défilent**, cristal TENZA, **onde d'énergie animée** toutes les 2 s | équilibre +25 %, relevé après chute −30 % |

On ne porte **qu'une paire à la fois** ; ils se portent avec la visière, le casque et les autres accessoires. Les gants sont **skinnés sur le squelette du personnage** : exportés sur les 12 os du jeu comme lui (`scripts/gants-export.py` regroupe les 51 os du créateur), ils sont épaissis exactement comme sa main (sa carrure), puis rattachés à ses os : ils suivent les bras, les mains et toutes les postures (planche, marche, téléphone, chute) par-dessus ses propres gants, qui restent dessous. En vue à la première personne, la main qui tient le téléphone les porte aussi. Les néons (force 6 à 9 dans Blender, pour son halo) sont ramenés à 1,4 : sans halo dans le jeu, ils devenaient blancs ; ils gardent ainsi leur couleur. Au magasin, chaque paire est exposée sur un socle (plaque de la couleur de sa rareté) ; le mur d'accessoires passe à cinq par étagère. Les modèles sont ceux du créateur (`Gants_3_Raretes.blend`, 1 980 / 2 540 / 2 546 triangles, textures en WebP dans chaque fichier, 260 à 340 Ko) : `public/models/gants-commun.glb`, `gants-rare.glb`, `gants-legendaire.glb` (avec l'animation `Gants_Pulse_Energie`), téléchargés pour jouer hors ligne. Code : `src/game/engine/WornModel.ts`, `fitToRider` et `PilotRig.wear` dans `PilotModel.ts`, `src/data/accessories.ts` (ids 11, 12, 13), tests `scripts/test-rules.ts`.

## Accessoire n°3 : le sac à dos (3 raretés)

Le **sac à dos TENZA** du créateur (catégorie **Sac** : boutique › Accessoires, magasin TENZA et app TENZA du téléphone), en **trois raretés** : corps souple en nylon ripstop, coque en bouclier TENZA sur la face arrière, poche basse à fermeture éclair lumineuse, poignée, une sangle de compression de chaque côté, bretelles rembourrées qui épousent les épaules et la poitrine, sangles basses sous les bras et sangle de poitrine à boucle TENZA.

| Rareté | Nom | Prix | Look | Effet |
|---|---|---|---|---|
| Commun | **Sac à dos TENZA Cargo** | 950 TC | coque blanche mate, logo noir, un seul néon doux sur la fermeture | autonomie +5 %, recharge +10 % |
| Rare | **Sac à dos TENZA Pulse** | 3 200 TC | coque carbone, contour néon cyan, triangle vert, jauge de batterie, néons sur les bretelles, boucles en titane | autonomie +10 %, recharge +20 % |
| Légendaire | **Sac à dos TENZA Aurora** | 12 500 TC | or brossé, **néons arc-en-ciel qui défilent**, cristal TENZA, **onde d'énergie** et **propulseurs à flammes animés** | autonomie +15 %, recharge +30 %, vitesse +3 % |

On ne porte **qu'un sac à la fois** (il remplace le sac World Cup 2026) ; il se porte avec la visière, les gants, le casque et les autres accessoires. Comme les gants, il est **skinné sur le squelette du personnage** : exporté sur les 12 os du jeu (`scripts/sac-export.py` regroupe les 51 os du créateur), épaissi comme sa carrure et rattaché à ses os, il suit le dos et les épaules dans toutes les postures, par-dessus la veste. Les néons sont ramenés à 1,4 (pas de halo dans le jeu). Au magasin, chaque sac est exposé debout (coque de la couleur de sa rareté) ; le mur d'accessoires passe à **six par étagère**. Les modèles sont ceux du créateur (`Sac_A_Dos_3_Raretes.blend`, 2 034 / 2 591 / 2 746 triangles, textures en WebP dans chaque fichier, 190 à 285 Ko) : `public/models/sac-a-dos-commun.glb`, `sac-a-dos-rare.glb`, `sac-a-dos-legendaire.glb` (avec l'animation `Sac_Energie_Aurora`), téléchargés pour jouer hors ligne. Code : `src/game/engine/WornModel.ts` (commun aux gants et au sac), `src/data/accessories.ts` (ids 14, 15, 16), tests `scripts/test-rules.ts`.

## Musique de Noël du menu et Nouvel An

Avec le thème de menu **Noël** (Paramètres › Interface, ou automatique du 20 novembre au 6 janvier), la musique des menus passe en **fondu enchaîné** (2,5 s) à la playlist de Noël : *Frost On The Console*, *Jingle Bells*, *December After Hours*. *Velvet December* joue **uniquement le 31 décembre et le 1er janvier** (en premier), avec le **décompte du Nouvel An** : « 🎆 2027 dans 02:14:09 » en haut de l'écran le 31, les 10 dernières secondes en grand, puis « Bonne année 2027 ! » à minuit (puis en petit le 1er janvier). Le décompte ne lit **que la date réelle de l'appareil** (31/12/2026 → 1/1/2027) : régler l'heure du jeu sur 23 h 59 dans l'Horloge, ou le jour et la nuit qui défilent, ne le déclenchent jamais. Revenir au thème classique refait un fondu vers la bande-son. Fichiers : `public/music/` (réencodés en 128 kb/s), playlist : `menuPlaylist` dans `src/data/music.ts`, fondu : `setPlaylist` dans `src/utils/menuMusic.ts`.

## App Horloge (téléphone)

- **Heure** : l'heure du jeu en grand, le jour de jeu et l'heure réelle ; au choix **Heure du jeu** (le jour et la nuit défilent, 24 h en 20 min, et on peut **régler l'heure** : HH:MM › Appliquer) ou **Heure en direct** (le jeu suit l'heure réelle de l'appareil). **Le 31 décembre 2026 et le 1er janvier 2027**, le jeu se met à l'heure réelle **dès que l'on se connecte** (pour que le décompte de minuit soit aussi celui du jeu) ; sans connexion, rien ne change.
- **Minuteur** : 1 / 5 / 10 / 30 min ou une durée au choix, avec un nom ; pause, reprise, relance, suppression ; il sonne (son, vibration, notification) même téléphone rangé.
- **Chrono** : départ, pause, tours, remise à 0 (au dixième de seconde).
- Minuteurs et chrono sont gardés sur l'appareil. Code : `src/systems/clock.ts` (testé par `scripts/test-clock.ts`), `src/components/phone/ClockApp.tsx`, `src/components/NewYearCountdown.tsx`.

## Réinstaller le jeu

Si l'application TENZA HOVER installée est supprimée, le navigateur (Chrome / Edge / Android) propose à nouveau de l'installer : le bouton **Installer le jeu** revient alors dans le menu pause et sur l'écran de démarrage (avant, il restait caché pour toujours après une première installation). Sur iPhone, le bouton reste disponible dans Safari (Partager › Sur l'écran d'accueil).

## Noms de rue sur la carte

Sur la grande carte (NaviCity), les noms de rue sont plus grands (15 px, 17 px zoomé, avenues et boulevards un peu plus gros), plus gras et plus clairs, avec un contour sombre plus épais ; ils apparaissent dès un zoom moyen. Les rues des Érables aussi (14 px). Code : `drawStreetNames` dans `src/components/map/mapRenderer.ts`.

## Assur'Hover : relevé de compte

L'onglet **Relevé & transactions** d'Assur'Hover montre toutes les transactions récentes comme une banque : le solde actuel, l'argent reçu et dépensé sur 7 jours, des filtres (Tout / Dépenses / Revenus) et une recherche, puis les lignes **groupées par jour** (« Aujourd'hui · Dimanche 6 décembre 2026 », jour de jeu, total du jour), chacune avec son **heure**, son type (achat, vente, gains de course, assurance, crédit, cadeau, code, cadeau de l'équipe, atelier, recharge), son libellé, le montant et le solde après. Une ligne ouvre son **reçu** (jour de la semaine, date, heure à la seconde, jour de jeu, solde, référence). Chaque mouvement d'argent est enregistré à un seul endroit (le `setGameState` d'App) ; les petits gains d'une course forment une seule ligne. Les 300 dernières lignes sont gardées dans la sauvegarde (et en ligne) ; les anciens prélèvements d'assurance y apparaissent aussi, et leur détail reste en dessous. L'interface d'Assur'Hover passe en police normale (plus sobre). Code : `src/systems/moneyLog.ts` (testé par `scripts/test-money-log.ts`), `src/components/StatementPanel.tsx`.

## Page Profil (téléphone)

L'app **Profil** montre : l'avatar entouré de la couleur LED de la planche, le **niveau** (XP : 10 par km, 50 par défi, 100 par planche en plus, 1 par minute de jeu) avec sa barre de progression et son rang (Débutant, Rider, Pilote, Expert, Maître, Légende), le badge **★ ADMIN** et la carte « Administrateur TENZA » (bouton vers l'app Admin) pour un compte administrateur, 9 chiffres (km, argent, planches, temps de jeu, défis, chutes, vitesse max, argent gagné, objets trouvés), le **garage** (planche utilisée, sa rareté, les autres planches), 12 **succès** avec leur progression, puis la langue, la tenue et le compte (mot de passe, appareils, transfert, déconnexion, suppression). Code : `src/systems/profile.ts` (testé par `scripts/test-profile.ts`).

## Batterie du téléphone

Le téléphone du jeu a **sa propre batterie** : pleine, elle se vide en **2 jours du jeu** (48 heures de jeu, environ 40 min de partie) ; elle ne se vide pas quand le jeu est en pause ni quand l'heure du jeu est arrêtée. Son pourcentage est dans la barre d'état du téléphone et, quand elle n'est pas pleine, à côté du bouton **Téléphone** du HUD. Avertissements à 20 %, 5 % et quand il s'éteint : téléphone vide = écran « Batterie vide », plus aucune app.

**Pour le recharger, il faut le poser sur le hoverboard** : bouton **Poser sur le hoverboard** (en haut de l'écran d'accueil du téléphone, ou sur l'écran « Batterie vide »), possible seulement sur la planche ou à côté d'elle, **et seulement quand la planche est à l'arrêt** (moins de 1 km/h) : en roulant, le bouton affiche « Arrête-toi d'abord » et ne fait rien. Le téléphone se range et se recharge (de 0 à 100 % en 2 heures de jeu, tant que la planche a de la batterie) ; ⚡ et le pourcentage s'affichent à côté du bouton Téléphone. Une fois posé, il reste sur la planche même quand elle repart. L'ouvrir le reprend (il arrête de charger). Code : `src/systems/phoneBattery.ts` (testé par `scripts/test-phone-battery.ts`).

**On voit le téléphone sur la planche** : le même téléphone 3D que dans la main (couleur du cadre, coque, fond d'écran) est couché à plat sur le deck, écran vers le haut. L'écran affiche l'heure et un badge « ⚡ 63 % » pendant la charge. Il reste visible quand on roule et quand la planche est garée. Sa place est trouvée sur le modèle de la planche affichée, en lançant des rayons vers le bas (`src/game/engine/DeckSpot.ts`) :
- **devant le pied avant**, en long, le haut vers le nez ;
- **en travers** sur un deck étroit (e-skate, New Year 2027) ;
- **entre les deux pieds** sur la RIDE-X (on y roule face à l'avant).

Le téléphone doit tenir entier sur le deck, à plat. Code : `src/game/engine/PlayerModel.ts` (`updateDockedPhone`).

## TENZA Store

Neuf magasins physiques dans la ville, plus un petit magasin aux Érables (sans piste d'essai : pas de bouton **Essai**, ni parking voitures) (icônes et « Aller au TENZA Store » sur la carte, dans l'app TENZA et la grande carte) : pavillon de verre au logo TENZA, porte coulissante qui s'ouvre à pied, planche géante qui flotte au-dessus. On entre à pied (« Gare ta planche pour entrer » : la planche se range sur un râtelier).

- À l'intérieur : tables avec toutes les planches (premium en vitrines), mur des accessoires et des chargeurs, studio de personnalisation avec aperçu en direct, comptoir atelier (réparations), coin recharge 350 kW, écran géant, conseillère Maya, clients.
- Fiche planche : acheter, acheter et équiper, équiper, « Tourner » (vue de présentation), **Essai** (sauf les éditions limitées TENZA NEW YEAR 2027 et TENZA NOËL 2026 : « Pas d'essai : édition limitée ») : 90 s sur la piste derrière le magasin, sans usure, batterie, argent ni dégâts, état rendu exactement à la fin ; 10 min entre deux essais d'une même planche.
- Mêmes prix et remises que la boutique ; son de caisse ; la planche achetée apparaît sur le râtelier.
- Code : `src/data/store.ts`, `src/game/world/StoreBuilder.ts`, `src/game/world/StoreInterior.ts`, `src/game/engine/StoreSystem.ts`, `src/components/store/` ; tests : `scripts/test-store.ts`.

### Parkings TENZA

Chaque TENZA Store a son parking sur le pâté de maisons d'à côté (« P » bleu sur les cartes) :

- **Places pour hoverboards** côté rue : deux rangées de 7, un arceau lumineux devant chaque planche, le logo TENZA au sol, et deux bornes de recharge (50 kW). Arrivé dessus à l'arrêt, « Garer ta planche sur une place » : en descendant, ta planche se range dans la place libre la plus proche, jamais sur une planche déjà garée.
- **Voitures garées** : deux rangées de places autour d'une allée (butées de roues, passage piéton, flèches vers la sortie), certaines occupées par les voitures du trafic (les mêmes dans chaque partie).
- **Des voitures qui vivent** : quand un PNJ monte dans sa voiture, elle clignote, recule hors de sa place, roule dans l'allée (chacun sa moitié, elles se cèdent le passage), attend un trou au bord du trottoir et rejoint la circulation comme n'importe quelle voiture. Des voitures de la rue entrent aussi se garer sur les places libres (clignotant, marche avant dans la place) et leur conducteur descend vers le magasin. Les voitures en manœuvre sont solides ; une place vide n'a plus de collision. En monde partagé, les places vides de l'hôte sont vides chez tous.
- Lampadaires, arbres au fond, panneau P avec le logo TENZA au coin le plus proche du magasin.
- Code : `src/data/parking.ts`, `src/game/world/ParkingBuilder.ts` ; voitures garées dessinées par `TrafficSystem`, bornes par `StationBuilder`.

## Multijoueur

Le jeu se met **en ligne tout seul** au lancement. Menu pause ›
**Multijoueur** (ou le bouton 👥 du HUD) › *Quitter le multijoueur* pour
jouer seul : le jeu reste alors hors ligne, même après un redémarrage,
jusqu'à *Jouer en ligne*. Le jeu solo est exactement celui d'avant.

- les autres joueurs roulent dans la même ville, sur leur vrai hoverboard
  (modèle, LED, décor, phares, pose), avec leur pseudo au-dessus de la tête
  et une flèche sur la minicarte et la grande carte ; mouvement fluide
  (interpolation) ;
- **leurs hoverboards aussi quand ils en descendent** : la planche reste où
  ils l'ont laissée (au bord de la rue, sur un râtelier de TENZA Store, sur
  une place de parking), et quand ils la rappellent on la voit s'envoler et
  les rejoindre ; on voit aussi leur téléphone quand ils l'ont en main ;
- **monde partagé** : la circulation, les feux et les PNJ (piétons,
  cyclistes, hoverboarders) sont les mêmes pour tous les joueurs d'une
  partie. Le joueur présent depuis le plus longtemps les fait vivre autour de
  tous les joueurs (les voitures s'arrêtent aussi derrière les autres
  joueurs) et les envoie 4 fois par seconde ; les autres les affichent,
  lissés. S'il part ou passe le jeu en arrière-plan, un autre reprend la
  main en gardant les voitures et les PNJ là où ils sont. Une voiture qui
  paraît en retard à cause du réseau ne fait jamais tomber : seul un choc
  qu'on provoque soi-même compte ;
- **collisions entre joueurs** : on rebondit en se touchant, un choc fort
  fait tomber (plus doux qu'une voiture) ; désactivables dans la fenêtre
  Multijoueur. L'autopilote et le maintien de voie voient les autres joueurs
  (comme des véhicules sur leur planche, comme des piétons à pied) ;
- **heure et météo partagées** : tout le monde a l'heure, la météo et le cycle
  jour / nuit de l'hôte du monde (Y ne change l'heure que chez l'hôte) ;
- **musique des autres** : la musique qui sort du hoverboard d'un joueur
  (morceaux du jeu) s'entend autour de lui, en son 3D, synchronisée ;
  les MP3 importés restent sur son appareil. Désactivable dans la fenêtre
  Multijoueur, et coupée pour un joueur masqué ;
- **klaxon des autres** : le klaxon d'un joueur (K, celui de son board) sort
  de sa planche, en son 3D, dès le premier coup ; les passants et les voitures
  du monde partagé le comprennent comme le vôtre (coupé pour un joueur masqué) ;
- **échanges** (fenêtre Multijoueur › *Échanges · cadeaux*, ou le bouton 🎁
  à côté d'un joueur ou d'un ami) : offrir de l'**argent**, un **hoverboard**
  (payé au prix de la boutique ; s'il l'a déjà, il reçoit sa valeur en
  argent) ou une **assurance** pour la durée choisie (30 min à 24 h de jeu).
  C'est celui qui offre qui paie, tout de suite. Le cadeau arrive aussitôt si
  l'autre est en ligne, sinon à sa prochaine connexion (boîte aux cadeaux du
  serveur, même stockage que les comptes), avec une notification « Cadeau de
  … ». L'assurance offerte paie ses échéances (en jeu et pendant son absence),
  puis s'arrête ou lui rend sa propre assurance. Pas de cadeau pendant un
  crédit en cours. Seul le propriétaire d'un code joueur peut en retirer les
  cadeaux ou envoyer en son nom (clé secrète de l'appareil) ;
- **discussion** : **T** ou **Entrée** en jeu pour écrire aux joueurs de la
  partie (Entrée envoie, Échap ferme), historique dans la fenêtre
  Multijoueur, messages d'un joueur masquables, anti-spam ;
- **monde public** ou **partie privée** (code `p-xxxxxx` à partager) ;
  rejoindre la partie d'un joueur ou d'un ami en un clic, « Aller vers » pour
  se retrouver à côté de lui ;
- **amis** : chaque joueur a un code ami (ABCD-EFGH) ; ajoutez un joueur en
  ligne ou entrez son code, il accepte ou refuse ; liste d'amis (en ligne /
  hors ligne, partie en cours), demandes reçues et envoyées, gardées dans le
  navigateur pour chaque compte ; pseudo et couleur modifiables ;
- notifications : demande d'ami, nouvel ami, joueur qui arrive / part, ami
  en ligne.

Le jeu choisit tout seul comment relier les joueurs :

| Où tourne le jeu | Qui joue ensemble |
|---|---|
| site public https://tenza-hover.onrender.com | tout le monde, **sans compte** : c'est le serveur public du jeu |
| version en ligne sur claude.ai, et toute autre copie (fichiers statiques) | tout le monde aussi : la page se relie au serveur public (en le réveillant s'il dort) ; si la page ne peut pas le joindre, les personnes connectées à claude.ai qui ont accès à la page, sinon les onglets de ce navigateur |
| son propre serveur (Docker, `npm start`) ou `npm run dev` | tous ceux qui ouvrent le jeu à cette adresse, **sans compte** (relais WebSocket `/mp` ; en réseau local : `http://ADRESSE:3000`) |

Sur claude.ai, le code ami suit le compte claude.ai (le même sur tous vos
appareils) ; ailleurs, il est gardé dans le navigateur. Quand le serveur
public dort, la fenêtre Multijoueur l'indique (jusqu'à une minute) et propose
« Continuer sans attendre ». Pour tester avec un autre serveur :
`localStorage.TENZA_MP_RELAY = 'wss://…/mp'` (vide : aucun).

Chaque partie (monde public ou partie privée) a sa circulation et ses PNJ,
partagés entre ses joueurs.

### Multijoueur sans compte : mettre le jeu en ligne

Le jeu est en ligne sur **https://tenza-hover.onrender.com** : n'importe qui
y joue en multijoueur sans rien créer ni se connecter, avec les joueurs de la
page claude.ai. Le serveur du jeu contient le relais multijoueur ; pour
l'héberger ailleurs (ou refaire le site) :

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/laureteumah5-ctrl/Nouveau-TENZA-HOVER)

1. Fusionnez la pull request dans `main` (le fichier `render.yaml` doit y être).
2. Sur [render.com](https://render.com), connectez-vous avec GitHub (une seule
   fois, uniquement pour vous qui hébergez), puis cliquez sur le bouton
   ci-dessus (ou *New › Blueprint* › ce dépôt) et *Apply*.
3. Après la construction (quelques minutes), le jeu est en ligne à une
   adresse du type `https://tenza-hover.onrender.com` : partagez-la, les
   joueurs ouvrent le lien et font Menu › Multijoueur › Jouer en ligne.

Offre gratuite de Render : le site s'endort après 15 min sans visiteur (le
premier chargement suivant prend environ une minute) ; tant que des joueurs
sont connectés, le serveur se rend visite toutes les 10 min pour rester
éveillé. Autres hébergeurs : le
`Dockerfile` fournit la même chose (jeu + relais, port `$PORT`).

## Comptes

Un compte garde la progression (argent, planches, améliorations…). Quand le
serveur des comptes est joignable (le serveur du jeu, sinon le site public),
les comptes sont **en ligne** : le même compte fonctionne sur tous les
appareils, sur le site comme sur la page claude.ai, et la progression se
synchronise (à l'ouverture, chaque minute et quand on quitte la page). Chaque
partie envoyée porte un numéro et ceux des parties d'avant : le jeu sait donc
laquelle est la suite de l'autre, sans comparer les heures des appareils. Un
appareil laissé ouvert sans joueur suit la partie et n'envoie rien. Si deux
appareils ont vraiment joué chacun de son côté (sans réseau, par exemple), une
fenêtre demande quelle partie garder ; l'autre reste sur l'appareil (Profil ›
*Partie mise de côté*). Chaque appareil garde ses graphismes, son volume et ses
commandes. Code : `src/systems/cloudSync.ts`, `saveLineage.ts` (testés par
`scripts/test-save-sync.ts`). Un compte créé avant sur un seul appareil passe en ligne à sa
prochaine connexion. Mots de passe chiffrés (scrypt côté serveur).

**3 appareils au plus par compte** (chaque navigateur ou copie du jeu compte
pour un appareil) : au 4e, la connexion est refusée et la liste des 3
appareils s'affiche ; avec le mot de passe, on peut en déconnecter un pour
prendre sa place. Profil › *Appareils du compte* montre la liste et permet
d'en retirer un ; se déconnecter libère la place de l'appareil, et un
appareil inutilisé depuis 60 jours aussi. Un appareil retiré est déconnecté
à sa prochaine synchronisation.

**Un nom = un compte** : les accents et les majuscules ne comptent pas
(« Léa », « lea » et « LÉA » sont le même nom, et « Lea » se connecte au
compte « Léa »). Les comptes créés deux fois sous le même nom sont supprimés
au démarrage du serveur : le premier créé reste, les autres sont mis de côté
(table `tenza_archived_accounts`, ou `archived` dans `data/accounts.json`),
pas effacés ; de même dans chaque navigateur, un seul compte de ce nom reste
(celui connecté, sinon celui relié en ligne, sinon le plus joué).

Un joueur qui essaie de se connecter à un compte supprimé (doublon, ou par
un administrateur) voit : « Désolé, votre compte a été supprimé par les
administrateurs. Veuillez en créer un autre. » (un appareil déjà connecté à
ce compte est déconnecté avec le même message).

**Page administrateur** : `https://<votre-site>/admin` liste les comptes en
ligne (nom, date de création, dernière sauvegarde, appareils, cadeau en
attente) et les comptes supprimés, et permet d'en supprimer un ou de
**donner de l'argent** à un compte (montant + message facultatif) : la somme
est gardée sur le compte et le jeu du joueur la récupère dès qu'il est
connecté (dans la minute s'il joue, sinon à sa prochaine connexion), une seule
fois, avec la notification « Cadeau de l'équipe TENZA ». Elle s'ouvre avec la clé `ADMIN_KEY`
(12 caractères ou plus) à ajouter dans Render › Environment ; sans elle, la
page est désactivée. Les mots de passe n'y apparaissent jamais : ils sont
enregistrés chiffrés (scrypt) et personne ne peut les relire.

**Compte administrateur : SEVY-Creator.** Connecté dans le jeu avec ce compte
(en ligne), le téléphone affiche l'app **Admin** (cachée pour tous les autres
comptes) : la liste des comptes avec recherche, **Donner de l'argent** (montant
+ message) et supprimer un compte. Sur la page `/admin`, ce compte se connecte
aussi avec son nom et son mot de passe (session de 12 h), sans `ADMIN_KEY`.
Le serveur revérifie à chaque fois que le compte est bien administrateur (son
jeton, depuis un de ses appareils). Un compte administrateur ne peut pas être
supprimé depuis l'admin, et il n'a **aucune limite d'appareils** (les autres
comptes restent à 3). La liste se change avec la variable `ADMIN_ACCOUNTS`
sur Render (noms séparés par des virgules, ex. `SEVY-Creator,Autre`) ; par
défaut : `src/systems/admins.ts`. **Le compte doit déjà exister en ligne** (nom
unique) : sinon le premier qui crée un compte « SEVY-Creator » serait
administrateur.

Sans serveur joignable, les comptes restent dans le navigateur ; Profil ›
**Transférer vers un autre appareil ou site** (mot de passe demandé) donne un
code à coller dans *Importer un compte* ailleurs (même mot de passe).

**Mot de passe oublié ?** (fenêtre de connexion, section *Code de
transfert*) : collez ce code, entrez le nouveau mot de passe puis refaites-le,
et le mot de passe du compte change. Le code d'un compte en ligne
porte une clé de secours (gardée hachée sur le serveur) qui change aussi le
mot de passe en ligne, une seule fois ; un nouveau code ou un changement de
mot de passe annule l'ancienne clé, et les autres appareils sont déconnectés.

Pour que le site public garde les comptes, il lui faut une base de données
(le disque de l'offre gratuite de Render est effacé quand le site s'endort) :

1. créez une base Postgres gratuite, par exemple sur
   [neon.tech](https://neon.tech) (*Create project*), et copiez son adresse
   de connexion (`postgresql://…?sslmode=require`) ;
2. Render › service **tenza-hover** › *Environment* › `DATABASE_URL` = cette
   adresse › *Save* (le site redémarre).

Au démarrage, le journal Render indique `Online accounts: on (postgres)`.
Ailleurs (`npm start`, Docker), les comptes sont gardés dans `./data`
(ou `DATA_DIR`).

## Autopilote et GPS

Placez un repère sur la carte (clic) ou choisissez une station / un
personnage, puis appuyez **deux fois de suite sur P** (un seul appui sur P
l'arrête, pour reprendre la main tout de suite). La planche de départ (Tenza Début) inclut
gratuitement le module Pro. Sur les autres hoverboards, l'autopilote n'est
plus vendu à part : il est **inclus dans les assurances**, sur toutes vos
planches tant que l'assurance court — Eco Basic → Basic, Confort Pro →
Advanced, Elite Ultra → Pro. Les planches Ultimate gardent leur Pro et un
module acheté avant reste acquis (le meilleur des deux compte). Quand
l'assurance s'arrête, un autopilote en marche rend la main au joueur.

| | Basic | Advanced | Pro |
|---|---|---|---|
| Voit devant | 60 m | 120 m | 200 m |
| Radar | avant seulement | tout autour | tout autour |
| Vitesse | limitations des panneaux | jusqu'à +30 % | vitesse max de la planche |
| Changement de voie (Z/X, A/D) | non, reste dans sa voie | oui, angles morts vérifiés avant | oui, et revient dans sa voie si l'angle mort se remplit pendant la manœuvre |
| Véhicule qui arrive derrière avant un virage | — | le laisse passer | le laisse passer |
| Obstacle tout près sur le côté | — | ralentit | ralentit et s'en écarte dans sa voie |
| Balade automatique | — | — | oui |

En ligne droite, aucun module ne s'inquiète des véhicules derrière (ils
suivent ou dépassent) : l'autopilote garde son allure. Avant un virage
(Advanced, Pro), le véhicule qui arrive derrière du côté où il tourne passe
d'abord : l'autopilote lève le pied et n'entame pas le virage avant.

- Itinéraire calculé sur le vrai réseau : rues (virages et demi-tours),
  route d'accès et bretelles de l'échangeur, les deux chaussées de l'A1 dans
  leur sens, aires de repos, rues des Érables (ronds-points, impasses).
- Départ possible depuis un trottoir, une place, un parc ou à contresens.
- Arrivée au bord du trottoir devant un immeuble, face aux bornes d'une
  station ou devant un personnage.
- Virages et changements de voie **sans ralentir** : l'autopilote prend un
  virage aussi vite que la planche peut tourner (tous ceux de l'autoroute à
  fond, même à 320 km/h ; seuls les virages serrés à droite aux carrefours
  demandent de ralentir un peu), et en changeant de voie pour dépasser, la
  voiture qu'il quitte ne le fait plus ralentir ni s'arrêter. Sur l'autoroute,
  il prévoit où vont les autres le long des courbes (plus de freinage pour
  une voiture de la voie d'à côté dans un virage) ; pour prendre une sortie,
  il garde sa voie à la même vitesse tant que celle d'à côté n'est pas libre.
  Changement de voie demandé (A/D, Z/X) ou autopilote activé dans l'autre
  voie : il reste dans la sienne, à pleine vitesse, jusqu'à ce que la voie
  visée soit libre (avant, un trajet recalculé pendant l'attente le rabattait
  sur la voiture d'à côté : freinage, puis arrêt entre deux voies), et une
  voiture qui le rattrape dans la voie voisine ne le fait plus freiner.
- Conduite : distance de sécurité (réglable),
  feux, panneaux STOP (arrêt complet puis départ quand la voie prioritaire est
  libre), piétons, cède-le-passage, manœuvre
  de dégagement et nouvel itinéraire en cas de blocage.
- **Bloqué** (obstacle, véhicule arrêté, manœuvre de dégagement) : bandeau
  rouge clignotant « AUTOPILOTE BLOQUÉ » et bips d'alerte.
- **Capteurs tout autour** de la planche (avant, côtés, arrière) : piétons,
  autres joueurs (à pied ou sur leur planche), voitures, planches des PNJ et
  obstacles fixes, affichés sur le radar du panneau. Portée **200 m** devant
  et le long du trajet prévu (même dans les virages) : il voit de loin ce qui
  est sur son chemin et règle sa vitesse pour s'arrêter à temps. Il ralentit
  au pas si quelqu'un à pied est juste à côté, et ne recule jamais dans ce
  qui est derrière lui.
- **Angles morts** : comme le détecteur d'angle mort d'une voiture, il
  surveille la voie voisine à côté et juste derrière la planche (et plus loin
  ce qui arrive vite). Avant de changer de voie (Z/X en ville, A/D sur
  l'autoroute, déport vers une bretelle) il attend que l'angle mort soit
  libre ; si quelque chose y arrive pendant la manœuvre, il revient dans sa
  voie, laisse passer, puis termine le changement. Témoins orange à côté du
  compteur (aussi sans autopilote) et sur le radar, rouges avec un bip quand
  l'autopilote attend.
- **Conduite fluide** : il accélère et freine en douceur comme un conducteur
  prudent (accélération progressive, freinage anticipé devant un feu, un
  STOP ou une voiture, arrêt tout en douceur à la ligne), suit la voiture de
  devant sans à-coups et garde un volant sans tremblements. Les freinages
  d'urgence restent immédiats.
  - **Feux** : il connaît leur cycle. Quand un feu rouge passe au vert avant
    qu'il n'arrive, il lève le pied tôt et le franchit au vert sans s'arrêter
    (sur les avenues en onde verte, il se cale sur elle, ≈ 42 km/h, au lieu
    de freiner puis réaccélérer à chaque carrefour) ; sinon il s'arrête en
    douceur à la ligne. Il n'accélère plus vers un feu qui restera rouge.
  - **Voitures qui tournent** : leur trajectoire est prévue le long du virage
    au carrefour (plus de freinage brusque pour une voiture qui tourne devant
    lui sans couper sa voie ; il cède toujours à celle qui la coupe).
  - **File arrêtée** : derrière une voiture arrêtée ou lente, il ralentit
    progressivement jusqu'à l'arrêt, sans freinage plus fort à la fin.
- Sans repère, il roule **tout droit** et ne tourne que si vous le demandez
  (A/D), sauf au bout de la rue en bordure de ville (à la porte est, tout
  droit, il rejoint l'autoroute vers Les Érables) ; X fait sortir de
  l'autoroute à la prochaine sortie.
- **Entrer sur l'autoroute** (touche **U** ou bouton « Prendre l'autoroute »
  du panneau, en ville) : il rejoint la bretelle la plus rapide à atteindre,
  cède le passage en s'insérant, puis continue sur l'autoroute dans la voie
  choisie (A/D) jusqu'à ce que vous demandiez une sortie (X). Avec le module Pro, le bouton
  **Balade automatique** du panneau le laisse choisir lui-même son itinéraire.
- **Vitesse des panneaux** (touche **N** ou bouton du panneau) : l'autopilote
  prend les limitations (ville 50 km/h, autoroute 110 km/h, dans les limites
  de la planche et du module) ; sans appui, il garde la vitesse réglée. Des
  panneaux ronds indiquent la limite : 50 en ville et sur le boulevard
  périphérique, 70 sur la route d'accès et les bretelles directes, 50 dans
  les boucles, 110 sur l'autoroute, 30 dans les aires de repos et aux
  Érables ; la limite de l'endroit est aussi affichée à côté du compteur (en
  rouge si on la dépasse).
- Arrivé à destination (autopilote ou à la main), le repère disparaît de la
  carte et du monde.
- En ville, Z / X font passer d'une voie à l'autre : voie des hoverboards de
  gauche, voie de gauche, voie de droite, voie des hoverboards de droite. Les
  voies des hoverboards sont à double sens (la moitié côté trottoir va dans le
  sens de la circulation, l'autre moitié en sens inverse) ; activé dans l'une
  d'elles, l'autopilote continue d'y rouler, virages et arrivée compris.
- **Jamais de changement de voie tout seul** : derrière un véhicule plus
  lent ou arrêté, il le suit et attend (alerte s'il est bloqué). C'est vous
  qui changez de voie : A / D sur l'autoroute (2 voies par sens, jamais à
  cheval entre les deux), Z / X en ville. À l'activation il garde la voie où
  vous roulez. Il ne change de voie de lui-même que pour ce que vous avez
  demandé (sortie, destination), et laisse d'abord passer la voiture qui
  arrive derrière dans l'autre voie.
- Régulateur de vitesse précis : **+ / −** changent la consigne de 1 km/h
  exactement (boutons −1 / +1 dans le HUD), tenue au km/h près. Avec
  l'autopilote, deux consignes : ville et autoroute, **jusqu'à la vitesse
  max de la planche** (on peut dépasser les limitations ; N remet la vitesse
  des panneaux) ; + / − règlent celle de la route en cours. Plus il va vite,
  plus loin il regarde (feux, virages, véhicules, piétons) pour freiner à
  temps.
- En rejoignant ou en traversant une voie d'autoroute, l'autopilote attend un
  vrai créneau (voiture rapide : temps d'arrivée calculé, 3 s de marge).

Roulez sur la **voie bleue des hoverboards** (au bord de la route) : les
voitures contournent un rider arrêté sur leur voie et ne klaxonnent que si
elles restent bloquées (option « Klaxons des voitures » dans les paramètres).
À pied : WASD/ZQSD pour marcher, MAJ pour courir.

## Contenu

- 14 hoverboards classiques (vitesse, accélération, autonomie, maniabilité, lévitation,
  phares, batterie, rareté), chargeurs, accessoires, améliorations
  (achetées pour le hoverboard équipé : chaque board a les siennes ; les
  anciennes sauvegardes les gardent sur les boards déjà possédés),
  personnalisation (LED, motifs, tuyères, phares, klaxon ; propre à chaque
  board aussi), et le **personnage** (onglet Personnage : peau, cheveux,
  veste, t-shirt, pantalon, chaussures, gants, lumières de la tenue, avec un
  aperçu 3D du pilote ; le même sur tous les boards, vu des autres joueurs).
  Aucun n'est
  indestructible : les trois derniers, Titan Godmode Genesis (300 km/h),
  Ultimate Godmode Infinity (310 km/h, 400 km d'autonomie) et Apex Hyperion
  100K (320 km/h, 450 km), s'usent, se
  déchargent et s'abîment dans les chocs comme les autres.
- **Hoverboard-X** (onglet à part dans la boutique) : une nouvelle lignée,
  pensée autrement. Premier modèle, la **TENZA VOLT-X** (450 $, 55 km/h,
  65 km, épique, lévitation 28 cm), avec le modèle 3D de son créateur tel
  quel (tenza_volt_x.glb, généré par volt_x.py dans Blender) :
  - même géométrie (171 pièces regroupées par matériau : 10 appels de
    dessin), intégrée au code par `scripts/voltx-asset.mjs` (quantifiée,
    gzip, 680 Ko) et lue sans requête réseau ni WebAssembly, donc aussi sur
    la page claude.ai (qui refuse les deux : le modèle n'y apparaissait pas
    et la planche classique restait affichée) ;
  - mêmes matériaux et lumières que ses rendus : carbone, titane, métal
    satiné, verre teinté, LED bleu électrique (intensités du script), cœur
    bleu clair au centre et bleu profond au bord, et les **champs de
    lévitation** (cônes de lumière sous les 4 modules) ;
  - son cœur énergétique réagit à la vitesse : lumière bleue faible de 0 à
    20 km/h, énergie qui monte de 20 à 40 km/h (cœur, champs, conduits, lueur
    au sol), cœur éblouissant et **traînée énergétique** de 40 à 55 km/h ; les
    lumières latérales suivent l'accélération. Visible aussi chez les autres
    joueurs en multijoueur.
  - **son propre son** (`src/utils/voltXSound.ts`), qui suit son cœur comme
    ses lumières : un bourdonnement électrique doux qui pulse au rythme du
    cœur jusqu'à 20 km/h ; de 20 à 40 km/h un sifflement d'énergie qui monte
    avec la vitesse ; de 40 à 55 km/h une surcharge plasma (crépitement et
    scintillement aigu) avec la traînée. Accélérer ouvre le son ; passer
    20 km/h fait entendre une montée de charge, passer 40 km/h un allumage
    (souffle, double carillon, impact grave), et redescendre sous 37 km/h une
    courte baisse de puissance.
  Troisième modèle, le **HOVERBOARD-X** (1 500 $, 65 km/h, 75 km, épique) :
  le « Fortnite Hoverboard » de Whitend (Sketchfab), converti par
  `scripts/hoverboard-x-asset.py` : ses 15 pièces, leurs couleurs et leurs
  matériaux d'origine (20 168 triangles, sans rien redessiner), à 2,6 m, le
  nez vers l'avant, lévitation à 32 cm ; pas de roues dans le modèle, une lueur
  aux deux propulseurs arrière qui grandit avec la vitesse.
  **Crédit** (CC-BY-4.0) : « Fortnite Hoverboard » by Whitend
  (https://sketchfab.com/3d-models/fortnite-hoverboard-3d011da593dc49b788be5675a1ad5541),
  licence https://creativecommons.org/licenses/by/4.0/.
  **Texture de l'autoroute A1** : les deux chaussées portent la texture du
  modèle « Road texture » (couleur, relief en normal map, rugosité ; fichiers
  dans `public/textures/a1-road-*.jpg`). Chaque moitié de la texture est posée
  sur une chaussée, et ses lignes peintes tombent sur celles de l'A1 (rive
  intérieure, pointillés entre les voies, rive extérieure). La bande d'arrêt
  d'urgence est en asphalte uni.
  **Crédit** (CC-BY-4.0) : « Road texture » by DaveTse
  (https://sketchfab.com/3d-models/road-texture-68131a487ace4005963ccb0dccabe2af),
  licence https://creativecommons.org/licenses/by/4.0/.
  Deuxième modèle, la **TENZA RIDE-X** (100 $, 15 km/h, 20 km, commun) : un
  hoverboard **à roues, auto-équilibré**, avec le modèle 3D de son créateur
  (tenza_ride_x.glb, généré par ride_x.py dans Blender) :
  - les 124 pièces intégrées au code par `scripts/ridex-asset.mjs`
    (quantifiées, gzip, 260 Ko, lues sans réseau ni WebAssembly), regroupées
    par matériau : le châssis, chaque roue à part, les 4 segments de la jauge ;
  - **au sol sur ses deux roues tout-terrain** (8,5″), même éteinte, sans
    lévitation ni tuyères (pas de traînée de particules) ; les roues tournent
    avec la distance, chacune à sa vitesse dans les virages (sur place, en
    sens opposés) ; elle tourne sur place ;
  - **auto-équilibrée** : la planche s'incline vers l'avant pour accélérer et
    vers l'arrière pour freiner, reste à plat dans les virages ; petit saut
    seulement ;
  - **le pilote se tient face à l'avant**, un pied sur chaque plateforme,
    genoux un peu fléchis, penché dans la vitesse ;
  - lumières de ride_x.py : accents, anneaux de roues et bouton en couleur
    LED, phares blancs (plus forts avec les phares allumés), feux rouges qui
    s'intensifient au freinage, **jauge de batterie** (1 segment par quart de
    charge) ; tout s'éteint planche éteinte ;
  - **son de planche à roues** (`src/utils/rideXSound.ts`) : sifflement des
    moteurs-moyeux qui monte avec la vitesse, roulement des pneus, deux bips à
    l'allumage ;
  - vue aussi chez les autres joueurs ; image de la boutique tirée de ses rendus.

  Troisième modèle, le **TENZA E-SKATE** (2 000 $, épique) : un **skateboard
  électrique** à quatre roues, piloté par sa télécommande sans fil **X-REMOTE**
  (`src/data/eskate.ts`, `src/game/engine/ESkateModel.ts`,
  `src/components/XRemotePanel.tsx`) :
  - **modèle 3D** : plateau en carbone à facettes avec cadre en métal brossé
    et logo TENZA, bandes LED bleues, bouton d'alimentation lumineux, barre
    blanche à l'avant, feu rouge à l'arrière (plus fort au freinage), jauge de
    batterie, quatre roues à anneaux LED sur des trucks à ressorts. Les roues
    tournent, le plateau s'incline sur ses trucks dans les virages et les
    ressorts amortissent les chocs. Il est construit dans le code ; si les
    fichiers du créateur sont déposés dans `public/models/skateboard.glb` et
    `public/models/remote.glb`, ils le remplacent automatiquement (mis à la
    même taille, les pièces nommées « wheel » / « roue » tournent) ;
  - **allumage** : dans l'**app TENZA** (ou le bouton ⏻ de la X-REMOTE maintenu
    1 s). Le bouton s'allume tout de suite, puis les LED s'allument
    une à une avec un son de démarrage, et **BOARD READY** s'affiche. E
    sert seulement à monter et descendre. Pour
    l'éteindre, même geste, **à l'arrêt seulement** ;
  - **X-REMOTE** (dans la main droite du pilote, et à l'écran) : sa
    **molette** fait avancer vers l'avant pour accélérer et vers l'arrière
    pour freiner, progressivement. C'est la même commande que la molette de
    la souris ; au clavier, Z/W et S. Ses boutons sont **Power** (une pression
    allume ou éteint la télécommande, la maintenir allume ou éteint la
    planche), **Mode** (ECO 15 km/h, STREET 35 km/h, SPORT 55 km/h, avec une
    accélération de plus en plus vive), **Light** (bandes LED), **Direction**
    (avant ou arrière à 8 km/h au plus, seulement à l'arrêt) et **Position**.
    Raccourcis : **1** télécommande, **2** mode (ou V), **3** LED,
    **4** direction, **5** position. Son écran affiche la vitesse, la
    batterie, le mode, le signal (4 barres), la distance à la planche et le
    trajet ;
  - **liaison radio** : DÉCONNECTÉ (télécommande ou planche éteinte), puis
    CONNEXION… (1,4 s), CONNECTÉ, SIGNAL FAIBLE au-delà de 14 m de la planche
    et DÉCONNECTÉ au-delà de 28 m. Sans liaison, **pas d'accélération** : la
    planche freine doucement d'elle-même ;
  - **pilote** : position **regular** (pied gauche devant) ou **goofy** (pied
    droit devant), pieds posés sur le plateau, genoux toujours un peu
    fléchis, penché dans les virages. Il garde sa position en marche arrière
    (il ne se retourne pas) et tient la télécommande dans la main droite. Le
    réglage est gardé dans la sauvegarde avec les LED et la télécommande.

  Les trois planches les plus hautes de la gamme classique ont leur propre
  modèle 3D du créateur (fait dans Blender, `public/models/`) à la place du
  plateau construit en code : **Titan Godmode Genesis** (coque chrome,
  blindage acier canon, vis en or, cœur Genesis lumineux, LED magma),
  **Ultimate Godmode Infinity** (plateau dégradé nacré, motif ∞, anneaux
  cyan et or qui respirent) et **Apex Hyperion 100K** (violet candy,
  carbone tressé, volet DRS, scanner avant, anneaux sur bras de suspension).
  Leurs rotors tournent plus vite avec la vitesse et le boost, leurs LED,
  panaches et anneaux s'allument avec la planche (`PremiumBoardModel.ts`).
  Les **ventilateurs** sous les hoverboards tournent en boucle quand la
  planche est allumée (plus vite avec la vitesse et le boost) ; éteinte, ils
  ralentissent jusqu'à l'arrêt et **ne font aucun bruit**. Allumés, ils
  s'entendent : le son des ventilateurs fourni par le joueur
  (`hover-fans.mp3`, mis en boucle sans coupure), plus grave et plus doux au
  ralenti, plus aigu et plus fort avec leur vitesse. Sur la **VOLT-X**, les pales en titane de ses 4 modules
  (fondues dans le reste du titane dans le fichier) en sont séparées au
  chargement pour tourner de la même façon, avec le même son.
  Les **motifs** de la personnalisation s'appliquent sur l'insert de leur
  plateau (« Standard » garde le motif du créateur), et la **saleté** et la
  **neige** se déposent sur leurs surfaces mêmes : taches de boue qui
  s'étendent (surtout sur les flancs et dessous), peinture qui devient mate,
  neige sur les faces tournées vers le ciel (`GrimeFilm.ts`, aussi sur le
  plateau des autres planches), en plus des éclaboussures de boue ; la
  neige n'est que sur les surfaces (plus de paquets de neige posés dessus).
  Même chose pour la gamme **Hoverboard-X** (VOLT-X, RIDE-X, HOVERBOARD-X,
  E-SKATE, NEW YEAR 2027) : la boue et la neige se déposent sur leurs
  surfaces, et le motif choisi est projeté sur le dessus de leur plateau
  (trouvé automatiquement sur chaque modèle : la plus grande surface tournée
  vers le haut à hauteur des pieds), « Standard » gardant leur look
  d'origine.

  Quatrième modèle, la **TENZA NEW YEAR 2027** (édition limitée, mythique,
  2 027 $, 250 km/h, 100 km, accélération très élevée, effet **Golden
  Fireworks**) : la planche de l'arrivée de 2027, avec le modèle 3D de son
  créateur (`public/models/tenza-new-year-2027.glb`, fait dans Blender par
  `build_tenza_hoverboard.py` ; `src/data/newYear.ts`,
  `src/game/engine/NewYearModel.ts`, `src/game/engine/Fireworks.ts`) :
  - plateau en fibre de carbone noire, détails en or métallique, quatre roues
    aux jantes dorées et anneaux LED bleus sur des trucks à suspensions,
    emblème TENZA doré lumineux, inscription NEW YEAR EDITION 2027, étoiles
    dorées ;
  - ses animations : les roues tournent avec la distance ; à l'allumage, le
    bouton s'enfonce, l'emblème TENZA s'illumine puis les LED dorées et les
    anneaux des roues s'allument ; au repos, les lumières respirent
    doucement ; en roulant, les bandes dorées ondulent ; avec le boost, elles
    brillent plus fort et une traînée de lumière **or et bleue** suit la
    planche ;
  - **Golden Fireworks** : la première fois qu'on l'équipe, des fusées
    partent autour du pilote et éclatent en étincelles dorées, champagne et
    bleues, des petites étoiles dorées scintillent autour de la planche, son
    propre feu d'artifice se lance et l'emblème s'illumine (avec le son) ;
  - **édition limitée**, deux jours seulement dans les TENZA Store (vitrine
    des fêtes, à gauche de l'entrée) : **achetable le 31 décembre 2026** (2 027 $) et **offerte le
    1er janvier 2027** (gratuite). Avant le 31, elle n'est pas disponible ;
    après le 1er janvier, elle ne s'obtient plus qu'**au sommet du Mont
    Givré**, sur un présentoir noir et or à côté du chalet, pour
    **200 000 $** (**E** près du présentoir), jusqu'au 6 janvier 2027 ;
  - **précommande** (avant le 31 décembre, boutique et TENZA Store) : payée tout de suite à son prix, elle arrive dans le garage le 31 décembre ; annulable avant, remboursée en entier (`preorderNewYear`, `deliverNewYearPreorder` dans `GameRules.ts`) ;
  - **après les fêtes** (à partir du 7 janvier 2027), la NEW YEAR 2027 et la
    NOËL 2026 sont **hors vente** partout (magasins, sommet) : la fiche
    l'indique, et un joueur qui en possède une la revend **3 000 000 $**
    (cote de collection).

  Cinquième modèle, la **TENZA NOËL 2026** (2 026 $, mythique, 220 km/h,
  120 km) : un hoverboard **volant** à taille réelle (1,80 × 0,60 m, coque
  de 12 cm), le modèle 3D de son créateur (`public/models/tenza-noel-2026.glb`,
  fait dans Blender par build_tenza_noel_2026.py ; 44 030 triangles) :
  - coque **laquée rouge profond** et panneaux **vert sapin**, liserés,
    jantes de turbines et visserie en **or**, logo TENZA dessus, dessous et
    sur les deux flancs, deux repose-pieds antidérapants ;
  - **guirlande LED** multicolore le long des deux flancs (un matériau
    émissif séparé par couleur : rouge, vert, or, bleu), **néon** sous la
    planche ; elles s'allument avec la planche et scintillent doucement ;
  - ses **deux turbines** tournent en boucle (sens opposés) et font le même
    bruit de ventilateurs que les autres hoverboards ;
  - **motifs de Noël** (textures « TM » du créateur : flocons gravés en creux,
    branches de sapin et houx, étoiles et ruban de cadeau dorés, boules,
    mini-guirlandes, cannes de bonbon), variante rouge sur la coque et verte
    sur les panneaux ; dorures en vrai métal (metalness / roughness), flocons
    gravés par la normal map ; jamais sur le logo, les repose-pieds, les
    turbines ni les LED. Réglage **Motifs de Noël** dans la personnalisation
    (studio du TENZA Store ou app TENZA, planche équipée) : **Complets**
    (par défaut), **Légers** (un flocon sur deux retiré, les dorures
    gardées) ou **Sans motifs** (laque unie) ; le choix est gardé dans la
    sauvegarde. Les textures sont lues une seule fois : changer de densité
    ne recharge rien (masque et uniforme du shader) ; 2K partout, la coque
    rouge en **4K** sur les qualités Haute et Ultra ;
  - **vente** : pas avant la **semaine de Noël** (à partir du lundi 21
    décembre 2026, 2 026 $ dans les TENZA Store) ; du **1er au 6 janvier
    2027**, seulement à **200 000 $** ; ensuite hors vente (voir plus haut,
    revente 3 000 000 $) ;
  - les deux planches des fêtes ont leurs **vitrines de part et d'autre de
    l'entrée** de chaque TENZA Store (Les Érables et Nord compris) : la NEW
    YEAR 2027 à gauche, la NOËL 2026 à droite.
  - **aperçus de la boutique** (onglet Hoverboard-X, et la fiche de l'app
    TENZA sans WebGL) : chaque planche de la lignée a son image, rendue
    depuis son vrai modèle 3D (fond transparent) : VOLT-X, RIDE-X et
    maintenant **HOVERBOARD-X, E-SKATE, NEW YEAR 2027 et NOËL 2026**
    (`src/assets/hoverboards/*.webp`), avec le prix et la vitesse lus dans
    les données et trois étiquettes en FR / EN / ES (avant, ces quatre-là
    montraient la carte de la planche ultime). Code :
    `src/components/HoverboardVisualCard.tsx` ; test `scripts/test-store.ts`.
- **Pilote** : le modèle 3D de son créateur (tenza_pilot.glb, généré par
  pilot.py dans Blender), pour le joueur comme pour les autres joueurs :
  - mêmes pièces et matériaux que ses rendus (veste marine aux triangles cyan,
    cheveux en pointes, gants, baskets à semelle blanche et bande cyan),
    intégré au code par `scripts/pilot-asset.mjs` (allégé sans changer les
    formes : 36 840 triangles au lieu de 59 440 ; quantifié, gzip, 320 Ko) et
    lu sans requête réseau ni WebAssembly ; dans le .glb les deux baskets
    étaient au milieu, l'une dans l'autre : chacune est remise sur son pied ;
  - articulé (torse, tête, bras, avant-bras, cuisses, tibias, pieds ; genoux
    calculés pour que les pieds restent posés) ;
  - **sur la planche, la posture de ses rendus** (tenza_ride.blend) : de
    profil, pied gauche vers le nez, pieds écartés sur les patins, genoux
    fléchis, torse penché vers l'avant de la planche, tête tournée dans le
    sens de la marche, bras gauche tendu vers l'avant ; il se baisse un peu
    et se penche vers le nez avec la vitesse, lève les bras en l'air ;
  - à pied, il marche les pieds sous les hanches ; en montant ou en
    descendant, il pivote de face à de profil (0,4 s). Avec un casque, les
    pointes de cheveux sont rentrées dessous.
- Physique de lévitation : suspension sur sondes de hauteur, inertie, glisse,
  inclinaison, équilibre, saut, chutes avec relevage automatique, collisions
  selon la force d'impact, usure des pièces (tuyères, lévitation, coupleur).
- Ville de 1,2 km (centre, quartiers, résidentiel, parcs), **autoroute A1 de
  15 km** vers le quartier des Érables (voir « Autoroute A1 et Les Érables »
  plus bas), aires de repos, 33 stations de recharge et
  63 bornes de rue (22 kW, certaines 150 kW) au bord de la voie des
  hoverboards, feux tricolores (vert 20 s, orange 3 s, rouge intégral 2 s,
  onde verte vers le sud et l'est, piétons qui ne traversent que s'ils ont le
  temps), panneaux STOP là où il n'y a pas de feux (rues qui débouchent sur le
  boulevard périphérique, route d'accès à la porte est, rues des Érables),
  trafic, piétons, cyclistes, 5 PNJ, orbes à collecter.
- **Autoroute A1 et Les Érables** :
  - L'autoroute remplace l'ancien anneau périphérique (supprimé). Elle part
    de la **porte est** de la ville (le Boulevard Tenza se prolonge en route
    d'accès), franchit un **échangeur en trèfle** (pont au-dessus de
    l'autoroute, 4 boucles à 50 km/h, 4 bretelles directes à 70 km/h, un
    rond-point pour faire demi-tour) puis file sur 15 km : 2 voies par sens,
    terre-plein central avec glissière, bandes d'arrêt d'urgence, glissières,
    marquages blancs, courbes douces (rayon de 1 000 m ou plus) et légères
    collines (pentes sous 3 %), trois ponts routiers qui passent au-dessus.
    Au nord de l'échangeur, un **vrai tunnel** (400 m, éclairé) ouvre
    l'**A1 Nord** : 20 km d'autoroute 2×2 (mêmes glissières, terre-plein,
    clôtures, panneaux « QUARTIER RÉSIDENTIEL X km » et bornes « A1 NORD »)
    vers le **quartier des Cèdres**. Au bout, l'autoroute se resserre en
    une route (70 km/h, 290 m) qui tourne vers le nord jusqu'à l'arche
    d'entrée du quartier. L'ancien raccourci « tunnel express » vers Les
    Érables est supprimé (on y va par l'A1).
  - **Quartier des Cèdres** (`src/data/residential.ts`,
    `src/game/world/ResidentialBuilder.ts`, tests
    `scripts/test-residential.ts`) : 6 × 6 km entourés d'une haie, ouverts
    seulement à l'arche « QUARTIER DES CÈDRES ». Le **boulevard des Cèdres**
    (50 km/h) monte vers le nord sur 5,3 km ; 5 avenues (Mélèzes, Sapins,
    Épinettes, Pruches, Hêtres) le croisent d'est en ouest et 4 rues
    (Aulnes, Charmes, Magnolias, Genévriers) les relient (40 km/h). Le
    **rond-point des Cèdres** (un grand cèdre au milieu) est au premier
    croisement ; ailleurs, STOP pour les avenues avant le boulevard et pour
    les rues avant les avenues. Trottoirs, bordures, lampadaires, arbres le
    long du boulevard et des avenues, plaques de rues, bois, prés et
    champs entre les rues (une bande de 60 m reste libre pour les maisons à
    venir). Construit par tuiles de 500 m autour du joueur. Les voitures,
    les déneigeuses, le GPS et l'autopilote y vont (« Prochaine sortie » :
    Quartier des Cèdres) ; les PNJ en hoverboard au bout de l'A1 Nord
    continuent jusqu'au quartier. Sur la carte : ses rues, leurs noms, le
    rond-point.
  - **Deux petits TENZA Store au Quartier des Cèdres**
    (`RES_STORES_LOCAL` dans `src/data/residential.ts`, `TENZA_STORES` dans
    `src/data/store.ts`) : le **TENZA Store Cèdres Sud** (boulevard, côté
    est, juste avant l'Avenue des Sapins, à 1,8 km de l'entrée) et le
    **TENZA Store Cèdres Nord** (boulevard, côté ouest, juste après l'Avenue
    des Pruches, à 4,2 km). Comme celui des Érables : la même boutique, ses
    vendeurs, ses râteliers et sa recharge, sans piste d'essai ni parking.
    Leur place reste libre (ni maison, ni arbre, ni lampadaire, ni borne) ;
    l'esplanade touche le trottoir du boulevard.
  - **Quatre stations de lavage au Quartier des Cèdres** (`RES_WASHES_LOCAL`
    dans `src/data/residential.ts`, `src/data/cityWash.ts`) : **Lavage des
    Mélèzes** (coin de la rue des Magnolias), **des Sapins**, **des
    Épinettes** et **des Hêtres** (coins du boulevard). Les mêmes
    libre-service à 3 pistes qu'en ville (E pour laver, 5 $), ouverts sur
    l'avenue, sur un coin libre du carrefour : aucune maison n'a bougé.
    Sur la carte et dans le GPS.
  - **Les voitures et les PNJ utilisent les lavages** (ville et Cèdres ;
    `src/data/washDrive.ts`, `npm test` : `scripts/test-washes.ts`) : une
    voiture (d'abord les plus enneigées) tourne à droite dans une piste
    libre, clignotant allumé, se fait laver 12 à 22 s sous le jet (sa neige
    part), puis ressort et attend un trou dans la circulation : par
    l'arrière en ville, par le côté de l'auvent aux Cèdres. Les PNJ en
    hoverboard font pareil (7 à 14 s, « lave sa planche ») ; aux Cèdres,
    des PNJ roulent maintenant le long des trottoirs et s'arrêtent aux
    STOP. Un seul à la fois par piste, et jamais dans celle du joueur.
    Bordures abaissées aux entrées et aux sorties ; jet d'eau à gouttes
    bordées de bleu, éclaboussures et sol mouillé, visibles en plein soleil
    (`src/game/world/WashSpray.ts`, aussi à la montagne). En ligne, les invités
    voient les voitures de l'hôte se faire laver.
  - **Les maisons du quartier : la « Maison moderne »** (`src/data/homePlan.ts`,
    `src/game/world/ModernHouse.ts`, `src/game/engine/HomeSystem.ts`) :
    toutes les maisons des Cèdres sont bâties sur le modèle Blender fourni
    (`build_maison.py`), aux mêmes mesures (14,9 × 11 m, toit-terrasse à
    7,7 m). Dehors : grand cadre rouge (ardoise, bleu ou sauge selon la
    maison), bardage de bois horizontal et vertical, baie vitrée de 5,6 m
    sur deux étages, balcon au garde-corps de verre bleu, toit-terrasse à
    garde-corps noir et cage d'escalier en bois, porte de garage grise,
    porte d'entrée en noyer, perron, plates-bandes, oliviers, appliques.
    Dedans : le séjour sous 6 m de plafond (canapé courbe, tapis, table
    basse, lampe arc, tableau, panneau de noyer), la cuisine (îlot rouge,
    tabourets bleus, suspensions), la salle à manger, le WC, le cellier ;
    l'escalier noir à marches de chêne et main courante rouge monte à la
    mezzanine (garde-corps de verre, bibliothèque, bureau, fauteuil) ; à
    l'étage : chambre, salle de bain, bureau sur la baie. Le garage : établi
    à tiroirs, panneau d'outils, deux vélos au mur, armoires, poutres et
    grille de LED ; les planches du joueur (toutes celles qu'il possède,
    sauf celle qu'il utilise) y sont accrochées, éteintes, sur le râtelier
    (8 places). À pied près d'une planche du râtelier : « Prendre … (clic
    ou E) » ; un clic sur la planche (à moins de 4 m) ou **E** la décroche :
    elle devient la planche du joueur et se pose au sol devant le râtelier,
    l'ancienne prend sa place (chaque planche garde la sienne). Sur la
    planche dans le garage, **E** fait descendre ; à pied près de sa
    planche, **E** remonte dessus (`HomeSystem.takeBoard`,
    `GameEngine.homeTakeBoard`, `pickBoard` dans `ResidentialBuilder.ts`).
    On marche d'un étage à l'autre (les sols suivent la hauteur du joueur,
    l'escalier est une rampe) ; murs, fenêtres, garde-corps et meubles
    arrêtent le joueur, on passe sous ce qui est en hauteur. Les portes
    s'ouvrent comme avant (la porte d'entrée seule à 2,2 m pour le
    propriétaire ou pour une visite, **E** pour le garage) ; la caméra reste
    sous le plafond de l'étage où l'on est. Toutes les maisons partagent la
    même géométrie, dessinée par instances (peu de mémoire) ; de loin, une
    version simple dont les fenêtres s’allument le soir. Prix 215 000 à
    395 000 $, 214 m². Tests dans `scripts/test-residential.ts` (chemins à
    pied de la rue au séjour, à l'étage, à la chambre, au garage).
    **Adresse écrite sur chaque maison** (`src/game/world/addressPlaque.ts`) :
    une plaque noire sur le panneau de bois de la façade porte le numéro en
    grand et le nom de la rue dessous (« 277 / Avenue des Mélèzes ») ; le
    numéro est aussi sur la boîte aux lettres, côté rue. Les chiffres
    s’éclairent doucement la nuit. Une seule texture (les 10 chiffres et
    les 6 noms de rue) et un seul maillage par tuile : léger sur téléphone.
    **Intérieur** (`src/data/homePlan.ts`) : l’escalier de l’étage est reculé
    sous le bord de la mezzanine (trémie ouverte, palier supprimé) ; les
    pièces vides sont meublées (WC : lavabo et miroir ; cellier : lave-linge,
    sèche-linge, chauffe-eau, cartons ; salle de bain : douche vitrée, WC,
    sèche-serviettes ; bureau : écran, clavier, lampe, livres ; palier :
    tapis, console ; chambre : commode, tapis ; mezzanine : tapis,
    lampadaire ; entrée : banc, portemanteau). La plaque de cuisson est
    devenue une vraie cuisinière (vitrocéramique à 4 foyers, four inox avec
    hublot, poignée, boutons). **9 tableaux** encadrés aux murs, dessinés par
    le jeu lui-même (`src/game/world/houseArt.ts` : 8 œuvres originales dans
    une seule texture, donc libres de droits). **Télé du salon** : chez soi,
    à pied devant la télé, E ouvre « TENZA TV » (`src/components/HomeTvOverlay.tsx`),
    un petit YouTube : **recherche**, **Tendances** et catégories (Musique,
    Jeux vidéo, Sport, Humour, Films et animation), miniatures, titres,
    chaînes et durées ; un clic lance la vidéo, et la liste d’où elle vient
    suit (vidéo suivante / précédente, la suivante démarre seule à la fin).
    La recherche passe par le serveur du jeu (`server/youtube.ts`, routes
    `/api/tv/search`, `/api/tv/popular`, `/api/tv/status`) qui interroge
    l’API officielle YouTube Data v3 avec la clé **`YOUTUBE_API_KEY`**
    (variable d’environnement de Render, jamais dans le navigateur ni dans
    GitHub ; quota gratuit de Google : 10 000 unités par jour, une recherche
    en coûte 100, une liste de tendances 1 ; réponses gardées 30 min, 60
    demandes par 10 min et par adresse). **Sans la clé** (ou serveur
    injoignable), la télé montre quand même des miniatures et des vidéos : la
    **sélection TENZA** (`src/data/tvPicks.ts` : tubes de musique, films
    libres de Blender, classiques de YouTube, bandes-annonces de jeux),
    recherche comprise dans cette sélection, et un bouton « Ouvrir YouTube ».
    Le serveur vérifie chaque vidéo une fois par jour avec l’oEmbed de YouTube
    (sans clé ; route `/api/tv/picks`) : une vidéo disparue (404) ou non
    intégrable (401) est retirée, et une miniature qui ne charge pas cache la
    vidéo.
    Si Google refuse la clé, la télé dit pourquoi (clé invalide, « YouTube Data
    API v3 » non activée, restrictions de la clé qui bloquent le serveur, quota
    du jour) et montre la sélection en attendant ; le journal de Render l’écrit
    aussi (« YouTube TV: Google answered … », sans jamais la clé), et le
    démarrage dit si la clé est là (« YouTube TV: search on »).
    « Coller un lien » reste possible ; les 12 dernières vidéos restent dans
    le navigateur. **Mon compte YouTube** (icône de profil) : le lecteur de la
    télé peut utiliser youtube.com au lieu de youtube-nocookie.com, et donc le
    compte YouTube connecté dans ce navigateur (Premium sans pub ; ni historique ni recommandations : YouTube ne les donne pas) quand le
    navigateur le permet (les cookies tiers peuvent être bloqués) ; on ne se
    connecte jamais à Google dans le jeu lui-même. La musique de la planche
    attend. La vidéo choisie, la fenêtre
    se ferme et **la vidéo passe sur l’écran de la télé 3D** (grande télé
    ~86″, écran 1,90 × 1,07 m), la vue cadrée sur la télé depuis le canapé
    jusqu’à ce qu’on bouge. **Télécommande à l’écran** (`src/components/HomeTvRemote.tsx`,
    à droite, repliable ; repliée au départ sur les petits écrans) tant que la
    télé est allumée : éteindre, lecture / pause, −10 s / +10 s, vidéo
    précédente / suivante, volume − / +, couper le son, temps écoulé, et
    « Choisir une vidéo » (rouvre TENZA TV). Elle pilote le lecteur par le
    protocole postMessage de l’API du lecteur YouTube (`enablejsapi=1`).
    Le lecteur YouTube est posé **derrière** le canvas
    et calé en perspective sur les 4 coins de l’écran (`matrix3d`,
    `src/game/homeTvScreen.ts`, `src/game/HomeTvScreenLayer.tsx`) ; le canvas
    (rendu avec canal alpha, opaque partout ailleurs) n’est transparent que
    sur l’écran, si bien que les murs, les meubles et le joueur devant la télé
    la cachent normalement. R devant la télé rouvre TENZA TV ; quitter la
    maison l’éteint. **Touche R à pied** pour les objets de la maison (télé,
    verrou, sonnette, garage, râtelier ; E reste pour monter sur la planche ;
    sur le tactile, le bouton d’action fait les deux). **Porte verrouillée**
    (`src/game/homeShare.ts`, gardé dans le navigateur, verrouillée au départ) :
    R à pied devant sa porte verrouille / déverrouille pour les autres joueurs
    en ligne. **Sonnette** : R devant la porte d’un autre joueur (son de
    sonnette, `audioEngine.playDoorbell`) ; s’il est en ligne dans la même
    partie, il l’entend et voit « 🔔 {nom} sonne à ta porte ». **Télé vue
    ensemble** (`src/game/homeTvSync.ts`) : porte déverrouillée, l’invité
    entre par la porte d’entrée (pas le garage) et la télé montre la vidéo de
    l’hôte, calée sur lui (écart de plus de 3 s : saut à sa position ; pause
    avec lui) ; R devant la télé cadre la vue dessus ; la télécommande de
    l’invité ne garde que le son et « éteindre » (éteinte pour lui jusqu’à la
    vidéo suivante de l’hôte). En ligne, la présence porte la maison
    (`hm` : numéro, verrou), la télé (`tv` : vidéo, position, lecture) et les
    coups de sonnette (`bl` : code du propriétaire, maison, numéro), vérifiés
    par `sanitizePresence`. **Contrôles de la maison** dans l’app HoverHome
    (Ma maison) : verrouiller / déverrouiller la porte, la télé (ce qui passe,
    lecture / pause, éteindre, « Choisir une vidéo » une fois chez soi), le
    garage ouvert ou fermé à distance (sur son terrain) et les 5 derniers
    coups de sonnette. **Visite limitée à 2 min 30** (maison à
    vendre, `HomeSystem`) : le compte à rebours part au premier pas dans la
    maison (puce « Visite 2:12 » au centre, orange sous 30 s) ; à 0 le
    visiteur est raccompagné devant la porte, qui reste fermée tant qu’il ne
    quitte pas le terrain.
  - **App HoverHome** (téléphone ; `src/systems/HoverHome.ts`,
    `src/components/phone/HoverHomeApp.tsx`, aperçus dans `public/homes/`,
    tests `scripts/test-hoverhome.ts`) : « À vendre » liste les maisons des
    Cèdres de la moins chère à la plus chère (adresse, prix, 214 m², terrain,
    couleur du cadre, piscine). Chaque fiche montre les 7 aperçus du modèle
    (façade, vue 3/4, coupe, séjour, garage, plan du rez-de-chaussée, plan
    de l'étage), le prix, la revente, **Acheter** et **Y aller** (le GPS
    mène devant la porte). Une seule maison à la fois. « Ma maison » : la
    maison achetée, **Y aller**, **Revendre** à 80 % du prix (avec
    confirmation). La maison est gardée dans la sauvegarde ; achat et vente
    vont au relevé de compte. **Une maison par joueur, un seul propriétaire
    par maison** : le serveur tient le registre (`server/homes.ts`, table
    `tenza_homes` : maison et compte uniques ; côté jeu
    `src/systems/homeRegister.ts`). Acheter demande un compte en ligne : la
    maison est réservée avant d'être payée ; prise, elle sort de la liste et
    son panneau dit « VENDU · un autre joueur vit ici » (plus de visite).
    Les achats d'avant le registre y sont entrés au premier démarrage : le
    premier acheteur garde la maison, l'autre est remboursé en entier. Les
    autres joueurs ne voient jamais à quel compte une maison appartient par
    ce registre. Tests `scripts/test-homes.ts`. Son panneau dit « VENDU », sa porte s'ouvre
    devant le joueur et ses planches l'attendent au garage.
  - **Bornes de recharge hors de la ville** (`src/data/districtChargers.ts`) :
    15 au quartier des Cèdres (le long du boulevard, rapides 150 kW, et de
    chaque avenue, 50 kW), 7 aux Érables (avenue des Érables et rues), 6 sur
    la route du Mont Givré (une dans chaque aire de lavage, deux sur le
    plateau du sommet). Mêmes bornes que celles de la ville (baie peinte
    dans la voie aux Cèdres et aux Érables), à l'écart des lampadaires,
    arbres, entrées de garage, carrefours et allées ; sur les cartes et dans
    « Bornes les plus proches ».
  - **Stations TENZA hors de la ville** (`src/data/districtStations.ts`) : de
    vraies stations comme en ville (deux bornes, 350 kW, atelier), sous un
    abri : 5 aux Cèdres (au coin d'un carrefour : l'entrée du quartier, les
    Épinettes, les Hêtres, les Charmes, les Magnolias), 2 aux Érables
    (l'avenue près de l'arche, la rue des Peupliers), 5 au Mont Givré (km 6,
    20, 35 et 48, chacune dans son dégagement à droite en montant, et le
    plateau du sommet). Sur les cartes et dans la liste des stations ; le GPS
    et l'autopilote mènent jusque sous l'abri et en repartent. Tests :
    `scripts/test-district-stations.ts`.
  - **Les voitures s'y arrêtent** : environ trois voitures sur dix de la voie
    de droite prennent la bretelle d'une aire, se garent sur une place libre
    (à côté des voitures déjà garées), restent 15 à 45 s puis repartent en
    marche arrière et reprennent l'autoroute.
  - **Modèles du joueur aux Érables** (`scripts/erables-assets.mjs`) : toutes
    les maisons sont la maison moderne (couleurs propres à chacune), l'église
    Saint-Martin est l'église en pierre, les chiens sont le chien animé.
  - **Aires de repos** aux km 5, 11 et 15, des deux côtés : bretelle
    d'entrée et de sortie, parking à places marquées, places hoverboard,
    bornes 500 kW, kiosque, bancs, poubelles, tables, arbres, lampadaires.
    Sur l'**A1 Nord**, l'**Aire des Cèdres** au **km 12**, des deux côtés
    (la même aire, bornes 500 kW « vers la ville » et « vers le quartier
    des Cèdres » ; sur la carte « Aire des Cèdres · A1 Nord km 12 »).
  - **Panneaux** : portiques verts « Les Érables » / « Centre-ville » avec
    la distance, annonce de chaque aire à 2 000 m (1 500 m vers le nord
    pour l'Aire des Cèdres : l'échangeur du km 10 est à 2 000 m) puis 500 m, bornes
    kilométriques tous les 500 m, limitation à 110 km/h, sorties annoncées
    avant l'échangeur, fin d'autoroute annoncée à 1 500 m et 500 m.
  - **Paysage** : forêts, prairies et champs (blé, colza, labours) sur un
    relief vallonné, clôture de part et d'autre.
  - Au bout, une **bretelle courbe** descend vers **Les Érables**, quartier
    résidentiel calme : arche de bienvenue, zone 30, avenue principale,
    rues en grille, une boucle, trois impasses, rond-point central,
    trottoirs et bordures, panneaux de rue, STOP, passages piétons,
    ralentisseurs, lampadaires, arbres. **83 maisons** individuelles toutes
    différentes (un ou deux étages, toit à deux ou quatre pans rouge, gris
    ou brun, garage, porche, cheminée, pelouse, allée, boîte aux lettres,
    parfois clôture, haie, fleurs, balançoire ou piscine, voiture dans
    l'allée, fenêtres éclairées le soir), une école, une église, une place
    du marché avec café et épicerie, un parc avec aire de jeux, un terrain
    de sport, un étang. Des habitants marchent (certains avec leur chien),
    des enfants courent autour de l'aire de jeux, des jardiniers arrosent ;
    quelques voitures roulent à 30 km/h et s'arrêtent aux STOP. Lumière
    chaude, musique calme et chants d'oiseaux.
  - **Route du Mont Givré** (`src/data/mountain.ts`,
    `src/game/world/MountainBuilder.ts`) : depuis le carrefour de la Rue des
    Tilleuls et de la Rue des Ormes (une ouverture dans la haie, à l'est), une
    route de montagne de **55 km** (une voie dans chaque sens, accotements,
    glissières) monte jusqu'au sommet du Mont Givré, à **1 950 m**. D'abord
    3 km de vallée, puis le flanc de la montagne, gravi en 54 traversées
    reliées par 53 lacets (rayon 36 m, numérotés comme dans les grands cols),
    avec une pente régulière de 3,7 % au plus. Limitation à 70 km/h, 40 dans
    les lacets. Sapins, rochers, jalons à neige, bornes kilométriques et
    panneaux. Au-dessus de 900 m, la neige reste toute l'année : chaussée en
    neige tassée (adhérence réduite, panneau « Chaussée enneigée »). Plus bas,
    des plaques de boue salissent la planche. Au sommet : un plateau avec
    rond-point, rambarde, chalet, longue-vue, drapeau, panneau du sommet et un
    éperon rocheux. Le paysage s'ouvre en altitude : on voit plus loin et la
    vallée apparaît dans la brume. Des **voitures** et des **hoverboards PNJ**
    (sur l'accotement, les mêmes pilotes et planches qu'en ville) montent et descendent, ralentissent dans les lacets et
    sur la neige, et s'arrêtent parfois aux stations de lavage. Le GPS et
    l'autopilote y mènent. La carte montre le relief, les lacets, les
    lavages et le sommet. La caméra reste toujours au-dessus du relief (elle
    ne passe plus sous les talus ni derrière eux), et les tronçons lointains
    sont plus légers à afficher.
  - **Pas de mur invisible** : toute la montagne se parcourt, hors de la route
    aussi (ses pentes enneigées, ses forêts, jusqu'au bord du relief
    dessiné), au sol tel qu'il est dessiné (la terre le long de la route,
    puis le relief de la montagne). Les glissières restent de vrais
    obstacles mais ont la hauteur qu'on voit : on peut sauter par-dessus.
  - **Stations de lavage manuelles** (5 : pied du mont, km 14, km 28, km 42,
    sommet) : une aire au bord de la route, un auvent, une lance haute
    pression. À l'arrêt dans l'aire, **E** lave la planche (5 $, environ 4 s,
    jets d'eau) : la neige et la boue partent. Des voitures et des
    hoverboards PNJ s'y arrêtent aussi, et on voit les jets.
  - **Neige et saleté** (`src/systems/Grime.ts`) : la neige tombe sur la
    planche (elle se couvre en 2 à 3 minutes à l'arrêt, plus lentement en
    roulant vite), la route enneigée en projette, et **elle reste sur la
    planche jusqu'à ce qu'on la lave** (la neige ne s'accumule que sur les
    hoverboards : ni le sol ni les voitures ne blanchissent). La boue et le gravier
    salissent ; seul un lavage nettoie (la pluie aide un peu). Les deux se
    voient sur la planche (la neige blanchit ses surfaces tournées vers le
    ciel, la boue tache et éclabousse les bords et le dessous) et sont gardés pour chaque planche dans la
    sauvegarde. Les chutes de neige rendent quand même la route glissante.
  - **Adhérence et physique** : la neige au sol, la neige tassée, la boue,
    le gravier et la neige sur la planche réduisent l'adhérence (affichée
    dans le HUD avec la neige et la boue de la planche). Moins d'adhérence,
    c'est une accélération et un freinage limités, plus de glisse en virage
    et une direction moins vive. Les planches à roues le sentent
    pleinement ; celles qui lévitent d'autant plus qu'elles flottent bas
    (à 5 cm comme une planche à roues, dès 70 cm seulement 40 % de l'effet). La pente compte maintenant : on ralentit en montée
    et on prend de la vitesse en descente. Les voitures roulent plus
    prudemment sur la neige (moins vite, plus de distance, accélérations
    douces).
  - **Rues des Érables texturées** : asphalte avec grain, gravillons, zones
    usées et fissures colmatées.
  - **Quartier est (Les Peupliers)** : le quartier s'étend vers l'est, au-delà
    de la boucle. La Rue des Tilleuls continue jusqu'à la Rue des Ormes ;
    s'y ajoutent la Rue des Peupliers, l'Allée des Chênes et l'Allée des
    Frênes, et 24 maisons de plus. Sur le bloc sud, face à la Rue des
    Tilleuls, se trouve le **TENZA Store Les Érables** : un petit magasin
    avec la même boutique, les mêmes râteliers et la même recharge, mais
    sans piste d'essai ni parking voitures.
  - **Chargement progressif** : l'autoroute est construite par tronçons de
    250 m (plus l'échangeur, chaque aire, la sortie et le quartier) à
    l'approche, et libérée derrière ; les maisons lointaines sont dessinées
    en version simplifiée. Les collisions, elles, sont toujours là.
  - Le GPS, l'autopilote et le maintien de voie connaissent tout le réseau
    (bretelles, aires, rues des Érables) ; la mini-carte et la grande carte
    montrent l'autoroute, l'échangeur, les aires et le quartier.
- **Neige** : un jour de jeu sur trois (J3, J6, J9…) il peut neiger — dès le
  matin ou à un changement de météo. Flocons, ciel couvert, sol qui blanchit
  peu à peu puis fond lentement ; la neige cesse quand ce jour est fini. En
  ligne, tout le monde voit la même.
- **Chaque PNJ a son allure** : conducteurs calmes, posés ou pressés (20 à
  50 km/h en ville, 60 à 150 km/h sur l'autoroute, 10 à 30 km/h aux
  Érables ; camionnettes plus lentes, taxis plus vifs), cyclistes de 13 à
  27 km/h, hoverboardeurs de 45 à 90 % de ce que leur planche peut faire.
- **Les lents à gauche, les rapides à droite** (rues de la ville) : une
  voiture plus lente que 35 km/h roule sur la voie de gauche, une plus rapide
  sur la voie de droite. **Sur l'autoroute, c'est l'inverse** : voie de droite
  de 6 à 110 km/h, voie de gauche de 110 à 220 km/h (voir *Autoroute : une
  voie lente, une voie rapide*). Après avoir
  contourné un obstacle, elle revient sur sa voie dès que c'est libre.
- **Marche arrière** : le pilote se retourne vers le sens de la marche ; la
  traînée part alors de l'autre bout de la planche, et la caméra se recentre
  dans le dos du pilote (sans saut d'image, elle tourne doucement).
- PNJ en hoverboard sur de vrais modèles de la boutique (couleurs, LED,
  hauteur de lévitation, vitesse) : ils roulent dans les voies des hoverboards
  à double sens, et certains, sur une planche de 35 km/h ou plus, sur la
  chaussée avec les voitures. Ils respectent le code de la route (feux, arrêt
  complet au STOP, distance de sécurité, piétons) et tournent aux carrefours
  (à gauche, ils laissent passer ceux qui arrivent en face). La plupart roulent
  avec l'autopilote Pro (trajectoire parfaite) ; les autres conduisent
  eux-mêmes : ils oscillent un peu et tombent parfois, restent un moment au
  sol puis repartent.
- **Des gens uniques, avec leur propre « IA »** (`src/game/engine/NpcBrain.ts`) :
  - Tenue de chacun : teinte de peau, haut (couleurs continues ou tons neutres), pantalon (jeans, noir, beige, gris…), cheveux (parfois teints), semelles, sac, bandeau, casque et vélo à leurs couleurs. Deux passants ne sont jamais habillés pareil.
  - Un prénom et un tempérament : allure, patience au feu rouge, goût des détours, curiosité, endroits préférés.
  - Une destination : rentrer chez soi (une porte de maison), aller au bureau (une porte d'immeuble), le TENZA Store (ils entrent par la porte coulissante, qui s'ouvre pour eux, regardent les planches dans les allées puis ressortent), leur voiture dans un parking TENZA (elle clignote quand ils la déverrouillent, ils montent et elle repart dans la circulation), un parc, une balade.
  - Leur chemin : à pied, pâté par pâté (quel coin, quelle rue traverser), uniquement quand les voitures ont le feu rouge. S'ils attendent plus que leur patience, ils traversent dans l'autre sens ou font un détour : deux personnes qui vont au même endroit prennent rarement le même chemin.
  - Certains sortent des portes (maisons, immeubles, magasin, voiture tout juste garée).
  - En vélo ou en planche, ils choisissent leurs virages vers un carrefour à l'autre bout de la ville. Les planchistes à court de batterie vont à une borne de trottoir, posent leur planche sur le trottoir à côté (LED qui respirent en vert), attendent la charge puis repartent quand la voie est libre.
  - Au-dessus du passant le plus proche, une étiquette indique son prénom et ce qu'il fait (« Inès · va au TENZA Store », « attend le feu », « recharge sa planche · 64 % »), en français, anglais ou espagnol.
- Passants et voitures du designer (tenza_city.blend, city_npcs.py) :
  marcheurs (sac à dos parfois), joggeurs (manches courtes, bandeau,
  semelles de couleur), cyclistes casqués sur le vélo du .blend (roues et
  pédalier qui tournent), hoverboardeurs sur les planches du jeu (plateau à
  la couleur du modèle de la boutique, LED à la sienne ; pas de Hoverboard-X,
  qui a son propre modèle). Chacun a son allure, tirée de son identifiant,
  la même pour tous les joueurs d'un monde partagé, et il est articulé :
  marche, course, pédalage, équilibre sur la planche, chutes. Les 5 PNJ de
  l'histoire sont ceux du .blend (casque à visière, tenue, outils) sur une
  planche du jeu, l'icosaèdre du .blend au-dessus d'eux. Berline, taxi,
  police (gyrophare rouge / bleu), SUV et van du .blend, roues qui tournent
  avec la distance et roues avant qui braquent dans les virages.
- Voiture de police heurtée : pas de klaxon, sirène et gyrophare 4 s.
- **Devise et unités** (Pause › Paramètres) : l'argent du jeu s'affiche dans
  n'importe laquelle des 156 devises en usage dans le monde (recherche par nom,
  code ou symbole ; taux de change indicatifs fixes, le jeu compte toujours en
  dollars), écrit à la manière de la langue choisie (« 1 074,02 € »,
  « ¥180,237 », pas de centimes pour le yen) ; les autres dollars et pesos
  gardent leur signe ($CA, MX$…). Unités métriques (km/h, km, m, cm) ou
  impériales (mph, miles, pieds, pouces) : compteur, panneau de limitation,
  autonomie, distances, boutique, défis, notifications ; en impérial le
  régulateur et l'autopilote avancent de 1 mph par appui. Partout : HUD,
  boutique, atelier, assurances, cadeaux (montant saisi dans la devise
  choisie), crédit, recharge, statistiques. Les panneaux 3D de la ville
  restent en km/h. Code : `src/utils/units.ts`.
- **Klaxon (K)**, en roulant : celui du board (le TENZA d'origine, ou l'un des
  44 sons achetés dans la boutique › Personnalisation › Klaxon — 29 sons
  rigolos et 15 vrais klaxons de voiture, dont La Cucaracha —, à écouter
  avant l'achat, propre à chaque planche). Les gens et les voitures à une
  dizaine de mètres le comprennent : les passants tournent la tête et
  s'écartent, les cyclistes et hoverboardeurs devant se rangent et
  ralentissent un instant, la voiture de devant met son clignotant et change
  de voie si l'autre voie est libre. Il dure tant que K est maintenue : le
  klaxon d'origine fait « tu-tuuuut » jusqu'au relâchement, un son de la
  boutique se répète ; un appui bref joue le son en entier. Tenu, il est
  entendu à nouveau toutes les 1,2 s (les gens et les voitures qui arrivent
  le comprennent aussi), et les autres joueurs l'entendent durer autant.
- **Sons enregistrés** (`src/assets/sounds/`, `src/utils/soundSamples.ts`) :
  klaxons des voitures (deux sons, choisis au hasard) et des camionnettes
  (deux autres), sirène de police (enregistrement répété le temps voulu),
  les voitures (quatre enregistrements du joueur) : le **démarrage** quand
  une voiture repart après un feu, un stop ou un vrai arrêt, ou sort d'un
  parking, près du joueur (une à la fois, la plus proche) ; le **moteur** de
  la voiture qui roule le plus près, en boucle, plus aigu avec sa vitesse ;
  le **ralenti** des voitures garées dans les aires de repos, quand on est
  juste à côté ; le **souffle** quand une voiture et le joueur se croisent
  ou se doublent à plus de 58 km/h d'écart, à moins de 7 m. Et le
  bourdonnement des Hoverboard-X (VOLT-X, RIDE-X) en boucle, plus aigu et
  plus fort avec la vitesse (ses médiums relevés : le grave pur ne passe pas
  dans les haut-parleurs de téléphone). Le silence au début des enregistrements est
  coupé ; tant qu'un son n'est pas chargé, le son synthétisé d'avant joue.
- **Clignotants** des voitures : avant et pendant un changement de voie, et à
  l'approche d'un carrefour où elles vont tourner (aussi vus des autres
  joueurs).
- **Voitures et PNJ rapides sur l'autoroute** : arrivées à la porte est, la
  moitié des voitures continuent sur la route d'accès, prennent la bretelle
  à 70 km/h, mettent le clignotant et cèdent le passage avant de s'insérer
  dans la voie de droite. Vers la ville, environ un tiers sortent à
  l'échangeur : clignotant à droite, voie de droite, ralentissement, boucle,
  pont puis retour en ville. Au bout de l'autoroute, elles descendent vers
  Les Érables et circulent dans ses rues ; d'autres en repartent. Les hoverboardeurs sur une planche de 75 km/h
  ou plus font de même (on en croise sur l'anneau, sur les bretelles et sur
  les avenues qui y mènent), jusqu'à 130 km/h sur l'autoroute.
- Trafic : les voitures marquent l'arrêt aux STOP et repartent quand le
  boulevard, le carrefour et le passage piéton sont libres ; un groupe de
  voitures bloquées depuis longtemps disparaît dans un éclair et les voitures
  réapparaissent ailleurs sur la route.
- Carte (minimap et grande carte) : routes illustrées (trottoirs, grands axes,
  lignes, voies des hoverboards, passages piétons, feux en couleur réelle,
  panneaux STOP), noms des rues et avenues, bornes de recharge, liste des
  bornes les plus proches.
- Jour/nuit, météo (dégagé, pluie, brouillard), routes mouillées,
  éclairage des rues et de l'autoroute, phares du hoverboard avec faisceau
  projeté sur la route (portée selon la planche et le niveau de phares).
- Batterie par planche, recharge facturée au kWh (22 → 500 kW), atelier de
  réparation, économie, défis journaliers, statistiques et odomètre, assurance
  (Eco Basic 20,39 $, Confort Pro 44,39 $, Elite Ultra 190,79 $ HT + taxes,
  autopilote Basic / Advanced / Pro inclus ; prélèvement toutes les 30 min de
  jeu avec préavis 5 min avant ; absent du jeu : prélèvement tous les 7 jours,
  15 % moins cher ; historique, résiliation possible seulement après le 2e
  prélèvement ; Elite Ultra : −45 % sur tous les achats et recharge
  gratuite), **crédit** (voir ci-dessous), autopilote
  basic/advanced/pro avec GPS, minimap et grande carte.
- Comptes en ligne ou locaux (mots de passe hachés) et mode invité, tutoriel
  **interactif** en 12 étapes : un panneau en bas de l'écran, le jeu continue
  derrière (il n'est plus mis en pause) ; chaque étape donne un objectif à
  réaliser en jouant (« À toi : avance de 15 m », atteindre 15 km/h, freiner
  jusqu'à l'arrêt, régén Q, changer de vue, boost, borne de recharge, maintien
  de voie J, destination sur la carte / autopilote) avec une barre de
  progression ; l'étape se coche toute seule et passe à la suivante. Les étapes
  boutique, multijoueur et défis se lisent puis « Suivant » ; « Passer l'étape »
  et « Passer » restent possibles, ainsi que les commandes vocales « suivant /
  précédent / passer » (bouton Voix). Objectifs : `src/systems/tutorialGoals.ts`
  (testés par `scripts/test-tutorial.ts`),
  interface en français, anglais, espagnol, allemand et japonais.

## Planche usée : feu, hôpital et dettes

Sous **15 % de santé**, un hoverboard ne lévite plus : il frotte la route
(plus lent, des étincelles derrière). Roulé ainsi, il se met à **fumer**, et
on ne peut plus l'arrêter : environ 40 s plus tard (plus tôt si l'on roule
vite, jusqu'à 2 fois plus tôt à 30 km/h et plus), il **prend feu**, brûle 10 s,
puis reste brûlé (0 %). Les planches sur roues et les indestructibles ne
brûlent pas.

- **Encore dessus** quand elle prend feu, ou à moins de 1,6 m des flammes à
  pied : on **meurt**. Facture de l'hôpital : **1 000 $**, −5 % avec
  l'assurance Essentielle, −10 % avec Confort, −68 % avec Élite. On revit
  au point de départ une fois la facture réglée (tout de suite ou plus tard).
- **Descendu à temps** : TENZA Assistance remorque et répare la planche à
  neuf : 1 000 $ **plus 20 %** (les planches les moins chères) **à 98 %**
  (les plus chères), selon le prix de la planche.
- Chaque facture se paie tout de suite, ou **plus tard** : elle devient une
  **dette qui monte de 12 % par jour de jeu** (20 min de jeu), à rembourser
  dans **HoverBank** (onglet Crédit, section Dettes).

### Stations-service

Quatre **stations TENZA** en ville (⛽ sur la carte). Des voitures de la
circulation y entrent, s'arrêtent à une pompe ; le conducteur sort, met le
pistolet, fait le plein, remonte et repart quand la rue est libre. En ligne,
tout le monde voit les mêmes voitures aux mêmes pompes. Données :
`src/data/gasStations.ts` ; bâtiments : `GasStationBuilder.ts` ; voitures :
`TrafficSystem.ts` ; conducteurs et tuyaux : `GasLife.ts`.

### Hôpital TENZA et santé du joueur

L'**Hôpital TENZA** occupe un pâté de maisons du centre-ville, juste à
l'ouest du départ (croix rouge sur la carte) : un bâtiment blanc de quatre
étages, l'entrée « URGENCES » sous un auvent, un parvis avec bancs et
jardinières. Après la mort, une fois la facture réglée (tout de suite ou en
dette), on **réapparaît devant l'hôpital**, à 100 % de santé, la planche à
côté.

- **Santé du joueur** (cœur et barre sous l'horloge) : chaque chute coûte
  **3 %**, **6 %** pour une grosse chute (choc à 20 km/h ou plus,
  mauvaise réception). À **0 %**, on s'évanouit : facture de l'hôpital
  (1 000 $, réduite par l'assurance comme pour le feu).
- **Soins** : à pied devant les portes de l'hôpital, **E** : les blessures
  sont soignées, **10 $ par % manquant** (−5 % / −10 % / −68 % avec
  l'assurance), payés tout de suite ou en dette.

## Crédit

Assurances › **Crédit** : empruntez de 5 000 $ jusqu'à votre plafond (5 % de
frais), un crédit à la fois, à rembourser sous **2 jours de jeu** (un jour de
jeu = 20 min de jeu, le cycle jour/nuit ; le temps s'arrête dans les menus).

- Remboursé à temps (bouton *Rembourser*, ou prélevé tout seul à l'échéance
  si l'argent est là) : le plafond monte de 10 000 $, de 5 000 $ jusqu'à
  55 000 $, et on peut réemprunter tout de suite.
- Non remboursé : ce qui a été acheté avec le crédit dans la boutique
  (planches, accessoires, chargeurs, améliorations,
  personnalisations) est repris, l'argent du crédit non dépensé est saisi,
  le plafond revient à 5 000 $ et plus de crédit pendant 2 jours de jeu.
- Préavis 5 min de jeu avant l'échéance ; historique des crédits.

## Musique

- Bande-son (dossier `public/music`) : *Midnight Apex Slide*, *After Hours
  Rush* et *Nitro Bounce* sont la musique de fond des menus (démarrage,
  connexion, pause) et les morceaux de base du lecteur (touche **G**) ; on peut
  toujours importer ses MP3 : ils sont enregistrés dans le navigateur
  (IndexedDB) et reviennent dans la liste à la visite suivante. La radio et
  le « synthé infini » ont été retirés.
- **Liens de musique dans Sonix** (téléphone › Sonix › « Liens de musique ») :
  on colle un lien de n'importe quelle plateforme, avec un nom facultatif ;
  la liste (60 liens) reste dans le navigateur. **YouTube / YouTube Music,
  Spotify, SoundCloud, Deezer, Apple Music, Vimeo et Mixcloud** jouent dans le
  jeu par **leur lecteur officiel intégré** (sans clé d'API ; Spotify et Apple
  Music ne donnent qu'un extrait de 30 s si l'on n'est pas connecté à son
  compte dans ce navigateur) ; un **fichier audio** (.mp3, .m4a, .ogg, .wav,
  .flac…) joue tel quel ; **tout autre lien** (Bandcamp, Tidal, Amazon
  Music…) est gardé et s'ouvre sur son site dans un nouvel onglet. Le lien
  joue dans un **mini lecteur** (sous la mini-carte) qui reste quand on ferme
  Sonix : réductible (la musique continue), ✕ pour arrêter ; le lecteur du
  jeu se met en pause, et repartir le lecteur du jeu (ou allumer la télé de
  la maison) arrête le lien. **La musique sort toujours du hoverboard** :
  le lecteur du jeu est placé sur la planche (Web Audio, panoramique et
  distance, même en pause) ; pour un lien, le volume suit la distance
  caméra – planche avec le même modèle (`src/utils/musicDistance.ts` :
  plein volume jusqu'à 8 m, ~30 % à 26 m) pour YouTube (API du lecteur,
  `setVolume`), SoundCloud, Vimeo et les fichiers audio ; Spotify, Deezer,
  Apple Music et Mixcloud n'ont pas de réglage de volume dans leur lecteur
  intégré (volume fixe). **Planche éteinte : la musique s'arrête** (lecteur
  du jeu en pause, lecteur du lien rangé : « Planche éteinte… ») et reprend
  quand on la rallume (un fichier audio là où il en était, un lecteur
  intégré au début). Code : `src/systems/musicLinks.ts`,
  `src/systems/linkMusic.ts`, `src/components/LinkMusicDock.tsx` ; tests
  `scripts/test-phone.ts`.
- Barre « Musique du menu » (en bas à gauche des menus) : titre, progression
  (cliquable), précédent / suivant et bouton muet (mémorisé), sur un fond
  kaléidoscope qui change de motif toutes les 7 s.
- En jeu, la musique sort du hoverboard : son spatialisé placé sur la planche
  (plein volume en roulant, atténué et orienté quand on s'en éloigne à pied).
- App TENZA › **Appeler**, loin de la planche : elle vole jusqu'au joueur (planche lointaine :
  disparition dans un flash puis retour par les airs).

## Feux de circulation

Chaque carrefour intérieur (361) a ses **quatre feux** : un par arrivée, sur le
coin de trottoir à droite avant le carrefour, face à la circulation, au niveau de
la ligne d'arrêt (mât, tête trois feux à panneau blanc, répétiteur à hauteur des
yeux, boîtier piéton). Les plus proches utilisent le modèle du designer
(`public/models/feu-de-circulation.glb`, 4 à 24 selon la qualité), les autres une
version légère ; les lentilles allumées suivent toujours l'état logique.

- **Contrôleur par carrefour** (autour du joueur) : vert 20 s → orange 3 s →
  rouge intégral 2 s → l'autre axe. Jamais deux verts qui se croisent.
- **Adapté au trafic** : vert prolongé jusqu'à +12 s si des voitures arrivent et
  que personne n'attend en face ; écourté (8 s minimum) si personne ne vient et
  que l'autre route attend — jamais pendant qu'un piéton traverse.
- **Feux piétons** (2 par mât) : bonhomme vert seulement si le rouge des voitures
  dure assez pour traverser. Les piétons attendent au rouge, traversent au vert.
- **Mode clignotant** (orange) : carrefour désactivé, et les rues extérieures de
  1 h à 5 h ; voitures et piétons cèdent le passage.
- **Voitures** : à l'orange elles s'arrêtent si c'est faisable normalement, sinon
  elles passent ; freinage progressif jusqu'à la ligne, file sans contact,
  redémarrage doux, et jamais engagées sans place de l'autre côté.
- **Joueur** : « ATTENTION : FEU ROUGE » quand un feu rouge approche — un simple
  avertissement, les commandes restent libres.

## Noël dehors

Pendant la saison (du 20 novembre au 6 janvier ; **Pause › Paramètres ›
Interface › Décorations de Noël en ville** : Auto, Toujours ou Jamais,
`src/game/world/ChristmasDecor.ts`) :
- en ville, des guirlandes lumineuses enroulées autour des arbres des rues
  et des parcs, d'autres tendues au-dessus des rues du centre entre les
  lampadaires, et un grand sapin décoré (guirlandes, étoile dorée, cadeaux)
  dans chaque parc ;
- aux Érables, des guirlandes sous le bord du toit de chaque maison, les
  arbres des jardins illuminés de toutes les couleurs, des bonshommes de
  neige dans un jardin sur trois et un grand sapin sur le rond-point ;
- les guirlandes scintillent et brillent davantage la nuit.

## Mode tournage

Pour filmer un trailer (`src/game/cinematic.ts`) : **F9** cache toute
l'interface (compteur, carte, notifications, téléphone, X-REMOTE, chat).
Seule une petite étiquette s'affiche 2 secondes quand le mode démarre ou que
le plan change. **F10** passe au plan de caméra suivant (et active le mode s'il
ne l'est pas). Après le dernier plan, on revient à la caméra normale, toujours
sans interface. F9 quitte le mode. On peut aussi le lancer depuis **Pause ›
Paramètres › Interface › Mode tournage**. Sur écran tactile, deux petits
boutons discrets dans le coin remplacent F9 et F10.

Plans autour du pilote (on continue à rouler pendant qu'ils filment) :
- **Orbite** : la caméra tourne lentement autour du pilote ;
- **Travelling latéral** : au ras de la route, à côté de la planche ;
- **Face au pilote** : devant lui, il arrive vers la caméra ;
- **Passage** : une caméra posée au bord de la route, le pilote passe, puis elle
  se replace plus loin ;
- **Drone** : haut derrière le pilote, en montant doucement.

Plans sur le monde (le décor se charge autour de la caméra) :
- **Le sommet du Mont Givré** : tour du plateau, avec le chalet, le drapeau et
  la vallée ;
- **Vol le long de la route du Mont Givré** : au-dessus des lacets, depuis
  l'endroit où se trouve le pilote ;
- **Travelling sur l'autoroute A1** ;
- **La ville vue du ciel**.

La caméra reste toujours au-dessus du sol et devant les bâtiments. La caméra libre (F8 / B) peut monter jusqu'à 1 500 m au-dessus du sol sous elle, partout, y compris au sommet du Mont Givré. Pour un plan
du soir ou de nuit, change l'heure avec **Y** avant de filmer.

## Menu pause

Style steampunk : cadre de laiton riveté sur une ville à vapeur illustrée
(tour de l'horloge, cheminées fumantes, dirigeable), boutons-plaques à
médaillon de laiton et écran turquoise, onglets Menu / Paramètres /
Commandes, et la musique du menu dans un cylindre de laiton sous le panneau.

**Thème de Noël** (Paramètres › Interface › Thème du menu : Auto / Noël /
Classique ; « Auto » l'active du 20 novembre au 6 janvier) : neige qui tombe
sur la ville à vapeur, neige sur les toits, sapin décoré avec ses cadeaux,
guirlande lumineuse qui clignote le long du cadre et ruban « Joyeux Noël »
à côté du titre (`src/components/christmas.tsx`).

Sous le titre : la version du jeu et le jour de sa construction (« TENZA HOVER - v2.10 (12 oct. 2026) »). Le numéro vient du champ `version` de `package.json`, relevé à chaque mise à jour ; `vite.config.ts` l'écrit dans le jeu avec la date du build (`src/version.ts`).

## Qualité graphique

Pause › Paramètres : **LIGHT** (portables, sans ombres), **STANDARD**,
**HIGH**, **ULTRA**. Densité du trafic et des piétons réglable.
`Afficher FPS / télémétrie` affiche FPS, draw calls et triangles.

**Ordinateurs faibles** (tant que le joueur n'a pas choisi sa qualité) :

- Premier lancement : le jeu lit la machine (processeurs, mémoire, carte graphique). Rendu logiciel (SwiftShader, llvmpipe…) ou 2 cœurs / 2 Go → **MOBILE** ; 4 cœurs et 4 Go ou moins, ou graphismes Intel HD / UHD → **LIGHT** ; sinon STANDARD.
- Résolution dynamique sur **tous les appareils** : sous 40 i/s pendant 3 s, la résolution baisse d'un cran (jusqu'à 0,6) ; au-dessus de 55 i/s, elle remonte.
- Encore sous 26 i/s pendant 5 s à la plus basse résolution : la qualité baisse d'un cran (ULTRA → HIGH → STANDARD → LIGHT → MOBILE), avec un message ; 8 s de répit après chaque changement. Si le joueur a choisi sa qualité, le jeu le lui suggère seulement (une fois).
- Code : `src/game/engine/quality.ts` (`weakHardwareQuality`, `AutoQuality`, `DynamicResolution`), testé par `scripts/test-touch.ts`.

## Ciel (skybox)

Trois ciels peints, panoramas 360° de 2048 × 1024 px (`public/sky/`) :
**matin** (lever de soleil rose et pêche), **midi** (bleu vif, nuages
blancs), **soir** (coucher de soleil violet et orange), avec de fines
traînées néon cyan et vert à l'horizon. Sur MOBILE et LIGHT, des versions
1024 × 512 plus légères. Les images sont chargées une seule fois.

- Pause › Paramètres › Graphismes › **Ciel** : **Auto** (selon l'heure du
  jeu : matin de 5 h à midi, midi de 12 h à 18 h, soir de 18 h à 5 h, en
  fondu d'une heure de jeu, environ 50 s), **Matin**, **Midi**, **Soir**
  (toujours ce ciel, plus sombre la nuit) ou **Classique** (l'ancien ciel en
  dégradé). Sauvegardé avec la partie.
- La nuit, en Auto, le ciel du soir reste discret derrière les étoiles et la
  lune. Le soleil du jeu (qui suit l'heure) est dessiné par-dessus : le
  soleil peint de l'image de midi a été retiré.
- Le brouillard au loin et la lumière du ciel prennent un peu la couleur de
  l'image ; les nuages dessinés sont plus discrets (les images ont les
  leurs) ; la pluie, le brouillard et la neige grisent le ciel comme avant.
- Code : `src/data/skybox.ts` (heures, testé par `scripts/test-skybox.ts`),
  `src/game/engine/Environment.ts` (dessin).

## Sauvegarde

Sauvegarde automatique (toutes les 15 s, après chaque changement important et
à la fermeture) dans `localStorage` sous la clé
`TENZA_HOVER_SAVE_V1_<UTILISATEUR>` (`…_GUEST` en invité). Le format est
versionné (`{ version, savedAt, state }`) : les anciennes sauvegardes sont
migrées, les valeurs invalides corrigées, et une sauvegarde illisible est
copiée dans `…_CORRUPTED_BACKUP` avant de repartir des valeurs par défaut.
**On revient comme on est parti** : même endroit, même direction, même
hauteur (étage de la maison, sommet du Mont Givré : la hauteur gardée va
jusqu’à 4 000 m), et à pied si on était à pied, la planche posée là où on
l’avait laissée (`parkedBoard`, vérifié au chargement ; une place bloquée ou
trop loin : la planche à côté du joueur).

## Architecture

```
src/
  App.tsx                 état du jeu, fenêtres, actions clavier, autosave
  game/
    Game3D.tsx            pont React ↔ moteur
    engine/               GameEngine (boucle, orchestration), physique,
                          collisions (grille spatiale), caméra, entrées,
                          environnement (ciel, météo, lumières), trafic,
                          piétons/PNJ, orbes, autopilote, joueur, effets
    world/                génération de la ville (géométrie fusionnée par
                          chunk, InstancedMesh), autoroute, stations,
                          textures procédurales, feux
  systems/                GameRules (règles pures), SaveSystem,
                          AccountSystem, télémétrie
  data/                   hoverboards, accessoires, chargeurs, améliorations,
                          défis, stations, bornes de rue, PNJ, constantes et
                          noms de rues du monde, portes des immeubles
                          (cityLots), TENZA Store et leurs parkings
  multiplayer/            protocole, transports (claude.ai, serveur, onglets),
                          amis, interpolation, service multijoueur
  components/             HUD, cockpit, minimap, fenêtres (menu pause steampunk)
  utils/                  audio, i18n, statistiques, navigation, assurance
scripts/test-rules.ts     tests des règles de jeu (npm test)
scripts/test-planner.ts   trajets d'autopilote, balades et sorties vérifiés (npm test)
scripts/test-autopilot.ts décisions de l'autopilote : balade, sortie, voies, STOP (npm test)
scripts/test-traffic.ts   STOP et feux, bouchons, klaxon, clignotants, tracés des bretelles (npm test)
scripts/test-lanekeep.ts  maintien de voie : ville, autoroute, angle mort (npm test)
scripts/test-riders.ts    virages des PNJ aux carrefours, cédez-le-passage (npm test)
scripts/test-npc.ts       tenues et personnalités des PNJ, portes, itinéraires, bornes, parkings TENZA (entrées / sorties des voitures), 10 et 15 min de ville simulée (npm test)
scripts/test-multiplayer.ts codes ami, validation, amitiés, fluidité, relais WebSocket, deux joueurs complets (npm test)
scripts/voltx-asset.mjs   modèle 3D de la TENZA VOLT-X (son .glb → src/assets/models/voltXModel.ts)
scripts/ridex-asset.mjs   modèle 3D de la TENZA RIDE-X (son .glb → src/assets/models/rideXModel.ts)
scripts/pilot-asset.mjs   modèle 3D du pilote (son .glb → src/assets/models/pilotModel.ts)
scripts/city-assets.py    voitures, passants et PNJ du .blend (bpy : tenza_city.blend + city_npcs.py
                          → src/assets/models/cityModels.ts)
server/mpRelay.ts         relais multijoueur du serveur de jeu (WebSocket /mp)
docs/AUDIT.md             audit du projet d'origine
```

Le moteur Three.js tourne hors de React : React lit l'état via une référence,
reçoit un résumé de simulation 4 fois par seconde et des événements
(collision, chute, collecte…) ; les valeurs rapides du HUD (vitesse,
équilibre…) passent par un store de télémétrie à 20 Hz.

En console du navigateur, `__TENZA_DEBUG__()` renvoie FPS, temps de
simulation/rendu, draw calls, triangles, position et vitesse.
