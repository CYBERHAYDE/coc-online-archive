"use strict";
/* Officiators: who is handling which duty at each service or event.
   Everyone can read it. Admins update a whole service in one go. */
(function (App) {
  const { $, $$, esc, icon, state } = App;
  const V = App.views;
  const DEFAULT_DUTIES = ["Presiding", "Song leader", "Opening prayer", "Scripture reading", "Lord's Supper", "Offering", "Sermon", "Closing prayer", "Announcements"];
  const today = () => App.localISO();
  const bySort = (a, b) => (Number(a.Sort) || 0) - (Number(b.Sort) || 0);
  // "Bro. John Okon" and "John Okon" are the same person.
  const TITLES = /^(bro|brother|sis|sister|elder|deacon|dea|evangelist|minister|pastor|mr|mrs|miss)\.?\s+/i;
  const norm = (s) => String(s || "").replace(TITLES, "").replace(/\s+/g, " ").trim().toLowerCase();

  const dutyTypes = () => {
    const l = (state.data.DutyTypes || []).slice().sort(bySort).map((d) => d.Name);
    return l.length ? l : DEFAULT_DUTIES;
  };
  function programs() {
    const map = {};
    (state.data.Roster || []).forEach((r) => {
      const k = r.Date + "|" + r.Program;
      (map[k] = map[k] || { date: r.Date, program: r.Program, rows: [] }).rows.push(r);
    });
    return Object.keys(map).map((k) => { map[k].rows.sort(bySort); return map[k]; });
  }
  const upcoming = () => programs().filter((p) => p.date >= today()).sort((a, b) => a.date.localeCompare(b.date) || a.program.localeCompare(b.program));
  const earlier = () => programs().filter((p) => p.date < today()).sort((a, b) => b.date.localeCompare(a.date) || a.program.localeCompare(b.program));
  const findProgram = (date, program) => programs().find((p) => p.date === date && p.program === program);
  const myName = () => norm(state.user && state.user.name);
  const myDuties = () => {
    const me = myName(), out = [];
    upcoming().forEach((p) => p.rows.forEach((r) => { if (me && norm(r.Person) === me) out.push({ p: p, r: r }); }));
    return out;
  };
  function whenText(date) {
    const n = Math.round((App.parseISO(date) - App.parseISO(today())) / 86400000);
    return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n > 1 && n <= 7 ? "In " + n + " days" : "";
  }
  const programText = (p) => p.program + ", " + App.fmtDate(p.date, true) + "\n" + p.rows.map((r) => r.Duty + ": " + (r.Person || "to be announced")).join("\n");

  function youBanner() {
    const mine = myDuties();
    if (!mine.length) return "";
    return '<p class="callout you-serving"><strong>You are serving.</strong> ' + mine.map((x) => esc(x.r.Duty) + " at " + esc(x.p.program) + " on " + esc(App.fmtDate(x.p.date))).join("; ") + ".</p>";
  }

  function programCard(p, opts) {
    opts = opts || {};
    const admin = App.isAdmin(), me = myName(), w = whenText(p.date);
    const rows = p.rows.slice(0, opts.max || 99).map((r) => {
      const mine = me && norm(r.Person) === me;
      return '<div class="duty-row' + (mine ? " is-me" : "") + '"><dt>' + esc(r.Duty) + "</dt><dd>" + (r.Person ? "<strong>" + esc(r.Person) + "</strong>" + (mine ? ' <span class="tag tag-blue">You</span>' : "") : '<span class="muted">' + (admin ? "Not assigned yet" : "To be announced") + "</span>") +
        (r.Notes ? ' <span class="muted small">' + esc(r.Notes) + "</span>" : "") + "</dd></div>";
    }).join("");
    return '<article class="card program"><header class="program-head"><div><h3>' + esc(p.program) + '</h3><p class="muted">' + esc(App.fmtDate(p.date, true)) + (w ? ' <span class="tag tag-red">' + w + "</span>" : "") + "</p></div>" +
      '<div class="head-actions"><button type="button" class="btn btn-small btn-line" data-act="duty-share" data-date="' + esc(p.date) + '" data-prog="' + esc(p.program) + '">' + icon("share", 16) + "<span>Share</span></button>" +
      (admin && !opts.compact ? '<button type="button" class="btn btn-small" data-act="duty-edit" data-date="' + esc(p.date) + '" data-prog="' + esc(p.program) + '">' + icon("edit", 16) + "<span>Edit</span></button>" : "") + "</div></header>" +
      '<dl class="duty-list">' + rows + "</dl>" +
      (opts.compact && p.rows.length > (opts.max || 99) ? '<p class="muted small">and ' + (p.rows.length - opts.max) + " more</p>" : "") + "</article>";
  }

  /* ================= the screen ================= */
  V.duties = {
    title: "Officiators",
    render(el) {
      const admin = App.isAdmin();
      el.innerHTML = '<div class="page-head"><div><h2 class="page-title">Officiators</h2><p class="muted">Who is handling each duty at our services and events.</p></div><div class="head-actions">' +
        '<button type="button" class="btn btn-line" data-act="print">' + icon("print", 18) + "<span>Print</span></button>" +
        (admin ? '<button type="button" class="btn btn-line" data-act="duty-types">Standard duties</button><button type="button" class="btn" data-act="duty-new">' + icon("plus", 18) + "<span>New service or event</span></button>" : "") + '</div></div><div id="dutyBody"></div>';
      this.fill();
    },
    fill() {
      const box = $("#dutyBody");
      if (!box) return;
      const up = upcoming(), past = earlier();
      let html = youBanner();
      html += up.length ? up.map((p) => programCard(p)).join("") : '<p class="empty">' + (admin() ? "Nothing is posted for the coming days. Tap New service or event to set up this Sunday." : "Nothing has been posted for the coming days. Please check back soon.") + "</p>";
      if (past.length) html += '<details class="rep-sec" id="dutyEarlier"><summary>Earlier services (' + past.length + ')</summary><div class="rep-body">' + past.slice(0, 20).map((p) => programCard(p)).join("") + "</div></details>";
      const open = $("#dutyEarlier") && $("#dutyEarlier").open;
      box.innerHTML = html;
      if (open && $("#dutyEarlier")) $("#dutyEarlier").open = true;
    }
  };
  const admin = () => App.isAdmin();

  // A short card on the Home screen so nobody has to hunt for it.
  App.homeDuties = () => {
    const next = upcoming()[0];
    if (!next) return "";
    return '<div class="sec-head"><h3 class="sec">Serving next</h3><button type="button" class="link-btn" data-act="go" data-to="duties">See all</button></div>' + youBanner() + programCard(next, { compact: true, max: 6 });
  };

  /* ================= sharing ================= */
  App.actions["duty-share"] = async (el) => {
    const p = findProgram(el.dataset.date, el.dataset.prog);
    if (!p) return;
    const text = programText(p);
    if (navigator.share) { try { await navigator.share({ title: p.program, text: text }); return; } catch (e) { if (e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(text); App.toast("Copied. Paste it into WhatsApp or a message."); }
    catch (e) { App.toast("Press and hold to copy.", { duration: 4000 }); }
  };

  /* ================= the editor ================= */
  let ED = null;   // { orig: {date, program} | null, date, program, rows: [{ID, Duty, Person}] }

  function editorHTML() {
    const people = state.data.Members.filter(App.isActiveMember).map(App.fullName).filter(Boolean).sort();
    const names = Array.from(new Set(App.CONFIG.SERVICES.concat(programs().map((p) => p.program)))).sort();
    return App.sheetHead(ED.orig ? "Edit officiators" : "Set up officiators") +
      '<form data-form="program" class="sheet-pad form" novalidate>' +
      '<div class="form-grid"><label class="field"><span>Date</span><input type="date" name="date" required value="' + esc(ED.date) + '"></label>' +
      '<label class="field"><span>Service or event</span><input name="program" list="progList" maxlength="80" required value="' + esc(ED.program) + '"></label></div>' +
      '<datalist id="progList">' + names.map((n) => '<option value="' + esc(n) + '">').join("") + '</datalist><datalist id="peopleList">' + people.map((n) => '<option value="' + esc(n) + '">').join("") + "</datalist>" +
      '<div id="dutyRows" class="duty-edit-list"></div>' +
      '<button type="button" class="btn btn-line btn-small" data-act="duty-row-add">' + icon("plus", 16) + "<span>Add a duty</span></button>" +
      '<p class="hint">Start typing a name and pick a member from the list, or type any name, such as a visiting preacher. Leave a name empty to fill it in later.</p>' +
      '<p class="form-error" id="formError" role="alert"></p>' +
      '<div class="actions">' + (ED.orig ? '<button type="button" class="btn btn-danger-line" data-act="duty-delete">Delete this service</button>' : "") + '<button type="submit" class="btn">Save</button></div></form>';
  }
  function drawRows(focusLast) {
    const box = $("#dutyRows");
    if (!box) return;
    box.innerHTML = ED.rows.map((r, i) => '<div class="duty-edit"><input class="duty-name" data-search="duty-name" data-i="' + i + '" value="' + esc(r.Duty) + '" maxlength="80" placeholder="Duty" aria-label="Duty ' + (i + 1) + '">' +
      '<input class="duty-person" data-search="duty-person" data-i="' + i + '" value="' + esc(r.Person) + '" maxlength="100" list="peopleList" autocomplete="off" placeholder="Who is doing it?" aria-label="Person for duty ' + (i + 1) + '">' +
      '<span class="duty-tools"><button type="button" class="icon-btn" data-act="duty-row-up" data-i="' + i + '" aria-label="Move up"' + (i === 0 ? " disabled" : "") + ">" + icon("up", 18) + '</button><button type="button" class="icon-btn" data-act="duty-row-down" data-i="' + i + '" aria-label="Move down"' + (i === ED.rows.length - 1 ? " disabled" : "") + ">" + icon("down", 18) + '</button><button type="button" class="icon-btn" data-act="duty-row-remove" data-i="' + i + '" aria-label="Remove duty ' + (i + 1) + '">' + icon("trash", 18) + "</button></span></div>").join("");
    if (focusLast) { const n = $$(".duty-name", box); if (n.length) n[n.length - 1].focus(); }
  }
  function openEditor(ed) { ED = ed; App.sheet.show(editorHTML()); drawRows(false); }
  App.searches["duty-name"] = (v, el) => { ED.rows[+el.dataset.i].Duty = v; };
  App.searches["duty-person"] = (v, el) => { ED.rows[+el.dataset.i].Person = v; };
  App.actions["duty-row-add"] = () => { ED.rows.push({ ID: "", Duty: "", Person: "" }); drawRows(true); };
  App.actions["duty-row-remove"] = (el) => { ED.rows.splice(+el.dataset.i, 1); drawRows(false); };
  const swap = (i, j) => { if (j < 0 || j >= ED.rows.length) return; const t = ED.rows[i]; ED.rows[i] = ED.rows[j]; ED.rows[j] = t; drawRows(false); };
  App.actions["duty-row-up"] = (el) => swap(+el.dataset.i, +el.dataset.i - 1);
  App.actions["duty-row-down"] = (el) => swap(+el.dataset.i, +el.dataset.i + 1);

  App.actions["duty-edit"] = (el) => {
    const p = findProgram(el.dataset.date, el.dataset.prog);
    if (!p || !App.isAdmin()) return;
    openEditor({ orig: { date: p.date, program: p.program }, date: p.date, program: p.program, rows: p.rows.map((r) => ({ ID: r.ID, Duty: r.Duty, Person: r.Person })) });
  };

  App.forms.program = async (form) => {
    const err = $("#formError");
    const date = form.elements["date"].value, program = form.elements["program"].value.trim();
    if (!date) { err.textContent = "Pick the date."; return; }
    if (!program) { err.textContent = "Give the service or event a name."; return; }
    const rows = ED.rows.filter((r) => r.Duty.trim() || r.Person.trim());
    if (!rows.length) { err.textContent = "Add at least one duty."; return; }
    if (rows.some((r) => !r.Duty.trim())) { err.textContent = "Every row needs a duty name. Remove the empty ones."; return; }
    if (!state.online) { err.textContent = "You need a connection to update the officiators."; return; }
    const byName = {};
    state.data.Members.filter(App.isActiveMember).forEach((m) => { byName[norm(App.fullName(m))] = m.ID; });
    const items = rows.map((r) => ({ ID: r.ID || "", Duty: r.Duty.trim(), Person: r.Person.trim(), MemberID: byName[norm(r.Person)] || "" }));
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      await App.api("saveProgram", { date: date, program: program, items: items, origDate: ED.orig ? ED.orig.date : "", origProgram: ED.orig ? ED.orig.program : "" });
      App.sheet.close();
      App.sync();                      // refresh in the background: the form does not wait for it
      App.toast("Saved.");
    } catch (e) { err.textContent = e.network ? "Couldn't reach the server. Check your connection." : e.message; btn.disabled = false; }
  };
  App.actions["duty-delete"] = async () => {
    if (!ED || !ED.orig) return;
    const ok = await App.confirm({ title: "Delete this service?", message: "The officiators for " + ED.orig.program + " on " + App.fmtDate(ED.orig.date) + " will be removed.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try { await App.api("deleteProgram", { date: ED.orig.date, program: ED.orig.program }); App.sheet.close(); App.sync(); App.toast("Deleted."); }
    catch (e) { App.toast(e.network ? "You need a connection for that." : e.message, { error: true }); }
  };

  /* ================= starting a new service ================= */
  const nextSunday = () => { const d = App.parseISO(today()); d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); return App.localISO(d); };
  App.actions["duty-new"] = () => {
    if (!App.isAdmin()) return;
    const names = Array.from(new Set(App.CONFIG.SERVICES.concat(programs().map((p) => p.program)))).sort();
    App.sheet.show(App.sheetHead("New service or event") +
      '<form data-form="program-new" class="sheet-pad form" novalidate>' +
      '<div class="form-grid"><label class="field"><span>Date</span><input type="date" name="date" required value="' + esc(nextSunday()) + '"></label>' +
      '<label class="field"><span>Service or event</span><input name="program" list="progList2" maxlength="80" required value="Sunday Service"></label></div>' +
      '<datalist id="progList2">' + names.map((n) => '<option value="' + esc(n) + '">').join("") + "</datalist>" +
      '<label class="field"><span>Start with</span><select name="start"><option value="standard">The standard list of duties</option><option value="copy">The last one with the same name, names cleared</option><option value="keep">The last one with the same name, names kept</option></select></label>' +
      '<p class="form-error" id="formError" role="alert"></p><div class="actions"><button type="submit" class="btn">Continue</button></div></form>');
  };
  App.forms["program-new"] = (form) => {
    const err = $("#formError");
    const date = form.elements["date"].value, program = form.elements["program"].value.trim(), start = form.elements["start"].value;
    if (!date || !program) { err.textContent = "Pick a date and give the service a name."; return; }
    if (findProgram(date, program)) { err.textContent = "That service is already on the list. Open it and tap Edit."; return; }
    let rows = dutyTypes().map((d) => ({ ID: "", Duty: d, Person: "" })), note = "";
    if (start !== "standard") {
      const last = programs().filter((p) => p.program.toLowerCase() === program.toLowerCase()).sort((a, b) => b.date.localeCompare(a.date))[0];
      if (last) rows = last.rows.map((r) => ({ ID: "", Duty: r.Duty, Person: start === "keep" ? r.Person : "" }));
      else note = "There is no earlier " + program + " to copy, so the standard duties are used.";
    }
    openEditor({ orig: null, date: date, program: program, rows: rows });
    if (note) App.toast(note, { duration: 5000 });
  };

  /* ================= the standard list ================= */
  App.actions["duty-types"] = () => {
    if (!App.isAdmin()) return;
    App.sheet.show(App.sheetHead("Standard duties") +
      '<form data-form="duty-types" class="sheet-pad form" novalidate>' +
      '<p class="muted">Every new service starts with this list. Type one duty on each line, in the order you want them.</p>' +
      '<label class="field"><span>Duties</span><textarea name="names" rows="12" class="lyrics-box" spellcheck="false">' + esc(dutyTypes().join("\n")) + "</textarea></label>" +
      '<p class="form-error" id="formError" role="alert"></p><div class="actions"><button type="submit" class="btn">Save list</button></div></form>');
  };
  App.forms["duty-types"] = async (form) => {
    const err = $("#formError");
    const names = form.elements["names"].value.split("\n").map((x) => x.trim()).filter(Boolean);
    if (!names.length) { err.textContent = "Add at least one duty."; return; }
    if (!state.online) { err.textContent = "You need a connection to change the list."; return; }
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    try { await App.api("saveDutyTypes", { names: names }); App.sheet.close(); App.sync(); App.toast("Saved."); }
    catch (e) { err.textContent = e.network ? "Couldn't reach the server." : e.message; btn.disabled = false; }
  };

  App.dutyTools = { programs: programs, upcoming: upcoming, programText: programText, norm: norm, myDuties: myDuties, dutyTypes: dutyTypes };
})(window.App);
