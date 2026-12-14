import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const PROJECT_DIR = fileURLToPath(new URL("..", import.meta.url));
export const ENV_FILES = [
  path.join(PROJECT_DIR, "installation/.env"),
  path.join(PROJECT_DIR, ".env"),
];

function interpolate(value) {
  return value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (_, braced, plain) => process.env[braced || plain] ?? "",
  ).replace(/^~(?=\/|$)/, os.homedir());
}

function parseLine(line) {
  const text = line.trim();
  if (!text || text.startsWith("#")) return null;
  const normalized = text.startsWith("export ") ? text.slice(7).trim() : text;
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(normalized);
  if (!match) return null;
  let value = match[2].trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  } else {
    value = value.replace(/\s+#.*$/, "");
  }
  return [match[1], interpolate(value)];
}

export function loadProjectEnv(files = ENV_FILES) {
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const entry = parseLine(line);
      if (entry && process.env[entry[0]] === undefined) process.env[entry[0]] = entry[1];
    }
  }
  return process.env;
}

export function findExecutable(name) {
  const configured = process.env[`${name.toUpperCase()}_PATH`];
  let brewPrefix = null;
  if (name === "ffmpeg" || name === "ffprobe") {
    for (const brew of ["brew", "/opt/homebrew/bin/brew", "/usr/local/bin/brew"]) {
      try {
        brewPrefix = execFileSync(brew, ["--prefix", "ffmpeg"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        break;
      } catch {}
    }
  }
  const candidates = [
    configured,
    ...(process.env.PATH || "").split(path.delimiter).map((dir) => path.join(dir, name)),
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
    `/opt/homebrew/opt/ffmpeg/bin/${name}`,
    `/usr/local/opt/ffmpeg/bin/${name}`,
    ...(brewPrefix ? [path.join(brewPrefix, "bin", name)] : []),
  ].filter(Boolean);
  return candidates.find((candidate) => {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }) ?? name;
}
