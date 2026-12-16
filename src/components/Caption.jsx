import { useT } from "../i18n.js";

/*
 * Caption.jsx — LA LÉGENDE (sous la scène)
 * Affiche uniquement le nom du ou des fichiers .wav en cours de lecture.
 */
export default function Caption({ audioRef }) {
  const t = useT();

  return (
    <div className="caption">
      <span className="caption-audio" ref={audioRef} aria-label={t("audioHud")} />
    </div>
  );
}
