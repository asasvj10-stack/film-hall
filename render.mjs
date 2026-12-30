// Film hall. Asks a website for the next video to build, reads each line aloud with Kokoro
// (a free open-source voice), builds the film with Remotion, and hands the MP4 back in pieces.
//
//   node render.mjs                    on GitHub Actions: works through the site's queue (up to MAX_JOBS videos)
//   node render.mjs --local job.json   on a computer: builds one video from a file into out/, uploads nothing
//
// Nothing here costs money and no password is stored: on GitHub the run proves who it is with the short-lived
// token GitHub signs for it. Scripts and titles are never printed, so the run's log stays empty of the business.
import { mkdir, readFile, rm, writeFile, copyFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// Where the queue lives. Kept as a repository secret, so it is not in this public code or in the logs.
const SITE = (process.env.SITE_URL ?? "").replace(/\/$/, "");
const AUDIENCE = process.env.OIDC_AUDIENCE ?? "film-hall";
// The narrator is a blend of several of the free voices, so the channel does not sound like every other one using a stock voice.
// Written as name:weight pairs. A single name with no weight uses that voice as it is.
const VOICE = process.env.VOICE ?? "am_michael:5,am_fenrir:3,am_onyx:2";
const MAX_JOBS = Number(process.env.MAX_JOBS ?? 4);
const PART = 3_000_000;

/** A fresh identity token for every request: they only live a few minutes and a film takes longer than that. */
async function token() {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const ask = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !ask) throw new Error("No GitHub identity here. Run on GitHub Actions, or use --local.");
  const res = await fetch(`${url}&audience=${AUDIENCE}`, { headers: { authorization: `bearer ${ask}` } });
  if (!res.ok) throw new Error(`GitHub would not give an identity token (${res.status}).`);
  return (await res.json()).value;
}
async function site(pathAndQuery, init = {}) {
  const res = await fetch(`${SITE}/api/clips/render${pathAndQuery}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${await token()}` } });
  if (!res.ok) throw new Error(`The site answered ${res.status} to ${pathAndQuery.replace(/[0-9a-f-]{36}/g, "…")}.`);
  return res;
}

let tts;
/** A short sound made from scratch, so nothing is borrowed: a whoosh for a cut, a low hit for the opening. */
async function sound(kind, file) {
  const rate = 24000;
  const n = Math.round(rate * (kind === "hit" ? 0.7 : 0.38));
  const pcm = Buffer.alloc(n * 2);
  let low = 0;
  let seed = 7;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const noise = (seed / 0x3fffffff - 1);
    let v;
    if (kind === "hit") {
      v = Math.sin(2 * Math.PI * (70 - 34 * t) * (i / rate)) * Math.exp(-5 * t) * 0.9 + noise * Math.exp(-40 * t) * 0.3;
    } else {
      // Filtered noise that opens up and closes again.
      const k = 0.04 + 0.5 * Math.sin(Math.PI * t) ** 2;
      low += k * (noise - low);
      v = low * Math.sin(Math.PI * t) ** 2 * 0.8;
    }
    pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + pcm.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(pcm.length, 40);
  await writeFile(file, Buffer.concat([head, pcm]));
}

/** Mixes the voices named in VOICE into one set of voice numbers (each voice file is the same size). */
async function blendVoice() {
  const parts = VOICE.split(",").map((p) => p.trim().split(":")).map(([name, w]) => ({ name, w: Number(w ?? 1) })).filter((p) => /^[a-z]{2}_[a-z]+$/.test(p.name) && p.w > 0);
  if (parts.length < 2) return null;
  const { createRequire } = await import("node:module");
  const dir = path.join(path.dirname(createRequire(import.meta.url).resolve("kokoro-js")), "..", "voices");
  const total = parts.reduce((a, p) => a + p.w, 0);
  let mix;
  for (const p of parts) {
    const b = await readFile(path.join(dir, `${p.name}.bin`));
    const v = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
    mix ??= new Float32Array(v.length);
    if (v.length !== mix.length) throw new Error("The voices to blend are not the same size.");
    for (let i = 0; i < v.length; i++) mix[i] += (v[i] * p.w) / total;
  }
  return { mix, first: parts[0].name };
}

