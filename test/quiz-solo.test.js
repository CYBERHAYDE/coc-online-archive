const { makeEnv } = require("./gas-mock");
const assert = require("assert");
let passed = 0, failed = 0;
function t(name, fn) { try { fn(); passed++; console.log("  ok   " + name); } catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e.stack || e.message).split("\n").slice(0, 3).join("\n       ")); } }
const env = makeEnv(), call = env.call;
console.log("personal quizzes and server-side question writing");
call("register", { name: "Quiz Master", passcode: "Gr8ce-2024" }); env.run('CONFIG.OWNER_NAME = "quiz master"'); env.run("makeOwner()");
const adminTok = call("login", { name: "Quiz Master", passcode: "Gr8ce-2024" }).token;
const g = call("register", { name: "Grace Okon", passcode: "Gr8ce-2024" }).token;
const d = call("register", { name: "Daniel Eze", passcode: "Gr8ce-2024" }).token;
const A = (a, p) => call(a, Object.assign({ token: adminTok }, p || {})), G = (a, p) => call(a, Object.assign({ token: g }, p || {})), D = (a, p) => call(a, Object.assign({ token: d }, p || {}));
env.run('PropertiesService.getScriptProperties().setProperty("GEMINI_API_KEY","k")');
let n = 0, fetches = 0;
env.ctx.UrlFetchApp = { fetch: (url, o) => {
  fetches++; n++;
  const prompt = JSON.parse(o.payload).contents[0].parts[0].text;
  const m = prompt.match(/Scope: (.+?) chapter (\d+) ONLY/); const typed = !/correctIndex/.test(prompt); const items = [];
  for (let i = 0; i < 10; i++) items.push(typed ? { q: `Typed ${n}-${i} ${m[1]} ${m[2]}?`, a: "x", ref: `${m[1]} ${m[2]}:${i + 1}` } : { q: `Question ${n}-${i} in ${m[1]} ${m[2]}?`, options: ["A" + i, "B" + i, "C" + i, "D" + i], correctIndex: i % 4, ref: `${m[1]} ${m[2]}:${i + 1}` });
  if (!typed) { items[0].correctIndex = 9; items[1].options = ["Same", "same", "C", "D"]; items[2].ref = "Jonah 9:9"; }
  return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: "```json\n" + JSON.stringify(items) + "\n```" }] } }] }) };
} };
const bank = (book, ch, mode) => A("quizGet", { key: "qb:" + book.toUpperCase() + ":" + ch + ":" + (mode || "obj") }).data;

