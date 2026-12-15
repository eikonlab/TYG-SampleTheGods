import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectEnv } from "./env.mjs";
import { readLocalCacheConfig } from "./cache-local.mjs";
import { INDEX_FILE } from "./media-index.mjs";

loadProjectEnv();

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SOURCE = process.env.ARCHIVE_MEDIA_DIR
  ? path.resolve(process.env.ARCHIVE_MEDIA_DIR)
  : path.join(ROOT, "src/img");
const AUDIO = process.env.ARCHIVE_AUDIO_DIR
  ? path.resolve(process.env.ARCHIVE_AUDIO_DIR)
  : path.join(ROOT, "src/audio/originaux");
const LISTS = process.env.ARCHIVE_AUDIO_LISTS_DIR
  ? path.resolve(process.env.ARCHIVE_AUDIO_LISTS_DIR)
  : path.join(ROOT, "src/audio/extraits");
const AUDIO_CLIPS_INDEX = process.env.ARCHIVE_AUDIO_CLIPS_INDEX
  ? path.resolve(process.env.ARCHIVE_AUDIO_CLIPS_INDEX)
  : path.join(ROOT, ".cache/audio-clips-index.json");
const OVERRIDES_FILE = path.join(ROOT, "media-index.overrides.json");
const jsonMode = process.argv.includes("--json");
const missingOnly = process.argv.includes("--missing-only");

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function directoryYears(root) {
  try {
    return fs.readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\d{4}$/.test(entry.name))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function displayYear(folder) {
  return folder === "0000" ? "sans-date" : folder;
}

function countFiles(dir, extensions) {
  if (!fs.existsSync(dir)) return 0;
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (/^[.@#_]/.test(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFiles(full, extensions);
    else if (extensions.has(entry.name.split(".").pop().toLowerCase())) count++;
  }
  return count;
}

function countAssignments(file) {
  if (!fs.existsSync(file)) return 0;
  return fs.readFileSync(file, "utf8").split("\n").filter((line) => line.includes("|")).length;
}

const manifest = readJson(INDEX_FILE, null);
if (!manifest) {
  console.error(`Index introuvable ou incompatible : ${INDEX_FILE}\nLancer d'abord "npm run index".`);
  process.exit(1);
}

const clips = readJson(AUDIO_CLIPS_INDEX, { clips: {} }).clips;
const overrides = readJson(OVERRIDES_FILE, { years: {}, sources: {} });
const policy = overrides.years ?? {};
const minimumMedia = Number.isFinite(Number(policy.minimumMedia)) ? Math.max(0, Number(policy.minimumMedia)) : 4;
const minimumImages = Number.isFinite(Number(policy.minimumImages)) ? Math.max(0, Number(policy.minimumImages)) : 1;
const included = new Set((policy.include ?? []).map(String));
const excluded = new Set((policy.exclude ?? []).map(String));
const localCache = readLocalCacheConfig();
const sourceMounted = fs.existsSync(SOURCE);
const cacheReady = !!localCache &&
  fs.existsSync(localCache.mediaWeb) &&
  fs.existsSync(localCache.audioClips);
const years = new Set([
  ...directoryYears(SOURCE),
  ...directoryYears(AUDIO),
  ...manifest.files.map((file) => file.path.split("/")[0]),
  ...Object.keys(clips).map((key) => key.split("/")[0]),
]);

const IMAGE = new Set(["jpg", "jpeg", "png", "gif", "webp"]);
const VIDEO = new Set(["mp4", "mov", "m4v"]);
const AUDIO_FILES = new Set(["wav", "flac", "mp3", "m4a", "aac", "ogg", "opus"]);
const rows = [];

for (const folder of [...years].sort()) {
  const year = displayYear(folder);
  const files = manifest.files.filter((file) => file.path.startsWith(`${folder}/`));
  const images = files.filter((file) => IMAGE.has(file.path.split(".").pop().toLowerCase()));
  const videos = files.filter((file) => VIDEO.has(file.path.split(".").pop().toLowerCase()));
  const sourceAudio = sourceMounted ? countFiles(path.join(AUDIO, folder, "AUDIO"), AUDIO_FILES) : null;
  const audioFolder = fs.existsSync(path.join(AUDIO, folder, "AUDIO"));
  const assignments = countAssignments(path.join(LISTS, `${year}.txt`));
  const generated = Object.values(clips).filter((clip) => clip.year === year).length;
  const missingLocalAudio = cacheReady
    ? Object.values(clips)
      .filter((clip) => clip.year === year)
      .filter((clip) => !fs.existsSync(path.join(
        localCache.audioClips,
        year,
        `${String(clip.number).padStart(2, "0")}.m4a`,
      ))).length
    : 0;
  const missingProxy = files.filter((file) => {
    if (!cacheReady) return !file.web || !file.thumb;
    const extension = file.path.split(".").pop().toLowerCase();
    const video = VIDEO.has(extension);
    return !fs.existsSync(path.join(
      localCache.mediaWeb,
      file.path + (video ? ".mp4" : ".webp"),
    )) || !fs.existsSync(path.join(
      localCache.mediaWeb,
      file.path + ".thumb.webp",
    ));
  }).length;
  const missing = [];
  if (sourceMounted) {
    if (!fs.existsSync(path.join(SOURCE, folder, "IMG"))) missing.push("IMG/");
    if (!fs.existsSync(path.join(SOURCE, folder, "VIDEO"))) missing.push("VIDEO/");
    if (!audioFolder) missing.push("AUDIO/ absent");
    else if (!sourceAudio) missing.push("AUDIO vide / muet");
    if (sourceAudio && assignments < 76) missing.push(`${76 - assignments} extraits`);
  }
  if (sourceAudio && generated < assignments) missing.push(`${assignments - generated} clips AAC`);
  if (!sourceMounted && generated < assignments) missing.push(`${assignments - generated} clips AAC absents du cache`);
  if (missingLocalAudio) missing.push(`${missingLocalAudio} AAC locaux absents`);
  if (missingProxy) missing.push(`${missingProxy} dérivés`);

  let policyStatus = "incluse";
  if (excluded.has(year)) policyStatus = "exclue manuellement";
  else if (!included.has(year) && folder !== "0000" && (files.length < minimumMedia || images.length < minimumImages)) {
    policyStatus = `exclue: <${minimumMedia} médias ou <${minimumImages} image`;
  }

  rows.push({
    year,
    images: images.length,
    videos: videos.length,
    audioSources: sourceAudio,
    assignments,
    audioClips: generated,
    missingProxy,
    missingFolders: missing,
    policy: policyStatus,
  });
}

const displayed = missingOnly
  ? rows.filter((row) => row.missingFolders.length || row.policy.startsWith("exclue"))
  : rows;

if (jsonMode) {
  console.log(JSON.stringify({
    index: INDEX_FILE,
    localCache: localCache?.output ?? null,
    sourceMounted,
    cacheReady,
    updatedAt: manifest.updatedAt,
    source: SOURCE,
    years: displayed,
  }, null, 2));
} else {
  console.log(`\nArchive : ${SOURCE}`);
  console.log(`Disque  : ${sourceMounted ? "monté" : "débranché (diagnostic du cache local)"}`);
  console.log(`Index   : ${manifest.updatedAt ?? "date inconnue"} (${manifest.files.length} médias)`);
  console.log(`Cache   : ${localCache?.output ?? "non configuré"}`);
  console.log("");
  console.log("année     img   vidéo   sons   extraits  AAC  dérivés manquants  statut / manque");
  console.log("--------  ----  ------  -----  --------  ---  ----------------  -------------------------");
  for (const row of displayed) {
    const detail = [...row.missingFolders];
    if (row.policy !== "incluse") detail.push(row.policy);
    console.log(
      `${row.year.padEnd(8)}  ${String(row.images).padStart(4)}  ${String(row.videos).padStart(6)}  ` +
      `${String(row.audioSources ?? "-").padStart(5)}  ${String(row.assignments).padStart(8)}  ` +
      `${String(row.audioClips).padStart(3)}  ${String(row.missingProxy).padStart(16)}  ` +
      `${detail.length ? detail.join(", ") : "complet"}`,
    );
  }
  console.log(`\n${displayed.length}/${rows.length} année(s) affichée(s).`);
}