async function speak(text, file, speed = 1.08) {
  if (!tts) {
    const { KokoroTTS } = await import("kokoro-js");
    tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
    const blend = await blendVoice();
    if (blend) {
      const { Tensor, RawAudio } = await import("@huggingface/transformers");
      tts.narrator = blend.first;
      // Same steps the library takes, with the blended voice numbers in place of one voice's.
      tts.generate_from_ids = async (ids, { speed: sp = 1 } = {}) => {
        const at = 256 * Math.min(Math.max(ids.dims.at(-1) - 2, 0), 509);
        const { waveform } = await tts.model({ input_ids: ids, style: new Tensor("float32", blend.mix.slice(at, at + 256), [1, 256]), speed: new Tensor("float32", [sp], [1]) });
        return new RawAudio(waveform.data, 24000);
      };
    }
  }
  const audio = await tts.generate(text, { voice: tts.narrator ?? VOICE, speed });
  await audio.save(file);
  return audio.audio.length / audio.sampling_rate;
}

/** Footage is only ever fetched from the stock library's own servers, and never a huge file. */
async function footage(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !(u.hostname === "pexels.com" || u.hostname.endsWith(".pexels.com"))) throw new Error("Footage from an unexpected place was refused.");
  const res = await fetch(u, { redirect: "follow" });
  if (!res.ok) throw new Error(`A footage file answered ${res.status}.`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > 80_000_000) throw new Error("A footage file was too large.");
  return bytes;
}

/** The width and height of a JPEG or PNG, read from its first bytes. Null when it cannot be told. */
function pictureSize(bytes) {
  try {
    if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    for (let at = 2; at + 9 < bytes.length; ) {
      if (bytes[at] !== 0xff) return null;
      const mark = bytes[at + 1];
      if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) return { w: bytes.readUInt16BE(at + 7), h: bytes.readUInt16BE(at + 5) };
      at += 2 + bytes.readUInt16BE(at + 2);
    }
  } catch {}
  return null;
}

/**
 * Fetches a job's pictures into the public folder and reads every line aloud. `file(ref)` returns the bytes of one of
 * the job's own pictures; `clip(ref)` returns the bytes of a footage file. Returns the scenes as the film wants them.
 */
async function prepare(job, file, clip, pub) {
  const long = job.format === "long";
  await rm(pub, { recursive: true, force: true });
  await mkdir(pub, { recursive: true });
  await sound("hit", path.join(pub, "hit.wav"));
  const beats = [];
  // In a long film the same photograph may serve two scenes running: it is fetched once.
  const fetched = new Map();
  for (const [i, b] of job.beats.entries()) {
    const beat = { img: `job/${i}.jpg`, audio: `job/${i}.wav`, say: b.say };
    const layered = Boolean(b.back && b.front);
    // A long film never shows the flat still of a scene that has a photograph or layers, so it is not fetched.
    const still = !(long && (b.photo || layered));
    if (still) await writeFile(path.join(pub, `${i}.jpg`), await file(b.frame));
    if (layered) {
      await writeFile(path.join(pub, `${i}-back.jpg`), await file(b.back));
      // Cut-out layers arrive as PNG or WebP; the file is named for what it really is.
      const layer = async (ref, name) => {
        const bytes = await file(ref);
        const ext = bytes.subarray(8, 12).toString("latin1") === "WEBP" ? "webp" : "png";
        await writeFile(path.join(pub, `${i}-${name}.${ext}`), bytes);
        return `job/${i}-${name}.${ext}`;
      };
      Object.assign(beat, { back: `job/${i}-back.jpg`, front: await layer(b.front, "front") });
      if (b.mid) beat.mid = await layer(b.mid, "mid");
      if (b.near) beat.near = await layer(b.near, "near");
      if (long) beat.wide = true;
      if (!still) beat.img = beat.back;
    }
    // Only the opening has a sound. The whoosh on every cut was taken out: the owner found it distracting.
    if (i === 0) beat.sfx = "job/hit.wav";
    if (b.photo) {
      const same = fetched.get(b.photo);
      if (same) Object.assign(beat, { photo: same.path, ...(same.ratio ? { ratio: same.ratio } : {}) });
      else {
        const bytes = await file(b.photo);
        await writeFile(path.join(pub, `${i}-photo.jpg`), bytes);
        const size = pictureSize(bytes);
        const ratio = size && size.w > 0 && size.h > 0 ? Math.round((size.w / size.h) * 1000) / 1000 : 0;
        beat.photo = `job/${i}-photo.jpg`;
        if (ratio) beat.ratio = ratio;
        fetched.set(b.photo, { path: beat.photo, ratio });
      }
      if (b.photoFull === true) beat.photoFull = true;
      if (b.photoOnly === true) beat.photoOnly = true;
      // The same photograph as the scene before: the film shows another part of it.
      if (long && i > 0 && job.beats[i - 1].photo === b.photo) beat.again = true;
      if (!still && !layered) beat.img = beat.photo;
    }
    if (layered) {
      if (typeof b.move === "string") beat.move = b.move;
      if (Array.isArray(b.fx)) beat.fx = b.fx.filter((x) => typeof x === "string").slice(0, 3);
      if (typeof b.shot === "string") beat.shot = b.shot;
      if (typeof b.cam === "string") beat.cam = b.cam;
      // Map arrows are plain path data and nothing else.
      if (Array.isArray(b.arrows)) beat.arrows = b.arrows.filter((a) => a && typeof a.d === "string" && a.d.length < 500 && /^[MLQCSTHVZmlqcsthvz0-9\s,.\-]+$/.test(a.d)).slice(0, 5).map((a) => ({ d: a.d, side: a.side === "blue" ? "blue" : "red" }));
    }
    if (b.video && !long) {
      try {
        await writeFile(path.join(pub, `${i}.mp4`), await clip(b.video));
        Object.assign(beat, { video: `job/${i}.mp4`, videoSeconds: Number(b.videoSeconds) || 8 });
      } catch (e) {
        // One missing clip does not sink the film: that scene shows its still picture instead.
        console.error(`Scene ${i + 1}: ${e instanceof Error ? e.message : e} Using the still.`);
      }
    }
    beat.seconds = await speak(b.say, path.join(pub, `${i}.wav`), i === job.beats.length - 1 ? 1.06 : 1.13);
    beats.push(beat);
    if (long && (i + 1) % 20 === 0) console.log(`Voice: ${i + 1} of ${job.beats.length} lines read.`);
  }
  return beats;
}

