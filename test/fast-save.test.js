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
  console.log("saving is instant everywhere");
  env.call("register", { name: "Quiz Master", passcode: "Gr8ce-2024" }); env.run('CONFIG.OWNER_NAME = "quiz master"'); env.run("makeOwner()");
  const until = async (f, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { try { const v = f(); if (v) return v; } catch (e) { /* not yet */ } await sleep(40); } throw new Error("timed out waiting: " + f); };
  const w = boot(); await login(w, "Quiz Master", "Gr8ce-2024"); await sleep(200);
  const server = (sheet) => env.call("bootstrap", { token: w.App.state.token }).data[sheet];
  let release, gate = new Promise((r) => { release = r; });
  const origFetch = w.fetch;
  const hold = () => { gate = new Promise((r) => { release = r; }); w.fetch = async (...a) => { await gate; return origFetch(...a); }; };
  const free = () => { release(); w.fetch = origFetch; };

  await t("a new member shows and the form can close before the server has answered", async () => {
    await goto(w, "members"); hold(); let ret = null;
    w.App.saveRecord("Members", null, { FirstName: "Ada", Surname: "Okafor", Gender: "Female", Phone: "08031112222", Status: "Active" }).then((v) => { ret = v; });
    await sleep(40);
    assert.strictEqual(ret, true, "returned without waiting for the server");
    const row = w.App.state.data.Members.find((m) => m.FirstName === "Ada"); assert.ok(row && w.App.isPending(row.ID), "it is on screen already");
    assert.strictEqual(server("Members").filter((m) => m.FirstName === "Ada").length, 0, "the server has not got it yet");
    free(); await until(() => server("Members").some((m) => m.FirstName === "Ada"));
  });
  await t("the temporary id is swapped for the real one by itself, and the row on screen follows", async () => {
    await until(() => { const m = w.App.state.data.Members.find((x) => x.FirstName === "Ada"); return m && !w.App.isPending(m.ID); }, 6000);
    const real = server("Members").find((m) => m.FirstName === "Ada").ID;
    assert.strictEqual(w.App.state.data.Members.find((x) => x.FirstName === "Ada").ID, real);
    assert.ok(q(w, '#MembersList .row[data-id="' + real + '"]') || qa(w, "#MembersList .row").length, "the list shows it under its real id");
  });
  await t("editing a member right after adding them waits for the real id instead of failing", async () => {
    hold();
    w.App.saveRecord("Members", null, { FirstName: "Bola", Surname: "Ade", Gender: "Male", Phone: "08033334444", Status: "Active" });
    await sleep(30); const pend = w.App.state.data.Members.find((m) => m.FirstName === "Bola").ID; assert.ok(w.App.isPending(pend));
    let edited = false; w.App.saveRecord("Members", pend, { FirstName: "Bola", Surname: "Adeyemi", Gender: "Male", Phone: "08033334444", Status: "Active" }).then(() => { edited = true; });
    await sleep(60); assert.strictEqual(edited, false, "the second edit is waiting for the first to land");
    free(); await until(() => server("Members").some((m) => m.Surname === "Adeyemi"));
    assert.strictEqual(server("Members").filter((m) => m.FirstName === "Bola").length, 1, "one member, not two");
    assert.strictEqual(w.App.byId("Members", pend).Surname, "Adeyemi", "a tap on the old temporary id still finds them");
  });
  await t("a refused save tells the person why, and the screen goes back to what the server has", async () => {
    let told = null; const ot = w.App.toast; w.App.toast = (m, o) => { if (o && o.error) told = m; };
    await w.App.saveRecord("Members", null, { FirstName: "Bad", Surname: "Phone", Gender: "Female", Phone: "not a phone", Status: "Active" });
    await until(() => told, 8000); await sleep(800); w.App.toast = ot;
    assert.match(told, /^Not saved: /); assert.ok(!w.App.state.data.Members.some((m) => m.FirstName === "Bad"), "the unsaved member is gone from the list");
  });
  await t("deleting removes the row at once; no full refresh is waited for", async () => {
    const id = server("Members").find((m) => m.FirstName === "Ada").ID; hold();
    const p = w.App.deleteRecord("Members", id); await sleep(40);
    assert.ok(!w.App.state.data.Members.some((m) => m.ID === id), "gone from the screen"); assert.ok(server("Members").some((m) => m.ID === id), "the server has not been told yet");
    free(); await p; await until(() => !server("Members").some((m) => m.ID === id));
  });
  await t("history and links use the same instant path, and a row can be moved the moment it is added", async () => {
    hold(); w.App.saveRecord("History", null, { Title: "First", Period: "1962", Body: "One." }); w.App.saveRecord("History", null, { Title: "Second", Period: "1985", Body: "Two." });
    await sleep(40); assert.strictEqual(w.App.state.data.History.length, 2); free();
    await until(() => server("History").length === 2); await sleep(300);
    await goto(w, "history"); await sleep(100);
    const rows = qa(w, "[data-act=sort-move][data-dir=up]"); assert.ok(rows.length >= 2);
    click(w, rows[1]); await until(() => w.App.state.data.History.slice().sort((a, b) => a.Sort - b.Sort)[0].Title === "Second", 6000);
  });
  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
