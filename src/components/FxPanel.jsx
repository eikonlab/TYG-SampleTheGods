import { EFFECTS, EFFECT_MAX, SOUNDS, SOUND_MAX } from "../state/fxSettings.js";
import { toAscii } from "./format.js";
import { LANG_MODES, useT } from "../i18n.js";

/*
 * FxPanel.jsx — PANNEAU DE RÉGLAGES (touche Ctrl)
 * ------------------------------------------------------------
 * Un curseur par effet visuel (intensité) et par son (volume).
 * Double-clic sur un curseur = retour à 100 %.
 * Les touches tapées dans le panneau ne déclenchent pas le piano / la molette.
 */

function Slider({ id, label, value, max, onChange }) {
  const percent = Math.round(value * 100);
  return (
    <label className="fx-row">
      <span className="fx-label">{toAscii(label)}</span>
      <input
        type="range"
        min="0"
        max={max * 100}
        step="5"
        value={percent}
        onChange={(event) => onChange(id, Number(event.target.value) / 100)}
        onDoubleClick={() => onChange(id, 1)}
      />
      <span className={`fx-value${value === 0 ? " is-off" : value !== 1 ? " is-changed" : ""}`}>
        {value === 0 ? "off" : `${percent}%`}
      </span>
    </label>
  );
}

export default function FxPanel({ settings, crt, perf, langMode, onChange, onReset, onToggleCrt, onTogglePerf, onLangMode, onClose }) {
  const t = useT();
  const labels = { random: t("random"), loop: t("loop"), fixed: t("fixed") };

  return (
    <aside
      className="fx-panel"
      aria-label={t("settingsAria")}
      // Empêche les touches (flèches, lettres) d'agir sur le piano pendant qu'on règle.
      onKeyDown={(event) => {
        if (event.key !== "Control") event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <header className="fx-head">
        <span>
          <span className="accent">^</span> {t("settings")}
        </span>
        <button type="button" className="fx-close" onClick={onClose} aria-label={t("close")}>
          x
        </button>
      </header>

      <section className="fx-section">
        <div className="fx-title">
          <span>{t("effects")}</span>
          <button type="button" className={`fx-toggle${crt ? " is-on" : ""}`} onClick={onToggleCrt}>
            [{crt ? "x" : " "}] {t("cathode")}
          </button>
        </div>
        {EFFECTS.map(({ id, label }) => (
          <Slider key={id} id={id} label={t(label)} value={settings[id]} max={EFFECT_MAX} onChange={onChange} />
        ))}
      </section>

      <section className="fx-section">
        <div className="fx-title">
          <span>{t("sound")}</span>
        </div>
        {SOUNDS.map(({ id, label }) => (
          <Slider key={id} id={id} label={t(label)} value={settings[id]} max={SOUND_MAX} onChange={onChange} />
        ))}
      </section>

      <section className="fx-section">
        <div className="fx-title">
          <span>{t("language")}</span>
          <span>
            {LANG_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                className={`fx-toggle${langMode === mode ? " is-on" : ""}`}
                onClick={() => onLangMode(mode)}
                style={{ marginLeft: 10 }}
              >
                ({langMode === mode ? "x" : " "}) {labels[mode]}
              </button>
            ))}
          </span>
        </div>
        <div className="dim">{t("languageHint")}</div>
      </section>

      <section className="fx-section">
        <div className="fx-title">
          <span>{t("info")}</span>
          <button type="button" className={`fx-toggle${perf ? " is-on" : ""}`} onClick={onTogglePerf}>
            [{perf ? "x" : " "}] {t("performance")}
          </button>
        </div>
      </section>

      <footer className="fx-foot">
        <button type="button" className="fx-reset" onClick={onReset}>
          {t("reset")}
        </button>
        <span className="dim">{t("settingsHint")}</span>
      </footer>
    </aside>
  );
}
