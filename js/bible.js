"use strict";
/* Bible reader. Versions live as small files in /bible (one file per book), listed in bible/index.json.
   Reading works offline once a version has been opened, and a whole version can be saved on the phone.
   Search ignores capitals and accents, so a word typed without tone marks still finds the verse. */
(function (App) {
  const { $, esc, icon, state, store } = App;
  const V = App.views;
  const BOOKS = [
    ["GEN", "Genesis", 50], ["EXO", "Exodus", 40], ["LEV", "Leviticus", 27], ["NUM", "Numbers", 36], ["DEU", "Deuteronomy", 34],
    ["JOS", "Joshua", 24], ["JDG", "Judges", 21], ["RUT", "Ruth", 4], ["1SA", "1 Samuel", 31], ["2SA", "2 Samuel", 24],
    ["1KI", "1 Kings", 22], ["2KI", "2 Kings", 25], ["1CH", "1 Chronicles", 29], ["2CH", "2 Chronicles", 36], ["EZR", "Ezra", 10],
    ["NEH", "Nehemiah", 13], ["EST", "Esther", 10], ["JOB", "Job", 42], ["PSA", "Psalms", 150], ["PRO", "Proverbs", 31],
    ["ECC", "Ecclesiastes", 12], ["SNG", "Song of Solomon", 8], ["ISA", "Isaiah", 66], ["JER", "Jeremiah", 52], ["LAM", "Lamentations", 5],
    ["EZK", "Ezekiel", 48], ["DAN", "Daniel", 12], ["HOS", "Hosea", 14], ["JOL", "Joel", 3], ["AMO", "Amos", 9],
    ["OBA", "Obadiah", 1], ["JON", "Jonah", 4], ["MIC", "Micah", 7], ["NAM", "Nahum", 3], ["HAB", "Habakkuk", 3],
    ["ZEP", "Zephaniah", 3], ["HAG", "Haggai", 2], ["ZEC", "Zechariah", 14], ["MAL", "Malachi", 4],
    ["MAT", "Matthew", 28], ["MRK", "Mark", 16], ["LUK", "Luke", 24], ["JHN", "John", 21], ["ACT", "Acts", 28],
    ["ROM", "Romans", 16], ["1CO", "1 Corinthians", 16], ["2CO", "2 Corinthians", 13], ["GAL", "Galatians", 6], ["EPH", "Ephesians", 6],
    ["PHP", "Philippians", 4], ["COL", "Colossians", 4], ["1TH", "1 Thessalonians", 5], ["2TH", "2 Thessalonians", 3], ["1TI", "1 Timothy", 6],
    ["2TI", "2 Timothy", 4], ["TIT", "Titus", 3], ["PHM", "Philemon", 1], ["HEB", "Hebrews", 13], ["JAS", "James", 5],
    ["1PE", "1 Peter", 5], ["2PE", "2 Peter", 3], ["1JN", "1 John", 5], ["2JN", "2 John", 1], ["3JN", "3 John", 1],
    ["JUD", "Jude", 1], ["REV", "Revelation", 22]
  ];
  const OT = 39, CACHE = "coc-bible-v1", KEY = "coc.bible", SAVED = "coc.bible.saved", MAX_HITS = 200;
  const LANG = { English: "en", Igbo: "ig", Yoruba: "yo", Hausa: "ha", "Nigerian Pidgin": "pcm", Efik: "efi", Ibibio: "ibb" };
  const ALIAS = {
    gn: "GEN", ge: "GEN", ex: "EXO", exo: "EXO", lv: "LEV", le: "LEV", nm: "NUM", nu: "NUM", dt: "DEU", de: "DEU", jos: "JOS", jsh: "JOS", jdg: "JDG", jg: "JDG", judg: "JDG", rt: "RUT",
    "1sa": "1SA", "1sm": "1SA", "2sa": "2SA", "2sm": "2SA", "1ki": "1KI", "1kg": "1KI", "1kgs": "1KI", "2ki": "2KI", "2kg": "2KI", "2kgs": "2KI", "1ch": "1CH", "1chr": "1CH", "2ch": "2CH", "2chr": "2CH",
    ezr: "EZR", ne: "NEH", neh: "NEH", es: "EST", est: "EST", jb: "JOB", ps: "PSA", psa: "PSA", psalm: "PSA", psalms: "PSA", pss: "PSA", pr: "PRO", prv: "PRO", prov: "PRO", ec: "ECC", ecc: "ECC", eccl: "ECC",
    ss: "SNG", sos: "SNG", song: "SNG", sg: "SNG", is: "ISA", isa: "ISA", jr: "JER", jer: "JER", la: "LAM", lam: "LAM", ez: "EZK", eze: "EZK", ezk: "EZK", dn: "DAN", da: "DAN", dan: "DAN", ho: "HOS", hos: "HOS",
    jl: "JOL", joe: "JOL", joel: "JOL", am: "AMO", amo: "AMO", ob: "OBA", oba: "OBA", jnh: "JON", jon: "JON", mi: "MIC", mic: "MIC", na: "NAM", nah: "NAM", hab: "HAB", zep: "ZEP", zp: "ZEP", hag: "HAG", hg: "HAG", zec: "ZEC", zc: "ZEC", mal: "MAL", ml: "MAL",
    mt: "MAT", mat: "MAT", matt: "MAT", mk: "MRK", mr: "MRK", mrk: "MRK", mar: "MRK", lk: "LUK", lu: "LUK", luk: "LUK", jn: "JHN", jhn: "JHN", joh: "JHN", john: "JHN", ac: "ACT", act: "ACT", acts: "ACT",
    ro: "ROM", rom: "ROM", "1co": "1CO", "1cor": "1CO", "2co": "2CO", "2cor": "2CO", ga: "GAL", gal: "GAL", eph: "EPH", php: "PHP", phil: "PHP", pp: "PHP", col: "COL", "1th": "1TH", "1thess": "1TH", "2th": "2TH", "2thess": "2TH",
    "1ti": "1TI", "1tim": "1TI", "2ti": "2TI", "2tim": "2TI", tit: "TIT", phm: "PHM", philem: "PHM", he: "HEB", heb: "HEB", jas: "JAS", jm: "JAS", "1pe": "1PE", "1pt": "1PE", "1pet": "1PE", "2pe": "2PE", "2pt": "2PE", "2pet": "2PE",
    "1jn": "1JN", "1jo": "1JN", "1john": "1JN", "2jn": "2JN", "2jo": "2JN", "2john": "2JN", "3jn": "3JN", "3jo": "3JN", "3john": "3JN", jud: "JUD", jude: "JUD", re: "REV", rev: "REV", revelations: "REV"
  };
  const B = { reg: null, regFail: false, ver: "kjv", cmp: "", ci: 42, ch: 3, size: 18, mem: {}, wait: {}, chap: null, err: "", sel: [], target: 0, panel: false,
    find: { text: "", scope: "book", busy: false, msg: "", hits: null, note: "" }, dl: {}, saved: store.getJSON(SAVED, {}), token: 0, started: false };

  /* ---------- small helpers ---------- */
  const norm = (s) => { let t = String(s || "").toLowerCase(); try { t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) { /* keep accents */ } return t.replace(/[^a-z0-9]+/g, " ").trim(); };
  const bookIdx = (code) => BOOKS.findIndex((b) => b[0] === code);
  const verInfo = (id) => (B.reg ? B.reg.versions.find((v) => v.id === id) : null);
  const bookName = (code, vid) => { const v = verInfo(vid), i = bookIdx(code); return (v && v.names && v.names[code]) || BOOKS[i][1]; };
  const bookUrl = (vid, code) => "bible/" + vid + "/" + code + ".json";
  const mb = (n) => (n / 1048576).toFixed(1).replace(/\.0$/, "") + " MB";
  const save = () => store.setJSON(KEY, { ver: B.ver, cmp: B.cmp, ci: B.ci, ch: B.ch, size: B.size });
  const btn = (act, label, cls, attrs) => '<button type="button" class="btn ' + (cls || "") + '" data-act="' + act + '" ' + (attrs || "") + ">" + label + "</button>";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- reading the files ---------- */
  async function getJSON(url) {
    let res = null;
    try { res = await fetch(url); if (!res.ok) res = null; } catch (e) { res = null; }
    if (!res && "caches" in window) { try { res = (await caches.match(url)) || null; } catch (e) { res = null; } }
    if (!res) throw new Error("offline");
    return res.json();
  }
  function loadBook(vid, code) {
    const k = vid + ":" + code;
    if (B.mem[k]) return Promise.resolve(B.mem[k]);
    if (B.wait[k]) return B.wait[k];
    B.wait[k] = getJSON(bookUrl(vid, code)).then((j) => { B.mem[k] = j; delete B.wait[k]; return j; }, (e) => { delete B.wait[k]; throw e; });
    return B.wait[k];
  }
  function dropUnused() { Object.keys(B.mem).forEach((k) => { const v = k.split(":")[0]; if (v !== B.ver && v !== B.cmp) delete B.mem[k]; }); }
  async function loadRegistry() {
    try { B.reg = await getJSON("bible/index.json"); B.regFail = false; }
    catch (e) { B.regFail = true; }
  }

  /* ---------- typing a reference ---------- */
  function parseRef(text) {
    const t = String(text || "").toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
    const m = t.match(/^((?:[123]\s*)?[a-z]+(?:\s+(?:of\s+)?[a-z]+)*)\s*(?:(\d+)(?:\s*[:\s]\s*(\d+))?)?(?:\s*[-\u2013]\s*\d+)?$/);
    if (!m) return null;
    const name = m[1].replace(/\s+/g, ""), ch = m[2] ? +m[2] : 1, v = m[3] ? +m[3] : 0;
    let code = ALIAS[name] || null;
    if (!code) { const hit = BOOKS.find((b) => norm(b[1]).replace(/ /g, "") === name) || BOOKS.find((b) => norm(b[1]).replace(/ /g, "").indexOf(name) === 0 && name.length >= 3); code = hit ? hit[0] : null; }
    if (!code && B.reg) { B.reg.versions.forEach((ver) => { if (!code && ver.names) Object.keys(ver.names).forEach((c) => { if (!code && norm(ver.names[c]).replace(/ /g, "") === name) code = c; }); }); }
    if (!code) return null;
    const i = bookIdx(code);
    return { ci: i, ch: Math.min(Math.max(ch, 1), BOOKS[i][2]), v: v };
  }

  /* ---------- drawing ---------- */
  const SKELETON_NOTE = '<p class="muted">Opening the Bible&hellip;</p>';
  function root() { return state.route === "bible" ? $("#view") : null; }
  function draw(keepScroll) {
    const el = root(); if (!el) return;
    const y = window.scrollY;
    if (!B.reg) { el.innerHTML = head() + (B.regFail ? '<p class="empty">The Bible could not be opened. Check your connection and ' + btn("bb-retry", "try again", "btn-small") + "</p>" : SKELETON_NOTE); return; }
    el.innerHTML = head() + controls() + (B.panel ? findPanel() : "") + (B.find.hits && B.panel ? findResults() : reader()) + selectionBar();
    if (keepScroll) window.scrollTo(0, y);
    else if (B.target && !(B.find.hits && B.panel)) { const n = document.getElementById("bbv" + B.target); if (n) { n.scrollIntoView({ block: "center" }); } else window.scrollTo(0, 0); }
    else window.scrollTo(0, 0);
  }
  function head() {
    const v = verInfo(B.ver);
    return '<div class="page-head"><div><h2 class="page-title">Bible</h2><p class="muted">' + (v ? esc(v.name) + (B.cmp && verInfo(B.cmp) ? " beside " + esc(verInfo(B.cmp).name) : "") : "Read the Scriptures in English, Igbo, Yoruba, Ibibio and Efik.") + "</p></div>" +
      '<div class="head-actions">' + btn("bb-versions", icon("download", 18) + "<span>Versions</span>", "btn-line") + "</div></div>";
  }
  function controls() {
    const vers = B.reg.versions, code = BOOKS[B.ci][0], n = BOOKS[B.ci][2];
    const vopt = (cur, none) => (none ? '<option value="">' + none + "</option>" : "") + vers.filter((x) => !none || x.id !== B.ver).map((x) => '<option value="' + x.id + '"' + (x.id === cur ? " selected" : "") + ">" + esc(x.name) + "</option>").join("");
    const bopt = (b, i) => { const loc = bookName(b[0], B.ver); return '<option value="' + i + '"' + (i === B.ci ? " selected" : "") + ">" + esc(loc) + (loc !== b[1] ? " (" + esc(b[1]) + ")" : "") + "</option>"; };
    let chs = ""; for (let c = 1; c <= n; c++) chs += '<option value="' + c + '"' + (c === B.ch ? " selected" : "") + ">" + c + "</option>";
    return '<section class="bb-controls card" aria-label="Choose what to read"><div class="bb-row"><label class="field bb-grow"><span>Version</span><select data-change="bb-ver" id="bbVer">' + vopt(B.ver) + '</select></label>' +
      '<label class="field bb-grow"><span>Read beside <em>(optional)</em></span><select data-change="bb-cmp">' + vopt(B.cmp, "No second version") + "</select></label></div>" +
      '<div class="bb-row"><label class="field bb-grow2"><span>Book</span><select data-change="bb-book" id="bbBook"><optgroup label="Old Testament">' + BOOKS.slice(0, OT).map((b, i) => bopt(b, i)).join("") + '</optgroup><optgroup label="New Testament">' + BOOKS.slice(OT).map((b, i) => bopt(b, i + OT)).join("") + "</optgroup></select></label>" +
      '<label class="field bb-grow"><span>Chapter</span><select data-change="bb-chap" id="bbChap">' + chs + "</select></label></div>" +
      '<div class="bb-row bb-tools">' + btn("bb-prev", icon("chevronleft", 18) + "<span>Previous</span>", "btn-line btn-small") + btn("bb-next", "<span>Next</span>" + icon("chevron", 18), "btn-line btn-small") +
      '<span class="bb-size" role="group" aria-label="Text size">' + btn("bb-smaller", "A&minus;", "btn-line btn-small", 'aria-label="Smaller text"') + btn("bb-bigger", "A+", "btn-line btn-small", 'aria-label="Larger text"') + "</span>" +
      btn("bb-find", icon("search", 18) + "<span>" + (B.panel ? "Close search" : "Search") + "</span>", "btn-line btn-small", 'aria-expanded="' + B.panel + '"') + "</div></section>";
  }
  function findPanel() {
    const f = B.find;
    return '<section class="card bb-find" aria-label="Search the Bible"><label class="field"><span>Search for words, or type a place like John 3:16</span><div class="bb-find-row"><input type="search" id="bbQ" value="' + esc(f.text) + '" data-search="bb-q" placeholder="e.g. grace, or Psalm 23" autocomplete="off" autocapitalize="off" spellcheck="false">' + btn("bb-go", "Go", "", f.busy ? "disabled" : "") + "</div></label>" +
      '<div class="q-seg" role="radiogroup" aria-label="Where to search"><button type="button" role="radio" aria-checked="' + (f.scope === "book") + '" class="' + (f.scope === "book" ? "is-on" : "") + '" data-act="bb-scope" data-s="book">This book</button><button type="button" role="radio" aria-checked="' + (f.scope === "all") + '" class="' + (f.scope === "all" ? "is-on" : "") + '" data-act="bb-scope" data-s="all">Whole Bible</button></div>' +
      (f.msg ? '<p class="hint" role="status">' + esc(f.msg) + "</p>" : '<p class="hint">Capitals and accents do not matter. Searching the whole Bible opens every book of this version once, which uses data the first time.</p>') + "</section>";
  }
  function findResults() {
    const f = B.find, h = f.hits;
    if (!h.length) return '<p class="empty">Nothing found for &ldquo;' + esc(f.note) + "&rdquo;. Try fewer words.</p>";
    return '<section class="bb-hits"><p class="muted small">' + (h.length >= MAX_HITS ? "Showing the first " + MAX_HITS + " matches." : h.length + (h.length === 1 ? " match" : " matches")) + ' for &ldquo;' + esc(f.note) + '&rdquo; in ' + esc(verInfo(B.ver).short) + '</p><div class="list">' +
      h.map((x, i) => '<button type="button" class="row bb-hit" data-act="bb-hit" data-i="' + i + '"><span class="row-main"><strong>' + esc(bookName(x.code, B.ver)) + " " + x.ch + ":" + x.v + '</strong><span lang="' + (LANG[verInfo(B.ver).lang] || "en") + '">' + esc(x.text) + "</span></span></button>").join("") + "</div></section>";
  }
  function reader() {
    const code = BOOKS[B.ci][0], v = verInfo(B.ver), c = B.chap;
    const title = esc(bookName(code, B.ver)) + " " + B.ch;
    if (!c) return '<article class="bb-read"><h3 class="bb-h">' + title + "</h3>" + (B.err ? '<p class="empty">' + esc(B.err) + "</p>" : '<p class="muted">Opening&hellip;</p>') + "</article>";
    const two = !!(B.cmp && c.second), len = Math.max(c.first.length, two ? c.second.length : 0);
    let h = '<article class="bb-read" style="--bb-size:' + B.size + 'px"><h3 class="bb-h">' + title + ' <span class="tag tag-blue">' + esc(v.short) + "</span>" + (two ? ' <span class="tag">' + esc(verInfo(B.cmp).short) + "</span>" : "") + "</h3>";
    if (B.err) h += '<p class="callout">' + esc(B.err) + "</p>";
    const l1 = LANG[v.lang] || "en", l2 = two ? LANG[verInfo(B.cmp).lang] || "en" : "";
    let shown = 0;
    for (let i = 0; i < len; i++) {
      const a = c.first[i] || "", b = two ? c.second[i] || "" : "";
      if (!a && !b) continue;
      shown++;
      const n = i + 1, on = B.sel.indexOf(n) > -1;
      h += '<div class="bb-v' + (on ? " is-sel" : "") + (B.target === n ? " is-target" : "") + '" id="bbv' + n + '" role="button" tabindex="0" data-act="bb-verse" data-v="' + n + '" aria-pressed="' + on + '">' +
        '<p lang="' + l1 + '"><sup>' + n + "</sup> " + esc(a) + "</p>" + (two ? '<p class="bb-alt" lang="' + l2 + '"><b>' + esc(verInfo(B.cmp).short) + "</b> " + esc(b || "\u2014") + "</p>" : "") + "</div>";
    }
    if (!shown) h += '<p class="empty">This chapter has no text in this version.</p>';
    h += '<div class="bb-end">' + btn("bb-prev", icon("chevronleft", 18) + "<span>Previous</span>", "btn-line") + btn("bb-next", "<span>Next</span>" + icon("chevron", 18), "btn-line") + "</div>";
    h += '<p class="bb-notice">' + esc(v.notice) + "</p>" + (two ? '<p class="bb-notice">' + esc(verInfo(B.cmp).notice) + "</p>" : "") + "</article>";
    return h;
  }
  function selectionBar() {
    if (!B.sel.length) return "";
    return '<div class="bb-sel" role="region" aria-label="Selected verses"><span>' + B.sel.length + (B.sel.length === 1 ? " verse" : " verses") + " selected</span>" + btn("bb-copy", "Copy", "btn-small") + btn("bb-share", "Share", "btn-line btn-small") + btn("bb-clear", "Clear", "btn-quiet btn-small") + "</div>";
  }
  function refreshSel() {
    const el = root(); if (!el) return;
    el.querySelectorAll(".bb-v").forEach((n) => { const on = B.sel.indexOf(+n.dataset.v) > -1; n.classList.toggle("is-sel", on); n.setAttribute("aria-pressed", on ? "true" : "false"); });
    const old = el.querySelector(".bb-sel"); if (old) old.remove();
    const html = selectionBar(); if (html) el.insertAdjacentHTML("beforeend", html);
  }

  /* ---------- opening a chapter ---------- */
  const has = (vid, code) => { const v = verInfo(vid); return !v || !v.books || v.books.indexOf(code) > -1; };
  async function open(keepTarget) {
    const mine = ++B.token, code = BOOKS[B.ci][0];
    if (!keepTarget) B.target = B.target || 0;
    B.err = ""; B.sel = [];
    if (!has(B.ver, code)) { B.chap = null; B.err = verInfo(B.ver).name + " does not have " + bookName(code, B.ver) + ". It has the New Testament only. Pick another book, or another version above."; dropUnused(); save(); draw(); return; }
    const first = loadBook(B.ver, code).then((j) => j, () => null);
    const second = B.cmp && has(B.cmp, code) ? loadBook(B.cmp, code).then((j) => j, () => null) : Promise.resolve(null);
    if (!B.mem[B.ver + ":" + code]) { B.chap = null; draw(); }
    const r = await Promise.all([first, second]);
    if (mine !== B.token) return;
    if (!r[0]) { B.chap = null; B.err = "This book is not on the phone yet and there is no connection. Reconnect and try again, or save the version from Versions."; draw(); return; }
    B.chap = { first: r[0].c[B.ch - 1] || [], second: B.cmp && r[1] ? r[1].c[B.ch - 1] || [] : null };
    if (B.cmp && !r[1]) B.err = has(B.cmp, code) ? "The second version could not be opened right now, so only " + verInfo(B.ver).short + " is shown." : verInfo(B.cmp).name + " does not have this book, so only " + verInfo(B.ver).short + " is shown.";
    dropUnused(); save(); draw();
    B.target = 0;
  }
  function go(t) {
    B.ci = t.ci; B.ch = t.ch; B.target = t.v || 0; B.panel = false; B.find.hits = null; B.sel = [];
    if (state.route === "bible") open(); else { save(); }
  }
  function step(d) {
    let ci = B.ci, ch = B.ch + d;
    if (ch < 1) { if (ci === 0) return; ci--; ch = BOOKS[ci][2]; }
    else if (ch > BOOKS[ci][2]) { if (ci === BOOKS.length - 1) return; ci++; ch = 1; }
    B.target = 0; B.find.hits = null; B.panel = false; B.ci = ci; B.ch = ch; open();
  }

  /* ---------- searching ---------- */
  async function runFind() {
    const f = B.find, q = f.text.trim();
    if (!q || f.busy) return;
    const ref = parseRef(q);
    if (ref && !/^\d+$/.test(q)) { go(ref); return; }
    const terms = norm(q).split(" ").filter(Boolean);
    if (!terms.length) return;
    const codes = (f.scope === "all" ? BOOKS.map((b) => b[0]) : [BOOKS[B.ci][0]]).filter((c) => has(B.ver, c)), hits = [];
    if (!codes.length) { f.msg = verInfo(B.ver).name + " does not have this book."; draw(true); return; }
    f.busy = true; f.hits = null; f.note = q; f.msg = codes.length > 1 ? "Opening the books\u2026" : "Searching\u2026"; draw(true);
    try {
      let done = 0;
      for (let i = 0; i < codes.length && hits.length < MAX_HITS; i += 4) {
        const part = codes.slice(i, i + 4), books = await Promise.all(part.map((c) => loadBook(B.ver, c)));
        books.forEach((bk, k) => bk.c.forEach((chap, ci) => chap.forEach((text, vi) => {
          if (hits.length >= MAX_HITS || !text) return;
          const n = norm(text); if (terms.every((w) => n.indexOf(w) > -1)) hits.push({ code: part[k], ch: ci + 1, v: vi + 1, text: text });
        })));
        done += part.length;
        if (codes.length > 1) { f.msg = "Searching\u2026 " + done + " of " + codes.length + " books"; draw(true); await sleep(0); }
      }
      f.msg = ""; f.hits = hits;
    } catch (e) { f.msg = "The search stopped because a book could not be opened. Check your connection and try again."; f.hits = null; }
    f.busy = false; draw(true);
  }

  /* ---------- copying and sharing ---------- */
  function selectionText() {
    const vs = B.sel.slice().sort((a, b) => a - b), v = verInfo(B.ver), c = B.chap;
    const parts = []; vs.forEach((n) => { const last = parts[parts.length - 1]; if (last && last[1] === n - 1) last[1] = n; else parts.push([n, n]); });
    const range = parts.map((p) => (p[0] === p[1] ? p[0] : p[0] + "\u2013" + p[1])).join(", ");
    return bookName(BOOKS[B.ci][0], B.ver) + " " + B.ch + ":" + range + " (" + v.short + ")\n" + vs.map((n) => c.first[n - 1] || "").filter(Boolean).join(" ") + "\n\n" + App.CONFIG.APP_NAME;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall back */ }
    try { const t = document.createElement("textarea"); t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok; } catch (e) { return false; }
  }

  /* ---------- versions and saving for offline ---------- */
  function savedLabel(id) { return B.saved[id] ? "Saved on this phone" : "Not saved for offline"; }
  function versionsHTML() {
    const admin = App.isAdmin();
    return App.sheetHead("Bible versions") + '<div class="sheet-pad"><p class="muted small">A chapter you have opened stays available without signal. To read a whole version offline, save it here. Each one is about 1 to 1.5 MB to download.</p><div class="stack top-gap">' +
      B.reg.versions.map((v) => { const d = B.dl[v.id], busy = d && d.busy;
        return '<section class="card bb-ver"><div class="sec-head"><strong>' + esc(v.name) + '</strong><span class="tag">' + esc(v.lang) + '</span></div><p class="muted small">' + esc(v.notice) + "</p>" +
          '<p class="small" id="bbdl-' + v.id + '" role="status">' + (busy ? "Saving&hellip; " + d.done + " of " + d.total + " books" : d && d.err ? esc(d.err) : savedLabel(v.id)) + "</p>" +
          '<div class="q-flex">' + (B.saved[v.id] ? btn("bb-unsave", "Remove saved copy", "btn-line btn-small", 'data-id="' + v.id + '"' + (busy ? " disabled" : "")) : btn("bb-save", icon("download", 16) + "<span>Save for offline (" + mb(v.gzip || v.bytes) + ")</span>", "btn-small", 'data-id="' + v.id + '"' + (busy ? " disabled" : ""))) +
          (v.link ? '<a class="btn btn-line btn-small" href="' + esc(v.link) + '" target="_blank" rel="noopener noreferrer">About this Bible</a>' : "") + "</div></section>"; }).join("") + "</div>" +
      (admin && B.reg.planned && B.reg.planned.length ? '<h3 class="sec top-gap">Not added yet</h3><p class="muted small">Only admins see this list. These need permission or a text file before they can be added.</p><ul class="plain bb-planned">' + B.reg.planned.map((p) => "<li><strong>" + esc(p.name) + ".</strong> " + esc(p.why) + "</li>").join("") + "</ul>" : "") + "</div>";
  }
  function refreshSheet() { if (App.sheet.isOpen() && $("#sheetBody .bb-ver")) { const y = $(".sheet").scrollTop; $("#sheetBody").innerHTML = versionsHTML(); $(".sheet").scrollTop = y; } }
  async function checkSaved() {
    if (!("caches" in window)) return;
    let changed = false;
    for (const id of Object.keys(B.saved)) {
      let ok = false; try { ok = !!(await caches.match(bookUrl(id, has(id, "GEN") ? "GEN" : "MAT"))) && !!(await caches.match(bookUrl(id, "REV"))); } catch (e) { ok = false; }
      if (!ok) { delete B.saved[id]; changed = true; }
    }
    if (changed) { store.setJSON(SAVED, B.saved); refreshSheet(); }
  }
  async function saveVersion(id) {
    if (!("caches" in window)) { App.toast("This phone cannot save the Bible for offline use.", { error: true }); return; }
    const d = B.dl[id] = { busy: true, done: 0, total: BOOKS.filter((b) => has(id, b[0])).length, err: "" }; refreshSheet();
    try {
      const cache = await caches.open(CACHE), queue = BOOKS.map((b) => b[0]).filter((c) => has(id, c));
      const worker = async () => { while (queue.length) { const code = queue.shift(), u = bookUrl(id, code); if (!(await cache.match(u))) { const r = await fetch(u, { cache: "no-cache" }); if (!r.ok) throw new Error("bad reply"); await cache.put(u, r); } d.done++; refreshSheet(); } };
      await Promise.all([worker(), worker(), worker(), worker()]);
      B.saved[id] = Date.now(); store.setJSON(SAVED, B.saved); d.busy = false; refreshSheet(); App.toast(verInfo(id).short + " is saved on this phone.");
    } catch (e) { d.busy = false; d.err = "It stopped before the end. Check your connection and tap Save again. What finished is kept."; refreshSheet(); }
  }
  async function unsaveVersion(id) {
    try { const cache = await caches.open(CACHE); await Promise.all(BOOKS.map((b) => cache.delete(bookUrl(id, b[0])))); } catch (e) { /* nothing saved */ }
    delete B.saved[id]; store.setJSON(SAVED, B.saved); refreshSheet(); App.toast("Removed. You can still read it with a connection.");
  }

  /* ---------- the view ---------- */
  V.bible = {
    title: "Bible",
    async render() {
      if (!B.started) {
        B.started = true;
        const s = store.getJSON(KEY, null);
        if (s) { B.ver = s.ver || B.ver; B.cmp = s.cmp || ""; B.ci = Number.isInteger(s.ci) && s.ci >= 0 && s.ci < BOOKS.length ? s.ci : B.ci; B.ch = s.ch || B.ch; B.size = s.size || B.size; }
      }
      draw();
      if (!B.reg) await loadRegistry();
      if (!B.reg) { draw(); return; }
      if (!verInfo(B.ver)) B.ver = B.reg.versions[0].id;
      if (B.cmp && (!verInfo(B.cmp) || B.cmp === B.ver)) B.cmp = "";
      B.ch = Math.min(Math.max(B.ch, 1), BOOKS[B.ci][2]);
      open();
      checkSaved();
    }
  };
  App.bible = {
    // Used by other pages (the quiz review) to open a chapter, for example App.bible.open("Genesis 6:14")
    open(text) { const t = parseRef(text); if (!t) { App.go("bible"); return; } B.target = t.v || 0; B.ci = t.ci; B.ch = t.ch; B.panel = false; B.find.hits = null; save(); if (state.route === "bible") open(); else App.go("bible"); },
    parseRef: parseRef
  };

  /* ---------- actions ---------- */
  const A = App.actions, C = App.changes, S = App.searches;
  A["bb-retry"] = async () => { B.regFail = false; draw(); await loadRegistry(); V.bible.render(); };
  A["bb-prev"] = () => step(-1);
  A["bb-next"] = () => step(1);
  A["bb-smaller"] = () => { B.size = Math.max(14, B.size - 2); save(); const n = document.querySelector(".bb-read"); if (n) n.style.setProperty("--bb-size", B.size + "px"); };
  A["bb-bigger"] = () => { B.size = Math.min(32, B.size + 2); save(); const n = document.querySelector(".bb-read"); if (n) n.style.setProperty("--bb-size", B.size + "px"); };
  A["bb-find"] = () => { B.panel = !B.panel; draw(true); if (B.panel) setTimeout(() => { const i = document.getElementById("bbQ"); if (i) i.focus(); }, 0); };
  A["bb-scope"] = (el) => { B.find.scope = el.dataset.s; B.find.hits = null; B.find.msg = ""; draw(true); };
  A["bb-go"] = () => runFind();
  A["bb-hit"] = (el) => { const h = B.find.hits[+el.dataset.i]; if (h) go({ ci: bookIdx(h.code), ch: h.ch, v: h.v }); };
  A["bb-verse"] = (el) => { const n = +el.dataset.v, i = B.sel.indexOf(n); if (i > -1) B.sel.splice(i, 1); else B.sel.push(n); refreshSel(); };
  A["bb-clear"] = () => { B.sel = []; refreshSel(); };
  A["bb-copy"] = async () => { if (!B.chap) return; App.toast((await copyText(selectionText())) ? "Copied." : "Could not copy on this phone.", { error: false }); };
  A["bb-share"] = async () => {
    if (!B.chap) return; const text = selectionText();
    if (navigator.share) { try { await navigator.share({ text: text }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    App.toast((await copyText(text)) ? "Copied. Paste it where you want to share it." : "Could not share from this phone.", { error: false });
  };
  A["bb-versions"] = () => { if (B.reg) { App.sheet.show(versionsHTML()); checkSaved(); } };
  A["bb-save"] = (el) => saveVersion(el.dataset.id);
  A["bb-unsave"] = (el) => unsaveVersion(el.dataset.id);
  A["bible-open"] = (el) => App.bible.open(el.dataset.ref);
  C["bb-ver"] = (t) => { B.ver = t.value; if (B.cmp === B.ver) B.cmp = ""; B.find.hits = null; B.target = 0; open(); };
  C["bb-cmp"] = (t) => { B.cmp = t.value; B.target = 0; open(); };
  C["bb-book"] = (t) => { B.ci = +t.value; B.ch = 1; B.target = 0; B.find.hits = null; open(); };
  C["bb-chap"] = (t) => { B.ch = +t.value; B.target = 0; B.find.hits = null; open(); };
  S["bb-q"] = (v) => { B.find.text = v; };
  document.addEventListener("keydown", (e) => {
    if (state.route !== "bible") return;
    const t = e.target;
    if (e.key === "Enter" && t && t.id === "bbQ") { e.preventDefault(); runFind(); return; }
    if ((e.key === "Enter" || e.key === " ") && t && t.classList && t.classList.contains("bb-v")) { e.preventDefault(); t.click(); return; }
    const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    if (typing || e.ctrlKey || e.metaKey || e.altKey || App.sheet.isOpen()) return;
    if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1);
  });
})(window.App);
