import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { buildExtraits } from "./scripts/extraits-auto.mjs";
import { buildMediaIndex, readMediaIndex } from "./scripts/media-index.mjs";
import { readAudioClipsIndex } from "./scripts/generer-clips-audio.mjs";
import { readLocalCacheConfig } from "./scripts/cache-local.mjs";
import { loadProjectEnv } from "./scripts/env.mjs";
import { analyticsMiddleware } from "./scripts/analytics.mjs";

loadProjectEnv();

// Chemin calculé depuis ce fichier (et non depuis le dossier courant) :
// le serveur commun (../serveur.mjs) lance v1 et v2 depuis le dossier prez/.
const IMG_DIR = process.env.ARCHIVE_MEDIA_DIR
  ? path.resolve(process.env.ARCHIVE_MEDIA_DIR)
  : fileURLToPath(new URL("src/img", import.meta.url));
// Copies légères (WebP, vidéos 720p, vignettes) faites par scripts/optimiser-medias.mjs.
const PROJECT_DIR = fileURLToPath(new URL(".", import.meta.url));
const LOCAL_CACHE = readLocalCacheConfig();
const LOCAL_CACHE_READY = !!LOCAL_CACHE &&
  fs.existsSync(LOCAL_CACHE.mediaWeb) &&
  fs.existsSync(LOCAL_CACHE.audioClips);
const WEB_DIR = LOCAL_CACHE_READY
  ? LOCAL_CACHE.mediaWeb
  : process.env.ARCHIVE_WEB_DIR
    ? path.resolve(process.env.ARCHIVE_WEB_DIR)
    : fileURLToPath(new URL("src/img-web", import.meta.url));

// Lien src/audio/originaux → all-years (dossiers <année>/AUDIO) : les enregistrements où le sampler prend ses sons.
const AUDIO_DIR = process.env.ARCHIVE_AUDIO_DIR
  ? path.resolve(process.env.ARCHIVE_AUDIO_DIR)
  : fileURLToPath(new URL("src/audio/originaux", import.meta.url));
const AUDIO_CLIPS_DIR = LOCAL_CACHE_READY
  ? LOCAL_CACHE.audioClips
  : fileURLToPath(new URL("src/audio/clips", import.meta.url));

// v4 : src/img et src/audio/originaux ne sont PAS dans le projet, ce sont des liens
// symboliques vers le disque externe (voir README.md, « Médias sur le disque externe ») :
//   src/img             → TYG-eikon/all-years   (<année>/IMG et <année>/VIDEO)
//   src/audio/originaux → TYG-eikon/all-years   (<année>/AUDIO)
// Disque débranché : le site démarre quand même, sans images ni sons du sampler.
const DISK_MEDIA = process.env.ARCHIVE_MEDIA_DIR ?? "/Volumes/TYG-eikon";
function diskReady() {
  if (LOCAL_CACHE_READY || fs.existsSync(IMG_DIR)) return true;
  console.warn(`\n  ⚠ Disque externe introuvable (${DISK_MEDIA}) : branche TYG-eikon puis relance.\n`);
  return false;
}

// Où en est la lecture du disque (affiché par l'écran de chargement, voir index.html,
// qui le demande à l'adresse /__chargement pendant que la page démarre).
const scan = { running: false, done: 0, total: 0, current: "", files: 0, disk: true, ms: 0 };

// Lecture du disque partagée. Un index valide est servi immédiatement ; s'il n'existe
// pas, il est construit de façon atomique avant que le module virtuel soit chargé.
let scanPromise = null;
function runtimeMediaFiles(files) {
  if (!LOCAL_CACHE_READY) return files;
  return files.map((file) => {
    const extension = file.path.split(".").pop().toLowerCase();
    const video = ["mp4", "mov", "m4v"].includes(extension);
    const webPath = path.join(WEB_DIR, file.path + (video ? ".mp4" : ".webp"));
    const thumbPath = path.join(WEB_DIR, file.path + ".thumb.webp");
    const web = fs.existsSync(webPath);
    const thumb = fs.existsSync(thumbPath);
    return {
      ...file,
      web,
      thumb,
      available: web && (video || fs.existsSync(webPath)),
    };
  });
}

function scanDisk() {
  if (!scanPromise) {
    const cached = readMediaIndex({ allowMissingRoot: LOCAL_CACHE_READY });
    if (cached) {
      Object.assign(scan, {
        running: false,
        done: 1,
        total: 1,
        current: "",
        files: cached.files.length,
        disk: diskReady(),
        ms: 0,
      });
      scanPromise = Promise.resolve(
        scan.disk
          ? runtimeMediaFiles(cached.files)
          : cached.files.map((file) => ({ ...file, available: false })),
      );
      return scanPromise;
    }
    const started = Date.now();
    Object.assign(scan, { running: true, done: 0, total: 0, current: "", files: 0, disk: diskReady() });
    scanPromise = buildMediaIndex()
      .then(({ manifest }) => {
        scan.files = manifest.files.length;
        return manifest.files;
      })
      .catch((error) => {
        console.warn("  ⚠ index du disque impossible :", error.message);
        return [];
      })
      .finally(() => {
        scan.running = false;
        scan.done = scan.total = 1;
        scan.ms = Date.now() - started;
      });
  }
  return scanPromise;
}

