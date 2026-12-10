const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { makeEnv } = require("./gas-mock");

const ROOT = path.join(__dirname, "..");
const env = makeEnv();
let passed = 0, failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ok   " + name); }
  catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e.stack || e.message).split("\n").slice(0, 4).join("\n       ")); }
}

function boot(opts) {
  opts = opts || {};
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(/<script src=[^>]*><\/script>/g, "");
  const dom = new JSDOM(html, { url: "https://example.org/coc/", runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.scrollTo = () => {};
  Object.assign(w, { Blob, Response, DecompressionStream, TextDecoder });
  w.App && 0;   // browser features jsdom lacks
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  if (opts.storage) for (const k in opts.storage) w.localStorage.setItem(k, opts.storage[k]);
  w.fetch = (url, o) => {
    const body = JSON.parse(o.body);
    if (w.__offline) return Promise.reject(new TypeError("Failed to fetch"));
    const out = env.call(body.action, body);
    return Promise.resolve({ json: async () => out });
  };
  for (const f of ["core", "pwa", "auth", "views", "admin", "analytics", "duties", "photos", "hymns", "quiz", "main"]) {
    w.eval(fs.readFileSync(path.join(ROOT, "js", f + ".js"), "utf8"));
  }
  return w;
}
const q = (w, s) => w.document.querySelector(s);
const qa = (w, s) => Array.from(w.document.querySelectorAll(s));
function type(w, form, name, value) { form.elements[name].value = value; }
function submit(w, form) { form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true })); }
function click(w, el) { el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true })); }
async function signup(w, name, pass) {
  click(w, q(w, '[data-mode="register"]'));
  const f = q(w, "form.auth-form");
  type(w, f, "name", name); type(w, f, "passcode", pass); type(w, f, "confirm", pass);
  submit(w, f);
  await sleep(250);
}
async function login(w, name, pass) {
  const f = q(w, "form.auth-form");
  type(w, f, "name", name); type(w, f, "passcode", pass);
  submit(w, f);
  await sleep(250);
}
async function confirmYes(w) { await sleep(20); click(w, q(w, "#dialogRoot [data-yes]")); await sleep(250); }
async function goto(w, route) { w.location.hash = "#/" + route; await sleep(60); }




