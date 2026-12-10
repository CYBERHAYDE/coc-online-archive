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
  console.log("bible quiz screens");
  env.call("register", { name: "Quiz Master", passcode: "Gr8ce-2024" });
  env.run('CONFIG.OWNER_NAME = "quiz master"'); env.run("makeOwner()");
  env.call("register", { name: "Grace Okon", passcode: "Gr8ce-2024" });
  env.call("register", { name: "Daniel Eze", passcode: "Gr8ce-2024" });
  env.run('PropertiesService.getScriptProperties().setProperty("GEMINI_API_KEY","k")');
  let n = 0;
  env.ctx.UrlFetchApp = { fetch: (url, o) => {
    n++; const prompt = JSON.parse(o.payload).contents[0].parts[0].text; const m = prompt.match(/Scope: (.+?) chapter (\d+) ONLY/); const items = [];
    for (let i = 0; i < 10; i++) items.push({ q: "Question " + n + "-" + i + " about " + m[1] + " " + m[2] + "?", options: ["A" + i, "B" + i, "C" + i, "D" + i], correctIndex: i % 4, ref: m[1] + " " + m[2] + ":" + (i + 1) });
    items[0].correctIndex = 9;
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(items) }] } }] }) };
  } };
  const until = async (f, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { try { const v = f(); if (v) return v; } catch (e) { /* not yet */ } await sleep(40); } throw new Error("timed out waiting: " + f); };
  const type = (w, el, v) => { el.value = v; el.dispatchEvent(new w.Event("input", { bubbles: true })); };
  const choose = (w, el, v) => { el.value = v; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
  const key = (w, k) => w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true }));
  const text = (w, s) => (q(w, s) || { textContent: "" }).textContent;

  const M = boot(); await login(M, "Quiz Master", "Gr8ce-2024");
  await t("home: practice card for everyone, quiz master tools for the admin", async () => {
    await goto(M, "quiz"); await until(() => q(M, '[data-act="q-solo-new"]'));
    assert.ok(q(M, '[data-act="q-new"]') && q(M, '[data-act="q-history"]'));
  });
  let gid;
  await t("setup opens with one group, a step indicator, and a clear next step", async () => {
    click(M, q(M, '[data-act="q-new"]')); await until(() => q(M, ".q-group"));
    gid = q(M, ".q-group input[data-gid]").dataset.gid;
    assert.ok(q(M, ".q-steps") && /Add a passage and a contestant/.test(text(M, ".q-bar")));
    assert.ok(q(M, '.q-bar [data-act="q-generate"]').disabled, "cannot write questions with nothing set up, and the reason is shown");
  });
  await t("passage picker: book, tap a chapter, see the choice, add it", async () => {
    click(M, q(M, '[data-act="q-toggle"][data-key="pk-' + gid + '"]')); await until(() => q(M, ".q-picker"));
    assert.ok(q(M, '[data-act="q-pk-add"]').disabled, "Add is disabled until a chapter is picked");
    choose(M, q(M, '[data-change="q-pk-book"]'), "Jonah"); await until(() => qa(M, ".q-chap").length === 4);
    click(M, qa(M, ".q-chap")[0]); assert.match(text(M, ".q-sel"), /Jonah 1/);
    click(M, qa(M, ".q-chap")[2]); assert.match(text(M, ".q-sel"), /Jonah 1\u20133/, "second tap makes a range");
    click(M, qa(M, ".q-chap")[0]); click(M, qa(M, ".q-chap")[0]);       // tap again to unselect, then pick 1
    click(M, qa(M, ".q-chap")[0]); assert.match(text(M, ".q-sel"), /Jonah 1\b/);
    click(M, q(M, '[data-act="q-pk-add"]')); await until(() => /Jonah 1/.test(text(M, ".q-chips")) && !q(M, ".q-picker"));
  });
  await t("contestants are added as chips; duplicates are explained; pasted lists work", async () => {
    type(M, q(M, "#q-nm-" + gid), "Grace"); click(M, q(M, '[data-act="q-add-name"]')); await until(() => /Grace/.test(text(M, ".q-group")));
    type(M, q(M, "#q-nm-" + gid), "grace"); click(M, q(M, '[data-act="q-add-name"]')); await until(() => /already in this group/.test(text(M, ".q-group")));
    type(M, q(M, "#q-nm-" + gid), "Daniel, Faith"); click(M, q(M, '[data-act="q-add-name"]')); await until(() => qa(M, ".q-group .q-chip").length === 4);
    assert.match(text(M, ".q-group"), /Contestants \(3\)/);
  });
  await t("nothing clears: typed text, focus and scroll survive a redraw", async () => {
    const inp = q(M, "#q-nm-" + gid); inp.focus(); type(M, inp, "Half-typed na");
    const sel = q(M, '[data-change="q-qpp"]'); choose(M, sel, "20");            // forces a redraw
    await sleep(100);
    const after = q(M, "#q-nm-" + gid); assert.strictEqual(after.value, "Half-typed na", "typed text lost"); assert.strictEqual(M.document.activeElement.id, "q-nm-" + gid, "focus lost");
    type(M, after, "");
  });
  await t("write the questions with visible progress, then open the round", async () => {
    click(M, q(M, '.q-bar [data-act="q-generate"]')); await until(() => /Writing/.test(text(M, ".q-bar")) || q(M, '.q-bar [data-act="q-open"]'), 5000);
    await until(() => q(M, '.q-bar [data-act="q-open"]'), 30000);
    assert.match(text(M, ".q-steps"), /Questions/); assert.ok(qa(M, ".q-steps li.is-done").length >= 2);
    click(M, q(M, '.q-bar [data-act="q-open"]')); await until(() => q(M, '[data-act="q-end"]'));
    assert.match(M.document.body.textContent, /The round is open/);
  });

  const P = boot(); await login(P, "Grace Okon", "Gr8ce-2024");
  await t("a member sees the open round and joins by tapping their name", async () => {
    await goto(P, "quiz"); await until(() => q(P, '[data-act="q-pick"]'));
    assert.ok(!q(P, '[data-act="q-new"]'), "members must not see quiz master tools");
    click(P, qa(P, '[data-act="q-pick"]')[0]); await until(() => /Question 1 of/.test(P.document.body.textContent));
  });
  await t("Previous/Next: disabled at the start, Next becomes the main action after answering", async () => {
    assert.ok(q(P, '[data-act="q-prev"]').disabled, "Previous disabled on question 1");
    assert.match(text(P, "#qClock"), /^\d+:\d\d$/, "a stopwatch is shown");
    assert.ok(q(P, '[data-act="q-next"]').classList.contains("btn-line"), "Next is secondary before answering");
    assert.strictEqual(qa(P, '[data-act="q-ans"]').length, 4); assert.ok(!q(P, ".q-ans.is-right"), "answer hidden before answering");
    click(P, qa(P, '[data-act="q-ans"]')[0]); await until(() => q(P, ".q-fb"));
    assert.ok(q(P, ".q-ans.is-right") && !q(P, '[data-act="q-ans"]'), "verdict shown, buttons locked");
    assert.ok(!q(P, '[data-act="q-next"]').classList.contains("btn-line"), "Next is now the main action");
    click(P, q(P, '[data-act="q-next"]')); await until(() => /Question 2 of/.test(text(P, ".q-prog")));
    assert.ok(!q(P, ".q-ans.is-right"), "next question is unanswered"); assert.ok(!q(P, '[data-act="q-prev"]').disabled);
    click(P, q(P, '[data-act="q-prev"]')); await until(() => /Question 1 of/.test(text(P, ".q-prog")) && q(P, ".q-ans.is-right"));
  });
  await t("keyboard: arrows move, letters answer", async () => {
    key(P, "ArrowRight"); await until(() => /Question 2 of/.test(text(P, ".q-prog")));
    key(P, "b"); await until(() => q(P, ".q-fb") && /2 answered/.test(text(P, ".q-prog")));
  });
  await t("All questions: jump list shows what is answered and jumps", async () => {
    click(P, q(P, '[data-act="q-toggle"][data-key="jump"]')); await until(() => qa(P, ".q-num").length >= 18);
    assert.strictEqual(qa(P, ".q-num[data-done]").length, 2);
    click(P, qa(P, ".q-num")[5]); await until(() => /Question 6 of/.test(text(P, ".q-prog")));
  });
  await t("the screen does not redraw by itself while idle, and the place is remembered", async () => {
    await sleep(6600); assert.match(text(P, ".q-prog"), /Question 6 of/, "polling must not move you");
    assert.ok(P.localStorage.getItem("coc.quiz.resume").includes('"play"'));
  });
  await t("the quiz master sees progress, runs a contestant on the console, marks, and ends the round", async () => {
    await until(() => /2 of \d+ answered/.test(text(M, ".q-screen")), 20000);
    choose(M, q(M, "#q-console-sel"), [...q(M, "#q-console-sel").options].find((o) => /Daniel/.test(o.textContent)).value);
    await until(() => q(M, '[data-act="q-mark"]')); assert.ok(q(M, ".q-ans.is-right"), "console shows the right answer"); assert.ok(!q(M, "#qClock"), "no stopwatch on the quiz master's console");
    click(M, q(M, '[data-act="q-mark"][data-verdict="correct"]')); await until(() => /Marked: right/.test(text(M, ".q-qcard")));
    click(M, q(M, '[data-act="q-next"]')); await until(() => /Question 2 of/.test(text(M, ".q-prog")));
    click(M, q(M, '[data-act="q-end"]')); await confirmYes(M); await until(() => /Results/.test(text(M, ".page-title")));
    assert.ok(/Grace/.test(text(M, ".q-table")) && /Daniel/.test(text(M, ".q-table"))); assert.match(text(M, ".q-table"), /Time/);
    await until(() => /round has ended/.test(P.document.body.textContent), 15000);
  });

  /* ----- a personal quiz ----- */
  const S = boot(); await login(S, "Daniel Eze", "Gr8ce-2024");
  await t("personal quiz: choose a passage and a length, with progress while the questions are prepared", async () => {
    await goto(S, "quiz"); await until(() => q(S, '[data-act="q-solo-new"]')); click(S, q(S, '[data-act="q-solo-new"]')); await until(() => q(S, ".q-picker"));
    assert.ok(q(S, '[data-act="q-solo-start"]').disabled, "Start disabled until a passage is added");
    choose(S, q(S, '[data-change="q-pk-book"]'), "Obadiah"); await until(() => qa(S, ".q-chap").length === 1);
    click(S, qa(S, ".q-chap")[0]); click(S, q(S, '[data-act="q-pk-add"]')); await until(() => /Obadiah 1/.test(text(S, ".q-chips")));
    click(S, q(S, '[data-act="q-count"][data-n="5"]')); await until(() => q(S, '[data-act="q-count"][data-n="5"]').getAttribute("aria-checked") === "true");
    click(S, q(S, '[data-act="q-solo-start"]')); await until(() => /Writing questions|Building|Checking/.test(text(S, ".q-bar")), 8000);
    await until(() => /Question 1 of 5/.test(S.document.body.textContent), 40000);
    assert.ok(q(S, "#qClock"), "stopwatch on a personal quiz");
  });
  await t("answering all five, then See my grade", async () => {
    for (let i = 0; i < 5; i++) {
      await until(() => qa(S, '[data-act="q-ans"]').length === 4);
      let release = null, realFetch = null;
      if (i === 0) { realFetch = S.fetch; const gate = new Promise((r) => { release = r; }); S.fetch = async (...x) => { await gate; return realFetch(...x); }; }   // the network is stuck
      click(S, qa(S, '[data-act="q-ans"]')[i % 2]);
      if (i === 0) {
        await sleep(60);
        assert.ok(q(S, ".q-fb") && q(S, ".q-ans.is-right"), "the verdict and the right answer appear at once, even with no network");
        const sid = JSON.parse(S.localStorage.getItem("coc.quiz.resume")).id;
        assert.strictEqual(Object.keys(env.call("quizSoloGet", { token: S.App.state.token, id: sid }).results).length, 0, "the server has not been told yet");
        S.fetch = realFetch; release();
        await until(() => Object.keys(env.call("quizSoloGet", { token: S.App.state.token, id: sid }).results).length === 1, 8000);   // ...and is told in the background
      }
      await until(() => q(S, ".q-fb"));
      if (i < 4) { click(S, q(S, '[data-act="q-next"]')); await until(() => new RegExp("Question " + (i + 2) + " of").test(text(S, ".q-prog"))); }
    }
    assert.ok(q(S, '[data-act="q-solo-finish"]'), "the last question offers See my grade");
    click(S, q(S, '[data-act="q-solo-finish"]')); await until(() => /Your grade/.test(text(S, ".page-title")));
    assert.match(text(S, ".q-ring-num"), /\d+%/); assert.ok(q(S, ".q-ring-fg")); assert.match(text(S, ".q-result"), /Time spent: \d+/);
    assert.match(text(S, ".q-result"), /of 5/); assert.ok(qa(S, ".q-review li").length === 5, "review lists every question");
    click(S, q(S, '[data-act="q-review"][data-f="missed"]')); await sleep(50);
    assert.ok(qa(S, ".q-review li").every((li) => li.classList.contains("is-bad")), "Missed filter shows only misses");
  });
  await t("the grade appears in recent quizzes, and 'Try again' builds a new quiz", async () => {
    click(S, q(S, '[data-act="q-home"]')); await until(() => /My recent quizzes/.test(text(S, ".q-screen")));
    assert.match(text(S, ".q-screen"), /Obadiah 1/);
    click(S, q(S, '[data-act="q-solo-open"]')); await until(() => /Your grade/.test(text(S, ".page-title")));
    click(S, q(S, '[data-act="q-solo-again"]')); await until(() => /Question 1 of/.test(S.document.body.textContent), 40000);
    assert.ok(S.localStorage.getItem("coc.quiz.resume").includes('"solo"'), "an unfinished quiz is remembered");
  });
  await t("after a reload the unfinished quiz reopens where it was left", async () => {
    click(S, qa(S, '[data-act="q-ans"]')[0]); await until(() => q(S, ".q-fb"));
    const saved = S.localStorage.getItem("coc.quiz.resume");
    await until(() => Object.keys(env.call("quizSoloGet", { token: S.App.state.token, id: JSON.parse(saved).id }).results).length === 1, 8000);   // the answer is saved in the background
    const R = boot(); await login(R, "Daniel Eze", "Gr8ce-2024"); R.localStorage.setItem("coc.quiz.resume", saved);
    await goto(R, "quiz"); await until(() => /Question \d+ of 5/.test(R.document.body.textContent), 15000);
    assert.match(text(R, ".q-prog"), /1 answered/);
  });
  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
