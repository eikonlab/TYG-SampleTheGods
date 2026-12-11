import { createContext, useContext } from "react";

/*
 * i18n.js — LANGUES DE L'INTERFACE
 * ------------------------------------------------------------
 * Chaque touche jouée fait changer la langue des textes (terminal, légende,
 * statut MIDI). Le mode se règle dans le panneau Ctrl :
 *   "random" → une autre langue au hasard (jamais deux fois la même de suite)
 *   "loop"   → toujours dans l'ordre de LANGS
 *   "fixed"  → reste en français
 * Les commandes du terminal (cd, show) ne sont pas traduites.
 * Pour corriger une traduction : modifier STRINGS ci-dessous.
 */

export const LANGS = ["fr", "de", "en"];
export const LANG_MODES = ["random", "loop", "fixed"];
export const DEFAULT_LANG = "fr";

const STRINGS = {
  fr: {
    media: "archive",
    medias: "archives",
    photos: "photos",
    videos: "videos",
    noMedia: "aucune archive",
    noMediaOnKey: "-- aucune archive sur cette touche",
    keysRange: "touches > archives {from}-{to}",
    midiSearching: "MIDI : recherche...",
    midiUnavailable: "MIDI indisponible - clavier ordinateur actif",
    midiRefused: "MIDI refuse - clavier ordinateur actif",
    midiNone: "MIDI : aucun controleur - clavier ordinateur actif",
    midiConnected: "MIDI : {names}",
    sleepLogin: "derniere activation : {date}",
    samplerLoading: "fragmente / chargement de l'archive",
    samplerError: "fragmente / archive introuvable",
    samplerBlocked: "super-ready / audio bloque : joue une touche ou clique une fois",
    samplerIdle: "fragmente / aucun signal",
    settings: "reglages",
    close: "Fermer",
    effects: "super ready / effets",
    cathode: "cathodique",
    sound: "son",
    language: "langue",
    random: "aleatoire",
    loop: "boucle",
    fixed: "fixe (fr)",
    languageHint: "change a chaque touche jouee : fr / de / en",
    info: "infos",
    performance: "infos perf (fps)",
    reset: "reinitialiser",
    settingsHint: "ctrl : fermer - double-clic : 100%",
    settingsAria: "Reglages des effets et du son",
    effectScanlines: "lignes de balayage",
    effectMask: "masque RGB",
    effectRoll: "bande lumineuse",
    effectRollSpeed: "vitesse de la bande",
    effectRollRate: "frequence de la bande",
    effectVignette: "vignettage",
    effectGlow: "lueur du texte",
    effectAberration: "decalage rouge/bleu",
    effectImage: "contraste des images",
    effectFlicker: "scintillement",
    effectJitter: "tremblement",
    effectDistort: "distorsion des lignes",
    effectGlitch: "bug au changement d'annee",
    soundMaster: "volume general",
    soundVideos: "son des videos",
    soundYearGlitch: "bruit de changement d'annee",
    soundSampler: "archives sonores",
    perfFrame: "trame {avg} ms / max {worst} ms",
    perfSlow: "saccades {count}",
    perfMemory: "memoire",
    perfUnavailable: "n/d",
    perfMedia: "archives {images} img - {videos} video ({playing} en lecture)",
    perfScreen: "ecran {screen}",
    timeline: "Annees",
    previousYear: "Annee precedente",
    nextYear: "Annee suivante",
    audioHud: "Archives sonores SAMPLE THE GODS",
  },
  de: {
    media: "Archiv",
    medias: "Archive",
    photos: "Fotos",
    videos: "Videos",
    noMedia: "keine Archive",
    noMediaOnKey: "-- kein Archiv auf dieser Taste",
    keysRange: "Tasten > Archive {from}-{to}",
    midiSearching: "MIDI: Suche...",
    midiUnavailable: "MIDI nicht verfügbar - Computertastatur aktiv",
    midiRefused: "MIDI verweigert - Computertastatur aktiv",
    midiNone: "MIDI: kein Controller - Computertastatur aktiv",
    midiConnected: "MIDI: {names}",
    sleepLogin: "letzte Aktivierung: {date}",
    samplerLoading: "fragmente / Archiv wird geladen",
    samplerError: "fragmente / Archiv nicht gefunden",
    samplerBlocked: "super-ready / Audio blockiert: Taste spielen oder einmal klicken",
    samplerIdle: "fragmente / kein Signal",
    settings: "Einstellungen",
    close: "Schliessen",
    effects: "super ready / Effekte",
    cathode: "Kathode",
    sound: "Ton",
    language: "Sprache",
    random: "zufaellig",
    loop: "Schleife",
    fixed: "fest (fr)",
    languageHint: "wechselt mit jeder gespielten Taste: fr / de / en",
    info: "Infos",
    performance: "Leistungsdaten (fps)",
    reset: "zuruecksetzen",
    settingsHint: "ctrl: schliessen - Doppelklick: 100%",
    settingsAria: "Effekt- und Toneinstellungen",
    effectScanlines: "Abtastzeilen",
    effectMask: "RGB-Maske",
    effectRoll: "Lichtband",
    effectRollSpeed: "Bandgeschwindigkeit",
    effectRollRate: "Bandfrequenz",
    effectVignette: "Vignettierung",
    effectGlow: "Textleuchten",
    effectAberration: "Rot/Blau-Versatz",
    effectImage: "Bildkontrast",
    effectFlicker: "Flimmern",
    effectJitter: "Zittern",
    effectDistort: "Linienverzerrung",
    effectGlitch: "Fehler beim Jahreswechsel",
    soundMaster: "Gesamtlautstaerke",
    soundVideos: "Videoton",
    soundYearGlitch: "Geraeusch beim Jahreswechsel",
    soundSampler: "Tonarchive",
    perfFrame: "Frame {avg} ms / max {worst} ms",
    perfSlow: "Aussetzer {count}",
    perfMemory: "Speicher",
    perfUnavailable: "k. A.",
    perfMedia: "Archive {images} Bild - {videos} Video ({playing} aktiv)",
    perfScreen: "Anzeige {screen}",
    timeline: "Jahre",
    previousYear: "Vorheriges Jahr",
    nextYear: "Naechstes Jahr",
    audioHud: "Tonarchive von SAMPLE THE GODS",
  },
  en: {
    media: "archive",
    medias: "archives",
    photos: "photos",
    videos: "videos",
    noMedia: "no archive",
    noMediaOnKey: "-- no archive on this key",
    keysRange: "keys > archives {from}-{to}",
    midiSearching: "MIDI: searching...",
    midiUnavailable: "MIDI unavailable - computer keyboard active",
    midiRefused: "MIDI denied - computer keyboard active",
    midiNone: "MIDI: no controller - computer keyboard active",
    midiConnected: "MIDI: {names}",
    sleepLogin: "last activation: {date}",
    samplerLoading: "fragmente / loading archive",
    samplerError: "fragmente / archive not found",
    samplerBlocked: "super-ready / audio blocked: play a key or click once",
    samplerIdle: "fragmente / no signal",
    settings: "settings",
    close: "Close",
    effects: "super ready / effects",
    cathode: "cathode ray",
    sound: "sound",
    language: "language",
    random: "random",
    loop: "loop",
    fixed: "fixed (fr)",
    languageHint: "changes with every key played: fr / de / en",
    info: "info",
    performance: "performance (fps)",
    reset: "reset",
    settingsHint: "ctrl: close - double-click: 100%",
    settingsAria: "Visual effect and sound settings",
    effectScanlines: "scan lines",
    effectMask: "RGB mask",
    effectRoll: "light band",
    effectRollSpeed: "band speed",
    effectRollRate: "band frequency",
    effectVignette: "vignette",
    effectGlow: "text glow",
    effectAberration: "red/blue offset",
    effectImage: "image contrast",
    effectFlicker: "flicker",
    effectJitter: "jitter",
    effectDistort: "line distortion",
    effectGlitch: "year-change glitch",
    soundMaster: "master volume",
    soundVideos: "video sound",
    soundYearGlitch: "year-change noise",
    soundSampler: "sound archives",
    perfFrame: "frame {avg} ms / max {worst} ms",
    perfSlow: "slow frames {count}",
    perfMemory: "memory",
    perfUnavailable: "n/a",
    perfMedia: "archives {images} img - {videos} video ({playing} playing)",
    perfScreen: "screen {screen}",
    timeline: "Years",
    previousYear: "Previous year",
    nextYear: "Next year",
    audioHud: "SAMPLE THE GODS sound archives",
  },
};

// t("fr", "keysRange", { from: 1, to: 17 }) → "touches > medias 1-17"
export function translate(lang, key, params = {}) {
  const text = STRINGS[lang]?.[key] ?? STRINGS[DEFAULT_LANG][key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
}

// Langue suivante selon le mode (appelée à chaque touche jouée).
export function nextLang(current, mode) {
  if (mode === "fixed") return DEFAULT_LANG;
  const index = LANGS.indexOf(current);
  if (mode === "loop") return LANGS[(index + 1) % LANGS.length];
  const others = LANGS.filter((lang) => lang !== current);
  return others[Math.floor(Math.random() * others.length)];
}

// Langue en cours, fournie par App.jsx à tous les composants.
export const LangContext = createContext(DEFAULT_LANG);

// Dans un composant : const t = useT();  t("noMedia")
export function useT() {
  const lang = useContext(LangContext);
  const t = (key, params) => translate(lang, key, params);
  t.lang = lang;
  return t;
}
