"use strict";
/* Bible Quiz. Any member can take a personal quiz or join a live round; admins are the Quiz Master.
   Questions are written and checked on the church server (Gemini), and answers stay on the server until a
   contestant has submitted theirs. The screen is only redrawn when something changed, and typed text, scroll
   position and focus are kept, so nothing clears while you are working. */
(function (App) {
  const { $, esc, icon, state } = App;
  const V = App.views;
  const BOOKS = [
  ['Genesis',50],['Exodus',40],['Leviticus',27],['Numbers',36],['Deuteronomy',34],
  ['Joshua',24],['Judges',21],['Ruth',4],['1 Samuel',31],['2 Samuel',24],
  ['1 Kings',22],['2 Kings',25],['1 Chronicles',29],['2 Chronicles',36],['Ezra',10],
  ['Nehemiah',13],['Esther',10],['Job',42],['Psalms',150],['Proverbs',31],
  ['Ecclesiastes',12],['Song of Solomon',8],['Isaiah',66],['Jeremiah',52],['Lamentations',5],
  ['Ezekiel',48],['Daniel',12],['Hosea',14],['Joel',3],['Amos',9],
  ['Obadiah',1],['Jonah',4],['Micah',7],['Nahum',3],['Habakkuk',3],
  ['Zephaniah',3],['Haggai',2],['Zechariah',14],['Malachi',4],
  ['Matthew',28],['Mark',16],['Luke',24],['John',21],['Acts',28],
  ['Romans',16],['1 Corinthians',16],['2 Corinthians',13],['Galatians',6],['Ephesians',6],
  ['Philippians',4],['Colossians',4],['1 Thessalonians',5],['2 Thessalonians',3],['1 Timothy',6],
  ['2 Timothy',4],['Titus',3],['Philemon',1],['Hebrews',13],['James',5],
  ['1 Peter',5],['2 Peter',3],['1 John',5],['2 John',1],['3 John',1],
  ['Jude',1],['Revelation',22]
];
  const OT = 39, MAX_GROUP_CH = 12, MAX_SOLO_CH = 8, SOLO_PRESETS = [0, 5, 10, 15, 30], ROUND_PRESETS = [0, 5, 10, 15, 20, 30, 45, 60];
  const Q = {
    screen: "home", code: null, meta: null, uids: {}, mon: null, results: null, history: null,
    open: null, soloList: null, solo: null, soloSetup: { passages: [], count: 10, busy: false, msg: "" },
    play: null, sel: 0, pending: false, revealed: false, poll: null, polling: false, sig: null,
    busy: false, prog: null, pools: {}, livePools: {}, poolFetch: false, genError: null, saving: Promise.resolve(),
    pk: {}, drafts: {}, errs: {}, ui: {}, last: "", lastScreen: "", resumed: false, stats: null
  };

  /* ---------- helpers ---------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rid = (n) => { const c = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)]; return s; };
  const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  const newId = () => "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const normQ = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const hashStr = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  const bookCode = (n) => n.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 12);
  const chapterCount = (book) => { const b = BOOKS.find((x) => x[0] === book); return b ? b[1] : 0; };
  const passageStr = (p) => (p.start === p.end ? p.book + " " + p.start : p.book + " " + p.start + "\u2013" + p.end);
  const passagesStr = (l) => l.map(passageStr).join("; ");
  const chCount = (l) => l.reduce((s, p) => s + (p.end - p.start + 1), 0);
  const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
  const letter = (i) => String.fromCharCode(65 + i);
  const group = (gid) => (Q.meta ? Q.meta.groups.find((g) => g.id === gid) : null);
  const who = () => (state.user && state.user.name) || "";
  /* the stopwatch: counts only while the page is open and in front of you */
  const fmtClock = (ms) => { const s = Math.max(0, Math.round((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(r).padStart(2, "0"); };
  const fmtSpan = (ms) => { const s = Math.max(0, Math.round((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return (h ? h + " h " : "") + (h || m ? m + " min " : "") + r + " s"; };
  const clock = { ms: 0, at: 0, on: false, paused: false };
  const elapsed = () => clock.ms + (clock.on ? Date.now() - clock.at : 0);
  const clockStart = (ms) => { clock.ms = ms || 0; clock.at = Date.now(); clock.on = true; clock.paused = false; };
  const clockSync = (ms) => { clock.ms = ms; clock.at = Date.now(); };
  const clockStop = () => { if (clock.on) clock.ms = elapsed(); clock.on = false; clock.paused = false; };
  /* the countdown: the server decides when time is up, this only shows it */
  const cd = { deadline: 0, skew: 0, warned: false, busy: false };
  const setDeadline = (deadline, now) => { deadline = deadline || 0; if (deadline !== cd.deadline) cd.warned = false; cd.deadline = deadline; cd.skew = now ? now - Date.now() : 0; };
  const remaining = () => (cd.deadline ? cd.deadline - (Date.now() + cd.skew) : 0);
  setInterval(() => {
    if (state.route !== "quiz") return;
    const n = document.getElementById("qClock"); if (n) n.textContent = fmtClock(elapsed());
    if (!cd.deadline) return;
    const left = remaining(), c = document.getElementById("qCountdown");
    if (c) { c.textContent = fmtClock(Math.max(0, left)); c.parentNode.classList.toggle("is-low", left <= 60000); }
    if (left <= 60000 && left > 0 && !cd.warned) { cd.warned = true; App.toast("1 minute left"); }
    if (left <= 0 && !cd.busy) { cd.busy = true; timeUp().then(() => setTimeout(() => { cd.busy = false; }, 2500)); }
  }, 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { if (clock.on) { clock.ms = elapsed(); clock.on = false; clock.paused = true; } }
    else if (clock.paused) { clock.paused = false; clock.at = Date.now(); clock.on = true; }
  });

  /* ---------- server calls ---------- */
  const api = (action, payload, opts) => App.api(action, payload, opts);
  const kget = async (key) => (await api("quizGet", { key: key })).data;
  const kset = (key, value) => api("quizSave", { key: key, value: value });
  const fail = (e) => App.toast(e && e.network ? "No connection. Check your signal and try again." : (e && e.message) || "That didn't work. Try again.", { error: true });
  const saveMeta = () => (Q.saving = Q.saving.then(() => kset("sq:meta:" + Q.code, Q.meta)).catch(fail));
  let saveTimer = null;
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveMeta, 700); };
  async function indexUpdate(code, status, add) {
    const idx = (await kget("sq:sessionIndex")) || { sessions: [] };
    if (add) { idx.sessions = idx.sessions.filter((s) => s.code !== code); idx.sessions.unshift({ code: code, createdAt: Date.now(), status: status }); idx.sessions = idx.sessions.slice(0, 100); }
    else { const e = idx.sessions.find((s) => s.code === code); if (!e) return; e.status = status; }
    await kset("sq:sessionIndex", idx);
  }

  /* ---------- remembering where you were (a reload or a sleeping phone must not lose your place) ---------- */
  const RKEY = "coc.quiz.resume";
  const saveResume = (o) => { try { localStorage.setItem(RKEY, JSON.stringify(Object.assign({ who: who() }, o))); } catch (e) { /* storage off */ } };
  const clearResume = () => { try { localStorage.removeItem(RKEY); } catch (e) { /* storage off */ } };
  const readResume = () => { try { const r = JSON.parse(localStorage.getItem(RKEY) || "null"); return r && r.who === who() ? r : null; } catch (e) { return null; } };

  /* ---------- drawing that keeps your place ---------- */
  // A screen is never redrawn while a finger is on it. A redraw in the middle of a tap swaps the button
  // for a new copy, and the tap is lost, which felt like having to press an answer several times.
  let fingerDown = false, redrawLater = false;
  const touchEnd = () => { if (!fingerDown) return; fingerDown = false; if (redrawLater) { redrawLater = false; setTimeout(() => draw(), 0); } };
  document.addEventListener("pointerdown", () => { fingerDown = true; setTimeout(touchEnd, 4000); }, true);   // the timer is a safety net if the release is never seen
  ["pointerup", "pointercancel", "touchend", "touchcancel", "click"].forEach((ev) => document.addEventListener(ev, () => setTimeout(touchEnd, 0), true));
  function draw(force) {
    if (state.route !== "quiz") return;
    const el = $("#view");
    if (!el) return;
    if (fingerDown && !force) { redrawLater = true; return; }
    const inner = (SCREENS[Q.screen] || SCREENS.home)();
    const changed = Q.screen !== Q.lastScreen;
    if (!force && !changed && inner === Q.last) return;
    const root = document.scrollingElement || document.documentElement;
    const y = root.scrollTop, ae = document.activeElement;
    const fid = ae && ae.id && el.contains(ae) ? ae.id : null;
    const sel = fid && typeof ae.selectionStart === "number" ? [ae.selectionStart, ae.selectionEnd] : null;
    const inner2 = {};
    el.querySelectorAll("[data-keep]").forEach((n) => { inner2[n.dataset.keep] = n.scrollTop; });
    el.innerHTML = '<div class="q-screen' + (changed ? " q-new" : "") + '">' + inner + "</div>";
    Q.last = inner; Q.lastScreen = Q.screen;
    el.querySelectorAll("[data-keep]").forEach((n) => { if (inner2[n.dataset.keep] != null) n.scrollTop = inner2[n.dataset.keep]; });
    if (changed) {
      root.scrollTop = 0;
      const h = el.querySelector(".page-title"); if (h) h.focus({ preventScroll: true });
    } else {
      root.scrollTop = y;
      if (fid) { const n = document.getElementById(fid); if (n) { n.focus({ preventScroll: true }); if (sel && n.setSelectionRange) { try { n.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text field */ } } } }
    }
  }
  const focusId = (id) => setTimeout(() => { const n = document.getElementById(id); if (n) n.focus(); }, 0);
  const goto = (screen) => { Q.screen = screen; Q.sig = null; draw(); };

  /* ---------- polling that never fights the screen ---------- */
  function stopPoll() { if (Q.poll) { clearInterval(Q.poll); Q.poll = null; } }
  function startPoll(fn, ms) {
    stopPoll();
    Q.poll = setInterval(async () => {
      if (state.route !== "quiz") { stopPoll(); return; }
      if (document.hidden || Q.polling) return;
      Q.polling = true;
      try { await fn(); } catch (e) { /* a dropped connection: try again next time */ } finally { Q.polling = false; }
    }, ms);
  }

  /* ---------- small building blocks ---------- */
  const btn = (act, label, cls, attrs) => '<button type="button" class="btn ' + (cls || "") + '" data-act="' + act + '" ' + (attrs || "") + ">" + label + "</button>";
  const head = (title, sub, actions) => '<div class="page-head"><div><h2 class="page-title" tabindex="-1">' + title + "</h2>" + (sub ? '<p class="muted">' + sub + "</p>" : "") + "</div>" + (actions ? '<div class="head-actions">' + actions + "</div>" : "") + "</div>";
  const back = (act, label) => btn(act, icon("chevronleft", 18) + "<span>" + (label || "Back") + "</span>", "btn-line");
  const codeTag = () => '<span class="tag tag-blue q-code">' + esc(Q.code) + "</span>";
  const bar = (pct, label) => '<div class="q-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="' + esc(label || "Progress") + '"><span style="width:' + pct + '%"></span></div>';
  const note = (h) => '<p class="q-note">' + h + "</p>";

  /* ---------- Bible passage picker: choose a book, then tap chapters ---------- */
  const pk = (key) => Q.pk[key] || (Q.pk[key] = { book: "Genesis", start: 0, end: 0 });
  function pickerHTML(key, maxCh) {
    const st = pk(key), max = chapterCount(st.book), id = "pk" + key.replace(/[^a-z0-9]/gi, "");
    const opt = (b) => "<option" + (b[0] === st.book ? " selected" : "") + ">" + esc(b[0]) + "</option>";
    let chips = "";
    for (let n = 1; n <= max; n++) {
      const on = st.start && n >= st.start && n <= st.end;
      chips += '<button type="button" class="q-chap' + (on ? " is-on" : "") + '" data-act="q-pk-chap" data-pk="' + key + '" data-n="' + n + '" aria-pressed="' + (on ? "true" : "false") + '" aria-label="Chapter ' + n + '">' + n + "</button>";
    }
    const count = st.start ? st.end - st.start + 1 : 0;
    return '<div class="q-picker"><label class="field"><span>Book</span><select id="' + id + '" data-change="q-pk-book" data-pk="' + key + '"><optgroup label="Old Testament">' + BOOKS.slice(0, OT).map(opt).join("") + '</optgroup><optgroup label="New Testament">' + BOOKS.slice(OT).map(opt).join("") + "</optgroup></select></label>" +
      '<div><span class="label-s">Chapters <em>(tap one, or tap two for a range)</em></span><div class="q-chaps" data-keep="' + id + 'c">' + chips + "</div></div>" +
      '<p class="q-sel" aria-live="polite">' + (st.start ? "<strong>" + esc(passageStr({ book: st.book, start: st.start, end: st.end })) + "</strong> &middot; " + plural(count, "chapter") : "No chapter picked yet") + "</p>" +
      (Q.errs[key] ? '<p class="form-error" role="alert">' + esc(Q.errs[key]) + "</p>" : "") +
      '<div class="q-flex">' + btn("q-pk-add", icon("plus", 18) + "<span>Add this passage</span>", "", 'data-pk="' + key + '"' + (st.start ? "" : " disabled")) +
      (max <= maxCh ? btn("q-pk-whole", "Whole book", "btn-line", 'data-pk="' + key + '"') : "") +
      (st.start ? btn("q-pk-clear", "Clear", "btn-line", 'data-pk="' + key + '"') : "") + "</div></div>";
  }
  function pickerAdd(key) {
    const st = pk(key);
    if (!st.start) return null;
    const p = { book: st.book, start: st.start, end: st.end };
    const target = key === "solo" ? Q.soloSetup.passages : (group(key.slice(2)) || { passages: [] }).passages;
    const maxCh = key === "solo" ? MAX_SOLO_CH : MAX_GROUP_CH;
    Q.errs[key] = "";
    if (target.some((x) => x.book === p.book && x.start === p.start && x.end === p.end)) Q.errs[key] = passageStr(p) + " is already in the list.";
    else if (key === "solo" && target.length >= 3) Q.errs[key] = "A personal quiz can have up to 3 passages.";
    else if (chCount(target) + (p.end - p.start + 1) > maxCh) Q.errs[key] = "That is too many chapters. " + (key === "solo" ? "A personal quiz" : "A group") + " can cover up to " + maxCh + " chapters in all.";
    if (Q.errs[key]) return null;
    target.push(p); st.start = st.end = 0;
    return p;
  }

  /* ---------- the question screen (personal quiz, live round, and the quiz master's console) ---------- */
  function soloCtx() {
    const s = Q.solo;
    return { kind: "solo", items: s.questions.map((q, i) => ({ num: i + 1, q: q, r: s.results[q.id] || null })) };
  }
  function playCtx(admin) {
    const p = Q.play;
    const items = p && p.pool && p.pool.status === "ready" ? p.user.board.map((b) => ({ num: b.number, q: findQ(b.qId), r: p.user.results[b.qId] || null })).filter((x) => x.q) : [];
    return { kind: admin ? "console" : "play", items: items };
  }
  const findQ = (id) => (Q.play && Q.play.pool ? Q.play.pool.questions.find((q) => q.id === id) : null);
  const firstOpen = (items) => Math.max(0, items.findIndex((x) => !x.r));
  const currentCtx = () => (Q.screen === "solo-play" && Q.solo ? soloCtx() : Q.screen === "play" && Q.play ? playCtx(false) : Q.screen === "live" && Q.play ? playCtx(true) : null);

  function questionHTML(ctx) {
    const items = ctx.items, n = items.length;
    if (!n) return '<p class="q-note">The questions are not ready yet. This page checks again by itself.</p>';
    Q.sel = Math.min(Math.max(Q.sel, 0), n - 1);
    const i = Q.sel, it = items[i], q = it.q, r = it.r, admin = ctx.kind === "console", mcq = Array.isArray(q.options);
    const answered = items.filter((x) => x.r).length, allDone = answered === n, last = i === n - 1;
    const busy = Q.pending !== false;
    let h = '<div class="q-prog"><div class="q-prog-top"><strong>Question ' + (i + 1) + " of " + n + "</strong><span>" + answered + " answered" + (ctx.kind !== "console" ? ' &middot; Time <b class="q-clock" id="qClock" role="timer" aria-label="Time spent">' + fmtClock(elapsed()) + "</b>" : "") + (cd.deadline && ctx.kind !== "console" ? ' &middot; <span class="q-countdown' + (remaining() <= 60000 ? " is-low" : "") + '">&#9203; <b id="qCountdown" aria-label="Time left">' + fmtClock(Math.max(0, remaining())) + "</b> left</span>" : "") + "</span></div>" + bar(Math.round((answered / n) * 100), "Questions answered") + "</div>";
    h += '<section class="q-qcard" aria-labelledby="qText"><p class="q-ref">' + esc(q.ref || q.src || "") + '</p><p class="q-text" id="qText">' + esc(q.q) + "</p>" +
      btn("q-speak", "Listen", "btn-line btn-small", 'data-text="' + esc(q.q) + '" aria-label="Read the question aloud"');
    if (admin) {
      if (mcq) h += '<div class="q-opts">' + q.options.map((o, k) => '<div class="q-ans is-static' + (k === q.correctIndex ? " is-right" : "") + '"><span class="q-key">' + letter(k) + "</span><span>" + esc(o) + (k === q.correctIndex ? " &#10003; right answer" : "") + "</span></div>").join("") + "</div>";
      else h += btn("q-reveal", Q.revealed ? "Hide the answer" : "Show the answer", "btn-line btn-small") + (Q.revealed ? '<div class="q-fb is-good"><strong>Answer:</strong> ' + esc(q.a) + "</div>" : "");
      if (r && r.typedAnswer != null) h += '<div class="q-fb ' + (r.verdict === "pending" ? "is-wait" : "") + '"><strong>They typed:</strong> &ldquo;' + esc(r.typedAnswer || "") + "&rdquo;" + (r.verdict === "pending" ? "<br>Unsure, so it is waiting for you." : "") + "</div>";
      h += '<div class="q-verdicts" role="group" aria-label="Mark this answer">' + ["correct", "incorrect", "skip"].map((v) => btn("q-mark", v === "correct" ? "Right" : v === "incorrect" ? "Wrong" : "Skip", v === "correct" ? "" : v === "incorrect" ? "btn-danger" : "btn-line", 'data-verdict="' + v + '" data-qid="' + q.id + '" data-num="' + it.num + '"')).join("") + "</div>" +
        (r && r.verdict !== "pending" ? '<p class="q-fb is-wait" role="status">Marked: <strong>' + esc(r.verdict === "correct" ? "right" : r.verdict === "incorrect" ? "wrong" : "skipped") + "</strong>" + (r.auto ? " automatically. Tap another button to change it." : "") + "</p>" : "");
    } else if (!r && ctx.kind === "play" && Q.play && Q.play.status === "ended") {
      h += '<p class="q-fb is-wait" role="status">The round ended before this question was answered.</p>';
    } else if (!r) {
      if (mcq) h += '<div class="q-opts" role="group" aria-label="Choose an answer">' + q.options.map((o, k) => '<button type="button" class="q-ans" data-act="q-ans" data-i="' + k + '"' + (busy ? " disabled" : "") + '><span class="q-key">' + letter(k) + "</span><span>" + esc(o) + (Q.pending === k ? " &middot; checking&hellip;" : "") + "</span></button>").join("") + "</div>" + '<p class="hint q-keys">Tip: press A, B, C or D on a keyboard.</p>';
      else h += '<label class="field"><span>Your answer</span><textarea id="qTyped" rows="3" maxlength="300" data-search="q-draft">' + esc((Q.play && Q.play.draft) || "") + "</textarea></label>" + btn("q-subj", "Submit answer", "", 'data-qid="' + q.id + '" data-num="' + it.num + '"' + (busy ? " disabled" : ""));
    } else if (r.verdict === "pending") {
      h += '<div class="q-fb is-wait" role="status"><strong>Your answer:</strong> &ldquo;' + esc(r.typedAnswer || "") + "&rdquo;<br>Waiting for the quiz master to mark it.</div>";
    } else {
      if (mcq) h += '<div class="q-opts">' + q.options.map((o, k) => '<div class="q-ans is-static' + (k === q.correctIndex ? " is-right" : "") + (k === r.selectedIndex && k !== q.correctIndex ? " is-wrong" : "") + '"><span class="q-key">' + letter(k) + "</span><span>" + esc(o) + (k === q.correctIndex ? " &#10003;" : "") + (k === r.selectedIndex && k !== q.correctIndex ? " &#10007; your pick" : "") + "</span></div>").join("") + "</div>";
      else h += '<div class="q-fb is-good"><strong>Answer:</strong> ' + esc(q.a) + (r.typedAnswer != null ? "<br><strong>You wrote:</strong> " + esc(r.typedAnswer) : "") + "</div>";
      h += '<p class="q-fb ' + (r.verdict === "correct" ? "is-good" : r.verdict === "incorrect" ? "is-bad" : "is-wait") + '" role="status">' + (r.verdict === "correct" ? "&#10003; Correct. Well done." + (r.autoWhy === "close" ? " Your spelling was a little off, but it counts." : "") : r.verdict === "incorrect" ? "&#10007; Not this time" + (mcq ? ". The answer is " + letter(q.correctIndex) + "." : "." + (r.auto ? " If you think your answer should count, tell the quiz master." : "")) : "Skipped") + "</p>";
    }
    h += "</section>";
    const nextBtn = ctx.kind === "solo" && last
      ? (allDone ? btn("q-solo-finish", "See my grade", "") : btn("q-next", "Next" + icon("chevron", 18), "btn-line", "disabled"))
      : btn("q-next", "Next" + icon("chevron", 18), r && !last ? "" : "btn-line", last ? "disabled" : "");
    h += '<div class="q-nav">' + btn("q-prev", icon("chevronleft", 18) + "<span>Previous</span>", "btn-line", i === 0 ? "disabled" : "") + nextBtn + "</div>";
    if (ctx.kind === "solo" && last && !allDone) h += note(plural(n - answered, "question") + " still unanswered. Open &ldquo;All questions&rdquo; to jump back to them.");
    h += btn("q-toggle", (Q.ui.jump ? "Hide" : "All questions") + (Q.ui.jump ? "" : " (" + n + ")"), "btn-line btn-small", 'data-key="jump" aria-expanded="' + (Q.ui.jump ? "true" : "false") + '"');
    if (Q.ui.jump) h += '<div class="q-nums">' + items.map((x, k) => '<button type="button" class="q-num' + (k === i ? " is-on" : "") + '" ' + (x.r ? 'data-done="' + x.r.verdict + '" ' : "") + 'data-act="q-goto" data-i="' + k + '" aria-label="Question ' + (k + 1) + (x.r ? ", answered" : ", not answered") + '"' + (k === i ? ' aria-current="true"' : "") + ">" + (k + 1) + "</button>").join("") + "</div>";
    return h;
  }
  function nav(d) {
    const ctx = currentCtx(); if (!ctx || !ctx.items.length) return;
    Q.sel = Math.min(Math.max(Q.sel + d, 0), ctx.items.length - 1); Q.revealed = false;
    if (Q.play) Q.play.draft = "";
    draw();
    const p = document.querySelector(".q-prog"); if (p && p.scrollIntoView) p.scrollIntoView({ block: "nearest" });
  }

  /* ---------- screens ---------- */
  function homeHTML() {
    const admin = App.isAdmin();
    let h = head("Bible Quiz", "Test what you know about the Scriptures, on your own or in a round with others.");
    const unfinished = (Q.soloList || []).filter((s) => s.status === "active")[0];
    h += '<section class="q-hero"><div><h3>Practise on your own</h3><p>Pick any passage, answer at your own pace, and see your grade at the end.</p></div><div class="q-flex">' +
      (unfinished ? btn("q-solo-open", "Continue " + esc(unfinished.label) + " (" + unfinished.answered + "/" + unfinished.total + ")", "btn-line", 'data-id="' + unfinished.id + '"') : "") +
      btn("q-solo-new", "Start a personal quiz", "q-cta") + "</div></section>";
    h += '<div class="sec-head"><h3 class="sec">Live rounds</h3>' + btn("q-refresh", icon("refresh", 16) + "<span>Refresh</span>", "btn-line btn-small") + "</div>";
    if (Q.open === null) h += '<p class="muted">Looking for open rounds&hellip;</p>';
    else if (!Q.open.length) h += '<p class="empty">No round is open right now. When the quiz master opens one, it shows up here.</p>';
    else h += '<div class="stack">' + Q.open.map((s) => '<section class="card"><div class="sec-head"><strong>Round</strong>' + '<span class="tag tag-blue q-code">' + esc(s.code) + "</span></div>" +
      s.groups.map((g) => '<div class="q-block"><p class="muted small">' + esc(g.name) + " &middot; " + esc(passagesStr(g.passages)) + '</p><p class="label-s">Tap your name to join</p><div class="q-flex">' +
        g.names.map((n) => btn("q-pick", esc(n), "btn-line", 'data-code="' + esc(s.code) + '" data-gid="' + esc(g.id) + '" data-name="' + esc(n) + '"')).join("") + "</div></div>").join("") +
      (admin ? '<div class="q-block">' + btn("q-resume", "Run this round", "btn-small", 'data-code="' + esc(s.code) + '"') + "</div>" : "") + "</section>").join("") + "</div>";
    const done = (Q.soloList || []).filter((s) => s.status === "done").slice(0, 5);
    if (done.length) h += '<h3 class="sec">My recent quizzes</h3><div class="list">' + done.map((s) => '<button type="button" class="row" data-act="q-solo-open" data-id="' + s.id + '"><span class="row-main"><strong>' + esc(s.label) + '</strong><span class="muted small">' + esc(new Date(s.createdAt).toLocaleDateString()) + " &middot; " + s.correct + " of " + s.total + ' right' + (s.timeMs ? " &middot; " + fmtClock(s.timeMs) : "") + (s.timedOut ? " &middot; time ran out" : "") + '</span></span><span class="tag ' + (s.correct / s.total >= 0.6 ? "tag-blue" : "") + '">' + Math.round((s.correct / s.total) * 100) + "%</span></button>").join("") + "</div>";
    if (Q.stats) h += '<section class="card q-poolcard"><div class="sec-head"><strong>Question pool</strong>' + btn("q-pool", "See what is saved", "btn-line btn-small") + '</div><p class="muted small">' + plural(Q.stats.total, "question") + " saved for " + plural(Q.stats.chapters, "chapter") + '. Every account shares them, so a chapter already here starts instantly and is never written again.</p></section>';
    if (admin) h += '<h3 class="sec">Quiz master</h3><div class="q-flex">' + btn("q-new", icon("plus", 18) + "<span>New round</span>") + btn("q-history", "<span>Past rounds</span>", "btn-line") + "</div>";
    return h;
  }
  function soloSetupHTML() {
    const s = Q.soloSetup, ps = s.passages, total = chCount(ps);
    let h = head("Personal quiz", "Choose what you want to be tested on.", s.busy ? "" : back("q-home"));
    h += '<section class="card"><h3 class="sec">1. Bible passage</h3>' + (ps.length ? '<div class="q-chips">' + ps.map((p, i) => '<span class="q-chip">' + esc(passageStr(p)) + '<button type="button" class="q-x" data-act="q-rm-passage" data-target="solo" data-i="' + i + '" aria-label="Remove ' + esc(passageStr(p)) + '"' + (s.busy ? " disabled" : "") + ">&times;</button></span>").join("") + "</div>" + note(plural(total, "chapter") + " chosen. You can add up to 3 passages and " + MAX_SOLO_CH + " chapters.") : note("Pick a book and a chapter below, then tap Add this passage.")) +
      (s.busy ? "" : pickerHTML("solo", MAX_SOLO_CH)) + "</section>";
    h += '<section class="card"><h3 class="sec" id="qCountLabel">2. How many questions?</h3><div class="q-seg" role="radiogroup" aria-labelledby="qCountLabel">' + [5, 10, 20, 30].map((n) => '<button type="button" role="radio" aria-checked="' + (s.count === n) + '" class="' + (s.count === n ? "is-on" : "") + '" data-act="q-count" data-n="' + n + '"' + (s.busy ? " disabled" : "") + ">" + n + "</button>").join("") + "</div></section>";
    const lm = s.limitMin || 0, custom = !!s.custom || SOLO_PRESETS.indexOf(lm) === -1;
    h += '<section class="card"><h3 class="sec" id="qLimitLabel">3. Time limit <em class="muted">(optional)</em></h3><div class="q-seg" role="radiogroup" aria-labelledby="qLimitLabel">' +
      [[0, "No limit"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"]].map((o) => '<button type="button" role="radio" aria-checked="' + (!custom && lm === o[0]) + '" class="' + (!custom && lm === o[0] ? "is-on" : "") + '" data-act="q-limit" data-n="' + o[0] + '"' + (s.busy ? " disabled" : "") + ">" + o[1] + "</button>").join("") +
      '<button type="button" role="radio" aria-checked="' + custom + '" class="' + (custom ? "is-on" : "") + '" data-act="q-limit-custom"' + (s.busy ? " disabled" : "") + ">Custom</button></div>" +
      (custom ? '<label class="field q-custom"><span>Minutes <em>(1 to 180)</em></span><input type="number" inputmode="numeric" id="qCustomLimit" min="1" max="180" step="1" value="' + (lm || "") + '" placeholder="e.g. 20" data-search="q-limit-input"' + (s.busy ? " disabled" : "") + "></label>" : "") +
      note(lm ? "The quiz ends by itself when the time runs out. Questions you have not answered count as wrong." : custom ? "Type how many minutes you want." : "Take as long as you like. Your time is still recorded.") + "</section>";
    h += '<div class="q-bar"><div class="q-bar-text">' + (s.busy ? '<span class="spin-dark" aria-hidden="true"></span> ' + esc(s.msg) : ps.length ? esc(s.count + " questions from " + passagesStr(ps) + ((s.limitMin || 0) ? ", " + s.limitMin + " minutes" : "")) : "Add a passage to begin") + "</div>" +
      btn("q-solo-start", s.busy ? "Preparing&hellip;" : "Start quiz", "", ps.length && !s.busy ? "" : "disabled") + "</div>";
    if (s.busy) h += note("A chapter that has never been used takes a short while to prepare the first time. After that it is instant.");
    return h;
  }
  function soloResultHTML() {
    const s = Q.solo, sc = s.score || { correct: 0, total: s.total, percent: 0, timeMs: 0, unanswered: 0 };
    const c = 326.7, off = (sc.percent / 100) * c;
    const msg = sc.percent >= 90 ? "Excellent! You know this passage very well." : sc.percent >= 70 ? "Well done. You have a good grip on this passage." : sc.percent >= 50 ? "Good effort. A little more reading will make it stick." : "A good start. Read the passage again, then try once more.";
    const rows = s.questions.map((q, i) => ({ i: i, q: q, r: s.results[q.id] || { verdict: "unanswered" } }));
    const missed = rows.filter((x) => x.r.verdict !== "correct");
    const show = Q.ui.review === "missed" ? missed : rows;
    const ring = '<div class="q-ring" role="img" aria-label="Score ' + sc.percent + ' percent"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="q-ring-bg"/><circle cx="60" cy="60" r="52" class="q-ring-fg" style="stroke-dasharray:' + off.toFixed(1) + ' ' + c + '"/></svg><div class="q-ring-num"><strong>' + sc.percent + '%</strong><span>' + sc.correct + ' of ' + sc.total + '</span></div></div>';
    return head("Your grade", esc(passagesStr(s.passages)), back("q-home", "Done")) +
      (s.timedOut ? '<p class="callout"><strong>Time ran out.</strong> ' + (sc.unanswered ? plural(sc.unanswered, "question") + " " + (sc.unanswered === 1 ? "was" : "were") + " not answered and " + (sc.unanswered === 1 ? "counts" : "count") + " as wrong." : "Your last answers were in just in time.") + "</p>" : "") +
      '<section class="q-result">' + ring +
      '<div><h3>' + esc(msg) + '</h3><p class="muted">' + plural(sc.correct, "answer") + ' right and ' + plural(sc.total - sc.correct, "answer") + ' wrong.</p><p class="q-time">Time spent: <strong>' + fmtSpan(sc.timeMs) + '</strong>' + (sc.total ? " &middot; about " + fmtSpan(sc.timeMs / sc.total) + " a question" : "") + '</p><div class="q-flex">' + btn("q-solo-again", "Try again with new questions") + btn("q-home", "Back to Bible Quiz", "btn-line") + '</div></div></section>' +
      '<h3 class="sec">Review your answers</h3><div class="q-seg" role="radiogroup" aria-label="Filter">' + [["all", "All (" + rows.length + ")"], ["missed", "Missed (" + missed.length + ")"]].map((f) => '<button type="button" role="radio" aria-checked="' + ((Q.ui.review || "all") === f[0]) + '" class="' + ((Q.ui.review || "all") === f[0] ? "is-on" : "") + '" data-act="q-review" data-f="' + f[0] + '">' + f[1] + "</button>").join("") + "</div>" +
      (show.length ? '<ul class="plain q-review">' + show.map((x) => '<li class="' + (x.r.verdict === "correct" ? "is-good" : "is-bad") + '"><span class="q-ref">' + (x.i + 1) + ". " + esc(x.q.ref || "") + "</span><strong>" + esc(x.q.q) + "</strong>" + (x.q.ref && App.bible && App.bible.parseRef(x.q.ref) ? '<button type="button" class="btn btn-line btn-small" data-act="bible-open" data-ref="' + esc(x.q.ref) + '">Read ' + esc(x.q.ref) + " in the Bible</button>" : "") + (x.r.verdict === "correct" ? '<span class="q-good">&#10003; ' + esc(x.q.a) + "</span>" : (x.r.verdict === "unanswered" ? '<span class="q-bad">Not answered</span>' : '<span class="q-bad">&#10007; You chose: ' + esc(x.q.options[x.r.selectedIndex] || "") + "</span>") + '<span class="q-good">Answer: ' + esc(x.q.a) + "</span>") + "</li>").join("") + "</ul>" : '<p class="empty">Nothing missed. Perfect round!</p>');
  }
  function historyHTML() {
    const l = Q.history;
    let h = head("Past rounds", "Tap one to see its results, or to pick it up again.", back("q-home"));
    if (!l) return h + '<p class="muted">Loading&hellip;</p>';
    if (!l.length) return h + '<p class="empty">No rounds yet.</p>';
    return h + '<div class="list">' + l.map((s) => '<button type="button" class="row" data-act="q-resume" data-code="' + esc(s.code) + '"><span class="row-main"><strong class="q-code">' + esc(s.code) + '</strong><span class="muted small">' + esc(new Date(s.createdAt).toLocaleString()) + '</span></span><span class="tag ' + (s.status === "active" ? "tag-blue" : s.status === "ended" ? "tag-red" : "") + '">' + esc(s.status === "active" ? "open" : s.status) + "</span></button>").join("") + "</div>";
  }

  /* ----- the quiz master's setup ----- */
  function groupState(g) {
    if (!g.passages.length) return { t: "Needs a passage", c: "" };
    if (!g.names.length) return { t: "Needs contestants", c: "" };
    const p = g.poolId ? Q.pools[g.poolId] : null;
    if (p && p.status === "ready") return { t: "Questions ready", c: "tag-blue" };
    return { t: "Ready for questions", c: "" };
  }
  function groupCard(g) {
    const st = groupState(g), open = !!Q.ui["pk-" + g.id], draftKey = "nm-" + g.id;
    return '<section class="q-group"><div class="q-ghead"><label class="field grow"><span>Group name</span><input type="text" id="q-gn-' + g.id + '" value="' + esc(g.name) + '" maxlength="40" data-search="q-gname" data-gid="' + g.id + '"></label>' +
      '<span class="tag ' + st.c + '">' + esc(st.t) + "</span>" + btn("q-rm-group", icon("trash", 16), "btn-small btn-danger-line", 'data-gid="' + g.id + '" aria-label="Remove ' + esc(g.name) + '"') + "</div>" +
      '<div><span class="label-s">Bible passages</span>' + (g.passages.length ? '<div class="q-chips">' + g.passages.map((p, i) => '<span class="q-chip">' + esc(passageStr(p)) + '<button type="button" class="q-x" data-act="q-rm-passage" data-target="g:' + g.id + '" data-i="' + i + '" aria-label="Remove ' + esc(passageStr(p)) + '">&times;</button></span>').join("") + "</div>" : note("None yet. Add the part of the Bible this group will be tested on.")) +
      '<div class="top-gap">' + btn("q-toggle", open ? "Close" : icon("plus", 18) + "<span>Add a Bible passage</span>", "btn-line btn-small", 'data-key="pk-' + g.id + '" aria-expanded="' + open + '"') + "</div>" + (open ? pickerHTML("g:" + g.id, MAX_GROUP_CH) : "") + "</div>" +
      '<div><span class="label-s">Contestants (' + g.names.length + ")</span>" + (g.names.length ? '<div class="q-chips">' + g.names.map((n, i) => '<span class="q-chip">' + esc(n) + '<button type="button" class="q-x" data-act="q-rm-name" data-gid="' + g.id + '" data-i="' + i + '" aria-label="Remove ' + esc(n) + '">&times;</button></span>').join("") + "</div>" : "") +
      '<div class="q-addrow"><input type="text" id="q-nm-' + g.id + '" placeholder="Type a name" value="' + esc(Q.drafts[draftKey] || "") + '" maxlength="200" autocomplete="off" data-search="q-nm-draft" data-gid="' + g.id + '" data-enter="q-add-name" aria-label="Contestant name">' + btn("q-add-name", "Add", "btn-line", 'data-gid="' + g.id + '"') + "</div>" +
      (Q.errs[draftKey] ? '<p class="form-error" role="alert">' + esc(Q.errs[draftKey]) + "</p>" : '<p class="hint">Press Enter to add. You can paste several names separated by commas.</p>') + "</div></section>";
  }
  function setupHTML() {
    const m = Q.meta, gs = m.groups, roundCustom = !!Q.ui.customLimit || ROUND_PRESETS.indexOf(m.limitMin || 0) === -1, ready = gs.filter((g) => g.passages.length && g.names.length);
    const written = ready.length > 0 && ready.every((g) => g.poolId && Q.pools[g.poolId] && Q.pools[g.poolId].status === "ready");
    const step = !ready.length ? 1 : !written ? 2 : 3;
    const steps = [["Groups", ready.length > 0], ["Questions", written], ["Open", false]];
    let h = head("Set up the round", "Round " + codeTag(), back("q-leave", "Leave"));
    h += '<ol class="q-steps" aria-label="Steps">' + steps.map((s, i) => '<li class="' + (s[1] ? "is-done" : i + 1 === step ? "is-now" : "") + '"' + (i + 1 === step ? ' aria-current="step"' : "") + "><b>" + (s[1] ? "&#10003;" : i + 1) + "</b><span>" + s[0] + "</span></li>").join("") + "</ol>";
    h += '<section class="card q-settings"><label class="field"><span>Question type</span><select data-change="q-qmode"><option value="objective"' + ((m.questionMode || "objective") === "objective" ? " selected" : "") + '>Multiple choice</option><option value="subjective"' + (m.questionMode === "subjective" ? " selected" : "") + ">Typed answer</option></select></label>" +
      (m.questionMode === "subjective" ? '<label class="field"><span>Marking typed answers</span><select data-change="q-automark"><option value="full"' + ((m.autoMark || "full") === "full" ? " selected" : "") + '>Automatic. I only check the unsure ones</option><option value="right"' + (m.autoMark === "right" ? " selected" : "") + '>Automatic for right answers. I check all others</option><option value="off"' + (m.autoMark === "off" ? " selected" : "") + ">I mark every answer myself</option></select><small class=\"hint\">Capitals, punctuation, accents and small spelling slips are ignored.</small></label>" : "") +
      '<label class="field"><span>Questions per group</span><select data-change="q-qpp">' + [20, 40, 60, 100, 150, 200].map((n) => '<option value="' + n + '"' + (m.questionsPerPool === n ? " selected" : "") + ">" + n + "</option>").join("") + "</select></label>" +
      '<label class="field"><span>Your console shows answers</span><select data-change="q-auto"><option value="0"' + (!m.autoReveal ? " selected" : "") + '>Only when I tap</option><option value="1"' + (m.autoReveal ? " selected" : "") + ">Straight away</option></select></label>" + '<label class="field"><span>Time limit for the round</span><select data-change="q-limit">' + ROUND_PRESETS.map((n) => '<option value="' + n + '"' + (!roundCustom && (m.limitMin || 0) === n ? " selected" : "") + ">" + (n ? n + " minutes" : "No limit") + "</option>").join("") + '<option value="custom"' + (roundCustom ? " selected" : "") + ">Custom&hellip;</option></select></label>" + (roundCustom ? '<label class="field"><span>Minutes <em>(1 to 240)</em></span><input type="number" inputmode="numeric" id="q-limit-custom" min="1" max="240" step="1" value="' + (m.limitMin || "") + '" placeholder="e.g. 25" data-search="q-rlimit-input"></label>' : "") + "</section>";
    h += gs.length ? gs.map(groupCard).join("") : '<p class="empty">No groups yet. A group is a set of contestants who answer the same questions from the same Bible passages.</p>';
    h += btn("q-add-group", icon("plus", 18) + "<span>Add a group</span>", "btn-line");
    h += '<section class="card"><h3 class="sec">Use your own questions <em class="muted">(optional)</em></h3><p class="muted small">A JSON file where every question has a "ref" like "Judges 8:4". Multiple choice needs "options" and "correctIndex"; typed needs "a".</p><div class="q-flex"><select id="qImportMode" aria-label="Question type"><option value="objective">Multiple choice</option><option value="subjective">Typed answer</option></select><input type="file" id="qFile" accept=".json,application/json" aria-label="Choose a JSON file">' + btn("q-import", "Import", "btn-line btn-small") + '</div><div id="qImportOut" class="small top-gap" role="status"></div></section>';
    const prog = Q.prog;
    h += (Q.genError ? '<p class="form-error" role="alert"><strong>Last problem:</strong> ' + esc(Q.genError) + "</p>" : "");
    let status, cta;
    if (Q.busy && prog) status = '<span class="spin-dark" aria-hidden="true"></span> ' + esc(prog.text);
    else if (!ready.length) status = "Add a passage and a contestant to at least one group.";
    else if (!written) status = plural(ready.length, "group") + " ready. Next, write the questions.";
    else status = "Questions are ready. You can open the round.";
    if (Q.busy) cta = btn("q-generate", "Writing&hellip;", "", "disabled");
    else if (!ready.length) cta = btn("q-generate", "Write the questions", "", "disabled");
    else if (!written) cta = btn("q-generate", "Write the questions");
    else cta = btn("q-open", "Open the round") + btn("q-generate", "Write again", "btn-line");
    h += '<div class="q-bar"><div class="q-bar-text">' + status + (Q.busy && prog ? bar(prog.pct, "Writing questions") : "") + '</div><div class="q-flex">' + cta + "</div></div>";
    return h;
  }
  function liveHTML() {
    const m = Q.meta, mon = Q.mon || {}, uids = Q.uids || {};
    const pend = Object.values(mon).reduce((s, u) => s + Object.values(u.results || {}).filter((r) => r.verdict === "pending").length, 0);
    const opts = [];
    m.groups.forEach((g) => g.names.forEach((n) => opts.push('<option value="' + esc(g.id + "::" + n) + '"' + (Q.play && Q.play.gid === g.id && Q.play.name === n ? " selected" : "") + ">" + esc(n) + " (" + esc(g.name) + ")</option>")));
    let h = head("The round is open", "Round " + codeTag() + ". Contestants join from the Bible Quiz page.", back("q-leave", "Leave"));
    if (cd.deadline) h += '<section class="q-deadline' + (remaining() <= 60000 ? " is-low" : "") + '"><span>&#9203; Time left: <b id="qCountdown">' + fmtClock(Math.max(0, remaining())) + "</b></span>" + '<span class="q-flex">' + [1, 5, 10].map((n) => btn("q-extend", "+" + n + " min", "btn-line btn-small", 'data-min="' + n + '" aria-label="Add ' + n + (n === 1 ? " minute" : " minutes") + '"')).join("") + "</span></section>";
    const autoN = Object.values(mon).reduce((s, u) => s + Object.values(u.results || {}).filter((r) => r.auto).length, 0);
    if (autoN) h += '<p class="q-note">' + plural(autoN, "typed answer") + " marked automatically.</p>";
    if (pend) h += queueHTML(pend);
    h += m.groups.map((g) => '<section class="card"><div class="sec-head"><strong>' + esc(g.name) + '</strong><span class="muted small">' + esc(passagesStr(g.passages)) + "</span></div>" +
      g.names.map((n) => { const u = mon[uids[g.id + "::" + n]]; const v = u ? Object.values(u.results || {}) : []; const tot = u ? u.board.length : 0; const pd = v.filter((r) => r.verdict === "pending").length; const pct = tot ? Math.round((v.length / tot) * 100) : 0;
        return '<div class="q-person"><div class="q-person-top"><strong>' + esc(n) + "</strong><span class=\"muted small\">" + (u ? v.length + " of " + tot + " answered &middot; " + v.filter((r) => r.verdict === "correct").length + " right" + (u.spentMs ? " &middot; " + fmtClock(u.spentMs) : "") : "not started") + "</span>" + (pd ? '<span class="tag tag-red">' + pd + " to mark</span>" : "") + "</div>" + bar(pct, n + " progress") + "</div>"; }).join("") + "</section>").join("");
    h += '<section class="card"><h3 class="sec">Run or mark a contestant here</h3><p class="muted small">Use this when someone has no phone, or to mark typed answers.</p><label class="field"><span>Contestant</span><select id="q-console-sel" data-change="q-console"><option value="">Choose a name</option>' + opts.join("") + "</select></label>" + (Q.play ? questionHTML(playCtx(true)) : "") + "</section>";
    return h + btn("q-end", "End the round and see results", "btn-danger");
  }
  /* the unsure typed answers, all in one place, so the quiz master never has to hunt for them */
  function queueItems() {
    const m = Q.meta, mon = Q.mon || {}, uids = Q.uids || {}, out = [];
    m.groups.forEach((g) => { const pool = g.poolId ? Q.livePools[g.poolId] : null; g.names.forEach((n) => { const u = mon[uids[g.id + "::" + n]]; if (!u) return; Object.keys(u.results || {}).forEach((qid) => { const r = u.results[qid]; if (r.verdict === "pending") out.push({ g: g, n: n, qid: qid, r: r, q: pool ? pool.questions.find((x) => x.id === qid) : null }); }); }); });
    return out.sort((a, b) => (a.r.answeredAt || 0) - (b.r.answeredAt || 0));
  }
  function queueHTML(pend) {
    const items = queueItems(), shown = items.slice(0, 8);
    let h = '<section class="card q-queue" aria-labelledby="qQueueT"><h3 class="sec" id="qQueueT">' + plural(pend, "answer") + ' to check</h3><p class="muted small">These are the ones the app was not sure about. Everything else was marked for you.</p>';
    h += shown.map((x) => '<div class="q-qitem"><p class="q-ref">' + esc(x.n) + " &middot; " + esc(x.g.name) + (x.q && x.q.ref ? " &middot; " + esc(x.q.ref) : "") + "</p>" +
      (x.q ? '<p class="q-qtext">' + esc(x.q.q) + '</p><p class="q-fb is-good"><strong>Expected:</strong> ' + esc(x.q.a) + "</p>" : '<p class="muted small">Loading the question&hellip;</p>') +
      '<p class="q-fb is-wait"><strong>They typed:</strong> &ldquo;' + esc(x.r.typedAnswer || "") + "&rdquo;</p>" +
      '<div class="q-verdicts" role="group" aria-label="Mark this answer">' + ["correct", "incorrect", "skip"].map((v) => btn("q-qmark", v === "correct" ? "Right" : v === "incorrect" ? "Wrong" : "Skip", v === "correct" ? "" : v === "incorrect" ? "btn-danger" : "btn-line", 'data-verdict="' + v + '" data-gid="' + esc(x.g.id) + '" data-name="' + esc(x.n) + '" data-qid="' + esc(x.qid) + '" data-num="' + (x.r.number || 0) + '"')).join("") + "</div></div>").join("");
    if (items.length > shown.length) h += '<p class="q-note">' + plural(items.length - shown.length, "more") + " will show as you clear these.</p>";
    return h + "</section>";
  }
  async function loadLivePools() {
    if (Q.poolFetch || !Q.code) return;
    Q.poolFetch = true;
    try { const r = await api("quizMonitor", { code: Q.code, full: true }, { timeout: 60000 }); Object.assign(Q.livePools, r.pools || {}); Q.sig = null; draw(); }
    catch (e) { /* the list still works without the question text; try again on the next refresh */ }
    finally { setTimeout(() => { Q.poolFetch = false; }, 4000); }
  }
  function playHTML() {
    const p = Q.play;
    return head("Hi " + esc(p.name), esc(p.groupName) + " &middot; " + esc(passagesStr(p.passages)), back("q-leave", "Leave")) +
      (p.status === "ended" ? '<p class="callout"><strong>' + (p.timeUp ? "Time is up. The round has ended." : "This round has ended.") + "</strong> You can still look back at your answers.</p>" : "") + questionHTML(playCtx(false));
  }
  function resultsHTML() {
    const R = Q.results, m = R.meta, rows = [];
    m.groups.forEach((g) => g.names.forEach((n) => {
      const u = R.users[R.uids[g.id + "::" + n]], pool = g.poolId ? R.pools[g.poolId] : null, v = u ? Object.values(u.results || {}) : [];
      const c = v.filter((x) => x.verdict === "correct").length, i = v.filter((x) => x.verdict === "incorrect").length, s = v.filter((x) => x.verdict === "skip").length, pd = v.filter((x) => x.verdict === "pending").length;
      rows.push({ name: n, g: g, u: u, pool: pool, c: c, i: i, s: s, pd: pd, acc: c + i ? Math.round((c / (c + i)) * 100) : 0 });
    }));
    rows.sort((a, b) => b.acc - a.acc || b.c - a.c);
    const tc = rows.reduce((x, r) => x + r.c, 0), ta = rows.reduce((x, r) => x + r.c + r.i, 0), tp = rows.reduce((x, r) => x + r.pd, 0);
    let h = head("Results", "Round " + codeTag() + (m.status === "active" ? " &middot; still open" : ""), back("q-home"));
    h += '<section class="stats"><div class="stat"><strong>' + rows.length + "</strong><span>Contestants</span></div><div class=\"stat\"><strong>" + (ta ? Math.round((tc / ta) * 100) : 0) + '%</strong><span>Overall score</span></div><div class="stat"><strong>' + tp + "</strong><span>Not marked</span></div></section>";
    if (tp) h += '<p class="callout">' + plural(tp, "typed answer") + " never got marked, so they are left out of the scores. Reopen the round to mark them.</p>";
    h += '<section class="card"><table class="q-table"><tr><th>Name</th><th>Group</th><th>Right</th><th>Wrong</th><th>Score</th><th>Time</th></tr>' + (rows.map((r) => "<tr><td>" + esc(r.name) + '</td><td class="muted small">' + esc(r.g.name) + "</td><td>" + r.c + "</td><td>" + (r.i + r.s) + "</td><td><strong>" + r.acc + "%</strong></td><td>" + (r.u && r.u.spentMs ? fmtClock(r.u.spentMs) : "-") + "</td></tr>").join("") || '<tr><td colspan="6" class="muted">No answers recorded.</td></tr>') + "</table></section>";
    h += rows.map((r) => {
      if (!r.u || !r.pool) return "";
      const res = r.u.results, missed = Object.keys(res).filter((id) => res[id].verdict === "incorrect").map((id) => ({ q: r.pool.questions.find((x) => x.id === id), r: res[id] })).filter((x) => x.q);
      if (!missed.length) return "";
      return '<section class="card"><h3 class="sec">' + esc(r.name) + ' <span class="muted small">missed ' + missed.length + '</span></h3><ul class="plain q-review">' + missed.map((x) => '<li class="is-bad"><span class="q-ref">' + esc(x.q.ref || "") + "</span><strong>" + esc(x.q.q) + "</strong>" +
        (x.r.selectedIndex != null && x.q.options ? '<span class="q-bad">They chose: ' + esc(x.q.options[x.r.selectedIndex] || "") + "</span>" : x.r.typedAnswer != null ? '<span class="q-bad">They wrote: ' + esc(x.r.typedAnswer) + "</span>" : "") + '<span class="q-good">Answer: ' + esc(x.q.a) + "</span></li>").join("") + "</ul></section>";
    }).join("");
    return h + (m.status === "ended" ? btn("q-reopen", "Reopen the round to mark or continue", "btn-line") : "");
  }
  const SCREENS = { pool: poolHTML, home: homeHTML, "solo-setup": soloSetupHTML, "solo-play": () => head("Personal quiz", esc(passagesStr(Q.solo.passages)), back("q-solo-leave", "Save and leave")) + questionHTML(soloCtx()), "solo-result": soloResultHTML, history: historyHTML, setup: setupHTML, live: liveHTML, play: playHTML, results: resultsHTML };

  /* ---------- the question pool ---------- */
  const byCode = {}; BOOKS.forEach((b) => { byCode[bookCode(b[0])] = b[0]; });
  const bankCount = (book, ch, mode) => { const e = Q.stats && Q.stats.banks[bookCode(book) + ":" + ch + ":" + (mode || "obj")]; return e ? e[0] : 0; };
  async function loadStats() { try { Q.stats = await api("quizBankStats"); } catch (e) { /* the pool list is a nicety: no need to fail loudly */ } }
  function poolHTML() {
    let h = head("Question pool", "Every question that has ever been written is kept here for all accounts. A chapter that is already in the pool starts instantly and is never written again.", back("q-home"));
    const st = Q.stats;
    if (!st) return h + '<p class="muted">Loading&hellip;</p>';
    const rows = {};
    Object.keys(st.banks).forEach((k) => { const [code, ch, mode] = k.split(":"), name = byCode[code]; if (!name) return; (rows[name] = rows[name] || {})[ch] = rows[name][ch] || {}; rows[name][ch][mode] = st.banks[k][0]; });
    const names = BOOKS.map((b) => b[0]).filter((n) => rows[n]);
    h += '<section class="stats"><div class="stat"><strong>' + st.total + '</strong><span>Questions saved</span></div><div class="stat"><strong>' + st.chapters + '</strong><span>Chapters covered</span></div></section>';
    if (!names.length) return h + '<p class="empty">Nothing is saved yet. Questions are saved here the first time they are written.</p>';
    return h + names.map((n) => { const chs = Object.keys(rows[n]).map(Number).sort((a, b) => a - b), total = chs.reduce((x, c) => x + (rows[n][c].obj || 0), 0);
      return '<section class="card"><div class="sec-head"><strong>' + esc(n) + '</strong><span class="muted small">' + plural(total, "question") + '</span></div><div class="q-chips">' +
        chs.map((c) => '<span class="q-chip q-poolchip" title="Chapter ' + c + '">Ch ' + c + " &middot; " + (rows[n][c].obj || 0) + (rows[n][c].subj ? " (+" + rows[n][c].subj + " typed)" : "") + "</span>").join("") + "</div></section>"; }).join("");
  }

  /* ---------- home, personal quizzes ---------- */
  async function loadHome() {
    stopPoll();
    try {
      const r = await Promise.all([api("quizOpen"), api("quizSoloList"), api("quizBankStats").catch(() => null)]);
      Q.open = r[0].sessions; Q.soloList = r[1].items; if (r[2]) Q.stats = r[2];
    } catch (e) { if (Q.open === null) Q.open = []; if (Q.soloList === null) Q.soloList = []; if (!e.network) fail(e); }
    draw();
    if (Q.screen === "home") startPoll(async () => { const r = await Promise.all([api("quizOpen"), api("quizSoloList")]); Q.open = r[0].sessions; Q.soloList = r[1].items; draw(); }, 15000);
  }
  function toHome() { stopPoll(); clearResume(); Q.play = null; Q.solo = null; Q.sig = null; Q.screen = "home"; draw(); loadHome(); }
  /* Writing questions quickly: ask for big batches, split a chapter into parts that are written at the same time,
     and keep at most 5 requests going at once (more than that only gets refused). */
  const gate = (() => { let active = 0; const wait = []; const next = () => { if (active < 5 && wait.length) { active++; wait.shift()(); } }; return (fn) => new Promise((res, rej) => { wait.push(() => fn().then(res, rej).then(() => { active--; next(); })); next(); }); })();
  const writeCall = (book, ch, mode, need, part, parts, count) => gate(async () => {
    for (let a = 0; ; a++) {
      try { return await api("quizWriteBatch", { book: book, chapter: ch, mode: mode, need: need, part: part, parts: parts, count: count }, { timeout: 120000 }); }
      catch (e) { if (a >= 1 || !/busy or unavailable|timed out|unreadable/i.test(e.message || "")) throw e; await sleep(2500); }
    }
  });
  async function fillBank(book, ch, mode, need, have, tick) {
    let missing = need - have, rounds = 0;
    while (missing > 0 && rounds < 2) {
      const parts = Math.min(4, Math.ceil(missing / 18)), per = Math.min(25, Math.ceil(missing / parts) + 4);
      const rs = await Promise.all(Array.from({ length: parts }, (_, i) => writeCall(book, ch, mode, need, i + 1, parts, per).then((r) => { if (tick) tick(); return r; })));
      const now = Math.max.apply(null, rs.map((r) => r.have));
      if (now <= have) break;                       // nothing new came back: the chapter has run out of fresh questions
      have = now; missing = need - have; rounds++;
    }
    return have;
  }
  async function startSolo() {
    const s = Q.soloSetup;
    if (!s.passages.length || s.busy) return;
    if (s.custom && !((s.limitMin | 0) >= 1 && (s.limitMin | 0) <= 180)) { App.toast("Enter a time limit between 1 and 180 minutes, or choose No limit."); focusId("qCustomLimit"); return; }
    s.busy = true; s.msg = "Checking which questions are ready\u2026"; draw();
    let lastErr = null;
    try {
      const prep = await api("quizSoloPrepare", { passages: s.passages, count: s.count });
      const todo = prep.chapters.filter((c) => !c.imported && c.have < prep.need);
      let done = 0;
      if (todo.length) { s.msg = "Writing questions for " + plural(todo.length, "chapter") + "\u2026"; draw(); }
      await Promise.all(todo.map((c) => fillBank(c.book, c.chapter, "objective", prep.need, c.have).catch((e) => { lastErr = e; }).then(() => { done++; s.msg = "Writing questions\u2026 " + done + " of " + todo.length + " chapters done"; draw(); })));
      s.msg = todo.length ? "Building your quiz\u2026" : "Using saved questions. Building your quiz\u2026"; draw();
      const r = await api("quizSoloStart", { passages: s.passages, count: s.count, limitMin: s.limitMin || 0 });
      s.busy = false;
      await openSolo(r.id);
    } catch (e) { s.busy = false; draw(); fail(lastErr && /not enough questions/.test(e.message || "") ? lastErr : e); }
  }
  async function openSolo(id) {
    stopPoll();
    Q.solo = await api("quizSoloGet", { id: id });
    const items = soloCtx().items;
    Q.sel = Q.solo.status === "done" ? 0 : firstOpen(items); Q.pending = false; Q.ui.review = "all";
    if (Q.solo.status === "done") { clearResume(); clockStop(); setDeadline(0); Q.screen = "solo-result"; }
    else { saveResume({ k: "solo", id: id }); clockStart(Q.solo.spentMs); setDeadline(Q.solo.deadline, Q.solo.now); Q.screen = "solo-play"; }
    Q.sig = null; draw();
  }
  // A personal quiz comes with its answers, so a tap is checked on the phone at once and saved to the server in the background.
  // The server still works out the real grade from what it saved, and still refuses answers that come in after the time limit.
  let soloSaves = Promise.resolve();
  async function saveSolo(id, qId, k) {
    for (let a = 0; a < 5; a++) {
      try {
        const r = await api("quizSoloAnswer", { id: id, qId: qId, selectedIndex: k });
        if (!Q.solo || Q.solo.id !== id) return;
        if (r.expired) { await timeUp(); return; }
        if (r.spentMs != null) clockSync(r.spentMs);
        if (r.done) { Q.solo.score = r.score; Q.solo.status = "done"; }
        return;
      } catch (e) { if (!e.network || a === 4) { fail(e); return; } await sleep(1500 * (a + 1)); }
    }
  }
  function soloAnswer(k) {
    const s = Q.solo, q = s && s.questions[Q.sel];
    if (!q || s.results[q.id] || s.status === "done" || q.correctIndex == null) return;
    s.results[q.id] = { verdict: k === q.correctIndex ? "correct" : "incorrect", selectedIndex: k, answeredAt: Date.now() };
    Q.pending = false; draw();
    const f = document.querySelector(".q-nav .btn:not(:disabled):last-child"); if (f) f.focus({ preventScroll: true });
    const id = s.id, qId = q.id;
    soloSaves = soloSaves.then(() => saveSolo(id, qId, k));
  }
  // The countdown reached zero. The server closes the quiz or round; this asks it and shows the outcome.
  async function timeUp() {
    try {
      if (Q.screen === "solo-play" && Q.solo) {
        for (let i = 0; i < 6; i++) {
          const v = await api("quizSoloGet", { id: Q.solo.id });
          if (v.status === "done") {
            Q.solo = v; clockStop(); setDeadline(0); clearResume(); Q.ui.review = "all"; Q.pending = false; goto("solo-result"); App.toast("Time is up.");
            api("quizSoloList").then((r) => { Q.soloList = r.items; }).catch(() => {});
            return;
          }
          await sleep(1200);
        }
      } else if (Q.screen === "play" && Q.code) await refreshPlay();
      else if (Q.screen === "live" && Q.code) await refreshMonitor();
    } catch (e) { /* offline: the next tick tries again */ }
  }

  /* ---------- writing the questions (quiz master) ---------- */
  const bankKey = (book, ch, mode) => "qb:" + bookCode(book) + ":" + ch + ":" + (mode === "objective" ? "obj" : "subj");
  const poolIdFor = (passages, mode) => "pool_" + Q.code + "_" + (mode === "objective" ? "obj" : "subj") + "_" + hashStr(passages.map((p) => bookCode(p.book) + p.start + "-" + p.end).sort().join("_"));
  async function buildPool(poolId, passages, target, mode, tick) {
    const list = [];
    passages.forEach((p) => { for (let c = p.start; c <= p.end; c++) list.push({ book: p.book, ch: c }); });
    const need = Math.min(60, Math.max(20, Math.ceil(target / list.length)));
    const readBanks = () => Promise.all(list.map((c) => kget(bankKey(c.book, c.ch, mode))));
    let banks = await readBanks(), lastErr = null;
    const work = list.map((c, i) => ({ c: c, have: banks[i] && banks[i].source === "imported" ? need : banks[i] && banks[i].questions ? banks[i].questions.length : 0 })).filter((w) => w.have < need);
    if (tick.note) tick.note(list.length - work.length, list.length);
    if (work.length) {
      let done = 0;
      const total = work.reduce((n, w) => n + Math.min(4, Math.ceil((need - w.have) / 18)), 0);
      await Promise.all(work.map((w) => fillBank(w.c.book, w.c.ch, mode, need, w.have, () => { done++; tick(Math.min(done, total), total); }).catch((e) => { lastErr = e; })));
      banks = await readBanks();
    }
    const all = [], seen = new Set(), ids = new Set();
    banks.forEach((b) => ((b && b.questions) || []).forEach((q0) => {
      let q = q0; const k = normQ(q.q);
      if (seen.has(k)) return;
      seen.add(k);
      if (!q.id || ids.has(q.id)) q = Object.assign({}, q, { id: newId() });
      ids.add(q.id); all.push(q);
    }));
    const pool = { poolId: poolId, passages: passages, target: target, mode: mode, status: all.length ? "ready" : "empty", questions: all.length > target ? shuffle(all).slice(0, target) : all };
    if (lastErr) pool.error = lastErr.message || String(lastErr);
    await kset("sq:pool:" + poolId, pool);
    return pool;
  }
  function resetPools() { Q.meta.groups.forEach((g) => { g.poolId = null; }); Q.pools = {}; }
  async function generateAll() {
    const mode = Q.meta.questionMode || "objective", unique = {};
    Q.meta.groups.forEach((g) => { if (g.passages.length && g.names.length) { g.poolId = poolIdFor(g.passages, mode); unique[g.poolId] = g.passages; } });
    const ids = Object.keys(unique);
    if (!ids.length) { App.toast("Add a passage and a contestant to at least one group first."); return; }
    Q.busy = true; Q.genError = null; Q.prog = { text: "Starting\u2026", pct: 2 }; draw();
    try {
      await saveMeta();
      for (let n = 0; n < ids.length; n++) {
        const pid = ids[n];
        const tick = (d, t) => { Q.prog = { text: "Writing questions\u2026 " + d + " of " + t + " parts done" + (ids.length > 1 ? " (set " + (n + 1) + " of " + ids.length + ")" : ""), pct: Math.max(4, Math.round(((n + d / Math.max(1, t)) / ids.length) * 100)) }; draw(); };
        tick.note = (saved, all) => { Q.prog = { text: saved === all ? "Everything for these passages is already saved. Building the round\u2026" : "Found saved questions for " + saved + " of " + all + " chapters. Writing the rest\u2026", pct: 3 }; draw(); };
        const pool = await buildPool(pid, unique[pid], Q.meta.questionsPerPool, mode, tick);
        Q.pools[pid] = pool;
        if (pool.error) Q.genError = pool.error;
      }
    } catch (e) { Q.genError = e.message || String(e); }
    Q.busy = false; Q.prog = null;
    if (Object.values(Q.pools).some((p) => !p.questions.length)) App.toast("No questions came back. See the message at the bottom.", { error: true });
    draw();
  }

  /* ---------- quiz master: sessions ---------- */
  async function newSession() {
    try {
      let code;
      for (let i = 0; i < 5; i++) { code = rid(5); if (!(await kget("sq:meta:" + code))) break; }
      Q.code = code; Q.pools = {}; Q.genError = null; Q.pk = {}; Q.drafts = {}; Q.errs = {}; Q.ui = {};
      Q.meta = { code: code, createdAt: Date.now(), status: "setup", autoReveal: false, autoMark: "full", questionsPerPool: 100, questionMode: "objective", groups: [{ id: "g" + Math.random().toString(36).slice(2, 7), name: "Group 1", passages: [], names: [] }] };
      await kset("sq:meta:" + code, Q.meta);
      await indexUpdate(code, "setup", true);
      saveResume({ k: "master", code: code });
      stopPoll(); goto("setup");
    } catch (e) { fail(e); }
  }
  async function openSession() {
    try {
      const r = await api("quizStart", { code: Q.code });
      Q.meta = r.meta; setDeadline(r.meta.deadline, r.now); goLive();
    } catch (e) { fail(e); }
  }
  function goLive() { saveResume({ k: "master", code: Q.code }); Q.mon = null; Q.livePools = {}; Q.play = null; Q.sig = null; Q.ui = {}; goto("live"); startPoll(refreshMonitor, 6000); refreshMonitor(); }
  async function refreshMonitor() {
    const r = await api("quizMonitor", { code: Q.code });
    Q.meta = r.meta; Q.uids = r.uids;
    setDeadline(r.meta.status === "active" ? r.meta.deadline : 0, r.now);
    if (r.meta.status === "ended" && Q.screen === "live") {          // the time limit ended the round
      stopPoll(); clearResume(); App.toast("Time is up. The round has ended.");
      await showResults(Q.code); return;
    }
    if (Q.play && r.users[Q.play.userId]) Q.play.user = r.users[Q.play.userId];
    const sig = JSON.stringify([r.users, r.meta.status, r.meta.deadline]);
    if (sig === Q.sig && Q.screen === "live") return;
    Q.sig = sig; Q.mon = r.users; draw();
    if (r.meta.status === "active" && queueItems().some((x) => !x.q)) loadLivePools();
  }
  async function endSession() {
    if (!(await App.confirm({ title: "End the round?", message: "Contestants will no longer be able to answer.", confirmLabel: "End the round", danger: true }))) return;
    try { Q.meta.status = "ended"; await kset("sq:meta:" + Q.code, Q.meta); await indexUpdate(Q.code, "ended"); stopPoll(); clearResume(); setDeadline(0); await showResults(Q.code); } catch (e) { fail(e); }
  }
  async function showResults(code) {
    const r = await api("quizMonitor", { code: code, full: true }, { timeout: 60000 });
    Q.code = code; Q.meta = r.meta; Q.results = r; goto("results");
  }
  async function resume(code) {
    try {
      const m = await kget("sq:meta:" + code);
      if (!m) { App.toast("That round no longer exists."); clearResume(); return; }
      Q.code = code; Q.meta = m; Q.pools = {}; Q.ui = {}; Q.errs = {}; Q.drafts = {}; Q.pk = {};
      if (m.status === "ended") { await showResults(code); return; }
      if (m.status === "setup") { for (const g of m.groups) { if (g.poolId && !Q.pools[g.poolId]) { const p = await kget("sq:pool:" + g.poolId); if (p) Q.pools[g.poolId] = p; } } saveResume({ k: "master", code: code }); stopPoll(); goto("setup"); return; }
      goLive();
    } catch (e) { fail(e); }
  }
  async function reopen() { try { const r = await api("quizStart", { code: Q.code, reopen: true }); Q.meta = r.meta; setDeadline(0); goLive(); } catch (e) { fail(e); } }

  /* ---------- live play ---------- */
  async function loadPlay(code, gid, name, keep) {
    const r = await api("quizPlay", { code: code, gid: gid, name: name });
    const old = keep && Q.play;
    setDeadline(r.status === "active" ? r.deadline : 0, r.now);
    Q.play = { code: code, gid: gid, name: name, timeUp: !!r.timeUp, status: r.status, groupName: r.groupName, passages: r.passages, userId: r.userId, user: r.user, pool: r.pool, draft: old ? old.draft : "" };
  }
  async function pick(code, gid, name) {
    try {
      await loadPlay(code, gid, name); Q.code = code; Q.pending = false;
      Q.sel = firstOpen(playCtx(false).items); saveResume({ k: "play", code: code, gid: gid, name: name });
      if (Q.play.status === "ended") clockStop(); else clockStart(Q.play.user.spentMs);
      stopPoll(); goto("play"); startPoll(refreshPlay, 6000);
    } catch (e) { fail(e); }
  }
  async function refreshPlay() {
    if (!Q.play) return;
    const old = Q.play;
    await loadPlay(old.code, old.gid, old.name, true);
    const p = Q.play, sig = JSON.stringify([p.user.results, p.user.board.length, p.pool && p.pool.status, p.pool && p.pool.questions.length, p.status]);
    if (p.status === "ended") clockStop();
    if (sig === Q.sig) return;
    Q.sig = sig;
    const a = document.activeElement;
    if (a && a.id === "qTyped") return;
    draw();
  }
  async function submit(qId, num, payload) {
    const p = Q.play;
    if (!p || p.user.results[qId] || Q.pending !== false) return;
    if (p.status === "ended") { App.toast("This round has ended."); return; }
    Q.pending = typeof payload.selectedIndex === "number" ? payload.selectedIndex : true; draw();
    try {
      const r = await api("quizSubmit", Object.assign({ code: p.code, gid: p.gid, name: p.name, qId: qId, num: num }, payload));
      p.user.results[qId] = r.result;
      if (r.spentMs != null) clockSync(r.spentMs);
      const q = findQ(qId); if (q && r.reveal) { q.correctIndex = r.reveal.correctIndex; q.a = r.reveal.a; }
      p.draft = ""; Q.sig = null;
    } catch (e) { if (e && e.code === "TIMEUP") { App.toast("Time is up."); refreshPlay().catch(() => {}); } else fail(e); }
    Q.pending = false; draw();
  }
  async function mark(qId, num, verdict) {
    const p = Q.play;
    try {
      const r = await api("quizMark", { code: p.code, gid: p.gid, name: p.name, qId: qId, num: num, verdict: verdict });
      p.user = r.user; Q.revealed = false; Q.sig = null; draw(); refreshMonitor().catch(() => {});
    } catch (e) { fail(e); }
  }
  function speak(text) {
    try { if (!("speechSynthesis" in window)) return; window.speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 0.95; window.speechSynthesis.speak(u); } catch (e) { /* no speech on this phone */ }
  }

  V.quiz = {
    title: "Bible Quiz",
    render() {
      if (!Q.resumed) {
        Q.resumed = true;
        const r = readResume();
        if (r) {
          draw();
          const go = r.k === "solo" ? openSolo(r.id) : r.k === "play" ? pick(r.code, r.gid, r.name) : resume(r.code);
          Promise.resolve(go).catch(() => { clearResume(); toHome(); });
          return;
        }
      }
      if (Q.screen === "home") { draw(); loadHome(); }
      else {
        draw(true);
        if (Q.screen === "live") startPoll(refreshMonitor, 6000); else if (Q.screen === "play") startPoll(refreshPlay, 6000);
      }
    }
  };

  /* ---------- actions ---------- */
  const A = App.actions, C = App.changes, S = App.searches;
  A["q-new"] = () => newSession();
  A["q-refresh"] = () => loadHome();
  A["q-home"] = () => toHome();
  A["q-leave"] = () => toHome();
  A["q-solo-leave"] = () => { clockStop(); toHome(); };
  A["q-history"] = async () => { Q.history = null; stopPoll(); goto("history"); try { Q.history = ((await kget("sq:sessionIndex")) || { sessions: [] }).sessions; } catch (e) { Q.history = []; fail(e); } draw(); };
  A["q-resume"] = (el) => resume(el.dataset.code);
  A["q-solo-new"] = () => { Q.soloSetup.busy = false; stopPoll(); goto("solo-setup"); loadStats().then(() => draw()); };
  A["q-pool"] = () => { stopPoll(); goto("pool"); loadStats().then(() => draw()); };
  A["q-solo-open"] = (el) => openSolo(el.dataset.id).catch(fail);
  A["q-solo-start"] = () => startSolo();
  A["q-solo-again"] = () => { Q.soloSetup = { passages: Q.solo.passages.slice(), count: Math.min(30, [5, 10, 20, 30].find((n) => n >= Q.solo.total) || 10), limitMin: Math.round((Q.solo.limitMs || 0) / 60000), custom: SOLO_PRESETS.indexOf(Math.round((Q.solo.limitMs || 0) / 60000)) === -1, busy: false, msg: "" }; startSolo(); goto("solo-setup"); };
  A["q-solo-finish"] = async () => {
    if (Q.finishing) return;
    Q.finishing = true;
    try {
      await soloSaves;                                                   // let the last answers reach the server
      const v = await api("quizSoloGet", { id: Q.solo.id });
      if (v.status !== "done") { App.toast("Some answers could not be saved yet. Check your connection and tap See my grade again.", { error: true }); return; }
      Q.solo = v; clearResume(); clockStop(); setDeadline(0); Q.ui.review = "all"; goto("solo-result");
      api("quizSoloList").then((r) => { Q.soloList = r.items; }).catch(() => {});
    } catch (e) { fail(e); } finally { Q.finishing = false; }
  };
  A["q-count"] = (el) => { Q.soloSetup.count = +el.dataset.n; draw(); };
  A["q-limit"] = (el) => { Q.soloSetup.limitMin = +el.dataset.n; Q.soloSetup.custom = false; draw(); };
  A["q-limit-custom"] = () => { const st = Q.soloSetup; st.custom = true; if (SOLO_PRESETS.indexOf(st.limitMin || 0) > -1) st.limitMin = 20; draw(); focusId("qCustomLimit"); };
  A["q-extend"] = async (el) => { const mins = +el.dataset.min || 5; try { const r = await api("quizExtend", { code: Q.code, minutes: mins }); Q.meta = r.meta; setDeadline(r.meta.deadline, r.now); App.toast("Added " + plural(mins, "minute") + "."); Q.sig = null; draw(); } catch (e) { fail(e); } };
  A["q-review"] = (el) => { Q.ui.review = el.dataset.f; draw(); };
  A["q-toggle"] = (el) => { Q.ui[el.dataset.key] = !Q.ui[el.dataset.key]; draw(); };
  A["q-pk-chap"] = (el) => {
    const st = pk(el.dataset.pk), n = +el.dataset.n; Q.errs[el.dataset.pk] = "";
    if (!st.start || st.end !== st.start) { st.start = st.end = n; }
    else if (n === st.start) { st.start = st.end = 0; }
    else { st.end = Math.max(n, st.start); st.start = Math.min(n, st.start); }
    draw();
  };
  A["q-pk-whole"] = (el) => { const st = pk(el.dataset.pk); st.start = 1; st.end = chapterCount(st.book); Q.errs[el.dataset.pk] = ""; draw(); };
  A["q-pk-clear"] = (el) => { const st = pk(el.dataset.pk); st.start = st.end = 0; Q.errs[el.dataset.pk] = ""; draw(); };
  A["q-pk-add"] = (el) => {
    const key = el.dataset.pk, p = pickerAdd(key);
    if (!p) { draw(); return; }
    if (key !== "solo") { const g = group(key.slice(2)); if (g.poolId) delete Q.pools[g.poolId]; g.poolId = null; Q.ui["pk-" + g.id] = false; saveMeta(); }
    App.toast("Added " + passageStr(p));
    draw();
  };
  A["q-rm-passage"] = (el) => {
    const t = el.dataset.target;
    if (t === "solo") Q.soloSetup.passages.splice(+el.dataset.i, 1);
    else { const g = group(t.slice(2)); const [rm] = g.passages.splice(+el.dataset.i, 1); if (g.poolId) delete Q.pools[g.poolId]; g.poolId = null; saveMeta(); App.toast("Removed " + passageStr(rm), { actionLabel: "Undo", onAction: () => { g.passages.splice(+el.dataset.i, 0, rm); saveMeta(); draw(); } }); }
    draw();
  };
  A["q-add-group"] = () => { const id = "g" + Math.random().toString(36).slice(2, 7); Q.meta.groups.push({ id: id, name: "Group " + (Q.meta.groups.length + 1), passages: [], names: [] }); saveMeta(); draw(); focusId("q-gn-" + id); };
  A["q-rm-group"] = async (el) => {
    const g = group(el.dataset.gid); if (!g) return;
    if ((g.names.length || g.passages.length) && !(await App.confirm({ title: "Remove " + g.name + "?", message: "Its contestants and passages will be removed too.", confirmLabel: "Remove", danger: true }))) return;
    Q.meta.groups = Q.meta.groups.filter((x) => x.id !== g.id); saveMeta(); draw();
  };
  A["q-add-name"] = (el) => {
    const g = group(el.dataset.gid), key = "nm-" + g.id, raw = Q.drafts[key] || "";
    const have = new Set(g.names.map((n) => n.toLowerCase())), dupes = [];
    raw.split(/[\n,]/).map((s) => s.replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean).forEach((n) => { if (have.has(n.toLowerCase())) dupes.push(n); else if (g.names.length < 60) { have.add(n.toLowerCase()); g.names.push(n); } });
    Q.drafts[key] = ""; Q.errs[key] = dupes.length ? dupes.join(", ") + (dupes.length === 1 ? " is" : " are") + " already in this group." : g.names.length >= 60 ? "A group can have up to 60 contestants." : "";
    saveMeta(); draw(); focusId("q-nm-" + g.id);
  };
  A["q-rm-name"] = (el) => { const g = group(el.dataset.gid); const [rm] = g.names.splice(+el.dataset.i, 1); saveMeta(); App.toast("Removed " + rm, { actionLabel: "Undo", onAction: () => { g.names.splice(+el.dataset.i, 0, rm); saveMeta(); draw(); } }); draw(); };
  A["q-generate"] = () => generateAll();
  A["q-open"] = () => openSession();
  A["q-end"] = () => endSession();
  A["q-reopen"] = () => reopen();
  A["q-pick"] = (el) => pick(el.dataset.code, el.dataset.gid, el.dataset.name);
  A["q-prev"] = () => nav(-1);
  A["q-next"] = () => nav(1);
  A["q-goto"] = (el) => { Q.sel = +el.dataset.i; Q.revealed = false; draw(); };
  A["q-ans"] = (el) => { const k = +el.dataset.i; if (Q.screen === "solo-play") soloAnswer(k); else { const it = currentCtx().items[Q.sel]; submit(it.q.id, it.num, { selectedIndex: k }); } };
  A["q-reveal"] = () => { Q.revealed = !Q.revealed; draw(); };
  A["q-mark"] = (el) => mark(el.dataset.qid, +el.dataset.num, el.dataset.verdict);
  A["q-qmark"] = async (el) => {
    const d = el.dataset;
    try {
      const r = await api("quizMark", { code: Q.code, gid: d.gid, name: d.name, qId: d.qid, num: +d.num, verdict: d.verdict });
      if (Q.play && Q.play.gid === d.gid && Q.play.name === d.name) Q.play.user = r.user;
      Q.sig = null; await refreshMonitor();
    } catch (e) { fail(e); }
  };
  A["q-subj"] = (el) => { const b = $("#qTyped"); submit(el.dataset.qid, +el.dataset.num, { typedAnswer: b ? b.value : "" }); };
  A["q-speak"] = (el) => speak(el.dataset.text);
  A["q-import"] = () => importQuestions();
  S["q-draft"] = (v) => { if (Q.play) Q.play.draft = v; };
  S["q-limit-input"] = (v) => { const n = parseInt(v, 10); Q.soloSetup.limitMin = isNaN(n) ? 0 : n; };
  S["q-rlimit-input"] = (v) => { const n = parseInt(v, 10); Q.meta.limitMin = isNaN(n) ? 0 : Math.max(0, Math.min(240, n)); saveSoon(); };
  S["q-gname"] = (v, t) => { const g = group(t.dataset.gid); if (g && v.trim()) { g.name = v.trim(); saveSoon(); } };
  S["q-nm-draft"] = (v, t) => { Q.drafts["nm-" + t.dataset.gid] = v; Q.errs["nm-" + t.dataset.gid] = ""; };
  C["q-pk-book"] = (t) => { const st = pk(t.dataset.pk); st.book = t.value; st.start = st.end = 0; Q.errs[t.dataset.pk] = ""; draw(); };
  C["q-qmode"] = (t) => { Q.meta.questionMode = t.value; resetPools(); saveMeta(); draw(); };
  C["q-qpp"] = (t) => { Q.meta.questionsPerPool = parseInt(t.value, 10); resetPools(); saveMeta(); draw(); };
  C["q-automark"] = (t) => { Q.meta.autoMark = t.value === "off" ? "off" : t.value === "right" ? "right" : "full"; saveMeta(); draw(); };
  C["q-auto"] = (t) => { Q.meta.autoReveal = t.value === "1"; saveMeta(); };
  C["q-limit"] = (t) => {
    if (t.value === "custom") { Q.ui.customLimit = true; if (ROUND_PRESETS.indexOf(Q.meta.limitMin || 0) > -1) Q.meta.limitMin = 20; saveMeta(); draw(); focusId("q-limit-custom"); return; }
    Q.ui.customLimit = false; Q.meta.limitMin = parseInt(t.value, 10) || 0; saveMeta(); draw();
  };
  C["q-console"] = async (t) => {
    if (!t.value) { Q.play = null; draw(); return; }
    const i = t.value.indexOf("::");
    try { await loadPlay(Q.code, t.value.slice(0, i), t.value.slice(i + 2)); Q.pending = false; Q.revealed = !!Q.meta.autoReveal; Q.sel = firstOpen(playCtx(true).items); draw(); } catch (e) { fail(e); }
  };
  document.addEventListener("keydown", (e) => {
    if (state.route !== "quiz") return;
    const t = e.target, typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    if (e.key === "Enter" && t && t.dataset && t.dataset.enter) { e.preventDefault(); const b = document.querySelector('[data-act="' + t.dataset.enter + '"][data-gid="' + t.dataset.gid + '"]'); if (b) b.click(); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const ctx = currentCtx(); if (!ctx || !ctx.items.length) return;
    if (e.key === "ArrowRight") nav(1);
    else if (e.key === "ArrowLeft") nav(-1);
    else { const k = "abcd".indexOf(e.key.toLowerCase()); const k2 = "1234".indexOf(e.key); const i = k > -1 ? k : k2; const it = ctx.items[Q.sel]; if (i > -1 && it && !it.r && Array.isArray(it.q.options) && ctx.kind !== "console") { if (ctx.kind === "solo") soloAnswer(i); else submit(it.q.id, it.num, { selectedIndex: i }); } }
  });

  /* ---------- import your own questions ---------- */
  async function importQuestions() {
    const out = $("#qImportOut"), file = $("#qFile") && $("#qFile").files[0], mode = $("#qImportMode").value;
    const say = (h) => { if (out) out.innerHTML = h; };
    if (!file) { say('<span class="form-error">Choose a JSON file first.</span>'); return; }
    try {
      const data = JSON.parse(await file.text());
      const items = Array.isArray(data) ? data : data && (data.questions || data.items);
      if (!Array.isArray(items) || !items.length) throw new Error("No questions were found in that file.");
      say("Checking and saving\u2026");
      const r = await api("quizImport", { mode: mode, items: items, book: Array.isArray(data) ? null : data.book || null, chapter: Array.isArray(data) ? null : data.chapter || null }, { timeout: 60000 });
      say('<span class="callout">Done. ' + r.added + " saved, " + r.dup + " already there, " + r.invalid + " skipped, across " + plural(r.chapters, "chapter") + ".</span>");
    } catch (e) { say('<span class="form-error">' + esc(e.message || String(e)) + "</span>"); }
  }
})(window.App);
