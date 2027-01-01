"use strict";
/* Hymns and choruses. The words are stored as plain text, one block per slide, with a line of --- between slides.
   Nothing is reworded: what is on the PowerPoint slides is what appears here. */
(function (App) {
  const { $, $$, esc, icon, store, state } = App;
  const V = App.views;

  /* ================= reading a .pptx file (no libraries) ================= */
  // A .pptx is a zip file full of XML. Modern browsers can unpack it with the built-in DecompressionStream.
  async function inflate(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser is too old to read PowerPoint files. Update it, or type the words in by hand.");
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function openZip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let e = u8.length - 22;
    const floor = Math.max(0, u8.length - 65557);
    while (e >= floor && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < floor) throw new Error("That isn't a PowerPoint (.pptx) file.");
    const count = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const entries = new Map();
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      entries.set(name, { method: dv.getUint16(p + 10, true), csize: dv.getUint32(p + 20, true), usize: dv.getUint32(p + 24, true), off: dv.getUint32(p + 42, true) });
      p += 46 + nlen + xlen + clen;
    }
    return {
      has: (n) => entries.has(n),
      names: () => Array.from(entries.keys()),
      size: (n) => (entries.get(n) || { usize: 0 }).usize,
      async read(n) {
        const en = entries.get(n);
        if (!en) return null;
        const start = en.off + 30 + dv.getUint16(en.off + 26, true) + dv.getUint16(en.off + 28, true);
        const data = u8.subarray(start, start + en.csize);
        if (en.method === 0) return data;
        if (en.method === 8) return inflate(data);
        throw new Error("That PowerPoint uses a format this app can't open.");
      }
    };
  }
  const xml = (bytes) => new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
  const ns = (node, name) => Array.from(node.getElementsByTagNameNS("*", name));
  const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const PICTURE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

  function resolvePath(base, target) {
    if (target.charAt(0) === "/") return target.slice(1);
    const out = [];
    (base.slice(0, base.lastIndexOf("/") + 1) + target).split("/").forEach((x) => { if (x === "..") out.pop(); else if (x && x !== ".") out.push(x); });
    return out.join("/");
  }
  const relsOf = (bytes) => { const m = {}; if (bytes) ns(xml(bytes), "Relationship").forEach((r) => { m[r.getAttribute("Id")] = r.getAttribute("Target"); }); return m; };

  function shapeText(sp) {
    const ph = ns(sp, "ph")[0];
    const kind = ph && ph.getAttribute("type");
    if (kind && /^(sldNum|ftr|dt|hdr)$/.test(kind)) return "";   // slide numbers and footers are not words
    const body = ns(sp, "txBody")[0];
    if (!body) return "";
    const lines = [];
    Array.from(body.childNodes).filter((n) => n.localName === "p").forEach((para) => {
      let line = "";
      Array.from(para.childNodes).forEach((c) => {
        if (c.localName === "r") { const t = ns(c, "t")[0]; if (t) line += t.textContent; }
        else if (c.localName === "br") line += "\n";
        else if (c.localName === "fld" && !/slidenum/i.test(c.getAttribute("type") || "")) { const t = ns(c, "t")[0]; if (t) line += t.textContent; }
      });
      lines.push(line.replace(/\s+$/, ""));
    });
    return lines.join("\n").replace(/^\n+|\n+$/g, "");
  }

  // Words and pictures in the order they sit on the slide. Pictures become [[img:N]] lines for now.
  function slideItems(doc, rels, path) {
    const items = [];
    Array.from(doc.getElementsByTagNameNS("*", "*")).forEach((node) => {
      if (node.localName === "pic") {
        const blip = ns(node, "blip")[0];
        const rid = blip && (blip.getAttributeNS(R_NS, "embed") || blip.getAttribute("r:embed"));
        if (rid && rels[rid]) items.push({ img: resolvePath(path, rels[rid]) });
      } else if (node.localName === "sp") {
        const t = shapeText(node);
        if (t) items.push({ text: t });
      }
    });
    return items;
  }

  async function ooxmlSource(buf) {   // .pptx .pptm .potx .potm .ppsx .ppsm
    const zip = await openZip(buf);
    const slideNames = zip.names().filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    if (!slideNames.length) throw new Error("No slides found in that file.");
    let ordered = [];
    try {   // follow the order the slides are shown in, not the order the files were saved in
      const rels = relsOf(await zip.read("ppt/_rels/presentation.xml.rels"));
      ns(xml(await zip.read("ppt/presentation.xml")), "sldId").forEach((sl) => {
        const t = rels[sl.getAttributeNS(R_NS, "id") || sl.getAttribute("r:id")];
        if (t) ordered.push(resolvePath("ppt/presentation.xml", t));
      });
    } catch (e) { ordered = []; }
    ordered = ordered.filter((n) => zip.has(n));
    if (!ordered.length) ordered = slideNames.sort((a, b) => parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10));

    const parsed = [];
    for (const n of ordered) {
      const rels = relsOf(await zip.read(n.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels")));
      parsed.push(slideItems(xml(await zip.read(n)), rels, n));
    }
    return { parsed: parsed, pkg: zip };
  }

  /* ================= reading an old .ppt / .pps / .pot file (no libraries) ================= */
  const OLE_SIG = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
  const isOle = (u8) => u8.length >= 512 && OLE_SIG.every((b, i) => u8[i] === b);
  const PASSWORD_MSG = "This PowerPoint has a password. Open it in PowerPoint, remove the password and save it again.";

  // An old PowerPoint file is a small file system inside one file ("compound file"). This reads its streams.
  function openCfb(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    const ss = 1 << dv.getUint16(30, true), mss = 1 << dv.getUint16(32, true), cutoff = dv.getUint32(56, true);
    if (ss < 512 || ss > 4096 || mss < 16 || mss > ss) throw new Error("That PowerPoint file is damaged.");
    const END = 0xFFFFFFFA;
    const sector = (n) => { const o = (n + 1) * ss; return u8.subarray(Math.min(o, u8.length), Math.min(o + ss, u8.length)); };
    const words = (sec) => { const w = []; const d = new DataView(sec.buffer, sec.byteOffset, sec.byteLength); for (let i = 0; i + 4 <= sec.length; i += 4) w.push(d.getUint32(i, true)); return w; };
    const difat = [];
    for (let i = 0; i < 109; i++) { const v = dv.getUint32(76 + i * 4, true); if (v < END) difat.push(v); }
    for (let d = dv.getUint32(68, true), g = 0; d < END && g < 5000; g++) { const w = words(sector(d)); w.slice(0, -1).forEach((v) => { if (v < END) difat.push(v); }); d = w[w.length - 1]; }
    const fat = [];
    difat.forEach((n) => words(sector(n)).forEach((v) => fat.push(v)));
    const chain = (start, table) => { const out = []; for (let s = start, g = 0; s < END && g <= table.length; g++) { out.push(s); s = table[s]; if (s === undefined) break; } return out; };
    const readChain = (start) => { const secs = chain(start, fat), out = new Uint8Array(secs.length * ss); secs.forEach((n, i) => out.set(sector(n), i * ss)); return out; };
    const dir = readChain(dv.getUint32(48, true)), entries = [];
    for (let o = 0; o + 128 <= dir.length; o += 128) {
      const d = new DataView(dir.buffer, dir.byteOffset + o, 128), type = dir[o + 66], nlen = Math.min(64, d.getUint16(64, true));
      if (!type) continue;
      entries.push({ name: new TextDecoder("utf-16le").decode(dir.subarray(o, o + Math.max(0, nlen - 2))), type: type, start: d.getUint32(116, true), size: d.getUint32(120, true) });
    }
    const root = entries.find((e) => e.type === 5);
    let mini = null, miniFat = null;
    const load = (e) => {
      if (e.type === 2 && e.size < cutoff && root) {
        if (!mini) { mini = readChain(root.start).subarray(0, root.size); miniFat = words(readChain(dv.getUint32(60, true))); }
        const secs = chain(e.start, miniFat), out = new Uint8Array(secs.length * mss);
        secs.forEach((n, i) => out.set(mini.subarray(n * mss, n * mss + mss), i * mss));
        return out.subarray(0, e.size);
      }
      return readChain(e.start).subarray(0, e.size);
    };
    const find = (n) => entries.find((e) => e.type === 2 && e.name.toLowerCase() === n.toLowerCase());
    return { has: (n) => !!find(n), read: (n) => { const e = find(n); return e ? load(e) : null; } };
  }

  // Inside the "PowerPoint Document" stream everything is a record: 8 bytes (kind, size) then its contents.
  function pptSource(buf) {
    const cfb = openCfb(buf);
    const doc = cfb.read("PowerPoint Document");
    if (!doc) throw new Error(cfb.has("EncryptedPackage") ? PASSWORD_MSG : "That isn't a PowerPoint presentation.");
    const dv = new DataView(doc.buffer, doc.byteOffset, doc.byteLength);
    const hdr = (p, limit) => {
      if (p < 0 || p + 8 > doc.length) return null;
      const vi = dv.getUint16(p, true), len = dv.getUint32(p + 4, true);
      return { ver: vi & 15, inst: vi >> 4, type: dv.getUint16(p + 2, true), len: len, start: p, body: p + 8, end: Math.min(limit == null ? doc.length : limit, p + 8 + len) };
    };
    const kids = (r) => { const out = []; for (let p = r.body; p + 8 <= r.end;) { const h = hdr(p, r.end); if (!h || h.end <= p) break; out.push(h); p = h.end; } return out; };
    const textOf = (r) => {
      const t = r.type === 0x0FA0 ? new TextDecoder("utf-16le").decode(doc.subarray(r.body, r.body + ((r.end - r.body) & ~1))) : new TextDecoder("windows-1252").decode(doc.subarray(r.body, r.end));
      // 0x0D ends a paragraph, 0x0B is a line break; anything else below a space is not a word.
      return t.replace(/\r\n?|\u000b|\u2028|\u2029/g, "\n").replace(/[\u0000-\u0008\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/\u00a0/g, " ").split("\n").map((l) => l.replace(/[ \t]+$/g, "")).join("\n").trim();
    };

    // The newest copy of each slide is found through the "persist directory", which the file keeps for every save.
    const persist = {};
    let docRef = 0;
    try {
      const cu = cfb.read("Current User");
      if (cu && cu.length >= 20) {
        let edit = new DataView(cu.buffer, cu.byteOffset, cu.byteLength).getUint32(16, true);
        for (let g = 0; edit && g < 200; g++) {
          const ue = hdr(edit);
          if (!ue || ue.type !== 0x0FF5) break;
          if (ue.end - ue.body >= 32 && dv.getUint32(ue.body + 28, true) !== 0) throw new Error(PASSWORD_MSG);
          if (!docRef) docRef = dv.getUint32(ue.body + 16, true);
          const pd = hdr(dv.getUint32(ue.body + 12, true));
          if (pd && pd.type === 0x1772) {
            for (let p = pd.body; p + 4 <= pd.end;) {
              const v = dv.getUint32(p, true), id = v & 0xFFFFF, cnt = v >>> 20;
              p += 4;
              for (let i = 0; i < cnt && p + 4 <= pd.end; i++, p += 4) if (!((id + i) in persist)) persist[id + i] = dv.getUint32(p, true);
            }
          }
          edit = dv.getUint32(ue.body + 8, true);
        }
      }
    } catch (e) { if (e.message === PASSWORD_MSG) throw e; }
    const top = kids({ body: 0, end: doc.length });
    let docRec = docRef && persist[docRef] != null ? hdr(persist[docRef]) : null;
    if (!docRec || docRec.type !== 0x03E8) docRec = top.find((r) => r.type === 0x03E8);
    if (!docRec) throw new Error("No slides found in that file.");
    const slideBoxes = top.filter((r) => r.type === 0x03EE);

    // Pictures: a list of picture records in the "Pictures" stream, numbered from 1 in the order the file lists them.
    const picStream = cfb.read("Pictures"), blips = [];
    const pdg = kids(docRec).find((r) => r.type === 0x040B);
    if (pdg && picStream) {
      const pdv = new DataView(picStream.buffer, picStream.byteOffset, picStream.byteLength);
      const find = (r, out) => { kids(r).forEach((k) => { if (k.type === 0xF001) out.push(k); else if (k.ver === 0xF) find(k, out); }); return out; };
      const store = find(pdg, [])[0];
      if (store) kids(store).forEach((fb) => {
        let item = null;
        if (fb.type === 0xF007 && fb.end - fb.body >= 36) {
          const off = dv.getUint32(fb.body + 28, true);
          if (off + 8 <= picStream.length) {
            const bt = pdv.getUint16(off + 2, true), inst = pdv.getUint16(off, true) >> 4, len = pdv.getUint32(off + 4, true);
            const ext = bt === 0xF01D || bt === 0xF02A ? "jpg" : bt === 0xF01E ? "png" : bt === 0xF01F ? "dib" : bt === 0xF01A ? "emf" : bt === 0xF01B ? "wmf" : "bin";
            const skip = ext === "jpg" || ext === "png" || ext === "dib" ? 16 * ((inst & 1) ? 2 : 1) + 1 : 0;
            const end = Math.min(picStream.length, off + 8 + len);
            item = { ext: ext, bytes: skip ? picStream.subarray(off + 8 + skip, end) : null };
          }
        }
        blips.push(item);
      });
    }
    const blipName = (n) => { const b = blips[n - 1]; return b ? "blip" + n + "." + b.ext : null; };

    // What is on one slide: words in text boxes, and pictures, in the order the shapes are stacked.
    const drawing = (box) => {
      const items = [];
      const pp = box ? kids(box).find((r) => r.type === 0x040C) : null;
      const walk = (r) => kids(r).forEach((k) => {
        if (k.type === 0xF004) {
          let pib = 0; const texts = [];
          kids(k).forEach((c) => {
            if (c.type === 0xF00B) { for (let i = 0, p = c.body; i < c.inst && p + 6 <= c.end; i++, p += 6) { const id = dv.getUint16(p, true); if ((id & 0x3FFF) === 0x0104 && !(id & 0x8000)) pib = dv.getUint32(p + 2, true); } }
            else if (c.type === 0xF00D) kids(c).forEach((t) => { if (t.type === 0x0FA0 || t.type === 0x0FA8) { const x = textOf(t); if (x) texts.push(x); } });
          });
          texts.forEach((x) => items.push({ text: x }));
          if (pib && blipName(pib)) items.push({ img: blipName(pib) });
        } else if (k.ver === 0xF) walk(k);
      });
      if (pp) walk(pp);
      return items;
    };

    // Slide order and the words in placeholders come from the slide list.
    const lists = kids(docRec).filter((r) => r.type === 0x0FF0 && r.inst === 0);
    const slideRefs = [];
    lists.forEach((l) => kids(l).forEach((r) => {
      if (r.type === 0x03F3) slideRefs.push({ ref: dv.getUint32(r.body, true), texts: [] });
      else if ((r.type === 0x0FA0 || r.type === 0x0FA8) && slideRefs.length) { const x = textOf(r); if (x) slideRefs[slideRefs.length - 1].texts.push(x); }
    }));
    if (!slideRefs.length) throw new Error("No slides found in that file.");
    const norm = (t) => t.toLowerCase().replace(/\s+/g, " ").trim();
    const parsed = slideRefs.map((sr, i) => {
      let box = persist[sr.ref] != null ? hdr(persist[sr.ref]) : null;
      if (!box || box.type !== 0x03EE) box = slideBoxes[i] || null;
      const items = sr.texts.map((x) => ({ text: x })), seen = new Set(sr.texts.map(norm));
      drawing(box).forEach((it) => { if (it.img) items.push(it); else if (!seen.has(norm(it.text))) { seen.add(norm(it.text)); items.push(it); } });
      return items;
    });
    const files = {};
    blips.forEach((b, i) => { if (b) files[blipName(i + 1)] = b.bytes || new Uint8Array(0); });
    const sizes = {};
    blips.forEach((b, i) => { if (b) sizes[blipName(i + 1)] = b.bytes ? b.bytes.length : 99999; });   // metafiles are "big enough": they are reported as unsupported
    return { parsed: parsed, pkg: { has: (n) => n in files, size: (n) => sizes[n] || 0, read: async (n) => files[n] } };
  }
  async function openPresentation(file) {
    const buf = await file.arrayBuffer(), u8 = new Uint8Array(buf);
    if (u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4B) return ooxmlSource(buf);       // a zip: the modern formats
    if (isOle(u8)) return pptSource(buf);                                                  // a compound file: the old formats
    throw new Error("That isn't a PowerPoint file.");
  }
  async function readPptx(file) {
    const src = await openPresentation(file), parsed = src.parsed, zip = src.pkg;
    // A picture that repeats on most slides is a logo or a background, not the music.
    const usage = {};
    parsed.forEach((items) => new Set(items.filter((i) => i.img).map((i) => i.img)).forEach((m) => { usage[m] = (usage[m] || 0) + 1; }));
    const media = [], index = {}, unsupported = new Set();
    const keep = (m) => {
      if (!zip.has(m) || zip.size(m) < 4000) return false;
      if (parsed.length >= 3 && usage[m] > parsed.length / 2) return false;
      if (!PICTURE_EXT.test(m)) { unsupported.add(m); return false; }
      return true;
    };
    const slides = parsed.map((items) => {
      const lines = [];
      items.forEach((i) => {
        if (i.text) lines.push(i.text);
        else if (keep(i.img)) {
          if (!(i.img in index)) { index[i.img] = media.length; media.push(i.img); }
          lines.push("[[img:" + index[i.img] + "]]");
        }
      });
      return lines.join("\n").trim();
    }).filter(Boolean);
    if (!slides.length) throw new Error("No words or music pictures found in that file.");
    return { slides: slides, media: media, skipped: unsupported.size };
  }
  App.readPptx = readPptx;

  // Pictures are shrunk on the phone before upload, to about 1100 pixels wide and under 120 KB, because they are stored in the church spreadsheet. Line art like music stays clear at that size.
  App.shrinkPicture = async (bytes, name) => {
    const ext = ((name.match(/\.(\w+)$/) || [])[1] || "").toLowerCase();
    const type = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml" }[ext] || "image/png";
    const url = URL.createObjectURL(new Blob([bytes], { type: type }));
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("A picture in that file couldn't be opened.")); i.src = url; });
      const w = img.naturalWidth || 1200, h = img.naturalHeight || 800;
      let scale = Math.min(1, 1100 / w);
      for (let n = 0; n < 8; n++) {
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        let data = c.toDataURL("image/png"), mime = "image/png";
        if (data.length > 120000) { data = c.toDataURL("image/jpeg", n < 2 ? 0.7 : 0.55); mime = "image/jpeg"; }
        const b64 = data.split(",")[1];
        if (b64.length < 120000) return { mime: mime, b64: b64 };
        scale *= 0.8;
      }
      throw new Error("A picture in that file is too large to send.");
    } finally { URL.revokeObjectURL(url); }
  };
  async function loadPictures(file, media) {
    const zip = (await openPresentation(file)).pkg;
    const out = [];
    for (const name of media) out.push(await App.shrinkPicture(await zip.read(name), name));
    return out;
  }

  /* ================= finding the hymn number and title in a file name ================= */
  // Works whatever else is around it: "-$143 thy Lord.ppt", "Hymn 143 - Thy Lord", "Thy Lord (143)", "143_thy_lord",
  // "No.143 Thy Lord", "Copy of 143 Thy Lord (1)", "Thy Lord 143".
  const EXT = /\.(?:pptx|pptm|potx|potm|ppsx|ppsm|ppt|pps|pot|odp)$/i;
  const KIND = "(?:hymns?|choruses|chorus|songs?|numbers?|nos?|nr|h)";
  const LEAD_JUNK = /^[\s\-\u2013\u2014:.,;)\]}$#_*~!@&+=|\\\/'"]+/;
  const TAIL_JUNK = /[\s\-\u2013\u2014:.,;(\[{$#_*~!@&+=|\\\/'"]+$/;
  function parseHymnName(fileName) {
    let base = String(fileName || "").replace(/^.*[\\\/]/, "").replace(EXT, "");
    base = base.replace(/_+/g, " ")
      .replace(/\b(?:19|20)\d\d[-. \/]\d{1,2}[-. \/]\d{1,2}\b/g, " ")          // a date is not a hymn number
      .replace(/^\s*copy of\s+/i, "").replace(/\s*[-\u2013\u2014]?\s*\(?copy\)?(\s*\(\d+\))?\s*$/i, "").replace(/\s*\(\d{1,2}\)\s*$/, "")
      .replace(/\s+/g, " ").trim();
    const type = /chorus/i.test(base) ? "Chorus" : "";
    const done = (num, title) => ({ number: num.replace(/^0+(?=\d)/, "").toUpperCase(), title: title.replace(LEAD_JUNK, "").replace(TAIL_JUNK, "").replace(/\s+/g, " ").trim(), type: type });
    const digits = "0*(\\d{1,4})(?:([A-Za-z])(?![A-Za-z0-9]))?(?![0-9A-Za-z])";
    let m;
    // 1. the number comes first, behind any symbols or a word like Hymn/No./#
    m = new RegExp("^[^A-Za-z0-9]*(?:" + KIND + "(?![A-Za-z])[\\s.#:_-]*){0,2}[#\\[(]*\\s*" + digits, "i").exec(base);
    if (m) return done(m[1] + (m[2] || ""), base.slice(m[0].length));
    // 2. a number after a word like Hymn/No./# anywhere in the name
    m = new RegExp("(?:(?:\\b" + KIND + "(?![A-Za-z])[\\s.#:_-]*){1,2}|#\\s*)" + digits, "i").exec(base);
    if (m) return done(m[1] + (m[2] || ""), base.slice(0, m.index) + " " + base.slice(m.index + m[0].length));
    // 3. a number in brackets anywhere
    m = new RegExp("[\\[(]\\s*" + digits + "\\s*[\\])]", "i").exec(base);
    if (m) return done(m[1] + (m[2] || ""), base.slice(0, m.index) + " " + base.slice(m.index + m[0].length));
    // 4. a number at the very end
    m = new RegExp("(?:^|[\\s\\-\\u2013\\u2014:.,])" + digits + "[\\s\\])]*$", "i").exec(base);
    if (m && /[A-Za-z]/.test(base.slice(0, m.index))) return done(m[1] + (m[2] || ""), base.slice(0, m.index));
    // 5. the only separate number in the name
    const all = base.match(/(?:^|[^0-9A-Za-z])(\d{1,4})(?![0-9A-Za-z])/g) || [];
    if (all.length === 1) { m = new RegExp("(^|[^0-9A-Za-z])" + digits, "i").exec(base); if (m) return done(m[2], base.slice(0, m.index + m[1].length) + " " + base.slice(m.index + m[0].length)); }
    return done("", base);
  }
  App.parseHymnName = parseHymnName;
  function guessMeta(fileName, slides, defaultType) {
    const g = parseHymnName(fileName);
    let title = g.title;
    if (!title) title = (slides[0].split("\n").find((l) => l.trim() && !/^\[\[img:/.test(l)) || "").slice(0, 80);
    return { number: g.number, title: title, type: g.type || defaultType };
  }

  /* ================= the words, kept on the phone ================= */
  const lyr = new Map();   // id -> { rev, text }
  const offline = () => { const e = new Error("No signal, and this song hasn't been saved on this phone yet."); e.network = true; return e; };
  async function hymnText(h) {
    const hit = lyr.get(h.ID);
    if (hit && hit.rev === h.Rev) return hit.text;
    const saved = await App.idb.get("hymn:" + h.ID);
    if (saved && saved.rev === h.Rev) { lyr.set(h.ID, saved); return saved.text; }
    if (!state.online) { if (saved) return saved.text; throw offline(); }
    let res;
    try { res = await App.api("getHymns", { ids: [h.ID] }); }
    catch (e) { if (e.network && saved) return saved.text; throw e; }
    const row = res.data[0];
    if (!row) throw new Error("This song has been removed.");
    const rec = { rev: row.Rev, text: row.Lyrics };
    lyr.set(h.ID, rec); App.idb.set("hymn:" + h.ID, rec);
    return rec.text;
  }
  let prefetching = false;
  App.afterSync = async () => {   // keep every song on the phone so they open instantly, even with no signal
    if (prefetching || !state.online || !state.token) return;
    prefetching = true;
    try {
      const need = [];
      for (const h of state.data.Hymns) {
        const hit = lyr.get(h.ID);
        if (hit && hit.rev === h.Rev) continue;
        const saved = await App.idb.get("hymn:" + h.ID);
        if (saved && saved.rev === h.Rev) lyr.set(h.ID, saved); else need.push(h);
      }
      for (let i = 0; i < need.length && state.online; i += 30) {
        const res = await App.api("getHymns", { ids: need.slice(i, i + 30).map((h) => h.ID) });
        res.data.forEach((r) => { const rec = { rev: r.Rev, text: r.Lyrics }; lyr.set(r.ID, rec); App.idb.set("hymn:" + r.ID, rec); });
      }
      if (need.length && state.route === "hymns") V.hymns.fill();
      await prefetchImages();
    } catch (e) { /* try again after the next sync */ } finally { prefetching = false; }
  };

  /* ================= the list ================= */
  const H = { q: "", type: "", numpad: false };
  const slidesOf = (text) => String(text || "").split(/\n[ \t]*-{3,}[ \t]*\n/).map((s) => s.trim()).filter(Boolean);
  const numOf = (h) => (/^\d+$/.test(h.Number || "") ? parseInt(h.Number, 10) : Infinity);
  const byBook = (a, b) => (numOf(a) - numOf(b)) || String(a.Number || "").localeCompare(String(b.Number || ""), undefined, { numeric: true }) || a.Title.localeCompare(b.Title);

  function rank(h, q, qn) {
    const num = String(h.Number || "").toLowerCase(), title = h.Title.toLowerCase();
    if (qn && num === qn) return 0;
    if (qn && num.startsWith(qn)) return 1;
    if (title.startsWith(q)) return 2;
    if (title.includes(q)) return 3;
    const w = lyr.get(h.ID);
    if (w && w.text.toLowerCase().includes(q)) return 4;
    return 99;
  }

  V.hymns = {
    title: "Hymns",
    render(el) {
      const admin = App.isAdmin();
      el.innerHTML = '<div class="page-head"><div><h2 class="page-title">Hymns and choruses</h2><p class="muted" id="hymnCount"></p></div>' +
        (admin ? '<div class="head-actions"><button type="button" class="btn btn-line" data-act="hymn-import">' + icon("download", 18) + '<span>Upload PowerPoints</span></button><button type="button" class="btn" data-act="hymn-edit">' + icon("plus", 18) + "<span>Add</span></button></div>" : "") + "</div>" +
        '<div class="toolbar"><input type="search" id="hymnSearch" class="search" data-search="hymns" placeholder="Hymn number, title or a line from it" aria-label="Search hymns" autocomplete="off" inputmode="' + (H.numpad ? "numeric" : "search") + '" value="' + esc(H.q) + '">' +
        '<button type="button" class="btn btn-line" data-act="hymn-numpad" aria-pressed="' + H.numpad + '">' + (H.numpad ? "ABC" : "123") + "</button></div>" +
        '<div class="seg" role="tablist" aria-label="Type">' + [["", "All"], ["Hymn", "Hymns"], ["Chorus", "Choruses"]].map((t) => '<button type="button" role="tab" aria-selected="' + (H.type === t[0]) + '" data-act="hymn-type" data-type="' + t[0] + '">' + t[1] + "</button>").join("") + "</div>" +
        (state.data.Hymns.some((h) => h.Pics) ? '<div class="offline-bar"><button type="button" class="btn btn-line btn-small" id="musicSave" data-act="hymn-save-music">Save all the music on this phone</button><span class="muted small">So the notes open even without signal.</span></div>' : "") +
        '<div id="hymnList" class="list hymn-list"></div>';
      this.fill();
    },
    fill() {
      const box = $("#hymnList");
      if (!box) return;
      const q = H.q.trim().toLowerCase(), qn = /^\d+$/.test(q) ? q : "";
      let rows = state.data.Hymns.filter((h) => !H.type || h.Type === H.type);
      const total = rows.length;
      if (q) rows = rows.map((h) => ({ h: h, r: rank(h, q, qn) })).filter((x) => x.r < 99).sort((a, b) => a.r - b.r || byBook(a.h, b.h)).map((x) => x.h);
      else rows = rows.slice().sort(byBook);
      const cnt = $("#hymnCount");
      if (cnt) cnt.textContent = state.data.Hymns.length ? (q ? rows.length + " found" : state.data.Hymns.length + " songs in the book") : "";
      const shown = rows.slice(0, 120);
      box.innerHTML = shown.length ? shown.map((h) => '<button type="button" class="row hymn-row" data-act="hymn-open" data-id="' + esc(h.ID) + '"><span class="hymn-no">' + (h.Number ? esc(h.Number) : icon("music", 18)) + '</span><span class="row-main"><strong>' + esc(h.Title) + "</strong>" + (h.Type === "Chorus" ? '<span class="muted small">Chorus</span>' : "") + "</span>" + (h.Pics ? '<span class="tag pics-tag">Notes</span>' : "") + icon("chevron", 18) + "</button>").join("") +
        (rows.length > shown.length ? '<p class="empty">Showing the first ' + shown.length + ". Type a number or title to narrow it down.</p>" : "")
        : '<p class="empty">' + (q ? "Nothing matches that. Try the number, or a different word from the title." : total ? "Nothing here yet." : App.isAdmin() ? "No hymns yet. Tap Upload PowerPoints to add them all at once." : "The hymn book hasn't been added yet. Please check back soon.") + "</p>";
    }
  };
  App.actions["hymn-save-music"] = async (el) => {
    if (!state.online) return App.toast("You need a connection to do this.", { error: true });
    el.disabled = true;
    el.textContent = "Getting the songs...";
    await App.afterSync();
    const ids = [];
    state.data.Hymns.filter((h) => h.Pics).forEach((h) => { const w = lyr.get(h.ID); if (w) markersIn(w.text).forEach((id) => ids.push(id)); });
    await fetchImages(Array.from(new Set(ids)), (done, total) => { el.textContent = "Saving music: " + done + " of " + total; });
    el.disabled = false;
    el.textContent = "Save all the music on this phone";
    App.toast("The music is saved on this phone.");
  };
  App.searches.hymns = App.debounce((v) => { H.q = v; V.hymns.fill(); }, 100);
  App.actions["hymn-type"] = (el) => { H.type = el.dataset.type; V.hymns.render($("#view")); };
  App.actions["hymn-numpad"] = () => { H.numpad = !H.numpad; V.hymns.render($("#view")); $("#hymnSearch").focus(); };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset && e.target.dataset.search === "hymns") {
      const first = $("#hymnList .hymn-row");
      if (first) { e.preventDefault(); e.target.blur(); openHymn(first.dataset.id); }
    }
  });

  /* ================= music pictures, kept on the phone ================= */
  const himg = new Map();
  let imgChain = Promise.resolve();
  const MARK = /^\[\[img:([A-Za-z0-9_\-]{10,80})\]\]$/;
  const markersIn = (text) => String(text || "").split("\n").map((l) => MARK.exec(l.trim())).filter(Boolean).map((m) => m[1]);
  async function prefetchImages() {
    if (navigator.connection && navigator.connection.saveData) return;
    const need = [];
    for (const s of state.data.Hymns) {
      const rec = lyr.get(s.ID);
      for (const id of rec ? markersIn(rec.text) : []) if (!(await App.idb.get("himg:" + id))) need.push(id);
    }
    const worker = async () => {
      while (need.length && state.online && state.token) {
        const res = await App.api("getHymnImages", { ids: need.splice(0, 4) });
        for (const [id, src] of Object.entries(res.images || {})) await App.idb.set("himg:" + id, src);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
  App.actions["hymn-download"] = async (el) => {
    const s = App.byId("Hymns", el.dataset.id);
    if (!s) return;
    el.disabled = true;
    try {
      const text = await hymnText(s), ids = markersIn(text);
      await fetchImages(ids);
      if (ids.some((id) => !himg.has(id))) throw new Error("Some music pictures did not load. Check your connection and try again.");
      const title = (s.Number ? s.Number + " " : "") + s.Title;
      const body = slidesOf(text).map(slideHTML).join("<hr>");
      const page = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) +
        "</title><style>body{font:22px/1.5 serif;max-width:40em;margin:auto;padding:16px}.verse{white-space:pre-wrap}img{max-width:100%}</style><h1>" + esc(title) + "</h1>" + body;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([page], { type: "text/html" }));
      a.download = title.replace(/[\\/:*?"<>|]+/g, " ") + ".html";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      App.toast("Saved to your downloads.");
    } catch (e) { App.toast(e.message); }
    el.disabled = false;
  };
  function paintImages() {
    $$("[data-himg]").forEach((box) => {
      const src = himg.get(box.dataset.himg);
      if (src && !box.querySelector("img")) box.innerHTML = '<img class="note-img" alt="Music notes" src="' + esc(src) + '">';
    });
  }
  function fetchImages(ids, onProgress) {
    imgChain = imgChain.then(async () => {
      const need = [];
      for (const id of ids) {
        if (himg.has(id)) continue;
        const saved = await App.idb.get("himg:" + id);
        if (saved) himg.set(id, saved); else need.push(id);
      }
      paintImages();
      for (let i = 0; i < need.length && state.online; i += 3) {
        try {
          const res = await App.api("getHymnImages", { ids: need.slice(i, i + 3) });
          Object.keys(res.images || {}).forEach((id) => { himg.set(id, res.images[id]); App.idb.set("himg:" + id, res.images[id]); });
        } catch (e) { break; }
        paintImages();
        if (onProgress) onProgress(Math.min(i + 3, need.length), need.length);
      }
      $$("[data-himg]").forEach((box) => { if (!box.querySelector("img")) box.innerHTML = '<span class="muted">The music for this verse is not saved on this phone yet. Connect to the internet once to load it.</span>'; });
    }).catch(() => {});
    return imgChain;
  }
  function slideHTML(text) {
    const parts = [];
    let buf = [];
    const flush = () => { if (buf.length) { parts.push('<div class="verse">' + esc(buf.join("\n")) + "</div>"); buf = []; } };
    String(text).split("\n").forEach((line) => {
      const m = MARK.exec(line.trim());
      if (m) {
        flush();
        parts.push('<div class="note-box" data-himg="' + esc(m[1]) + '">' + (himg.has(m[1]) ? '<img class="note-img" alt="Music notes" src="' + esc(himg.get(m[1])) + '">' : '<span class="muted">Loading the music...</span>') + "</div>");
      } else buf.push(line);
    });
    flush();
    return '<div class="slide">' + (parts.join("") || '<div class="verse"></div>') + "</div>";
  }

  /* ================= singing view ================= */
  let R = null;   // the song on screen
  let wake = null;
  const acquire = async () => { try { if (navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch (e) { /* optional */ } };
  const release = () => { try { if (wake) { wake.release(); wake = null; } } catch (e) { /* ignore */ } };

  function readerHTML(h) {
    const tools = '<div class="reader-tools"><button type="button" class="btn btn-small btn-line" data-act="reader-size" data-d="-3" aria-label="Smaller text">A-</button>' +
      '<button type="button" class="btn btn-small btn-line" data-act="reader-size" data-d="3" aria-label="Bigger text">A+</button>' +
      '<button type="button" class="btn btn-small btn-line" data-act="reader-mode" id="rdMode"></button>' +
      '<button type="button" class="btn btn-small btn-line" data-act="reader-dark" id="rdDark"></button></div>';
    return '<div class="reader" id="reader"><div class="reader-bar"><div class="reader-top"><button type="button" class="icon-btn" data-act="sheet-close" aria-label="Close">' + icon("x") + "</button>" +
      '<h2 id="sheetTitle" class="reader-title">' + (h.Number ? '<span class="reader-no">' + esc(h.Number) + "</span> " : "") + esc(h.Title) + "</h2>" +
      '<button type="button" class="btn btn-small btn-line" data-act="hymn-download" data-id="' + esc(h.ID) + '">Download</button>' +
      (App.isAdmin() ? '<button type="button" class="btn btn-small btn-line" data-act="hymn-edit" data-id="' + esc(h.ID) + '">Edit</button>' : "") + "</div>" + tools + "</div>" +
      '<div class="reader-body" id="readerBody"><p class="empty">Loading the words...</p></div>' +
      '<div class="reader-nav" id="readerNav"><button type="button" class="btn btn-line" data-act="reader-prev">Back</button><span id="readerCount" aria-live="polite"></span><button type="button" class="btn" data-act="reader-next">Next verse</button></div></div>';
  }
  function drawReader() {
    if (!R || !R.slides) return;
    const root = $("#reader");
    if (!root) return;
    root.classList.toggle("dark", R.dark);
    root.style.setProperty("--size", R.size + "px");
    $("#rdMode").textContent = R.mode === "slides" ? "Show all" : "One at a time";
    $("#rdDark").textContent = R.dark ? "Light" : "Dark";
    const body = $("#readerBody"), nav = $("#readerNav");
    nav.hidden = R.mode !== "slides" || R.slides.length < 2;
    if (R.mode === "slides") {
      body.innerHTML = slideHTML(R.slides[R.i]);
      body.scrollTop = 0;
      $("#readerCount").textContent = (R.i + 1) + " of " + R.slides.length;
      root.querySelector("[data-act=reader-prev]").disabled = R.i === 0;
      const nx = root.querySelector("[data-act=reader-next]");
      nx.disabled = R.i === R.slides.length - 1;
      nx.textContent = R.i >= R.slides.length - 2 && R.i < R.slides.length - 1 ? "Last verse" : "Next verse";
    } else {
      body.innerHTML = '<div class="flow">' + R.slides.map(slideHTML).join("<hr>") + "</div>";
    }
    const wanted = markersIn(R.slides.join("\n"));
    if (wanted.length) fetchImages(wanted);   // fetch the whole song's music so Next is instant
  }
  async function openHymn(id) {
    const h = App.byId("Hymns", id);
    if (!h) return;
    R = { h: h, slides: null, i: 0, mode: store.get("coc.hymnMode") || "slides", size: parseInt(store.get("coc.hymnSize"), 10) || 30, dark: store.get("coc.hymnDark") === "1" };
    App.sheet.show(readerHTML(h), { full: true });
    App.sheet.onHide(() => { R = null; release(); });
    acquire();
    try {
      const text = await hymnText(h);
      if (!R || R.h.ID !== id) return;
      R.slides = slidesOf(text);
      if (!R.slides.length) R.slides = ["(No words saved for this song yet.)"];
      drawReader();
    } catch (e) {
      const b = $("#readerBody");
      if (R && b) { b.innerHTML = '<p class="empty">' + esc(e.message) + "</p>"; $("#readerNav").hidden = true; }
    }
  }
  App.actions["hymn-open"] = (el) => openHymn(el.dataset.id);
  App.actions["reader-next"] = () => { if (R && R.slides && R.i < R.slides.length - 1) { R.i++; drawReader(); } };
  App.actions["reader-prev"] = () => { if (R && R.slides && R.i > 0) { R.i--; drawReader(); } };
  App.actions["reader-size"] = (el) => { if (!R) return; R.size = Math.max(18, Math.min(72, R.size + parseInt(el.dataset.d, 10))); store.set("coc.hymnSize", String(R.size)); drawReader(); };
  App.actions["reader-mode"] = () => { if (!R) return; R.mode = R.mode === "slides" ? "scroll" : "slides"; store.set("coc.hymnMode", R.mode); drawReader(); };
  App.actions["reader-dark"] = () => { if (!R) return; R.dark = !R.dark; store.set("coc.hymnDark", R.dark ? "1" : "0"); drawReader(); };
  document.addEventListener("keydown", (e) => {
    if (!R || !R.slides || R.mode !== "slides" || !$("#dialogRoot").hidden) return;
    if (e.key === "ArrowRight" || e.key === "PageDown" || (e.key === " " && e.target.tagName !== "BUTTON")) { e.preventDefault(); App.actions["reader-next"](); }
    else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); App.actions["reader-prev"](); }
  });
  let touchX = null;
  document.addEventListener("touchstart", (e) => { touchX = e.target.closest && e.target.closest("#readerBody") ? e.touches[0].clientX : null; }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (touchX === null || !R || R.mode !== "slides") return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (dx < -60) App.actions["reader-next"](); else if (dx > 60) App.actions["reader-prev"]();
  }, { passive: true });

  /* ================= add or edit one song ================= */
  App.actions["hymn-edit"] = async (el) => {
    if (!App.isAdmin()) return;
    let id = el.dataset.id || "";
    let h = id ? App.byId("Hymns", id) : null;
    if (id && !h) return;
    if (id && App.isPending(id)) { await App.settle(id); h = App.byId("Hymns", id) || h; id = h ? h.ID : id; if (App.isPending(id)) return App.toast("This song is still syncing. Try again in a moment."); }
    let text = "";
    if (h) {
      try { text = await hymnText(h); } catch (e) { return App.toast(e.message, { error: true }); }
    }
    const type = h ? h.Type : (H.type || "Hymn");
    App.sheet.show(App.sheetHead(h ? "Edit song" : "Add a song") +
      '<form data-form="hymn" class="sheet-pad form" data-id="' + esc(id) + '" novalidate>' +
      '<div class="form-grid"><label class="field"><span>Number <em>(optional)</em></span><input name="Number" maxlength="10" inputmode="numeric" value="' + esc(h ? h.Number : "") + '"></label>' +
      '<label class="field"><span>Type</span><select name="Type"><option' + (type === "Hymn" ? " selected" : "") + '>Hymn</option><option' + (type === "Chorus" ? " selected" : "") + ">Chorus</option></select></label>" +
      '<label class="field wide"><span>Title</span><input name="Title" maxlength="150" required value="' + esc(h ? h.Title : "") + '"></label>' +
      '<label class="field wide"><span>Words</span><textarea name="Lyrics" rows="14" maxlength="15000" class="lyrics-box" placeholder="Type or paste the words.">' + esc(text) + "</textarea></label></div>" +
      '<p class="hint">Each verse or chorus is one screen when people sing. Put three dashes (---) on a line by themselves between screens.' + (/\[\[img:/.test(text) ? " Lines that look like [[img:...]] are pictures of the music. Leave each one where you want the picture to show, or delete the line to remove it." : "") + "</p>" +
      '<p class="form-error" id="formError" role="alert"></p>' +
      '<div class="actions">' + (h ? '<button type="button" class="btn btn-danger-line" data-act="hymn-delete" data-id="' + esc(h.ID) + '">Delete</button>' : "") + '<button type="submit" class="btn">Save song</button></div></form>');
  };
  App.forms.hymn = async (form) => {
    const err = $("#formError"), id = form.dataset.id || null;
    const data = { Number: form.elements["Number"].value.trim(), Type: form.elements["Type"].value, Title: form.elements["Title"].value.trim(), Lyrics: form.elements["Lyrics"].value.replace(/\r\n?/g, "\n").trim() };
    if (!data.Title) { err.textContent = "Give the song a title."; return; }
    if (!data.Lyrics) { err.textContent = "Add the words."; return; }
    if (data.Number && !/^[0-9A-Za-z\-\/]{1,10}$/.test(data.Number)) { err.textContent = "The number can only have letters, digits and dashes."; return; }
    if (data.Number && state.data.Hymns.some((x) => x.ID !== id && x.Number === data.Number && x.Type === data.Type)) {
      const go = await App.confirm({ title: "Number already used", message: data.Type + " " + data.Number + " is already in the book. Save this one anyway?", confirmLabel: "Save anyway" });
      if (!go) return;
    }
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    if (id) lyr.delete(id);
    const ok = await App.saveRecord("Hymns", id, data, { fast: true });
    if (ok) { App.sheet.close(); App.toast("Saved."); } else btn.disabled = false;
  };
  App.actions["hymn-delete"] = async (el) => {
    const h = App.byId("Hymns", el.dataset.id);
    if (!h) return;
    const ok = await App.confirm({ title: "Delete \"" + h.Title + "\"?", message: "It will be removed for everyone.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    App.sheet.close();
    lyr.delete(h.ID); App.idb.set("hymn:" + h.ID, undefined);
    await App.deleteRecord("Hymns", h.ID);
  };

  /* ================= upload many PowerPoints at once ================= */
  let imp = { items: [], type: "Hymn", reading: false };

  App.actions["hymn-import"] = () => {
    imp = { items: [], type: H.type === "Chorus" ? "Chorus" : "Hymn", reading: false };
    App.sheet.show(App.sheetHead("Upload PowerPoints") +
      '<div class="sheet-pad prose"><p>Pick the PowerPoint files for your hymns or choruses. You can pick many at once. The app reads the words from every slide exactly as written, and also the pictures of the music notes, then you check the numbers and titles before anything is saved.</p>' +
      '<p>The app finds the hymn number and title in each file name, wherever they sit. <strong>12 Abide with me.ppt</strong>, <strong>Hymn 12 - Abide with me.pptx</strong> and <strong>-$12 abide with me.pps</strong> all become hymn 12, Abide with me. You can fix any of them before saving.</p>' +
      '<label class="field"><span>These files are</span><select id="impType"><option value="Hymn"' + (imp.type === "Hymn" ? " selected" : "") + '>Hymns</option><option value="Chorus"' + (imp.type === "Chorus" ? " selected" : "") + '>Choruses</option></select></label>' +
      '<input type="file" id="impFiles" accept=".pptx,.pptm,.potx,.potm,.ppsx,.ppsm,.ppt,.pps,.pot,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation" multiple data-change="imp-files" hidden>' +
      '<button type="button" class="btn block top-gap" data-act="imp-pick">' + icon("download", 18) + '<span>Choose PowerPoint files</span></button>' +
      '<p class="hint top-gap">Every kind of PowerPoint file works: .pptx, .ppt, .pps, .ppsx, .pot, .potx and the macro versions. Pictures saved in odd formats (EMF or WMF) can\'t be shown, and the app tells you when that happens.</p><div id="impStatus"></div></div>');
  };
  App.actions["imp-pick"] = () => $("#impFiles").click();
  App.changes["imp-files"] = async (input) => {
    const files = Array.from(input.files || []);
    input.value = "";
    if (!files.length || imp.reading) return;
    imp.reading = true;
    imp.type = $("#impType").value;
    const status = $("#impStatus");
    const existing = {};
    state.data.Hymns.forEach((h) => { if (h.Number) existing[h.Type + "|" + h.Number] = h.ID; });
    const seen = new Set();
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    imp.items = [];
    // Read up to 3 files at the same time, then go through them in name order so duplicates are spotted the same way every time.
    const reads = new Array(files.length);
    let next = 0, doneN = 0;
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        try { reads[i] = { got: await readPptx(files[i]) }; } catch (e) { reads[i] = { err: e.message }; }
        doneN++; status.innerHTML = '<p class="muted">Reading ' + doneN + " of " + files.length + "...</p>";
      }
    };
    status.innerHTML = '<p class="muted">Reading 0 of ' + files.length + "...</p>";
    await Promise.all([worker(), worker(), worker()]);
    for (let i = 0; i < files.length; i++) {
      const f = files[i], r = reads[i];
      const item = { file: f.name, fileObj: f, number: "", title: f.name.replace(/\.[A-Za-z0-9]{2,5}$/, ""), type: imp.type, slides: [], media: [], skipped: 0, include: false, warn: "", dupId: "" };
      if (r.err) item.warn = r.err;
      else {
        const got = r.got;
        Object.assign(item, { slides: got.slides, media: got.media, skipped: got.skipped }, guessMeta(f.name, got.slides, imp.type));
        item.include = true;
        const key = item.type + "|" + item.number;
        if (item.number && existing[key]) { item.dupId = existing[key]; item.include = false; item.warn = item.type + " " + item.number + " is already in the book."; }
        else if (item.number && seen.has(key)) { item.include = false; item.warn = item.type + " " + item.number + " appears twice in this batch. Tick it to add anyway."; }
        if (item.number) seen.add(key);
        if (got.skipped) item.warn = (item.warn ? item.warn + " " : "") + got.skipped + " picture" + (got.skipped > 1 ? "s" : "") + " in an unsupported format will be left out.";
      }
      imp.items.push(item);
    }
    imp.reading = false;
    drawReview();
  };

  const previewText = (slides) => slides.join("\n---\n").replace(/^\[\[img:(\d+)\]\]$/gm, (m, n) => "[music picture " + (+n + 1) + "]");
  function drawReview() {
    const ok = imp.items.filter((x) => x.include).length;
    const anyPics = imp.items.some((x) => x.media.length), anyDup = imp.items.some((x) => x.dupId);
    App.sheet.show(App.sheetHead("Check before saving") +
      '<div class="sheet-pad"><p class="muted">' + imp.items.length + " file" + (imp.items.length === 1 ? "" : "s") + " read. Fix any number or title, and untick anything you don't want.</p>" +
      (anyPics ? '<label class="check-line"><input type="checkbox" id="impPics" checked> <span>Include the music notes (pictures). Pictures make saving slower.</span></label>' : "") +
      (anyDup ? '<label class="check-line"><input type="checkbox" id="impReplace" data-change="imp-replace"> <span>Replace songs that already have the same number, instead of skipping them.</span></label>' : "") +
      '<div class="imp-list">' + imp.items.map((x, i) => '<div class="imp-row' + (x.warn ? " has-warn" : "") + '"><label class="imp-check"><input type="checkbox" data-change="imp-include" data-i="' + i + '"' + (x.include ? " checked" : "") + (x.slides.length ? "" : " disabled") + ' aria-label="Include ' + esc(x.title) + '"></label>' +
        '<div class="imp-fields"><div class="imp-line"><input class="imp-num" data-search="imp-num" data-i="' + i + '" value="' + esc(x.number) + '" maxlength="10" inputmode="numeric" placeholder="No." aria-label="Number"><input class="imp-title" data-search="imp-title" data-i="' + i + '" value="' + esc(x.title) + '" maxlength="150" aria-label="Title">' +
        '<select data-change="imp-type" data-i="' + i + '" aria-label="Type"><option value="Hymn"' + (x.type === "Hymn" ? " selected" : "") + '>Hymn</option><option value="Chorus"' + (x.type === "Chorus" ? " selected" : "") + ">Chorus</option></select></div>" +
        '<p class="muted small">' + esc(x.file) + (x.slides.length ? ", " + x.slides.length + " slide" + (x.slides.length === 1 ? "" : "s") + (x.media.length ? ", " + x.media.length + " music picture" + (x.media.length === 1 ? "" : "s") : "") : "") + "</p>" +
        (x.warn ? '<p class="warn small">' + esc(x.warn) + "</p>" : "") +
        (x.slides.length ? "<details><summary>See the words</summary><pre>" + esc(previewText(x.slides)) + "</pre></details>" : "") + "</div></div>").join("") + "</div>" +
      '<p class="form-error" id="formError" role="alert"></p><div id="impProg" class="muted"></div>' +
      '<div class="actions sticky-actions"><button type="button" class="btn" id="impSave" data-act="imp-save">Save ' + ok + " song" + (ok === 1 ? "" : "s") + "</button></div></div>", { sticky: true });
  }
  const refreshSaveLabel = () => {
    const n = imp.items.filter((x) => x.include).length;
    $("#impSave").textContent = "Save " + n + " song" + (n === 1 ? "" : "s");
  };
  App.searches["imp-num"] = (v, el) => { imp.items[+el.dataset.i].number = v.trim(); };
  App.searches["imp-title"] = (v, el) => { imp.items[+el.dataset.i].title = v.trim(); };
  App.changes["imp-type"] = (el) => { imp.items[+el.dataset.i].type = el.value; };
  App.changes["imp-include"] = (el) => { imp.items[+el.dataset.i].include = el.checked; refreshSaveLabel(); };
  App.changes["imp-replace"] = (el) => {
    imp.items.forEach((x, i) => { if (x.dupId && x.slides.length) { x.include = el.checked; const box = $('[data-change="imp-include"][data-i="' + i + '"]'); if (box) box.checked = el.checked; } });
    refreshSaveLabel();
  };

  App.actions["imp-save"] = async (el) => {
    const todo = imp.items.filter((x) => x.include);
    const err = $("#formError"), progEl = $("#impProg"), saveBtn = el;
    // Progress shows in two places: above the button, and on the button itself, so it can never be missed.
    const prog = { set textContent(v) { if (progEl) progEl.textContent = v; if (saveBtn && saveBtn.isConnected) saveBtn.textContent = v; } };
    if (!todo.length) { err.textContent = "Nothing is ticked."; return; }
    const bad = todo.find((x) => !x.title.trim());
    if (bad) { err.textContent = "Every ticked song needs a title (" + bad.file + ")."; return; }
    if (!state.online) { err.textContent = "You need a connection to upload songs."; return; }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // A slow or dropped connection is retried twice before giving up. Adding songs carries a batch id, so a retry can never save a song twice.
    const call = async (action, payload, opts) => {
      for (let attempt = 0; ; attempt++) {
        try { return await App.api(action, payload, opts); }
        catch (e) { if (!(e.network || e.code === "SERVER") || attempt >= 3) throw e; prog.textContent = "The church server is busy. Waiting a moment and trying again..."; await sleep(4000 * (attempt + 1)); }
      }
    };
    // Small batches: 10 songs, and never more than about 250,000 characters at once.
    const batches = (list) => { const out = []; let cur = [], size = 0; list.forEach((it) => { const n = JSON.stringify(it).length; if (cur.length && (cur.length >= 10 || size + n > 250000)) { out.push(cur); cur = []; size = 0; } cur.push(it); size += n; }); if (cur.length) out.push(cur); return out; };
    const withPics = !$("#impPics") || $("#impPics").checked;
    const replace = !!$("#impReplace") && $("#impReplace").checked;
    err.textContent = "";
    el.disabled = true;
    App.sheet.lock(true);
    if (progEl && progEl.scrollIntoView) progEl.scrollIntoView({ block: "nearest" });
    let wake = null;
    try { if (navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch (e) { wake = null; }   // keep the screen awake so the phone does not pause the upload
    const finish = () => { App.sheet.lock(false); if (wake) { try { wake.release(); } catch (e) { /* ignore */ } } };
    let saved = 0, empty = 0;
    // Songs are prepared and saved in groups of 10, so a hiccup late in a big upload loses at most one group and everything before it stays saved.
    let prepared = 0;
    const picGate = (() => { let active = 0; const wait = []; const go = () => { if (active < 2 && wait.length) { active++; wait.shift()(); } }; return (fn) => new Promise((res, rej) => { wait.push(() => fn().then(res, rej).then(() => { active--; go(); })); go(); }); })();
    const prepare = async (x) => {
      const hasPics = withPics && x.media.length > 0;
      let slides = x.slides;
      if (hasPics) {
        const pics = await loadPictures(x.fileObj, x.media), ids = new Array(pics.length);
        const groups = [];
        for (let k = 0; k < pics.length; k += 5) groups.push(k);
        await Promise.all(groups.map((k) => picGate(async () => {
          const r = await call("uploadImages", { items: pics.slice(k, k + 5).map((p) => ({ mime: p.mime, data: p.b64 })) }, { timeout: 120000 });
          r.fileIds.forEach((id, j) => { ids[k + j] = id; });
        })));
        slides = slides.map((sl) => sl.replace(/^\[\[img:(\d+)\]\]$/gm, (m, n) => "[[img:" + ids[+n] + "]]"));
      } else {
        slides = slides.map((sl) => sl.replace(/^\[\[img:\d+\]\]$/gm, "").replace(/\n{3,}/g, "\n\n").trim()).filter(Boolean);
        if (!slides.length) return null;
      }
      return { Number: x.number, Title: x.title, Type: x.type, Lyrics: slides.join("\n---\n") };
    };
    const runId = Math.random().toString(36).slice(2, 10);
    try {
      let batchNo = 0;
      for (let g = 0; g < todo.length; g += 10) {
        const group = todo.slice(g, g + 10), ready = new Array(group.length);
        let next = 0;
        const worker = async () => {
          while (next < group.length) {
            const i = next++;
            ready[i] = await prepare(group[i]);
            prepared++; prog.textContent = "Preparing " + prepared + " of " + todo.length + (withPics ? " (uploading the music)..." : "...");
          }
        };
        await Promise.all([worker(), worker()]);
        const adds = [], edits = [];
        group.forEach((x, i) => { if (!ready[i]) empty++; else if (x.dupId && replace) edits.push({ id: x.dupId, data: ready[i] }); else adds.push(ready[i]); });
        for (const part of batches(adds)) {
          prog.textContent = "Saving " + (saved + part.length) + " of " + todo.length + "...";
          await call("addHymns", { items: part, batchId: runId + "a" + (batchNo++) }, { timeout: 120000 });
          saved += part.length;
        }
        for (const part of batches(edits)) {
          prog.textContent = "Replacing songs... " + (saved + part.length) + " of " + todo.length;
          await call("updateHymns", { items: part }, { timeout: 120000 });
          saved += part.length;
        }
      }
    } catch (e) {
      finish();
      err.textContent = (saved ? saved + " saved before this problem. " : "No songs were saved. ") + (e.code === "SERVER" ? "The church server is overloaded right now, even after trying again. Wait a few minutes, then run Upload PowerPoints again. Songs already saved will show as already there, so tick Replace for them." : e.network ? "The connection dropped, even after trying again. Check it and run Upload PowerPoints again. Songs already saved will show as already there, so tick Replace for them." : e.message);
      if (e.detail) err.textContent += " (Server said: " + e.detail + ")";
      el.disabled = false; el.textContent = "Try again";
      if (saved) await App.sync();
      return;
    }
    finish();
    App.sheet.close();
    App.toast(saved + " song" + (saved === 1 ? "" : "s") + " saved." + (empty ? " " + empty + " had only pictures and were skipped." : ""));
    await App.sync();
  };
})(window.App);
