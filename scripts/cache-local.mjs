import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadProjectEnv } from "./env.mjs";

loadProjectEnv();

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CACHE_DIR = process.env.ARCHIVE_CACHE_DIR
  ? path.resolve(process.env.ARCHIVE_CACHE_DIR)
  : path.join(ROOT, ".cache");
export const LOCAL_CACHE_CONFIG = process.env.ARCHIVE_LOCAL_CACHE_CONFIG
  ? path.resolve(process.env.ARCHIVE_LOCAL_CACHE_CONFIG)
  : path.join(CACHE_DIR, "local-media-cache.json");

export function readLocalCacheConfig() {
  try {
    const config = JSON.parse(fs.readFileSync(LOCAL_CACHE_CONFIG, "utf8"));
    return config.version === 1 && typeof config.output === "string" ? config : null;
  } catch {
    return null;
  }
}

function outputArgument() {
  const marker = process.argv.indexOf("--output");
  const inline = marker >= 0 ? process.argv[marker + 1] : null;
  const positional = process.argv.slice(2).find((arg) => !arg.startsWith("-"));
  const value = inline || positional || process.env.ARCHIVE_LOCAL_CACHE_DIR;
  if (!value) {
    throw new Error(
      "Destination requise : définir ARCHIVE_LOCAL_CACHE_DIR dans .env ou passer --output \"/chemin/local\".",
    );
  }
  return path.resolve(value);
}

function command(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`${script} a échoué (${code})`)));
  });
}

function writeConfig(config) {
  fs.mkdirSync(path.dirname(LOCAL_CACHE_CONFIG), { recursive: true });
  const temp = `${LOCAL_CACHE_CONFIG}.${process.pid}.part`;
  fs.writeFileSync(temp, JSON.stringify(config, null, 2) + "\n");
  fs.renameSync(temp, LOCAL_CACHE_CONFIG);
}

function validateIndex() {
  const manifest = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, "archive-index.json"), "utf8"));
  const incomplete = manifest.files.filter((file) => !file.web || !file.thumb);
  if (incomplete.length) {
    const sample = incomplete.slice(0, 5).map((file) => `  - ${file.path}`).join("\n");
    throw new Error(
      `${incomplete.length} média(s) sans copie locale complète ; cache non activé.\n${sample}`,
    );
  }
}

function filesBelow(root) {
  if (!fs.existsSync(root)) return [];
  const result = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) result.push(...filesBelow(full));
    else result.push(full);
  }
  return result;
}

function prune(output, web, audio) {
  const manifest = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, "archive-index.json"), "utf8"));
  const clips = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, "audio-clips-index.json"), "utf8"));
  const expectedWeb = new Set();
  for (const file of manifest.files) {
    const extension = file.path.split(".").pop().toLowerCase();
    const isVideo = ["mp4", "mov", "m4v"].includes(extension);
    expectedWeb.add(path.join(web, file.path + (isVideo ? ".mp4" : ".webp")));
    expectedWeb.add(path.join(web, file.path + ".thumb.webp"));
  }
  const expectedAudio = new Set(
    Object.values(clips.clips).map((clip) =>
      path.join(audio, clip.year, `${String(clip.number).padStart(2, "0")}.m4a`)
    ),
  );
  for (const file of filesBelow(web)) if (!expectedWeb.has(file)) fs.rmSync(file, { force: true });
  for (const file of filesBelow(audio)) if (!expectedAudio.has(file)) fs.rmSync(file, { force: true });
  console.log(`  Cache nettoyé dans ${output}`);
}

async function sync() {
  const output = outputArgument();
  const web = path.join(output, "media-web");
  const audio = path.join(output, "audio-clips");
  try {
    fs.mkdirSync(output, { recursive: true });
    fs.accessSync(output, fs.constants.W_OK);
  } catch (error) {
    throw new Error(
      `Cache local inaccessible en écriture : ${output}\n` +
      `Corriger ARCHIVE_LOCAL_CACHE_DIR dans installation/.env, par exemple ` +
      `"$HOME/installation/TYG-cache".\n` +
      `Détail : ${error.message}`,
    );
  }

  console.log(`\n  Cache local : ${output}`);
  console.log("  1/5 index des médias");
  await command("scripts/media-index.mjs", [], { ARCHIVE_WEB_DIR: web, ARCHIVE_CACHE_DIR: CACHE_DIR });

  console.log("  2/5 recalcul des extraits audio");
  await command("scripts/extraits-auto.mjs", [], {});

  console.log("  3/5 images, vignettes et vidéos 720p");
  await command(
    "scripts/optimiser-medias.mjs",
    [
      "--videos",
      "--require-ffmpeg",
      ...(process.argv.includes("--force-videos") ? ["--force-videos"] : []),
    ],
    { ARCHIVE_WEB_DIR: web },
  );

  console.log("  4/5 clips audio AAC");
  await command("scripts/generer-clips-audio.mjs", [], {
    ARCHIVE_AUDIO_CLIPS_DIR: audio,
    ARCHIVE_AUDIO_CLIPS_INDEX: path.join(CACHE_DIR, "audio-clips-index.json"),
  });

  console.log("  5/5 validation de l'index local");
  await command("scripts/media-index.mjs", [], { ARCHIVE_WEB_DIR: web, ARCHIVE_CACHE_DIR: CACHE_DIR });
  validateIndex();
  prune(output, web, audio);

  writeConfig({
    version: 1,
    output,
    mediaWeb: web,
    audioClips: audio,
    updatedAt: new Date().toISOString(),
  });
  console.log("\n  Cache local prêt. Le disque source peut être débranché avant le prochain démarrage.\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    if (process.argv.includes("--ready")) {
      const config = readLocalCacheConfig();
      const ready = !!config && fs.existsSync(config.mediaWeb) && fs.existsSync(config.audioClips);
      if (!ready) process.exit(1);
      console.log(config.output);
    } else {
      await sync();
    }
  } catch (error) {
    console.error(`\n  ! ${error.message}`);
    process.exitCode = 1;
  }
}
