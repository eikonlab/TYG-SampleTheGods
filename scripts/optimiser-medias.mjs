// optimiser-medias.mjs — COPIES LÉGÈRES DES PHOTOS ET VIDÉOS (pour un chargement rapide)
// ------------------------------------------------------------
// Lancer (dans v3/) :
//   npm run medias            → photos seulement (quelques minutes)
//   npm run medias:videos     → photos + vidéos (long : une à plusieurs heures la 1re fois)
//
// Les originaux de src/img/ ne sont JAMAIS modifiés. Les copies vont dans src/img-web/,
// au même chemin, avec une extension en plus :
//   src/img/1985/PHOTO/a.jpg  →  src/img-web/1985/PHOTO/a.jpg.webp        (1600 px max, WebP)
//                             →  src/img-web/1985/PHOTO/a.jpg.thumb.webp  (vignette 240 px)
//   src/img/1998/clip.mov     →  src/img-web/1998/clip.mov.mp4            (H.264 720p, démarrage rapide)
//                             →  src/img-web/1998/clip.mov.thumb.webp     (vignette 240 px)
// Le site prend la copie légère quand elle existe, sinon l'original (voir vite.config.js).
// Relancer le script ne refait que les fichiers nouveaux ou modifiés depuis.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { findExecutable, loadProjectEnv } from "./env.mjs";

loadProjectEnv();

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const IMG_DIR = process.env.ARCHIVE_MEDIA_DIR
  ? path.resolve(process.env.ARCHIVE_MEDIA_DIR)
  : path.join(ROOT, "src/img");
const WEB_DIR = process.env.ARCHIVE_WEB_DIR
  ? path.resolve(process.env.ARCHIVE_WEB_DIR)
  : path.join(ROOT, "src/img-web");
const OVERRIDES_FILE = path.join(ROOT, "media-index.overrides.json");
let overrides = { sources: {} };
try {
  overrides = JSON.parse(fs.readFileSync(OVERRIDES_FILE, "utf8"));
} catch {}

// Réglages
const IMAGE_MAX = 1600;   // côté le plus long des images (px)
const IMAGE_QUALITY = 80; // qualité WebP (0-100)
const THUMB_MAX = 240;    // côté le plus long des vignettes (px)
const THUMB_QUALITY = 70;
const VIDEO_PRESET = "Preset1280x720"; // secours sans ffmpeg : avconvert (macOS), ~10 Mb/s, lourd

// Avec ffmpeg (brew install ffmpeg) : H.264 720p max (jamais agrandi), qualité constante
// CRF 26 (~1,5-3 Mb/s, 4 à 5 fois plus léger qu'avconvert), désentrelacement des vieilles
// vidéos, son AAC 128k, « faststart » pour que la lecture démarre avant la fin du téléchargement.
const VIDEO_CRF = "26";
const VIDEO_PRESET_FFMPEG = process.env.FFMPEG_VIDEO_PRESET || "veryfast";
const VIDEO_TIMEOUT_MS = Number(process.env.FFMPEG_VIDEO_TIMEOUT_MS) || 20 * 60 * 1000;
const FFMPEG_ARGS = [
  "-vf", "yadif=deint=interlaced,scale='if(gt(iw/ih,16/9),min(1280,iw),-2)':'if(gt(iw/ih,16/9),-2,min(720,ih))'",
  "-c:v", "libx264", "-preset", VIDEO_PRESET_FFMPEG, "-crf", VIDEO_CRF, "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "128k", "-ac", "2",
  "-movflags", "+faststart", "-f", "mp4",
];
let HAS_FFMPEG = false;
const FFMPEG = findExecutable("ffmpeg");
try {
  await run(FFMPEG, ["-version"]);
  HAS_FFMPEG = true;
} catch {}

const IMAGE_EXT = ["jpg", "jpeg", "png", "gif", "webp"];
const VIDEO_EXT = ["mp4", "mov", "m4v"];
const withVideos = process.argv.includes("--videos");
const forceVideos = process.argv.includes("--force-videos");
const requireFfmpeg = process.argv.includes("--require-ffmpeg");

