import { AbsoluteFill, Audio, Easing, Img, Loop, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { loadFont } from "@remotion/google-fonts/Anton";
import { evolvePath, getLength, getPointAtLength, getTangentAtLength } from "@remotion/paths";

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
  /** Short sound effects for this scene, by file. */
  sfx?: string;
  /** Real footage look: a video file and its length. */
  video?: string;
  videoSeconds?: number;
};
export type ClipProps = { beats: Beat[]; ink: string; paper: string; finish?: string; banner?: string };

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

/** Things in the air behind the subject: smoke, dust, cloud, searchlights. */
function AirBehind({ fx, n }: { fx: string[]; n: number }) {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      {fx.includes("clouds") &&
        many(5).map((i) => {
          const w = 380 + rnd(i + n) * 320;
          const x = ((rnd(i * 3 + n) * 1500 + f * (0.5 + rnd(i) * 0.5)) % 1700) - 400;
          return <div key={`c${i}`} style={{ position: "absolute", left: x, top: 150 + rnd(i * 7) * 520, width: w, height: w * 0.28, borderRadius: "50%", background: "rgba(255,255,255,0.5)", filter: "blur(28px)" }} />;
        })}
      {fx.includes("searchlight") &&
        many(3).map((i) => (
          <div
            key={`s${i}`}
            style={{ position: "absolute", left: 180 + i * 330, bottom: 380, width: 90, height: 1700, transformOrigin: "50% 100%", transform: `rotate(${Math.sin(f / (38 + i * 9) + i * 2) * 24}deg)`, background: "linear-gradient(0deg, rgba(255,250,220,0.55), rgba(255,250,220,0))", clipPath: "polygon(42% 100%, 58% 100%, 100% 0, 0 0)", filter: "blur(6px)" }}
          />
        ))}
      {fx.includes("smoke") &&
        many(16).map((i) => {
          const life = 150 + rnd(i) * 90;
          const t = ((f + rnd(i * 5 + n) * life) % life) / life;
          const size = 120 + t * 420;
          return (
            <div
              key={`m${i}`}
              style={{ position: "absolute", left: 300 + rnd(i * 11 + n) * 480 + t * 160 - size / 2, top: 1120 - t * 950 - size / 2, width: size, height: size, borderRadius: "50%", background: "rgba(38,36,34,0.55)", opacity: Math.sin(Math.PI * Math.min(1, t * 1.15)) * 0.75, filter: "blur(34px)" }}
            />
          );
        })}
      {fx.includes("dust") &&
        many(9).map((i) => {
          const x = ((rnd(i + n * 3) * 1500 + f * (1.2 + rnd(i * 2))) % 1700) - 350;
          return <div key={`d${i}`} style={{ position: "absolute", left: x, top: 1020 + rnd(i * 9) * 330, width: 520, height: 190, borderRadius: "50%", background: "rgba(196,170,128,0.42)", filter: "blur(40px)" }} />;
        })}
    </AbsoluteFill>
  );
}

