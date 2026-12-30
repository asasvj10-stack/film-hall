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

/**
 * Builds one video. `file(ref)` returns the bytes of one of the job's own pictures; `clip(ref)` returns the
 * bytes of a footage file. Returns the MP4's path.
 */
async function film(job, file, clip, outFile) {
  const pub = path.join(here, "public", "job");
  await rm(pub, { recursive: true, force: true });
  await mkdir(pub, { recursive: true });
  await sound("hit", path.join(pub, "hit.wav"));
  const beats = [];
  for (const [i, b] of job.beats.entries()) {
    const beat = { img: `job/${i}.jpg`, audio: `job/${i}.wav`, say: b.say };
    await writeFile(path.join(pub, `${i}.jpg`), await file(b.frame));
    if (b.back && b.front) {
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
    }
    // Only the opening has a sound. The whoosh on every cut was taken out: the owner found it distracting.
    if (i === 0) beat.sfx = "job/hit.wav";
    if (b.photo) {
      await writeFile(path.join(pub, `${i}-photo.jpg`), await file(b.photo));
      beat.photo = `job/${i}-photo.jpg`;
      if (b.photoFull === true) beat.photoFull = true;
      if (b.photoOnly === true) beat.photoOnly = true;
    }
    if (b.back && b.front) {
      if (typeof b.move === "string") beat.move = b.move;
      if (Array.isArray(b.fx)) beat.fx = b.fx.filter((x) => typeof x === "string").slice(0, 3);
      if (typeof b.shot === "string") beat.shot = b.shot;
      if (typeof b.cam === "string") beat.cam = b.cam;
      // Map arrows are plain path data and nothing else.
      if (Array.isArray(b.arrows)) beat.arrows = b.arrows.filter((a) => a && typeof a.d === "string" && a.d.length < 500 && /^[MLQCSTHVZmlqcsthvz0-9\s,.\-]+$/.test(a.d)).slice(0, 5).map((a) => ({ d: a.d, side: a.side === "blue" ? "blue" : "red" }));
    }
    if (b.video) {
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
  }
  const inputProps = { beats, ink: job.ink, paper: job.paper, finish: job.finish === "film" ? "film" : "paper", banner: typeof job.banner === "string" ? job.banner.slice(0, 48) : "" };
  const { bundle } = await import("@remotion/bundler");
  const { renderMedia, selectComposition } = await import("@remotion/renderer");
  const serveUrl = await bundle({ entryPoint: path.join(here, "src", "index.tsx"), publicDir: path.join(here, "public") });
  const composition = await selectComposition({ serveUrl, id: "Clip", inputProps });
  await mkdir(path.dirname(outFile), { recursive: true });
  // Real footage has far more detail than a drawing, so it gets a tighter squeeze to stay a few megabytes.
  const moving = beats.some((b) => b.video);
  await renderMedia({ composition, serveUrl, codec: "h264", crf: moving ? 30 : 27, audioCodec: "aac", audioBitrate: "96k", outputLocation: outFile, inputProps, logLevel: "error" });
  await rm(pub, { recursive: true, force: true });
  return { file: outFile, seconds: beats.reduce((n, b) => n + b.seconds, 0) };
}

async function local(file) {
  const job = JSON.parse(await readFile(file, "utf8"));
  const dir = path.dirname(path.resolve(file));
  const read = (ref) => readFile(path.resolve(dir, ref));
  const out = await film(job, read, read, path.join(here, "out", "local.mp4"));
  console.log(`Built ${out.file}: ${out.seconds.toFixed(1)} s of voice, ${((await stat(out.file)).size / 1e6).toFixed(2)} MB.`);
}

async function queue() {
  for (let n = 0; n < MAX_JOBS; n++) {
    const { job } = await (await site("")).json();
    if (!job) return console.log(n ? `Done: ${n} built, none left.` : "Nothing waiting.");
    console.log(`Building video ${n + 1} (${job.beats.length} scenes).`);
    try {
      const out = await film(job, async (id) => Buffer.from(await (await site(`?file=${id}`)).arrayBuffer()), footage, path.join(here, "out", "clip.mp4"));
      const bytes = await readFile(out.file);
      const of = Math.ceil(bytes.length / PART);
      for (let p = 0; p < of; p++) {
        await site(`?clip=${job.clipId}&part=${p}&of=${of}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes.subarray(p * PART, (p + 1) * PART) });
      }
      console.log(`Handed in: ${out.seconds.toFixed(1)} s, ${(bytes.length / 1e6).toFixed(2)} MB in ${of} piece(s).`);
    } catch (e) {
      // Tell the site, so one bad video is set aside after two tries instead of blocking the queue for ever.
      const why = e instanceof Error ? e.message : String(e);
      console.error(`Failed: ${why}`);
      await site(`?clip=${job.clipId}&failed=1`, { method: "POST", body: why.slice(0, 300) }).catch(() => {});
      process.exitCode = 1;
    }
  }
}

const i = process.argv.indexOf("--local");
if (i < 0 && !SITE) throw new Error("SITE_URL is not set.");
await (i > 0 ? local(process.argv[i + 1]) : queue());
