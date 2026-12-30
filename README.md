# film-hall

Builds short vertical videos from a list of scenes (a picture and a line to say).

A job marked `"format": "long"` is built as a widescreen film in chapters instead (1920 by 1080, lower-third captions, a card before each chapter), a chapter at a time, and a short vertical cut of its opening is built with it.

- Voice: [Kokoro](https://github.com/hexgrad/kokoro), open source, runs on the CPU.
- Captions and film: [Remotion](https://www.remotion.dev). Free for individuals and companies of up to three people; larger companies need a licence.

`node render.mjs --local job.json` builds one video on a computer. On GitHub Actions it works through a private queue and proves who it is with the run's signed identity token, so no password or key is stored here.
