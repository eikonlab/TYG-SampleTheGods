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

- Tenir une touche (a w s e d f t g y h u j k o l p ;) : révèle un média.
- Plusieurs touches : les médias se superposent (double exposition).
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
npm run medias        # WebP et vignettes, incrémental
npm run medias:videos # mêmes choses + vidéos H.264 720p fast-start
```

`index` dépend de `ffprobe` pour connaître la durée des nouvelles vidéos. S'il n'est
pas disponible, la vidéo reste indexée comme un seul élément ; l'index peut être
complété après installation avec `npm run index:force`.

Le navigateur ne précharge que la fenêtre de 17 touches, quelques voisines, et au
plus deux métadonnées vidéo. Les décodages restent en cache mémoire pour la session.
Pour les segments virtuels de 20 secondes, le lecteur cherche directement le début
dans le fichier servi par plages, puis s'arrête à la fin et garde la dernière image.

Les dérogations éditoriales se mettent dans `media-index.overrides.json`, par chemin
source exact :

```json
{
  "version": 1,
  "sources": {
    "2026/VIDEO/longue.mov": {
      "exclude": false,
      "posterTime": 42,
      "segments": [
        { "in": 10, "out": 30, "label": "ouverture", "loop": false },
        { "in": 90, "out": 110, "label": "finale", "loop": true }
      ]
    }
  }
}
```

Les originaux restent la source de vérité. L'index, les dérivés et les fichiers
temporaires peuvent être supprimés et reconstruits.