// Répond à l'écran de chargement : où en est la lecture du disque.
function scanProgress(req, res, next) {
  if (!req.url.endsWith("/__chargement")) return next();
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(scan));
}

// Sert les fichiers du disque externe (src/img, src/img-web, src/audio/originaux).
// Vite le fait mal pour les noms avec « ? », « & » ou « + » (il renvoie la page du site
// à la place) : on les sert donc nous-mêmes, morceau par morceau si le navigateur le demande
// (en-tête Range : vidéos, et passages de 10 s du sampler dans les longs enregistrements).
const CONTENT_TYPES = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime",
  wav: "audio/wav", flac: "audio/flac", mp3: "audio/mpeg", m4a: "audio/mp4", aif: "audio/aiff", aiff: "audio/aiff",
};
function diskFiles(base) {
  const roots = {
    "src/img/": IMG_DIR,
    "src/img-web/": WEB_DIR,
    "src/audio/originaux/": AUDIO_DIR,
    "src/audio/clips/": AUDIO_CLIPS_DIR,
  };
  return (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let pathname = req.url.split("?")[0]; // les « ? » des noms arrivent encodés (%3F)
    if (pathname.startsWith(base)) pathname = pathname.slice(base.length);
    else if (pathname.startsWith("/")) pathname = pathname.slice(1);
    const prefix = Object.keys(roots).find((p) => pathname.startsWith(p));
    if (!prefix) return next();

    let file;
    try {
      const parts = pathname.slice(prefix.length).split("/").map(decodeURIComponent);
      if (parts.some((part) => part === ".." || part === "")) throw new Error("chemin invalide");
      file = path.join(roots[prefix], ...parts);
    } catch {
      res.statusCode = 400;
      return res.end();
    }
    let stat;
    try {
      stat = fs.statSync(file);
      if (!stat.isFile()) throw new Error("pas un fichier");
    } catch {
      res.statusCode = 404;
      return res.end("Introuvable");
    }

    const type = CONTENT_TYPES[file.split(".").pop().toLowerCase()] || "application/octet-stream";
    res.setHeader("Content-Type", type);
    res.setHeader("Accept-Ranges", "bytes");
    const versionedDerivative =
      (prefix === "src/img-web/" || prefix === "src/audio/clips/") && /[?&]v=/.test(req.url);
    res.setHeader(
      "Cache-Control",
      versionedDerivative ? "public, max-age=31536000, immutable" : "no-cache",
    );
    res.setHeader("Last-Modified", stat.mtime.toUTCString());

    let start = 0;
    let end = stat.size - 1;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(end, Number(range[2]));
      } else {
        start = Math.max(0, stat.size - Number(range[2])); // « bytes=-500 » : les 500 derniers octets
      }
      if (start > end) {
        res.statusCode = 416;
        res.setHeader("Content-Range", `bytes */${stat.size}`);
        return res.end();
      }
      res.statusCode = 206;
      res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
    } else {
      res.statusCode = 200;
    }
    res.setHeader("Content-Length", end - start + 1);
    if (req.method === "HEAD") return res.end();
    const stream = fs.createReadStream(file, { start, end });
    stream.on("error", () => res.destroy());
    req.on("close", () => stream.destroy());
    stream.pipe(res);
  };
}