/**
 * Builds one video. Returns the MP4's path, and for a long film also its short cut and its timings.
 */
async function film(job, file, clip, outFile) {
  const pub = path.join(here, "public", "job");
  const beats = await prepare(job, file, clip, pub);
  const { bundle } = await import("@remotion/bundler");
  const serveUrl = await bundle({ entryPoint: path.join(here, "src", "index.tsx"), publicDir: path.join(here, "public") });
  await mkdir(path.dirname(outFile), { recursive: true });
  const look = { ink: job.ink, paper: job.paper, finish: job.finish === "film" ? "film" : "paper" };
  try {
    if (job.format === "long") return await longFilm(job, beats, look, serveUrl, outFile);
    const { renderMedia, selectComposition } = await import("@remotion/renderer");
    const inputProps = { beats, ...look, banner: typeof job.banner === "string" ? job.banner.slice(0, 48) : "" };
    const composition = await selectComposition({ serveUrl, id: "Clip", inputProps });
    // Real footage has far more detail than a drawing, so it gets a tighter squeeze to stay a few megabytes.
    const moving = beats.some((b) => b.video);
    await renderMedia({ composition, serveUrl, codec: "h264", crf: moving ? 30 : 27, audioCodec: "aac", audioBitrate: "96k", outputLocation: outFile, inputProps, logLevel: "error" });
    return { file: outFile, seconds: beats.reduce((n, b) => n + b.seconds, 0) };
  } finally {
    await rm(pub, { recursive: true, force: true });
  }
}

/* ───────── The long film: widescreen, built a chapter at a time ───────── */

// The same numbers as src/Clip.tsx (FPS, GAP, CARD): the film is cut into parts here by the same sum.
const FPS = 30;
const GAP = 0.22;
const CARD = 45;
const framesOf = (b) => Math.round((b.seconds + GAP) * FPS);

