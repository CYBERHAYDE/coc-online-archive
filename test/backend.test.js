const { makeEnv } = require("./gas-mock");
const assert = require("assert");
let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ok   " + name); }
  catch (e) { failed++; console.log("  FAIL " + name + "\n       " + e.message); }
}
const env = makeEnv();
const call = env.call;

console.log("accounts");
t("doGet exposes no data", () => {
  const out = JSON.parse(env.run("doGet()").content);
  assert.deepStrictEqual(Object.keys(out).sort(), ["ok", "service"]);
});
t("rejects unknown action and prototype tricks", () => {
  assert.strictEqual(call("nope").success, false);
  assert.strictEqual(call("constructor").success, false);
  assert.strictEqual(call("__proto__").success, false);
});
t("rejects weak passcodes", () => {
  for (const p of ["123456", "111111", "abcde", "234567", "987654", "password"]) {
    const r = call("register", { name: "Weak Person", passcode: p });
    assert.strictEqual(r.success, false, p);
  }
});
t("rejects formula and odd names", () => {
  for (const n of ["=HYPERLINK(1)", "+234", "<script>", "A", "x".repeat(60)]) {
    assert.strictEqual(call("register", { name: n, passcode: "Gr8ce-2024" }).success, false, n);
  }
});
let umoh, ada;
t("registers a member and returns a token", () => {
  umoh = call("register", { name: "  Umoh   Elijah ", passcode: "Gr8ce-2024" });
  assert.ok(umoh.success && umoh.token.length > 60);
  assert.strictEqual(umoh.user.role, "member");
  assert.strictEqual(umoh.user.name, "Umoh Elijah");
});
t("name uniqueness ignores case and spacing", () => {
  assert.strictEqual(call("register", { name: "umoh elijah", passcode: "Gr8ce-2024" }).success, false);
});
t("passcode is not stored in plain text", () => {
  const rows = JSON.stringify(env.sheets.Users.rows);
  assert.ok(!rows.includes("Gr8ce-2024"));
});
t("login works, wrong passcode fails, same message for unknown name", () => {
  assert.ok(call("login", { name: "Umoh Elijah", passcode: "Gr8ce-2024" }).success);
  const bad = call("login", { name: "Umoh Elijah", passcode: "wrong-pass" });
  const unknown = call("login", { name: "Nobody Here", passcode: "wrong-pass" });
  assert.strictEqual(bad.error, unknown.error);
});
t("locks after 5 wrong attempts, even for the right passcode", () => {
  for (let i = 0; i < 5; i++) call("login", { name: "Lock Test", passcode: "nope-nope" });
  call("register", { name: "Lock Test", passcode: "Right-Pass-1" });
  for (let i = 0; i < 5; i++) call("login", { name: "Lock Test", passcode: "bad-bad-bad" });
  const r = call("login", { name: "Lock Test", passcode: "Right-Pass-1" });
  assert.strictEqual(r.code, "RATE");
});

console.log("permissions");
ada = call("register", { name: "Ada Obi", passcode: "Ada-Pass-77" });
t("member bootstrap has church content but no member records", () => {
  const b = call("bootstrap", { token: umoh.token });
  assert.ok(b.success);
  assert.ok(b.data.History && b.data.SocialLinks && b.data.Announcements && b.data.Congregations);
  for (const k of ["Members", "Attendance", "Visitors", "Prospects"]) assert.ok(!(k in b.data), k + " leaked");
});
t("bad or missing tokens are rejected", () => {
  assert.strictEqual(call("bootstrap", {}).code, "AUTH");
  assert.strictEqual(call("bootstrap", { token: "x".repeat(80) }).code, "AUTH");
});
t("member is blocked from every admin and owner action", () => {
  const calls = [
    ["add", { sheet: "Members", data: { FirstName: "A" } }], ["update", { sheet: "Members", id: "1", data: {} }],
    ["delete", { sheet: "Members", id: "1" }], ["move", { fromSheet: "Visitors", toSheet: "Members", id: "1" }],
    ["setAttendance", { memberId: "1", date: "2026-01-01", serviceType: "Sunday Service" }],
    ["reorder", { sheet: "History", id: "1" }], ["getAudit", {}], ["uploadImage", { mime: "image/png", data: "AA" }],
    ["listUsers", {}], ["setRole", { userId: "1", role: "admin" }], ["setStatus", { userId: "1", status: "Disabled" }],
    ["resetPasscode", { userId: "1", passcode: "Abcdef1!" }], ["deleteUser", { userId: "1" }]
  ];
  for (const [a, p] of calls) {
    const r = call(a, Object.assign({ token: umoh.token }, p));
    assert.strictEqual(r.code, "FORBIDDEN", a + " -> " + JSON.stringify(r));
  }
});
t("users and sessions sheets cannot be touched through generic routes", () => {
  env.run("1"); // sanity
  const r = call("delete", { token: umoh.token, sheet: "Users", id: "x" });
  assert.ok(!r.success);
});

