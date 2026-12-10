const { makeEnv } = require("./gas-mock");
const assert = require("assert");
let passed = 0, failed = 0;
function t(name, fn) { try { fn(); passed++; console.log("  ok   " + name); } catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e.stack || e.message).split("\n").slice(0, 3).join("\n       ")); } }
const env = makeEnv(), call = env.call;
console.log("countdowns, parallel question writing, bulk hymn edits");
call("register", { name: "Quiz Master", passcode: "Gr8ce-2024" }); env.run('CONFIG.OWNER_NAME = "quiz master"'); env.run("makeOwner()");
const adminTok = call("login", { name: "Quiz Master", passcode: "Gr8ce-2024" }).token;
const g = call("register", { name: "Grace Okon", passcode: "Gr8ce-2024" }).token;
const A = (a, p) => call(a, Object.assign({ token: adminTok }, p || {})), G = (a, p) => call(a, Object.assign({ token: g }, p || {}));
env.run('PropertiesService.getScriptProperties().setProperty("GEMINI_API_KEY","k")');
const prompts = [];
env.ctx.UrlFetchApp = { fetch: (url, o) => {
  const prompt = JSON.parse(o.payload).contents[0].parts[0].text; prompts.push(prompt);
  const m = prompt.match(/Scope: (.+?) chapter (\d+) ONLY/), want = parseInt((prompt.match(/Write exactly (\d+) NEW/) || [0, 10])[1], 10), items = [];
  for (let i = 0; i < want; i++) items.push({ q: "Q" + prompts.length + "-" + i + " " + m[1] + m[2], options: ["A" + i, "B" + i, "C" + i, "D" + i], correctIndex: i % 4, ref: m[1] + " " + m[2] + ":" + (i + 1) });
  return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(items) }] } }] }) };
} };
const shift = (ms) => env.run("(function(){ if(!globalThis.__realNow) globalThis.__realNow = Date.now; var off = " + ms + "; Date.now = function(){ return globalThis.__realNow() + off; }; })()");
shift(0);

t("question writing: bigger batches, and a chapter can be split into parts that do not overlap", () => {
  const r = A("quizWriteBatch", { book: "Jonah", chapter: 1, need: 30, count: 20, part: 2, parts: 3 });
  assert.ok(r.success, r.error); assert.strictEqual(r.added, 20);
  assert.match(prompts[prompts.length - 1], /Cover only part 2 of 3/); assert.match(prompts[prompts.length - 1], /Write exactly 20 NEW/);
  A("quizWriteBatch", { book: "Jonah", chapter: 1, need: 30, count: 20, part: 1, parts: 3 });
  assert.ok(!/Cover only part/.test((A("quizWriteBatch", { book: "Jonah", chapter: 2, need: 30, count: 12 }), prompts[prompts.length - 1])), "a whole-chapter request has no part line");
  assert.match(prompts[prompts.length - 1], /Write exactly 12 NEW/);
});
t("a personal quiz needs far fewer questions in the bank than before", () => {
  const p = G("quizSoloPrepare", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10 }); assert.strictEqual(p.need, 15);
  assert.strictEqual(G("quizSoloPrepare", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 30 }).need, 30);
});

