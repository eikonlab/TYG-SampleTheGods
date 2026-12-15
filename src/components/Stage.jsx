import { useEffect, useRef, useState } from "react";
import { forgetItem } from "../data/years.js";
import { mediaCount, mediaDate, toAscii } from "./format.js";
import PromptIcon from "./PromptIcon.jsx";
import { LangContext, useT } from "../i18n.js";
import SleepScreen from "./SleepScreen.jsx";
import { attachVideo, setVideoVolume } from "../audio/synth.js";
import { figlet } from "./figlet.js";

/*
 * Stage.jsx — LA SCÈNE (un terminal)
 * ------------------------------------------------------------
 * Affiche le journal (log) comme une sortie de terminal : chaque entrée
 * apparaît tout de suite SOUS la précédente, le flux est collé en bas et
 * remonte ; ce qui dépasse en haut disparaît. Aucune superposition.
 *
 *   $ show 1998/rock-11.jpg
 *   ┌─ 1998/rock-11.jpg ───┐
 *   │        image         │
 *   └─ 04/08/1998 ─────────┘
 *
 * Un accord (plusieurs touches ensemble) = plusieurs cadres côte à côte sur
 * la même ligne, à la même hauteur, qui se partagent la largeur.
 */

// Variantes visuelles de chargement. App.css les réduit à une révélation stable
// en fonctionnement normal, avec un mouvement infime à destruction maximale.
const APPEARS = ["steady", "stall", "rewind", "chunks", "flash", "jerky"];
let lastAppear = "";
function randomAppear() {
  const choices = APPEARS.filter((name) => name !== lastAppear);
  lastAppear = choices[Math.floor(Math.random() * choices.length)];
  return lastAppear;
}