console.log("owner and admin");
t("makeOwner needs an existing account and sets the role", () => {
  env.run('CONFIG.OWNER_NAME = "Nobody Yet"');
  assert.throws(() => env.run("makeOwner()"));
  env.run('CONFIG.OWNER_NAME = "umoh elijah"');
  env.run("makeOwner()");
  const lg = call("login", { name: "Umoh Elijah", passcode: "Gr8ce-2024" });
  umoh = lg;
  assert.strictEqual(lg.user.role, "owner");
});
t("owner can list accounts without any secrets", () => {
  const r = call("listUsers", { token: umoh.token });
  assert.ok(r.success && r.data.length >= 3);
  const text = JSON.stringify(r);
  assert.ok(!/Salt|Hash|passcode/i.test(text.replace(/resetPasscode/g, "")));
});
let adaId;
t("owner makes Ada an admin, and it takes effect on her existing session", () => {
  adaId = call("listUsers", { token: umoh.token }).data.find(u => u.name === "Ada Obi").id;
  assert.strictEqual(call("add", { token: ada.token, sheet: "Members", data: { FirstName: "X" } }).code, "FORBIDDEN");
  assert.ok(call("setRole", { token: umoh.token, userId: adaId, role: "admin" }).success);
  assert.ok(call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Ngozi", Surname: "Eze", Gender: "Female", Phone: "08012345678" } }).success);
});
t("owner cannot change self or another owner, and role values are checked", () => {
  const me = call("listUsers", { token: umoh.token }).data.find(u => u.name === "Umoh Elijah").id;
  assert.ok(!call("setRole", { token: umoh.token, userId: me, role: "member" }).success);
  assert.ok(!call("setRole", { token: umoh.token, userId: adaId, role: "owner" }).success);
  assert.ok(!call("deleteUser", { token: umoh.token, userId: me }).success);
});
t("admin cannot change roles, turn accounts off or delete them", () => {
  assert.strictEqual(call("setRole", { token: ada.token, userId: adaId, role: "member" }).code, "FORBIDDEN");
  assert.strictEqual(call("setStatus", { token: ada.token, userId: adaId, status: "Disabled" }).code, "FORBIDDEN");
  assert.strictEqual(call("deleteUser", { token: ada.token, userId: adaId }).code, "FORBIDDEN");
});
t("admin sees member accounts only, owner sees everyone", () => {
  const seen = call("listUsers", { token: ada.token });
  assert.ok(seen.success && seen.data.length > 0);
  assert.ok(seen.data.every(u => u.role === "member"), "admin saw a non-member account");
  assert.ok(call("listUsers", { token: umoh.token }).data.some(u => u.role === "owner"));
});
t("passcode resets: admin helps members, only the owner helps admins, nobody resets the owner", () => {
  const forgot = call("register", { name: "Forgot Member", passcode: "Old-Pass-8" });
  const list = (tok) => call("listUsers", { token: tok }).data;
  const fid = list(ada.token).find(u => u.name === "Forgot Member").id;
  assert.strictEqual(call("resetPasscode", { token: forgot.token, userId: fid, passcode: "Temp-Pass-9" }).code, "FORBIDDEN");
  assert.ok(!call("resetPasscode", { token: ada.token, userId: fid, passcode: "123456" }).success, "weak temporary passcode accepted");
  assert.ok(call("resetPasscode", { token: ada.token, userId: fid, passcode: "Temp-Pass-9" }).success);
  // the old passcode is dead and the old session is gone
  assert.ok(!call("login", { name: "Forgot Member", passcode: "Old-Pass-8" }).success);
  env.cacheStore.clear();
  assert.strictEqual(call("bootstrap", { token: forgot.token }).code, "AUTH");
  // the temporary one works, but only to choose a new passcode
  const temp = call("login", { name: "Forgot Member", passcode: "Temp-Pass-9" });
  assert.ok(temp.success && temp.user.mustChange === true);
  assert.strictEqual(call("bootstrap", { token: temp.token }).code, "MUST_CHANGE");
  assert.strictEqual(call("add", { token: temp.token, sheet: "Members", data: { FirstName: "x" } }).code, "MUST_CHANGE");
  assert.ok(!call("changePasscode", { token: temp.token, current: "Temp-Pass-9", next: "Temp-Pass-9" }).success, "same passcode accepted");
  assert.ok(!call("changePasscode", { token: temp.token, current: "wrong-one", next: "My-Own-Pass-1" }).success);
  assert.ok(call("changePasscode", { token: temp.token, current: "Temp-Pass-9", next: "My-Own-Pass-1" }).success);
  assert.ok(call("bootstrap", { token: temp.token }).success, "still locked after choosing a passcode");
  const after = call("login", { name: "Forgot Member", passcode: "My-Own-Pass-1" });
  assert.strictEqual(after.user.mustChange, false);
  // an admin cannot reset another admin or the owner, the owner can reset an admin
  const ownerId = call("listUsers", { token: umoh.token }).data.find(u => u.role === "owner").id;
  assert.ok(!call("resetPasscode", { token: ada.token, userId: ownerId, passcode: "Hack-Pass-1" }).success);
  const b2 = call("register", { name: "Second Admin", passcode: "Adm-Pass-22" });
  const b2id = call("listUsers", { token: umoh.token }).data.find(u => u.name === "Second Admin").id;
  call("setRole", { token: umoh.token, userId: b2id, role: "admin" });
  assert.strictEqual(call("resetPasscode", { token: ada.token, userId: b2id, passcode: "Hack-Pass-2" }).code, "FORBIDDEN");
  assert.ok(call("resetPasscode", { token: umoh.token, userId: b2id, passcode: "Owner-Reset-3" }).success);
  assert.ok(!call("resetPasscode", { token: ada.token, userId: adaId, passcode: "Self-Reset-4" }).success, "admin reset their own account through the admin route");
  // a reset clears a lockout
  for (let i = 0; i < 5; i++) call("login", { name: "Forgot Member", passcode: "bad-bad-bad" });
  assert.strictEqual(call("login", { name: "Forgot Member", passcode: "My-Own-Pass-1" }).code, "RATE");
  call("resetPasscode", { token: ada.token, userId: fid, passcode: "Temp-Pass-10" });
  assert.ok(call("login", { name: "Forgot Member", passcode: "Temp-Pass-10" }).success, "lockout survived the reset");
});
t("removing admin takes effect immediately", () => {
  call("setRole", { token: umoh.token, userId: adaId, role: "member" });
  assert.strictEqual(call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Y" } }).code, "FORBIDDEN");
  call("setRole", { token: umoh.token, userId: adaId, role: "admin" });
});

console.log("records");
let memberId;
t("formula text is stored as plain text, not a formula", () => {
  const r = call("add", { token: ada.token, sheet: "Members", data: { FirstName: "=HYPERLINK(\"http://evil\",\"x\")", Surname: "Test" } });
  assert.ok(r.success);
  const sh = env.sheets.Members;
  const w = sh.written.filter(x => x.r > 1);
  assert.ok(w.length > 0 && w.every(x => x.fmt === "@"), "cells were not set to text before writing");
  call("delete", { token: ada.token, sheet: "Members", id: r.id });
});
t("a phone field can hold several numbers", () => {
  const m = call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Many", Surname: "Numbers", Phone: "0803 123 4567 / 0905 111 2222, 0706 111 3333" } });
  assert.ok(m.success, JSON.stringify(m));
  assert.strictEqual(call("bootstrap", { token: ada.token }).data.Members.find(x => x.ID === m.id).Phone, "0803 123 4567 / 0905 111 2222, 0706 111 3333");
  assert.ok(!call("update", { token: ada.token, sheet: "Members", id: m.id, data: { Phone: "0803 123 4567 / ".repeat(8) } }).success, "an over long phone field was accepted");
  call("delete", { token: ada.token, sheet: "Members", id: m.id });
});
t("validates input", () => {
  const bad = [
    { sheet: "Members", data: { FirstName: "A", Gender: "Other" } },
    { sheet: "Members", data: { FirstName: "A", Phone: "call me" } },
    { sheet: "Members", data: { FirstName: "A", Birthdate: "yesterday" } },
    { sheet: "Members", data: {} },
    { sheet: "SocialLinks", data: { Platform: "Facebook", Label: "FB", URL: "javascript:alert(1)" } },
    { sheet: "SocialLinks", data: { Platform: "Hacker", Label: "FB", URL: "https://x.com" } },
    { sheet: "History", data: { Title: "", Body: "x" } },
    { sheet: "History", data: { Title: "t", ImageID: "../../etc/passwd" } },
    { sheet: "Users", data: { Name: "x" } },
    { sheet: "Members", data: { FirstName: "x".repeat(500) } }
  ];
  bad.forEach(b => assert.strictEqual(call("add", Object.assign({ token: ada.token }, b)).success, false, JSON.stringify(b).slice(0, 60)));
});
t("add, list, update, attendance without duplicates, cascade delete", () => {
  memberId = call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Chika", Surname: "Nwosu", Gender: "Female", Phone: "08098765432", Status: "Active" } }).id;
  const d = "2026-11-08";
  assert.ok(call("setAttendance", { token: ada.token, memberId, date: d, serviceType: "Sunday Service", present: true }).changed);
  assert.ok(!call("setAttendance", { token: ada.token, memberId, date: d, serviceType: "Sunday Service", present: true }).changed);
  let b = call("bootstrap", { token: ada.token });
  assert.strictEqual(b.data.Attendance.filter(a => a.MemberID === memberId).length, 1);
  assert.strictEqual(b.data.Attendance[0].MarkedBy, "Ada Obi");
  assert.ok(call("update", { token: ada.token, sheet: "Members", id: memberId, data: { Phone: "0803 000 1111" } }).success);
  assert.ok(call("setAttendance", { token: ada.token, memberId, date: d, serviceType: "Sunday Service", present: false }).changed);
  call("setAttendance", { token: ada.token, memberId, date: d, serviceType: "Midweek Service", present: true });
  assert.ok(call("delete", { token: ada.token, sheet: "Members", id: memberId }).success);
  b = call("bootstrap", { token: ada.token });
  assert.strictEqual(b.data.Attendance.length, 0, "orphan attendance left behind");
});
t("attendance rejects future dates, bad services, unknown members", () => {
  const m = call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Temp" } }).id;
  assert.ok(!call("setAttendance", { token: ada.token, memberId: m, date: "2099-01-01", serviceType: "Sunday Service" }).success);
  assert.ok(!call("setAttendance", { token: ada.token, memberId: m, date: "2026-01-04", serviceType: "Party" }).success);
  assert.ok(!call("setAttendance", { token: ada.token, memberId: "nope", date: "2026-01-04", serviceType: "Sunday Service" }).success);
  call("delete", { token: ada.token, sheet: "Members", id: m });
});
t("moving a visitor keeps gender, phone and address", () => {
  const v = call("add", { token: ada.token, sheet: "Visitors", data: { FirstName: "Tunde", Surname: "Bello", Gender: "Male", Phone: "08011112222", Address: "12 Church Rd", Notes: "met at gate" } }).id;
  assert.ok(call("move", { token: ada.token, fromSheet: "Visitors", toSheet: "Members", id: v }).success);
  const b = call("bootstrap", { token: ada.token });
  const m = b.data.Members.find(x => x.FirstName === "Tunde");
  assert.ok(m && m.Gender === "Male" && m.Phone === "08011112222" && m.Address === "12 Church Rd" && m.Status === "Active" && m.JoinDate);
  assert.ok(!b.data.Visitors.find(x => x.FirstName === "Tunde"));
  assert.ok(!call("move", { token: ada.token, fromSheet: "Members", toSheet: "Visitors", id: m.ID }).success);
  const kept = env.sheets.Visitors.rows.some(r => r.includes("Tunde") && r.includes("Moved"));
  assert.ok(kept, "original visitor row should stay in the sheet marked Moved");
});
t("dates and phones from hand-edited sheet cells come back clean", () => {
  const sh = env.sheets.Members;
  const hdr = sh.rows[0];
  const row = [];
  row[hdr.indexOf("FirstName")] = "Hand"; row[hdr.indexOf("Surname")] = "Typed";
  row[hdr.indexOf("Phone")] = 8023456789;
  row[hdr.indexOf("Birthdate")] = new Date("2000-05-31T23:00:00Z");   // local midnight in Lagos on 1 June
  sh.rows.push(row);
  const b = call("bootstrap", { token: ada.token });
  const m = b.data.Members.find(x => x.FirstName === "Hand");
  assert.strictEqual(m.Phone, "08023456789");
  assert.strictEqual(m.Birthdate, "2000-06-01");
  assert.ok(m.ID && m.ID.length === 12, "row without ID was not given one");
});
t("only active pop-ups reach members; admins see all", () => {
  call("add", { token: ada.token, sheet: "Announcements", data: { Title: "Visible", Message: "m", Active: "Yes", Rev: "1" } });
  call("add", { token: ada.token, sheet: "Announcements", data: { Title: "Hidden", Message: "m", Active: "No", Rev: "1" } });
  assert.deepStrictEqual(call("bootstrap", { token: lg() }).data.Announcements.map(a => a.Title), ["Visible"]);
  assert.strictEqual(call("bootstrap", { token: ada.token }).data.Announcements.length, 2);
});
function lg() { return call("register", { name: "Plain Member " + Math.random().toString(36).slice(2, 7).replace(/\d/g, "x"), passcode: "Plain-Pass-9" }).token; }

console.log("history, links, photos");
t("history sections get sort numbers and can be reordered", () => {
  const a = call("add", { token: ada.token, sheet: "History", data: { Title: "Beginnings", Period: "1960", Body: "p1\n\np2" } }).id;
  const b = call("add", { token: ada.token, sheet: "History", data: { Title: "Growth", Period: "1985", Body: "x" } }).id;
  const c = call("add", { token: ada.token, sheet: "History", data: { Title: "Today", Period: "2026", Body: "y" } }).id;
  const order = () => call("bootstrap", { token: ada.token }).data.History.sort((x, y) => x.Sort - y.Sort).map(h => h.Title);
  assert.deepStrictEqual(order(), ["Beginnings", "Growth", "Today"]);
  call("reorder", { token: ada.token, sheet: "History", id: c, direction: "up" });
  assert.deepStrictEqual(order(), ["Beginnings", "Today", "Growth"]);
  call("reorder", { token: ada.token, sheet: "History", id: a, direction: "up" });   // already first, no change
  assert.deepStrictEqual(order(), ["Beginnings", "Today", "Growth"]);
  assert.strictEqual(call("bootstrap", { token: ada.token }).data.History.find(h => h.Title === "Beginnings").Body, "p1\n\np2");
});
t("social links accept https and reject everything else", () => {
  assert.ok(call("add", { token: ada.token, sheet: "SocialLinks", data: { Platform: "Facebook", Label: "Our page", URL: "https://facebook.com/cocigbogbo" } }).success);
  assert.ok(!call("add", { token: ada.token, sheet: "SocialLinks", data: { Platform: "Facebook", Label: "x", URL: "data:text/html,hi" } }).success);
});
t("photo upload checks type and content, and history can only use uploaded photos", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]).toString("base64");
  const up = call("uploadImage", { token: ada.token, mime: "image/png", data: png });
  assert.ok(up.success && up.fileId);
  assert.ok(!call("uploadImage", { token: ada.token, mime: "image/png", data: Buffer.from("<html>not an image</html>").toString("base64") }).success);
  assert.ok(!call("uploadImage", { token: ada.token, mime: "text/html", data: png }).success);
  assert.ok(!call("add", { token: ada.token, sheet: "History", data: { Title: "Fake", ImageID: "someoneElsesFile123" } }).success);
  const h = call("add", { token: ada.token, sheet: "History", data: { Title: "With photo", ImageID: up.fileId } });
  assert.ok(h.success);
  call("delete", { token: ada.token, sheet: "History", id: h.id });
  assert.strictEqual(env.drive.files[up.fileId].trashed, true);
});

