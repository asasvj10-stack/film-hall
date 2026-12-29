import { AbsoluteFill, Audio, Img, Loop, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { loadFont } from "@remotion/google-fonts/Anton";

const { fontFamily } = loadFont("normal", { weights: ["400"], subsets: ["latin"] });

export const FPS = 30;
/** A short breath after each line, so beats do not run into each other. */
const GAP = 0.22;
/** Captions show this many words at a time, like the short videos people already watch. */
const CHUNK = 3;

export type Beat = {
  img: string;
  audio: string;
  seconds: number;
  say: string;
  /** Drawn looks: scenery and subject as two layers, moved apart for depth. */
  back?: string;
  front?: string;
  /** Real footage look: a video file and its length. */
  video?: string;
  videoSeconds?: number;
};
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

const fill = { width: "100%", height: "100%", objectFit: "cover" } as const;

/** Paper grain and a soft dark edge, so flat drawings feel like something physical under a lamp. */
function Paper() {
  return (
    <>
      <AbsoluteFill style={{ mixBlendMode: "multiply", opacity: 0.16 }}>
        <svg width="100%" height="100%">
          <filter id="grain">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <rect width="100%" height="100%" filter="url(#grain)" />
        </svg>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 42%, rgba(0,0,0,0) 55%, rgba(40,25,10,0.28) 100%)" }} />
    </>
  );
}

function Picture({ beat, n }: { beat: Beat; n: number }) {
  const frame = useCurrentFrame();
  const len = framesOf(beat);
  const dir = n % 2 ? 1 : -1;
  if (beat.video) {
    // Real footage: played silent under the voice, repeated if it is shorter than the line, darkened a little so captions read.
    const clipFrames = Math.max(45, Math.floor(((beat.videoSeconds ?? 8) - 0.6) * FPS));
    return (
      <AbsoluteFill style={{ backgroundColor: "#000" }}>
        <Loop durationInFrames={clipFrames}>
          <OffthreadVideo src={staticFile(beat.video)} muted style={{ ...fill, transform: `scale(${interpolate(frame, [0, len], [1.02, 1.08])})` }} />
        </Loop>
        <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0.05) 35%, rgba(0,0,0,0.45) 78%, rgba(0,0,0,0.55) 100%)" }} />
      </AbsoluteFill>
    );
  }
  if (beat.back && beat.front) {
    // Paper theatre: the scenery slides one way, the subject the other and a little more, with a shadow between them.
    const bx = interpolate(frame, [0, len], [-22 * dir, 22 * dir]);
    const fx = interpolate(frame, [0, len], [16 * dir, -16 * dir]);
    const fz = interpolate(frame, [0, len], [1.0, 1.07]);
    const rise = interpolate(frame, [0, 9], [46, 0], { extrapolateRight: "clamp" });
    const bob = Math.sin(frame / 17) * 5;
    return (
      <AbsoluteFill>
        <Img src={staticFile(beat.back)} style={{ ...fill, transform: `scale(1.12) translateX(${bx}px)` }} />
        <Img
          src={staticFile(beat.front)}
          style={{ ...fill, position: "absolute", inset: 0, transform: `translate(${fx}px, ${rise + bob}px) scale(${fz})`, filter: "drop-shadow(0 22px 16px rgba(30,20,10,0.32))", opacity: interpolate(frame, [0, 6], [0, 1], { extrapolateRight: "clamp" }) }}
        />
        <Paper />
      </AbsoluteFill>
    );
  }
  // One flat picture: a slow push or pull, alternating, so it never sits dead on screen.
  const z = interpolate(frame, [0, len], n % 2 ? [1.14, 1.03] : [1.03, 1.14]);
  const x = interpolate(frame, [0, len], n % 3 === 0 ? [-12, 12] : [10, -10]);
  return (
    <AbsoluteFill>
      <Img src={staticFile(beat.img)} style={{ ...fill, transform: `scale(${z}) translateX(${x}px)` }} />
      <Paper />
    </AbsoluteFill>
  );
}

/** How long one scene keeps showing under the next, for a soft cut. */
const BLEND = 7;

function Scene({ beat, n }: { beat: Beat; n: number }) {
  const frame = useCurrentFrame();
  const len = framesOf(beat);
  return (
    <AbsoluteFill style={{ opacity: n === 0 ? 1 : interpolate(frame, [0, BLEND], [0, 1], { extrapolateRight: "clamp" }) }}>
      <Picture beat={beat} n={n} />
      <Audio src={staticFile(beat.audio)} />
      {frame < len && <Captions beat={beat} />}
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
          <Sequence key={i} from={at} durationInFrames={framesOf(b) + (i < beats.length - 1 ? BLEND : 0)}>
            <Scene beat={b} n={i} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
