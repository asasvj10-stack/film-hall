import { createContext, useContext } from "react";
import { AbsoluteFill, Audio, Easing, Img, Loop, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { loadFont } from "@remotion/google-fonts/Anton";
import { loadFont as loadBody } from "@remotion/google-fonts/Inter";
import { evolvePath, getLength, getPointAtLength, getTangentAtLength } from "@remotion/paths";

const { fontFamily } = loadFont("normal", { weights: ["400"], subsets: ["latin"] });
/** The quieter face for the long film's lower-third captions. */
const { fontFamily: bodyFont } = loadBody("normal", { weights: ["600"], subsets: ["latin"] });

/** The size of the picture a scene is drawn for. A tall video is 1080 by 1920; a widescreen one is 1920 by 1080. */
const Stage = createContext({ w: 1080, h: 1920 });
const WIDE = { w: 1920, h: 1080 };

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
  mid?: string;
  front?: string;
  /** How the subject moves, and what fills the air. */
  move?: string;
  fx?: string[];
  /** Something very close to the lens, shown out of focus. */
  near?: string;
  /** How the scene is framed and how the camera travels. */
  shot?: string;
  cam?: string;
  /** Map arrows, drawn on one after another. */
  arrows?: { d: string; side: string }[];
  /** A real archive photograph laid over the scene for a moment, or filling the screen. */
  photo?: string;
  photoFull?: boolean;
  /** The photograph is the whole scene (the photographs-first look), not a print laid over a drawing. */
  photoOnly?: boolean;
  /** Short sound effects for this scene, by file. */
  sfx?: string;
  /** Real footage look: a video file and its length. */
  video?: string;
  videoSeconds?: number;
  /** The drawn layers of this scene are widescreen (1920 by 1080). In a tall video they sit in a panel. */
  wide?: boolean;
  /** The photograph's width divided by its height, when known. */
  ratio?: number;
  /** The same photograph as the scene before: show a different part of it. */
  again?: boolean;
};
export type ClipProps = { beats: Beat[]; ink: string; paper: string; finish?: string; banner?: string; tag?: string };
/** A chapter of a long film: its title and the scene it starts on. */
export type Chapter = { title: string; from: number };
export type LongProps = { beats: Beat[]; ink: string; paper: string; finish?: string; chapters?: Chapter[] };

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

/** The same "random" number every time for the same seed, so every render of a video is identical. */
const rnd = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const many = (count: number) => Array.from({ length: count }, (_, i) => i);

/**
 * Smoke, dust, cloud and searchlights used to be added here as soft blobs. The builder cannot know where the fire or the
 * ground is in a drawing, so they floated in the wrong place. The Animator now draws them, in ink, attached to their source.
 */
function AirBehind(_: { fx: string[]; n: number }) {
  return null;
}

/** Things in the air in front of everything: rain, snow, embers, tracer fire, the flash of guns. */
function AirInFront({ fx, n }: { fx: string[]; n: number }) {
  const f = useCurrentFrame();
  const { w, h } = useContext(Stage);
  // A gun flash about every second and a half, never faster, and soft, so the video is comfortable to watch.
  const beat = f % 46;
  const flash = fx.includes("flash") ? Math.max(0, 1 - beat / 7) * 0.34 : 0;
  return (
    <AbsoluteFill>
      {fx.includes("rain") &&
        many(90).map((i) => {
          const speed = 46 + rnd(i) * 22;
          const y = ((rnd(i * 3 + n) * (h + 280) + f * speed) % (h + 280)) - 150;
          return <div key={`r${i}`} style={{ position: "absolute", left: rnd(i * 13 + n) * (w + 220) - 100 - y * 0.12, top: y, width: 3, height: 70 + rnd(i * 2) * 50, background: "rgba(225,235,245,0.5)", transform: "rotate(7deg)" }} />;
        })}
      {fx.includes("snow") &&
        many(70).map((i) => {
          const y = ((rnd(i * 3 + n) * (h + 180) + f * (5 + rnd(i) * 5)) % (h + 180)) - 80;
          const r = 6 + rnd(i * 4) * 10;
          return <div key={`w${i}`} style={{ position: "absolute", left: rnd(i * 17 + n) * w + Math.sin(f / 22 + i) * 26, top: y, width: r, height: r, borderRadius: "50%", background: "rgba(255,255,255,0.86)", filter: "blur(1px)" }} />;
        })}
      {fx.includes("embers") &&
        many(34).map((i) => {
          const life = 110 + rnd(i) * 80;
          const t = ((f + rnd(i * 5 + n) * life) % life) / life;
          return <div key={`e${i}`} style={{ position: "absolute", left: rnd(i * 19 + n) * w + Math.sin(f / 14 + i) * 30, top: h - 420 - t * (h - 620), width: 7, height: 7, borderRadius: "50%", background: "#ffb040", boxShadow: "0 0 12px 4px rgba(255,140,40,0.7)", opacity: 1 - t }} />;
        })}
      {flash > 0 && <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 58%, rgba(255,226,160,1), rgba(255,200,120,0) 70%)", opacity: flash }} />}
    </AbsoluteFill>
  );
}

