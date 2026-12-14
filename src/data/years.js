/*
 * years.js — LES DONNÉES (les fichiers du dossier src/img)
 * ------------------------------------------------------------
 * Rôle : liste les photos et vidéos de src/img (sous-dossiers compris)
 *        et les range par année.
 *          - L'année est le nom du premier dossier : img/1985/PHOTO/x.jpg → 1985.
 *          - Un fichier posé hors d'un dossier d'année prend l'année de la date
 *            écrite dans son nom, sinon il va dans le groupe "sans-date".
 *        Les autres fichiers (pdf, audio, tif, documents…) sont ignorés.
 *        Un fichier que le navigateur n'arrive pas à afficher est retiré
 *        (forgetItem) et n'est plus compté.
 * Utilisé par : archivesReducer.js et les composants (YEARS).
 *
 * Aucun fichier n'est chargé ici : on ne fait que lister les chemins.
 * Une image n'est téléchargée que quand elle s'affiche (voir Stage.jsx).
 *
 * Forme des données :
 *   YEARS = [ { name: "1985", items: [ { kind, name, path, src, thumb, date, width, height, duration, loaded }, ... ] }, ... ]
 */

// Liste des fichiers de src/img : [{ path: "1985/PHOTO/ludande1.jpg", mtime }, ...].
// Elle est fabriquée par le plugin "archive-files" dans vite.config.js,
// qui écarte déjà les fichiers vides ou abîmés.
import FILES from "virtual:archive-files";
import MEDIA_OVERRIDES from "../../media-index.overrides.json";
import { MIDI_KEY_COUNT } from "../constants.js";

const VIDEO_EXTENSIONS = ["mp4", "mov", "m4v"];
const UNDATED = "sans-date";
const VIDEO_SEGMENT_SECONDS = 20;

// Cherche une date dans un texte, ou retourne null.
function dateFromText(text) {
  let match = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/); // 2026-10-26
  if (match) return new Date(match[1], match[2] - 1, match[3]);

  match = text.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/); // 30.08.1985
  if (match) return new Date(match[3], match[2] - 1, match[1]);

  match = text.match(/(?<!\d)((?:19|20)\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/); // 19850519
  if (match) return new Date(match[1], match[2] - 1, match[3]);

  return null;
}

// Adresse du fichier pour <img> / <video>. Chaque morceau du chemin est encodé
// car certains noms contiennent des espaces, des "?" ou des accents.
// En ligne (npm run build dans prez/) : les médias sont dans dist/media/, partagés
// par v1 et v2. VITE_MEDIA_URL permet de les mettre ailleurs (ex. un autre serveur).
const MEDIA_BASE =
  import.meta.env.VITE_MEDIA_URL ?? (import.meta.env.DEV ? import.meta.env.BASE_URL + "src/img/" : "../media/");

// Copies légères (scripts/optimiser-medias.mjs) : même chemin + ".webp" / ".mp4" / ".thumb.webp".
const WEB_BASE =
  import.meta.env.VITE_MEDIA_WEB_URL ??
  (import.meta.env.DEV ? import.meta.env.BASE_URL + "src/img-web/" : "../media-web/");

function fileUrl(path, base = MEDIA_BASE, version = null) {
  const url = base + path.split("/").map(encodeURIComponent).join("/");
  return version === null ? url : `${url}?v=${encodeURIComponent(version)}`;
}

/* Fichiers que le navigateur n'a pas réussi à afficher */

// Ils sont retenus dans le navigateur (localStorage) pour être exclus dès le
// démarrage les fois suivantes. La clé contient la date de modification :
// si le fichier est remplacé ou réparé, il est de nouveau essayé.
const FAILED_KEY = "archives-failed-files";

function fileKey(path, mtime) {
  return `${path}|${mtime}`;
}

function loadFailedKeys() {
  try {
    return new Set(JSON.parse(localStorage.getItem(FAILED_KEY)) ?? []);
  } catch {
    return new Set();
  }
}

const failedKeys = loadFailedKeys();