/** Runs the ffmpeg that comes with Remotion, so nothing else has to be installed. */
async function ffmpeg(args) {
  const { spawn } = await import("node:child_process");
  await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(here, "node_modules", "@remotion", "cli", "remotion-cli.js"), "ffmpeg", "-v", "error", "-y", ...args], { stdio: ["ignore", "ignore", "inherit"] });
    p.on("error", reject);
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Joining the film failed (ffmpeg ${code}).`))));
  });
}

/**
 * A long film is drawn one chapter at a time, without sound, so a nine minute film never has to survive as one long
 * render: each part is small, is tried again once if it fails, and the memory used starts fresh for each. The sound is
 * made in one pass for the whole film (so nothing drifts at the joins), and the parts are then joined without re-encoding.
 */
async function longFilm(job, beats, look, serveUrl, outFile) {
  const os = await import("node:os");
  const { renderMedia, selectComposition } = await import("@remotion/renderer");
  const chapters = (Array.isArray(job.chapters) ? job.chapters : [])
    .map((c) => ({ title: typeof c?.title === "string" ? c.title.slice(0, 60) : "", from: Number(c?.from) }))
    .filter((c, k, all) => Number.isInteger(c.from) && c.from >= 0 && c.from < beats.length && all.findIndex((x) => x.from === c.from) === k)
    .sort((a, b) => a.from - b.from);
  // Where every scene starts, with a card before each chapter after the first.
  const cardAt = new Set(chapters.map((c) => c.from).filter((f) => f > 0));
  const at = [];
  let total = 0;
  for (const [i, b] of beats.entries()) {
    if (cardAt.has(i)) total += CARD;
    at.push(total);
    total += framesOf(b);
  }
  const partStarts = [0, ...[...cardAt].sort((a, b) => a - b).map((f) => at[f] - CARD)];
  const inputProps = { beats, ...look, chapters };
  const composition = await selectComposition({ serveUrl, id: "Long", inputProps });
  if (composition.durationInFrames !== total) throw new Error("The film's length did not add up.");
  const dir = path.join(path.dirname(outFile), "parts");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const concurrency = Math.max(1, Math.min(os.cpus().length, 4));
  const parts = [];
  for (const [k, from] of partStarts.entries()) {
    const to = (partStarts[k + 1] ?? total) - 1;
    const part = path.join(dir, `${k}.mp4`);
    const began = Date.now();
    for (let attempt = 0; ; attempt++) {
      try {
        // Squeezed to a steady size: about a megabit a second at most, so nine minutes stays near 60 MB.
        await renderMedia({ composition, serveUrl, codec: "h264", crf: 25, encodingMaxRate: "1100k", encodingBufferSize: "2200k", x264Preset: "faster", muted: true, frameRange: [from, to], concurrency, outputLocation: part, inputProps, logLevel: "error" });
        break;
      } catch (e) {
        if (attempt >= 1) throw e;
        console.error(`Part ${k + 1} failed once and is tried again.`);
      }
    }
    parts.push(part);
    console.log(`Part ${k + 1} of ${partStarts.length} drawn (${((to - from + 1) / FPS).toFixed(0)} s of film in ${((Date.now() - began) / 1000).toFixed(0)} s).`);
  }
  const voice = path.join(dir, "voice.m4a");
  await renderMedia({ composition, serveUrl, codec: "aac", audioBitrate: "96k", outputLocation: voice, inputProps, logLevel: "error" });
  await writeFile(path.join(dir, "list.txt"), parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"));
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"), "-i", voice, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart", outFile]);

  // The short cut: the opening scenes as a tall video, long enough to count and short enough to be watched to the end.
  const cut = job.short && typeof job.short === "object" ? job.short : null;
  let short = null;
  if (cut) {
    try {
      const min = Math.max(10, Number(cut.min) || 35);
      const max = Math.max(min, Number(cut.max) || 50);
      const start = Math.max(0, Math.min(beats.length - 1, Math.trunc(Number(cut.from)) || 0));
      let end = Math.max(start + 1, Math.min(beats.length, Math.trunc(Number(cut.to)) || start + 1));
      const span = (a, b) => beats.slice(a, b).reduce((n, x) => n + framesOf(x), 0) / FPS;
      while (end - start > 1 && span(start, end) > max) end--;
      while (end < beats.length && span(start, end) < min && span(start, end + 1) <= max) end++;
      const shortFile = outFile.replace(/\.mp4$/, "-short.mp4");
      const props = { beats: beats.slice(start, end).map((b, k) => ({ ...b, sfx: k === 0 ? "job/hit.wav" : undefined })), ...look, banner: typeof job.banner === "string" ? job.banner.slice(0, 48) : "", tag: typeof cut.tag === "string" ? cut.tag.slice(0, 40) : "" };
      const tall = await selectComposition({ serveUrl, id: "Clip", inputProps: props });
      await renderMedia({ composition: tall, serveUrl, codec: "h264", crf: 27, audioCodec: "aac", audioBitrate: "96k", outputLocation: shortFile, inputProps: props, logLevel: "error" });
      short = { file: shortFile, from: start, to: end, seconds: Math.round(span(start, end) * 10) / 10 };
      console.log(`Short cut drawn (${short.seconds.toFixed(0)} s).`);
    } catch (e) {
      // The long film is the main thing: it is still handed in without its short cut.
      console.error(`The short cut failed: ${scrub(e instanceof Error ? e.message : String(e), job)}`);
    }
  }
  await rm(dir, { recursive: true, force: true });
  const sec = (frames) => Math.round((frames / FPS) * 100) / 100;
  return {
    file: outFile,
    seconds: beats.reduce((n, b) => n + b.seconds, 0),
    short,
    // Numbers only: when each scene and each chapter starts, so the site can write the chapter times.
    meta: { seconds: sec(total), starts: at.map(sec), chapters: chapters.map((c) => ({ from: c.from, at: sec(c.from > 0 ? at[c.from] - CARD : 0) })), ...(short ? { short: { from: short.from, to: short.to, seconds: short.seconds } } : {}) },
  };
}

async function local(file) {
  const job = JSON.parse(await readFile(file, "utf8"));
  const dir = path.dirname(path.resolve(file));
  const read = (ref) => readFile(path.resolve(dir, ref));
  const began = Date.now();
  const out = await film(job, read, read, path.join(here, "out", "local.mp4"));
  console.log(`Built ${out.file}: ${out.seconds.toFixed(1)} s of voice, ${((await stat(out.file)).size / 1e6).toFixed(2)} MB, in ${((Date.now() - began) / 1000).toFixed(0)} s.`);
  if (out.short) console.log(`Short cut ${out.short.file}: ${out.short.seconds} s, ${((await stat(out.short.file)).size / 1e6).toFixed(2)} MB.`);
  if (out.meta) console.log(`Timings: ${JSON.stringify(out.meta)}`);
}

/** Hands one finished file to the site in pieces. */
async function handIn(clipId, file, which) {
  const bytes = await readFile(file);
  const of = Math.ceil(bytes.length / PART);
  for (let p = 0; p < of; p++) {
    await site(`?clip=${clipId}&part=${p}&of=${of}${which ? `&which=${which}` : ""}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes.subarray(p * PART, (p + 1) * PART) });
  }
  return { mb: (bytes.length / 1e6).toFixed(2), of };
}

