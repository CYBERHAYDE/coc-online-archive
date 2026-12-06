const { makeEnv } = require("./gas-mock");
const assert = require("assert");
let passed = 0, failed = 0;
function t(name, fn) { try { fn(); passed++; console.log("  ok   " + name); } catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e.stack || e.message).split("\n").slice(0, 3).join("\n       ")); } }
const env = makeEnv(), call = env.call;

console.log("bible quiz backend");
const admin = call("register", { name: "Quiz Master", passcode: "Gr8ce-2024" });
env.run('CONFIG.OWNER_NAME = "quiz master"'); env.run("makeOwner()");
const adminTok = call("login", { name: "Quiz Master", passcode: "Gr8ce-2024" }).token;
const member = call("register", { name: "Grace Okon", passcode: "Gr8ce-2024" }).token;
const A = (action, p) => call(action, Object.assign({ token: adminTok }, p || {}));
const M = (action, p) => call(action, Object.assign({ token: member }, p || {}));

const questions = [
  { id: "q1", q: "Who built the ark?", options: ["Noah", "Moses", "Abraham", "Lot"], correctIndex: 0, a: "Noah", ref: "Genesis 6:14", src: "Genesis", book: "Genesis", chapter: 6 },
  { id: "q2", q: "How many sons did Noah have?", options: ["One", "Two", "Three", "Four"], correctIndex: 2, a: "Three", ref: "Genesis 6:10", src: "Genesis", book: "Genesis", chapter: 6 }
];
const code = "ABCDE", poolId = "pool_ABCDE_obj_x1";
const meta = { code, status: "active", groups: [{ id: "g1", name: "Group 1", passages: [{ book: "Genesis", start: 6, end: 6 }], names: ["Grace", "Daniel"], poolId }] };