// Petit plugin : `import FILES from "virtual:archive-files"` donne la liste
// des fichiers de src/img. Contrairement à import.meta.glob, aucun fichier
// n'est importé, donc les noms bizarres ("?", "#", guillemets…) ne posent pas problème.
// La liste est persistée dans .cache/archive-index.json, puis vérifiée en arrière-plan.
function archiveFiles() {
  const id = "virtual:archive-files";
  const resolvedId = "\0" + id;
  const clipsId = "virtual:audio-clips";
  const resolvedClipsId = "\0" + clipsId;

  return {
    name: "archive-files",
    resolveId: (source) => source === id ? resolvedId : source === clipsId ? resolvedClipsId : null,
    async load(loadedId) {
      if (loadedId === resolvedId) {
        // Le build (npm run build) n'a pas de serveur : il lit le disque ici.
        return `export default ${JSON.stringify(await scanDisk())};`;
      }
      if (loadedId === resolvedClipsId) {
        return `export default ${JSON.stringify(readAudioClipsIndex())};`;
      }
      return null;
    },
    configureServer(server) {
      server.middlewares.use(analyticsMiddleware);
      server.middlewares.use(scanProgress);
      server.middlewares.use(diskFiles(server.config.base));
      // Sons du sampler : listes src/audio/extraits/<année>.txt refaites au démarrage
      // à partir des dossiers <année>/AUDIO, puis à chaque son ajouté ou supprimé.
      if (fs.existsSync(IMG_DIR)) buildExtraits();
      const cached = readMediaIndex({ allowMissingRoot: LOCAL_CACHE_READY });
      scanDisk();
      if (cached && fs.existsSync(IMG_DIR)) {
        const started = Date.now();
        buildMediaIndex()
          .then(({ manifest, stats }) => {
            scanPromise = Promise.resolve(manifest.files);
            scan.files = manifest.files.length;
            scan.ms = Date.now() - started;
            const module = server.moduleGraph.getModuleById(resolvedId);
            if (module) server.moduleGraph.invalidateModule(module);
            console.log(`  index média vérifié : ${stats.indexed} changé(s), ${stats.reused} réutilisé(s)`);
          })
          .catch((error) => console.warn("  ⚠ mise à jour de l'index impossible :", error.message));
      }
      let soundTimer = null;
      let mediaTimer = null;
      const refreshSounds = (file) => {
        if (!/\/AUDIO\/[^/]*\.(wav|flac|mp3|m4a|aac|ogg|opus)$/i.test(file) || path.basename(file).startsWith(".")) return;
        clearTimeout(soundTimer); // plusieurs fichiers copiés d'un coup : une seule mise à jour
        soundTimer = setTimeout(() => {
          buildExtraits();
          console.log("  sons du sampler mis à jour (src/audio/extraits)");
        }, 1500);
      };
      // Un fichier ajouté ou supprimé dans src/img : on refait la liste.
      const refresh = (file) => {
        refreshSounds(file);
        if (!file.startsWith(IMG_DIR) && !file.startsWith(WEB_DIR)) return;
        clearTimeout(mediaTimer);
        mediaTimer = setTimeout(() => {
          buildMediaIndex()
            .then(({ manifest }) => {
              scanPromise = Promise.resolve(manifest.files);
              scan.files = manifest.files.length;
              const module = server.moduleGraph.getModuleById(resolvedId);
              if (module) server.moduleGraph.invalidateModule(module);
              console.log("  index média mis à jour");
            })
            .catch((error) => console.warn("  ⚠ mise à jour de l'index impossible :", error.message));
        }, 1000);
      };
      server.watcher.on("add", refresh);
      server.watcher.on("unlink", refresh);
      server.watcher.on("change", refresh);
    },
  };
}

// `npm run build` lancé ici (dans v2/) : copie les photos et vidéos dans dist/media/
// pour que v2/dist/ soit complet tout seul. Copies « clonées » (APFS) : instantanées
// et sans place en plus. Le build commun (../build.mjs, PREZ_BUILD=1) s'en occupe
// lui-même dans prez/dist/media/, donc on ne copie rien dans ce cas.
function copyMedia() {
  let outDir;
  return {
    name: "copy-media",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!diskReady()) return;
      // L'archive pèse ~1,7 To : rien n'est copié sur le Mac. dist/media et dist/audio sont
      // des liens vers le disque externe. Pour mettre le site en ligne, envoyer dist/ en
      // suivant les liens (ex. rsync -L) pour que les vrais fichiers partent.
      const links = { media: IMG_DIR, audio: AUDIO_DIR, "audio-clips": AUDIO_CLIPS_DIR };
      if (fs.existsSync(WEB_DIR)) links["media-web"] = WEB_DIR;
      for (const [name, source] of Object.entries(links)) {
        const target = path.join(outDir, name);
        if (fs.existsSync(target) && process.platform === "darwin") execFileSync("chflags", ["-R", "nouchg", target]);
        fs.rmSync(target, { recursive: true, force: true });
        if (fs.existsSync(source)) fs.symlinkSync(fs.realpathSync(source), target);
      }
      console.log(
        LOCAL_CACHE_READY
          ? `  dist/media-web et dist/audio-clips : liens vers le cache local (${LOCAL_CACHE.output})`
          : `  dist/media et dist/audio : liens vers le disque externe (${DISK_MEDIA})`,
      );
    },
  };
}

const STANDALONE = !process.env.PREZ_BUILD && !process.env.VITE_MEDIA_URL;

export default defineConfig(({ command }) => {
  const standaloneBuild = command === "build" && STANDALONE;
  return {
    plugins: [react(), archiveFiles(), ...(standaloneBuild ? [copyMedia()] : [])],
    // Photos, vidéos et sons sont servis depuis leur vrai emplacement,
    // sur le disque externe : Vite doit avoir le droit d'y lire.
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      fs: { allow: [PROJECT_DIR, DISK_MEDIA, ...(LOCAL_CACHE_READY ? [LOCAL_CACHE.output] : [])] },
    },
    ...(standaloneBuild && {
      base: "./", // chemins relatifs : dist/ marche à la racine d'un site ou dans un sous-dossier
      define: {
        "import.meta.env.VITE_MEDIA_URL": JSON.stringify("./media/"),
        "import.meta.env.VITE_MEDIA_WEB_URL": JSON.stringify("./media-web/"),
        "import.meta.env.VITE_AUDIO_URL": JSON.stringify("./audio/"),
        "import.meta.env.VITE_AUDIO_CLIPS_URL": JSON.stringify("./audio-clips/"),
      },
    }),
  };
});