/** Things in the air in front of everything: rain, snow, embers, tracer fire, the flash of guns. */
function AirInFront({ fx, n }: { fx: string[]; n: number }) {
  const f = useCurrentFrame();
  // A gun flash about every second and a half, never faster, and soft, so the video is comfortable to watch.
  const beat = f % 46;
  const flash = fx.includes("flash") ? Math.max(0, 1 - beat / 7) * 0.34 : 0;
  return (
    <AbsoluteFill>
      {fx.includes("rain") &&
        many(90).map((i) => {
          const speed = 46 + rnd(i) * 22;
          const y = ((rnd(i * 3 + n) * 2200 + f * speed) % 2200) - 150;
          return <div key={`r${i}`} style={{ position: "absolute", left: rnd(i * 13 + n) * 1300 - 100 - y * 0.12, top: y, width: 3, height: 70 + rnd(i * 2) * 50, background: "rgba(225,235,245,0.5)", transform: "rotate(7deg)" }} />;
        })}
      {fx.includes("snow") &&
        many(70).map((i) => {
          const y = ((rnd(i * 3 + n) * 2100 + f * (5 + rnd(i) * 5)) % 2100) - 80;
          const r = 6 + rnd(i * 4) * 10;
          return <div key={`w${i}`} style={{ position: "absolute", left: rnd(i * 17 + n) * 1080 + Math.sin(f / 22 + i) * 26, top: y, width: r, height: r, borderRadius: "50%", background: "rgba(255,255,255,0.86)", filter: "blur(1px)" }} />;
        })}
      {fx.includes("embers") &&
        many(34).map((i) => {
          const life = 110 + rnd(i) * 80;
          const t = ((f + rnd(i * 5 + n) * life) % life) / life;
          return <div key={`e${i}`} style={{ position: "absolute", left: rnd(i * 19 + n) * 1080 + Math.sin(f / 14 + i) * 30, top: 1500 - t * 1300, width: 7, height: 7, borderRadius: "50%", background: "#ffb040", boxShadow: "0 0 12px 4px rgba(255,140,40,0.7)", opacity: 1 - t }} />;
        })}
      {fx.includes("tracers") &&
        many(7).map((i) => {
          const life = 26 + rnd(i) * 14;
          const t = ((f + rnd(i * 5 + n) * 60) % (life + 24)) / life;
          if (t > 1) return null;
          const dir = i % 2 ? 1 : -1;
          return <div key={`t${i}`} style={{ position: "absolute", left: (dir > 0 ? -100 : 1180) + dir * t * 1300, top: 520 + rnd(i * 23 + n) * 560 - t * 180, width: 130, height: 5, borderRadius: 3, background: "linear-gradient(90deg, rgba(255,230,150,0), #ffe9a8)", transform: `rotate(${dir > 0 ? -8 : 188}deg)`, boxShadow: "0 0 10px 2px rgba(255,200,90,0.8)" }} />;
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
  const start = Math.round(len * 0.12);
  const each = Math.max(12, Math.round((len * 0.7) / arrows.length));
  return (
    <svg viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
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
  const inAt = Math.min(Math.round(len * 0.22), 24);
  const outAt = len - 8;
  if (f < inAt || (f > outAt && !beat.photoFull)) return null;
  if (beat.photoFull) {
    // A picture strong enough for the whole screen: it takes over the scene, with a slow move across it.
    const on = interpolate(f, [inAt, inAt + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    const z = interpolate(f, [inAt, len], n % 2 ? [1.12, 1.0] : [1.0, 1.12]);
    const x = interpolate(f, [inAt, len], n % 2 ? [-18, 18] : [18, -18]);
    return (
      <AbsoluteFill style={{ opacity: on, backgroundColor: "#0c0b0a" }}>
        <Img src={staticFile(beat.photo)} style={{ ...fill, transform: "scale(1.25)", filter: "blur(36px) brightness(0.55) saturate(0.8)" }} />
        <AbsoluteFill style={{ justifyContent: "flex-start", paddingTop: 200 }}>
          <Img src={staticFile(beat.photo)} style={{ width: "100%", height: 1120, objectFit: "cover", transform: `scale(${z}) translateX(${x}px)`, filter: "contrast(1.06)", boxShadow: "0 30px 80px rgba(0,0,0,0.6)" }} />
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

function Scene({ beat, n, finish }: { beat: Beat; n: number; finish?: string }) {
  const frame = useCurrentFrame();
  const len = framesOf(beat);
  return (
    <AbsoluteFill style={{ opacity: n === 0 ? 1 : interpolate(frame, [0, BLEND], [0, 1], { extrapolateRight: "clamp" }) }}>
      {/* A long scene gets a second shot: the picture punches in halfway, so something changes every two to four seconds. */}
      <AbsoluteFill style={{ transform: len > 3.4 * FPS && frame >= Math.round(len / 2) && !beat.video && beat.shot !== "map" ? `scale(1.16) translateY(${n % 2 ? -26 : 20}px)` : undefined }}>
        <Picture beat={beat} n={n} finish={finish} />
      </AbsoluteFill>
      <Print beat={beat} n={n} />
      <Audio src={staticFile(beat.audio)} />
      {beat.sfx && <Audio src={staticFile(beat.sfx)} volume={0.5} />}
      {frame < len && <Captions beat={beat} />}
    </AbsoluteFill>
  );
}

export function Clip({ beats, paper, finish, banner }: ClipProps) {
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
    </AbsoluteFill>
  );
}