console.log("hymns and member photos");
t("everyone gets a light hymn list, the words come from getHymns", () => {
  const add = call("addHymns", { token: ada.token, items: [
    { Number: "1", Title: "Amazing Grace", Type: "Hymn", Lyrics: "Amazing grace, how sweet the sound\nThat saved a wretch like me\n---\nT'was grace that taught my heart to fear" },
    { Number: "2", Title: "What a Friend", Type: "Hymn", Lyrics: "What a friend we have in Jesus" },
    { Number: "", Title: "Praise Him", Type: "Chorus", Lyrics: "Praise Him, praise Him" }
  ] });
  assert.ok(add.success && add.added === 3, JSON.stringify(add));
  const member = lg();
  const b = call("bootstrap", { token: member });
  assert.strictEqual(b.data.Hymns.length, 3);
  assert.ok(b.data.Hymns.every(h => !("Lyrics" in h) && h.Rev && h.ID));
  const w = call("getHymns", { token: member, ids: b.data.Hymns.map(h => h.ID) });
  assert.strictEqual(w.data.length, 3);
  assert.ok(w.data.find(h => /Amazing grace/.test(h.Lyrics)).Lyrics.includes("\n---\n"));
  assert.strictEqual(call("getHymns", {}).code, "AUTH");
});
t("only admins add or edit hymns, and input is checked", () => {
  const member = lg();
  assert.strictEqual(call("addHymns", { token: member, items: [{ Title: "x", Lyrics: "y" }] }).code, "FORBIDDEN");
  assert.strictEqual(call("add", { token: member, sheet: "Hymns", data: { Title: "x", Lyrics: "y" } }).code, "FORBIDDEN");
  assert.ok(!call("addHymns", { token: ada.token, items: [{ Title: "", Lyrics: "y" }] }).success);
  assert.ok(!call("addHymns", { token: ada.token, items: [{ Title: "t", Lyrics: "" }] }).success);
  assert.ok(!call("addHymns", { token: ada.token, items: [{ Title: "t", Lyrics: "y", Number: "../1" }] }).success);
  assert.ok(!call("addHymns", { token: ada.token, items: [{ Title: "t", Lyrics: "y", Type: "Poem" }] }).success);
  assert.ok(!call("addHymns", { token: ada.token, items: Array(31).fill({ Title: "t", Lyrics: "y" }) }).success);
});
t("editing a hymn changes its Rev so phones fetch the new words", () => {
  const h = call("bootstrap", { token: ada.token }).data.Hymns.find(x => x.Title === "What a Friend");
  const before = h.Rev;
  const start = Date.now(); while (Date.now() === start) {}
  assert.ok(call("update", { token: ada.token, sheet: "Hymns", id: h.ID, data: { Lyrics: "Changed words" } }).success);
  const after = call("bootstrap", { token: ada.token }).data.Hymns.find(x => x.ID === h.ID);
  assert.notStrictEqual(after.Rev, before);
  assert.strictEqual(call("getHymns", { token: ada.token, ids: [h.ID] }).data[0].Lyrics, "Changed words");
});
t("member photos are private, only admins can read them, and they are cleaned up", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]).toString("base64");
  const up = call("uploadImage", { token: ada.token, mime: "image/png", data: png, kind: "member" });
  assert.ok(up.success);
  assert.strictEqual(env.drive.files[up.fileId].shared, false, "member photo was link-shared");
  const pub = call("uploadImage", { token: ada.token, mime: "image/png", data: png });
  assert.strictEqual(env.drive.files[pub.fileId].shared, true);
  const m = call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Pic", Surname: "Person", PhotoID: up.fileId } });
  assert.ok(m.success);
  assert.ok(!call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Fake", PhotoID: "notOurFile123" } }).success);
  const got = call("getPhotos", { token: ada.token, ids: [up.fileId, "notOurFile123"] });
  assert.ok(got.photos[up.fileId].startsWith("data:image/png;base64,"));
  assert.ok(!("notOurFile123" in got.photos));
  assert.strictEqual(call("getPhotos", { token: lg(), ids: [up.fileId] }).code, "FORBIDDEN");
  const mem = call("bootstrap", { token: lg() });
  assert.ok(!("Members" in mem.data));
  const up2 = call("uploadImage", { token: ada.token, mime: "image/png", data: png, kind: "member" });
  assert.ok(call("update", { token: ada.token, sheet: "Members", id: m.id, data: { PhotoID: up2.fileId } }).success);
  assert.strictEqual(env.drive.files[up.fileId].trashed, true, "old photo kept after replacing");
  assert.ok(call("update", { token: ada.token, sheet: "Members", id: m.id, data: { PhotoID: "" } }).success);
  assert.strictEqual(env.drive.files[up2.fileId].trashed, true, "photo kept after removing");
  const up3 = call("uploadImage", { token: ada.token, mime: "image/png", data: png, kind: "member" });
  call("update", { token: ada.token, sheet: "Members", id: m.id, data: { PhotoID: up3.fileId } });
  call("delete", { token: ada.token, sheet: "Members", id: m.id });
  assert.strictEqual(env.drive.files[up3.fileId].trashed, true, "photo kept after deleting the member");
});

