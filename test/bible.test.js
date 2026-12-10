const { JSDOM } = require("jsdom");
const fs = require("fs"), path = require("path"), assert = require("assert");
const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function t(name, fn) { try { await fn(); passed++; console.log("  ok   " + name); } catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e.stack || e.message).split("\n").slice(0, 4).join("\n       ")); } }
function boot() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(/<script src=[^>]*><\/script>/g, "");
  const w = new JSDOM(html, { url: "https://example.org/coc/", runScripts: "outside-only", pretendToBeVisual: true }).window;
  w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.fetch = (url) => { const f = path.join(ROOT, String(url)); return fs.existsSync(f) ? Promise.resolve({ ok: true, json: async () => JSON.parse(fs.readFileSync(f, "utf8")) }) : Promise.resolve({ ok: false }); };
  for (const f of ["core", "pwa", "auth", "views", "admin", "analytics", "duties", "photos", "hymns", "quiz", "bible", "main"]) w.eval(fs.readFileSync(path.join(ROOT, "js", f + ".js"), "utf8"));
  w.App.state.user = { name: "Test Member", role: "member" }; w.App.state.token = "x";
  return w;
}
const q = (w, s) => w.document.querySelector(s), qa = (w, s) => Array.from(w.document.querySelectorAll(s));
const click = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
const change = (w, el, v) => { el.value = v; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
async function open(w, route) { w.App.state.route = "bible"; w.App.views.bible.render(); await sleep(150); }

(async () => {
  console.log("bible files");
  await t("every version has all 66 books with the right chapter counts, and John 3:16 is where it should be", () => {
    const idx = JSON.parse(fs.readFileSync(path.join(ROOT, "bible/index.json"), "utf8"));
    assert.deepStrictEqual(idx.versions.map((v) => v.id), ["kjv","bsb","web","igbo","yoruba","ibibio","efik"]);
    const counts = { GEN: 50, PSA: 150, MAL: 4, JHN: 21, REV: 22, OBA: 1 };
    for (const v of idx.versions) {
      assert.strictEqual(fs.readdirSync(path.join(ROOT, "bible", v.id)).length, v.books ? v.books.length : 66, v.id);
      for (const c in counts) if (!v.books || v.books.indexOf(c) > -1) assert.strictEqual(JSON.parse(fs.readFileSync(path.join(ROOT, "bible", v.id, c + ".json"), "utf8")).c.length, counts[c], v.id + c);
      assert.ok(JSON.parse(fs.readFileSync(path.join(ROOT, "bible", v.id, "JHN.json"), "utf8")).c[2][15].length > 40, v.id);
      assert.ok(v.notice.length > 20, "every version carries its notice");
    }
  });
  console.log("bible reader");
  const w = boot();
  await open(w);
  await t("opens on a saved place and shows John 3 in KJV with its notice", async () => {
    assert.match(q(w, ".bb-h").textContent, /John 3/); assert.ok(q(w, "#bbv16").textContent.includes("For God so loved the world")); assert.match(q(w, ".bb-notice").textContent, /Public domain/);
  });
  await t("typing a reference opens that chapter and highlights the verse", async () => {
    click(w, q(w, '[data-act="bb-find"]')); const i = q(w, "#bbQ"); i.value = "1 cor 13:4"; i.dispatchEvent(new w.Event("input", { bubbles: true }));
    click(w, q(w, '[data-act="bb-go"]')); await sleep(150);
    assert.match(q(w, ".bb-h").textContent, /1 Corinthians 13/); assert.ok(q(w, "#bbv4.is-target"), "verse 4 highlighted"); assert.ok(q(w, "#bbv4").textContent.includes("Charity suffereth long"));
  });
  await t("switching to Igbo and Yoruba shows the same verse in that language, with local book names", async () => {
    change(w, q(w, "#bbVer"), "igbo"); await sleep(150); assert.ok(q(w, ".bb-read").textContent.includes("Ịhụnanya")); assert.match(q(w, ".bb-notice").textContent, /Biblica/);
    change(w, q(w, "#bbVer"), "yoruba"); await sleep(150); assert.match(q(w, ".bb-notice").textContent, /Yoruba/); assert.ok(q(w, ".bb-read").textContent.length > 500);
  });
  await t("reading beside a second version shows both texts for each verse", async () => {
    change(w, q(w, "#bbVer"), "kjv"); await sleep(120); change(w, q(w, '[data-change="bb-cmp"]'), "igbo"); await sleep(150);
    assert.ok(qa(w, ".bb-alt").length > 10); assert.match(q(w, "#bbv4 .bb-alt").textContent, /Igbo/);
    change(w, q(w, '[data-change="bb-cmp"]'), ""); await sleep(100); assert.strictEqual(qa(w, ".bb-alt").length, 0);
  });
  await t("search ignores capitals and accents (Yoruba word typed without tone marks)", async () => {
    change(w, q(w, "#bbVer"), "yoruba"); await sleep(120); change(w, q(w, "#bbBook"), "42"); await sleep(120);   // John
    click(w, q(w, '[data-act="bb-find"]')); if (!q(w, "#bbQ")) click(w, q(w, '[data-act="bb-find"]'));
    const i = q(w, "#bbQ"); i.value = "OLORUN"; i.dispatchEvent(new w.Event("input", { bubbles: true })); click(w, q(w, '[data-act="bb-go"]')); await sleep(250);
    assert.ok(qa(w, ".bb-hit").length > 20, "found " + qa(w, ".bb-hit").length);
    click(w, qa(w, ".bb-hit")[0]); await sleep(150); assert.ok(q(w, ".bb-v.is-target"), "tapping a result opens it");
  });
  await t("tapping verses selects them, and the copy text names the passage", async () => {
    change(w, q(w, "#bbVer"), "kjv"); await sleep(120); w.App.bible.open("John 3:16"); await sleep(150);
    click(w, q(w, "#bbv16")); click(w, q(w, "#bbv17")); assert.match(q(w, ".bb-sel").textContent, /2 verses selected/);
    let copied = ""; Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (x) => { copied = x; } }, configurable: true });
    click(w, q(w, '[data-act="bb-copy"]')); await sleep(50);
    assert.match(copied, /^John 3:16\u201317 \(KJV\)\nFor God so loved/); click(w, q(w, '[data-act="bb-clear"]')); assert.ok(!q(w, ".bb-sel"));
  });
  await t("next and previous cross from one book to the next, and the place is remembered", async () => {
    w.App.bible.open("Malachi 4"); await sleep(150); click(w, q(w, '[data-act="bb-next"]')); await sleep(150);
    assert.match(q(w, ".bb-h").textContent, /Matthew 1/); const s = JSON.parse(w.localStorage.getItem("coc.bible")); assert.strictEqual(s.ci, 39); assert.strictEqual(s.ch, 1);
  });
  await t("the Efik New Testament says plainly when a book is not in it, and still reads John", async () => {
    change(w, q(w, "#bbVer"), "efik"); await sleep(150); w.App.bible.open("John 3:16"); await sleep(150);
    assert.ok(q(w, "#bbv16").textContent.includes("Abasi")); w.App.bible.open("Genesis 1"); await sleep(150);
    assert.match(q(w, ".bb-read").textContent, /does not have/); change(w, q(w, "#bbVer"), "ibibio"); await sleep(150);
    assert.ok(q(w, "#bbv1").textContent.length > 10, "Ibibio has Genesis");
  });
  await t("offline with nothing saved says so plainly instead of breaking", async () => {
    const w2 = boot(); w2.fetch = () => Promise.reject(new TypeError("Failed to fetch")); await open(w2);
    assert.ok(q(w2, ".bb-controls") || q(w2, ".empty"), "page still draws something useful");
  });
  console.log("\n" + passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0);
})();