// Appelée par Stage quand un fichier ne s'affiche pas :
// on le retire de son année (il n'est plus compté).
// On ne s'en souvient (localStorage) que si le fichier existe encore mais est abîmé :
// un fichier simplement supprimé du dossier img/ n'est pas noté, pour qu'il revienne
// normalement s'il est remis plus tard (ex. sorti de la Corbeille, même date).
export function forgetItem(item) {
  fetch(item.src, { method: "HEAD" })
    .then((response) => {
      // Fichier retiré : erreur, ou le serveur renvoie la page du site (text/html) à la place.
      const type = response.headers.get("content-type") || "";
      if (!response.ok || type.includes("text/html")) return; // rien à retenir
      failedKeys.add(fileKey(item.path, item.mtime));
      localStorage.setItem(FAILED_KEY, JSON.stringify([...failedKeys]));
    })
    .catch(() => {
      // serveur ou stockage indisponible : le fichier sera réessayé au prochain chargement
    });

  const year = YEARS.find((other) => other.name === item.yearName);
  if (year) year.items = year.items.filter((other) => other !== item);
}

/* Construction des années */

function createItem({ path, mtime, web, thumb, duration: sourceDuration = 0, available = true }, segment = null) {
  const parts = path.split("/");
  const name = parts[parts.length - 1];
  const kind = VIDEO_EXTENSIONS.includes(name.split(".").pop().toLowerCase()) ? "video" : "image";
  // Date lue dans le nom du fichier, sinon dans ses dossiers ("26.04.2018 LUZERN/…").
  const date = dateFromText(name) ?? dateFromText(path);
  const posterTime = MEDIA_OVERRIDES.sources?.[path]?.posterTime;

  let yearName = UNDATED;
  if (parts.length > 1 && /^\d{4}$/.test(parts[0]) && parts[0] !== "0000") yearName = parts[0]; // 0000 = sans date
  else if (date) yearName = String(date.getFullYear());

  return {
    id: segment ? `${path}#${segment.index}:${segment.start}-${segment.end}` : path,
    kind,
    name,
    path,
    mtime,
    sourcePath: path,
    available,
    segmentIndex: segment?.index ?? 0,
    segmentStart: segment?.start ?? 0,
    segmentEnd: segment?.end ?? 0,
    segmentLabel: segment?.label ?? null,
    posterTime: Number.isFinite(Number(posterTime)) ? Number(posterTime) : 0,
    yearName,
    // Copie légère si elle existe (WebP 1600 px / vidéo 720p), sinon l'original.
    src: web
      ? fileUrl(path + (kind === "video" ? ".mp4" : ".webp"), WEB_BASE, mtime)
      : fileUrl(path),
    // Vignette 240 px (bande des touches, image d'attente des vidéos), ou null.
    thumb: thumb ? fileUrl(path + ".thumb.webp", WEB_BASE, mtime) : null,
    date,
    // Taille et durée provisoires, remplacées quand le fichier est chargé (rememberMediaInfo).
    width: kind === "video" ? 640 : 600,
    height: kind === "video" ? 360 : 400,
    duration: segment ? segment.end - segment.start : sourceDuration || 0,
    loaded: false,
  };
}

function createItems(file) {
  const extension = file.path.split(".").pop().toLowerCase();
  if (!VIDEO_EXTENSIONS.includes(extension)) return [createItem(file)];

  const override = MEDIA_OVERRIDES.sources?.[file.path];
  if (override?.exclude) return [];
  const explicit = Array.isArray(override?.segments) ? override.segments : null;
  if (explicit) {
    return explicit
      .map((segment, index) => ({
        index,
        start: Math.max(0, Number(segment.in) || 0),
        end: Math.max(0, Number(segment.out) || 0),
        label: segment.label || null,
      }))
      .filter((segment) => segment.end > segment.start)
      .map((segment) => createItem(file, segment));
  }

  if (!file.duration || file.duration <= VIDEO_SEGMENT_SECONDS) return [createItem(file)];
  const segments = [];
  for (let start = 0, index = 0; start < file.duration; start += VIDEO_SEGMENT_SECONDS, index++) {
    segments.push(createItem(file, {
      index,
      start,
      end: Math.min(file.duration, start + VIDEO_SEGMENT_SECONDS),
    }));
  }
  return segments;
}