t("members cannot read, write or generate quiz data", () => {
  for (const [a, p] of [["quizGet", { key: "sq:sessionIndex" }], ["quizSave", { key: "sq:sessionIndex", value: {} }], ["quizGenerate", { prompt: "hi" }], ["quizMonitor", { code }], ["quizMark", { code, gid: "g1", name: "Grace", qId: "q1", verdict: "correct" }]]) {
    const r = M(a, p); assert.strictEqual(r.success, false, a); assert.strictEqual(r.code, "FORBIDDEN", a);
  }
});
t("only well-formed quiz keys are accepted", () => {
  for (const k of ["Users", "sq:meta:abc", "../x", "sq:pool:", "qb:GENESIS:9999:obj", "sq:user:ABCDE:g1_x"]) assert.strictEqual(A("quizGet", { key: k }).success, false, k);
});
t("admin saves and reads back, including a value bigger than one cell", () => {
  assert.ok(A("quizSave", { key: "sq:meta:" + code, value: meta }).success);
  assert.deepStrictEqual(A("quizGet", { key: "sq:meta:" + code }).data, meta);
  const big = { poolId, status: "ready", target: 2, passages: meta.groups[0].passages, questions: questions.concat(Array.from({ length: 300 }, (_, i) => ({ id: "f" + i, q: "Filler question number " + i + " " + "x".repeat(200), options: ["a", "b", "c", "d"], correctIndex: 1, a: "b" }))) };
  assert.ok(JSON.stringify(big).length > 40000);
  assert.ok(A("quizSave", { key: "sq:pool:" + poolId, value: big }).success);
  assert.deepStrictEqual(A("quizGet", { key: "sq:pool:" + poolId }).data, big);
  const small = { poolId, status: "ready", target: 2, passages: meta.groups[0].passages, questions };   // shrink: leftover rows must not corrupt it
  assert.ok(A("quizSave", { key: "sq:pool:" + poolId, value: small }).success);
  assert.deepStrictEqual(A("quizGet", { key: "sq:pool:" + poolId }).data, small);
});
t("a question that starts with = is stored as text, never a formula", () => {
  const v = { questions: [{ q: "=SUM(1,2)" }] }; A("quizSave", { key: "qb:GENESIS:1:obj", value: v });
  assert.deepStrictEqual(A("quizGet", { key: "qb:GENESIS:1:obj" }).data, v);
});
t("open sessions list shows only active sessions to members", () => {
  A("quizSave", { key: "sq:sessionIndex", value: { sessions: [{ code, createdAt: 1, status: "active" }, { code: "ZZZZZ", createdAt: 2, status: "setup" }] } });
  const r = M("quizOpen"); assert.ok(r.success); assert.strictEqual(r.sessions.length, 1);
  assert.deepStrictEqual(r.sessions[0].groups[0].names, ["Grace", "Daniel"]);
});
let board;
t("a member's board is built once and answers are hidden", () => {
  const r = M("quizPlay", { code, gid: "g1", name: "Grace" });
  assert.ok(r.success, r.error); board = r.user.board;
  assert.strictEqual(board.length, 2);
  assert.ok(r.pool.questions.every((q) => q.correctIndex === undefined && q.a === undefined), "answers leaked");
  assert.deepStrictEqual(M("quizPlay", { code, gid: "g1", name: "Grace" }).user.board, board, "board reshuffled");
});
t("a name that is not in the session is refused", () => assert.strictEqual(M("quizPlay", { code, gid: "g1", name: "Nobody" }).success, false));
t("the server grades, reveals the answer after, and a second try changes nothing", () => {
  const num = board.find((b) => b.qId === "q1").number;
  const r = M("quizSubmit", { code, gid: "g1", name: "Grace", qId: "q1", num, selectedIndex: 3 });
  assert.ok(r.success); assert.strictEqual(r.result.verdict, "incorrect"); assert.strictEqual(r.reveal.correctIndex, 0); assert.strictEqual(typeof r.spentMs, "number", "live rounds track time too");
  const again = M("quizSubmit", { code, gid: "g1", name: "Grace", qId: "q1", num, selectedIndex: 0 });
  assert.strictEqual(again.result.verdict, "incorrect", "answer was changed");
  const p = M("quizPlay", { code, gid: "g1", name: "Grace" });
  assert.strictEqual(p.pool.questions.find((q) => q.id === "q1").correctIndex, 0, "answer shown after answering");
  assert.strictEqual(p.pool.questions.find((q) => q.id === "q2").correctIndex, undefined, "other answer leaked");
});
t("bad picks are rejected", () => {
  for (const idx of [7, -1, "x", 1.5]) assert.strictEqual(M("quizSubmit", { code, gid: "g1", name: "Grace", qId: "q2", num: 2, selectedIndex: idx }).success, false, String(idx));
});
t("typed answers wait for the quiz master, then the answer is revealed", () => {
  const pool = { poolId: "pool_ABCDE_subj_y", status: "ready", target: 1, passages: [], questions: [{ id: "s1", q: "Who was Noah's wife?", a: "Not named", ref: "Genesis 6:18", src: "Genesis" }] };
  const m2 = JSON.parse(JSON.stringify(meta)); m2.code = "FGHJK"; m2.groups[0].poolId = pool.poolId;
  A("quizSave", { key: "sq:pool:" + pool.poolId, value: pool }); A("quizSave", { key: "sq:meta:FGHJK", value: m2 });
  const b = M("quizPlay", { code: "FGHJK", gid: "g1", name: "Daniel" }).user.board[0];
  const r = M("quizSubmit", { code: "FGHJK", gid: "g1", name: "Daniel", qId: "s1", num: b.number, typedAnswer: "Mrs Noah" });
  assert.strictEqual(r.result.verdict, "pending"); assert.strictEqual(r.reveal, null);
  assert.strictEqual(M("quizPlay", { code: "FGHJK", gid: "g1", name: "Daniel" }).pool.questions[0].a, undefined);
  assert.ok(A("quizMark", { code: "FGHJK", gid: "g1", name: "Daniel", qId: "s1", num: b.number, verdict: "correct" }).success);
  assert.strictEqual(M("quizPlay", { code: "FGHJK", gid: "g1", name: "Daniel" }).pool.questions[0].a, "Not named");
});
t("answers are refused once the session has ended", () => {
  const ended = Object.assign({}, meta, { status: "ended" }); A("quizSave", { key: "sq:meta:" + code, value: ended });
  assert.strictEqual(M("quizSubmit", { code, gid: "g1", name: "Grace", qId: "q2", num: 2, selectedIndex: 2 }).success, false);
  assert.ok(M("quizPlay", { code, gid: "g1", name: "Grace" }).success, "review after the session ends");
  A("quizSave", { key: "sq:meta:" + code, value: meta });
});
t("a session still being set up is closed to members but open to the admin", () => {
  A("quizSave", { key: "sq:meta:" + code, value: Object.assign({}, meta, { status: "setup" }) });
  assert.strictEqual(M("quizPlay", { code, gid: "g1", name: "Grace" }).success, false);
  const r = A("quizPlay", { code, gid: "g1", name: "Grace" }); assert.ok(r.success);
  assert.strictEqual(r.pool.questions[0].correctIndex !== undefined, true, "admin console needs answers");
  A("quizSave", { key: "sq:meta:" + code, value: meta });
});
t("monitor returns every contestant's answers and the pools", () => {
  const r = A("quizMonitor", { code, full: true });
  assert.ok(r.success); assert.strictEqual(Object.keys(r.users).length >= 1, true); assert.ok(r.pools[poolId].questions.length === 2);
});
t("generation says plainly when the key is missing, and sends the key only to Google", () => {
  const r = A("quizGenerate", { prompt: "Write questions" }); assert.strictEqual(r.success, false); assert.ok(/GEMINI_API_KEY/.test(r.error));
  const calls = []; env.ctx.PropertiesService = env.ctx.PropertiesService;
  env.run('PropertiesService.getScriptProperties().setProperty("GEMINI_API_KEY","k-123")');
  let n = 0;
  env.ctx.UrlFetchApp = { fetch: (url, o) => { calls.push({ url, o }); n++; const code = n === 1 ? 400 : 200; return { getResponseCode: () => code, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ thought: true, text: "hmm" }, { text: "[{\"q\":\"x\"}]" }] } }] }) }; } };
  const ok = A("quizGenerate", { prompt: "Write questions" });
  assert.ok(ok.success, ok.error); assert.strictEqual(ok.text, "[{\"q\":\"x\"}]", "thought parts must be dropped");
  assert.strictEqual(calls.length, 2, "retries once without the thinking setting"); assert.ok(calls.every((c) => c.url.startsWith("https://generativelanguage.googleapis.com/") && !c.url.includes("k-123")));
  assert.ok(!JSON.stringify(ok).includes("k-123"));
});
console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