/** Where the subject is at this moment, for each way of moving. */
function subject(move: string, f: number, len: number, dir: number): string {
  const p = len > 1 ? f / len : 0;
  const across = (span: number) => (p - 0.5) * 2 * span * -dir;
  switch (move) {
    case "walk":
      return `translate(${across(46)}px, ${-Math.abs(Math.sin(f / 5.5)) * 9}px)`;
    case "drive":
      return `translate(${across(80)}px, ${Math.sin(f * 1.3) * 2.2}px)`;
    case "fly":
      return `translate(${across(100)}px, ${Math.sin(f / 21) * 20}px) rotate(${Math.sin(f / 21 + 1) * 2.2}deg)`;
    case "sail":
      return `translate(${across(34)}px, ${Math.sin(f / 24) * 11}px) rotate(${Math.sin(f / 24 + 0.8) * 1.5}deg)`;
    case "shake":
      return `translate(${(rnd(Math.floor(f / 2)) - 0.5) * 16}px, ${(rnd(Math.floor(f / 2) + 99) - 0.5) * 12}px) scale(1.03)`;
    case "rise":
      return `translate(0px, ${70 - p * 100}px)`;
    case "sink":
      return `translate(${across(10)}px, ${p * 80}px) rotate(${p * 4 * dir}deg)`;
    case "bob":
      return `translate(${across(10)}px, ${Math.sin(f / 15) * 12}px)`;
    default:
      return `translate(${across(16)}px, 0px) scale(${1 + p * 0.05})`;
  }
}

/** Film grain, a gentle grade and dark corners: the finish that makes painted scenes read as footage. */
function Film() {
  const f = useCurrentFrame();
  return (
    <>
      <AbsoluteFill style={{ mixBlendMode: "overlay", opacity: 0.22 }}>
        <svg width="100%" height="100%">
          <filter id="fg">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={f % 12} />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <rect width="100%" height="100%" filter="url(#fg)" />
        </svg>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(40,60,90,0.10), rgba(120,80,30,0.10))", mixBlendMode: "soft-light" }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 50%, rgba(0,0,0,0.42) 100%)" }} />
    </>
  );
}

const SIDE: Record<string, string> = { red: "#c93a2e", blue: "#2f62a3" };

/** Map arrows that draw themselves on, one after another, each with a head that leads the line. */
function Arrows({ arrows, len }: { arrows: { d: string; side: string }[]; len: number }) {
  const f = useCurrentFrame();
  const { w, h } = useContext(Stage);
  const start = Math.round(len * 0.12);
  const each = Math.max(12, Math.round((len * 0.7) / arrows.length));
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
      {arrows.map((a, i) => {
        let total = 0;
        try {
          total = getLength(a.d);
        } catch {
          return null;
        }
        const t = interpolate(f, [start + i * each, start + (i + 1) * each - 4], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
        if (t <= 0 || total < 20) return null;
        const { strokeDasharray, strokeDashoffset } = evolvePath(t, a.d);
        const at = getPointAtLength(a.d, total * t);
        const tan = getTangentAtLength(a.d, Math.max(1, total * t - 1));
        const deg = (Math.atan2(tan.y, tan.x) * 180) / Math.PI;
        const colour = SIDE[a.side] ?? SIDE.red;
        const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round", strokeDasharray, strokeDashoffset } as const;
        return (
          <g key={i}>
            <path d={a.d} stroke="#1d1a16" strokeWidth={30} {...line} />
            <path d={a.d} stroke={colour} strokeWidth={18} {...line} />
            <polygon points="-34,-34 40,0 -34,34" fill={colour} stroke="#1d1a16" strokeWidth={7} strokeLinejoin="round" transform={`translate(${at.x} ${at.y}) rotate(${deg})`} />
          </g>
        );
      })}
    </svg>
  );
}