const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// Un cadre : titre dans le filet du haut, date (ou lecture vidéo) dans celui du bas.
function MediaBox({ item, aspect, sound, volume, active, keyIndex, onAspect, onFailed }) {
  const t = useT();
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(item.duration || 0);
  const [ended, setEnded] = useState(false);
  const videoRef = useRef(null);
  const [appear] = useState(randomAppear); // tirée une fois, à l'apparition du cadre

  // Son de la vidéo : activé tout de suite. Si le navigateur refuse le son avant toute action
  // de l'utilisateur, la vidéo démarre sans le son, puis le son s'active au premier clic ou à la
  // première touche.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!sound || !active) {
      video.muted = true;
      video.pause();
      return;
    }

    function unlock() {
      video.muted = false;
      if (video.paused && !video.ended) video.play().catch(() => {});
    }

    video.muted = false;
    video.play().catch((error) => {
      if (error.name !== "NotAllowedError") return; // ex. lecture interrompue : rien à faire
      video.muted = true; // son refusé par le navigateur : on joue sans le son en attendant
      video.play().catch(() => {});
      window.addEventListener("pointerdown", unlock, { once: true });
      window.addEventListener("keydown", unlock, { once: true });
    });

    return () => {
      video.pause();
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [sound, active]);

  // Son de la vidéo branché sur le même chemin que le sampler (bugs du son, molette « destruction »).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active) return;
    return attachVideo(video);
  }, [active]);

  // Volume de la vidéo (panneau Ctrl : volume général × son des vidéos).
  useEffect(() => {
    if (videoRef.current) setVideoVolume(videoRef.current, Math.max(0, Math.min(1, volume)));
  }, [volume]);

  let footer;
  if (item.kind === "video") {
    const filled = duration ? Math.round((10 * Math.min(time, duration)) / duration) : 0;
    footer = `${ended || !active ? "[]" : ">"} ${formatTime(time)}/${formatTime(duration)} [${"#".repeat(filled)}${".".repeat(10 - filled)}]`;
  } else {
    footer = mediaDate(item) || toAscii(item.name);
  }

  return (
    <div
      className={`term-box${active ? " is-active" : ""}`}
      data-media-key={keyIndex}
      data-media-kind={item.kind}
      data-media-name={item.name}
      style={{ flexGrow: aspect, "--media-progress": 0 }}
    >
      {item.kind === "video" ? (
        <video
          className="term-img"
          style={{ aspectRatio: aspect }}
          src={item.src}
          poster={item.thumb ?? undefined}
          preload={active ? "metadata" : "none"}
          autoPlay={active}
          playsInline
          ref={videoRef}
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            const { videoWidth, videoHeight } = video;
            if (videoWidth && videoHeight) onAspect(videoWidth / videoHeight);
            setDuration(item.segmentEnd ? item.segmentEnd - item.segmentStart : item.duration || video.duration);
            if (item.segmentStart && Math.abs(video.currentTime - item.segmentStart) > 0.05) {
              video.currentTime = item.segmentStart;
            }
            setEnded(false);
          }}
          onSeeked={(event) => {
            if (active) event.currentTarget.play().catch(() => {});
          }}
          onTimeUpdate={(event) => {
            const video = event.currentTarget;
            const elapsed = Math.max(0, video.currentTime - item.segmentStart);
            setTime(elapsed);
            event.currentTarget.parentElement?.style.setProperty(
              "--media-progress",
              duration ? String(Math.min(1, elapsed / duration)) : "0",
            );
            if (!item.segmentEnd || video.currentTime < item.segmentEnd - 0.03) return;
            if (active) {
              video.currentTime = item.segmentStart;
              video.play().catch(() => {});
              return;
            }
            video.pause();
            setEnded(true);
          }}
          onEnded={(event) => {
            if (active) {
              event.currentTarget.currentTime = item.segmentStart || 0;
              event.currentTarget.play().catch(() => {});
              return;
            }
            setEnded(true);
          }}
          onError={onFailed}
        />
      ) : (
        <img
          className={`term-img appear-${appear}`}
          style={{ aspectRatio: aspect }}
          src={item.src}
          alt={item.name}
          decoding="sync"
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth && naturalHeight) onAspect(naturalWidth / naturalHeight);
          }}
          onError={onFailed}
        />
      )}
      <span className="term-box-label is-bottom">{footer}</span>
      <span className="media-source-line" title={item.path}>
        {item.kind === "video" ? `VIDEO  ${item.name}` : "AUDIO  —"}
      </span>
      <span className="media-progress-line" aria-hidden="true" />
    </div>
  );
}

// Une ligne de médias (1 média, ou plusieurs pour un accord).
function MediaGroup({ entry, sound, volume, onMediaFailed }) {
  const { items, year } = entry;
  const activeItems = new Set((entry.triggers ?? []).map((trigger) => trigger.item));
  // Rapport largeur/hauteur de chaque média, corrigé quand le fichier est chargé.
  const [aspects, setAspects] = useState({});
  const aspectOf = (item) => aspects[item.id] ?? item.width / item.height;
  const sum = items.reduce((total, item) => total + aspectOf(item), 0);
  // Que des images verticales → la ligne a droit à plus de hauteur.
  const isPortrait = items.every((item) => aspectOf(item) < 1);
  const height = isPortrait ? "var(--media-h-portrait)" : "var(--media-h)";

  const labelOf = (item) => item.segmentEnd
    ? `${item.segmentLabel || item.name}#${item.segmentIndex + 1}[${formatTime(item.segmentStart)}-${formatTime(item.segmentEnd)}]`
    : item.name;
  const names = toAscii(items.length === 1 ? labelOf(items[0]) : `{${items.map(labelOf).join(",")}}`);

  return (
    <div className="term-entry">
      <div className="term-line">
        <PromptIcon /> show {toAscii(year)}/{names}
      </div>
      {/* Largeur : celle qui donne aux cadres la hauteur maximale, sans dépasser la scène. */}
      <div
        className="term-group"
        style={{ width: `min(100% - var(--media-indent), calc(${height} * ${sum.toFixed(4)} + ${items.length * 14}px))` }}
      >
        {items.map((item) => (
          <MediaBox
            key={item.id}
            item={item}
            aspect={aspectOf(item)}
            sound={sound}
            volume={volume}
            keyIndex={(entry.triggers ?? []).find((trigger) => trigger.item === item)?.key}
            active={activeItems.has(item)}
            onAspect={(value) => setAspects((current) => ({ ...current, [item.id]: value }))}
            onFailed={() => {
              forgetItem(item); // ne plus le compter ni le proposer
              onMediaFailed(item);
            }}
          />
        ))}
      </div>
    </div>
  );
}

