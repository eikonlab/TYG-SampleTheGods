import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectEnv } from "./env.mjs";

loadProjectEnv();

const ALLOWED_TYPES = new Set(["session_start", "session_end", "key", "year"]);
const ALLOWED_SOURCES = new Set(["midi", "keyboard", "pointer"]);
const ALLOWED_KINDS = new Set(["image", "video", "empty"]);
const MAX_BODY_BYTES = 64 * 1024;
const MAX_BATCH = 200;

export function analyticsDir(override) {
  if (override) return path.resolve(override);
  if (process.env.TYG_ANALYTICS_DIR) return path.resolve(process.env.TYG_ANALYTICS_DIR);
  return path.join(os.homedir(), "Library", "Logs", "TYG-analytics");
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function localDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function localMonthKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

function cleanText(value, max = 32) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function cleanInt(value, min = 0, max = 1_000_000) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanRatio(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(0, Math.min(1, n)) * 100) / 100;
}

function sanitizeEvent(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!ALLOWED_TYPES.has(raw.type)) return null;
  const tsNum = Number(raw.ts);
  const ts = Number.isFinite(tsNum) && tsNum > 1_500_000_000_000 && tsNum < 4_100_000_000_000
    ? Math.round(tsNum)
    : Date.now();

  if (raw.type === "session_start") {
    return { type: "session_start", ts, year: cleanText(raw.year, 16) };
  }
  if (raw.type === "session_end") {
    return {
      type: "session_end",
      ts,
      durationSec: cleanInt(raw.durationSec, 0, 86_400),
      keys: cleanInt(raw.keys, 0, 100_000),
      destroyPeak: cleanRatio(raw.destroyPeak),
    };
  }
  if (raw.type === "key") {
    return {
      type: "key",
      ts,
      key: cleanInt(raw.key, 0, 127),
      year: cleanText(raw.year, 16),
      kind: ALLOWED_KINDS.has(raw.kind) ? raw.kind : "empty",
      source: ALLOWED_SOURCES.has(raw.source) ? raw.source : "keyboard",
      chord: Boolean(raw.chord),
    };
  }
  if (raw.type === "year") {
    return {
      type: "year",
      ts,
      year: cleanText(raw.year, 16),
      from: cleanText(raw.from, 16),
    };
  }
  return null;
}

