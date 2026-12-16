import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { findExecutable, loadProjectEnv } from "./env.mjs";

loadProjectEnv();

const run = promisify(execFile);
const PROJECT_DIR = fileURLToPath(new URL("..", import.meta.url));
const IMG_DIR = process.env.ARCHIVE_MEDIA_DIR
  ? path.resolve(process.env.ARCHIVE_MEDIA_DIR)
  : path.join(PROJECT_DIR, "src/img");
const WEB_DIR = process.env.ARCHIVE_WEB_DIR
  ? path.resolve(process.env.ARCHIVE_WEB_DIR)
  : path.join(PROJECT_DIR, "src/img-web");
const CACHE_DIR = process.env.ARCHIVE_CACHE_DIR
  ? path.resolve(process.env.ARCHIVE_CACHE_DIR)
  : path.join(PROJECT_DIR, ".cache");
export const INDEX_FILE = path.join(CACHE_DIR, "archive-index.json");
const SCHEMA = 2;
const MEDIA_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp", "mp4", "mov", "m4v"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "m4v"]);
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);
const SCAN_PARALLEL = 24;
const FFPROBE = findExecutable("ffprobe");

function rootIdentity() {
  try {
    return fs.realpathSync(IMG_DIR);
  } catch {
    try {
      return fs.readlinkSync(IMG_DIR);
    } catch {
      return IMG_DIR;
    }
  }
}

export function readMediaIndex(options = {}) {
  try {
    const manifest = JSON.parse(fs.readFileSync(INDEX_FILE, "utf8"));
    if (
      manifest.schema !== SCHEMA ||
      (!options.allowMissingRoot && manifest.root !== rootIdentity()) ||
      !Array.isArray(manifest.files)
    ) return null;
    return manifest;
  } catch {
    return null;
  }
}

function freshCopy(sourceMtime, relative) {
  try {
    return fs.statSync(path.join(WEB_DIR, relative)).mtimeMs >= sourceMtime;
  } catch {
    return false;
  }
}

async function hasMediaHeader(file) {
  let handle;
  try {
    handle = await fs.promises.open(file, "r");
    const buffer = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buffer, 0, 12, 0);
    if (bytesRead < 12) return false;
    const text = buffer.toString("latin1");
    if (buffer[0] === 0xff && buffer[1] === 0xd8) return true;
    if (text.startsWith("\x89PNG")) return true;
    if (text.startsWith("GIF8")) return true;
    if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return true;
    return ["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot"].includes(text.slice(4, 8));
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
}

async function probeVideoDuration(file) {
  try {
    const { stdout } = await run(
      FFPROBE,
      ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file],
      { maxBuffer: 64 * 1024 },
    );
    const duration = Number(stdout.trim());
    return Number.isFinite(duration) && duration > 0 ? duration : 0;
  } catch {
    return 0;
  }
}

async function digest(file) {
  const { createHash } = await import("node:crypto");
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fs.createReadStream(file);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

async function listCandidates(dir, prefix = "", output = []) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (/^[.@#_]/.test(entry.name) || /^(?:in|out)$/i.test(entry.name)) continue;
    const relative = prefix + entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await listCandidates(full, relative + "/", output);
    else {
      const extension = entry.name.split(".").pop().toLowerCase();
      const parts = relative.split("/");
      const mediaRoot = parts.length > 2 ? parts[1] : null;
      const allowed =
        (mediaRoot === "IMG" && IMAGE_EXTENSIONS.has(extension)) ||
        (mediaRoot === "VIDEO" && VIDEO_EXTENSIONS.has(extension));
      if (MEDIA_EXTENSIONS.has(extension) && allowed) {
        output.push({ full, relative, extension });
      }
    }
  }
  return output;
}

function sameFile(previous, stat) {
  return previous?.size === stat.size && previous?.mtime === Math.round(stat.mtimeMs);
}

async function inspect(candidate, previous, options, stats) {
  const stat = await fs.promises.stat(candidate.full);
  const unchanged = !options.force && sameFile(previous, stat);
  if (unchanged && !options.verify) {
    stats.reused++;
    return {
      ...previous,
      web: freshCopy(stat.mtimeMs, candidate.relative + (VIDEO_EXTENSIONS.has(candidate.extension) ? ".mp4" : ".webp")),
      thumb: freshCopy(stat.mtimeMs, candidate.relative + ".thumb.webp"),
      available: true,
    };
  }

  if (!(await hasMediaHeader(candidate.full))) {
    stats.rejected++;
    return null;
  }
  const isVideo = VIDEO_EXTENSIONS.has(candidate.extension);
  const duration = isVideo
    ? (unchanged && previous?.duration) || await probeVideoDuration(candidate.full)
    : 0;
  const hash = options.verify ? await digest(candidate.full) : previous?.hash;
  stats.indexed++;
  return {
    path: candidate.relative,
    size: stat.size,
    mtime: Math.round(stat.mtimeMs),
    duration,
    web: freshCopy(stat.mtimeMs, candidate.relative + (isVideo ? ".mp4" : ".webp")),
    thumb: freshCopy(stat.mtimeMs, candidate.relative + ".thumb.webp"),
    hash,
    available: true,
  };
}

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.part`;
  fs.writeFileSync(temp, data);
  fs.renameSync(temp, file);
}

export async function buildMediaIndex(options = {}) {
  const previous = readMediaIndex();
  if (!fs.existsSync(IMG_DIR)) {
    return {
      manifest: previous
        ? { ...previous, updatedAt: previous.updatedAt, available: false, files: previous.files.map((file) => ({ ...file, available: false })) }
        : { schema: SCHEMA, root: rootIdentity(), updatedAt: null, available: false, files: [] },
      stats: { available: false, indexed: 0, reused: previous?.files.length ?? 0, rejected: 0, removed: 0 },
    };
  }

  const previousFiles = new Map((previous?.files ?? []).map((file) => [file.path, file]));
  const candidates = await listCandidates(IMG_DIR);
  const files = [];
  const stats = { available: true, indexed: 0, reused: 0, rejected: 0, removed: Math.max(0, previousFiles.size - candidates.length) };
  let next = 0;
  async function worker() {
    while (next < candidates.length) {
      const candidate = candidates[next++];
      const item = await inspect(candidate, previousFiles.get(candidate.relative), options, stats);
      if (item) files.push(item);
    }
  }
  await Promise.all(Array.from({ length: SCAN_PARALLEL }, worker));
  files.sort((a, b) => a.path.localeCompare(b.path, "fr", { numeric: true }));
  stats.removed = Math.max(0, previousFiles.size - files.length);
  const manifest = {
    schema: SCHEMA,
    root: rootIdentity(),
    updatedAt: new Date().toISOString(),
    available: true,
    files,
  };
  writeAtomic(INDEX_FILE, JSON.stringify(manifest, null, 2) + "\n");
  return { manifest, stats };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const force = process.argv.includes("--force");
  const verify = process.argv.includes("--verify");
  const started = Date.now();
  const { manifest, stats } = await buildMediaIndex({ force, verify });
  if (!stats.available) {
    console.error(`Disque introuvable (${IMG_DIR}) ; ${manifest.files.length} entrées mises en cache conservées.`);
    process.exitCode = 1;
  } else {
    console.log(
      `Index média : ${manifest.files.length} fichiers, ${stats.indexed} indexés, ${stats.reused} réutilisés, ` +
      `${stats.rejected} rejetés, ${stats.removed} retirés (${Date.now() - started} ms).`,
    );
  }
}
