import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