let dirReady = null;
async function appendEvents(events, dir = analyticsDir()) {
  if (!events.length) return;
  if (!dirReady) dirReady = fs.promises.mkdir(dir, { recursive: true });
  await dirReady;
  const byMonth = new Map();
  for (const event of events) {
    const month = localMonthKey(new Date(event.ts));
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(JSON.stringify(event));
  }
  await Promise.all(
    [...byMonth.entries()].map(([month, lines]) =>
      fs.promises.appendFile(path.join(dir, `events-${month}.jsonl`), `${lines.join("\n")}\n`, "utf8"),
    ),
  );
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("Payload too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function parseDateFilter({ today, days, from, to } = {}) {
  const now = new Date();
  let fromKey = typeof from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null;
  let toKey = typeof to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : null;
  if (today) {
    const key = localDateKey(now);
    fromKey = key;
    toKey = key;
  } else if (days && Number.isFinite(Number(days)) && Number(days) > 0) {
    const start = new Date(now);
    start.setDate(start.getDate() - (Math.floor(Number(days)) - 1));
    fromKey = localDateKey(start);
    if (!toKey) toKey = localDateKey(now);
  }
  return { fromKey, toKey };
}

export function summarizeAnalytics(options = {}) {
  const dir = analyticsDir(options.dir);
  const { fromKey, toKey } = parseDateFilter(options);
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((name) => /^events-\d{4}-\d{2}\.jsonl$/.test(name)).sort()
    : [];

  const totals = {
    sessions: 0,
    completedSessions: 0,
    activeSec: 0,
    avgSessionSec: 0,
    keys: 0,
    chords: 0,
    yearsChanged: 0,
    destroySessions: 0,
    sources: { midi: 0, keyboard: 0, pointer: 0 },
    kinds: { image: 0, video: 0, empty: 0 },
  };
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: 0, keys: 0 }));
  const dailyMap = new Map();
  const slotMap = new Map();
  const yearMap = new Map();
  let firstTs = null;
  let lastTs = null;

  const ensureDay = (date) => {
    if (!dailyMap.has(date)) {
      dailyMap.set(date, { date, sessions: 0, completedSessions: 0, activeSec: 0, keys: 0, yearsChanged: 0 });
    }
    return dailyMap.get(date);
  };
  const ensureSlot = (date, hour) => {
    const id = `${date}T${pad2(hour)}`;
    if (!slotMap.has(id)) slotMap.set(id, { date, hour, sessions: 0, keys: 0, yearsChanged: 0 });
    return slotMap.get(id);
  };
  const ensureYear = (year) => {
    const label = year || "inconnu";
    if (!yearMap.has(label)) yearMap.set(label, { year: label, visits: 0, keys: 0, images: 0, videos: 0 });
    return yearMap.get(label);
  };

  for (const file of files) {
    const month = file.slice(7, 14);
    if (fromKey && month < fromKey.slice(0, 7)) continue;
    if (toKey && month > toKey.slice(0, 7)) continue;
    const content = fs.readFileSync(path.join(dir, file), "utf8");
    for (const line of content.split("\n")) {
      if (!line.trim()) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (!event?.ts || !event?.type) continue;
      const d = new Date(event.ts);
      const dateKey = localDateKey(d);
      if (fromKey && dateKey < fromKey) continue;
      if (toKey && dateKey > toKey) continue;
      const hour = d.getHours();
      if (firstTs === null || event.ts < firstTs) firstTs = event.ts;
      if (lastTs === null || event.ts > lastTs) lastTs = event.ts;

      const day = ensureDay(dateKey);
      const slot = ensureSlot(dateKey, hour);

      if (event.type === "session_start") {
        totals.sessions += 1;
        hourly[hour].sessions += 1;
        day.sessions += 1;
        slot.sessions += 1;
        if (event.year) ensureYear(event.year).visits += 1;
      } else if (event.type === "session_end") {
        const sec = Number(event.durationSec) || 0;
        totals.completedSessions += 1;
        totals.activeSec += sec;
        day.completedSessions += 1;
        day.activeSec += sec;
        if ((Number(event.destroyPeak) || 0) >= 0.1) totals.destroySessions += 1;
      } else if (event.type === "key") {
        totals.keys += 1;
        if (event.chord) totals.chords += 1;
        if (totals.sources[event.source] !== undefined) totals.sources[event.source] += 1;
        if (totals.kinds[event.kind] !== undefined) totals.kinds[event.kind] += 1;
        hourly[hour].keys += 1;
        day.keys += 1;
        slot.keys += 1;
        const y = ensureYear(event.year);
        y.keys += 1;
        if (event.kind === "image") y.images += 1;
        else if (event.kind === "video") y.videos += 1;
      } else if (event.type === "year") {
        totals.yearsChanged += 1;
        day.yearsChanged += 1;
        slot.yearsChanged += 1;
        ensureYear(event.year).visits += 1;
      }
    }
  }

  totals.avgSessionSec = totals.completedSessions
    ? Math.round(totals.activeSec / totals.completedSessions)
    : 0;

  const daily = [...dailyMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((day) => ({
      date: day.date,
      sessions: day.sessions,
      keys: day.keys,
      activeSec: day.activeSec,
      avgSessionSec: day.completedSessions ? Math.round(day.activeSec / day.completedSessions) : 0,
      yearsChanged: day.yearsChanged,
    }));

  const slots = [...slotMap.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.hour - b.hour,
  );

  const activeDays = daily.length || 1;
  const hourlyWithAvg = hourly.map((entry) => ({
    ...entry,
    avgKeysPerDay: Math.round((entry.keys / activeDays) * 10) / 10,
  }));

  const years = [...yearMap.values()].sort(
    (a, b) => b.keys - a.keys || b.visits - a.visits || a.year.localeCompare(b.year),
  );

  return {
    dir,
    filter: { from: fromKey, to: toKey },
    range: {
      first: firstTs ? new Date(firstTs).toISOString() : null,
      last: lastTs ? new Date(lastTs).toISOString() : null,
      activeDays: daily.length,
    },
    totals,
    hourly: hourlyWithAvg,
    daily,
    slots,
    years,
  };
}

