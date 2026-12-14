# Archives ASCII

## Lancer le projet

Il faut Node.js.

```
npm install
npm run dev
```

Ouvre ensuite l'adresse affichée dans le terminal.

## Organisation

```
src/
  main.jsx                     point d'entrée
  App.jsx                      assemble l'application
  App.css                      styles
  constants.js                 réglages
  components/
    TopBar.jsx                 ligne du haut (année, mode d'emploi)
    Stage.jsx                  la scène : médias révélés, superposés
    Timeline.jsx               frise des années (à droite)
    Caption.jsx                légende sous la scène
    KeyStrip.jsx               bande des 17 touches (en bas)
    format.js                  petits outils de texte
  img/                         lien vers « 00 TYG ARCHIVES by year » (disque externe)
  data/
    years.js                   liste les fichiers de img/ et les range par année
  hooks/
    useKeyboard.js             clavier d'ordinateur
    useMidi.js                 clavier MIDI
    useWheelRepeat.js          défilement des années
  state/
    archivesReducer.js         état de l'application et ses actions
```

## Jouer

- Tenir une touche (a w s e d f t g y h u j k o l p ;) : joue son média.
  Relâcher la touche arrête immédiatement l'audio ou la vidéo ; l'archive reste dans le flux.
- Plusieurs touches : chaque média reste visible ou en lecture tant que sa touche reste enfoncée.
- ↑ ↓ ou pitch bend : traverser les années. z / x : médias suivants.
- Cliquer une fois active le son des vidéos.

## Fonctionnement

1. Une entrée (clavier, souris, MIDI) envoie une action au reducer.
2. Le reducer calcule le nouvel état.
3. Les composants affichent cet état.

Pour ajouter des médias, dépose les fichiers dans `src/img/<année>/` (les
sous-dossiers sont parcourus). Seuls les jpg, png, gif, webp, mp4, mov et m4v
sont affichés. Un fichier posé directement dans `src/img/` prend l'année écrite
dans son nom (`30.08.1985`, `2026-10-26`, `19850519`), sinon il va dans `sans-date`.