t("a member can write questions for a real chapter; bad ones are dropped and refs are fixed", () => {
  const r = G("quizWriteBatch", { book: "Jonah", chapter: 1, need: 20 });
  assert.ok(r.success, r.error); assert.strictEqual(r.added, 8, "10 minus the two bad ones"); assert.strictEqual(r.done, false);
  const b = bank("Jonah", 1); assert.ok(b.questions.every((q) => q.options[q.correctIndex] === q.a && new Set(q.options).size === 4));
  assert.ok(b.questions.every((q) => /^Jonah 1(:\d+)?$/.test(q.ref)), "wrong-chapter ref must be corrected");
});
t("book names are understood, impossible chapters and typed mode are refused for members", () => {
  assert.ok(G("quizWriteBatch", { book: "jonah", chapter: 1, need: 5 }).success);
  assert.strictEqual(G("quizWriteBatch", { book: "Jonah", chapter: 9, need: 20 }).success, false);
  assert.strictEqual(G("quizWriteBatch", { book: "Nowhere", chapter: 1, need: 20 }).success, false);
  assert.strictEqual(G("quizWriteBatch", { book: "Jonah", chapter: 1, mode: "subjective" }).code, "FORBIDDEN");
});
t("a chapter that already has enough costs no Gemini call", () => {
  const before = fetches; const r = G("quizWriteBatch", { book: "Jonah", chapter: 1, need: 5 });
  assert.ok(r.done && r.added === 0); assert.strictEqual(fetches, before);
});
t("members are limited in how much they can write, admins are not", () => {
  let hit = null;
  for (let i = 0; i < 40 && !hit; i++) { const r = D("quizWriteBatch", { book: "Ruth", chapter: 1 + (i % 4), need: 60 }); if (!r.success) hit = r; }
  assert.ok(hit && /used up your question writing/.test(hit.error), "limit never reached");
  assert.ok(A("quizWriteBatch", { book: "Ruth", chapter: 1, need: 60 }).success, "admin must not be limited");
});
t("admin can write typed questions", () => {
  const r = A("quizWriteBatch", { book: "Jonah", chapter: 2, mode: "subjective", need: 5 }); assert.ok(r.success, r.error); assert.strictEqual(r.added, 10);
});
let soloId;
t("a personal quiz can't start until there are enough questions", () => {
  const p = G("quizSoloPrepare", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10 });
  assert.ok(p.success); assert.ok(p.chapters[0].have < p.need);
  assert.strictEqual(G("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10 }).success, false);
});
t("bad passages and too many chapters are refused", () => {
  for (const ps of [[], [{ book: "Jonah", start: 1, end: 9 }], [{ book: "Genesis", start: 1, end: 12 }], [1, 2, 3, 4].map(() => ({ book: "Ruth", start: 1, end: 1 }))])
    assert.strictEqual(G("quizSoloPrepare", { passages: ps, count: 10 }).success, false, JSON.stringify(ps));
});
t("after the questions are written, a member starts a quiz that carries its answers", () => {
  for (let i = 0; i < 3; i++) { const r = A("quizWriteBatch", { book: "Obadiah", chapter: 1, need: 24 }); assert.ok(r.success, r.error); }
  const s = G("quizSoloStart", { passages: [{ book: "Obadiah", start: 1, end: 1 }], count: 10 }); assert.ok(s.success, s.error); soloId = s.id;
  const v = G("quizSoloGet", { id: soloId });
  assert.strictEqual(v.total, 10); assert.ok(v.questions.every((q) => q.correctIndex >= 0 && q.a), "a personal quiz carries its answers so the phone can check each tap at once"); assert.strictEqual(v.score, null);
});
t("nobody else can open someone's quiz", () => {
  assert.strictEqual(D("quizSoloGet", { id: soloId }).success, false); assert.strictEqual(D("quizSoloAnswer", { id: soloId, qId: "x", selectedIndex: 0 }).success, false);
  assert.strictEqual(G("quizSoloGet", { id: "../../etc" }).success, false);
});
t("the server grades, reveals after answering, and ignores a second try", () => {
  const full = JSON.parse(JSON.stringify(A("quizMonitor", { code: "AAAAA" }).error ? {} : {})); // admin cannot read solo docs through the API
  const v = G("quizSoloGet", { id: soloId }); const q = v.questions[0];
  const wrong = G("quizSoloAnswer", { id: soloId, qId: q.id, selectedIndex: (q.correctIndex + 1) % 4 }); assert.ok(wrong.success); assert.strictEqual(wrong.result.verdict, "incorrect", "the server agrees with what the phone works out");
  const again = G("quizSoloAnswer", { id: soloId, qId: q.id, selectedIndex: wrong.reveal.correctIndex });
  assert.strictEqual(again.result.verdict, wrong.result.verdict, "answer changed");
  assert.strictEqual(G("quizSoloAnswer", { id: soloId, qId: v.questions[1].id, selectedIndex: 9 }).success, false);
});
t("finishing gives a grade, the review shows every answer, and the history lists it", () => {
  let last;
  for (const q of G("quizSoloGet", { id: soloId }).questions) {
    const cur = G("quizSoloGet", { id: soloId }); if (cur.results[q.id]) continue;
    last = G("quizSoloAnswer", { id: soloId, qId: q.id, selectedIndex: 0 }); assert.ok(last.success);
  }
  assert.ok(last.done); assert.strictEqual(last.score.total, 10);
  assert.ok(typeof last.score.timeMs === "number" && last.score.timeMs >= 0 && last.score.timeMs <= 10 * 120000, "time spent recorded: " + last.score.timeMs); assert.ok(last.score.percent >= 0 && last.score.percent <= 100);
  const v = G("quizSoloGet", { id: soloId }); assert.strictEqual(v.status, "done"); assert.ok(v.questions.every((q) => q.a !== undefined), "review needs answers");
  const l = G("quizSoloList"); assert.strictEqual(l.items[0].id, soloId); assert.strictEqual(l.items[0].status, "done"); assert.strictEqual(l.items[0].correct, last.score.correct); assert.strictEqual(l.items[0].timeMs, last.score.timeMs, "history shows the time");
  assert.strictEqual(D("quizSoloList").items.length, 0, "another member's history must be separate");
});
t("a long break counts as at most two minutes, and bad times count as nothing", () => {
  assert.strictEqual(env.run("quizGap(1000, 1000 + 5 * 3600 * 1000)"), 120000); assert.strictEqual(env.run("quizGap(1000, 31000)"), 30000);
  assert.strictEqual(env.run("quizGap(5000, 4000)"), 0); assert.strictEqual(env.run("quizGap(null, 5)"), 0);
});
t("balanced across chapters and different each time", () => {
  for (let i = 0; i < 6; i++) { A("quizWriteBatch", { book: "Jonah", chapter: 1, need: 30 }); A("quizWriteBatch", { book: "Jonah", chapter: 2, need: 30 }); }
  const a = G("quizSoloStart", { passages: [{ book: "Jonah", start: 1, end: 2 }], count: 20 }), b = G("quizSoloStart", { passages: [{ book: "Jonah", start: 1, end: 2 }], count: 20 });
  assert.ok(a.success && b.success && a.id !== b.id);
  const qa = G("quizSoloGet", { id: a.id }).questions, qb = G("quizSoloGet", { id: b.id }).questions;
  assert.ok(qa.some((q) => q.chapter === 1) && qa.some((q) => q.chapter === 2), "both chapters used");
  assert.notDeepStrictEqual(qa.map((q) => q.id), qb.map((q) => q.id), "quizzes should differ");
});
t("import: members are refused, bad rows are counted, good rows are kept as imported", () => {
  const items = [{ q: "Who?", options: ["a", "b", "c", "d"], correctIndex: 2, ref: "Psalm 23:1" }, { q: "Bad", options: ["a", "a", "c", "d"], correctIndex: 1, ref: "Psalm 23:1" }, { q: "Idx", options: ["a", "b", "c", "d"], correctIndex: 5, ref: "Psalm 23:1" }, { q: "Where", options: ["a", "b", "c", "d"], correctIndex: 0, ref: "Nowhere 1:1" }];
  assert.strictEqual(G("quizImport", { mode: "objective", items }).code, "FORBIDDEN");
  const r = A("quizImport", { mode: "objective", items }); assert.ok(r.success, r.error);
  assert.deepStrictEqual([r.added, r.invalid, r.chapters], [1, 3, 1]);
  const b = A("quizGet", { key: "qb:PSALMS:23:obj" }).data; assert.strictEqual(b.source, "imported"); assert.strictEqual(b.questions[0].correctIndex, 2);
  assert.strictEqual(A("quizImport", { mode: "objective", items: [{ q: "x" }] }).success, false);
});
console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