(async () => {
  console.log("hymn files: every PowerPoint format, and names");
  const fixture = (name) => { const b = fs.readFileSync(path.join(__dirname, "fixtures", name)); return { name, type: "", size: b.length, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
  env.call("register", { name: "Quiz Master", passcode: "Gr8ce-2024" }); env.run('CONFIG.OWNER_NAME = "quiz master"'); env.run("makeOwner()");
  const until = async (f, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { try { const v = f(); if (v) return v; } catch (e) { /* not yet */ } await sleep(40); } throw new Error("timed out waiting: " + f); };
  const w = boot(); await login(w, "Quiz Master", "Gr8ce-2024");

  const names = [
    ["-$143 thy Lord.ppt", "143", "thy Lord"], ["143 Thy Lord.pptx", "143", "Thy Lord"], ["Hymn 143 - Thy Lord.pps", "143", "Thy Lord"],
    ["No.143_thy_lord.PPTX", "143", "thy lord"], ["#143) Thy Lord.ppt", "143", "Thy Lord"], ["[143] Thy Lord.pptx", "143", "Thy Lord"],
    ["hymn143 thy lord.ppt", "143", "thy lord"], ["H143 Thy Lord.pot", "143", "Thy Lord"], ["Thy Lord 143.pptx", "143", "Thy Lord"],
    ["Thy Lord - hymn 143.ppt", "143", "Thy Lord"], ["Thy Lord (143).pptx", "143", "Thy Lord"], ["0143 Thy Lord.pptx", "143", "Thy Lord"],
    ["143a Thy Lord.pptx", "143A", "Thy Lord"], ["Copy of 143 Thy Lord (1).pptx", "143", "Thy Lord"], ["143 Thy Lord - Copy.pptx", "143", "Thy Lord"],
    ["2024-05-12 143 Thy Lord.pptx", "143", "Thy Lord"], ["~$143 Thy Lord.ppt", "143", "Thy Lord"], ["143 thy Lord .ppt", "143", "thy Lord"],
    ["143.pptx", "143", ""], ["Thy Lord.pptx", "", "Thy Lord"], ["The 23rd Psalm.pptx", "", "The 23rd Psalm"], ["Song 12.ppt", "12", ""],
    ["Hymn No. 143 Thy Lord.ppt", "143", "Thy Lord"], ["Abide with me 12.ppt", "12", "Abide with me"], ["Hymn 143 Verses 1-3.ppt", "143", "Verses 1-3"],
    ["100 Years.pptx", "100", "Years"], ["Psalm 23.pptx", "23", "Psalm"], ["  --  _143__thy_lord__ .PPS", "143", "thy lord"], ["C:\\music\\143 Thy Lord.ppt", "143", "Thy Lord"],
    ["Thy Lord (Final) 143.pptx", "143", "Thy Lord (Final)"], ["Hymn 143, Thy Lord.pptx", "143", "Thy Lord"], ["143-Thy-Lord.ppsx", "143", "Thy-Lord"]
  ];
  await t("hymn number and title are found in the file name whatever else is around them", async () => {
    const bad = [];
    for (const [file, num, title] of names) { const g = w.App.parseHymnName(file); if (g.number !== num || g.title !== title) bad.push(file + " -> [" + g.number + "] [" + g.title + "] expected [" + num + "] [" + title + "]"); }
    assert.deepStrictEqual(bad, []);
    assert.strictEqual(w.App.parseHymnName("Chorus 5 - Hallelujah.pptx").type, "Chorus");
    assert.strictEqual(w.App.parseHymnName("Chorus 5 - Hallelujah.pptx").number, "5");
  });

  const base = (await w.App.readPptx(fixture("4 Base.pptx")));
  await t("the modern formats all read the same words: .pptx .pptm .ppsx .potx, and a .ppt name on pptx content", async () => {
    assert.strictEqual(base.slides.length, 4); assert.strictEqual(base.media.length, 2); assert.strictEqual(base.skipped, 0);
    for (const f of ["10 Macro.pptm", "8 Slideshow.ppsx", "9 Template.potx", "11 Misnamed.ppt"]) {
      const r = await w.App.readPptx(fixture(f)); assert.deepStrictEqual(Array.from(r.slides), Array.from(base.slides), f); assert.strictEqual(r.media.length, 2, f + " pictures");
    }
  });
  await t("the old binary formats .ppt .pps .pot read the same words, quotes and accents, in slide order", async () => {
    for (const f of ["-$143 thy Lord.ppt", "Hymn 21 - Abide.pps", "No.7_the_template.pot"]) {
      const r = await w.App.readPptx(fixture(f));
      assert.deepStrictEqual(Array.from(r.slides), Array.from(base.slides), f);
      assert.match(r.slides[1], /life\u2019s little day/); assert.match(r.slides[1], /caf\u00e9/);
      assert.strictEqual(r.media.length, 2, f + " should find the two music pictures and ignore the logo repeated on every slide"); assert.strictEqual(r.skipped, 0);
      assert.ok(/\.png$/.test(r.media[0]) && /\.jpg$/.test(r.media[1]), "picture types");
    }
  });
  await t("a file laid out the way PowerPoint writes it: slide-list text, newest edit wins, master text ignored, Latin-1 text", async () => {
    const r = await w.App.readPptx(fixture("Powerpoint style.ppt"));
    assert.deepStrictEqual(Array.from(r.slides), ["Abide with me\nLine one\nLine two\u2019s\nsoft break\nExtra textbox on slide 1", "Second slide text\nwith latin1 caf\u00e9"]);
  });
  await t("a password-protected PowerPoint says so plainly", async () => {
    await assert.rejects(() => w.App.readPptx(fixture("Password protected.ppt")), /has a password/);
  });
  await t("things that are not presentations are refused with a plain reason", async () => {
    await assert.rejects(() => w.App.readPptx(fixture("Notes.ppt")), /isn't a PowerPoint presentation/);   // a real Word file named .ppt
    await assert.rejects(() => w.App.readPptx(fixture("old.ppt")), /isn't a PowerPoint/);
    await assert.rejects(() => w.App.readPptx({ name: "x.ppt", arrayBuffer: async () => new ArrayBuffer(0) }), /isn't a PowerPoint/);
    const cut = fs.readFileSync(path.join(__dirname, "fixtures", "-$143 thy Lord.ppt")).subarray(0, 30000);   // a damaged, cut-off file must not hang or crash the app
    const r = await w.App.readPptx({ name: "cut.ppt", arrayBuffer: async () => cut.buffer.slice(cut.byteOffset, cut.byteOffset + cut.byteLength) }).then(() => "read", (e) => e.message);
    assert.ok(typeof r === "string");
  });
  await t("a whole mixed batch is uploaded: numbers and titles come from the names, old music pictures are kept", async () => {
    w.App.shrinkPicture = async (bytes) => ({ mime: "image/png", b64: Buffer.from(bytes).toString("base64") });
    await goto(w, "hymns"); click(w, q(w, "[data-act=hymn-import]")); await sleep(30);
    assert.match(q(w, "#impFiles").getAttribute("accept"), /\.ppt\b.*\.pps\b.*\.pot\b/); assert.match(q(w, "#impFiles").getAttribute("accept"), /\.pptm/);
    const files = ["-$143 thy Lord.ppt", "Hymn 21 - Abide.pps", "No.7_the_template.pot", "8 Slideshow.ppsx", "9 Template.potx", "Notes.ppt"].map(fixture);
    await w.App.changes["imp-files"]({ files: files, value: "x" }); await sleep(100);
    const rows = qa(w, ".imp-row"), rowFor = (n) => rows.find((r) => r.textContent.includes(n));
    assert.strictEqual(rows.length, 6);
    const a = rowFor("-$143 thy Lord.ppt"); assert.strictEqual(a.querySelector(".imp-num").value, "143"); assert.strictEqual(a.querySelector(".imp-title").value, "thy Lord"); assert.match(a.textContent, /4 slides, 2 music pictures/);
    assert.strictEqual(rowFor("Hymn 21").querySelector(".imp-num").value, "21"); assert.strictEqual(rowFor("No.7_the").querySelector(".imp-num").value, "7");
    assert.ok(rowFor("Notes.ppt").classList.contains("has-warn") && /isn't a PowerPoint/.test(rowFor("Notes.ppt").textContent));
    assert.match(q(w, "#impSave").textContent, /Save 5 songs/);
    click(w, q(w, "#impSave")); await sleep(1500);
    const list = env.call("bootstrap", { token: w.App.state.token }).data.Hymns;
    const h143 = list.find((h) => h.Number === "143"); assert.ok(h143 && h143.Title === "thy Lord" && h143.Pics === 2, JSON.stringify(h143));
    assert.deepStrictEqual(list.map((h) => h.Number).sort((x, y) => x - y), ["7", "8", "9", "21", "143"], JSON.stringify(list.map((h) => [h.Number, h.Title])));
    const words = env.call("getHymns", { token: w.App.state.token, ids: [h143.ID] }).data[0].Lyrics;
    assert.match(words, /O Thou who changest not/); assert.strictEqual([...words.matchAll(/\[\[img:/g)].length, 2);
  });
  await t("faster upload: songs are prepared side by side, pictures go in one request per song, everything is saved in one request", async () => {
    const calls = [], orig = w.App.api; let inflight = 0, maxIn = 0;
    w.App.api = async (action, ...rest) => { calls.push(action); inflight++; maxIn = Math.max(maxIn, inflight); await sleep(40); try { return await orig(action, ...rest); } finally { inflight--; } };
    try {
      for (const h of env.call("bootstrap", { token: w.App.state.token }).data.Hymns) env.call("delete", { token: w.App.state.token, sheet: "Hymns", id: h.ID });
      await w.App.sync(); await goto(w, "hymns"); click(w, q(w, "[data-act=hymn-import]")); await sleep(30); calls.length = 0;
      const files = ["-$143 thy Lord.ppt", "Hymn 21 - Abide.pps", "No.7_the_template.pot", "8 Slideshow.ppsx", "9 Template.potx"].map(fixture);
      await w.App.changes["imp-files"]({ files: files, value: "x" }); await sleep(100);
      click(w, q(w, "#impSave")); await until(() => env.call("bootstrap", { token: w.App.state.token }).data.Hymns.length === 5, 20000); await sleep(500);
      assert.strictEqual(calls.filter((c) => c === "uploadImages").length, 5, "one picture request per song (2 pictures each)");
      assert.strictEqual(calls.filter((c) => c === "addHymns").length, 1, "all five songs saved in one request");
      assert.ok(maxIn >= 2, "requests ran side by side (most at once: " + maxIn + ")");
      assert.strictEqual(env.call("bootstrap", { token: w.App.state.token }).data.Hymns.length, 5);
    } finally { w.App.api = orig; }
  });
  await t("replacing songs that already exist is one request, not one per song", async () => {
    const calls = [], orig = w.App.api;
    w.App.api = async (action, ...rest) => { calls.push(action); return orig(action, ...rest); };
    try {
      await goto(w, "hymns"); click(w, q(w, "[data-act=hymn-import]")); await sleep(30);
      const files = ["-$143 thy Lord.ppt", "Hymn 21 - Abide.pps", "No.7_the_template.pot"].map(fixture);
      await w.App.changes["imp-files"]({ files: files, value: "x" }); await sleep(100);
      const rep = q(w, "#impReplace"); assert.ok(rep, "the Replace option is offered for songs already in the book"); rep.checked = true; rep.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(50);
      calls.length = 0; click(w, q(w, "#impSave")); await until(() => calls.includes("updateHymns"), 20000); await sleep(500);
      assert.strictEqual(calls.filter((c) => c === "updateHymns").length, 1); assert.strictEqual(calls.filter((c) => c === "update").length, 0);
      assert.strictEqual(env.call("bootstrap", { token: w.App.state.token }).data.Hymns.length, 5, "replaced, not duplicated");
    } finally { w.App.api = orig; }
  });
  await t("editing a hymn: the change shows and the form can close before the server has answered", async () => {
    const h = w.App.state.data.Hymns.find((x) => x.Number === "143"); assert.ok(h);
    const origFetch = w.fetch; let release; const gate = new Promise((r) => { release = r; });
    w.fetch = async (...a) => { await gate; return origFetch(...a); };
    let ret = null;
    const p = w.App.saveRecord("Hymns", h.ID, { Number: "143", Title: "Changed at once", Type: h.Type, Lyrics: "new words" }, { fast: true }).then((v) => { ret = v; });
    await sleep(30);
    assert.strictEqual(ret, true, "saveRecord returned without waiting for the network");
    assert.strictEqual(w.App.byId("Hymns", h.ID).Title, "Changed at once", "the list already shows the change");
    release(); w.fetch = origFetch; await sleep(600);
    assert.strictEqual(env.call("bootstrap", { token: w.App.state.token }).data.Hymns.find((x) => x.ID === h.ID).Title, "Changed at once", "and the server got it");
  });
  await t("if a fast edit is refused by the server, the person is told and the old words come back", async () => {
    const h = w.App.state.data.Hymns.find((x) => x.Number === "21"), before = h.Title; let told = null;
    const origToast = w.App.toast; w.App.toast = (m, o) => { if (o && o.error) told = m; };
    await w.App.saveRecord("Hymns", h.ID, { Number: "bad number!!", Title: "Should not stay", Type: h.Type, Lyrics: "x" }, { fast: true });
    await until(() => told, 8000); await sleep(700);
    w.App.toast = origToast;
    assert.ok(told, "an error was shown"); assert.strictEqual(w.App.byId("Hymns", h.ID).Title, before, "the screen went back to what the server has");
  });
  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