function overviewItems(items) {
  const bySource = new Map();
  for (const item of items) {
    if (!bySource.has(item.sourcePath)) bySource.set(item.sourcePath, []);
    bySource.get(item.sourcePath).push(item);
  }

  const representatives = [];
  for (const sourceItems of bySource.values()) {
    if (sourceItems.length === 1 || sourceItems[0].kind !== "video") {
      representatives.push(...sourceItems);
      continue;
    }

    const duration = sourceItems[sourceItems.length - 1].segmentEnd;
    const automaticCap = duration >= 20 * 60 ? 4 : duration >= 2 * 60 ? 3 : 2;
    const manualCap = Number(MEDIA_OVERRIDES.sources?.[sourceItems[0].sourcePath]?.overviewMax);
    const cap = Number.isFinite(manualCap) ? Math.max(1, Math.min(MIDI_KEY_COUNT, manualCap)) : automaticCap;
    const count = Math.min(cap, sourceItems.length);
    for (let index = 0; index < count; index++) {
      const sourceIndex = Math.floor(((index + 0.5) * sourceItems.length) / count);
      representatives.push({ ...sourceItems[sourceIndex], overview: true });
    }
  }

  representatives.sort(
    (a, b) => a.path.localeCompare(b.path, "fr", { numeric: true }) || a.segmentIndex - b.segmentIndex,
  );
  if (!representatives.length) return [];

  if (representatives.length <= MIDI_KEY_COUNT) {
    return Array.from(
      { length: MIDI_KEY_COUNT },
      (_, index) => representatives[index % representatives.length],
    );
  }

  return Array.from({ length: MIDI_KEY_COUNT }, (_, index) => {
    const sourceIndex = Math.floor(((index + 0.5) * representatives.length) / MIDI_KEY_COUNT);
    return representatives[sourceIndex];
  });
}

function createYears() {
  const groups = new Map();
  const yearPolicy = MEDIA_OVERRIDES.years ?? {};
  const minimumMedia = Number.isFinite(Number(yearPolicy.minimumMedia))
    ? Math.max(0, Number(yearPolicy.minimumMedia))
    : 4;
  const minimumImages = Number.isFinite(Number(yearPolicy.minimumImages))
    ? Math.max(0, Number(yearPolicy.minimumImages))
    : 1;
  const includedYears = new Set((yearPolicy.include ?? []).map(String));
  const excludedYears = new Set((yearPolicy.exclude ?? []).map(String));

  for (const file of FILES) {
    if (failedKeys.has(fileKey(file.path, file.mtime))) continue;
    for (const item of createItems(file)) {
      if (!groups.has(item.yearName)) groups.set(item.yearName, []);
      groups.get(item.yearName).push(item);
    }
  }

  const omittedYears = new Set(excludedYears);
  for (const [yearName, items] of groups) {
    if (yearName === UNDATED || includedYears.has(yearName) || excludedYears.has(yearName)) continue;
    const sources = new Set(items.map((item) => item.sourcePath));
    const images = new Set(
      items.filter((item) => item.kind === "image").map((item) => item.sourcePath),
    );
    if (sources.size < minimumMedia || images.size < minimumImages) omittedYears.add(yearName);
  }

  // "sans-date" en premier, puis les années jouables dans l'ordre.
  const yearNames = [...groups.keys()]
    .filter((yearName) => !omittedYears.has(yearName))
    .sort((a, b) =>
    a === UNDATED ? -1 : b === UNDATED ? 1 : a.localeCompare(b)
    );

  // Dans une année, l'ordre est celui des dossiers ("01 janvier", "02 fevrier"…).
  return yearNames.map((yearName) => {
    const items = groups
      .get(yearName)
      .sort((a, b) =>
        a.path.localeCompare(b.path, "fr", { numeric: true }) || a.segmentIndex - b.segmentIndex
      );
    return {
      name: yearName,
      items,
      overviewItems: overviewItems(items),
    };
  });
}

export const YEARS = createYears();