export function formatCsv(summary) {
  const lines = ["date,hour,sessions,keys,years_changed"];
  for (const slot of summary.slots) {
    lines.push(`${slot.date},${pad2(slot.hour)},${slot.sessions},${slot.keys},${slot.yearsChanged}`);
  }
  return `${lines.join("\n")}\n`;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${pad2(m)}m ${pad2(r)}s`;
  if (m > 0) return `${m}m ${pad2(r)}s`;
  return `${r}s`;
}

function bar(value, max, width = 24) {
  if (!max || !value) return "";
  return "#".repeat(Math.max(1, Math.round((value / max) * width)));
}

function printReport(summary) {
  const { totals, range, hourly, daily, years, filter, dir } = summary;
  const scope = filter.from || filter.to
    ? `${filter.from ?? "début"} -> ${filter.to ?? "aujourd'hui"}`
    : "toutes les données";
  console.log(`SAMPLE THE GODS — Analytics (${scope})`);
  console.log(`Dossier : ${dir}`);
  if (!totals.sessions && !totals.keys && !totals.yearsChanged) {
    console.log("\nAucune donnée enregistrée sur cette période.");
    return;
  }

  const destroyPct = totals.completedSessions
    ? Math.round((totals.destroySessions / totals.completedSessions) * 100)
    : 0;
  console.log("");
  console.log(`Jours actifs       : ${range.activeDays}`);
  console.log(`Sessions           : ${totals.sessions} (${totals.completedSessions} terminées)`);
  console.log(`Durée moyenne      : ${formatDuration(totals.avgSessionSec)} (total ${formatDuration(totals.activeSec)})`);
  console.log(`Touches jouées     : ${totals.keys} (MIDI ${totals.sources.midi}, clavier ${totals.sources.keyboard}, clic ${totals.sources.pointer})`);
  console.log(`Accords            : ${totals.chords}`);
  console.log(`Médias déclenchés  : ${totals.kinds.image} photos, ${totals.kinds.video} vidéos, ${totals.kinds.empty} vides`);
  console.log(`Changements année  : ${totals.yearsChanged}`);
  console.log(`Molette destroy    : ${totals.destroySessions}/${totals.completedSessions} sessions (${destroyPct} %)`);

  console.log("\nPar jour :");
  console.log("  Date        Sessions   Touches   Durée moy.   Années");
  for (const day of daily) {
    console.log(
      `  ${day.date}  ${String(day.sessions).padStart(8)}  ${String(day.keys).padStart(8)}   ${formatDuration(day.avgSessionSec).padStart(10)}   ${String(day.yearsChanged).padStart(6)}`,
    );
  }

  const maxHourKeys = Math.max(...hourly.map((h) => h.keys), 0);
  console.log("\nPar heure de la journée (touches totales / moy. par jour actif) :");
  for (const h of hourly) {
    if (!h.keys && !h.sessions) continue;
    console.log(
      `  ${pad2(h.hour)}h  ${String(h.keys).padStart(5)} (${String(h.avgKeysPerDay).padStart(5)}/j)  ${String(h.sessions).padStart(3)} sess.  ${bar(h.keys, maxHourKeys)}`,
    );
  }

  if (years.length) {
    const top = years.slice(0, 15);
    const maxYearKeys = Math.max(...top.map((y) => y.keys), 1);
    console.log("\nAnnées les plus explorées :");
    for (const y of top) {
      console.log(
        `  ${y.year.padEnd(9)} ${String(y.keys).padStart(5)} touches  ${String(y.visits).padStart(4)} visites  (${y.images} img, ${y.videos} vid)  ${bar(y.keys, maxYearKeys, 18)}`,
      );
    }
  }
}

export function analyticsMiddleware(req, res, next) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = url.pathname;

  if (req.method === "POST" && (pathname === "/__analytics" || pathname.endsWith("/__analytics"))) {
    readJsonBody(req)
      .then((body) => {
        const rawList = Array.isArray(body?.events) ? body.events : [body];
        const events = rawList.slice(0, MAX_BATCH).map(sanitizeEvent).filter(Boolean);
        return appendEvents(events);
      })
      .then(() => {
        res.statusCode = 204;
        res.end();
      })
      .catch(() => {
        res.statusCode = 400;
        res.end();
      });
    return;
  }

  if (req.method === "GET" && (pathname === "/__analytics/stats" || pathname.endsWith("/__analytics/stats"))) {
    try {
      const summary = summarizeAnalytics({
        today: url.searchParams.get("today") === "1",
        days: url.searchParams.get("days") || undefined,
        from: url.searchParams.get("from") || undefined,
        to: url.searchParams.get("to") || undefined,
      });
      if (url.searchParams.get("format") === "csv") {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.end(formatCsv(summary));
      } else {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.end(JSON.stringify(summary, null, 2));
      }
    } catch (error) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: error.message }));
    }
    return;
  }

  next();
}

function parseCliArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--today") options.today = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--csv") options.csv = true;
    else if (arg === "--days") options.days = Number(argv[++i]);
    else if (arg === "--from") options.from = argv[++i];
    else if (arg === "--to") options.to = argv[++i];
    else if (arg === "--dir") options.dir = argv[++i];
  }
  return options;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseCliArgs(process.argv.slice(2));
  const summary = summarizeAnalytics(options);
  if (options.json) console.log(JSON.stringify(summary, null, 2));
  else if (options.csv) process.stdout.write(formatCsv(summary));
  else printReport(summary);
}
