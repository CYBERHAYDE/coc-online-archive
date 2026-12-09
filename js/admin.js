"use strict";
/* Admin screens. Every one of these is also enforced on the server, so a hidden button is never the only lock. */
(function (App) {
  const { $, $$, esc, icon, state, fmtDate } = App;
  const V = App.views;
  // A row with Status "Absent" is a recorded absence (with a reason). Everything else, including older rows, means present.
  const presentRows = () => state.data.Attendance.filter((a) => a.Status !== "Absent");
  // The filter lists are built once when a screen opens, so refill them when new zones or departments appear.
  const refill = (sel, allLabel, items, want) => {
    if (!sel) return "";
    const keep = items.indexOf(want) > -1 ? want : "";
    const html = '<option value="">' + allLabel + "</option>" + items.map((x) => "<option>" + esc(x) + "</option>").join("");
    if (sel.dataset.sig !== html) { sel.innerHTML = html; sel.dataset.sig = html; }
    sel.value = keep;
    return keep;
  };
  const zonesList = () => Array.from(new Set(state.data.Members.map((m) => m.Zone).filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  /* ================= saving and deleting with instant feedback ================= */
  // Saving is instant on screen: the change shows and the form closes at once, and the send and the refresh happen in the
  // background. A new record gets a temporary id; a quick second edit of it waits for the real one.
  const pendingWrites = {}, realIds = {};
  const settle = async (id) => {
    if (id && pendingWrites[id]) { try { await pendingWrites[id]; } catch (e) { /* its own error was already shown */ } return realIds[id] || id; }
    return id;
  };
  App.settle = settle;
  const origById = App.byId;
  App.byId = (sheet, id) => origById(sheet, id) || (realIds[id] ? origById(sheet, realIds[id]) : undefined);   // a tap on a row that has just been given its real id still finds it
  App.saveRecord = async (sheet, id, data, opts) => {
    id = await settle(id);
    let pendingId = null;
    const optimistic = () => {
      if (id) { const r = App.byId(sheet, id); if (r) Object.assign(r, data); }
      else { pendingId = "pending-" + Date.now() + Math.random().toString(36).slice(2, 6); state.data[sheet].push(Object.assign({ ID: pendingId }, data)); }
    };
    const payload = id ? { sheet: sheet, id: id, data: data } : { sheet: sheet, data: data };
    if (!opts || opts.fast !== false) {
      const sent = App.write(id ? "update" : "add", payload, optimistic);
      App.persist(); App.refreshView();
      if (pendingId) pendingWrites[pendingId] = sent;
      const mine = pendingId;
      sent.then((res) => {
        if (mine && res && res.id) { realIds[mine] = res.id; const r = state.data[sheet].find((x) => x.ID === mine); if (r) r.ID = res.id; App.persist(); App.refreshView(); }
        if (res && res.queued) App.toast("No signal. Saved on this phone and will send when you're back online.");
        else syncSoon();
      }).catch((e) => { App.toast("Not saved: " + e.message, { error: true }); App.sync(); })
        .then(() => { if (mine) delete pendingWrites[mine]; });
      return true;
    }
    try {
      const res = await App.write(id ? "update" : "add", payload, optimistic);
      App.persist(); App.refreshView();
      if (res.queued) App.toast("No signal. Saved on this phone and will send when you're back online.");
      else await App.sync();
      return true;
    } catch (e) {
      App.toast(e.message, { error: true });
      await App.sync();
      return false;
    }
  };
  App.deleteRecord = async (sheet, id) => {
    id = await settle(id);
    try {
      const res = await App.write("delete", { sheet: sheet, id: id }, () => {
        state.data[sheet] = state.data[sheet].filter((r) => r.ID !== id);
        if (sheet === "Members") state.data.Attendance = state.data.Attendance.filter((a) => a.MemberID !== id);
      });
      App.persist(); App.refreshView();
      App.toast(res.queued ? "Deleted here. Will send when you're back online." : "Deleted.");
      if (!res.queued) syncSoon();
    } catch (e) { App.toast(e.message, { error: true }); await App.sync(); }
  };
  let syncTimer = null;
  const syncSoon = () => { clearTimeout(syncTimer); syncTimer = setTimeout(() => App.sync(), 1200); };
  App.syncSoon = syncSoon;

  /* ================= field definitions ================= */
  const MARITAL = ["Single", "Married", "Widowed", "Divorced"];
  const FIELDS = {
    Members: [
      { k: "FirstName", l: "First name", req: 1 }, { k: "Surname", l: "Surname" },
      { k: "Gender", l: "Gender", sel: ["Male", "Female"] }, { k: "Phone", l: "Phone", t: "tel", ph: "Separate several numbers with a comma" },
      { k: "Address", l: "Address", wide: 1 }, { k: "Birthdate", l: "Birthday", t: "date" },
      { k: "Department", l: "Department", list: "deptList" }, { k: "Zone", l: "Zone", list: "zoneList" }, { k: "JoinDate", l: "Date joined", t: "date" },
      { k: "Status", l: "Status", sel: ["Active", "Inactive", "Transferred"], noblank: 1 },
      { k: "Occupation", l: "Occupation" }, { k: "MaritalStatus", l: "Marital status", sel: MARITAL },
      { k: "EmergencyContactName", l: "Emergency contact" }, { k: "EmergencyContactPhone", l: "Emergency phone", t: "tel", ph: "Separate several numbers with a comma" },
      { k: "EmergencyContactRelationship", l: "Relationship to them" }
    ],
    Visitors: [
      { k: "FirstName", l: "First name", req: 1 }, { k: "Surname", l: "Surname" },
      { k: "Gender", l: "Gender", sel: ["Male", "Female"] }, { k: "Phone", l: "Phone", t: "tel", ph: "Separate several numbers with a comma" },
      { k: "Address", l: "Address", wide: 1 }, { k: "DateVisited", l: "Date visited", t: "date" },
      { k: "InvitedBy", l: "Invited by" }, { k: "FollowUpStatus", l: "Follow-up", sel: ["Not contacted", "Contacted", "Visited home", "Attending", "Not interested"], noblank: 1 },
      { k: "Notes", l: "Notes", area: 1, wide: 1 }
    ],
    Prospects: [
      { k: "FirstName", l: "First name", req: 1 }, { k: "Surname", l: "Surname" },
      { k: "Gender", l: "Gender", sel: ["Male", "Female"] }, { k: "Phone", l: "Phone", t: "tel", ph: "Separate several numbers with a comma" },
      { k: "Location", l: "Location", wide: 1 }, { k: "DateContacted", l: "Date contacted", t: "date" },
      { k: "ContactedBy", l: "Contacted by" }, { k: "InterestStatus", l: "Interest", sel: ["New", "Interested", "Following up", "Not interested"], noblank: 1 },
      { k: "Notes", l: "Notes", area: 1, wide: 1 }
    ],
    Congregations: [
      { k: "Name", l: "Name of church", req: 1, wide: 1 }, { k: "Address", l: "Address", wide: 1 },
      { k: "ContactPerson", l: "Contact person" }, { k: "ContactPhone", l: "Contact phone", t: "tel", ph: "Separate several numbers with a comma" },
      { k: "Notes", l: "Notes", area: 1, wide: 1 }
    ],
    Announcements: [
      { k: "Title", l: "Title", req: 1, wide: 1 }, { k: "Message", l: "Message", area: 1, wide: 1, rows: 7 },
      { k: "Active", l: "Show as a pop-up", sel: ["Yes", "No"], noblank: 1 }
    ]
  };
  const NOUN = { Members: "member", Visitors: "visitor", Prospects: "prospect", Congregations: "congregation", Announcements: "pop-up" };
  const DEFAULTS = {
    Members: () => ({ Status: "Active", JoinDate: App.localISO() }),
    Visitors: () => ({ DateVisited: App.localISO(), FollowUpStatus: "Not contacted" }),
    Prospects: () => ({ DateContacted: App.localISO(), InterestStatus: "New" }),
    Congregations: () => ({}), Announcements: () => ({ Active: "Yes" })
  };
  const recordTitle = (sheet, r) => (sheet === "Congregations" ? r.Name : sheet === "Announcements" ? r.Title : App.displayName(r));

  function fieldHTML(f, value) {
    const v = value || "";
    const common = ' name="' + f.k + '"' + (f.req ? " required" : "");
    let control;
    if (f.sel) {
      const opts = f.sel.slice();
      if (v && opts.indexOf(v) === -1) opts.push(v);
      control = "<select" + common + ">" + (f.noblank ? "" : '<option value="">Not set</option>') + opts.map((o) => "<option" + (o === v ? " selected" : "") + ">" + esc(o) + "</option>").join("") + "</select>";
    } else if (f.area) {
      control = "<textarea" + common + ' rows="' + (f.rows || 3) + '" maxlength="' + (f.k === "Message" ? 2000 : 1000) + '">' + esc(v) + "</textarea>";
    } else {
      control = "<input" + common + ' type="' + (f.t || "text") + '"' + (f.t === "date" ? ' max="2100-12-31"' : "") + ' maxlength="150"' + (f.t === "tel" ? ' inputmode="tel" autocomplete="off"' : "") + (f.ph ? ' placeholder="' + esc(f.ph) + '"' : "") + (f.list ? ' list="' + f.list + '"' : "") + ' value="' + esc(v) + '">';
    }
    return '<label class="field' + (f.wide ? " wide" : "") + '"><span>' + esc(f.l) + "</span>" + control + "</label>";
  }

  /* ================= generic detail and form sheets ================= */
  function infoRows(sheet, r) {
    return FIELDS[sheet].filter((f) => r[f.k] && f.k !== "Title" && f.k !== "Name" && f.k !== "FirstName" && f.k !== "Surname").map((f) => {
      let val = esc(r[f.k]);
      if (f.t === "date") val = esc(fmtDate(r[f.k]));
      else if (f.t === "tel" && App.phoneList(r[f.k]).length) val = App.phoneList(r[f.k]).map((n) => '<a href="' + esc(App.telHref(n)) + '">' + esc(n) + "</a>").join(", ");
      else if (f.area) val = '<span class="prose">' + App.paragraphs(r[f.k]) + "</span>";
      return "<dt>" + esc(f.l) + "</dt><dd>" + val + "</dd>";
    }).join("");
  }

  function memberStats(id) {
    const att = presentRows();
    const sundays = Array.from(new Set(att.filter((a) => a.ServiceType === "Sunday Service").map((a) => a.Date))).sort().reverse().slice(0, 8);
    const mine = att.filter((a) => a.MemberID === id);
    const mineDates = new Set(mine.map((a) => a.Date));
    const last = mine.reduce((m, a) => (a.Date > m ? a.Date : m), "");
    return { total: sundays.length, present: sundays.filter((d) => mineDates.has(d)).length, last: last };
  }

  // One Call and one WhatsApp button for each number in the field, never the numbers joined together.
  const contactButtons = (phone, compact) => {
    const nums = App.phoneList(phone);
    if (!nums.length) return "";
    const btn = (href, label, ext) => '<a class="btn btn-line' + (compact ? " btn-small" : "") + '" href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : "") + ">" + esc(label) + "</a>";
    if (nums.length === 1) return btn(App.telHref(nums[0]), "Call") + btn(App.waHref(nums[0]), "WhatsApp", true);
    if (compact) return nums.map((n) => { const tag = App.digits(n).slice(-4); return btn(App.telHref(n), "Call " + tag) + btn(App.waHref(n), "WhatsApp " + tag, true); }).join("");
    return '<div class="phone-list">' + nums.map((n) => '<div class="phone-line"><span class="phone-num">' + esc(n) + "</span>" + btn(App.telHref(n), "Call") + btn(App.waHref(n), "WhatsApp", true) + "</div>").join("") + "</div>";
  };

  App.contactButtons = contactButtons;
  App.actions["record-open"] = (el) => {
    const sheet = el.dataset.sheet, r = App.byId(sheet, el.dataset.id);
    if (!r) return;
    const admin = App.isAdmin();
    const pending = App.isPending(r.ID);
    let extra = "", actions = "";
    if (sheet === "Members" && admin) {
      const s = memberStats(r.ID);
      extra = '<p class="callout">' + (s.total ? "Present at <strong>" + s.present + " of the last " + s.total + "</strong> Sunday services." : "No Sunday attendance recorded yet.") + (s.last ? " Last seen " + esc(fmtDate(s.last)) + "." : "") + "</p>" +
        (pending ? "" : '<div class="inline-form"><select id="markService" aria-label="Service">' + App.CONFIG.SERVICES.map((x) => "<option>" + esc(x) + "</option>").join("") + '</select><button type="button" class="btn" data-act="mark-today" data-id="' + esc(r.ID) + '">Mark present today</button></div>');
    }
    if (sheet === "Congregations" && r.Address) {
      extra = '<p><a href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(r.Address) + '" target="_blank" rel="noopener noreferrer">Open the address in Maps</a></p>';
    }
    const phone = r.Phone || r.ContactPhone;
    const contact = contactButtons(phone);
    if (sheet === "Visitors" && admin && !pending) actions += '<button type="button" class="btn" data-act="record-move" data-from="Visitors" data-to="Members" data-id="' + esc(r.ID) + '">Make a member</button>';
    if (sheet === "Prospects" && admin && !pending) actions += '<button type="button" class="btn" data-act="record-move" data-from="Prospects" data-to="Visitors" data-id="' + esc(r.ID) + '">Move to visitors</button>';
    if (admin && !pending) actions += '<button type="button" class="btn btn-line" data-act="record-edit" data-sheet="' + sheet + '" data-id="' + esc(r.ID) + '">' + icon("edit", 16) + "<span>Edit</span></button>" +
      '<button type="button" class="btn btn-danger-line" data-act="record-delete" data-sheet="' + sheet + '" data-id="' + esc(r.ID) + '">Delete</button>';
    App.sheet.show(App.sheetHead(recordTitle(sheet, r)) +
      '<div class="sheet-pad">' + (sheet === "Members" ? '<div class="detail-photo">' + App.avatarHTML(r, "xl") + "</div>" : "") + (pending ? '<p class="callout">This is still syncing. You can edit it once it has reached the server.</p>' : "") +
      '<dl class="info">' + infoRows(sheet, r) + "</dl>" + extra +
      (contact || actions ? '<div class="actions wrap">' + contact + actions + "</div>" : "") + "</div>");
  };

  function openForm(sheet, r) {
    const fields = FIELDS[sheet];
    const base = r || DEFAULTS[sheet]();
    const depts = Array.from(new Set(state.data.Members.map((m) => m.Department).filter(Boolean))).sort();
    if (sheet === "Members") App.memberPhoto.start(r ? r.PhotoID : "");
    App.sheet.show(App.sheetHead((r ? "Edit " : "Add a ") + NOUN[sheet]) +
      '<form data-form="record" class="sheet-pad form" data-sheet="' + sheet + '" data-id="' + esc(r ? r.ID : "") + '" novalidate>' +
      '<div class="form-grid">' + (sheet === "Members" ? App.memberPhoto.html() : "") + fields.map((f) => fieldHTML(f, base[f.k])).join("") + "</div>" +
      (sheet === "Members" ? '<datalist id="deptList">' + depts.map((d) => '<option value="' + esc(d) + '">').join("") + '</datalist><datalist id="zoneList">' + zonesList().map((z) => '<option value="' + esc(z) + '">').join("") + "</datalist>" : "") +
      '<p class="form-error" id="formError" role="alert"></p>' +
      '<div class="actions"><button type="submit" class="btn">' + (r ? "Save changes" : "Save") + "</button></div></form>");
    if (sheet === "Members") App.memberPhoto.draw(r ? App.fullName(r) : "");
  }
  App.actions["record-new"] = (el) => { if (App.isAdmin() && FIELDS[el.dataset.sheet]) openForm(el.dataset.sheet, null); };
  App.actions["record-edit"] = async (el) => {
    let r = App.byId(el.dataset.sheet, el.dataset.id);
    if (!r || !App.isAdmin()) return;
    if (App.isPending(r.ID)) { await App.settle(r.ID); r = App.byId(el.dataset.sheet, el.dataset.id) || r; if (App.isPending(r.ID)) return App.toast("Still syncing. Try again in a moment."); }
    openForm(el.dataset.sheet, r);
  };

  App.forms.record = async (form) => {
    const sheet = form.dataset.sheet, id = form.dataset.id || null;
    const err = $("#formError");
    const data = {};
    FIELDS[sheet].forEach((f) => { data[f.k] = form.elements[f.k].value.trim(); });
    if (sheet === "Congregations" && !data.Name) { err.textContent = "Enter the name of the church."; return; }
    if (sheet === "Announcements" && !data.Title) { err.textContent = "Give the pop-up a title."; return; }
    if (sheet !== "Congregations" && sheet !== "Announcements" && !data.FirstName && !data.Surname) { err.textContent = "Enter at least a first name or surname."; return; }
    if (data.Gender === undefined) delete data.Gender;
    if (sheet === "Announcements") data.Rev = String(Date.now());   // a new revision shows the pop-up again
    if (!id && (sheet === "Members" || sheet === "Visitors")) {
      const name = (data.FirstName + " " + data.Surname).trim().toLowerCase();
      if (state.data[sheet].some((r) => App.fullName(r).toLowerCase() === name)) {
        const go = await App.confirm({ title: "Possible duplicate", message: "Someone called " + data.FirstName + " " + data.Surname + " is already on this list. Add another anyway?", confirmLabel: "Add anyway" });
        if (!go) return;
      }
    }
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    if (sheet === "Members") {
      try { const pid = await App.memberPhoto.resolve(); if (pid !== undefined) data.PhotoID = pid; }
      catch (e) { err.textContent = e.network ? "Couldn't reach the server to upload the photo." : e.message; btn.disabled = false; return; }
    }
    const ok = await App.saveRecord(sheet, id, data);
    if (ok) { if (sheet === "Members") App.memberPhoto.clear(); App.sheet.close(); App.toast("Saved."); } else btn.disabled = false;
  };

  App.actions["record-delete"] = async (el) => {
    const sheet = el.dataset.sheet, r = App.byId(sheet, el.dataset.id);
    if (!r) return;
    const extra = sheet === "Members" ? " Their attendance records will be removed too." : "";
    const ok = await App.confirm({ title: "Delete " + recordTitle(sheet, r) + "?", message: "This can't be undone." + extra, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    App.sheet.close();
    await App.deleteRecord(sheet, r.ID);
  };

  App.actions["record-move"] = async (el) => {
    const from = el.dataset.from, to = el.dataset.to, r = App.byId(from, el.dataset.id);
    if (!r) return;
    const ok = await App.confirm({ title: "Move " + App.fullName(r) + " to " + to.toLowerCase() + "?", message: "They will be taken off the " + from.toLowerCase() + " list.", confirmLabel: "Move" });
    if (!ok) return;
    App.sheet.close();
    try {
      const res = await App.write("move", { fromSheet: from, toSheet: to, id: r.ID }, () => {
        state.data[from] = state.data[from].filter((x) => x.ID !== r.ID);
        const copy = { ID: "pending-" + Date.now(), FirstName: r.FirstName, Surname: r.Surname, Gender: r.Gender, Phone: r.Phone, Address: r.Address || r.Location || "" };
        if (to === "Members") Object.assign(copy, { JoinDate: App.localISO(), Status: "Active" });
        else Object.assign(copy, { DateVisited: App.localISO(), FollowUpStatus: "Not contacted", Notes: r.Notes || "" });
        state.data[to].push(copy);
      });
      App.persist(); App.refreshView();
      App.toast(App.fullName(r) + " moved.");
      if (!res.queued) syncSoon();
    } catch (e) { App.toast(e.message, { error: true }); App.sync(); }
  };

  /* ================= attendance writes ================= */
  async function setStatus(memberId, date, service, status, reason) {
    await App.write("setAttendance", { memberId: memberId, date: date, serviceType: service, status: status, reason: reason || "" }, () => {
      const att = state.data.Attendance;
      const i = att.findIndex((a) => a.MemberID === memberId && a.Date === date && a.ServiceType === service);
      if (!status) { if (i >= 0) att.splice(i, 1); }
      else if (i >= 0) { att[i].Status = status; att[i].Reason = status === "Absent" ? reason || "" : ""; }
      else att.push({ ID: "pending-" + Date.now() + Math.random().toString(36).slice(2, 5), MemberID: memberId, Date: date, ServiceType: service, MarkedBy: state.user.name, Status: status, Reason: status === "Absent" ? reason || "" : "" });
    });
    App.persist();
  }
  const setPresent = (id, date, service, present) => setStatus(id, date, service, present ? "Present" : "");
  App.actions["mark-today"] = async (el) => {
    const service = $("#markService").value, id = el.dataset.id, m = App.byId("Members", id);
    el.disabled = true;
    try {
      await setPresent(id, App.localISO(), service, true);
      App.toast((m ? App.displayName(m) : "Member") + " marked present.", { actionLabel: "Undo", onAction: () => setPresent(id, App.localISO(), service, false).then(() => { App.refreshView(); syncSoon(); }) });
      App.sheet.close(); App.refreshView(); syncSoon();
    } catch (e) { App.toast(e.message, { error: true }); el.disabled = false; App.sync(); }
  };

  /* ================= member lists ================= */
  const L = { Members: { q: "", status: "Active", dept: "", zone: "", group: false }, Visitors: { q: "", status: "" }, Prospects: { q: "", status: "" } };
  const matches = (r, q) => !q || (App.fullName(r) + " " + (r.Phone || "") + " " + (r.Department || "")).toLowerCase().includes(q);

  function listFrame(sheet, title, sub, extraFilters) {
    return '<div class="page-head"><div><h2 class="page-title">' + title + '</h2><p class="muted" id="' + sheet + 'Count">' + sub + "</p></div>" +
      '<div class="head-actions">' + (sheet === "Members" ? '<button type="button" class="icon-btn lined" data-act="print" aria-label="Print list">' + icon("print", 20) + "</button>" : "") +
      '<button type="button" class="btn" data-act="record-new" data-sheet="' + sheet + '">' + icon("plus", 18) + "<span>Add</span></button></div></div>" +
      '<div class="toolbar"><input type="search" class="search" data-search="list-' + sheet + '" placeholder="Search by name or phone" aria-label="Search" value="' + esc(L[sheet].q) + '">' + (extraFilters || "") + '</div><div id="' + sheet + 'List" class="list"></div>';
  }
  const emptyMsg = (q, none, what) => '<p class="empty">' + (q ? "Nothing matches that search." : none) + "</p>";

  V.members = {
    title: "Members",
    render(el) {
      const depts = Array.from(new Set(state.data.Members.map((m) => m.Department).filter(Boolean))).sort();
      el.innerHTML = listFrame("Members", "Members", "",
        '<select class="filter" data-change="members-status" aria-label="Show"><option value="Active">Active</option><option value="">Everyone</option><option>Inactive</option><option>Transferred</option></select>' +
        '<select class="filter" data-change="members-zone" aria-label="Zone"><option value="">All zones</option>' + zonesList().map((z) => "<option>" + esc(z) + "</option>").join("") + "</select>" +
        '<select class="filter" data-change="members-dept" aria-label="Department"><option value="">All departments</option>' + depts.map((d) => "<option>" + esc(d) + "</option>").join("") + "</select>" +
        '<button type="button" class="btn btn-line" data-act="members-group" aria-pressed="' + L.Members.group + '">' + (L.Members.group ? "Grouped by zone" : "Group by zone") + "</button>");
      el.querySelector('[data-change="members-status"]').value = L.Members.status;
      el.querySelector('[data-change="members-dept"]').value = L.Members.dept;
      el.querySelector('[data-change="members-zone"]').value = L.Members.zone;
      this.fill();
    },
    fill() {
      const box = $("#MembersList");
      if (!box) return;
      const f = L.Members, q = f.q.toLowerCase();
      f.zone = refill($('[data-change="members-zone"]'), "All zones", zonesList(), f.zone);
      f.dept = refill($('[data-change="members-dept"]'), "All departments", Array.from(new Set(state.data.Members.map((m) => m.Department).filter(Boolean))).sort(), f.dept);
      const rows = state.data.Members.filter((m) => {
        if (f.status === "Active" ? !App.isActiveMember(m) : f.status && m.Status !== f.status) return false;
        if (f.dept && m.Department !== f.dept) return false;
        if (f.zone && m.Zone !== f.zone) return false;
        return matches(m, q);
      }).sort((a, b) => App.fullName(a).localeCompare(App.fullName(b)));
      $("#MembersCount").textContent = rows.length + " of " + state.data.Members.length + " members";
      const card = (m) => '<button type="button" class="row" data-act="record-open" data-sheet="Members" data-id="' + esc(m.ID) + '">' + App.avatarHTML(m) + '<span class="row-main"><strong>' + esc(App.displayName(m)) + '</strong><span class="muted small">' + esc([m.Phone, m.Zone, m.Department].filter(Boolean).join("  |  ") || "No phone yet") + "</span></span>" +
        (App.isActiveMember(m) ? "" : '<span class="tag">' + esc(m.Status) + "</span>") + "</button>";
      if (!rows.length) box.innerHTML = emptyMsg(q, "No members yet. Tap Add to start the list.");
      else if (!f.group) box.innerHTML = rows.map(card).join("");
      else {
        const by = {};
        rows.forEach((m) => { (by[m.Zone || ""] = by[m.Zone || ""] || []).push(m); });
        const keys = Object.keys(by).sort((a, b) => (a === "") - (b === "") || a.localeCompare(b, undefined, { numeric: true }));
        box.innerHTML = keys.map((k) => '<h3 class="group-head">' + esc(k || "No zone") + ' <span class="muted">(' + by[k].length + ")</span></h3>" + by[k].map(card).join("")).join("");
      }
    }
  };
  App.searches["list-Members"] = App.debounce((v) => { L.Members.q = v; V.members.fill(); }, 120);
  App.changes["members-status"] = (el) => { L.Members.status = el.value; V.members.fill(); };
  App.changes["members-dept"] = (el) => { L.Members.dept = el.value; V.members.fill(); };
  App.changes["members-zone"] = (el) => { L.Members.zone = el.value; V.members.fill(); };
  App.actions["members-group"] = () => { L.Members.group = !L.Members.group; V.members.render($("#view")); };

  function simpleList(sheet, title, sub, statusKey, statuses, dateKey, dateLabel) {
    return {
      title: title,
      render(el) {
        el.innerHTML = listFrame(sheet, title, sub, '<select class="filter" data-change="' + sheet + '-status" aria-label="Status"><option value="">All statuses</option>' + statuses.map((s) => "<option>" + esc(s) + "</option>").join("") + "</select>");
        el.querySelector("select.filter").value = L[sheet].status;
        this.fill();
      },
      fill() {
        const box = $("#" + sheet + "List");
        if (!box) return;
        const f = L[sheet], q = f.q.toLowerCase();
        const rows = state.data[sheet].filter((r) => (!f.status || r[statusKey] === f.status) && matches(r, q))
          .sort((a, b) => String(b[dateKey]).localeCompare(String(a[dateKey])));
        $("#" + sheet + "Count").textContent = rows.length + " of " + state.data[sheet].length + " " + title.toLowerCase();
        box.innerHTML = rows.length ? rows.map((r) => '<button type="button" class="row" data-act="record-open" data-sheet="' + sheet + '" data-id="' + esc(r.ID) + '"><span class="row-main"><strong>' + esc(App.displayName(r)) + '</strong><span class="muted small">' + esc([r[dateKey] ? dateLabel + " " + fmtDate(r[dateKey]) : "", r.Phone].filter(Boolean).join("  |  ")) + '</span></span><span class="tag">' + esc(r[statusKey] || "No status") + "</span></button>").join("")
          : emptyMsg(q, "Nobody here yet. Tap Add to record someone.");
      }
    };
  }
  V.visitors = simpleList("Visitors", "Visitors", "", "FollowUpStatus", ["Not contacted", "Contacted", "Visited home", "Attending", "Not interested"], "DateVisited", "Visited");
  V.prospects = simpleList("Prospects", "Prospects", "", "InterestStatus", ["New", "Interested", "Following up", "Not interested"], "DateContacted", "Contacted");
  App.searches["list-Visitors"] = App.debounce((v) => { L.Visitors.q = v; V.visitors.fill(); }, 120);
  App.searches["list-Prospects"] = App.debounce((v) => { L.Prospects.q = v; V.prospects.fill(); }, 120);
  App.changes["Visitors-status"] = (el) => { L.Visitors.status = el.value; V.visitors.fill(); };
  App.changes["Prospects-status"] = (el) => { L.Prospects.status = el.value; V.prospects.fill(); };
  App.actions.print = () => window.print();

  /* ================= attendance ================= */
  const A = { tab: "take", date: "", service: "Sunday Service", q: "", zone: "", weeks: 2, missService: "Sunday Service", missZone: "", viewDate: "" };
  const REASONS = ["Sick", "Travelling", "Work", "Family matter", "Bereavement", "School or exams", "Not reachable", "Other"];
  const serviceSelect = (id, val, change) => '<select id="' + id + '" class="filter" data-change="' + change + '" aria-label="Service">' + App.CONFIG.SERVICES.map((s) => "<option" + (s === val ? " selected" : "") + ">" + esc(s) + "</option>").join("") + "</select>";
  const zoneSelect = (val, change) => '<select class="filter" data-change="' + change + '" aria-label="Zone"><option value="">All zones</option>' + zonesList().map((z) => "<option" + (z === val ? " selected" : "") + ">" + esc(z) + "</option>").join("") + "</select>";
  const marks = (date, service) => { const m = new Map(); state.data.Attendance.forEach((a) => { if (a.Date === date && a.ServiceType === service) m.set(a.MemberID, a); }); return m; };
  const inZone = (m, z) => !z || m.Zone === z;

  V.attendance = {
    title: "Attendance",
    render(el) {
      A.date = A.date || App.localISO();
      el.innerHTML = '<div class="page-head"><div><h2 class="page-title">Attendance</h2></div></div>' +
        '<div class="seg" role="tablist" aria-label="Attendance">' +
        [["take", "Take attendance"], ["missed", "Missed lately"], ["past", "Past services"]].map((t) => '<button type="button" role="tab" aria-selected="' + (A.tab === t[0]) + '" data-act="att-tab" data-tab="' + t[0] + '">' + t[1] + "</button>").join("") + "</div>" +
        '<div id="attBody"></div>';
      this.fill();
    },
    fill() {
      const body = $("#attBody");
      if (!body) return;
      if (A.tab === "take") takeTab(body);
      else if (A.tab === "missed") missedTab(body);
      else pastTab(body);
    }
  };
  App.actions["att-tab"] = (el) => { A.tab = el.dataset.tab; V.attendance.render($("#view")); };

  const presentIds = (date, service) => { const s = new Set(); marks(date, service).forEach((a, id) => { if (a.Status !== "Absent") s.add(id); }); return s; };

  function takeRowHTML(m, mk) {
    const present = !!mk && mk.Status !== "Absent", absent = !!mk && mk.Status === "Absent";
    return '<div class="row att-row" data-member="' + esc(m.ID) + '">' + App.avatarHTML(m) + '<span class="row-main"><strong>' + esc(App.displayName(m)) + '</strong><span class="muted small">' + esc([m.Zone, m.Department].filter(Boolean).join("  |  ")) + "</span>" +
      (absent ? '<span class="absent-note small">Absent' + (mk.Reason ? ": " + esc(mk.Reason) : ", no reason given") + "</span>" : "") + "</span>" +
      (present ? "" : '<button type="button" class="btn btn-small btn-line" data-act="att-reason" data-id="' + esc(m.ID) + '">' + (absent ? "Change" : "Absent?") + "</button>") +
      '<input type="checkbox" class="switch" data-change="att-toggle" data-id="' + esc(m.ID) + '"' + (present ? " checked" : "") + (App.isPending(m.ID) ? " disabled" : "") + ' aria-label="Present: ' + esc(App.fullName(m)) + '"></div>';
  }
  function tally() {
    const t = $("#tally");
    if (!t) return;
    const here = marks(A.date, A.service);
    const scope = state.data.Members.filter((m) => App.isActiveMember(m) && inZone(m, A.zone));
    let p = 0, ab = 0;
    scope.forEach((m) => { const mk = here.get(m.ID); if (mk) { if (mk.Status === "Absent") ab++; else p++; } });
    t.innerHTML = "<strong>" + p + "</strong> present, <strong>" + ab + "</strong> marked absent, " + (scope.length - p - ab) + " not marked yet" + (A.zone ? " in " + esc(A.zone) : "");
  }
  function takeTab(body) {
    if (!$("#takeList")) {
      body.innerHTML = '<div class="toolbar"><input type="date" class="filter" id="attDate" data-change="att-date" max="' + App.localISO() + '" value="' + esc(A.date) + '" aria-label="Date">' + serviceSelect("attService", A.service, "att-service") + "</div>" +
        '<div class="toolbar"><input type="search" class="search" data-search="att-search" placeholder="Find a member" aria-label="Find a member" value="' + esc(A.q) + '">' + zoneSelect(A.zone, "att-zone") + '</div><p class="tally" id="tally"></p><div id="takeList" class="list"></div>';
    }
    const here = marks(A.date, A.service), q = A.q.toLowerCase();
    A.zone = refill($('[data-change="att-zone"]'), "All zones", zonesList(), A.zone);
    const shown = state.data.Members.filter((m) => App.isActiveMember(m) && inZone(m, A.zone) && matches(m, q)).sort((a, b) => App.fullName(a).localeCompare(App.fullName(b)));
    tally();
    $("#takeList").innerHTML = shown.length ? shown.map((m) => takeRowHTML(m, here.get(m.ID))).join("") : emptyMsg(q, "Add members first, then you can mark who is present.");
  }
  function redrawRow(id) {
    const row = $('#takeList [data-member="' + id + '"]'), m = App.byId("Members", id);
    if (!row || !m) return;
    const fresh = document.createElement("div");
    fresh.innerHTML = takeRowHTML(m, marks(A.date, A.service).get(id));
    const el = fresh.firstChild;
    row.replaceWith(el);
    const sw = el.querySelector(".switch");
    if (sw && document.activeElement === document.body) sw.focus({ preventScroll: true });
    tally();
  }
  App.changes["att-date"] = (el) => { if (el.value) { A.date = el.value; takeTab($("#attBody")); } };
  App.changes["att-service"] = (el) => { A.service = el.value; takeTab($("#attBody")); };
  App.changes["att-zone"] = (el) => { A.zone = el.value; takeTab($("#attBody")); };
  App.searches["att-search"] = App.debounce((v) => { A.q = v; takeTab($("#attBody")); }, 120);
  App.changes["att-toggle"] = async (el) => {
    const want = el.checked, id = el.dataset.id;
    el.disabled = true;
    try { await setStatus(id, A.date, A.service, want ? "Present" : ""); syncSoon(); }
    catch (e) { App.toast(e.message, { error: true }); App.sync(); }
    redrawRow(id);
  };

  /* ---- why someone was absent ---- */
  App.actions["att-reason"] = (el) => {
    const m = App.byId("Members", el.dataset.id);
    if (!m) return;
    const mk = marks(A.date, A.service).get(m.ID), cur = mk && mk.Status === "Absent" ? mk.Reason : "";
    App.sheet.show(App.sheetHead("Why was " + App.fullName(m) + " absent?") +
      '<form data-form="absent" class="sheet-pad form" data-id="' + esc(m.ID) + '" novalidate>' +
      '<p class="muted">' + esc(fmtDate(A.date, true)) + ", " + esc(A.service) + "</p>" +
      '<div class="chips">' + REASONS.map((r) => '<button type="button" class="chip" data-act="reason-chip" data-r="' + esc(r) + '">' + esc(r) + "</button>").join("") + "</div>" +
      '<label class="field"><span>Reason <em>(optional)</em></span><input name="Reason" maxlength="120" autocomplete="off" placeholder="Pick one above, or write your own" value="' + esc(cur) + '"></label>' +
      '<p class="form-error" id="formError" role="alert"></p>' +
      '<div class="actions">' + (mk ? '<button type="button" class="btn btn-line" data-act="att-clear" data-id="' + esc(m.ID) + '">Clear</button>' : "") + '<button type="submit" class="btn">Save as absent</button></div></form>');
  };
  App.actions["reason-chip"] = (el) => {
    const input = $("form[data-form=absent]").elements["Reason"];
    if (el.dataset.r === "Other") { input.value = ""; input.focus(); } else input.value = el.dataset.r;
  };
  async function saveAbsence(id, status, reason) {
    App.sheet.close();
    try { await setStatus(id, A.date, A.service, status, reason); syncSoon(); }
    catch (e) { App.toast(e.message, { error: true }); App.sync(); }
    redrawRow(id);
  }
  App.forms.absent = (form) => saveAbsence(form.dataset.id, "Absent", form.elements["Reason"].value.trim());
  App.actions["att-clear"] = (el) => saveAbsence(el.dataset.id, "", "");

  function missedTab(body) {
    if (!$("#missList")) {
      body.innerHTML = '<div class="toolbar"><label class="inline-label">Missed the last <select class="filter" data-change="miss-weeks">' + [1, 2, 3, 4, 6, 8].map((n) => "<option" + (n === A.weeks ? " selected" : "") + ">" + n + "</option>").join("") + "</select> services</label>" + serviceSelect("missService", A.missService, "miss-service") + zoneSelect(A.missZone, "miss-zone") +
        '</div><p class="tally" id="missNote"></p><div id="missList" class="list"></div>';
    }
    A.missZone = refill($('[data-change="miss-zone"]'), "All zones", zonesList(), A.missZone);
    const all = state.data.Attendance.filter((a) => a.ServiceType === A.missService);
    const att = all.filter((a) => a.Status !== "Absent");
    const dates = Array.from(new Set(att.map((a) => a.Date))).sort().reverse().slice(0, A.weeks);
    const note = $("#missNote"), box = $("#missList");
    if (!dates.length) { note.textContent = ""; box.innerHTML = '<p class="empty">No ' + esc(A.missService.toLowerCase()) + " attendance has been recorded yet.</p>"; return; }
    const seen = new Set(att.filter((a) => dates.indexOf(a.Date) > -1).map((a) => a.MemberID));
    const lastSeen = {};
    att.forEach((a) => { if (!lastSeen[a.MemberID] || a.Date > lastSeen[a.MemberID]) lastSeen[a.MemberID] = a.Date; });
    const why = {};   // the most recent reason given inside this window
    all.filter((a) => a.Status === "Absent" && dates.indexOf(a.Date) > -1).sort((x, y) => x.Date.localeCompare(y.Date)).forEach((a) => { why[a.MemberID] = a; });
    const missing = state.data.Members.filter((m) => App.isActiveMember(m) && inZone(m, A.missZone) && !seen.has(m.ID)).sort((a, b) => App.fullName(a).localeCompare(App.fullName(b)));
    note.textContent = (dates.length < A.weeks ? "Only " + dates.length + " service" + (dates.length > 1 ? "s have" : " has") + " been recorded so far. " : "") + missing.length + " member" + (missing.length === 1 ? "" : "s") + " missed " + (dates.length > 1 ? "all of the last " + dates.length + "." : "the last service.");
    box.innerHTML = missing.length ? missing.map((m) => {
      const w = why[m.ID];
      return '<div class="row split">' + App.avatarHTML(m) + '<button type="button" class="row-main plain" data-act="record-open" data-sheet="Members" data-id="' + esc(m.ID) + '"><strong>' + esc(App.displayName(m)) + '</strong><span class="muted small">' + (lastSeen[m.ID] ? "Last seen " + esc(fmtDate(lastSeen[m.ID])) : "Not seen in the records") + "</span>" +
        (w ? '<span class="absent-note small">' + esc(fmtDate(w.Date)) + (w.Reason ? ": " + esc(w.Reason) : ": no reason given") + "</span>" : "") + '</button><span class="mini-actions">' + contactButtons(m.Phone, true) + "</span></div>";
    }).join("") : '<p class="empty">Everyone has been present recently.</p>';
  }
  App.changes["miss-weeks"] = (el) => { A.weeks = +el.value; missedTab($("#attBody")); };
  App.changes["miss-service"] = (el) => { A.missService = el.value; missedTab($("#attBody")); };
  App.changes["miss-zone"] = (el) => { A.missZone = el.value; missedTab($("#attBody")); };

  function pastTab(body) {
    const dates = Array.from(new Set(state.data.Attendance.filter((a) => a.ServiceType === A.service).map((a) => a.Date))).sort().reverse();
    if (!dates.includes(A.viewDate)) A.viewDate = dates[0] || "";
    body.innerHTML = '<div class="toolbar">' + serviceSelect("pastService", A.service, "past-service") +
      (dates.length ? '<select class="filter" data-change="past-date" aria-label="Date">' + dates.slice(0, 80).map((d) => "<option value=\"" + esc(d) + '"' + (d === A.viewDate ? " selected" : "") + ">" + esc(fmtDate(d, true)) + "</option>").join("") + "</select>" : "") + "</div>" +
      (dates.length ? "" : '<p class="empty">Nothing recorded for ' + esc(A.service.toLowerCase()) + " yet.</p>");
    if (!dates.length) return;
    const mk = marks(A.viewDate, A.service);
    const ids = presentIds(A.viewDate, A.service);
    const sorted = (list) => list.sort((a, b) => App.fullName(a).localeCompare(App.fullName(b)));
    const people = sorted(state.data.Members.filter((m) => ids.has(m.ID)));
    const away = sorted(state.data.Members.filter((m) => mk.has(m.ID) && mk.get(m.ID).Status === "Absent"));
    const men = people.filter((p) => p.Gender === "Male").length, women = people.filter((p) => p.Gender === "Female").length;
    const rowFor = (m, extra) => '<button type="button" class="row" data-act="record-open" data-sheet="Members" data-id="' + esc(m.ID) + '">' + App.avatarHTML(m) + '<span class="row-main"><strong>' + esc(App.displayName(m)) + '</strong><span class="muted small">' + esc([m.Zone, m.Department].filter(Boolean).join("  |  ")) + "</span>" + (extra || "") + "</span></button>";
    body.insertAdjacentHTML("beforeend", '<p class="tally"><strong>' + ids.size + "</strong> present" + (people.length ? " (" + men + " men, " + women + " women" + (people.length - men - women ? ", " + (people.length - men - women) + " not set" : "") + ")" : "") + '</p><div class="list">' + people.map((m) => rowFor(m)).join("") + "</div>" +
      (away.length ? '<h3 class="sec top-gap">Absent, with reasons (' + away.length + ')</h3><div class="list">' + away.map((m) => rowFor(m, '<span class="absent-note small">' + (mk.get(m.ID).Reason ? esc(mk.get(m.ID).Reason) : "No reason given") + "</span>")).join("") + "</div>" : ""));
  }
  App.changes["past-service"] = (el) => { A.service = el.value; A.viewDate = ""; pastTab($("#attBody")); };
  App.changes["past-date"] = (el) => { A.viewDate = el.value; pastTab($("#attBody")); };

  /* ================= pop-ups ================= */
  V.popups = {
    title: "Pop-ups",
    render(el) {
      el.innerHTML = '<div class="page-head"><div><h2 class="page-title">Pop-ups</h2><p class="muted">Notices that appear for everyone when they open the app, and stay on the Home screen.</p></div>' +
        '<button type="button" class="btn" data-act="record-new" data-sheet="Announcements">' + icon("plus", 18) + "<span>New pop-up</span></button></div><div id=\"popList\" class=\"list\"></div>";
      this.fill();
    },
    fill() {
      const box = $("#popList");
      if (!box) return;
      const rows = state.data.Announcements;
      box.innerHTML = rows.length ? rows.map((a) => '<button type="button" class="row" data-act="record-edit" data-sheet="Announcements" data-id="' + esc(a.ID) + '"><span class="row-main"><strong>' + esc(a.Title) + '</strong><span class="muted small">' + esc((a.Message || "").slice(0, 90)) + '</span></span><span class="tag' + (a.Active === "No" ? "" : " tag-blue") + '">' + (a.Active === "No" ? "Hidden" : "Showing") + "</span></button>").join("")
        : '<p class="empty">No pop-ups yet.</p>';
    }
  };

  /* ================= reports ================= */
  App.actions["audit-load"] = async (el) => {
    const box = $("#auditBox");
    box.innerHTML = '<p class="muted">Loading...</p>';
    try {
      const res = await App.api("getAudit");
      box.innerHTML = res.data.length ? '<ul class="plain log">' + res.data.map((r) => "<li><span><strong>" + esc(r.AdminName) + "</strong> " + esc(String(r.Action).toLowerCase()) + " " + esc(r.Details) + '</span><span class="muted small">' + esc(App.fmtDateTime(r.Timestamp)) + "</span></li>").join("") + "</ul>" : '<p class="empty">Nothing logged yet.</p>';
      el.hidden = true;
    } catch (e) { box.innerHTML = '<p class="form-error">' + esc(e.network ? "You need a connection to read the activity log." : e.message) + "</p>"; }
  };

  /* ---- CSV export: guards against spreadsheet formula tricks ---- */
  const csvCell = (v) => {
    let s = String(v === null || v === undefined ? "" : v);
    if (/^[=@\t\r]/.test(s) || /^[+\-]\D/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  function download(name, rows, cols) {
    const text = "\uFEFF" + [cols.join(",")].concat(rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.download = name + "-" + App.localISO() + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  App.downloadCsv = download;
  App.actions["export-csv"] = async () => {
    const byName = {};
    state.data.Members.forEach((m) => { byName[m.ID] = App.fullName(m); });
    const sets = [
      ["members", state.data.Members, ["FirstName", "Surname", "Gender", "Phone", "Address", "Birthdate", "Department", "JoinDate", "Status", "Occupation", "MaritalStatus", "EmergencyContactName", "EmergencyContactPhone", "EmergencyContactRelationship", "Zone"]],
      ["visitors", state.data.Visitors, ["FirstName", "Surname", "Gender", "Phone", "Address", "DateVisited", "InvitedBy", "FollowUpStatus", "Notes"]],
      ["prospects", state.data.Prospects, ["FirstName", "Surname", "Gender", "Phone", "Location", "DateContacted", "ContactedBy", "InterestStatus", "Notes"]],
      ["attendance", state.data.Attendance.map((a) => Object.assign({ Member: byName[a.MemberID] || "(removed)" }, a, { Status: a.Status || "Present" })), ["Date", "ServiceType", "Member", "Status", "Reason", "MarkedBy"]]
    ];
    for (const s of sets) { download(s[0], s[1], s[2]); await new Promise((r) => setTimeout(r, 400)); }
    App.toast("Four files are downloading. Allow multiple downloads if your browser asks.");
  };

  /* ================= accounts (owner only) ================= */
  let users = [], userQuery = "", userFilter = "";
  V.accounts = {
    title: "Accounts",
    render(el) {
      el.innerHTML = '<div class="page-head"><div><h2 class="page-title">Accounts</h2><p class="muted" id="acctCount"></p></div><button type="button" class="btn btn-line" data-act="accounts-reload">' + icon("refresh", 18) + "<span>Refresh</span></button></div>" +
        (App.isOwner() ? '<p class="callout">Anyone can create an account and read the history, notices and blog. Only accounts you make admin can see or change member records.</p>'
          : '<p class="callout">If a member forgot their passcode, pick their name and set a temporary one. They choose their own the next time they log in.</p>') +
        '<div class="toolbar"><input type="search" class="search" data-search="accounts" placeholder="Search by name" aria-label="Search accounts">' + (App.isOwner() ? '<select class="filter" data-change="accounts-filter" aria-label="Show"><option value="">Everyone</option><option value="admin">Admins</option><option value="off">Deactivated</option></select>' : "") + '</div><div id="acctList" class="list"></div>';
      userQuery = "";
      this.load();
    },
    async load() {
      const box = $("#acctList");
      if (box) box.innerHTML = '<p class="empty">Loading accounts...</p>';
      try { users = (await App.api("listUsers")).data; this.fill(); }
      catch (e) { if (box) box.innerHTML = '<p class="empty">' + esc(e.network ? "You need a connection to manage accounts." : e.message) + "</p>"; }
    },
    fill() {
      const box = $("#acctList");
      if (!box) return;
      const q = userQuery.toLowerCase();
      const rows = users.filter((u) => (!q || u.name.toLowerCase().includes(q)) && (!userFilter || (userFilter === "off" ? u.status === "Disabled" : u.role === "admin" || u.role === "owner"))).sort((a, b) => (b.role === "owner") - (a.role === "owner") || (b.role === "admin") - (a.role === "admin") || a.name.localeCompare(b.name));
      $("#acctCount").textContent = users.length + " account" + (users.length === 1 ? "" : "s") + ", " + users.filter((u) => u.role === "admin" || u.role === "owner").length + " with admin access" + (users.some((u) => u.status === "Disabled") ? ", " + users.filter((u) => u.status === "Disabled").length + " deactivated" : "");
      box.innerHTML = rows.length ? rows.map((u) => '<button type="button" class="row" data-act="account-open" data-id="' + esc(u.id) + '"><span class="avatar">' + esc(App.initials(u.name)) + '</span><span class="row-main"><strong>' + esc(u.name) + '</strong><span class="muted small">' + (u.lastLogin ? "Last login " + esc(App.fmtDateTime(u.lastLogin)) : "Never logged in") + '</span></span>' +
        (u.status === "Disabled" ? '<span class="tag tag-red">Deactivated</span>' : u.mustChange ? '<span class="tag">Temporary passcode</span>' : "") + '<span class="tag' + (u.role === "member" ? "" : " tag-blue") + '">' + esc(App.roleLabel(u.role)) + "</span></button>").join("") : '<p class="empty">No accounts match.</p>';
    }
  };
  App.searches.accounts = App.debounce((v) => { userQuery = v; V.accounts.fill(); }, 120);
  App.changes["accounts-filter"] = (el) => { userFilter = el.value; V.accounts.fill(); };
  App.actions["accounts-reload"] = () => V.accounts.load();

  const userById = (id) => users.find((u) => u.id === id);
  function accountSheet(u) {
    const locked = u.role === "owner" || u.id === state.user.id;
    const owner = App.isOwner();
    const reset = '<button type="button" class="btn ' + (owner ? "btn-line " : "") + 'block" data-act="account-reset" data-id="' + esc(u.id) + '">' + (owner ? "Reset passcode" : "Set a temporary passcode") + "</button>";
    const ownerOnly = '<button type="button" class="btn ' + (u.role === "admin" ? "btn-line" : "") + ' block" data-act="account-role" data-id="' + esc(u.id) + '" data-role="' + (u.role === "admin" ? "member" : "admin") + '">' + (u.role === "admin" ? "Remove admin access" : "Make an admin") + "</button>";
    const ownerRest = '<button type="button" class="btn btn-line block" data-act="account-status" data-id="' + esc(u.id) + '" data-status="' + (u.status === "Disabled" ? "Active" : "Disabled") + '">' + (u.status === "Disabled" ? "Reactivate this account" : "Deactivate this account") + "</button>" +
      '<button type="button" class="btn btn-danger-line block" data-act="account-delete" data-id="' + esc(u.id) + '">Delete account</button>';
    App.sheet.show(App.sheetHead(u.name) +
      '<div class="sheet-pad"><dl class="info"><dt>Role</dt><dd>' + esc(App.roleLabel(u.role)) + "</dd><dt>Status</dt><dd>" + (u.status === "Disabled" ? "Deactivated" : "Active") + "</dd><dt>Joined</dt><dd>" + esc(App.fmtDateTime(u.created)) + "</dd><dt>Last login</dt><dd>" + esc(u.lastLogin ? App.fmtDateTime(u.lastLogin) : "Never") + "</dd>" +
      (u.mustChange ? "<dt>Passcode</dt><dd>Temporary, not changed yet</dd>" : "") + "</dl>" +
      (locked ? '<p class="callout">' + (u.role === "owner" ? "This is the owner account. It can't be changed from here." : "This is your own account. Change your passcode from your account menu.") + "</p>" :
        '<div class="stack">' + (owner ? ownerOnly : "") + reset + (owner ? ownerRest : "") + "</div>") + "</div>");
  }
  App.actions["account-open"] = (el) => { const u = userById(el.dataset.id); if (u) accountSheet(u); };

  async function ownerCall(action, payload, done) {
    try { await App.api(action, payload); await V.accounts.load(); if (done) done(); }
    catch (e) { App.toast(e.network ? "You need a connection for that." : e.message, { error: true }); }
  }
  App.actions["account-role"] = async (el) => {
    const u = userById(el.dataset.id), role = el.dataset.role;
    const ok = await App.confirm({ title: (role === "admin" ? "Make " : "Remove admin from ") + u.name + "?", message: role === "admin" ? "They will be able to see and change all member, visitor and attendance records." : "They will go back to reading history, notices and the blog only.", confirmLabel: role === "admin" ? "Make admin" : "Remove admin" });
    if (!ok) return;
    ownerCall("setRole", { userId: u.id, role: role }, () => { App.sheet.close(); App.toast(u.name + (role === "admin" ? " is now an admin." : " is no longer an admin.")); });
  };
  App.actions["account-status"] = async (el) => {
    const u = userById(el.dataset.id), status = el.dataset.status;
    const ok = await App.confirm({ title: (status === "Disabled" ? "Deactivate " : "Reactivate ") + u.name + "?", message: status === "Disabled" ? "They will be logged out on every phone and can't log in until you reactivate the account. Nothing they did is deleted." : "They will be able to log in again.", confirmLabel: status === "Disabled" ? "Deactivate" : "Reactivate", danger: status === "Disabled" });
    if (!ok) return;
    ownerCall("setStatus", { userId: u.id, status: status }, () => { App.sheet.close(); App.toast(status === "Disabled" ? u.name + " was deactivated." : u.name + " was reactivated."); });
  };
  App.actions["account-delete"] = async (el) => {
    const u = userById(el.dataset.id);
    const ok = await App.confirm({ title: "Delete " + u.name + "?", message: "The account is removed for good. They can create a new one if they need to.", confirmLabel: "Delete account", danger: true });
    if (!ok) return;
    ownerCall("deleteUser", { userId: u.id }, () => { App.sheet.close(); App.toast("Account deleted."); });
  };
  // Easy to read out loud: no 0/O or 1/l/I.
  const tempPasscode = () => {
    const chars = "abcdefghjkmnpqrstuvwxyz23456789", bytes = new Uint32Array(9);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    const pick = Array.from(bytes, (n) => chars[n % chars.length]).join("");
    return pick.slice(0, 4) + "-" + pick.slice(4);
  };
  App.actions["account-reset"] = (el) => {
    const u = userById(el.dataset.id);
    if (!u) return;
    App.sheet.show(App.sheetHead("Temporary passcode for " + u.name) +
      '<form data-form="reset" class="sheet-pad form" data-id="' + esc(u.id) + '" novalidate>' +
      '<label class="field"><span>Temporary passcode</span><input name="passcode" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" minlength="6" maxlength="64" required value="' + esc(tempPasscode()) + '"></label>' +
      '<button type="button" class="btn btn-small btn-line" data-act="reset-generate">Make another one</button>' +
      '<p class="hint">You will give this to ' + esc(u.name) + ' yourself, in person or by call. It works once: they are asked to choose their own passcode as soon as they log in. It also logs them out on every phone.</p>' +
      '<p class="form-error" id="formError" role="alert"></p><div class="actions"><button type="submit" class="btn">Set temporary passcode</button></div></form>');
  };
  App.actions["reset-generate"] = () => { const i = $("form[data-form=reset]").elements["passcode"]; i.value = tempPasscode(); i.focus(); };
  App.forms.reset = async (form) => {
    const err = $("#formError"), pass = form.elements["passcode"].value.trim(), id = form.dataset.id;
    if (pass.length < 6) { err.textContent = "The passcode needs at least 6 characters."; return; }
    const u = userById(id);
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      await App.api("resetPasscode", { userId: id, passcode: pass });
      App.sheet.show(App.sheetHead("Passcode set") +
        '<div class="sheet-pad"><p>Give this temporary passcode to <strong>' + esc(u ? u.name : "them") + '</strong>:</p><p class="temp-code" id="tempCode">' + esc(pass) + '</p>' +
        '<div class="actions wrap"><button type="button" class="btn btn-line" data-act="copy-text" data-text="' + esc(pass) + '">Copy it</button><button type="button" class="btn" data-act="sheet-close">Done</button></div>' +
        '<p class="hint top-gap">They log in with their name and this passcode, then choose their own. You will not be able to see it again after you close this.</p></div>');
      V.accounts.load();
    } catch (e) { err.textContent = e.network ? "You need a connection for that." : e.message; btn.disabled = false; }
  };
  App.actions["copy-text"] = async (el) => {
    try { await navigator.clipboard.writeText(el.dataset.text); App.toast("Copied."); } catch (e) { App.toast("Press and hold the passcode to copy it."); }
  };
})(window.App);
