# LOOM-8 audio preview

`app.wasm` is the published LOOM-8 emulator from Charles Vestal's
[LOOM-8 web build](https://charlesvestal.github.io/fm1-loom/emu/app.wasm).
The [firmware source and build instructions](https://github.com/charlesvestal/fm1-loom)
and [licensing and credits](https://github.com/charlesvestal/fm1-loom/blob/main/LICENSING.md)
cover the emulator and its bundled code. `render.js` comes from
`app/web/export/render.js` and adds a duration limit for previews.
The worker uses the same sample-bank transfer as the Companion.