/* ---- personal quiz countdown ---- */
let sid;
t("a personal quiz can have a time limit, set by the server's clock", () => {
  for (let i = 0; i < 2; i++) A("quizWriteBatch", { book: "Obadiah", chapter: 1, need: 15, count: 20 });
  const s = G("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10, limitMin: 5 }); assert.ok(s.success, s.error); sid = s.id;
  const v = G("quizSoloGet", { id: sid }); assert.strictEqual(v.limitMs, 300000); assert.ok(Math.abs(v.deadline - (v.now + 300000)) < 5000, "deadline is about 5 minutes ahead");
  const odd = G("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10, limitMin: 7 });
  assert.strictEqual(G("quizSoloGet", { id: odd.id }).limitMs, 7 * 60000, "a custom number of minutes is accepted");
  assert.strictEqual(G("quizSoloGet", { id: G("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10, limitMin: 180 }).id }).limitMs, 180 * 60000);
  for (const bad of [0, -5, 181, 500, "abc"]) assert.strictEqual(G("quizSoloGet", { id: G("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10, limitMin: bad }).id }).deadline, 0, "limit " + bad + " means no limit");
});
t("answers are taken until time is up; a late answer closes the quiz and grades what was done", () => {
  const v = G("quizSoloGet", { id: sid });
  const ok = G("quizSoloAnswer", { id: sid, qId: v.questions[0].id, selectedIndex: v.questions[0] ? 0 : 0 }); assert.ok(ok.success && !ok.expired);
  shift(6 * 60000);
  const late = G("quizSoloAnswer", { id: sid, qId: v.questions[1].id, selectedIndex: 0 });
  assert.ok(late.success); assert.strictEqual(late.expired, true); assert.strictEqual(late.done, true);
  assert.strictEqual(late.score.total, 10); assert.strictEqual(late.score.unanswered, 9); assert.strictEqual(late.score.timedOut, true);
  const done = G("quizSoloGet", { id: sid }); assert.strictEqual(done.status, "done"); assert.strictEqual(done.timedOut, true);
  assert.ok(done.questions.every((q) => q.a !== undefined), "a finished quiz shows every answer, including the ones not reached");
  assert.strictEqual(done.results[v.questions[1].id], undefined, "the late answer was not recorded");
  const e = G("quizSoloList").items.find((x) => x.id === sid); assert.ok(e.timedOut && e.status === "done");
  shift(0);
});
t("opening a quiz whose time ran out while away closes it", () => {
  const s = G("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 5, limitMin: 5 });
  shift(10 * 60000); const v = G("quizSoloGet", { id: s.id }); shift(0);
  assert.strictEqual(v.status, "done"); assert.strictEqual(v.score.correct, 0); assert.strictEqual(v.score.unanswered, 5);
});
t("no limit means no deadline", () => {
  const s = G("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 5 }); const v = G("quizSoloGet", { id: s.id }); assert.strictEqual(v.deadline, 0);
  shift(5 * 3600000); assert.strictEqual(G("quizSoloGet", { id: s.id }).status, "active"); shift(0);
});

/* ---- live round countdown ---- */
const code = "TIMES", poolId = "pool_TIMES_obj_x";
const questions = [1, 2, 3].map((n) => ({ id: "q" + n, q: "Question " + n + "?", options: ["a", "b", "c", "d"], correctIndex: 1, a: "b", ref: "Jonah 1:" + n, src: "Jonah", book: "Jonah", chapter: 1 }));
const meta = { code, status: "setup", limitMin: 5, groups: [{ id: "g1", name: "Group 1", passages: [{ book: "Jonah", start: 1, end: 1 }], names: ["Grace"], poolId }] };
t("starting a round sets its deadline from the server clock; it refuses to start with no questions", () => {
  A("quizSave", { key: "sq:meta:" + code, value: meta }); A("quizSave", { key: "sq:sessionIndex", value: { sessions: [{ code, createdAt: 1, status: "setup" }] } });
  assert.match(A("quizStart", { code }).error, /Write the questions first/);
  A("quizSave", { key: "sq:pool:" + poolId, value: { poolId, status: "ready", target: 3, passages: [], questions } });
  const r = A("quizStart", { code }); assert.ok(r.success, r.error); assert.strictEqual(r.meta.status, "active"); assert.ok(Math.abs(r.meta.deadline - (r.now + 300000)) < 5000);
  assert.strictEqual(G("quizStart", { code }).code, "FORBIDDEN", "members cannot start rounds");
});
t("contestants see the deadline and the server's clock; the quiz master can add time", () => {
  const p = G("quizPlay", { code, gid: "g1", name: "Grace" }); assert.ok(p.success); assert.ok(p.deadline > p.now); assert.strictEqual(p.timeUp, false);
  const before = p.deadline, x = A("quizExtend", { code, minutes: 5 }); assert.ok(x.success); assert.strictEqual(x.meta.deadline, before + 300000);
  assert.strictEqual(G("quizExtend", { code, minutes: 5 }).code, "FORBIDDEN");
});
t("answers are accepted before time is up, then refused with a clear reason, and the round ends itself", () => {
  const b = G("quizPlay", { code, gid: "g1", name: "Grace" }).user.board[0];
  assert.ok(G("quizSubmit", { code, gid: "g1", name: "Grace", qId: b.qId, num: b.number, selectedIndex: 1 }).success);
  shift(11 * 60000);
  const late = G("quizSubmit", { code, gid: "g1", name: "Grace", qId: "q2", num: 2, selectedIndex: 1 });
  assert.strictEqual(late.success, false); assert.strictEqual(late.code, "TIMEUP"); assert.match(late.error, /Time is up/);
  const p = G("quizPlay", { code, gid: "g1", name: "Grace" }); assert.strictEqual(p.status, "ended"); assert.strictEqual(p.timeUp, true);
  assert.strictEqual(A("quizMonitor", { code }).meta.status, "ended");
  assert.strictEqual(G("quizOpen").sessions.length, 0, "an ended round is no longer offered to join");
  assert.strictEqual(A("quizGet", { key: "sq:sessionIndex" }).data.sessions[0].status, "ended", "history shows it as ended");
  shift(0);
});
t("reopening a round to mark answers starts no new countdown", () => {
  const r = A("quizStart", { code, reopen: true }); assert.ok(r.success); assert.strictEqual(r.meta.deadline, 0);
  shift(3 * 3600000); assert.strictEqual(G("quizPlay", { code, gid: "g1", name: "Grace" }).status, "active"); shift(0);
});


/* ---- the question pool ---- */
t("every saved question is shared by all accounts: a second person's quiz on the same passage writes nothing", () => {
  const d = call("register", { name: "Daniel Eze", passcode: "Gr8ce-2024" }).token, D = (a, p) => call(a, Object.assign({ token: d }, p || {}));
  const before = prompts.length;
  const p = D("quizSoloPrepare", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10 });
  assert.ok(p.chapters[0].have >= p.need, "the chapter is already in the pool for everyone");
  const s = D("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10 }); assert.ok(s.success, s.error);
  assert.strictEqual(prompts.length, before, "no new questions were written");
  assert.ok(D("quizWriteBatch", { book: "Obadiah", chapter: 1, need: 15 }).done, "asking for no more than is saved writes nothing"); assert.strictEqual(prompts.length, before);
});
t("the pool says what is saved, per chapter, to anyone signed in, and rebuilds itself if its index is lost", () => {
  const st = G("quizBankStats"); assert.ok(st.success); assert.ok(st.total > 0 && st.chapters >= 2);
  assert.ok(st.banks["OBADIAH:1:obj"][0] >= 15 && st.banks["JONAH:1:obj"][0] >= 20);
  assert.strictEqual(call("quizBankStats", {}).success, false, "signed-out people cannot see it");
  env.run('kvSet("sq:bankIndex", null)');
  const again = G("quizBankStats"); assert.deepStrictEqual(again.banks, st.banks, "rebuilt from the saved banks");
  const before = st.banks["JONAH:2:obj"][0]; A("quizWriteBatch", { book: "Jonah", chapter: 2, need: before + 10, count: 10 });
  assert.ok(G("quizBankStats").banks["JONAH:2:obj"][0] > before, "the index follows new writes");
});

/* ---- hymns: bulk edit ---- */
t("many hymns can be edited in one request; a missing one changes nothing", () => {
  const ids = [1, 2, 3].map((n) => { const r = A("addHymns", { items: [{ Number: String(n), Title: "Old " + n, Type: "Hymn", Lyrics: "words " + n }] }); assert.ok(r.success, r.error); return n; });
  const list = () => A("bootstrap", {}).data.Hymns;
  const hy = list(); assert.strictEqual(hy.length, 3);
  const r = A("updateHymns", { items: hy.map((h) => ({ id: h.ID, data: { Number: h.Number, Title: "New " + h.Number, Type: "Hymn", Lyrics: "fresh words" } })) });
  assert.ok(r.success, r.error); assert.strictEqual(r.updated, 3); assert.deepStrictEqual(list().map((h) => h.Title).sort(), ["New 1", "New 2", "New 3"]);
  const bad = A("updateHymns", { items: [{ id: hy[0].ID, data: { Number: "1", Title: "Should not save", Type: "Hymn", Lyrics: "x" } }, { id: "nope", data: { Number: "9", Title: "x", Type: "Hymn", Lyrics: "x" } }] });
  assert.strictEqual(bad.success, false); assert.ok(!list().some((h) => h.Title === "Should not save"), "nothing partial");
  assert.strictEqual(G("updateHymns", { items: [{ id: hy[0].ID, data: {} }] }).code, "FORBIDDEN");
  assert.strictEqual(A("updateHymns", { items: [] }).success, false);
});
console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
