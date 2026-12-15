import { FIRST_MIDI_NOTE, KEYBOARD_BASE_NOTE, KEY_COUNT, KEY_NAMES, MIDI_KEY_COUNT, NOTE_NAMES } from "../constants.js";
import { itemForKey } from "../state/archivesReducer.js";

const BLACK_NOTES = new Set([1, 3, 6, 8, 10]);

function labelFor(key, isMidi) {
  if (!isMidi) return KEY_NAMES[key] ?? "";
  const note = FIRST_MIDI_NOTE + key;
  return note % 12 === 0 ? `C${Math.floor(note / 12) - 1}` : "";
}

export function noteForKey(key, isMidi) {
  return (isMidi ? FIRST_MIDI_NOTE : KEYBOARD_BASE_NOTE) + key;
}

function PianoKey({ keyIndex, whiteIndex, isMidi, isBlack, pressed, unavailable, whiteCount, onKeyDown }) {
  const note = noteForKey(keyIndex, isMidi);
  const label = labelFor(keyIndex, isMidi);
  const className = [
    "piano-key",
    isBlack ? "is-black" : "is-white",
    pressed ? "is-pressed" : "",
    unavailable ? "is-empty" : "",
  ].filter(Boolean).join(" ");
  const style = isBlack
    ? { left: `calc(${whiteIndex + 0.68} * 100% / ${whiteCount})` }
    : { gridColumn: whiteIndex + 1 };

  return (
    <button
      type="button"
      className={className}
      style={style}
      data-note={note}
      title={isMidi ? `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}` : label}
      aria-label={isMidi ? `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}` : `Key ${label}`}
      aria-pressed={pressed}
      onPointerDown={(event) => {
        event.preventDefault();
        onKeyDown(keyIndex);
      }}
      tabIndex={-1}
    >
      {label && <span className="piano-key-label">{label}</span>}
      <span className="piano-key-fill" />
    </button>
  );
}

export default function KeyStrip({ year, keyOffset, pressedKeys, isMidi, onKeyDown }) {
  const keyCount = isMidi ? MIDI_KEY_COUNT : KEY_COUNT;
  const base = isMidi ? FIRST_MIDI_NOTE : KEYBOARD_BASE_NOTE;
  const whiteIndexes = [];
  let whiteIndex = 0;
  for (let key = 0; key < keyCount; key++) {
    const note = (base + key) % 12;
    whiteIndexes.push(BLACK_NOTES.has(note) ? whiteIndex - 1 : whiteIndex++);
  }
  const whiteCount = whiteIndex;
  const keys = Array.from({ length: keyCount }, (_, key) => {
    const isBlack = BLACK_NOTES.has((base + key) % 12);
    const item = itemForKey(year, key, keyOffset, isMidi);
    return (
      <PianoKey
        key={key}
        keyIndex={key}
        whiteIndex={whiteIndexes[key]}
        isMidi={isMidi}
        isBlack={isBlack}
        pressed={pressedKeys.has(key)}
        unavailable={!item || !item.available}
        whiteCount={whiteCount}
        onKeyDown={onKeyDown}
      />
    );
  });

  return (
    <div
      className={`ascii-piano${isMidi ? " is-midi" : ""}`}
      style={{ "--white-count": whiteCount }}
      aria-label="Piano"
    >
      <div className="piano-keys" style={{ gridTemplateColumns: `repeat(${whiteCount}, minmax(0, 1fr))` }}>
        {keys.filter((_, key) => !BLACK_NOTES.has((base + key) % 12))}
      </div>
      <div className="piano-black-keys">
        {keys.filter((_, key) => BLACK_NOTES.has((base + key) % 12))}
      </div>
    </div>
  );
}