console.log("zones, absence reasons, music pictures");
t("members can be given a zone, and it comes back with the record", () => {
  const m = call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Zoned", Surname: "Person", Zone: "Zone B" } });
  assert.ok(m.success);
  assert.strictEqual(call("bootstrap", { token: ada.token }).data.Members.find(x => x.ID === m.id).Zone, "Zone B");
  assert.ok(call("update", { token: ada.token, sheet: "Members", id: m.id, data: { Zone: "Zone C" } }).success);
  assert.strictEqual(call("bootstrap", { token: ada.token }).data.Members.find(x => x.ID === m.id).Zone, "Zone C");
  call("delete", { token: ada.token, sheet: "Members", id: m.id });
});
t("absence is recorded with a reason, can change to present, and can be cleared", () => {
  const m = call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Away", Surname: "Person" } }).id;
  const d = "2026-11-01", svc = "Sunday Service";
  const rows = () => call("bootstrap", { token: ada.token }).data.Attendance.filter(x => x.MemberID === m);
  assert.ok(call("setAttendance", { token: ada.token, memberId: m, date: d, serviceType: svc, status: "Absent", reason: "Sick" }).changed);
  assert.deepStrictEqual(rows().map(x => [x.Status, x.Reason]), [["Absent", "Sick"]]);
  assert.ok(!call("setAttendance", { token: ada.token, memberId: m, date: d, serviceType: svc, status: "Absent", reason: "Sick" }).changed, "same status twice should change nothing");
  assert.ok(call("setAttendance", { token: ada.token, memberId: m, date: d, serviceType: svc, status: "Absent", reason: "Travelling" }).changed);
  assert.strictEqual(rows().length, 1, "changing the reason must not add a second row");
  assert.ok(call("setAttendance", { token: ada.token, memberId: m, date: d, serviceType: svc, status: "Present" }).changed);
  assert.deepStrictEqual(rows().map(x => [x.Status, x.Reason]), [["Present", ""]]);
  assert.ok(call("setAttendance", { token: ada.token, memberId: m, date: d, serviceType: svc, status: "" }).changed);
  assert.strictEqual(rows().length, 0);
  assert.ok(!call("setAttendance", { token: ada.token, memberId: m, date: d, serviceType: svc, status: "Maybe" }).success);
  assert.ok(!call("setAttendance", { token: ada.token, memberId: m, date: d, serviceType: svc, status: "Absent", reason: "x".repeat(200) }).success);
  assert.strictEqual(call("setAttendance", { token: lg(), memberId: m, date: d, serviceType: svc, status: "Absent" }).code, "FORBIDDEN");
  call("setAttendance", { token: ada.token, memberId: m, date: d, serviceType: svc, present: true });   // older apps still work
  assert.strictEqual(rows()[0].Status, "Present");
  call("delete", { token: ada.token, sheet: "Members", id: m });
});
t("music pictures: uploaded privately, tied to a song, readable by members only through that song", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60, 3)]).toString("base64");
  const up = call("uploadImages", { token: ada.token, items: [{ mime: "image/png", data: png }, { mime: "image/png", data: png }] });
  assert.ok(up.success && up.fileIds.length === 2);
  up.fileIds.forEach(id => assert.strictEqual(env.drive.files[id].shared, false, "music pictures must stay private"));
  assert.ok(!call("uploadImages", { token: ada.token, items: Array(6).fill({ mime: "image/png", data: png }) }).success);
  assert.ok(!call("uploadImages", { token: ada.token, items: [{ mime: "image/png", data: Buffer.from("not a picture").toString("base64") }] }).success);
  assert.strictEqual(call("uploadImages", { token: lg(), items: [{ mime: "image/png", data: png }] }).code, "FORBIDDEN");
  const lyrics = "Verse words\n[[img:" + up.fileIds[0] + "]]\n---\n[[img:" + up.fileIds[1] + "]]";
  assert.ok(!call("addHymns", { token: ada.token, items: [{ Title: "Fake", Lyrics: "[[img:notOurFile12345]]" }] }).success, "unknown picture accepted");
  const added = call("addHymns", { token: ada.token, items: [{ Number: "77", Title: "With music", Lyrics: lyrics }] });
  assert.ok(added.success);
  const idx = call("bootstrap", { token: ada.token }).data.Hymns.find(h => h.Number === "77");
  assert.strictEqual(idx.Pics, 2);
  const member = lg();
  const got = call("getHymnImages", { token: member, ids: up.fileIds });
  assert.strictEqual(Object.keys(got.images).length, 2);
  assert.ok(got.images[up.fileIds[0]].startsWith("data:image/png;base64,"));
  const mp = call("uploadImage", { token: ada.token, mime: "image/png", data: png, kind: "member" }).fileId;
  assert.strictEqual(Object.keys(call("getHymnImages", { token: member, ids: [mp] }).images).length, 0, "a member photo leaked through the hymn route");
  assert.strictEqual(call("getHymnImages", {}).code, "AUTH");
  // taking a picture out of the song deletes it; deleting the song deletes the rest
  assert.ok(call("update", { token: ada.token, sheet: "Hymns", id: idx.ID, data: { Lyrics: "Verse words\n[[img:" + up.fileIds[0] + "]]" } }).success);
  assert.strictEqual(env.drive.files[up.fileIds[1]].trashed, true, "removed picture kept");
  assert.strictEqual(env.drive.files[up.fileIds[0]].trashed, false);
  assert.ok(call("delete", { token: ada.token, sheet: "Hymns", id: idx.ID }).success);
  assert.strictEqual(env.drive.files[up.fileIds[0]].trashed, true, "picture kept after the song was deleted");
});

