import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { findExecutable, loadProjectEnv } from "./env.mjs";

loadProjectEnv();

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SOURCE_DIR = process.env.ARCHIVE_AUDIO_DIR
  ? path.resolve(process.env.ARCHIVE_AUDIO_DIR)
  : path.join(ROOT, "src/audio/originaux");
const LISTS_DIR = process.env.ARCHIVE_AUDIO_LISTS_DIR
  ? path.resolve(process.env.ARCHIVE_AUDIO_LISTS_DIR)
  : path.join(ROOT, "src/audio/extraits");
const CLIPS_DIR = process.env.ARCHIVE_AUDIO_CLIPS_DIR
  ? path.resolve(process.env.ARCHIVE_AUDIO_CLIPS_DIR)
  : path.join(ROOT, "src/audio/clips");
export const CLIPS_INDEX_FILE = process.env.ARCHIVE_AUDIO_CLIPS_INDEX
  ? path.resolve(process.env.ARCHIVE_AUDIO_CLIPS_INDEX)
  : path.join(ROOT, ".cache/audio-clips-index.json");
const CLIP_LENGTH = 10;
const CODEC_SIGNATURE = "aac-48k-stereo-160k-v1";
const FFMPEG = findExecutable("ffmpeg");

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.part`;
  fs.writeFileSync(temp, data);
  fs.renameSync(temp, file);
}

function seconds(text) {
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

export function readAudioClipsIndex() {
  try {
    const index = JSON.parse(fs.readFileSync(CLIPS_INDEX_FILE, "utf8"));
    return index.version === 1 && index.clips && typeof index.clips === "object"
      ? index
      : { version: 1, clips: {} };
  } catch {
    return { version: 1, clips: {} };
  }
}

function signature(source, start, stat) {
  return createHash("sha256")
    .update(`${source}\0${start}\0${CLIP_LENGTH}\0${stat.size}\0${Math.round(stat.mtimeMs)}\0${CODEC_SIGNATURE}`)
    .digest("hex")
    .slice(0, 20);
}

function assignments(selectedYear) {
  if (!fs.existsSync(LISTS_DIR)) return [];
  const result = [];
  for (const name of fs.readdirSync(LISTS_DIR).sort()) {
    if (!name.endsWith(".txt")) continue;
    const year = name.slice(0, -4);
    if (selectedYear && year !== selectedYear) continue;
    for (const line of fs.readFileSync(path.join(LISTS_DIR, name), "utf8").split("\n")) {
      const [number, file, time] = line.split("|").map((part) => part.trim());
      if (!number || !file || !time) continue;
      result.push({ year, number: String(Number(number)).padStart(2, "0"), file, start: seconds(time) });
    }
  }
  return result;
}

async function convert(item, previous, force, stats) {
  const source = path.join(SOURCE_DIR, ...item.file.split("/"));
  let stat;
  try {
    stat = fs.statSync(source);
    if (!stat.isFile()) throw new Error("source non régulière");
  } catch {
    stats.missing++;
    return previous ?? null;
  }

  const key = `${item.year}/${item.number}`;
  const version = signature(source, item.start, stat);
  const target = path.join(CLIPS_DIR, item.year, `${item.number}.m4a`);
  if (!force && previous?.version === version) {
    try {
      if (fs.statSync(target).size > 0) {
        stats.reused++;
        return previous;
      }
    } catch {}
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.part.m4a`;
  try {
    await run(FFMPEG, [
      "-y", "-v", "error",
      "-ss", String(item.start),
      "-i", source,
      "-t", String(CLIP_LENGTH),
      "-map", "0:a:0",
      "-vn",
      "-ac", "2",
      "-ar", "48000",
      "-c:a", "aac",
      "-b:a", "160k",
      "-movflags", "+faststart",
      "-map_metadata", "-1",
      temp,
    ], { maxBuffer: 1024 * 1024 });
    fs.renameSync(temp, target);
    stats.generated++;
    return {
      key,
      year: item.year,
      number: Number(item.number),
      version,
      source: item.file,
      start: item.start,
      duration: CLIP_LENGTH,
      size: fs.statSync(target).size,
    };
  } catch (error) {
    stats.errors++;
    console.error(`\n  ! ${key} : ${String(error.message || error).split("\n")[0]}`);
    return previous ?? null;
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export async function generateAudioClips(options = {}) {
  if (!fs.existsSync(SOURCE_DIR)) throw new Error(`Disque audio introuvable (${SOURCE_DIR})`);
  try {
    await run(FFMPEG, ["-version"], { maxBuffer: 1024 * 1024 });
  } catch {
    throw new Error("ffmpeg introuvable : installer ffmpeg avant de générer les clips");
  }

  const previous = readAudioClipsIndex();
  const selectedYear = options.year;
  const work = assignments(selectedYear);
  const stats = { total: work.length, generated: 0, reused: 0, missing: 0, errors: 0 };
  const clips = { ...previous.clips };
  const workers = Math.max(1, Math.min(options.workers ?? os.cpus().length - 2, 4));
  let next = 0;
  let finished = 0;

  async function worker() {
    while (next < work.length) {
      const item = work[next++];
      const key = `${item.year}/${item.number}`;
      const clip = await convert(item, previous.clips[key], options.force, stats);
      if (clip) clips[key] = clip;
      finished++;
      process.stdout.write(`\r  clips audio : ${finished}/${work.length}   `);
    }
  }
  await Promise.all(Array.from({ length: workers }, worker));
  process.stdout.write("\n");

  if (!selectedYear) {
    const validKeys = new Set(work.map((item) => `${item.year}/${item.number}`));
    for (const key of Object.keys(clips)) {
      if (validKeys.has(key)) continue;
      delete clips[key];
    }
  }
  const index = { version: 1, codec: CODEC_SIGNATURE, updatedAt: new Date().toISOString(), clips };
  writeAtomic(CLIPS_INDEX_FILE, JSON.stringify(index, null, 2) + "\n");
  return { index, stats };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const started = Date.now();
  const year = process.argv.find((arg) => /^\d{4}$/.test(arg) || arg === "sans-date");
  const { stats } = await generateAudioClips({ force: process.argv.includes("--force"), year });
  console.log(
    `${stats.generated} générés, ${stats.reused} réutilisés, ${stats.missing} sources absentes, ` +
    `${stats.errors} erreurs (${Date.now() - started} ms).`,
  );
  if (stats.errors || stats.missing) process.exitCode = 1;
}
