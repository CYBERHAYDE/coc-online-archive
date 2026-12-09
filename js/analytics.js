"use strict";
/* Reports and analysis. Pick a day, week, month, year or your own dates, and every number below follows that period.
   Each figure is compared with the period just before it. */
(function (App) {
  const { $, $$, esc, icon, state } = App;
  const V = App.views;
  const iso = App.localISO, parse = App.parseISO;
  const DAY = 86400000;
  const todayISO = () => iso(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / DAY);
  const isActive = (m) => App.isActiveMember(m);

  const P = { mode: "month", anchor: "", from: "", to: "", service: "", metric: "attendance", by: "Zone", sortCol: "rate", sortDir: -1, open: { insights: true, service: false, breakdown: true, people: false, outreach: false, today: false, activity: false } };

  /* ================= periods ================= */
  function periodRange(mode, anchor, from, to) {
    const d = parse(anchor || todayISO());
    let start, end;
    if (mode === "day") start = end = iso(d);
    else if (mode === "week") { const s = new Date(d); s.setDate(d.getDate() - d.getDay()); start = iso(s); end = addDays(start, 6); }   // weeks run Sunday to Saturday
    else if (mode === "month") { start = iso(new Date(d.getFullYear(), d.getMonth(), 1)); end = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }
    else if (mode === "year") { start = d.getFullYear() + "-01-01"; end = d.getFullYear() + "-12-31"; }
    else {
      start = from || addDays(todayISO(), -29);
      end = to || todayISO();
      if (start > end) { const t = start; start = end; end = t; }
    }
    return { mode: mode, start: start, end: end };
  }
  function previousRange(r) {
    if (r.mode === "day") { const s = addDays(r.start, -1); return { mode: "day", start: s, end: s }; }
    if (r.mode === "week") return { mode: "week", start: addDays(r.start, -7), end: addDays(r.start, -1) };
    if (r.mode === "month") { const d = parse(r.start); return periodRange("month", iso(new Date(d.getFullYear(), d.getMonth() - 1, 1))); }
    if (r.mode === "year") { const y = parse(r.start).getFullYear() - 1; return { mode: "year", start: y + "-01-01", end: y + "-12-31" }; }
    const len = daysBetween(r.start, r.end) + 1;
    return { mode: "custom", start: addDays(r.start, -len), end: addDays(r.start, -1) };
  }
  const shiftAnchor = (mode, anchor, dir) => {
    const d = parse(anchor);
    if (mode === "day") d.setDate(d.getDate() + dir);
    else if (mode === "week") d.setDate(d.getDate() + 7 * dir);
    else if (mode === "month") { d.setDate(1); d.setMonth(d.getMonth() + dir); }
    else d.setFullYear(d.getFullYear() + dir);
    return iso(d);
  };
  const short = (s, withYear) => parse(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: withYear ? "numeric" : undefined });
  function rangeLabel(r) {
    if (r.mode === "day") return App.fmtDate(r.start, true);
    if (r.mode === "week") return short(r.start, false) + " to " + short(r.end, true);
    if (r.mode === "month") return parse(r.start).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    if (r.mode === "year") return String(parse(r.start).getFullYear());
    return App.fmtDate(r.start) + " to " + App.fmtDate(r.end);
  }
  const PREV_NAME = { day: "the day before", week: "the week before", month: "the month before", year: "the year before", custom: "the period before" };
  const inRange = (s, r) => !!s && s >= r.start && s <= r.end;

  /* ================= the numbers ================= */
  function stats(r, service) {
    const att = state.data.Attendance.filter((a) => inRange(a.Date, r) && (!service || a.ServiceType === service));
    const present = att.filter((a) => a.Status !== "Absent"), absent = att.filter((a) => a.Status === "Absent");
    const keys = {};
    present.forEach((a) => { const k = a.Date + "|" + a.ServiceType; keys[k] = (keys[k] || 0) + 1; });
    const services = Object.keys(keys).length;
    return {
      services: services, keys: keys, present: present, absent: absent,
      total: present.length, avg: services ? present.length / services : 0,
      unique: new Set(present.map((a) => a.MemberID)).size, absences: absent.length,
      visitors: state.data.Visitors.filter((v) => inRange(v.DateVisited, r)),
      prospects: state.data.Prospects.filter((p) => inRange(p.DateContacted, r)),
      joined: state.data.Members.filter((m) => inRange(m.JoinDate, r))
    };
  }
  const round1 = (n) => (Math.round(n * 10) / 10).toString();
  const pct = (n) => Math.round(n * 100) + "%";
  function compare(cur, prev, r) {
    if (!prev && !cur) return "Same as " + PREV_NAME[r.mode] + " (none)";
    if (!prev) return "None recorded " + PREV_NAME[r.mode];
    const ch = (cur - prev) / prev;
    if (Math.abs(ch) < 0.005) return "Same as " + PREV_NAME[r.mode] + " (" + round1(prev) + ")";
    return (ch > 0 ? "Up " : "Down ") + Math.round(Math.abs(ch) * 100) + "% on " + PREV_NAME[r.mode] + " (" + round1(prev) + ")";
  }

  /* ---- time buckets for the chart ---- */
  function makeBuckets(r) {
    const span = daysBetween(r.start, r.end) + 1, out = [];
    if (span <= 8) {
      for (let i = 0; i < span; i++) { const d = addDays(r.start, i); out.push({ s: d, e: d, l: parse(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }) }); }
    } else if (span <= 100) {
      const first = parse(r.start); first.setDate(first.getDate() - first.getDay());
      for (let s = iso(first); s <= r.end; s = addDays(s, 7)) {
        const e = addDays(s, 6);
        out.push({ s: s < r.start ? r.start : s, e: e > r.end ? r.end : e, l: parse(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) });
      }
    } else {
      const d = parse(r.start), multiYear = parse(r.start).getFullYear() !== parse(r.end).getFullYear();
      d.setDate(1);
      while (iso(d) <= r.end) {
        const ms = iso(d), me = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
        out.push({ s: ms < r.start ? r.start : ms, e: me > r.end ? r.end : me, l: d.toLocaleDateString("en-GB", multiYear ? { month: "short", year: "2-digit" } : { month: "short" }) });
        d.setMonth(d.getMonth() + 1);
      }
    }
    return out;
  }
  const METRICS = {
    attendance: { label: "People present", count: (s, e, svc) => state.data.Attendance.filter((a) => a.Date >= s && a.Date <= e && a.Status !== "Absent" && (!svc || a.ServiceType === svc)).length },
    absences: { label: "Marked absent", count: (s, e, svc) => state.data.Attendance.filter((a) => a.Date >= s && a.Date <= e && a.Status === "Absent" && (!svc || a.ServiceType === svc)).length },
    visitors: { label: "New visitors", count: (s, e) => state.data.Visitors.filter((v) => v.DateVisited >= s && v.DateVisited <= e).length },
    members: { label: "New members", count: (s, e) => state.data.Members.filter((m) => m.JoinDate >= s && m.JoinDate <= e).length },
    prospects: { label: "Prospects contacted", count: (s, e) => state.data.Prospects.filter((p) => p.DateContacted >= s && p.DateContacted <= e).length }
  };
  function series(r) {
    const m = METRICS[P.metric];
    if (r.mode === "day" && (P.metric === "attendance" || P.metric === "absences")) {
      return App.CONFIG.SERVICES.filter((s) => !P.service || s === P.service).map((s) => ({ l: s.replace(" Service", ""), v: m.count(r.start, r.end, s) }));
    }
    return makeBuckets(r).map((b) => ({ l: b.l, v: m.count(b.s, b.e, P.service) }));
  }

  /* ---- breakdown by group ---- */
  const AGE_ORDER = ["Under 13", "13 to 19", "20 to 35", "36 to 59", "60 and over", "Birthday not set"];
  function ageGroup(m) {
    const b = parse(m.Birthdate);
    if (!b) return "Birthday not set";
    const t = parse(todayISO());
    let age = t.getFullYear() - b.getFullYear();
    if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) age--;
    return age < 13 ? "Under 13" : age < 20 ? "13 to 19" : age < 36 ? "20 to 35" : age < 60 ? "36 to 59" : "60 and over";
  }
  const GROUPS = {
    Zone: (m) => m.Zone || "No zone", Department: (m) => m.Department || "No department", Gender: (m) => m.Gender || "Not set",
    "Age group": ageGroup, "Marital status": (m) => m.MaritalStatus || "Not set"
  };
  const lastLabel = (k) => /^(No |Not |Birthday not)/.test(k);
  function breakdown(st, by) {
    const g = GROUPS[by], rows = {};
    const members = state.data.Members.filter(isActive), of = {};
    members.forEach((m) => { const k = g(m); of[m.ID] = k; (rows[k] = rows[k] || { k: k, members: 0, marks: 0, absent: 0 }).members++; });
    st.present.forEach((a) => { if (of[a.MemberID] !== undefined) rows[of[a.MemberID]].marks++; });
    st.absent.forEach((a) => { if (of[a.MemberID] !== undefined) rows[of[a.MemberID]].absent++; });
    return Object.keys(rows).map((k) => { const x = rows[k]; x.avg = st.services ? x.marks / st.services : 0; x.rate = x.members && st.services ? x.avg / x.members : 0; return x; });
  }
  const sortGroups = (rows, by) => rows.sort((a, b) => {
    if (P.sortCol === "k") {
      if (by === "Age group") return P.sortDir * (AGE_ORDER.indexOf(a.k) - AGE_ORDER.indexOf(b.k));
      return P.sortDir * a.k.localeCompare(b.k, undefined, { numeric: true });
    }
    return P.sortDir * (a[P.sortCol] - b[P.sortCol]) || a.k.localeCompare(b.k, undefined, { numeric: true });
  });

  /* ---- who is attending ---- */
  function engagement(st) {
    const n = st.services, out = { regular: [], sometimes: [], rarely: [], none: [], services: n };
    if (!n) return out;
    const per = {};
    st.present.forEach((a) => { (per[a.MemberID] = per[a.MemberID] || new Set()).add(a.Date + "|" + a.ServiceType); });
    state.data.Members.filter(isActive).forEach((m) => {
      const c = per[m.ID] ? per[m.ID].size : 0, share = c / n, row = { m: m, c: c };
      (c === 0 ? out.none : share >= 0.75 ? out.regular : share >= 0.25 ? out.sometimes : out.rarely).push(row);
    });
    Object.keys(out).forEach((k) => { if (Array.isArray(out[k])) out[k].sort((a, b) => b.c - a.c || App.fullName(a.m).localeCompare(App.fullName(b.m))); });
    return out;
  }

  /* ---- plain-language highlights ---- */
  function insights(r, cur, prev) {
    const out = [], label = (k) => { const p = k.split("|"); return App.fmtDate(p[0]) + ", " + p[1]; };
    if (!cur.services) {
      out.push("No attendance was recorded in this period.");
    } else {
      out.push("Average attendance was <strong>" + round1(cur.avg) + "</strong> per service across " + cur.services + " service" + (cur.services === 1 ? "" : "s") + ". " + esc(compare(cur.avg, prev.avg, r)) + ".");
      const ks = Object.keys(cur.keys).sort((a, b) => cur.keys[b] - cur.keys[a]);
      if (ks.length > 1) out.push("Best attended: " + esc(label(ks[0])) + " with <strong>" + cur.keys[ks[0]] + "</strong> present. Lowest: " + esc(label(ks[ks.length - 1])) + " with <strong>" + cur.keys[ks[ks.length - 1]] + "</strong>.");
      const zones = breakdown(cur, "Zone").filter((z) => z.k !== "No zone" && z.members >= 2);
      if (zones.length > 1) { zones.sort((a, b) => b.rate - a.rate); out.push("Best turnout by zone: <strong>" + esc(zones[0].k) + "</strong> (" + pct(zones[0].rate) + " of its members each service). Lowest: " + esc(zones[zones.length - 1].k) + " (" + pct(zones[zones.length - 1].rate) + ").");
      }
      const eng = engagement(cur);
      if (eng.services >= 2 && eng.none.length) out.push("<strong>" + eng.none.length + "</strong> active member" + (eng.none.length === 1 ? " was" : "s were") + " not seen at any service in this period.");
    }
    const why = {};
    cur.absent.forEach((a) => { if (a.Reason) why[a.Reason] = (why[a.Reason] || 0) + 1; });
    const top = Object.keys(why).sort((a, b) => why[b] - why[a])[0];
    if (top) out.push("The most common reason given for being absent was <strong>" + esc(top) + "</strong> (" + why[top] + " of " + cur.absences + " absence" + (cur.absences === 1 ? "" : "s") + ").");
    if (cur.visitors.length || cur.joined.length) out.push("<strong>" + cur.visitors.length + "</strong> new visitor" + (cur.visitors.length === 1 ? "" : "s") + " and <strong>" + cur.joined.length + "</strong> new member" + (cur.joined.length === 1 ? "" : "s") + " in this period.");
    return out;
  }

  /* ================= drawing ================= */
  function columnChart(items, name) {
    if (!items.length) return '<p class="empty">Nothing to chart for this period.</p>';
    const W = 360, H = 190, padL = 8, padR = 8, padT = 22, padB = 30, n = items.length;
    const slot = (W - padL - padR) / n, bw = Math.min(36, slot * 0.7), max = Math.max(1, Math.max.apply(null, items.map((i) => i.v)));
    const step = n > 12 ? Math.ceil(n / 8) : 1;
    let svg = "";
    items.forEach((it, i) => {
      const h = Math.round((H - padT - padB) * it.v / max), x = padL + i * slot + (slot - bw) / 2, y = H - padB - h;
      svg += '<g><title>' + esc(it.l) + ": " + it.v + "</title><rect x=\"" + x.toFixed(1) + '" y="' + y + '" width="' + bw.toFixed(1) + '" height="' + Math.max(it.v ? 2 : 0, h) + '" rx="2"></rect>' +
        (it.v ? '<text class="val" x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 5) + '" text-anchor="middle">' + it.v + "</text>" : "") +
        (i % step === 0 ? '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 11) + '" text-anchor="middle">' + esc(it.l) + "</text>" : "") + "</g>";
    });
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(name + ": " + items.map((i) => i.l + " " + i.v).join(", ")) + '"><line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + (H - padB) + '" y2="' + (H - padB) + '" class="axis"></line>' + svg + "</svg>";
  }
  function hbars(items, empty) {
    if (!items.length) return '<p class="empty">' + esc(empty || "Nothing to show yet.") + "</p>";
    const max = Math.max.apply(null, items.map((i) => i.v)) || 1;
    return '<div class="bars wide">' + items.map((i) => '<div class="bar-row"><span class="bar-label" title="' + esc(i.l) + '">' + esc(i.l) + '</span><span class="bar-track"><span class="bar-fill" style="width:' + Math.max(2, Math.round(i.v / max * 100)) + '%"></span></span><span class="bar-val">' + i.v + "</span></div>").join("") + "</div>";
  }
  const tally = (list, key, blank) => { const m = {}; list.forEach((r) => { const k = r[key] || blank; m[k] = (m[k] || 0) + 1; }); return Object.keys(m).map((k) => ({ l: k, v: m[k] })).sort((a, b) => b.v - a.v); };
  const card = (value, label, note) => '<div class="stat"><strong>' + esc(value) + "</strong><span>" + esc(label) + "</span>" + (note ? '<em class="delta">' + esc(note) + "</em>" : "") + "</div>";
  const section = (key, title, body) => '<details class="rep-sec" data-sec="' + key + '"' + (P.open[key] ? " open" : "") + "><summary>" + esc(title) + '</summary><div class="rep-body">' + body + "</div></details>";

  /* ================= the screen ================= */
  V.reports = {
    title: "Reports",
    render(el) {
      P.anchor = P.anchor || todayISO();
      const r = periodRange(P.mode, P.anchor, P.from, P.to);
      if (P.mode === "custom") { P.from = r.start; P.to = r.end; }
      const atEnd = r.end >= todayISO();
      el.innerHTML = '<div class="page-head"><div><h2 class="page-title">Reports</h2><p class="muted">Pick a period. Every figure follows it and is compared with the one before.</p></div>' +
        '<div class="head-actions"><button type="button" class="btn btn-line" data-act="print">' + icon("print", 18) + '<span>Print</span></button><button type="button" class="btn btn-line" data-act="export-period">' + icon("download", 18) + '<span>This period</span></button><button type="button" class="btn" data-act="export-csv">' + icon("download", 18) + "<span>Everything</span></button></div></div>" +
        '<div class="period-bar card"><div class="seg" role="tablist" aria-label="Period">' + [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["custom", "Custom"]].map((t) => '<button type="button" role="tab" aria-selected="' + (P.mode === t[0]) + '" data-act="rep-mode" data-mode="' + t[0] + '">' + t[1] + "</button>").join("") + "</div>" +
        (P.mode === "custom"
          ? '<div class="toolbar"><label class="inline-label">From <input type="date" class="filter" data-change="rep-from" max="' + todayISO() + '" value="' + esc(r.start) + '"></label><label class="inline-label">To <input type="date" class="filter" data-change="rep-to" max="' + todayISO() + '" value="' + esc(r.end) + '"></label></div>' +
            '<div class="chips">' + [["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["ytd", "This year so far"]].map((c) => '<button type="button" class="chip" data-act="rep-preset" data-p="' + c[0] + '">' + c[1] + "</button>").join("") + "</div>"
          : '<div class="period-nav"><button type="button" class="icon-btn lined" data-act="rep-step" data-dir="-1" aria-label="Earlier">' + icon("chevronleft", 20) + '</button><strong class="period-label" aria-live="polite">' + esc(rangeLabel(r)) + '</strong><button type="button" class="icon-btn lined" data-act="rep-step" data-dir="1" aria-label="Later"' + (atEnd ? " disabled" : "") + ">" + icon("chevron", 20) + '</button><button type="button" class="btn btn-small btn-line" data-act="rep-today">' + ({ day: "Today", week: "This week", month: "This month", year: "This year" }[P.mode]) + "</button></div>") +
        '<div class="toolbar"><select class="filter" data-change="rep-service" aria-label="Service"><option value="">All services</option>' + App.CONFIG.SERVICES.map((s) => "<option" + (P.service === s ? " selected" : "") + ">" + esc(s) + "</option>").join("") + "</select></div></div>" +
        '<div id="repBody"></div>' +
        '<details class="rep-sec" data-sec="activity"' + (P.open.activity ? " open" : "") + '><summary>Recent activity</summary><div class="rep-body"><div class="sec-head"><span class="muted small">Who changed what, newest first.</span><button type="button" class="link-btn" data-act="audit-load">Show</button></div><div id="auditBox" class="audit"></div></div></details>';
      this.fill();
    },
    fill() {
      const box = $("#repBody");
      if (!box) return;
      const r = periodRange(P.mode, P.anchor, P.from, P.to), pr = previousRange(r);
      const cur = stats(r, P.service), prev = stats(pr, P.service);
      const active = state.data.Members.filter(isActive).length;
      const rate = active && cur.services ? cur.avg / active : 0, prevRate = active && prev.services ? prev.avg / active : 0;
      const earliest = state.data.Attendance.reduce((m, a) => (!m || a.Date < m ? a.Date : m), "");
      let html = "";
      if (earliest && r.start < earliest) html += '<p class="callout">Attendance records here start on ' + esc(App.fmtDate(earliest)) + ". Figures before that date are incomplete.</p>";
      html += '<div class="stats rep-stats">' +
        card(cur.services, cur.services === 1 ? "service held" : "services held", compare(cur.services, prev.services, r)) +
        card(cur.total, "people present in all", compare(cur.total, prev.total, r)) +
        card(round1(cur.avg), "average per service", compare(cur.avg, prev.avg, r)) +
        card(cur.services && active ? pct(rate) : "none", "of active members, per service", cur.services && prev.services ? compare(rate, prevRate, r).replace(/\(.*\)/, "").trim() : "") +
        card(cur.unique, "different people came", compare(cur.unique, prev.unique, r)) +
        card(cur.absences, "marked absent", compare(cur.absences, prev.absences, r)) +
        card(cur.visitors.length, "new visitors", compare(cur.visitors.length, prev.visitors.length, r)) +
        card(cur.joined.length, "new members", compare(cur.joined.length, prev.joined.length, r)) + "</div>";

      html += section("insights", "Highlights", '<ul class="plain insights">' + insights(r, cur, prev).map((t) => "<li>" + t + "</li>").join("") + "</ul>");

      const m = METRICS[P.metric];
      html += '<section class="card"><div class="sec-head"><h3 class="sec">' + esc(m.label) + (r.mode === "day" && (P.metric === "attendance" || P.metric === "absences") ? " by service" : " over time") + '</h3><select class="filter" data-change="rep-metric" aria-label="Show on the chart">' +
        Object.keys(METRICS).map((k) => "<option value=\"" + k + '"' + (P.metric === k ? " selected" : "") + ">" + esc(METRICS[k].label) + "</option>").join("") + "</select></div>" +
        columnChart(series(r), m.label) + "</section>";

      // service mix and reasons
      const bySvc = App.CONFIG.SERVICES.map((s) => { const st = stats(r, s); return { l: s, v: st.total, avg: st.avg, n: st.services }; });
      const why = tally(cur.absent, "Reason", "No reason given").slice(0, 8);
      html += section("service", "Services and reasons for absence",
        '<div class="two-col"><div><h4 class="sub">People present, by service</h4>' + hbars(bySvc.filter((x) => x.v), "No attendance recorded.") +
        (bySvc.some((x) => x.n) ? '<p class="muted small">' + bySvc.filter((x) => x.n).map((x) => esc(x.l) + ": " + x.n + " held, average " + round1(x.avg)).join(". ") + ".</p>" : "") + '</div><div><h4 class="sub">Why members were absent</h4>' + hbars(why, "No absences recorded.") + "</div></div>");

      // breakdown table
      const rows = sortGroups(breakdown(cur, P.by), P.by);
      const th = (col, label, num) => '<th scope="col"' + (num ? ' class="num"' : "") + '><button type="button" class="th-btn" data-act="rep-sort" data-col="' + col + '">' + label + (P.sortCol === col ? (P.sortDir > 0 ? " (up)" : " (down)") : "") + "</button></th>";
      html += section("breakdown", "Break down by group",
        '<div class="toolbar"><label class="inline-label">Group members by <select class="filter" data-change="rep-by" aria-label="Group by">' + Object.keys(GROUPS).map((g) => "<option" + (P.by === g ? " selected" : "") + ">" + esc(g) + "</option>").join("") + "</select></label></div>" +
        (rows.length ? '<div class="table-wrap"><table class="data"><thead><tr>' + th("k", esc(P.by)) + th("members", "Members", 1) + th("avg", "Average present", 1) + th("rate", "Turnout", 1) + th("absent", "Absent", 1) + "</tr></thead><tbody>" +
          rows.map((x) => "<tr><th scope=\"row\">" + esc(x.k) + '</th><td class="num">' + x.members + '</td><td class="num">' + (cur.services ? round1(x.avg) : "-") + '</td><td class="num">' + (cur.services ? pct(x.rate) : "-") + '</td><td class="num">' + x.absent + "</td></tr>").join("") + "</tbody></table></div>" +
          '<p class="muted small">Turnout is the average number present at each service divided by the active members in the group.</p>' : '<p class="empty">No active members yet.</p>'));

      // who is attending
      const eng = engagement(cur);
      html += section("people", "Who is attending",
        eng.services >= 2
          ? '<p class="muted small">Based on the ' + eng.services + " services in this period.</p><div class=\"stats\">" + [["regular", "Regular", "came to 3 in 4 or more"], ["sometimes", "Sometimes", "came to 1 in 4 up to 3 in 4"], ["rarely", "Rarely", "came to fewer than 1 in 4"], ["none", "Not seen", "came to none"]].map((c) => '<button type="button" class="stat stat-btn" data-act="eng-open" data-cat="' + c[0] + '"><strong>' + eng[c[0]].length + "</strong><span>" + c[1] + "</span><em class=\"delta\">" + c[2] + "</em></button>").join("") + "</div>"
          : '<p class="empty">This needs at least 2 services in the period. Choose a longer period.</p>');

      // visitors and prospects
      html += section("outreach", "Visitors and prospects",
        '<div class="two-col"><div><h4 class="sub">Visitor follow-up (' + cur.visitors.length + ')</h4>' + hbars(tally(cur.visitors, "FollowUpStatus", "No status"), "No new visitors in this period.") +
        '<h4 class="sub">Who brought them</h4>' + hbars(tally(cur.visitors, "InvitedBy", "Not recorded").slice(0, 6), "") + '</div><div><h4 class="sub">Prospect interest (' + cur.prospects.length + ')</h4>' + hbars(tally(cur.prospects, "InterestStatus", "No status"), "No prospects contacted in this period.") +
        '<h4 class="sub">Who reached out</h4>' + hbars(tally(cur.prospects, "ContactedBy", "Not recorded").slice(0, 6), "") + "</div></div>");

      // the membership today (not tied to the period)
      const members = state.data.Members, act = members.filter(isActive);
      const years = {};
      members.forEach((x) => { if (x.JoinDate) { const y = x.JoinDate.slice(0, 4); years[y] = (years[y] || 0) + 1; } });
      const yearItems = Object.keys(years).sort().slice(-8).map((y) => ({ l: y, v: years[y] }));
      const months = new Array(12).fill(0);
      act.forEach((x) => { const b = parse(x.Birthdate); if (b) months[b.getMonth()]++; });
      const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const ages = {}; act.forEach((x) => { const k = ageGroup(x); ages[k] = (ages[k] || 0) + 1; });
      html += section("today", "The membership today",
        '<div class="stats">' + card(act.length, "active members") + card(members.length - act.length, "inactive or moved") + card(members.filter((x) => x.JoinDate && x.JoinDate.slice(0, 4) === todayISO().slice(0, 4)).length, "joined this year") + card(state.data.Visitors.length + state.data.Prospects.length, "visitors and prospects on file") + "</div>" +
        '<div class="two-col"><div><h4 class="sub">By zone</h4>' + hbars(tally(act, "Zone", "No zone").sort((a, b) => lastLabel(a.l) - lastLabel(b.l) || a.l.localeCompare(b.l, undefined, { numeric: true })), "No members yet.") + '<h4 class="sub">By gender</h4>' + hbars(tally(act, "Gender", "Not set"), "") + '<h4 class="sub">By marital status</h4>' + hbars(tally(act, "MaritalStatus", "Not set"), "") + "</div>" +
        '<div><h4 class="sub">By age group</h4>' + hbars(AGE_ORDER.filter((k) => ages[k]).map((k) => ({ l: k, v: ages[k] })), "") + '<h4 class="sub">By department</h4>' + hbars(tally(act, "Department", "No department").slice(0, 10), "") + '<h4 class="sub">Members by the year they joined</h4>' + hbars(yearItems, "No join dates recorded.") + "</div></div>" +
        '<h4 class="sub">Birthdays by month</h4>' + columnChart(months.map((v, i) => ({ l: MN[i], v: v })), "Birthdays by month"));
      box.innerHTML = html;
    }
  };

  /* ================= controls ================= */
  const redraw = () => V.reports.render($("#view"));
  App.actions["rep-mode"] = (el) => {
    const was = periodRange(P.mode, P.anchor, P.from, P.to);
    P.mode = el.dataset.mode;
    if (P.mode === "custom") { P.from = was.start; P.to = was.end > todayISO() ? todayISO() : was.end; if (P.mode === "custom" && P.from === P.to) P.from = addDays(P.to, -29); }
    redraw();
  };
  App.actions["rep-step"] = (el) => { P.anchor = shiftAnchor(P.mode, P.anchor, +el.dataset.dir); redraw(); };
  App.actions["rep-today"] = () => { P.anchor = todayISO(); redraw(); };
  App.actions["rep-preset"] = (el) => {
    const t = todayISO(), k = el.dataset.p;
    P.to = t;
    P.from = k === "ytd" ? t.slice(0, 4) + "-01-01" : addDays(t, -(+k - 1));
    redraw();
  };
  App.changes["rep-from"] = (el) => { if (el.value) { P.from = el.value; redraw(); } };
  App.changes["rep-to"] = (el) => { if (el.value) { P.to = el.value; redraw(); } };
  App.changes["rep-service"] = (el) => { P.service = el.value; redraw(); };
  App.changes["rep-metric"] = (el) => { P.metric = el.value; V.reports.fill(); };
  App.changes["rep-by"] = (el) => { P.by = el.value; V.reports.fill(); };
  App.actions["rep-sort"] = (el) => {
    const c = el.dataset.col;
    if (P.sortCol === c) P.sortDir = -P.sortDir; else { P.sortCol = c; P.sortDir = c === "k" ? 1 : -1; }
    V.reports.fill();
  };
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (d && d.classList && d.classList.contains("rep-sec")) P.open[d.dataset.sec] = d.open;
  }, true);

  App.actions["eng-open"] = (el) => {
    const r = periodRange(P.mode, P.anchor, P.from, P.to), cur = stats(r, P.service), eng = engagement(cur);
    const cat = el.dataset.cat, names = { regular: "Regular", sometimes: "Sometimes", rarely: "Rarely", none: "Not seen" };
    const list = eng[cat] || [];
    App.sheet.show(App.sheetHead(names[cat] + " (" + list.length + ")") + '<div class="sheet-pad"><p class="muted">' + esc(rangeLabel(r)) + ", " + eng.services + " services.</p>" + '<div class="list">' +
      (list.length ? list.map((x) => '<div class="row split">' + App.avatarHTML(x.m) + '<button type="button" class="row-main plain" data-act="record-open" data-sheet="Members" data-id="' + esc(x.m.ID) + '"><strong>' + esc(App.displayName(x.m)) + '</strong><span class="muted small">Came to ' + x.c + " of " + eng.services + (x.m.Zone ? " | " + esc(x.m.Zone) : "") + "</span></button>" +
        (cat === "none" || cat === "rarely" ? '<span class="mini-actions">' + App.contactButtons(x.m.Phone, true) + "</span>" : "") + "</div>").join("") : '<p class="empty">Nobody in this group.</p>') + "</div></div>");
  };

  /* ---- export what is on screen ---- */
  function periodRows(r, service) {
    const names = {}, zone = {}, dept = {};
    state.data.Members.forEach((m) => { names[m.ID] = App.fullName(m); zone[m.ID] = m.Zone || ""; dept[m.ID] = m.Department || ""; });
    return state.data.Attendance.filter((a) => inRange(a.Date, r) && (!service || a.ServiceType === service))
      .sort((a, b) => a.Date.localeCompare(b.Date) || (names[a.MemberID] || "").localeCompare(names[b.MemberID] || ""))
      .map((a) => ({ Date: a.Date, Service: a.ServiceType, Member: names[a.MemberID] || "(removed)", Zone: zone[a.MemberID] || "", Department: dept[a.MemberID] || "", Status: a.Status || "Present", Reason: a.Reason || "" }));
  }
  App.actions["export-period"] = () => {
    const r = periodRange(P.mode, P.anchor, P.from, P.to);
    App.downloadCsv("attendance-" + r.start + "-to-" + r.end, periodRows(r, P.service), ["Date", "Service", "Member", "Zone", "Department", "Status", "Reason"]);
    App.toast("Attendance for " + rangeLabel(r) + " is downloading.");
  };

  App.reportTools = { periodRange: periodRange, previousRange: previousRange, rangeLabel: rangeLabel, makeBuckets: makeBuckets, stats: stats, engagement: engagement, breakdown: breakdown, ageGroup: ageGroup, periodRows: periodRows, state: P };
})(window.App);