console.log("officiators");
t("a service is saved in one call, and updating it adds, changes, reorders and removes duties", () => {
  const member = call("add", { token: ada.token, sheet: "Members", data: { FirstName: "Duty", Surname: "Doer" } }).id;
  const date = "2030-01-06";
  const save = (extra) => call("saveProgram", Object.assign({ token: ada.token, date, program: "Sunday Service" }, extra));
  const rows = () => call("bootstrap", { token: ada.token }).data.Roster.filter(r => r.Date === date).sort((a, b) => a.Sort - b.Sort);
  assert.ok(save({ items: [{ Duty: "Opening prayer", Person: "Duty Doer", MemberID: member }, { Duty: "Sermon", Person: "Guest Preacher" }, { Duty: "Closing prayer", Person: "" }] }).success);
  let r = rows();
  assert.deepStrictEqual(r.map(x => [x.Duty, x.Person, x.Sort]), [["Opening prayer", "Duty Doer", "1"], ["Sermon", "Guest Preacher", "2"], ["Closing prayer", "", "3"]]);
  assert.strictEqual(r[0].MemberID, member);
  const [a, b, c] = r;
  // reorder, change a person, drop a duty, add one, and a stale ID that belongs to nothing
  assert.ok(save({ origDate: date, origProgram: "Sunday Service", items: [{ ID: c.ID, Duty: "Closing prayer", Person: "Bro. Closer" }, { ID: a.ID, Duty: "Opening prayer", Person: "Duty Doer", MemberID: member }, { ID: "ghostid12345", Duty: "Offering", Person: "New Person" }] }).success);
  r = rows();
  assert.deepStrictEqual(r.map(x => [x.Duty, x.Person]), [["Closing prayer", "Bro. Closer"], ["Opening prayer", "Duty Doer"], ["Offering", "New Person"]]);
  assert.strictEqual(r.find(x => x.Duty === "Closing prayer").ID, c.ID, "an existing duty was recreated instead of updated");
  assert.ok(!r.some(x => x.ID === b.ID), "removed duty still there");
  assert.ok(!r.some(x => x.ID === "ghostid12345"), "a made-up ID was trusted");
  // moving the service to another date and name moves all of its duties with it
  assert.ok(call("saveProgram", { token: ada.token, date: "2030-01-13", program: "Youth Rally", origDate: date, origProgram: "Sunday Service", items: r.map(x => ({ ID: x.ID, Duty: x.Duty, Person: x.Person })) }).success);
  assert.strictEqual(rows().length, 0);
  const moved = call("bootstrap", { token: ada.token }).data.Roster.filter(x => x.Date === "2030-01-13");
  assert.strictEqual(moved.length, 3);
  assert.ok(moved.every(x => x.Program === "Youth Rally"));
  assert.ok(call("deleteProgram", { token: ada.token, date: "2030-01-13", program: "Youth Rally" }).success);
  assert.strictEqual(call("bootstrap", { token: ada.token }).data.Roster.filter(x => x.Date === "2030-01-13").length, 0);
  call("delete", { token: ada.token, sheet: "Members", id: member });
});
t("officiator input is checked, and an unknown member is not linked", () => {
  const base = { token: ada.token, date: "2030-02-03", program: "Sunday Service" };
  assert.ok(!call("saveProgram", Object.assign({}, base, { items: [] })).success);
  assert.ok(!call("saveProgram", Object.assign({}, base, { items: [{ Duty: "", Person: "x" }] })).success);
  assert.ok(!call("saveProgram", Object.assign({}, base, { date: "soon", items: [{ Duty: "x" }] })).success);
  assert.ok(!call("saveProgram", Object.assign({}, base, { program: "", items: [{ Duty: "x" }] })).success);
  assert.ok(!call("saveProgram", Object.assign({}, base, { items: Array(41).fill({ Duty: "x" }) })).success);
  assert.ok(!call("saveProgram", Object.assign({}, base, { items: [{ Duty: "x".repeat(200) }] })).success);
  assert.ok(call("saveProgram", Object.assign({}, base, { items: [{ Duty: "=HYPERLINK(1)", Person: "p", MemberID: "nobody" }] })).success);
  const r = call("bootstrap", { token: ada.token }).data.Roster.find(x => x.Date === "2030-02-03");
  assert.strictEqual(r.MemberID, "", "linked a member that does not exist");
  assert.strictEqual(r.Duty, "=HYPERLINK(1)");
  const w = env.sheets.Roster.written.filter(x => x.r > 1);
  assert.ok(w.every(x => x.fmt === "@"), "roster cells were not set to plain text");
  call("deleteProgram", { token: ada.token, date: "2030-02-03", program: "Sunday Service" });
});
t("everyone can see who is serving, only admins can change it, and old services drop off", () => {
  const member = lg();
  call("saveProgram", { token: ada.token, date: "2030-03-03", program: "Sunday Service", items: [{ Duty: "Sermon", Person: "Someone" }] });
  const seen = call("bootstrap", { token: member }).data;
  assert.ok(seen.Roster.some(r => r.Date === "2030-03-03" && r.Person === "Someone"));
  assert.ok(!("DutyTypes" in seen), "members should not get the admin duty list");
  for (const [a, p] of [["saveProgram", { date: "2030-03-03", program: "x", items: [{ Duty: "d" }] }], ["deleteProgram", { date: "2030-03-03", program: "Sunday Service" }], ["saveDutyTypes", { names: ["a"] }]]) {
    assert.strictEqual(call(a, Object.assign({ token: member }, p)).code, "FORBIDDEN", a);
  }
  const sh = env.sheets.Roster, hdr = sh.rows[0], old = [];
  old[hdr.indexOf("ID")] = "oldrow000001"; old[hdr.indexOf("Date")] = "2019-05-05"; old[hdr.indexOf("Program")] = "Sunday Service"; old[hdr.indexOf("Duty")] = "Sermon"; old[hdr.indexOf("Person")] = "Long Ago";
  sh.rows.push(old);
  assert.ok(!call("bootstrap", { token: member }).data.Roster.some(r => r.Person === "Long Ago"), "a service from years ago is still being sent");
  sh.rows.pop();
  call("deleteProgram", { token: ada.token, date: "2030-03-03", program: "Sunday Service" });
});
t("the standard duties list can be replaced, and duplicates are dropped", () => {
  assert.ok(call("saveDutyTypes", { token: ada.token, names: ["Opening prayer", "Sermon", "opening PRAYER", "  ", "Closing prayer"] }).success);
  assert.deepStrictEqual(call("bootstrap", { token: ada.token }).data.DutyTypes.sort((a, b) => a.Sort - b.Sort).map(d => d.Name), ["Opening prayer", "Sermon", "Closing prayer"]);
  assert.ok(call("saveDutyTypes", { token: ada.token, names: ["Only one"] }).success);
  assert.deepStrictEqual(call("bootstrap", { token: ada.token }).data.DutyTypes.map(d => d.Name), ["Only one"]);
  assert.ok(!call("saveDutyTypes", { token: ada.token, names: [] }).success);
});