La liste des fichiers est fabriquée par un petit plugin dans `vite.config.js`.
Les fichiers sont servis directement depuis `src/img/` : utilise `npm run dev`
(`npm run build` ne copie pas l'archive).

## Médias sur le disque externe (v4)

Aucun média n'est dans le projet : ce sont des **liens symboliques** vers le disque
externe **TYG-eikon**, dossier `all-years`, rangé par année :

```
/Volumes/TYG-eikon/all-years/<année>/IMG     photos
/Volumes/TYG-eikon/all-years/<année>/VIDEO   vidéos
/Volumes/TYG-eikon/all-years/<année>/AUDIO   enregistrements du sampler
/Volumes/TYG-eikon/all-years/0000/…          sans date

src/img              →  /Volumes/TYG-eikon/all-years
src/audio/originaux  →  /Volumes/TYG-eikon/all-years
```

- Les photos et vidéos sont lues directement sur le disque. Les copies légères
  optionnelles de `src/img-web/` sont préférées quand elles sont disponibles ; sinon
  le fichier original reste le secours. Les fichiers audio de `AUDIO/` sont ignorés
  par la galerie.
  Les dossiers techniques (`@eaDir`, `#recycle`, fichiers `._…`) sont ignorés.
- Le sampler lit ses sons **directement dans les .wav / .flac de `<année>/AUDIO`** :
  seules les 10 secondes utiles sont téléchargées (voir `src/audio/decoupe.js`).
  La liste des passages (n° | `<année>/AUDIO/fichier` | moment) est dans
  `src/audio/extraits/<année>.txt` : c'est là qu'on change un son.
- Chaque année prend ses sons **dans son propre dossier** `<année>/AUDIO`
  (`0000/AUDIO` pour sans-date). `npm run dev` refait les listes tout seul, au
  démarrage et à chaque .wav / .flac ajouté ou supprimé : il suffit de recharger la page.
  Les passages choisis à la main et toujours valables sont gardés.
  (`npm run extraits` fait la même chose à la main, sans lancer le site.)
- Brancher le disque **avant** de lancer le site. Disque absent : le site démarre
  quand même, mais sans images ni sons (message dans le terminal).
- Ne pas renommer le disque ni le dossier `all-years` : les liens s'arrêteraient.
- Ajouter des photos : les mettre sur le disque, dans `all-years/<année>/IMG/`.
- Ajouter des vidéos : les mettre dans `all-years/<année>/VIDEO/`. À l'indexation,
  les vidéos longues deviennent des segments virtuels consécutifs de 20 secondes.
  Elles pointent toutes vers le même fichier ; aucun média n'est dupliqué.
- Refaire un lien (si besoin) :
  `ln -s "/Volumes/TYG-eikon/all-years" src/img`
  `ln -s "/Volumes/TYG-eikon/all-years" src/audio/originaux`
- `npm run build` ne copie rien : `dist/media` et `dist/audio` sont des liens vers le
  disque. Pour mettre en ligne, envoyer `dist/` en suivant les liens (ex. `rsync -L`).

## Index et chargement des médias

L'index visuel est persistant dans `.cache/archive-index.json`. Il contient les
chemins, tailles, dates, durées vidéo et l'état des copies légères. Au démarrage,
Vite charge cet index immédiatement, puis vérifie les changements en arrière-plan.
Un fichier inchangé n'est ni rouvert ni reprobe.

Commandes :

```
npm run index         # index incrémental, sans transcodage
npm run index:force   # reprobe tous les fichiers
npm run index:verify  # somme SHA-256 complète (lent, diagnostic/migration)
npm run stats         # état complet image/vidéo/audio par année
npm run stats:missing # seulement les années incomplètes/exclues
npm run --silent stats:json # même rapport en JSON pur
npm run medias        # WebP et vignettes, incrémental
npm run medias:videos # mêmes choses + vidéos H.264 720p fast-start
npm run audio:clips   # clips sampler M4A/AAC de 10 s, incrémental
npm run audio:clips -- 2026 # génération d'une seule année
npm run cache:local -- --output "/Users/partage/Archives local"
# Remplacer les anciennes vidéos produites par avconvert :
npm run cache:local -- --force-videos
# alias : npm run index:local -- --output "/Users/partage/Archives local"
```

`index` dépend de `ffprobe` pour connaître la durée des nouvelles vidéos. S'il n'est
pas disponible, la vidéo reste indexée comme un seul élément ; l'index peut être
complété après installation avec `npm run index:force`.

Le navigateur ne précharge que la fenêtre de 17 touches, quelques voisines, et au
plus deux métadonnées vidéo. Les décodages restent en cache mémoire pour la session.
Pour les segments virtuels de 20 secondes, le lecteur cherche directement le début
dans le fichier servi par plages, puis s'arrête à la fin et garde la dernière image.

Sur le clavier MIDI Akai, les 76 touches sont un **aperçu de l'année entière**,
pas une pagination. Si une année contient plus de 76 moments représentatifs, le
système répartit les choix dans 76 fenêtres chronologiques égales. Une vidéo est
d'abord réduite à 2–4 extraits représentatifs répartis dans sa durée, afin qu'elle
ne monopolise pas les touches. Les réglages manuels permettent de modifier ce
nombre. Les années avec moins de 76 moments répètent leurs représentants de façon
régulière afin que les 76 touches restent jouables.

Les dérogations éditoriales se mettent dans `media-index.overrides.json`, par chemin
source exact :

```json
{
  "version": 1,
  "sources": {
    "2026/VIDEO/longue.mov": {
      "exclude": false,
      "posterTime": 42,
      "overviewMax": 5,
      "segments": [
        { "in": 10, "out": 30, "label": "ouverture" },
        { "in": 90, "out": 110, "label": "finale" }
      ]
    }
  }
}
```

`overviewMax` fixe le nombre maximal d'extraits représentatifs qu'une même vidéo
peut occuper dans l'aperçu MIDI. Sans réglage, la limite est de 2 pour une vidéo
de moins de 2 minutes, 3 jusqu'à 20 minutes, puis 4. Les segments vidéo repartent
du début tant que la touche reste appuyée, comme les extraits audio.

Sur les 76 touches MIDI, une année conservée ne contient jamais de touche vide :
les représentants sont répartis sur les 76 positions, puis répétés régulièrement
si l'année en compte moins. La musique reste indépendante : chaque note MIDI peut
déclencher un extrait audio différent.

La section `years` de `media-index.overrides.json` retire les années trop pauvres.
Par défaut, une année doit contenir au moins 4 fichiers sources et 1 image. Les
tableaux `include` et `exclude` permettent d'imposer une exception :

```json
{
  "years": {
    "minimumMedia": 4,
    "minimumImages": 1,
    "include": ["1994"],
    "exclude": ["2002"]
  }
}
```

Les années totalement absentes de l'archive ne sont plus ajoutées comme trous
dans la frise. Elles ne sont donc plus sélectionnables.

Les originaux restent la source de vérité. L'index, les dérivés et les fichiers
temporaires peuvent être supprimés et reconstruits.

Seules les sources rangées dans les dossiers attendus sont indexées :

- `<année>/IMG` pour les images ;
- `<année>/VIDEO` pour les vidéos ;
- `<année>/AUDIO` pour les extraits audio.

Les dossiers techniques et de sortie commençant par `.`, `@`, `#` ou `_`
(notamment `_OUT`) sont ignorés. Relancer `npm run cache:local` supprime du cache
local les dérivés qui ne sont plus dans cet index ; `--force-videos` n'est pas
nécessaire pour reprendre le travail.

`npm run audio:clips` lit les positions de `src/audio/extraits/<année>.txt`,
génère un M4A/AAC de 10 secondes par touche dans `src/audio/clips/`, puis écrit
`.cache/audio-clips-index.json`. Une source ou une position inchangée n'est pas
réencodée. Relancer la commande reprend après une interruption.

Le sampler utilise d'abord le clip préconverti. Si celui-ci manque, n'est plus
valide ou ne se décode pas dans le navigateur, il extrait encore la plage depuis
le WAV/FLAC original.

## Cache local pour débrancher le disque

`npm run cache:local -- --output "/chemin/choisi"` construit un cache de lecture
autonome à cet emplacement : copies WebP 1600 px, vignettes, vidéos H.264 720p
fast-start et clips audio M4A. La commande indexe d'abord l'archive, génère les
versions absentes, puis vérifie qu'aucun média n'est resté sans copie locale avant
d'activer ce cache.

Le chemin choisi est sauvegardé dans `.cache/local-media-cache.json`. Au prochain
démarrage, l'application utilise ces fichiers locaux et n'attend plus le disque
externe. Le script `installation/start-serveur.sh` ne demande le disque que si ce
cache n'est pas prêt.

Pour intégrer des changements :

1. rebrancher le disque externe ;
2. relancer exactement la même commande `cache:local -- --output ...` ;
3. attendre la validation finale, puis débrancher le disque.

La resynchronisation est incrémentale : les dérivés dont la source, la taille, la
date ou la position audio n'ont pas changé sont conservés. Les originaux du disque
restent la source de vérité ; le cache local peut être supprimé et reconstruit.

## Installation sur le Mac du kiosque

Copier le modèle de configuration dans le dossier `installation/`, puis adapter
les chemins :

```
cp .env.example installation/.env
```

Le fichier `installation/.env` reste hors Git. Il peut définir notamment :

- `ARCHIVE_MEDIA_DIR` : racine de l'archive externe ;
- `ARCHIVE_AUDIO_DIR` : racine des dossiers `AUDIO` ;
- `ARCHIVE_LOCAL_CACHE_DIR` : emplacement autonome sur le Mac ;
- `TYG_PROJECT_DIR` : racine du projet, si elle n'est pas le parent du dossier
  `installation/` ;
- `TYG_URL`, `TYG_CHROME_APP`, `TYG_CHROME_PROFILE` : lancement du kiosque Chrome.

Lanceurs disponibles :

```
installation/start-serveur.sh       # cache local si prêt, sinon attente du disque
installation/synchroniser-cache.sh   # replug du disque puis mise à jour incrémentale
installation/start-chrome.sh        # Chrome kiosque avec URL et profil configurés
installation/installer-demarrage.sh # remplace les anciens lanceurs de connexion
```

Le cache peut ainsi rester sur le Mac et être mis à jour seulement lorsque le
disque externe est branché.

Pour une conversion longue lancée par SSH, `synchroniser-cache.sh` utilise une
session processus détaché avec `nohup` et `caffeinate` :

```
installation/synchroniser-cache.sh
installation/synchroniser-cache.sh --force-videos
installation/synchroniser-cache.sh status
installation/synchroniser-cache.sh tail
installation/synchroniser-cache.sh stop
```

La conversion reste active après la fermeture du SSH. `tail` affiche la
progression et peut être quitté avec `Ctrl+C` sans arrêter le travail. Le journal est
`~/Library/Logs/TYG-cache.log`; son état est dans
`~/Library/Logs/TYG-cache.status`.

`start-chrome.sh` est également un superviseur permanent : il relance Chrome
après un arrêt normal ou un crash et remet Google Chrome au premier plan si une
autre application prend le focus. Pour une intervention manuelle :

```
touch ~/.tyg-kiosk-maintenance   # suspend le retour automatique au premier plan
rm ~/.tyg-kiosk-maintenance      # réactive la protection
```

Le redémarrage après fermeture reste actif même pendant la maintenance. Pour
modifier le délai de contrôle, définir `TYG_KIOSK_REFOCUS_INTERVAL` dans
`installation/.env`. `TYG_KIOSK_REFOCUS_COOLDOWN` limite les réactivations Chrome
si macOS refuse temporairement le contrôle Automation.

Pour remplacer les anciens scripts programmés au démarrage sur le Mac mini :

```
installation/installer-demarrage.sh --list
installation/installer-demarrage.sh --dry-run
installation/installer-demarrage.sh
```

L'installateur repère les LaunchAgents contenant `start-serveur`,
`start-chrome`, `TYG-SampleTheGods` ou `TYG-eikon`, les décharge, les sauvegarde
dans `~/Library/LaunchAgents/TYG-old/`, puis installe
`com.eikonlab.tyg.server` et `com.eikonlab.tyg.chrome`.

Ces commandes doivent être exécutées dans la session utilisateur du Mac mini
(`eikonlab_installation`), car un LaunchAgent et sa base launchd appartiennent à
cette session. Les fichiers de logs sont dans `~/Library/Logs/TYG-server.*.log`
et `~/Library/Logs/TYG-chrome.*.log`.
