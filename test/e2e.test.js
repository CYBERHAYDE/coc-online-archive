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
  console.log("first visit and signing up");
  let w = boot();
  await t("new visitors land on the login screen with a download button", async () => {
    assert.ok(!q(w, "#authRoot").hidden);
    assert.ok(q(w, "#appRoot").hidden);
    assert.ok(q(w, ".auth-install [data-act=install]"), "install button missing");
    assert.ok(!q(w, ".auth-install").hidden, "install button hidden");
  });
  await t("bad sign-up input is caught before it reaches the server", async () => {
    click(w, q(w, '[data-mode="register"]'));
    const f = q(w, "form.auth-form");
    type(w, f, "name", "Ada"); type(w, f, "passcode", "abc"); type(w, f, "confirm", "abc"); submit(w, f);
    assert.match(q(w, "#authError").textContent, /6 characters/);
    type(w, f, "passcode", "Secret-77"); type(w, f, "confirm", "Secret-78"); submit(w, f);
    assert.match(q(w, "#authError").textContent, /don't match/);
  });
  await t("creating an account signs the member in on Home", async () => {
    await signup(w, "Ngozi Eze", "Secret-77");
    assert.ok(q(w, "#authRoot").hidden && !q(w, "#appRoot").hidden);
    assert.strictEqual(w.location.hash, "#/home");
    assert.match(q(w, ".greet").textContent, /Ngozi/);
    assert.ok(JSON.parse(w.localStorage.getItem("coc.session")).token);
  });
  await t("members get 4 tabs plus More, and no admin screens", async () => {
    const tabs = qa(w, ".tabbar .tab").map((e) => e.textContent.trim());
    assert.deepStrictEqual(tabs, ["Home", "Hymns", "Officiators", "Our history", "More"]);
    assert.strictEqual(qa(w, ".rail-link").map((e) => e.textContent.trim()).filter((x) => /Members|Attendance|Accounts|Reports/.test(x)).length, 0);
  });
  await t("typing an admin address does nothing for a member", async () => {
    for (const r of ["members", "accounts", "attendance", "reports"]) {
      await goto(w, r);
      assert.strictEqual(w.App.state.route, "home", r);
    }
  });
  await t("member bootstrap holds no member records in memory or storage", async () => {
    assert.strictEqual(w.App.state.data.Members.length, 0);
    assert.ok(!/Phone/.test(w.localStorage.getItem("coc.cache")));
  });
  await t("history and connect show empty states without edit buttons", async () => {
    await goto(w, "history");
    assert.match(q(w, "#timeline").textContent, /not been added/);
    assert.ok(!q(w, "[data-act=history-edit]"));
    await goto(w, "connect");
    assert.ok(!q(w, "[data-act=social-edit]"));
    assert.ok(q(w, ".link-row"), "built-in blog link missing");
  });
  await t("logging out clears the stored session and cache", async () => {
    click(w, q(w, "#avatarBtn")); await sleep(30);
    click(w, q(w, "[data-act=logout]")); await sleep(100);
    assert.ok(!q(w, "#authRoot").hidden);
    assert.strictEqual(w.localStorage.getItem("coc.session"), null);
    assert.strictEqual(w.localStorage.getItem("coc.cache"), null);
  });
  await t("wrong passcode shows a plain message; right one logs in", async () => {
    await login(w, "ngozi eze", "nope-nope");
    assert.match(q(w, "#authError").textContent, /don't match/);
    await login(w, "ngozi eze", "Secret-77");
    assert.ok(!q(w, "#appRoot").hidden);
  });

  console.log("owner and admin");
  env.call("register", { name: "Umoh Elijah", passcode: "Gr8ce-2024" });
  env.run('CONFIG.OWNER_NAME = "Umoh Elijah"; makeOwner()');
  w = boot();
  await login(w, "Umoh Elijah", "Gr8ce-2024");
  await t("owner sees Accounts and admin screens", async () => {
    assert.ok(qa(w, ".rail-link").some((e) => /Accounts/.test(e.textContent)));
    assert.deepStrictEqual(qa(w, ".tabbar .tab").map((e) => e.textContent.trim()), ["Home", "Members", "Attendance", "Officiators", "More"]);
  });
  await t("owner promotes Ngozi to admin from the Accounts screen", async () => {
    await goto(w, "accounts"); await sleep(300);
    const row = qa(w, "#acctList .row").find((r) => /Ngozi Eze/.test(r.textContent));
    assert.ok(row, "Ngozi not listed");
    click(w, row); await sleep(30);
    click(w, q(w, "[data-act=account-role]"));
    await confirmYes(w);
    const users = env.call("listUsers", { token: w.App.state.token }).data;
    assert.strictEqual(users.find((u) => u.name === "Ngozi Eze").role, "admin");
  });

  await t("owner deactivates and reactivates an account from the Accounts screen", async () => {
    env.call("register", { name: "Dormant Person", passcode: "Dorm-Pass-1" });
    await w.App.actions["accounts-reload"](); await sleep(300);
    click(w, qa(w, "#acctList .row").find((r) => /Dormant Person/.test(r.textContent))); await sleep(30);
    assert.match(q(w, "[data-act=account-status]").textContent, /Deactivate this account/);
    click(w, q(w, "[data-act=account-status]")); await confirmYes(w);
    assert.match(env.call("login", { name: "Dormant Person", passcode: "Dorm-Pass-1" }).error, /deactivated/);
    assert.ok(qa(w, "#acctList .row").find((r) => /Dormant Person/.test(r.textContent) && /Deactivated/.test(r.textContent)), "no Deactivated tag");
    const filter = q(w, '[data-change="accounts-filter"]'); filter.value = "off"; filter.dispatchEvent(new w.Event("change", { bubbles: true }));
    assert.deepStrictEqual(qa(w, "#acctList .row strong").map((e) => e.textContent), ["Dormant Person"]);
    click(w, qa(w, "#acctList .row")[0]); await sleep(30);
    assert.match(q(w, "[data-act=account-status]").textContent, /Reactivate this account/);
    click(w, q(w, "[data-act=account-status]")); await confirmYes(w);
    assert.ok(env.call("login", { name: "Dormant Person", passcode: "Dorm-Pass-1" }).success);
  });

  w = boot();
  await login(w, "Ngozi Eze", "Secret-77");
  await t("the promoted admin has the admin screens and a limited Accounts screen", async () => {
    assert.ok(qa(w, ".rail-link").some((e) => /Members/.test(e.textContent)));
    assert.ok(qa(w, ".rail-link").some((e) => /Accounts/.test(e.textContent)));
    await goto(w, "accounts"); await sleep(400);
    assert.strictEqual(w.App.state.route, "accounts");
    assert.ok(!q(w, '[data-change="accounts-filter"]'), "admin sees the owner-only filter");
  });
  await t("an admin resets a member's passcode, and the member must choose a new one", async () => {
    env.call("register", { name: "Lost Passcode", passcode: "Lost-Pass-1" });
    await w.App.actions["accounts-reload"](); await sleep(400);
    const names = qa(w, "#acctList .row strong").map((e) => e.textContent);
    assert.ok(names.includes("Lost Passcode"));
    assert.ok(!names.includes("Umoh Elijah"), "an admin can see the owner account");
    click(w, qa(w, "#acctList .row").find((r) => /Lost Passcode/.test(r.textContent))); await sleep(30);
    assert.ok(!q(w, "[data-act=account-role]") && !q(w, "[data-act=account-status]") && !q(w, "[data-act=account-delete]"), "admin sees owner-only buttons");
    click(w, q(w, "[data-act=account-reset]")); await sleep(30);
    const f = q(w, "form[data-form=reset]");
    const temp = f.elements["passcode"].value;
    assert.ok(temp.length >= 8, "no temporary passcode was suggested");
    submit(w, f); await sleep(500);
    assert.strictEqual(q(w, "#tempCode").textContent, temp);
    click(w, qa(w, "[data-act=sheet-close]")[1]); await sleep(60);
    const mw = boot();
    await login(mw, "Lost Passcode", temp);
    assert.ok(q(mw, "form[data-form=forced]"), "no screen asking for a new passcode");
    assert.ok(q(mw, "#appRoot").hidden, "the app opened on a temporary passcode");
    const again = boot({ storage: { "coc.session": mw.localStorage.getItem("coc.session") } });
    assert.ok(q(again, "form[data-form=forced]"), "closing the app skipped the passcode change");
    const ff = q(mw, "form[data-form=forced]");
    type(mw, ff, "current", temp); type(mw, ff, "next", temp); type(mw, ff, "again", temp); submit(mw, ff);
    assert.match(q(mw, "#authError").textContent, /different/);
    type(mw, ff, "next", "My-New-Pass-5"); type(mw, ff, "again", "My-New-Pass-5"); submit(mw, ff); await sleep(600);
    assert.ok(!q(mw, "#appRoot").hidden, "still stuck on the passcode screen");
    assert.match(q(mw, ".greet").textContent, /Lost/);
    assert.ok(env.call("login", { name: "Lost Passcode", passcode: "My-New-Pass-5" }).success);
    assert.ok(!env.call("login", { name: "Lost Passcode", passcode: temp }).success, "the temporary passcode still works");
  });
  await t("admin adds a member through the form, and hostile text stays text", async () => {
    await goto(w, "members");
    click(w, q(w, '[data-act=record-new]')); await sleep(30);
    const f = q(w, "form[data-form=record]");
    type(w, f, "FirstName", '<img src=x onerror="window.__pwned=1">'); type(w, f, "Surname", "O'Brien"); type(w, f, "Gender", "Male"); type(w, f, "Phone", "08031234567");
    submit(w, f); await sleep(400);
    assert.ok(!q(w, "#MembersList img"), "HTML was injected into the list");
    assert.ok(!w.__pwned);
    assert.match(q(w, "#MembersList").textContent, /<img src=x/);
    const rec = env.call("bootstrap", { token: w.App.state.token }).data.Members;
    assert.strictEqual(rec.length, 1);
    assert.strictEqual(rec[0].Surname, "O'Brien");
  });
  await t("opening a member with an apostrophe in the name works", async () => {
    click(w, q(w, "#MembersList .row")); await sleep(30);
    assert.match(q(w, "#sheetBody").textContent, /O'Brien/);
    assert.ok(q(w, 'a[href^="tel:"]') && q(w, 'a[href^="https://wa.me/234803"]'));
    click(w, q(w, '[data-act=sheet-close]')); await sleep(60);
  });
  await t("attendance toggle saves to the server once, and unsaves", async () => {
    await goto(w, "attendance"); await sleep(50);
    const box = q(w, "#takeList input.switch");
    box.checked = true; box.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(300);
    let att = env.call("bootstrap", { token: w.App.state.token }).data.Attendance;
    assert.strictEqual(att.length, 1);
    assert.strictEqual(att[0].Date, w.App.localISO());
    assert.match(q(w, "#tally").textContent, /1\s*present/);
    q(w, "#takeList input.switch").checked = false;
    q(w, "#takeList input.switch").dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(300);
    att = env.call("bootstrap", { token: w.App.state.token }).data.Attendance;
    assert.strictEqual(att.length, 0);
  });
  await t("offline toggles are queued, then sent when the connection returns", async () => {
    w.__offline = true; w.App.state.online = false;
    const box = q(w, "#takeList input.switch");
    box.checked = true; box.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(100);
    assert.strictEqual(w.App.queueSize(), 1);
    assert.strictEqual(env.call("bootstrap", { token: w.App.state.token }).data.Attendance.length, 0);
    w.__offline = false; w.App.state.online = true;
    await w.App.flushQueue(); await sleep(200);
    assert.strictEqual(w.App.queueSize(), 0);
    assert.strictEqual(env.call("bootstrap", { token: w.App.state.token }).data.Attendance.length, 1);
  });
  await t("history section is added, shown, and reordered", async () => {
    await goto(w, "history");
    for (const [title, period] of [["Beginnings", "1962"], ["Growth", "1985"]]) {
      click(w, q(w, "[data-act=history-edit]")); await sleep(30);
      const f = q(w, "form[data-form=history]");
      type(w, f, "Title", title); type(w, f, "Period", period); type(w, f, "Body", "First paragraph.\n\nSecond paragraph."); submit(w, f); await sleep(400);
    }
    assert.deepStrictEqual(qa(w, ".timeline h3").map((e) => e.textContent), ["Beginnings", "Growth"]);
    assert.strictEqual(qa(w, ".timeline .prose p").length, 4);
    click(w, qa(w, "[data-act=sort-move][data-dir=up]")[1]); await sleep(400);
    assert.deepStrictEqual(qa(w, ".timeline h3").map((e) => e.textContent), ["Growth", "Beginnings"]);
  });
  await t("social link: a bare Instagram handle becomes a proper link", async () => {
    await goto(w, "connect");
    click(w, q(w, "[data-act=social-edit]")); await sleep(30);
    const f = q(w, "form[data-form=social]");
    type(w, f, "Platform", "Instagram"); type(w, f, "Label", "Our Instagram"); type(w, f, "URL", "@cocigbogbo"); submit(w, f); await sleep(400);
    const a = qa(w, "a.link-row").find((x) => /Our Instagram/.test(x.textContent));
    assert.strictEqual(a.getAttribute("href"), "https://instagram.com/cocigbogbo");
    assert.strictEqual(a.getAttribute("rel"), "noopener noreferrer");
  });
  await t("social link: javascript: links are refused", async () => {
    click(w, q(w, "[data-act=social-edit]")); await sleep(30);
    const f = q(w, "form[data-form=social]");
    type(w, f, "Platform", "Other"); type(w, f, "Label", "Bad"); type(w, f, "URL", "javascript:alert(1)"); submit(w, f); await sleep(100);
    assert.match(q(w, "#formError").textContent, /doesn't look like a link/);
    click(w, q(w, "[data-act=sheet-close]")); await sleep(60);
  });


  console.log("hymns and photos");
  const fixture = (name) => { const b = fs.readFileSync(path.join(__dirname, "fixtures", name)); return { name, type: "", size: b.length, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
  await t("the reader pulls the words out of a real PowerPoint, in slide order, word for word", async () => {
    const slides = (await w.App.readPptx(fixture("12 Abide with me.pptx"))).slides;
    assert.strictEqual(slides.length, 3);
    assert.strictEqual(slides[0], "Abide with me; fast breaks the morning, lead me home\nLord, with me abide");
    assert.match(slides[1], /Swift to its close[\s\S]*after a soft break/);
    const re = (await w.App.readPptx(fixture("7 Reordered.pptx"))).slides;
    assert.match(re[0], /I need Thy presence/, "slide order was not followed");
  });
  await t("pictures-only and non-pptx files are refused with a plain reason", async () => {
    await assert.rejects(() => w.App.readPptx(fixture("9 Pictures only.pptx")), /No words or music pictures found/);
    await assert.rejects(() => w.App.readPptx(fixture("old.ppt")), /isn't a PowerPoint/);
  });
  await t("admin uploads several PowerPoints, reviews them, and they are saved", async () => {
    await goto(w, "hymns");
    click(w, q(w, "[data-act=hymn-import]")); await sleep(30);
    const input = { files: ["12 Abide with me.pptx", "Praise Him chorus.pptx", "9 Pictures only.pptx", "old.ppt"].map(fixture), value: "x" };
    await w.App.changes["imp-files"](input); await sleep(50);
    const rows = qa(w, ".imp-row");
    assert.strictEqual(rows.length, 4);
    const rowFor = (name) => rows.find((r) => r.textContent.includes(name));
    const abide = rowFor("12 Abide with me.pptx"), chorus = rowFor("Praise Him chorus.pptx");
    assert.strictEqual(abide.querySelector(".imp-num").value, "12");
    assert.strictEqual(abide.querySelector(".imp-title").value, "Abide with me");
    assert.strictEqual(chorus.querySelector("select").value, "Chorus", "file name says chorus");
    assert.ok(rowFor("9 Pictures only.pptx").classList.contains("has-warn") && rowFor("old.ppt").classList.contains("has-warn"));
    assert.match(q(w, "#impSave").textContent, /Save 2 songs/);
    click(w, q(w, "#impSave")); await sleep(500);
    const list = env.call("bootstrap", { token: w.App.state.token }).data.Hymns;
    assert.deepStrictEqual(list.map((h) => h.Title).sort(), ["Abide with me", "Praise Him chorus"]);
    assert.ok(!q(w, "#sheetRoot") || q(w, "#sheetRoot").hidden);
  });
  await t("search finds a hymn by number, by title, and by a line from it", async () => {
    await goto(w, "hymns"); await sleep(50);
    const search = q(w, "#hymnSearch");
    const type = async (v) => { search.value = v; search.dispatchEvent(new w.Event("input", { bubbles: true })); await sleep(180); };
    await type("12");
    assert.deepStrictEqual(qa(w, ".hymn-row strong").map((e) => e.textContent), ["Abide with me"]);
    await type("abide");
    assert.strictEqual(qa(w, ".hymn-row").length, 1);
    await type("little children");   // a line from inside the chorus, found once the words are on the phone
    await w.App.afterSync(); await sleep(150); await type("little children");
    assert.deepStrictEqual(qa(w, ".hymn-row strong").map((e) => e.textContent.replace(/Chorus$/, "")), ["Praise Him chorus"]);
    await type("zzzz");
    assert.match(q(w, "#hymnList").textContent, /Nothing matches/);
    await type("");
    assert.strictEqual(qa(w, ".hymn-row").length, 2);
  });
  await t("opening a hymn shows one verse at a time, with next and back", async () => {
    click(w, qa(w, ".hymn-row").find((r) => /Abide/.test(r.textContent))); await sleep(200);
    assert.ok(q(w, "#reader"));
    assert.match(q(w, ".reader-title").textContent, /12\s*Abide with me/);
    assert.strictEqual(q(w, ".verse").textContent, "Abide with me; fast breaks the morning, lead me home\nLord, with me abide");
    assert.strictEqual(q(w, "#readerCount").textContent, "1 of 3");
    assert.ok(q(w, "[data-act=reader-prev]").disabled);
    click(w, q(w, "[data-act=reader-next]"));
    assert.strictEqual(q(w, "#readerCount").textContent, "2 of 3");
    click(w, q(w, "[data-act=reader-next]"));
    assert.ok(q(w, "[data-act=reader-next]").disabled);
    click(w, q(w, "[data-act=reader-prev]"));
    assert.strictEqual(q(w, "#readerCount").textContent, "2 of 3");
    const before = q(w, "#reader").style.getPropertyValue("--size");
    click(w, q(w, "[data-act=reader-size][data-d='3']"));
    assert.notStrictEqual(q(w, "#reader").style.getPropertyValue("--size"), before);
    click(w, q(w, "[data-act=reader-dark]"));
    assert.ok(q(w, "#reader").classList.contains("dark"));
    click(w, q(w, "[data-act=reader-mode]"));
    assert.strictEqual(qa(w, "#readerBody .verse").length, 3);
    click(w, q(w, "[data-act=sheet-close]")); await sleep(80);
  });
  await t("a hymn can be edited and the new words show straight away", async () => {
    click(w, qa(w, ".hymn-row").find((r) => /Abide/.test(r.textContent))); await sleep(150);
    click(w, q(w, "#reader [data-act=hymn-edit]")); await sleep(150);
    const f = q(w, "form[data-form=hymn]");
    assert.match(f.elements["Lyrics"].value, /Swift to its close/);
    f.elements["Lyrics"].value = "Only one verse now"; submit(w, f); await sleep(500);
    click(w, qa(w, ".hymn-row").find((r) => /Abide/.test(r.textContent))); await sleep(200);
    assert.strictEqual(q(w, ".verse").textContent, "Only one verse now");
    click(w, q(w, "[data-act=sheet-close]")); await sleep(80);
  });
  await t("a member photo is uploaded privately, saved on the member, and shown in the list", async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 7)]).toString("base64");
    w.App.prepFace = async () => ({ b64: jpeg, preview: "data:image/jpeg;base64," + jpeg });
    await goto(w, "members");
    click(w, q(w, "[data-act=record-new][data-sheet=Members]")); await sleep(40);
    assert.ok(q(w, "#memPhoto"), "no photo box on the member form");
    const f = q(w, "form[data-form=record]");
    type(w, f, "FirstName", "Photo"); type(w, f, "Surname", "Person");
    await w.App.changes["member-photo"]({ files: [{ type: "image/jpeg" }], value: "x" });
    assert.ok(q(w, "#memPhoto img.pic.xl"), "preview not shown");
    submit(w, f); await sleep(600);
    const m = env.call("bootstrap", { token: w.App.state.token }).data.Members.find((x) => x.FirstName === "Photo");
    assert.ok(m && m.PhotoID, "PhotoID not saved");
    assert.strictEqual(env.drive.files[m.PhotoID].shared, false, "member photo must stay private");
    assert.ok(qa(w, "#MembersList img.pic").length >= 1, "avatar not in the list");
  });
  await t("on a fresh phone the avatars load from the server, then from the saved copy", async () => {
    const w2 = boot();
    await login(w2, "Ngozi Eze", "Secret-77");
    await goto(w2, "members"); await sleep(900);
    assert.ok(qa(w2, "#MembersList img.pic").length >= 1, "avatar never appeared");
    assert.ok(qa(w2, "#MembersList span.pic[data-photo]").length === 0, "photo still loading");
  });
  await t("the member can be edited to remove the photo, which deletes it from Drive", async () => {
    const m0 = env.call("bootstrap", { token: w.App.state.token }).data.Members.find((x) => x.FirstName === "Photo");
    const row = qa(w, "#MembersList .row").find((r) => /Photo Person/.test(r.textContent));
    click(w, row); await sleep(40);
    click(w, q(w, "[data-act=record-edit]")); await sleep(60);
    click(w, q(w, "[data-act=member-photo-remove]"));
    submit(w, q(w, "form[data-form=record]")); await sleep(600);
    const m1 = env.call("bootstrap", { token: w.App.state.token }).data.Members.find((x) => x.FirstName === "Photo");
    assert.strictEqual(m1.PhotoID, "");
    assert.strictEqual(env.drive.files[m0.PhotoID].trashed, true);
  });


  console.log("music pictures, zones, absence reasons, sharing");
  await t("pictures are found, in order, and a logo repeated on every slide is ignored", async () => {
    const got = await w.App.readPptx(fixture("5 With music.pptx"));
    assert.deepStrictEqual(Array.from(got.slides), ["Verse one words\n[[img:0]]", "[[img:1]]", "Last verse words"]);
    assert.strictEqual(got.media.length, 2);
    assert.ok(got.media.every((m) => /staff|image/i.test(m) || /media\//.test(m)));
  });
  await t("uploading a PowerPoint with music saves the pictures privately and ties them to the song", async () => {
    w.App.shrinkPicture = async (bytes) => ({ mime: "image/png", b64: Buffer.from(bytes).toString("base64") });
    await goto(w, "hymns");
    click(w, q(w, "[data-act=hymn-import]")); await sleep(30);
    await w.App.changes["imp-files"]({ files: [fixture("5 With music.pptx")], value: "x" }); await sleep(50);
    assert.match(q(w, ".imp-row").textContent, /3 slides, 2 music pictures/);
    assert.ok(q(w, "#impPics"), "no option to include the music");
    click(w, q(w, "#impSave")); await sleep(800);
    const idx = env.call("bootstrap", { token: w.App.state.token }).data.Hymns.find((h) => h.Number === "5");
    assert.ok(idx && idx.Pics === 2, JSON.stringify(idx));
    const words = env.call("getHymns", { token: w.App.state.token, ids: [idx.ID] }).data[0].Lyrics;
    const ids = [...words.matchAll(/\[\[img:([A-Za-z0-9_-]+)\]\]/g)].map((m) => m[1]);
    assert.strictEqual(ids.length, 2);
    ids.forEach((id) => assert.strictEqual(env.drive.files[id].shared, false));
  });
  await t("the singing view shows the notes as pictures along with the words", async () => {
    await goto(w, "hymns"); await sleep(80);
    assert.ok(qa(w, ".hymn-row").find((r) => /With music/.test(r.textContent) && /Notes/.test(r.textContent)), "no Notes tag");
    click(w, qa(w, ".hymn-row").find((r) => /With music/.test(r.textContent))); await sleep(500);
    if (/One at a time/.test(q(w, "#rdMode").textContent)) click(w, q(w, "#rdMode"));   // an earlier test left it on show-all
    assert.strictEqual(q(w, ".verse").textContent, "Verse one words");
    const img = q(w, ".note-box img.note-img");
    assert.ok(img && img.getAttribute("src").startsWith("data:image/png;base64,"), "music picture not shown");
    click(w, q(w, "[data-act=reader-next]"));
    assert.ok(!q(w, ".verse") || q(w, ".verse").textContent === "", "picture-only slide should have no words");
    assert.ok(q(w, ".note-box img.note-img"), "second picture missing");
    click(w, q(w, "[data-act=sheet-close]")); await sleep(60);
  });
  await t("importing again can replace a song that already exists instead of duplicating it", async () => {
    const before = env.call("bootstrap", { token: w.App.state.token }).data.Hymns;
    click(w, q(w, "[data-act=hymn-import]")); await sleep(30);
    await w.App.changes["imp-files"]({ files: [fixture("5 With music.pptx")], value: "x" }); await sleep(50);
    assert.match(q(w, ".imp-row").textContent, /already in the book/);
    assert.match(q(w, "#impSave").textContent, /Save 0 songs/);
    const box = q(w, "#impReplace"); box.checked = true; box.dispatchEvent(new w.Event("change", { bubbles: true }));
    assert.match(q(w, "#impSave").textContent, /Save 1 song/);
    click(w, q(w, "#impSave")); await sleep(800);
    const after = env.call("bootstrap", { token: w.App.state.token }).data.Hymns;
    assert.strictEqual(after.length, before.length, "a duplicate was added");
    assert.strictEqual(after.find((h) => h.Number === "5").Pics, 2);
  });
  await t("members get a zone on the form, and the list can be filtered and grouped by zone", async () => {
    await goto(w, "members");
    click(w, q(w, "[data-act=record-new][data-sheet=Members]")); await sleep(40);
    let f = q(w, "form[data-form=record]");
    assert.ok(f.elements["Zone"], "no Zone field");
    type(w, f, "FirstName", "Zed"); type(w, f, "Surname", "One"); type(w, f, "Zone", "Zone 2"); submit(w, f); await sleep(500);
    click(w, q(w, "[data-act=record-new][data-sheet=Members]")); await sleep(40);
    f = q(w, "form[data-form=record]");
    type(w, f, "FirstName", "Yan"); type(w, f, "Surname", "Two"); type(w, f, "Zone", "Zone 10"); submit(w, f); await sleep(500);
    const zoneSel = q(w, '[data-change="members-zone"]');
    assert.deepStrictEqual(qa(w, '[data-change="members-zone"] option').map((o) => o.textContent), ["All zones", "Zone 2", "Zone 10"], "zones should sort in number order");
    zoneSel.value = "Zone 2"; zoneSel.dispatchEvent(new w.Event("change", { bubbles: true }));
    assert.deepStrictEqual(qa(w, "#MembersList .row strong").map((e) => e.textContent), ["Zed One"]);
    zoneSel.value = ""; zoneSel.dispatchEvent(new w.Event("change", { bubbles: true }));
    click(w, q(w, "[data-act=members-group]")); await sleep(30);
    assert.deepStrictEqual(qa(w, "#MembersList .group-head").map((e) => e.textContent.replace(/\s+/g, " ").trim()), ["Zone 2 (1)", "Zone 10 (1)", "No zone (2)"]);
    click(w, q(w, "[data-act=members-group]"));
  });
  await t("attendance can be marked absent with a reason, and the reason shows everywhere it should", async () => {
    await goto(w, "attendance"); await sleep(50);
    const zed = () => q(w, '#takeList [data-member]:not([data-member=""])') && qa(w, "#takeList .att-row").find((r) => /Zed One/.test(r.textContent));
    click(w, zed().querySelector("[data-act=att-reason]")); await sleep(40);
    click(w, qa(w, ".chip").find((c) => c.textContent === "Sick"));
    assert.strictEqual(q(w, "form[data-form=absent]").elements["Reason"].value, "Sick");
    submit(w, q(w, "form[data-form=absent]")); await sleep(500);
    assert.match(zed().textContent, /Absent: Sick/);
    assert.ok(!zed().querySelector(".switch").checked);
    const id = zed().dataset.member;
    const rec = env.call("bootstrap", { token: w.App.state.token }).data.Attendance.find((a) => a.MemberID === id);
    assert.deepStrictEqual([rec.Status, rec.Reason], ["Absent", "Sick"]);
    assert.match(q(w, "#tally").textContent, /marked absent/);
    // absence must not count as being present anywhere
    assert.ok(!w.App.state.data.Attendance.filter((a) => a.Status !== "Absent").some((a) => a.MemberID === id));
    click(w, qa(w, "[data-act=att-tab]").find((b) => b.dataset.tab === "past")); await sleep(50);
    assert.match(q(w, "#attBody").textContent, /Absent, with reasons \(1\)/);
    assert.match(q(w, "#attBody").textContent, /Sick/);
    click(w, qa(w, "[data-act=att-tab]").find((b) => b.dataset.tab === "take")); await sleep(50);
    const sw = zed().querySelector(".switch"); sw.checked = true; sw.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(400);
    const rec2 = env.call("bootstrap", { token: w.App.state.token }).data.Attendance.filter((a) => a.MemberID === id);
    assert.deepStrictEqual(rec2.map((a) => [a.Status, a.Reason]), [["Present", ""]]);
  });
  await t("the Share tab has the link, and the buttons build the right links", async () => {
    await goto(w, "share"); await sleep(40);
    assert.strictEqual(q(w, "#shareLink").value, "https://example.org/coc/");
    let opened = "";
    w.open = (u) => { opened = u; };
    click(w, q(w, "[data-via=whatsapp]"));
    assert.match(opened, /^https:\/\/wa\.me\/\?text=/);
    assert.ok(decodeURIComponent(opened).includes("https://example.org/coc/"));
    q(w, "#shareMsg").value = "Come and see"; click(w, q(w, "[data-via=telegram]"));
    assert.match(decodeURIComponent(opened), /t\.me\/share\/url\?url=https:\/\/example\.org\/coc\/&text=Come and see/);
    assert.ok(q(w, "[data-act=install]"), "install button missing on the share page");
  });


  await t("a phone field with several numbers is split up, never merged into one long number", async () => {
    const L = (x) => Array.from(w.App.phoneList(x));
    assert.deepStrictEqual(L("08031234567 / 09051112222"), ["08031234567", "09051112222"]);
    assert.deepStrictEqual(L("0803 123 4567, 0905 111 2222"), ["0803 123 4567", "0905 111 2222"]);
    assert.deepStrictEqual(L("08031234567 09051112222"), ["08031234567", "09051112222"]);
    assert.deepStrictEqual(L("0803 123 4567 0905 111 2222"), ["0803 123 4567", "0905 111 2222"]);
    assert.deepStrictEqual(L("0803 123 4567 or 0905 111 2222"), ["0803 123 4567", "0905 111 2222"]);
    assert.deepStrictEqual(L("07012345678; 08123456789 | 09051112222"), ["07012345678", "08123456789", "09051112222"]);
    assert.deepStrictEqual(L("08031234567 9051112222"), ["08031234567", "9051112222"]);
    assert.deepStrictEqual(L("+2348031234567, +447911123456"), ["+2348031234567", "+447911123456"]);
    assert.deepStrictEqual(L("+234 803 123 4567"), ["+234 803 123 4567"]);
    assert.deepStrictEqual(L("(0803) 123-4567"), ["(0803) 123-4567"]);
    assert.deepStrictEqual(L("0803-123-4567"), ["0803-123-4567"]);
    assert.deepStrictEqual(L(""), []);
    assert.deepStrictEqual(L("12345"), []);
    assert.strictEqual(w.App.waHref("0803 123 4567"), "https://wa.me/2348031234567");
    assert.strictEqual(w.App.waHref("803 123 4567"), "https://wa.me/2348031234567");
    assert.strictEqual(w.App.waHref("+44 7911 123456"), "https://wa.me/447911123456");
    assert.strictEqual(w.App.telHref("(0803) 123-4567"), "tel:08031234567");
  });
  await t("a member with two numbers gets Call and WhatsApp for each one", async () => {
    const added = env.call("add", { token: w.App.state.token, sheet: "Members", data: { FirstName: "Twin", Surname: "Numbers", Phone: "08031234567 / 09051112222", Status: "Active" } });
    assert.ok(added.success);
    await w.App.sync(true); await sleep(100);
    await goto(w, "members"); await sleep(60);
    click(w, qa(w, "#MembersList .row").find((r) => /Twin Numbers/.test(r.textContent))); await sleep(40);
    const tels = new Set(qa(w, "#sheetBody a[href^='tel:']").map((a) => a.getAttribute("href")));
    assert.deepStrictEqual(Array.from(tels).sort(), ["tel:08031234567", "tel:09051112222"]);
    const was = new Set(qa(w, "#sheetBody a[href^='https://wa.me/']").map((a) => a.getAttribute("href")));
    assert.deepStrictEqual(Array.from(was).sort(), ["https://wa.me/2348031234567", "https://wa.me/2349051112222"]);
    assert.strictEqual(qa(w, "#sheetBody .phone-line").length, 2);
    click(w, q(w, "[data-act=sheet-close]")); await sleep(60);
    await goto(w, "attendance"); await sleep(50);
    click(w, qa(w, "[data-act=att-tab]").find((b) => b.dataset.tab === "missed")); await sleep(60);
    const row = qa(w, "#missList .row").find((r) => /Twin Numbers/.test(r.textContent));
    assert.ok(row, "member not in the missed list");
    assert.deepStrictEqual(Array.from(row.querySelectorAll(".mini-actions a")).map((a) => a.textContent), ["Call 4567", "WhatsApp 4567", "Call 2222", "WhatsApp 2222"]);
    click(w, qa(w, "[data-act=att-tab]").find((b) => b.dataset.tab === "take")); await sleep(40);
  });


  console.log("reports and analysis");
  const RT = () => w.App.reportTools;
  await t("periods are worked out correctly: day, week, month, year and custom", async () => {
    const R = RT().periodRange;
    assert.deepStrictEqual({ ...R("day", "2026-11-25") }, { mode: "day", start: "2026-11-25", end: "2026-11-25" });
    assert.deepStrictEqual({ ...R("week", "2026-11-25") }, { mode: "week", start: "2026-11-22", end: "2026-11-28" });
    assert.deepStrictEqual({ ...R("week", "2026-11-22") }, { mode: "week", start: "2026-11-22", end: "2026-11-28" }, "a Sunday starts its own week");
    assert.strictEqual(R("month", "2026-02-10").end, "2026-02-28");
    assert.strictEqual(R("month", "2028-02-10").end, "2028-02-29");
    assert.deepStrictEqual({ ...R("year", "2026-06-15") }, { mode: "year", start: "2026-01-01", end: "2026-12-31" });
    assert.deepStrictEqual({ ...R("custom", "", "2026-11-10", "2026-11-01") }, { mode: "custom", start: "2026-11-01", end: "2026-11-10" }, "dates entered backwards are swapped");
    const Pv = RT().previousRange;
    assert.deepStrictEqual({ ...Pv(R("month", "2026-01-20")) }, { mode: "month", start: "2025-12-01", end: "2025-12-31" });
    assert.deepStrictEqual({ ...Pv(R("week", "2026-11-25")) }, { mode: "week", start: "2026-11-15", end: "2026-11-21" });
    assert.deepStrictEqual({ ...Pv(R("year", "2026-06-15")) }, { mode: "year", start: "2025-01-01", end: "2025-12-31" });
    assert.deepStrictEqual({ ...Pv(R("custom", "", "2026-11-01", "2026-11-10")) }, { mode: "custom", start: "2026-10-22", end: "2026-10-31" });
    assert.strictEqual(RT().makeBuckets(R("week", "2026-11-25")).length, 7);
    assert.strictEqual(RT().makeBuckets(R("month", "2026-11-10")).length, 5);
    assert.strictEqual(RT().makeBuckets(R("year", "2026-06-15")).length, 12);
    const old = new Date(); old.setFullYear(old.getFullYear() - 5);
    assert.strictEqual(RT().ageGroup({ Birthdate: w.App.localISO(old) }), "Under 13");
    assert.strictEqual(RT().ageGroup({}), "Birthday not set");
  });

  const T = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return w.App.localISO(d); };
  const s3 = (() => { const d = new Date(T(w.App.localISO(), -8) + "T00:00:00"); d.setDate(d.getDate() - d.getDay()); return w.App.localISO(d); })();
  const s2 = T(s3, -7), s1 = T(s3, -14), wed = T(s2, 3);
  await t("set up a known month of attendance, visitors and members", async () => {
    const tok = w.App.state.token, add = (sheet, data) => assert.ok(env.call("add", { token: tok, sheet, data }).success);
    const ids = {};
    [["Ana", "Lytics1", "Zone North", s2], ["Ben", "Lytics2", "Zone North", s2], ["Cy", "Lytics3", "Zone South", ""], ["Di", "Lytics4", "Zone South", ""]].forEach((m) => {
      const r = env.call("add", { token: tok, sheet: "Members", data: { FirstName: m[0], Surname: m[1], Zone: m[2], JoinDate: m[3], Status: "Active" } });
      assert.ok(r.success); ids[m[0]] = r.id;
    });
    const mark = (who, date, svc, status, reason) => assert.ok(env.call("setAttendance", { token: tok, memberId: ids[who], date, serviceType: svc, status, reason }).success);
    mark("Ana", s1, "Sunday Service", "Present"); mark("Ben", s1, "Sunday Service", "Present"); mark("Cy", s1, "Sunday Service", "Present");
    mark("Ana", s2, "Sunday Service", "Present"); mark("Ben", s2, "Sunday Service", "Present"); mark("Cy", s2, "Sunday Service", "Absent", "Sick");
    mark("Ana", s3, "Sunday Service", "Present");
    mark("Ana", wed, "Midweek Service", "Present"); mark("Di", wed, "Midweek Service", "Present");
    add("Visitors", { FirstName: "Vi", Surname: "One", DateVisited: s2, InvitedBy: "Sis Funke", FollowUpStatus: "Contacted" });
    add("Visitors", { FirstName: "Vi", Surname: "Two", DateVisited: T(s2, 1), InvitedBy: "Sis Funke", FollowUpStatus: "Not contacted" });
    add("Prospects", { FirstName: "Pro", Surname: "One", DateContacted: s3, ContactedBy: "Bro Tunde", InterestStatus: "Interested" });
    await w.App.sync(true); await sleep(100);
  });
  const cardOf = (label) => { const el = qa(w, ".rep-stats .stat").find((e) => e.querySelector("span").textContent.includes(label)); return el ? { value: el.querySelector("strong").textContent, note: (el.querySelector(".delta") || {}).textContent || "" } : null; };
  const pick = async (sel, value) => { const el = q(w, sel); el.value = value; el.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(30); };
  await t("a custom period shows the right totals, and compares with the period before", async () => {
    await goto(w, "reports"); await sleep(80);
    click(w, qa(w, "[data-act=rep-mode]").find((b) => b.dataset.mode === "custom")); await sleep(40);
    await pick('[data-change="rep-from"]', s1); await pick('[data-change="rep-to"]', s3);
    assert.strictEqual(cardOf("services held").value, "4");
    assert.strictEqual(cardOf("people present in all").value, "8");
    assert.strictEqual(cardOf("average per service").value, "2");
    assert.strictEqual(cardOf("different people").value, "4");
    assert.strictEqual(cardOf("marked absent").value, "1");
    assert.strictEqual(cardOf("new visitors").value, "2");
    assert.strictEqual(cardOf("new members").value, "2");
    assert.match(cardOf("services held").note, /None recorded the period before/);
    assert.match(q(w, ".insights").textContent, /Average attendance was 2 per service across 4 services/);
    assert.match(q(w, ".insights").textContent, /Best attended: .*3 present/);
    assert.match(q(w, ".insights").textContent, /most common reason given for being absent was Sick/);
  });
  await t("the chart groups by week for this period and follows the service and metric filters", async () => {
    const vals = () => qa(w, ".chart text.val").map((e) => e.textContent);
    assert.deepStrictEqual(vals(), ["3", "4", "1"]);
    await pick('[data-change="rep-service"]', "Sunday Service");
    assert.deepStrictEqual(vals(), ["3", "2", "1"]);
    assert.strictEqual(cardOf("services held").value, "3");
    await pick('[data-change="rep-service"]', "");
    await pick('[data-change="rep-metric"]', "absences");
    assert.deepStrictEqual(vals(), ["1"]);
    await pick('[data-change="rep-metric"]', "visitors");
    assert.deepStrictEqual(vals(), ["2"], JSON.stringify(vals()));
    await pick('[data-change="rep-metric"]', "attendance");
  });
  await t("the breakdown table works out turnout per zone, and sorts when a heading is clicked", async () => {
    const row = (name) => qa(w, ".data tbody tr").find((r) => r.querySelector("th").textContent === name);
    const cells = (name) => Array.from(row(name).querySelectorAll("td")).map((c) => c.textContent);
    assert.deepStrictEqual(cells("Zone North"), ["2", "1.5", "75%", "0"]);
    assert.deepStrictEqual(cells("Zone South"), ["2", "0.5", "25%", "1"]);
    const order = () => qa(w, ".data tbody th").map((e) => e.textContent).filter((n) => /Zone (North|South)/.test(n));
    assert.deepStrictEqual(order(), ["Zone North", "Zone South"], "highest turnout first");
    click(w, q(w, '[data-act=rep-sort][data-col=rate]'));
    assert.deepStrictEqual(order(), ["Zone South", "Zone North"], "second click reverses");
    await pick('[data-change="rep-by"]', "Age group");
    assert.ok(qa(w, ".data tbody th").some((e) => e.textContent === "Birthday not set"));
    await pick('[data-change="rep-by"]', "Zone");
  });
  await t("members are sorted into regular, sometimes, rarely and not seen, and each can be opened", async () => {
    const n = (c) => q(w, '[data-cat="' + c + '"] strong').textContent;
    assert.strictEqual(n("regular"), "1");        // Ana came to 4 of 4
    assert.strictEqual(n("sometimes"), "3");      // Ben 2 of 4, Cy 1 of 4, Di 1 of 4
    click(w, q(w, '[data-cat="regular"]')); await sleep(40);
    assert.match(q(w, "#sheetBody").textContent, /Ana Lytics1/);
    assert.match(q(w, "#sheetBody").textContent, /Came to 4 of 4/);
    click(w, q(w, "[data-act=sheet-close]")); await sleep(60);
  });
  await t("visitors, prospects and absence reasons are counted for the period", async () => {
    const text = q(w, "#repBody").textContent;
    assert.match(text, /Sis Funke\s*2/);
    assert.match(text, /Bro Tunde\s*1/);
    assert.match(text, /Sick\s*1/);
  });
  await t("the attendance for the period can be exported with names, zones and reasons", async () => {
    const rows = RT().periodRows(RT().periodRange("custom", "", s1, s3), "");
    assert.strictEqual(rows.length, 9);
    const away = rows.find((r) => r.Status === "Absent");
    assert.deepStrictEqual([away.Member, away.Zone, away.Reason, away.Date], ["Cy Lytics3", "Zone South", "Sick", s2]);
    assert.strictEqual(RT().periodRows(RT().periodRange("custom", "", s1, s3), "Midweek Service").length, 2);
  });
  await t("day, week, month and year tabs step backwards and forwards", async () => {
    const label = () => q(w, ".period-label").textContent;
    for (const [mode, re] of [["day", /\d{4}$/], ["week", / to .*\d{4}$/], ["month", /^[A-Z][a-z]+ \d{4}$/], ["year", /^\d{4}$/]]) {
      click(w, qa(w, "[data-act=rep-mode]").find((b) => b.dataset.mode === mode)); await sleep(40);
      assert.match(label(), re, mode);
      assert.ok(q(w, "[data-act=rep-step][data-dir='1']").disabled, mode + ": next should be off at the current period");
      const now = label();
      click(w, q(w, "[data-act=rep-step][data-dir='-1']")); await sleep(30);
      assert.notStrictEqual(label(), now, mode + ": did not step back");
      assert.ok(!q(w, "[data-act=rep-step][data-dir='1']").disabled);
      click(w, q(w, "[data-act=rep-today]")); await sleep(30);
      assert.strictEqual(label(), now, mode + ": Today did not return");
    }
    click(w, qa(w, "[data-act=rep-mode]").find((b) => b.dataset.mode === "day")); await sleep(40);
    assert.match(q(w, "#repBody").textContent, /by service/);
    click(w, qa(w, "[data-act=rep-mode]").find((b) => b.dataset.mode === "custom")); await sleep(40);
    click(w, q(w, "[data-act=rep-preset][data-p='7']")); await sleep(40);
    assert.strictEqual(q(w, '[data-change="rep-to"]').value, w.App.localISO());
    assert.strictEqual(q(w, '[data-change="rep-from"]').value, T(w.App.localISO(), -6));
  });


  console.log("officiators");
  const futureDay = T(w.App.localISO(), 3);
  const sheetOpen = () => !q(w, "#sheetRoot").hidden;
  const fillRow = (i, name, person) => {
    const rows = qa(w, ".duty-edit");
    if (name !== null) { const n = rows[i].querySelector(".duty-name"); n.value = name; n.dispatchEvent(new w.Event("input", { bubbles: true })); }
    if (person !== null) { const pe = rows[i].querySelector(".duty-person"); pe.value = person; pe.dispatchEvent(new w.Event("input", { bubbles: true })); }
  };
  await t("the standard list of duties can be edited", async () => {
    await goto(w, "duties"); await sleep(60);
    assert.match(q(w, "#dutyBody").textContent, /Nothing is posted/);
    click(w, q(w, "[data-act=duty-types]")); await sleep(40);
    assert.match(q(w, "form[data-form=duty-types] textarea").value, /Opening prayer/, "the built-in list was not offered");
    const f = q(w, "form[data-form=duty-types]");
    f.elements["names"].value = "Opening prayer\nSermon\nClosing prayer"; submit(w, f); await sleep(500);
    assert.deepStrictEqual(w.App.dutyTools.dutyTypes(), ["Opening prayer", "Sermon", "Closing prayer"]);
  });
  await t("a new service starts from that list, rows can be added and reordered, and one save stores it", async () => {
    click(w, q(w, "[data-act=duty-new]")); await sleep(40);
    const f = q(w, "form[data-form=program-new]");
    type(w, f, "date", futureDay); type(w, f, "program", "Sunday Service"); submit(w, f); await sleep(60);
    assert.deepStrictEqual(qa(w, ".duty-name").map((e) => e.value), ["Opening prayer", "Sermon", "Closing prayer"]);
    fillRow(0, null, "Ana Lytics1"); fillRow(1, null, "Plain Member");
    click(w, q(w, "[data-act=duty-row-add]")); await sleep(20);
    fillRow(3, "Offering", "Guest Giver");
    click(w, qa(w, "[data-act=duty-row-up]")[3]);
    assert.deepStrictEqual(qa(w, ".duty-name").map((e) => e.value), ["Opening prayer", "Sermon", "Offering", "Closing prayer"], "move up did not keep the typed values");
    assert.strictEqual(qa(w, ".duty-person")[2].value, "Guest Giver");
    submit(w, q(w, "form[data-form=program]")); await sleep(600);
    assert.ok(!sheetOpen(), "the editor stayed open");
    const rows = env.call("bootstrap", { token: w.App.state.token }).data.Roster.filter((r) => r.Date === futureDay).sort((a, b) => a.Sort - b.Sort);
    assert.deepStrictEqual(rows.map((r) => [r.Duty, r.Person]), [["Opening prayer", "Ana Lytics1"], ["Sermon", "Plain Member"], ["Offering", "Guest Giver"], ["Closing prayer", ""]]);
    assert.ok(rows[0].MemberID, "a typed member name was not linked to the member");
    assert.strictEqual(rows[2].MemberID, "", "a guest was linked to someone");
    const card = q(w, ".program");
    assert.match(card.textContent, /Sunday Service/);
    assert.match(card.textContent, /In 3 days/);
    assert.match(card.textContent, /Not assigned yet/);
  });
  await t("the same service cannot be set up twice, and a new one can copy the last with names cleared or kept", async () => {
    click(w, q(w, "[data-act=duty-new]")); await sleep(40);
    let f = q(w, "form[data-form=program-new]");
    type(w, f, "date", futureDay); type(w, f, "program", "Sunday Service"); submit(w, f);
    assert.match(q(w, "#formError").textContent, /already on the list/);
    const later = T(w.App.localISO(), 10);
    type(w, f, "date", later); f.elements["start"].value = "copy"; submit(w, f); await sleep(60);
    assert.deepStrictEqual(qa(w, ".duty-name").map((e) => e.value), ["Opening prayer", "Sermon", "Offering", "Closing prayer"]);
    assert.ok(qa(w, ".duty-person").every((e) => e.value === ""), "names were not cleared");
    click(w, q(w, "[data-act=sheet-close]")); await sleep(60);
    click(w, q(w, "[data-act=duty-new]")); await sleep(40);
    f = q(w, "form[data-form=program-new]");
    type(w, f, "date", later); f.elements["start"].value = "keep"; submit(w, f); await sleep(60);
    assert.deepStrictEqual(qa(w, ".duty-person").map((e) => e.value), ["Ana Lytics1", "Plain Member", "Guest Giver", ""]);
    click(w, q(w, "[data-act=sheet-close]")); await sleep(60);
  });
  await t("an existing service can be edited: change a name, drop a duty, and Home shows who is serving next", async () => {
    click(w, q(w, "[data-act=duty-edit]")); await sleep(40);
    fillRow(2, null, "Bro. Replacement");
    click(w, qa(w, "[data-act=duty-row-remove]")[3]);
    submit(w, q(w, "form[data-form=program]")); await sleep(600);
    const rows = env.call("bootstrap", { token: w.App.state.token }).data.Roster.filter((r) => r.Date === futureDay).sort((a, b) => a.Sort - b.Sort);
    assert.deepStrictEqual(rows.map((r) => [r.Duty, r.Person]), [["Opening prayer", "Ana Lytics1"], ["Sermon", "Plain Member"], ["Offering", "Bro. Replacement"]]);
    assert.strictEqual(rows.length, 3, "editing created duplicates");
    await goto(w, "home"); await sleep(60);
    assert.match(q(w, "#homeDuties").textContent, /Serving next/);
    assert.match(q(w, "#homeDuties").textContent, /Bro\. Replacement/);
  });
  await t("the list can be shared as plain text for WhatsApp, and names match with or without a title", async () => {
    const p = w.App.dutyTools.programs().find((x) => x.date === futureDay);
    const text = w.App.dutyTools.programText(p);
    assert.match(text, /^Sunday Service, .*\d{4}\nOpening prayer: Ana Lytics1\nSermon: Plain Member\nOffering: Bro\. Replacement$/);
    assert.strictEqual(w.App.dutyTools.norm("Bro. John  Okon"), w.App.dutyTools.norm("john okon"));
    assert.notStrictEqual(w.App.dutyTools.norm("Sis. Ada"), w.App.dutyTools.norm("Ada Obi"));
  });

  console.log("a plain member sees what the admin published");
  w = boot();
  await login(w, "Ngozi Eze", "Secret-77");
  const memberW = boot();
  await signup(memberW, "Plain Member", "Plain-Pass-9");
  await t("history and links reach members, member records do not", async () => {
    await goto(memberW, "history");
    assert.deepStrictEqual(qa(memberW, ".timeline h3").map((e) => e.textContent), ["Growth", "Beginnings"]);
    await goto(memberW, "connect");
    assert.ok(qa(memberW, "a.link-row").some((x) => /Our Instagram/.test(x.textContent)));
    assert.strictEqual(memberW.App.state.data.Members.length, 0);
    const direct = env.call("bootstrap", { token: memberW.App.state.token });
    assert.ok(!("Members" in direct.data));
  });
  await t("a plain member can search and sing from the hymn book", async () => {
    await goto(memberW, "hymns"); await sleep(100);
    assert.ok(!q(memberW, "[data-act=hymn-import]") && !q(memberW, "[data-act=hymn-edit]"), "member sees upload buttons");
    assert.strictEqual(qa(memberW, ".hymn-row").length, 3);
    click(memberW, qa(memberW, ".hymn-row").find((r) => /With music/.test(r.textContent))); await sleep(700);
    assert.ok(memberW.document.querySelector(".note-box img.note-img"), "a member should see the music too");
    click(memberW, memberW.document.querySelector("[data-act=sheet-close]")); await sleep(60);
    click(memberW, qa(memberW, ".hymn-row").find((r) => /Praise/.test(r.textContent))); await sleep(250);
    assert.strictEqual(q(memberW, ".verse").textContent, "Praise Him, praise Him\nAll ye little children");
    assert.ok(!q(memberW, ".reader [data-act=hymn-edit]"));
    click(memberW, q(memberW, "[data-act=sheet-close]")); await sleep(60);
  });
  await t("a plain member sees who is serving, is told when it is them, and cannot edit", async () => {
    await goto(memberW, "duties"); await sleep(120);
    assert.ok(q(memberW, ".program"), "no service shown");
    assert.ok(!q(memberW, "[data-act=duty-new]") && !q(memberW, "[data-act=duty-edit]") && !q(memberW, "[data-act=duty-types]"), "member sees edit buttons");
    assert.match(q(memberW, ".you-serving").textContent, /You are serving.*Sermon at Sunday Service/);
    const mine = Array.from(memberW.document.querySelectorAll(".duty-row.is-me"));
    assert.strictEqual(mine.length, 1);
    assert.match(mine[0].textContent, /Sermon/);
    assert.match(mine[0].textContent, /You/);
    await goto(memberW, "home"); await sleep(80);
    assert.match(memberW.document.querySelector("#homeDuties").textContent, /You are serving/);
    assert.deepStrictEqual(env.call("bootstrap", { token: memberW.App.state.token }).data.DutyTypes, undefined);
    env.call("deleteProgram", { token: w.App.state.token, date: futureDay, program: "Sunday Service" });
  });
  await t("a disabled account is thrown out on its next request", async () => {
    const owner = env.call("login", { name: "Umoh Elijah", passcode: "Gr8ce-2024" });
    const id = env.call("listUsers", { token: owner.token }).data.find((u) => u.name === "Plain Member").id;
    env.call("setStatus", { token: owner.token, userId: id, status: "Disabled" });
    await memberW.App.sync(true); await sleep(100);
    assert.ok(!q(memberW, "#authRoot").hidden, "still logged in");
    assert.match(q(memberW, "#authError").textContent, /session ended/);
  });

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