console.log("sessions");
t("changing a passcode logs out other devices but not this one", () => {
  const u = call("register", { name: "Sess Person", passcode: "First-Pass-1" });
  const other = call("login", { name: "Sess Person", passcode: "First-Pass-1" });
  assert.ok(!call("changePasscode", { token: u.token, current: "wrong", next: "Second-Pass-2" }).success);
  assert.ok(call("changePasscode", { token: u.token, current: "First-Pass-1", next: "Second-Pass-2" }).success);
  assert.ok(call("bootstrap", { token: u.token }).success);
  env.cacheStore.clear();   // force the sheet lookup instead of the cache
  assert.strictEqual(call("bootstrap", { token: other.token }).code, "AUTH");
  assert.ok(!call("login", { name: "Sess Person", passcode: "First-Pass-1" }).success);
  assert.ok(call("login", { name: "Sess Person", passcode: "Second-Pass-2" }).success);
});
t("logout kills the token", () => {
  const u = call("register", { name: "Leaver Person", passcode: "Leave-Pass-3" });
  assert.ok(call("logout", { token: u.token }).success);
  env.cacheStore.clear();
  assert.strictEqual(call("bootstrap", { token: u.token }).code, "AUTH");
});
t("disabling an account ends its sessions and blocks login; enabling restores it", () => {
  const u = call("register", { name: "Pausable Person", passcode: "Pause-Pass-4" });
  const id = call("listUsers", { token: umoh.token }).data.find(x => x.name === "Pausable Person").id;
  assert.ok(call("setStatus", { token: umoh.token, userId: id, status: "Disabled" }).success);
  assert.strictEqual(call("bootstrap", { token: u.token }).code, "AUTH");
  assert.strictEqual(call("login", { name: "Pausable Person", passcode: "Pause-Pass-4" }).code, "DISABLED");
  assert.ok(call("setStatus", { token: umoh.token, userId: id, status: "Active" }).success);
  assert.ok(call("login", { name: "Pausable Person", passcode: "Pause-Pass-4" }).success);
});
t("owner can reset a passcode and delete an account", () => {
  call("register", { name: "Forgetful Person", passcode: "Old-Pass-5" });
  const id = call("listUsers", { token: umoh.token }).data.find(x => x.name === "Forgetful Person").id;
  assert.ok(!call("resetPasscode", { token: umoh.token, userId: id, passcode: "111111" }).success);
  assert.ok(call("resetPasscode", { token: umoh.token, userId: id, passcode: "Fresh-Pass-6" }).success);
  assert.ok(call("login", { name: "Forgetful Person", passcode: "Fresh-Pass-6" }).success);
  assert.ok(call("deleteUser", { token: umoh.token, userId: id }).success);
  assert.ok(!call("login", { name: "Forgetful Person", passcode: "Fresh-Pass-6" }).success);
});
t("audit log records who did what, and members cannot read it", () => {
  const r = call("getAudit", { token: ada.token });
  assert.ok(r.success && r.data.length > 5);
  assert.ok(r.data.every(x => x.ID), "audit rows need an ID");
  assert.ok(r.data.some(x => x.AdminName === "Ada Obi" && x.Action === "Added"));
  assert.strictEqual(call("getAudit", { token: lg() }).code, "FORBIDDEN");
});

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