function listFiles(dir, prefix = "") {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (/^[.@#_]/.test(entry.name) || /^(?:in|out)$/i.test(entry.name)) continue;
    const relative = prefix + entry.name;
    if (entry.isDirectory()) {
      files.push(...listFiles(path.join(dir, entry.name), relative + "/"));
      continue;
    }
    const parts = relative.split("/");
    const mediaRoot = parts.length > 2 ? parts[1] : null;
    const extension = extOf(relative);
    if (
      (mediaRoot === "IMG" && IMAGE_EXT.includes(extension)) ||
      (mediaRoot === "VIDEO" && VIDEO_EXT.includes(extension))
    ) {
      files.push(relative);
    }
  }
  return files;
}

const extOf = (file) => file.split(".").pop().toLowerCase();

// La copie est à jour si elle existe et est plus récente que l'original.
function upToDate(source, target) {
  try {
    return fs.statSync(target).mtimeMs >= fs.statSync(source).mtimeMs;
  } catch {
    return false;
  }
}

// Écrit dans un fichier temporaire puis renomme : jamais de copie à moitié écrite.
async function writeAtomic(target, write) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = target + ".part" + path.extname(target);
  try {
    await write(temp);
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

const resize = (max) => ({ width: max, height: max, fit: "inside", withoutEnlargement: true });

async function convertImage(relative) {
  const source = path.join(IMG_DIR, relative);
  const full = path.join(WEB_DIR, relative + ".webp");
  const thumb = path.join(WEB_DIR, relative + ".thumb.webp");
  if (upToDate(source, full) && upToDate(source, thumb)) return "skip";

  const convert = async (input) => {
    const image = sharp(input, { failOn: "none" }).rotate();
    await writeAtomic(full, (temp) =>
      image.clone().resize(resize(IMAGE_MAX)).webp({ quality: IMAGE_QUALITY }).toFile(temp)
    );
    await writeAtomic(thumb, (temp) =>
      image.clone().resize(resize(THUMB_MAX)).webp({ quality: THUMB_QUALITY }).toFile(temp)
    );
  };

  try {
    await convert(source);
  } catch (error) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tyg-image-"));
    const tempPng = path.join(tempDir, "frame.png");
    try {
      let converted = false;
      if (HAS_FFMPEG) {
        try {
          await run(FFMPEG, [
            "-y", "-v", "error", "-i", source, "-frames:v", "1", tempPng,
          ], { maxBuffer: 16 * 1024 * 1024 });
          converted = fs.existsSync(tempPng);
        } catch {}
      }
      if (!converted) {
        await run("sips", ["-s", "format", "png", source, "--out", tempPng], {
          maxBuffer: 16 * 1024 * 1024,
        });
      }
      await convert(tempPng);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
  return "ok";
}

async function convertVideo(relative) {
  const source = path.join(IMG_DIR, relative);
  const video = path.join(WEB_DIR, relative + ".mp4");
  const thumb = path.join(WEB_DIR, relative + ".thumb.webp");
  let done = "skip";

  const overrideChanged = (() => {
    try {
      return fs.statSync(OVERRIDES_FILE).mtimeMs > fs.statSync(thumb).mtimeMs;
    } catch {
      return false;
    }
  })();
  if (!upToDate(source, thumb) || overrideChanged) {
    // Vignette : image d'aperçu fabriquée par Quick Look (qlmanage), puis convertie en WebP.
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thumb-"));
    try {
      const posterTime = Number(overrides.sources?.[relative]?.posterTime) || 0;
      if (HAS_FFMPEG) {
        await run(FFMPEG, [
          "-y", "-v", "error", "-ss", String(posterTime), "-i", source,
          "-frames:v", "1", path.join(tmpDir, "frame.png"),
        ], { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
      } else {
        await run("qlmanage", ["-t", "-s", "480", "-o", tmpDir, source], { timeout: 60_000 });
      }
      const png = fs.readdirSync(tmpDir).find((name) => name.endsWith(".png"));
      if (png) {
        await writeAtomic(thumb, (temp) =>
          sharp(path.join(tmpDir, png)).resize(resize(THUMB_MAX)).webp({ quality: THUMB_QUALITY }).toFile(temp)
        );
        done = "ok";
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  if (withVideos && (forceVideos || !upToDate(source, video))) {
    process.stdout.write(`\n  encodage : ${relative}\n`);
    await writeAtomic(video, (temp) =>
      HAS_FFMPEG
        ? run(FFMPEG, ["-y", "-v", "error", "-stats", "-i", source, ...FFMPEG_ARGS, temp], {
            timeout: VIDEO_TIMEOUT_MS,
            maxBuffer: 64 * 1024 * 1024,
          })
        : run("avconvert", ["--source", source, "--preset", VIDEO_PRESET, "--output", temp, "--replace"], {
            timeout: VIDEO_TIMEOUT_MS,
            maxBuffer: 16 * 1024 * 1024,
          })
    );
    done = "ok";
  }
  return done;
}

async function main() {
  if (requireFfmpeg && !HAS_FFMPEG) {
    throw new Error(
      `ffmpeg requis mais introuvable. Vérifier FFMPEG_PATH dans installation/.env ` +
      `et que le fichier est exécutable. Chemin tenté : ${FFMPEG}`,
    );
  }
  const files = listFiles(IMG_DIR);
  const images = files.filter((f) => IMAGE_EXT.includes(extOf(f)));
  const videos = files.filter((f) => VIDEO_EXT.includes(extOf(f)));
  const stats = { ok: 0, skip: 0, error: 0 };

  async function pool(list, workers, convert, label) {
    let next = 0;
    let finished = 0;
    async function worker() {
      while (next < list.length) {
        const file = list[next++];
        try {
          stats[await convert(file)]++;
        } catch (error) {
          stats.error++;
          console.log(`\n  ! ${file} : ${String(error.message || error).split("\n")[0]}`);
        }
        finished++;
        process.stdout.write(`\r  ${label} : ${finished}/${list.length}   `);
      }
    }
    await Promise.all(Array.from({ length: workers }, worker));
    process.stdout.write("\n");
  }

  console.log(`\n  ${images.length} photos, ${videos.length} vidéos → ${path.relative(ROOT, WEB_DIR)}/`);
  await pool(images, Math.max(2, os.cpus().length - 2), convertImage, "photos");
  if (withVideos) {
    console.log(`  vidéos encodées avec ${HAS_FFMPEG ? `ffmpeg (${FFMPEG})` : "avconvert (lourd : installer ffmpeg)"}`);
  }
  // Vidéos une par une : l'encodeur utilise déjà tout le processeur.
  await pool(videos, 1, convertVideo, withVideos ? "vidéos" : "vignettes des vidéos");
  if (!withVideos) console.log("  (vidéos non converties : lancer « npm run medias:videos »)");
  console.log(`  ${stats.ok} faits, ${stats.skip} déjà à jour, ${stats.error} en erreur\n`);
}

main();
