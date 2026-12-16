import { useEffect, useRef } from "react";
import { FIRST_MIDI_NOTE, KEYBOARD_BASE_NOTE } from "../constants.js";
import { getSamplerStatus } from "../audio/synth.js";
import { useT } from "../i18n.js";
import { toAscii } from "./format.js";

/*
 * SamplerHud.jsx — SYNCHRONISATION VISUELLE DU SAMPLER (sans panneau flottant)
 * ------------------------------------------------------------
 * À chaque image (sans passer par React, pour rester fluide) :
 *   1. la variable CSS --sound-level (0 → 1) est posée sur <main> (niveau du son) ;
 *   2. les touches du piano qui sonnent s'allument et la progression alimente le média ;
 *   3. le nom des .wav en cours de lecture s'affiche dans la légende (sous le nom des images).
 */

const SMOOTH_UP = 0.5;    // le halo monte vite…
const SMOOTH_DOWN = 0.08; // … et redescend doucement

function voiceLabel(voice, t) {
  const name = voice.filename ? toAscii(voice.filename) : "";
  if (voice.status === "loading") return name ? `${name} (${toAscii(t("samplerLoading"))})` : toAscii(t("samplerLoading"));
  if (voice.status === "error") return name ? `${name} (${toAscii(t("samplerError"))})` : toAscii(t("samplerError"));
  return name;
}

export default function SamplerHud({ targetRef, audioRef, isMidi }) {
  const t = useT();
  const isMidiRef = useRef(isMidi);
  const tRef = useRef(t);
  isMidiRef.current = isMidi;
  tRef.current = t;

  useEffect(() => {
    let frame = 0;
    let level = 0;
    let lastAudioText = "";
    let lastAudioNode = null;
    let lastBlocked = false;
    let lit = new Map(); // note → { key, media } allumés à l'image précédente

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

      // 2. Touches du piano (si affiché) et progression des médias actifs.
      const nowLit = new Map();
      for (const voice of status.voices) {
        const key = document.querySelector(`.piano-key[data-note="${voice.note}"]`);
        if (key) {
          key.classList.add("is-sounding");
          key.classList.toggle("is-loading", voice.status === "loading");
          key.classList.toggle("is-error", voice.status === "error");
          key.style.setProperty("--progress", voice.progress.toFixed(3));
          key.style.setProperty("--fade", voice.fade.toFixed(3));
        }
        const pianoKey = isMidiRef.current
          ? voice.note - FIRST_MIDI_NOTE
          : voice.note - KEYBOARD_BASE_NOTE;
        const media = document.querySelector(
          `.term-box.is-active[data-media-key="${pianoKey}"][data-media-kind="image"]`,
        );
        if (key || media) nowLit.set(voice.note, { key, media });
        if (media) {
          media.style.setProperty("--media-progress", voice.progress.toFixed(3));
          media.classList.toggle("is-media-loading", voice.status === "loading");
          media.classList.toggle("is-media-error", voice.status === "error");
          const source = media.querySelector(".media-source-line");
          const mediaStatus = voice.status === "loading"
            ? "AUDIO  chargement…"
            : voice.status === "error"
              ? "AUDIO  source inaccessible"
              : `AUDIO  ${voice.filename}  [${voice.progress.toFixed(2)}]`;
          if (source) {
            source.textContent = mediaStatus;
            source.title = voice.source || "";
          }
        }
      }
      for (const [note, previous] of lit) {
        if (nowLit.has(note)) continue;
        const { key, media } = previous;
        if (key) {
          key.classList.remove("is-sounding", "is-loading", "is-error");
          key.style.removeProperty("--progress");
          key.style.removeProperty("--fade");
        }
        if (media) {
          media.style.removeProperty("--media-progress");
          media.classList.remove("is-media-loading", "is-media-error");
          const source = media.querySelector(".media-source-line");
          if (source) source.textContent = "AUDIO  —";
        }
      }
      lit = nowLit;

      // 3. Nom des .wav dans la légende (sous le nom des images).
      const audioNode = audioRef?.current ?? null;
      if (audioNode !== lastAudioNode) {
        lastAudioNode = audioNode;
        lastAudioText = "";
      }
      if (audioNode) {
        const labels = [...new Set(status.voices.map((voice) => voiceLabel(voice, tRef.current)).filter(Boolean))];
        const text = status.blocked && status.voices.length > 0
          ? toAscii(tRef.current("samplerBlocked"))
          : labels.join(" + ");
        const hasError = status.voices.some((voice) => voice.status === "error");
        const allLoading = status.voices.length > 0 && status.voices.every((voice) => voice.status === "loading");
        audioNode.classList.toggle("is-playing", status.voices.length > 0 && !hasError && !allLoading);
        audioNode.classList.toggle("is-loading", allLoading);
        audioNode.classList.toggle("is-error", hasError);
        if (text !== lastAudioText) {
          audioNode.textContent = text;
          audioNode.title = status.voices
            .map((voice) => voice.source || voice.filename)
            .filter(Boolean)
            .join("\n");
          lastAudioText = text;
        }
      }

      frame = requestAnimationFrame(loop);
    }

    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      targetRef.current?.style.removeProperty("--sound-level");
      for (const { key, media } of lit.values()) {
        if (key) key.classList.remove("is-sounding", "is-loading", "is-error");
        if (media) {
          media.style.removeProperty("--media-progress");
          media.classList.remove("is-media-loading", "is-media-error");
        }
      }
      if (audioRef?.current) {
        audioRef.current.textContent = "";
        audioRef.current.title = "";
        audioRef.current.classList.remove("is-playing", "is-loading", "is-error");
      }
    };
  }, [targetRef, audioRef]);

  return null;
}
