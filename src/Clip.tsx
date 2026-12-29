import { AbsoluteFill, Audio, Img, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { loadFont } from "@remotion/google-fonts/Anton";

const { fontFamily } = loadFont("normal", { weights: ["400"], subsets: ["latin"] });

export const FPS = 30;
/** A short breath after each line, so beats do not run into each other. */
const GAP = 0.22;
/** Captions show this many words at a time, like the short videos people already watch. */
const CHUNK = 3;

export type Beat = { img: string; audio: string; seconds: number; say: string };
export type ClipProps = { beats: Beat[]; ink: string; paper: string };

const framesOf = (b: Beat) => Math.round((b.seconds + GAP) * FPS);
export const totalFrames = (beats: Beat[]) => beats.reduce((n, b) => n + framesOf(b), 0);

/**
 * When each word is spoken. The voice is made one line at a time, so each line's length is known exactly;
 * inside a line, words share the time by their length (long words take longer to say).
 */
function timeWords(b: Beat) {
  const words = b.say.split(/\s+/).filter(Boolean);
  const weight = (w: string) => w.replace(/[^\p{L}\p{N}]/gu, "").length + 1.5 + (/[.,;:!?]$/.test(w) ? 2.5 : 0);
  const sum = words.reduce((n, w) => n + weight(w), 0) || 1;
  let t = 0;
  return words.map((w) => {
    const from = t;
    t += (weight(w) / sum) * b.seconds;
    return { w, from, to: t };
  });
}

function Captions({ beat }: { beat: Beat }) {
  const t = useCurrentFrame() / FPS;
  const words = timeWords(beat);
  if (!words.length) return null;
  let at = words.findIndex((x) => t < x.to);
  if (at < 0) at = words.length - 1;
  // Groups of up to three words that never run past the end of a sentence.
  const starts = [0];
  for (let i = 0, n = 0; i < words.length - 1; i++) {
    n++;
    if (n >= CHUNK || /[.!?]["')]?$/.test(words[i]!.w)) {
      starts.push(i + 1);
      n = 0;
    }
  }
  const start = starts.filter((s) => s <= at).pop() ?? 0;
  const end = starts.find((s) => s > at) ?? words.length;
  const chunk = words.slice(start, end);
  const pop = interpolate(t - chunk[0]!.from, [0, 0.09], [0.86, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 430 }}>
      <div style={{ fontFamily, fontSize: 104, lineHeight: 1.08, textAlign: "center", textTransform: "uppercase", maxWidth: 940, transform: `scale(${pop})`, display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "0 26px" }}>
        {chunk.map((x, i) => (
          <span key={start + i} style={{ color: start + i === at ? "#ffd84a" : "#ffffff", WebkitTextStroke: "14px #111111", paintOrder: "stroke fill", textShadow: "0 8px 0 rgba(0,0,0,.35)" }}>
            {x.w}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
}

function Scene({ beat, n }: { beat: Beat; n: number }) {
  const frame = useCurrentFrame();
  const len = framesOf(beat);
  // A slow push or pull on each picture, alternating, so a still frame never sits dead on screen.
  const z = interpolate(frame, [0, len], n % 2 ? [1.14, 1.03] : [1.03, 1.14]);
  const x = interpolate(frame, [0, len], n % 3 === 0 ? [-12, 12] : [10, -10]);
  const fade = interpolate(frame, [0, 5], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <Img src={staticFile(beat.img)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${z}) translateX(${x}px)`, opacity: n === 0 ? 1 : fade }} />
      <Audio src={staticFile(beat.audio)} />
      <Captions beat={beat} />
    </AbsoluteFill>
  );
}

export function Clip({ beats, paper }: ClipProps) {
  let from = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: paper }}>
      {beats.map((b, i) => {
        const at = from;
        from += framesOf(b);
        return (
          <Sequence key={i} from={at} durationInFrames={framesOf(b)}>
            <Scene beat={b} n={i} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