// isLast : derniere entree apparue dans le terminal -> le surlignage de la ligne cd clignote.
function TextEntry({ entry, isLast }) {
  const t = useT();
  if (entry.type === "cd") {
    const photos = entry.count - entry.videos;
    return (
      <div className="term-entry">
        <div className="term-line">
          <PromptIcon /> <span className={`term-highlight${isLast ? " is-latest" : ""}`}>cd {toAscii(entry.year)}/</span>
        </div>
        {/* L'année en grandes lettres, comme « play the piano » sur l'écran de veille. */}
        <pre className="term-figlet" aria-label={entry.year}>
          {figlet(toAscii(entry.year))}
        </pre>
        {/* is-clip : la ligne est coupée net au bord, sans "…" */}
        <div className="term-line dim is-clip">
          {"  "}
          {toAscii(entry.count ? `${mediaCount(entry.count, t)} (${photos} ${t("photos")}, ${entry.videos} ${t("videos")})` : t("noMedia"))}
          {/* Ligne de séparation sur la même ligne (coupée au bord de l'écran) */}
          {" " + "-".repeat(400)}
        </div>
      </div>
    );
  }

  return (
    <div className={`term-line${entry.command ? "" : " dim"}`}>
      {entry.command && <><PromptIcon /> </>}
      {toAscii(entry.textKey ? t(entry.textKey, entry.params) : entry.text)}
      {(entry.errorKey || entry.error) && (
        <span className="term-error"> {toAscii(entry.errorKey ? t(entry.errorKey, entry.params) : entry.error)}</span>
      )}
    </div>
  );
}

// Veille (voir App.jsx) : sleepPhase = "awake" | "typing" | "wiping" | "asleep"
//   typing / wiping → « young gods ~ % clear » en bas ; wiping → le flux s'efface vers le haut
//   asleep          → « Last login… » + « young gods ~ % █ » (sleepSince = date de la veille)
export default function Stage({ year, log, started, videoVolume = 1, onMediaFailed, sleepPhase = "awake", sleepSince, sleepPrompt, typed = "" }) {
  const t = useT();

  return (
    <div className="stage">
      <div className={`terminal${sleepPhase === "wiping" ? " is-clearing" : ""}`}>
        {/* Chaque entrée s'affiche dans la langue où elle a été écrite (entry.lang) :
            le texte déjà écrit ne change pas quand la langue change. */}
        {log.map((entry, index) => (
          <LangContext.Provider key={entry.id} value={entry.lang ?? t.lang}>
            {entry.type === "media" ? (
              <MediaGroup
                entry={entry}
                sound={started}
                volume={videoVolume}
                onMediaFailed={onMediaFailed}
              />
            ) : (
              <TextEntry entry={entry} isLast={index === log.length - 1} />
            )}
          </LangContext.Provider>
        ))}
        {/* Au démarrage / en veille : « Last login… » + « young gods ~ % █ ».
            Sinon : curseur rectangulaire seul qui clignote. */}
        {sleepPhase === "asleep" ? (
          <SleepScreen since={sleepSince} prompt={sleepPrompt} />
        ) : sleepPhase === "typing" || sleepPhase === "wiping" ? (
          <div className="term-line">
            {sleepPrompt} {typed}
            <span className="term-cursor" aria-hidden="true" />
          </div>
        ) : (
          <div className="term-line">
            <span className="term-cursor" aria-hidden="true" />
          </div>
        )}
      </div>
    </div>
  );
}
