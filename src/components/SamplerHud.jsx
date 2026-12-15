import { useEffect, useRef } from "react";
import { FIRST_MIDI_NOTE, KEYBOARD_BASE_NOTE, KEY_NAMES, NOTE_NAMES } from "../constants.js";
import { getSamplerStatus } from "../audio/synth.js";
import { useT } from "../i18n.js";
import { toAscii } from "./format.js";

/*
 * SamplerHud.jsx — CE QUE JOUE LE SAMPLER (au-dessus du piano)
 * ------------------------------------------------------------
 * À chaque image (sans passer par React, pour rester fluide) :
 *   1. le cadre au-dessus du piano liste les extraits qui sonnent :
 *        a  C4  #25 1987  [#######.......]  3.2/10.0s  x2
 *        touche, note, n° d'extrait, année, nom source, barre, temps et boucles
 *      « chargement » = l'extrait n'est pas encore prêt ; « source inaccessible » = échec réel.
 *      En haut, le vu-mètre du sampler.
 *   2. les touches du piano qui sonnent s'allument et la progression alimente le média ;
 *   3. la variable CSS --sound-level (0 → 1) est posée sur <main> (niveau du son).
 * Quand une note s'arrête, sa ligne disparaît du cadre (le cadre, lui, reste visible).
 */

const BAR = 18;  // largeur de la barre de lecture (caractères)
const METER = 29; // largeur du vu-mètre
const SMOOTH_UP = 0.5;    // le halo monte vite…
const SMOOTH_DOWN = 0.08; // … et redescend doucement

function noteName(note) {
  return `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
}

function keyLetter(note, isMidi) {
  if (isMidi) return "";
  return KEY_NAMES[note - KEYBOARD_BASE_NOTE] ?? "";
}

function bar(fraction, width) {
  const full = Math.round(Math.max(0, Math.min(1, fraction)) * width);
  return "#".repeat(full) + ".".repeat(width - full);
}

function line(voice, isMidi, t) {
  const head = `${keyLetter(voice.note, isMidi).padEnd(2)}${noteName(voice.note).padEnd(4)} #${String(voice.clip).padStart(2, "0")} ${voice.year}`;
  if (voice.status === "loading") return `${head}  ${voice.filename || ""}  ${toAscii(t("samplerLoading"))}`;
  if (voice.status === "error") return `${head}  ${voice.filename || ""}  ${toAscii(t("samplerError"))}`;
  const time = `${(voice.elapsed % voice.duration).toFixed(1)}/${voice.duration.toFixed(1)}s`;
  const loops = voice.loops > 0 ? `  x${voice.loops + 1}` : "";
  const tail = voice.status === "release" ? "  ~" : "";
  const filename = voice.filename || t("samplerIdle");
  return `${head}  ${filename} @${voice.start ?? 0}s  [${bar(voice.progress, BAR)}]  ${time.padStart(9)}${loops}${tail}`;
}

export default function SamplerHud({ targetRef, isMidi, low }) {
  const t = useT();
  const textRef = useRef(null);
  const isMidiRef = useRef(isMidi);
  const tRef = useRef(t);
  isMidiRef.current = isMidi;
  tRef.current = t;

  useEffect(() => {
    let frame = 0;
    let level = 0;
    let lastText = "";
    let lastBox = null;
    let lastBlocked = false;
    let lit = new Map(); // note → élément de touche allumé à l'image précédente

    function loop() {
      const status = getSamplerStatus();
      if (status.blocked && !lastBlocked) {
        console.warn("Audio bloque : lance avec npm run dev ou interagis une fois avec la page.");
      }
      lastBlocked = status.blocked;

      // 1. Halo : niveau lissé posé sur <main>.
      level += (status.level - level) * (status.level > level ? SMOOTH_UP : SMOOTH_DOWN);
      if (level < 0.001) level = 0;
      targetRef.current?.style.setProperty("--sound-level", level.toFixed(3));

      // 2. Touches de la bande du bas.
      const nowLit = new Map();
      for (const voice of status.voices) {
        const key = document.querySelector(`.piano-key[data-note="${voice.note}"]`);
        if (!key) continue;
        key.classList.add("is-sounding");
        key.classList.toggle("is-loading", voice.status === "loading");
        key.classList.toggle("is-error", voice.status === "error");
        key.style.setProperty("--progress", voice.progress.toFixed(3));
        key.style.setProperty("--fade", voice.fade.toFixed(3));
        const pianoKey = isMidiRef.current
          ? voice.note - FIRST_MIDI_NOTE
          : voice.note - KEYBOARD_BASE_NOTE;
        const media = document.querySelector(
          `.term-box.is-active[data-media-key="${pianoKey}"][data-media-kind="image"]`,
        );
        nowLit.set(voice.note, { key, media });
        if (media) {
          media.style.setProperty("--media-progress", voice.progress.toFixed(3));
          media.classList.toggle("is-media-loading", voice.status === "loading");
          media.classList.toggle("is-media-error", voice.status === "error");
          const source = media.querySelector(".media-source-line");
          const status = voice.status === "loading"
            ? "AUDIO  chargement…"
            : voice.status === "error"
              ? "AUDIO  source inaccessible"
              : `AUDIO  ${voice.filename}  [${voice.progress.toFixed(2)}]`;
          if (source) {
            source.textContent = status;
            source.title = voice.source || "";
          }
        }
      }
      for (const [note, previous] of lit) {
        if (nowLit.has(note)) continue;
        const { key, media } = previous;
        key.classList.remove("is-sounding", "is-loading", "is-error");
        key.style.removeProperty("--progress");
        key.style.removeProperty("--fade");
        if (media) {
          media.style.removeProperty("--media-progress");
          media.classList.remove("is-media-loading", "is-media-error");
          const source = media.querySelector(".media-source-line");
          if (source) source.textContent = "AUDIO  —";
        }
      }
      lit = nowLit;

      // 3. Cadre texte.
      if (textRef.current !== lastBox) {
        lastBox = textRef.current; // cadre ré-affiché : on réécrit tout
        lastText = "";
      }
      if (textRef.current) {
        const head = status.blocked
          ? toAscii(tRef.current("samplerBlocked"))
          : `NOW PLAYING [${bar(level, METER)}]`;
        const visibleVoices = status.voices.slice(0, 6);
        const overflow = status.voices.length - visibleVoices.length;
        const body = status.voices.length
          ? `${visibleVoices.map((voice) => line(voice, isMidiRef.current, tRef.current)).join("\n")}` +
            (overflow > 0 ? `\n+${overflow} voix` : "")
          : toAscii(tRef.current("samplerIdle"));
        textRef.current.classList.toggle("is-idle", status.voices.length === 0);
        const text = `${head}\n${body}`;
        if (text !== lastText) {
          textRef.current.textContent = text;
          textRef.current.title = status.voices
            .map((voice) => voice.source || voice.filename)
            .filter(Boolean)
            .join("\n");
          lastText = text;
        }
      }

      frame = requestAnimationFrame(loop);
    }

    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      targetRef.current?.style.removeProperty("--sound-level");
      for (const { key } of lit.values()) key.classList.remove("is-sounding", "is-loading", "is-error");
    };
  }, [targetRef]);

  return <aside className={`sampler-hud${low ? " is-low" : ""}`} aria-label={t("audioHud")} ref={textRef} />;
}