/** Takes any of the job's own words out of an error before it is printed, so the log never carries a title or a line of script. */
function scrub(text, job) {
  const words = [job.title, job.banner, ...(job.chapters ?? []).map((c) => c?.title), ...(job.beats ?? []).map((b) => b?.say)].filter((w) => typeof w === "string" && w.trim().length >= 4);
  let out = String(text);
  for (const w of words.sort((a, b) => b.length - a.length)) out = out.split(w).join("…");
  return out;
}

async function queue() {
  for (let n = 0; n < MAX_JOBS; n++) {
    const { job } = await (await site("")).json();
    if (!job) return console.log(n ? `Done: ${n} built, none left.` : "Nothing waiting.");
    const long = job.format === "long";
    console.log(`Building video ${n + 1} (${job.beats.length} scenes${long ? ", long" : ""}).`);
    try {
      const out = await film(job, async (id) => Buffer.from(await (await site(`?file=${id}`)).arrayBuffer()), footage, path.join(here, "out", "clip.mp4"));
      // The long film itself goes last: once it is in, the site counts the video as built.
      if (out.meta) await site(`?clip=${job.clipId}&meta=1`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(out.meta) });
      if (out.short) {
        const s = await handIn(job.clipId, out.short.file, "short");
        console.log(`Short cut handed in: ${s.mb} MB in ${s.of} piece(s).`);
      }
      const done = await handIn(job.clipId, out.file, "");
      console.log(`Handed in: ${out.seconds.toFixed(1)} s, ${done.mb} MB in ${done.of} piece(s).`);
    } catch (e) {
      // Tell the site, so one bad video is set aside after two tries instead of blocking the queue for ever.
      const why = scrub(e instanceof Error ? e.message : String(e), job);
      console.error(`Failed: ${why}`);
      await site(`?clip=${job.clipId}&failed=1`, { method: "POST", body: why.slice(0, 300) }).catch(() => {});
      process.exitCode = 1;
    }
    // A long film takes most of a run: the next one waits for the next run.
    if (long) return;
  }
}

const i = process.argv.indexOf("--local");
if (i < 0 && !SITE) throw new Error("SITE_URL is not set.");
await (i > 0 ? local(process.argv[i + 1]) : queue());
