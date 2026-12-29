// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Charles Vestal. From fm1-base web/backup/index.html, LOOM-8 standard.
const FW = { name: "LOOM-8", id: "FM-1_1", magic: "LM8B", version: Number("2"), versionMin: Number("1"), ext: "loom8" };
export const PB = (() => {
  const HS_QUERY = [0xF0, 0x00, 0x32, 0x45, 0x00, 0x00, 0x00, 0x40, 0x7F, 0xF7];   // fm1_install.py / fm1ota.js
  // the one with the body 01: the whole identity (HS_QUERY gets NAME_ and three digits, M-UPGRADE 3.11's limit)
  const HS_FULL = [0xF0, 0x00, 0x32, 0x45, 0x08, 0x00, 0x00, 0x40, 0x00, 0x7E, 0x01, 0xF7];
  const RS_REQ = 0x41, BU_REQ = 0x42, BU_END = 0x43;
  const OK_ADDR = 0xC0000000, ASK_ADDR = 0xC1000000, FAIL_ADDR = 0xCF000000;
  const NAME = FW.name, MAGIC = [...FW.magic].map((c) => c.charCodeAt(0)), VERSION = FW.version;   // app.h's
  const VERSION_MIN = Number.isInteger(FW.versionMin) ? FW.versionMin : VERSION;   // (unfilled: its own only)
  const HEAD = 16, REC = 8, PAYLOAD_MAX = 3840, LEFT = 0xFFFF, MAXDATA = 512;
  const PLAYING = 10, DECLINED = 11, TIMEOUT = 13;
  const IDS = FW.id.split("|"), ID = IDS[0];                       // the firmware's package identity (its prefix, or
                                                                   // its builds' prefixes)
  const ours = (id) => IDS.some((p) => id.startsWith(p));
  const DELAY = { poll: 500, idle: 10000, ask: 75000, first: 3000, hs: 1000, hsFull: 600 };   // ms, as fm1_backup.py
  const ERRORS = {
    1: "the file's size", 2: "the transfer (a piece of the file did not arrive)", 3: "the file's head",
    4: "a part's header", 5: "a part's check (a byte changed on the way)", 6: "the whole file's check",
    7: `erasing ${NAME}'s memory`, 8: `writing ${NAME}'s memory`, 9: "reading back what was written",
    10: `${NAME} is playing`, 11: "HOME was pressed on the FM-1",
    12: `writing the last step (${NAME} finishes it when it's switched on again)`,
    13: "no answer on the FM-1 within a minute",
    14: "the room in the FM-1's memory. If your FM-1 has a card, put it in and turn the FM-1 off and on",
  };

  function fail(code, msg) { const e = new Error(msg); e.code = code; return e; }

  function pack7(data) {
    const out = []; let acc = 0, nb = 0;
    for (const b of data) { acc |= b << nb; nb += 8; while (nb >= 7) { out.push(acc & 0x7F); acc >>>= 7; nb -= 7; } }
    if (nb) out.push(acc & 0x7F);
    return out;
  }
  function unpack7(s) {
    const out = []; let acc = 0, nb = 0;
    for (const b of s) { acc |= (b & 0x7F) << nb; nb += 7; while (nb >= 8) { out.push(acc & 0xFF); acc >>>= 8; nb -= 8; } }
    return out;
  }
  const CRC_T = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes, start = 0, end = bytes.length) {          // zlib's
    let c = 0xFFFFFFFF;
    for (let i = start; i < end; i++) c = CRC_T[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  const u16 = (b, o) => b[o] | b[o + 1] << 8;
  const u32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
  const le32 = (v) => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];

  // a host message in the update's framing (ota.c ota_take)
  function frame(cmd, body) {
    const n = body.length; let s = 0;
    for (const b of body) s += b;
    return [0xF0, ...pack7([0x00, 0x59, cmd, n & 0xFF, (n >> 8) & 0xFF, 0, ...body, ~s & 0xFF]), 0xF7];
  }
  // a device message -> {cmd, body} or null
  function parseFrame(pkt) {
    if (pkt.length < 2 || pkt[0] !== 0xF0 || pkt[pkt.length - 1] !== 0xF7) return null;
    const u = unpack7(pkt.slice(1, -1));
    if (u.length < 7 || u[0] !== 0 || u[1] !== 0x59) return null;
    const n = u[3] | u[4] << 8 | u[5] << 16;
    if (n + 7 !== u.length) return null;
    let s = 0;
    for (let i = 6; i < 6 + n; i++) s += u[i];
    if ((~s & 0xFF) !== u[6 + n]) return null;
    return { cmd: u[2], body: u.slice(6, 6 + n) };
  }
  // the answer to a read request (fm1_install.py response)
  function response(addr, data, fl = 0) {
    const n = data.length;
    const body = [0x00, 0x59, 0x30, (n + 8) & 0xFF, ((n + 8) >> 8) & 0xFF, 0, fl, ...le32(addr), n & 0xFF, (n >> 8) & 0xFF, 0, ...data];
    let s = 0;
    for (let i = 6; i < body.length; i++) s += body[i];
    body.push(~s & 0xFF);
    return [0xF0, ...pack7(body), 0xF7];
  }
  function parseRequest(pkt) {
    if (pkt.length < 2 || pkt[0] !== 0xF0 || pkt[pkt.length - 1] !== 0xF7) return null;
    const u = unpack7(pkt.slice(1, -1));
    if (u.length !== 15 || u[0] !== 0 || u[1] !== 0x59 || u[2] !== 0x30) return null;
    let s = 0;
    for (let i = 6; i < 14; i++) s += u[i];
    if ((~s & 0xFF) !== u[14]) return null;
    return { fl: u[6], addr: u32(u, 7), len: u[11] | u[12] << 8 | u[13] << 16 };
  }
  function parseIdentity(pkt) {
    if (pkt.length < 2 || pkt[0] !== 0xF0 || pkt[pkt.length - 1] !== 0xF7) return null;
    const d = unpack7(pkt.slice(1, -1));
    if (d.length !== 34 || d[0] !== 0 || d[1] !== 0x59 || d[2] !== 0x11) return null;
    const z = d.indexOf(0, 6);                   // the text up to its first zero (bytes after it may carry data)
    const txt = String.fromCharCode(...d.slice(6, z < 0 || z > 33 ? 33 : z));
    return /^[^_]+_\d+$/.test(txt) ? txt : null;
  }

  // a backup file checked whole -> {flags, objs: [{obj, data, left}], left: how many the firmware couldn't reach and
  // left out (device/backup.c BU_LEFT: a card's, the card out; a restore leaves them as they are)}; throws (code "file") with what is wrong in plain words
  function parse(image) {
    const bad = (m) => fail("file", m);
    if (image.length < HEAD + 4) throw bad(`This file is too short to be a ${NAME} backup.`);
    if (MAGIC.some((b, i) => image[i] !== b)) throw bad(`This file is not a ${NAME} backup.`);
    const ver = u16(image, 4), n = u16(image, 6), flags = u32(image, 8);
    if (u32(image, 12) !== crc32(image, 0, 12)) throw bad("This backup is damaged (its head).");
    // an older version's backups restore too, as far back as APP_BACKUP_VERSION_MIN (device/backup.c: the parts it
    // lacks restore as none, and the firmware reads the older saves as it would anyway)
    if (ver < VERSION_MIN) throw bad(`This is a backup from an older ${NAME} (version ${ver}). This ${NAME} can't restore it. Nothing was changed.`);
    if (ver > VERSION) throw bad(`This is a backup from a newer ${NAME} (version ${ver}). Update this ${NAME} first, then restore it.`);
    if (image.length < HEAD + n * REC + 4) throw bad("This backup is cut short.");
    const objs = []; let pos = HEAD;
    for (let k = 0; k < n; k++) {
      if (pos + REC > image.length) throw bad("This backup is cut short.");
      const obj = u16(image, pos), ln = u16(image, pos + 2), crc = u32(image, pos + 4);
      pos += REC;
      if (ln === LEFT && !crc) { objs.push({ obj, data: new Uint8Array(0), left: true }); continue; }
      if (ln > PAYLOAD_MAX || pos + ln + 4 > image.length) throw bad(`This backup is damaged (part ${k + 1}).`);
      if (crc32(image, pos, pos + ln) !== crc) throw bad(`This backup is damaged (part ${k + 1}: a byte changed).`);
      objs.push({ obj, data: image.subarray(pos, pos + ln) });
      pos += ln;
    }
    if (pos + 4 !== image.length || u32(image, pos) !== crc32(image, 0, pos)) throw bad("This backup is damaged (the whole file's check).");
    return { flags, objs, left: objs.filter((o) => o.left).length };
  }
  // a file -> {image: the backup itself, sections: [{tag, data}]}: the firmware's sections after the backup's own
  // CRC (EXTRAS); throws (code "file") on a damaged one. The backup itself is checked by parse.
  function split(file) {
    const bad = (m) => fail("file", m);
    let pos = HEAD;
    if (file.length >= HEAD) {
      const n = u16(file, 6);
      for (let k = 0; k < n && pos + REC <= file.length; k++) { const ln = u16(file, pos + 2); pos += REC + (ln === LEFT ? 0 : ln); }
    }
    pos += 4;
    if (pos >= file.length) return { image: file, sections: [] };
    const sections = []; let at = pos;
    while (at < file.length) {
      if (at + 8 > file.length) throw bad("This backup is damaged (a section after it is cut short).");
      const tag = String.fromCharCode(...file.subarray(at, at + 4)), ln = u32(file, at + 4);
      if (at + 8 + ln + 4 > file.length) throw bad(`This backup is damaged (its section ${tag} is cut short).`);
      const data = file.subarray(at + 8, at + 8 + ln);
      if (u32(file, at + 8 + ln) !== crc32(data)) throw bad(`This backup is damaged (its section ${tag}: a byte changed).`);
      sections.push({ tag, data });
      at += 8 + ln + 4;
    }
    return { image: file.subarray(0, pos), sections };
  }
  function join(image, sections) {
    const parts = [image];
    for (const { tag, data } of sections) {
      const head = new Uint8Array(8);
      for (let i = 0; i < 4; i++) head[i] = tag.charCodeAt(i);
      head.set(le32(data.length), 4);
      parts.push(head, data, Uint8Array.from(le32(crc32(data))));
    }
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  // one part of a backup (a project: per objects from first + from * per on) at part to's place, everything else left out
  // (a restore leaves it as it is) -> a backup image of this version, whole (ids: every object's, in order: an older
  // image's list is shorter, and a restore erases what a list ends before)
  function only(image, { first, per, ids }, from, to) {
    const { objs, flags } = parse(image), at = first + to * per;
    const out = [...MAGIC, VERSION & 0xFF, VERSION >> 8, ids.length & 0xFF, ids.length >> 8, ...le32(flags)];
    out.push(...le32(crc32(out)));
    ids.forEach((obj, i) => {
      const o = i >= at && i < at + per ? objs[first + from * per + i - at] : null;
      out.push(obj & 0xFF, obj >> 8);
      if (!o || o.left) out.push(LEFT & 0xFF, LEFT >> 8, 0, 0, 0, 0);
      else out.push(o.data.length & 0xFF, o.data.length >> 8, ...le32(crc32(o.data)), ...o.data);
    });
    return Uint8Array.from([...out, ...le32(crc32(out))]);
  }
  // its parts in a file -> [{ k, objs, said }] (said: PARTS.describe's), those with something saved
  function partsOf(objs, P) {
    const out = [];
    for (let k = 0; k < P.n; k++) {
      const own = objs.slice(P.first + k * P.per, P.first + (k + 1) * P.per);
      if (own.length < P.per || own.some((o) => o.left)) continue;
      const said = P.describe(own);
      if (said) out.push({ k, objs: own, said });
    }
    return out;
  }
  function summary(objs) {
    const used = objs.filter((o) => o.data.length).length;
    const total = objs.reduce((a, o) => a + o.data.length, 0);
    return `${used} of ${objs.length} parts with something saved (${total.toLocaleString("en")} bytes)`;
  }

  // send a handshake -> the identity answered, null (no answer in ms), false (the send failed)
  async function backup(link, onProgress = () => {}) {
    link.drain();
    link.send(frame(BU_REQ, MAGIC));
    const got = []; let last = Date.now(), first = true;
    for (;;) {
      const pkt = await link.read(DELAY.poll);
      if (!pkt) {
        if (link.lost) throw fail("lost", "The FM-1 was disconnected. Plug it in and press Back up again.");
        if (Date.now() - last > (first ? DELAY.first : DELAY.idle)) {
          throw fail("stopped", first ? `${NAME} didn't answer. If it's an older ${NAME} without backup, update it on the Install page.`
                                      : `${NAME} stopped sending. Press Back up again.`);
        }
        continue;
      }
      const f = parseFrame(pkt);
      if (!f) continue;
      last = Date.now();
      if (f.cmd === BU_REQ && f.body.length >= 4) {
        first = false;
        if (u32(f.body, 0) !== got.length) throw fail("lost", "A piece of the backup went missing on the way. Press Back up again.");
        for (let i = 4; i < f.body.length; i++) got.push(f.body[i]);
        onProgress(got.length);
      } else if (f.cmd === BU_END && f.body.length >= 10) {
        const n = u32(f.body, 0), crc = u32(f.body, 4), status = f.body[8], flags = f.body[9];
        if (status) throw fail("flash", `${NAME} could not read everything it saves, in its memory or on its card (status ${status}). Try again.`);
        const image = Uint8Array.from(got);
        if (n !== image.length || crc !== crc32(image)) throw fail("lost", "The backup arrived damaged. Press Back up again.");
        try { parse(image); } catch (e) { throw fail("lost", `The backup arrived damaged (${e.message}). Press Back up again.`); }
        return { image, flags };
      }
    }
  }

  // send a checked backup image: answer the FM-1's reads until it reports -> 0 restored, else its code (PLAYING, DECLINED, ...)
  async function restore(link, image, onEvent = () => {}) {
    parse(image);                                                  // (the page checked it already: never send a bad one)
    link.drain();
    link.send(frame(RS_REQ, [...le32(image.length), ...le32(crc32(image))]));
    let last = Date.now(), idle = DELAY.first, asked = 0;
    for (;;) {
      const pkt = await link.read(DELAY.poll);
      if (!pkt) {
        if (link.lost) throw fail("lost", `The FM-1 was disconnected. Nothing changed, unless ${NAME} said RESTORED.`);
        if (Date.now() - last > idle) {
          throw fail("stopped", asked ? `${NAME} stopped asking for the file. Nothing changed.`
                                      : `${NAME} didn't answer. If it's an older ${NAME} without restore, update it on the Install page.`);
        }
        continue;
      }
      const r = parseRequest(pkt);
      if (!r) continue;
      last = Date.now(); idle = DELAY.idle; asked++;
      const top = (r.addr & 0xFF000000) >>> 0;
      if (top === OK_ADDR || top === FAIL_ADDR || top === ASK_ADDR) {
        link.send(response(r.addr, [0x73, 0x75, 0x63, 0x63, 0x65, 0x73, 0x73, 0], r.fl));   // "success\0"
        if (r.addr === ASK_ADDR) { idle = DELAY.ask; onEvent("ask"); continue; }
        return r.addr === OK_ADDR ? 0 : (r.addr & 0xFFFF) || 99;
      }
      if (r.len > MAXDATA || r.addr >= image.length) throw fail("badreq", `${NAME} asked for a part outside the file (${r.addr.toString(16)}+${r.len}). Nothing changed.`);
      const data = Array.from(image.subarray(r.addr, r.addr + r.len));
      while (data.length < r.len) data.push(0);
      if (!link.send(response(r.addr, data, r.fl))) throw fail("lost", "The FM-1 was disconnected. Nothing changed.");
      onEvent("progress", Math.min(r.addr + r.len, image.length) * 100 / image.length);
    }
  }

  return { HS_QUERY, HS_FULL, RS_REQ, BU_REQ, BU_END, OK_ADDR, ASK_ADDR, FAIL_ADDR, VERSION, VERSION_MIN, PLAYING, DECLINED, TIMEOUT, ID, IDS, NAME, MAGIC, DELAY, ERRORS,
           ours, pack7, unpack7, crc32, frame, parseFrame, response, parseRequest, parseIdentity, parse, split, join, only, partsOf, summary, backup,
           restore };
})();

// Standard LOOM-8 APP_BACKUP_OBJS. Only the seven objects of one slot may
// be written. PB.only marks every other record BU_LEFT, including presets.
const slots = {
  n: 3, first: 1, per: 7, ids: Array.from({length: 24}, (_, i) => i + 1),
  describe([settings]) {
    const data = settings.data;
    if (data.length < 67) return null;
    return ((data[20] | data[21] << 8) / 10) + ' BPM';
  }
};

export function projectSlots(image) {
  const {objs} = PB.parse(image);
  if (objs.length !== (image[4] === 2 ? 24 : 22) || objs.some((o, i) => o.obj !== i + 1)) {
    throw Error('Unsupported FM-1 project layout.');
  }
  const projects = PB.partsOf(objs, slots);
  for (let k = 0; k < slots.n; k++) {
    const start = slots.first + k * slots.per;
    const records = objs.slice(start, start + slots.per);
    if (records.some(o => o.data.length) && !projects.some(p => p.k === k)) {
      throw Error('Incomplete project in slot ' + (k + 1));
    }
  }
  return projects;
}

export function projectImage(image, from, to = from) {
  if (![1, 2, 3].includes(to)) throw Error('Choose a target slot.');
  if (!projectSlots(image).some(p => p.k + 1 === from)) throw Error('No saved project in slot ' + from);
  return PB.only(image, slots, from - 1, to - 1);
}
