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
  console.log("countdown on screen");
  env.call("register", { name: "Quiz Master", passcode: "Gr8ce-2024" }); env.run('CONFIG.OWNER_NAME = "quiz master"'); env.run("makeOwner()");
  env.call("register", { name: "Grace Okon", passcode: "Gr8ce-2024" }); env.call("register", { name: "Daniel Eze", passcode: "Gr8ce-2024" });
  env.run('PropertiesService.getScriptProperties().setProperty("GEMINI_API_KEY","k")');
  let n = 0;
  env.ctx.UrlFetchApp = { fetch: (url, o) => { n++; const pr = JSON.parse(o.payload).contents[0].parts[0].text, m = pr.match(/Scope: (.+?) chapter (\d+) ONLY/), want = parseInt((pr.match(/Write exactly (\d+) NEW/) || [0, 10])[1], 10), items = [];
    for (let i = 0; i < want; i++) items.push({ q: "Q" + n + "-" + i + " " + m[1] + m[2], options: ["A" + i, "B" + i, "C" + i, "D" + i], correctIndex: i % 4, ref: m[1] + " " + m[2] + ":" + (i + 1) });
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(items) }] } }] }) }; } };
  const shift = (ms) => env.run("(function(){ if(!globalThis.__realNow) globalThis.__realNow = Date.now; var off = " + ms + "; Date.now = function(){ return globalThis.__realNow() + off; }; })()");
  shift(0);
  const until = async (f, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { try { const v = f(); if (v) return v; } catch (e) { /* not yet */ } await sleep(40); } throw new Error("timed out waiting: " + f); };
  const text = (w, s) => (q(w, s) || { textContent: "" }).textContent;
  const mins = (w) => { const m = text(w, "#qCountdown").match(/^(\d+):(\d\d)$/); return m ? +m[1] + m[2] / 60 : -1; };
  const admin = env.call("login", { name: "Quiz Master", passcode: "Gr8ce-2024" }).token, A = (a, p) => env.call(a, Object.assign({ token: admin }, p || {}));
  const code = "TIMES", poolId = "pool_TIMES_obj_x";
  const questions = Array.from({ length: 6 }, (_, i) => ({ id: "q" + i, q: "Question " + i + "?", options: ["a", "b", "c", "d"], correctIndex: 1, a: "b", ref: "Jonah 1:" + (i + 1), src: "Jonah", book: "Jonah", chapter: 1 }));
  A("quizSave", { key: "sq:pool:" + poolId, value: { poolId, status: "ready", target: 6, passages: [], questions } });
  A("quizSave", { key: "sq:meta:" + code, value: { code, status: "setup", limitMin: 5, groups: [{ id: "g1", name: "Youth", passages: [{ book: "Jonah", start: 1, end: 1 }], names: ["Grace"], poolId }] } });
  A("quizSave", { key: "sq:sessionIndex", value: { sessions: [{ code, createdAt: Date.now(), status: "setup" }] } });
  assert.ok(A("quizStart", { code }).success);

  const M = boot(); await login(M, "Quiz Master", "Gr8ce-2024"); const P = boot(); await login(P, "Grace Okon", "Gr8ce-2024");
  await t("the quiz master sets a time limit for a round in setup", async () => {
    await goto(M, "quiz"); await until(() => q(M, '[data-act="q-new"]')); click(M, q(M, '[data-act="q-new"]')); await until(() => q(M, '[data-change="q-limit"]'));
    const sel = q(M, '[data-change="q-limit"]'); assert.deepStrictEqual([...sel.options].map((o) => o.textContent), ["No limit", "5 minutes", "10 minutes", "15 minutes", "20 minutes", "30 minutes", "45 minutes", "60 minutes", "Custom\u2026"]);
    sel.value = "15"; sel.dispatchEvent(new M.Event("change", { bubbles: true })); await sleep(300);
    const s = env.call("quizGet", { token: admin, key: [...Object.keys({})][0] || "sq:sessionIndex" }).data.sessions[0]; assert.ok(s);
    click(M, q(M, '[data-act="q-leave"]')); await until(() => q(M, '[data-act="q-solo-new"]'));
  });
  await t("a contestant sees the time left counting down next to the stopwatch", async () => {
    await goto(P, "quiz"); await until(() => q(P, '[data-act="q-pick"]')); click(P, q(P, '[data-act="q-pick"]')); await until(() => q(P, "#qCountdown"));
    assert.ok(mins(P) > 4.5 && mins(P) <= 5, "about five minutes left: " + text(P, "#qCountdown")); assert.match(text(P, ".q-prog"), /left/);
    const first = text(P, "#qCountdown"); await sleep(2300); assert.notStrictEqual(text(P, "#qCountdown"), first, "it counts down");
  });
  await t("the quiz master sees the countdown on the live screen and can add five minutes", async () => {
    await goto(M, "quiz"); await until(() => q(M, '[data-act="q-resume"][data-code="TIMES"]')); click(M, q(M, '[data-act="q-resume"][data-code="TIMES"]'));
    await until(() => q(M, ".q-deadline")); assert.ok(mins(M) > 4.5 && mins(M) <= 5);
    assert.deepStrictEqual(qa(M, '[data-act="q-extend"]').map((b) => b.dataset.min), ["1", "5", "10"], "choose how much time to add");
    click(M, q(M, '[data-act="q-extend"][data-min="5"]')); await until(() => mins(M) > 9.5); assert.ok(mins(M) <= 10, text(M, "#qCountdown"));
  });
  await t("when time is up the contestant is told, cannot answer, and the quiz master lands on results", async () => {
    shift(20 * 60000);
    click(P, qa(P, '[data-act="q-ans"]')[0]);
    await until(() => /Time is up\. The round has ended/.test(P.document.body.textContent), 10000); assert.ok(!q(P, '[data-act="q-ans"]'), "answer buttons are gone");
    await until(() => /Results/.test(text(M, ".page-title")), 15000); assert.match(M.document.body.textContent, /Youth|Grace/);
    shift(0);
  });

  /* ---- personal quiz with a limit ---- */
  const S = boot(); await login(S, "Daniel Eze", "Gr8ce-2024");
  const dan = env.call("login", { name: "Daniel Eze", passcode: "Gr8ce-2024" }).token;
  for (let i = 0; i < 2; i++) A("quizWriteBatch", { book: "Obadiah", chapter: 1, need: 15, count: 20 });
  await t("a personal quiz can be given a time limit in its setup", async () => {
    await goto(S, "quiz"); await until(() => q(S, '[data-act="q-solo-new"]')); click(S, q(S, '[data-act="q-solo-new"]')); await until(() => q(S, ".q-picker"));
    assert.strictEqual(qa(S, '[data-act="q-limit"]').length, 5); assert.strictEqual(q(S, '[data-act="q-limit"][data-n="0"]').getAttribute("aria-checked"), "true");
    choose = (w, el, v) => { el.value = v; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
    choose(S, q(S, '[data-change="q-pk-book"]'), "Obadiah"); await until(() => qa(S, ".q-chap").length === 1); click(S, qa(S, ".q-chap")[0]); click(S, q(S, '[data-act="q-pk-add"]')); await until(() => /Obadiah 1/.test(text(S, ".q-chips")));
    click(S, q(S, '[data-act="q-count"][data-n="5"]')); click(S, q(S, '[data-act="q-limit"][data-n="5"]')); await until(() => /ends by itself/.test(text(S, ".q-screen")));
    click(S, q(S, '[data-act="q-solo-start"]')); await until(() => /Question 1 of 5/.test(S.document.body.textContent), 40000);
    assert.ok(mins(S) > 4.5 && mins(S) <= 5, text(S, "#qCountdown"));
  });
  await t("answering after time runs out ends the quiz and grades it, naming what was left", async () => {
    click(S, qa(S, '[data-act="q-ans"]')[0]); await until(() => q(S, ".q-fb"));
    shift(10 * 60000); click(S, q(S, '[data-act="q-next"]')); await until(() => qa(S, '[data-act="q-ans"]').length === 4); click(S, qa(S, '[data-act="q-ans"]')[0]);
    await until(() => /Your grade/.test(text(S, ".page-title")), 10000).catch((e) => { console.log("SCREEN:", text(S, ".q-screen").replace(/\s+/g, " ").slice(0, 300)); throw e; }); shift(0);
    assert.match(text(S, ".q-screen"), /Time ran out\./); assert.match(text(S, ".q-screen"), /4 questions were not answered/);
    assert.ok(qa(S, ".q-review li").length === 5 && /Not answered/.test(text(S, ".q-review")), "unanswered questions are in the review with their answers");
    click(S, q(S, '[data-act="q-home"]')); await until(() => /My recent quizzes/.test(text(S, ".q-screen"))); assert.match(text(S, ".q-screen"), /time ran out/);
  });

  await t("a custom time for a personal quiz: type any number of minutes, with a clear refusal when it is not valid", async () => {
    await until(() => q(S, '[data-act="q-solo-new"]')); click(S, q(S, '[data-act="q-solo-new"]')); await until(() => q(S, ".q-picker"));
    choose(S, q(S, '[data-change="q-pk-book"]'), "Obadiah"); await until(() => qa(S, ".q-chap").length === 1); click(S, qa(S, ".q-chap")[0]); click(S, q(S, '[data-act="q-pk-add"]')); await until(() => /Obadiah 1/.test(text(S, ".q-chips")));
    click(S, q(S, '[data-act="q-count"][data-n="5"]')); click(S, q(S, '[data-act="q-limit-custom"]')); await until(() => q(S, "#qCustomLimit"));
    { const e0 = q(S, "#qCustomLimit"); assert.strictEqual(e0.value, "20", "a sensible starting value is filled in"); e0.value = ""; e0.dispatchEvent(new S.Event("input", { bubbles: true })); }
    click(S, q(S, '[data-act="q-solo-start"]')); await sleep(200); assert.match(text(S, "#toasts"), /between 1 and 180/, "no minutes typed: refused");
    const inp = q(S, "#qCustomLimit"); inp.value = "7"; inp.dispatchEvent(new S.Event("input", { bubbles: true }));
    click(S, q(S, '[data-act="q-solo-start"]')); await until(() => /Question 1 of 5/.test(S.document.body.textContent), 40000);
    assert.ok(mins(S) > 6.4 && mins(S) <= 7, "seven minutes: " + text(S, "#qCountdown"));
  });
  await t("a custom time for a round, and the question pool shows what is saved", async () => {
    click(S, q(S, '[data-act="q-solo-leave"]')); await until(() => q(S, '[data-act="q-solo-new"]'));
    await until(() => /Question pool/.test(text(S, ".q-poolcard")) && /questions saved/.test(text(S, ".q-poolcard")));
    click(S, q(S, '[data-act="q-pool"]')); await until(() => /Obadiah/.test(text(S, ".q-screen"))); assert.match(text(S, ".q-screen"), /Ch 1 \u00b7 \d+/); assert.match(text(S, ".q-screen"), /Every question that has ever been written/);
    await goto(M, "quiz"); if (q(M, '[data-act="q-home"]')) click(M, q(M, '[data-act="q-home"]')); await until(() => q(M, '[data-act="q-new"]')); click(M, q(M, '[data-act="q-new"]')); await until(() => q(M, '[data-change="q-limit"]'));
    const sel = q(M, '[data-change="q-limit"]'); sel.value = "custom"; sel.dispatchEvent(new M.Event("change", { bubbles: true })); await until(() => q(M, "#q-limit-custom"));
    const i2 = q(M, "#q-limit-custom"); i2.value = "25"; i2.dispatchEvent(new M.Event("input", { bubbles: true })); await sleep(1200);
    const sc = text(M, ".q-code"); assert.strictEqual(env.call("quizGet", { token: admin, key: "sq:meta:" + sc }).data.limitMin, 25, "25 minutes saved on the round");
  });
  await t("writing questions for a passage that is already in the pool uses the saved ones and writes nothing", async () => {
    const gid = q(M, ".q-group input[data-gid]").dataset.gid, calls = n;
    click(M, q(M, '[data-act="q-toggle"][data-key="pk-' + gid + '"]')); await until(() => q(M, ".q-picker"));
    choose(M, q(M, '[data-change="q-pk-book"]'), "Obadiah"); await until(() => qa(M, ".q-chap").length === 1); click(M, qa(M, ".q-chap")[0]); click(M, q(M, '[data-act="q-pk-add"]')); await until(() => /Obadiah 1/.test(text(M, ".q-chips")));
    const nm = q(M, "#q-nm-" + gid); nm.value = "Grace"; nm.dispatchEvent(new M.Event("input", { bubbles: true })); click(M, q(M, '[data-act="q-add-name"]')); await until(() => /Grace/.test(text(M, ".q-group")));
    const sel = q(M, '[data-change="q-qpp"]'); sel.value = "20"; sel.dispatchEvent(new M.Event("change", { bubbles: true })); await sleep(100);
    click(M, q(M, '.q-bar [data-act="q-generate"]')); await until(() => q(M, '.q-bar [data-act="q-open"]'), 20000);
    assert.strictEqual(n, calls, "Gemini was not called: the questions were already saved");
  });
  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