function Picture({ beat, n, finish }: { beat: Beat; n: number; finish?: string }) {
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
  if (beat.back && beat.front && finish === "film") {
    // A directed shot: layers at different depths, a camera that travels, focus that falls off, and weather between.
    const fx = beat.fx ?? [];
    const shot = beat.shot ?? "medium";
    const map = shot === "map";
    const p = interpolate(frame, [0, len], [0, 1], { extrapolateRight: "clamp", easing: Easing.inOut(Easing.sin) });
    const cam = beat.cam ?? (n % 2 ? "pull" : "push");
    // Each layer answers the camera by how near it is: far things barely move, near things sweep past.
    const layer = (depth: number, base: number) => {
      const z = cam === "push" ? p : cam === "pull" ? 1 - p : 0.5;
      const x = cam === "pan-left" ? (p - 0.5) * 2 : cam === "pan-right" ? (0.5 - p) * 2 : 0;
      const y = cam === "tilt-up" ? (p - 0.5) * 2 : cam === "tilt-down" ? (0.5 - p) * 2 : 0;
      const drift = cam === "hold" ? (p - 0.5) * 8 * depth * dir : 0;
      return `translate(${x * 60 * depth + drift}px, ${y * 70 * depth}px) scale(${base + z * 0.11 * depth})`;
    };
    const soft = shot === "close" ? { back: 8, mid: 3.5 } : shot === "medium" ? { back: 2.5, mid: 0 } : { back: 0, mid: 0 };
    const blur = (px: number) => (px ? `blur(${px}px)` : undefined);
    return (
      <AbsoluteFill style={{ backgroundColor: "#000" }}>
        <AbsoluteFill style={{ filter: map ? undefined : "contrast(1.05) saturate(0.95)" }}>
          <Img src={staticFile(beat.back)} style={{ ...fill, transform: layer(0.3, 1.1), filter: blur(soft.back) }} />
          {beat.mid && <Img src={staticFile(beat.mid)} style={{ ...fill, position: "absolute", inset: 0, transform: layer(0.6, 1.06), filter: blur(soft.mid) }} />}
          <AirBehind fx={fx} n={n} />
          <AbsoluteFill style={{ transform: layer(1, 1) }}>
            <Img src={staticFile(beat.front)} style={{ ...fill, position: "absolute", inset: 0, transform: map ? undefined : subject(beat.move ?? "still", frame, len, dir), filter: "drop-shadow(0 14px 12px rgba(0,0,0,0.28))" }} />
            {beat.arrows?.length ? <Arrows arrows={beat.arrows} len={len} /> : null}
          </AbsoluteFill>
          <AirInFront fx={fx} n={n} />
          {beat.near && <Img src={staticFile(beat.near)} style={{ ...fill, position: "absolute", inset: 0, transform: layer(2.2, 1.12), filter: "blur(13px) brightness(0.8)" }} />}
        </AbsoluteFill>
        <Film />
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

/**
 * A real photograph, shown like a print dropped onto the table: it lands a third of the way into the scene,
 * drifts slowly, and lifts away before the scene ends.
 */
function Print({ beat, n }: { beat: Beat; n: number }) {
  const f = useCurrentFrame();
  const len = framesOf(beat);
  if (!beat.photo) return null;
  // A photograph that is the whole scene is there from the first frame; one laid over a drawing lands a moment in.
  const inAt = beat.photoOnly ? 0 : Math.min(Math.round(len * 0.22), 24);
  const outAt = len - 8;
  if (f < inAt || (f > outAt && !beat.photoFull)) return null;
  if (beat.photoFull) {
    // A picture strong enough for the whole screen: it takes over the scene, with a slow move across it.
    const on = beat.photoOnly ? 1 : interpolate(f, [inAt, inAt + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    // As a whole scene it is filmed like a rostrum camera: a slow travel across the picture so a wide photograph is seen
    // from one side to the other, and on a long scene a cut to a closer look halfway.
    const cutIn = beat.photoOnly && len > 3.4 * FPS && f >= Math.round(len / 2);
    const across = interpolate(f, [0, len], n % 2 ? [18, 82] : [82, 18]);
    const z = interpolate(f, [inAt, len], n % 2 ? [1.12, 1.0] : [1.0, 1.12]);
    const x = interpolate(f, [inAt, len], n % 2 ? [-18, 18] : [18, -18]);
    return (
      <AbsoluteFill style={{ opacity: on, backgroundColor: "#0c0b0a" }}>
        <Img src={staticFile(beat.photo)} style={{ ...fill, transform: "scale(1.25)", filter: "blur(36px) brightness(0.55) saturate(0.8)" }} />
        <AbsoluteFill style={{ justifyContent: "flex-start", paddingTop: 200 }}>
          <div style={{ width: "100%", height: 1120, overflow: "hidden", boxShadow: "0 30px 80px rgba(0,0,0,0.6)" }}>
            <Img
              src={staticFile(beat.photo)}
              style={{ width: "100%", height: 1120, objectFit: "cover", objectPosition: beat.photoOnly ? `${across}% 40%` : undefined, transform: beat.photoOnly ? `scale(${(cutIn ? 1.22 : 1.02) + (f / len) * 0.06})` : `scale(${z}) translateX(${x}px)`, filter: "contrast(1.06)" }}
            />
          </div>
        </AbsoluteFill>
        <Film />
      </AbsoluteFill>
    );
  }
  const land = interpolate(f, [inAt, inAt + 7], [0, 1], { extrapolateRight: "clamp" });
  const lift = interpolate(f, [outAt - 6, outAt], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const tilt = (n % 2 ? 1 : -1) * 2.4;
  return (
    <AbsoluteFill style={{ alignItems: "center", paddingTop: 300, opacity: Math.min(land, lift) }}>
      <div style={{ width: 860, padding: "22px 22px 30px", background: "#f4efe2", boxShadow: "0 30px 60px rgba(0,0,0,0.55)", transform: `translateY(${(1 - land) * -80}px) rotate(${tilt + (1 - land) * 5}deg) scale(${interpolate(f, [inAt, outAt], [1.0, 1.06])})` }}>
        <Img src={staticFile(beat.photo)} style={{ width: "100%", maxHeight: 760, objectFit: "cover", display: "block", filter: "contrast(1.05)" }} />
      </div>
    </AbsoluteFill>
  );
}

/** The hook as a few words at the top for the first seconds, so a viewer with the sound off still gets it. */
function Banner({ text }: { text: string }) {
  const f = useCurrentFrame();
  const show = Math.min(interpolate(f, [0, 5], [0, 1], { extrapolateRight: "clamp" }), interpolate(f, [84, 96], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  if (!text || show <= 0) return null;
  return (
    <AbsoluteFill style={{ alignItems: "center", paddingTop: 250, opacity: show }}>
      <div style={{ fontFamily, fontSize: 82, lineHeight: 1.05, textTransform: "uppercase", textAlign: "center", color: "#111", background: "#ffd84a", padding: "14px 34px", maxWidth: 900, transform: `rotate(-2deg) scale(${interpolate(f, [0, 6], [1.25, 1], { extrapolateRight: "clamp" })})`, boxShadow: "0 10px 0 rgba(0,0,0,0.35)" }}>{text}</div>
    </AbsoluteFill>
  );
}

/** How long one scene keeps showing under the next, for a soft cut. */
const BLEND = 7;

/**
 * A widescreen drawn scene inside a tall video (the short cut of a long film): the whole scene, arrows and all, sits in a
 * panel across the screen, over a dark blurred copy of its own scenery.
 */
function WidePanel({ beat, n, finish }: { beat: Beat; n: number; finish?: string }) {
  // A map is shown whole, edge to edge. Anything else is shown larger, with its far left and right left out.
  const k = beat.shot === "map" ? 1080 / WIDE.w : 0.8;
  return (
    <AbsoluteFill style={{ backgroundColor: "#0c0b0a" }}>
      <Img src={staticFile(beat.back!)} style={{ ...fill, transform: "scale(1.25)", filter: "blur(36px) brightness(0.5) saturate(0.8)" }} />
      <div style={{ position: "absolute", left: 0, top: 200 + Math.round((1120 - WIDE.h * k) / 2), width: 1080, height: WIDE.h * k, overflow: "hidden", boxShadow: "0 30px 80px rgba(0,0,0,0.6)" }}>
        <div style={{ position: "absolute", left: (1080 - WIDE.w * k) / 2, top: 0, width: WIDE.w, height: WIDE.h, transform: `scale(${k})`, transformOrigin: "0 0", overflow: "hidden" }}>
          <Stage.Provider value={WIDE}>
            <Picture beat={beat} n={n} finish={finish} />
          </Stage.Provider>
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** A few words at the end of a short cut, pointing to the full film. */
function Tag({ text, total }: { text: string; total: number }) {
  const f = useCurrentFrame();
  const from = Math.max(0, total - 84);
  const show = interpolate(f, [from, from + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  if (!text || show <= 0) return null;
  return (
    <AbsoluteFill style={{ alignItems: "center", paddingTop: 250, opacity: show }}>
      <div style={{ fontFamily, fontSize: 64, lineHeight: 1.05, textTransform: "uppercase", textAlign: "center", color: "#111", background: "#ffd84a", padding: "12px 30px", maxWidth: 900, boxShadow: "0 10px 0 rgba(0,0,0,0.35)" }}>{text}</div>
    </AbsoluteFill>
  );
}

function Scene({ beat, n, finish }: { beat: Beat; n: number; finish?: string }) {
  const frame = useCurrentFrame();
  const len = framesOf(beat);
  return (
    <AbsoluteFill style={{ opacity: n === 0 ? 1 : interpolate(frame, [0, BLEND], [0, 1], { extrapolateRight: "clamp" }) }}>
      {/* A long scene gets a second shot: the picture punches in halfway, so something changes every two to four seconds. */}
      {beat.wide && beat.back && beat.front ? (
        <WidePanel beat={beat} n={n} finish={finish} />
      ) : (
        <AbsoluteFill style={{ transform: len > 3.4 * FPS && frame >= Math.round(len / 2) && !beat.video && beat.shot !== "map" ? `scale(1.16) translateY(${n % 2 ? -26 : 20}px)` : undefined }}>
          <Picture beat={beat} n={n} finish={finish} />
        </AbsoluteFill>
      )}
      <Print beat={beat} n={n} />
      <Audio src={staticFile(beat.audio)} />
      {beat.sfx && <Audio src={staticFile(beat.sfx)} volume={0.5} />}
      {frame < len && <Captions beat={beat} />}
    </AbsoluteFill>
  );
}

export function Clip({ beats, paper, finish, banner, tag }: ClipProps) {
  let from = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: paper }}>
      {beats.map((b, i) => {
        const at = from;
        from += framesOf(b);
        return (
          <Sequence key={i} from={at} durationInFrames={framesOf(b) + (i < beats.length - 1 ? BLEND : 0)}>
            <Scene beat={b} n={i} finish={finish} />
            {i === 0 && banner ? <Banner text={banner} /> : null}
          </Sequence>
        );
      })}
      {tag ? <Tag text={tag} total={totalFrames(beats)} /> : null}
    </AbsoluteFill>
  );
}

/* ───────── The long film: widescreen, chapters, lower-third captions ───────── */

/** How long a chapter card holds the screen (1.5 seconds). */
export const CARD = 45;

/** Where every scene and chapter card starts, in frames. The builder script does the same sum to cut the film into parts. */
export function longPlan(beats: Beat[], chapters: Chapter[] = []) {
  const starts = new Map<number, string>();
  for (const c of chapters) if (Number.isInteger(c.from) && c.from > 0 && c.from < beats.length && !starts.has(c.from)) starts.set(c.from, String(c.title ?? ""));
  const at: number[] = [];
  const cards: { at: number; title: string; beat: number; n: number }[] = [];
  let t = 0;
  for (const [i, b] of beats.entries()) {
    if (starts.has(i)) {
      cards.push({ at: t, title: starts.get(i)!, beat: i, n: cards.length + 2 });
      t += CARD;
    }
    at.push(t);
    t += framesOf(b);
  }
  return { at, cards, total: t };
}

/** Lower-third captions: a phrase at a time, two lines at most, the spoken word lit, well inside the safe area. */
function LowerThird({ beat }: { beat: Beat }) {
  const t = useCurrentFrame() / FPS;
  const words = timeWords(beat);
  if (!words.length) return null;
  let at = words.findIndex((x) => t < x.to);
  if (at < 0) at = words.length - 1;
  // A phrase ends at the end of a sentence, at a comma once it is long enough, or before it would pass 58 letters.
  const starts = [0];
  for (let i = 0, n = 0; i < words.length - 1; i++) {
    n += words[i]!.w.length + 1;
    const w = words[i]!.w;
    if (/[.!?]["')]?$/.test(w) || (n >= 30 && /[,;:]$/.test(w)) || n + words[i + 1]!.w.length > 58) {
      starts.push(i + 1);
      n = 0;
    }
  }
  const start = starts.filter((s) => s <= at).pop() ?? 0;
  const end = starts.find((s) => s > at) ?? words.length;
  const chunk = words.slice(start, end);
  const on = interpolate(t - chunk[0]!.from, [0, 0.12], [0.4, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 78 }}>
      <div style={{ fontFamily: bodyFont, fontWeight: 600, fontSize: 48, lineHeight: 1.24, textAlign: "center", maxWidth: 1240, padding: "10px 28px 13px", borderRadius: 10, background: "rgba(12,11,10,0.66)", textWrap: "balance", opacity: on }}>
        {chunk.map((x, i) => (
          <span key={start + i} style={{ color: start + i === at ? "#ffd84a" : "#ffffff" }}>
            {x.w}
            {i < chunk.length - 1 ? " " : ""}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
}

/**
 * A photograph as a whole widescreen scene, filmed like a rostrum camera: a slow travel across the picture, a cut to a
 * second, closer framing on a long scene, and a different framing when the scene before showed the same photograph.
 * A tall or square photograph is not stretched: it stands in the middle over a dark blurred copy of itself.
 */
function Rostrum({ beat, n }: { beat: Beat; n: number }) {
  const f = useCurrentFrame();
  const { w, h } = useContext(Stage);
  const len = framesOf(beat);
  const p = len > 1 ? f / len : 0;
  const ratio = beat.ratio && beat.ratio > 0.2 && beat.ratio < 6 ? beat.ratio : 1.5;
  const dir = n % 2 ? 1 : -1;
  const cut = len > 5.2 * FPS && f >= Math.round(len * 0.52);
  // Two framings: the whole picture drifting, and a closer look at one side of it.
  const close = beat.again ? !cut : cut;
  const side = beat.again ? -dir : dir;
  const x = close ? 50 + side * (22 - p * 8) : 50 - dir * 14 + dir * 28 * p;
  const y = close ? 36 + p * 6 : 38 + p * 8;
  const z = close ? 1.3 + p * 0.07 : dir > 0 ? 1.03 + p * 0.07 : 1.1 - p * 0.07;
  const src = staticFile(beat.photo!);
  const picture = { width: "100%", height: "100%", objectFit: "cover", objectPosition: `${x}% ${y}%`, transform: `scale(${z})`, transformOrigin: `${x}% ${y}%`, filter: "contrast(1.06)" } as const;
  if (ratio >= 1.2) {
    return (
      <AbsoluteFill style={{ backgroundColor: "#0c0b0a", overflow: "hidden" }}>
        <Img src={src} style={picture} />
        <Film />
      </AbsoluteFill>
    );
  }
  const panel = Math.round(Math.max(h * ratio, w * 0.44));
  return (
    <AbsoluteFill style={{ backgroundColor: "#0c0b0a", overflow: "hidden" }}>
      <Img src={src} style={{ ...fill, transform: `scale(${1.25 + p * 0.05})`, filter: "blur(40px) brightness(0.5) saturate(0.8)" }} />
      <div style={{ position: "absolute", left: (w - panel) / 2, top: 0, width: panel, height: h, overflow: "hidden", boxShadow: "0 0 90px rgba(0,0,0,0.7)" }}>
        <Img src={src} style={{ ...picture, objectPosition: `50% ${close ? 22 + p * 6 : 30 + p * 14}%`, transformOrigin: `50% ${close ? 25 : 40}%`, transform: `scale(${close ? 1.24 + p * 0.05 : 1.0 + p * 0.05})` }} />
      </div>
      <Film />
    </AbsoluteFill>
  );
}

/** One scene of the long film: a photograph or a drawn scene full frame, the voice, and the caption under it. */
function LongScene({ beat, n, finish, first }: { beat: Beat; n: number; finish?: string; first: boolean }) {
  const frame = useCurrentFrame();
  const len = framesOf(beat);
  const drawn = Boolean(beat.back && beat.front);
  return (
    <AbsoluteFill style={{ opacity: first ? 1 : interpolate(frame, [0, BLEND], [0, 1], { extrapolateRight: "clamp" }) }}>
      {beat.photo && !drawn ? (
        <Rostrum beat={beat} n={n} />
      ) : (
        // A long drawn scene gets a second, closer shot halfway, as in the short videos. Maps hold still so their arrows read.
        <AbsoluteFill style={{ transform: drawn && len > 5.2 * FPS && frame >= Math.round(len * 0.52) && beat.shot !== "map" ? `scale(1.14) translateY(${n % 2 ? -14 : 10}px)` : undefined }}>
          <Picture beat={beat} n={n} finish={finish} />
        </AbsoluteFill>
      )}
      <Audio src={staticFile(beat.audio)} />
      {beat.sfx && <Audio src={staticFile(beat.sfx)} volume={0.5} />}
      {frame < len && <LowerThird beat={beat} />}
    </AbsoluteFill>
  );
}

/** A chapter card: the chapter's title over a dark, soft copy of the picture that comes next. */
function Card({ title, n, beat }: { title: string; n: number; beat: Beat }) {
  const f = useCurrentFrame();
  const show = Math.min(interpolate(f, [0, 7], [0, 1], { extrapolateRight: "clamp" }), interpolate(f, [CARD, CARD + BLEND], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const under = beat.photo ?? beat.back ?? beat.img;
  const text = title.trim().slice(0, 60);
  return (
    <AbsoluteFill style={{ backgroundColor: "#0c0b0a", opacity: show, overflow: "hidden" }}>
      {under ? <Img src={staticFile(under)} style={{ ...fill, transform: `scale(${1.2 + f * 0.0012})`, filter: "blur(22px) brightness(0.42) saturate(0.7)" }} /> : null}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "0 220px" }}>
        <div style={{ fontFamily: bodyFont, fontWeight: 600, fontSize: 30, letterSpacing: 10, color: "#d8c79a" }}>{`PART ${n}`}</div>
        <div style={{ width: interpolate(f, [2, 18], [0, 150], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) }), height: 4, background: "#ffd84a", margin: "26px 0 30px" }} />
        <div style={{ fontFamily, fontSize: text.length > 34 ? 84 : 112, lineHeight: 1.06, textTransform: "uppercase", textAlign: "center", color: "#f4efe2", textWrap: "balance", textShadow: "0 6px 0 rgba(0,0,0,0.4)" }}>{text}</div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

export function Long({ beats, finish, chapters }: LongProps) {
  const plan = longPlan(beats, chapters);
  return (
    <Stage.Provider value={WIDE}>
      <AbsoluteFill style={{ backgroundColor: "#0c0b0a" }}>
        {beats.map((b, i) => (
          <Sequence key={i} from={plan.at[i]!} durationInFrames={framesOf(b) + (i < beats.length - 1 ? BLEND : 0)}>
            <LongScene beat={b} n={i} finish={finish} first={i === 0} />
          </Sequence>
        ))}
        {plan.cards.map((c) => (
          <Sequence key={`c${c.beat}`} from={c.at} durationInFrames={CARD + BLEND}>
            <Card title={c.title} n={c.n} beat={beats[c.beat]!} />
          </Sequence>
        ))}
      </AbsoluteFill>
    </Stage.Provider>
  );
}
