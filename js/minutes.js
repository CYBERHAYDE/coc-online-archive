"use strict";
/* Meeting minutes. Fetched when opened and never saved on the phone. */
(function (App) {
  const { $, esc, state } = App;
  let list = [], box = null;
  const btn = (act, label, extra) => '<button type="button" class="btn btn-small btn-line" data-act="' + act + '" ' + (extra || "") + ">" + label + "</button>";
  function fill() {
    const q = ($("#minQ") ? $("#minQ").value : "").toLowerCase();
    const rows = list.filter((m) => (m.Date + " " + m.Title + " " + m.Body).toLowerCase().includes(q));
    if ($("#minList")) $("#minList").innerHTML = rows.map((m) => '<button type="button" class="row" data-act="min-open" data-id="' + esc(m.ID) + '"><span class="row-main"><strong>' + esc(m.Title) + "</strong> <span class=\"muted\">" + esc(m.Date) + "</span></span></button>").join("") || '<p class="empty">No minutes found.</p>';
  }
  async function load() {
    try { list = (await App.api("minutesList")).data; fill(); }
    catch (e) { if ($("#minList")) $("#minList").innerHTML = '<p class="empty">' + esc(e.message) + "</p>"; }
  }
  App.views.minutes = {
    render(el) {
      el.innerHTML = '<div class="stack">' + btn("min-edit", "Add minutes") + (App.isAdmin() ? btn("min-access", "Who can see this") : "") +
        '<input id="minQ" type="search" placeholder="Search minutes" aria-label="Search minutes"><div class="list" id="minList"><p class="empty">Loading...</p></div></div>';
      $("#minQ").addEventListener("input", fill);
      load();
    }
  };
  const find = (id) => list.find((m) => m.ID === id) || { ID: "", Date: App.localISO(), Title: "", Body: "" };
  App.actions["min-open"] = (el) => {
    const m = find(el.dataset.id), id = 'data-id="' + esc(m.ID) + '"';
    App.sheet.show(App.sheetHead(m.Title) + '<div class="sheet-pad"><p class="muted">' + esc(m.Date) + '</p><p style="white-space:pre-wrap">' + esc(m.Body) + "</p>" + btn("min-edit", "Edit", id) + (App.isAdmin() ? btn("min-delete", "Delete", id) : "") + "</div>", { full: true });
  };
  App.actions["min-edit"] = (el) => {
    const m = find(el.dataset.id);
    App.sheet.show(App.sheetHead(m.ID ? "Edit minutes" : "New minutes") + '<div class="sheet-pad"><form data-form="minutes" data-id="' + esc(m.ID) + '" class="stack">' +
      '<label class="field"><span>Meeting</span><input name="Title" required maxlength="150" value="' + esc(m.Title) + '"></label>' +
      '<label class="field"><span>Date</span><input name="Date" type="date" required value="' + esc(m.Date) + '"></label>' +
      '<label class="field"><span>Scan a page (photo)</span><input id="minScan" type="file" accept="image/*"></label>' +
      '<label class="field"><span>Minutes</span><textarea name="Body" rows="14" required maxlength="45000">' + esc(m.Body) + "</textarea></label>" +
      '<button class="btn" type="submit">Save minutes</button></form></div>', { full: true });
    box = $("#minScan");
    box.addEventListener("change", scan);
  };
  async function scan() {
    const file = box.files[0], area = box.form.elements.Body;
    if (!file) return;
    box.disabled = true;
    App.toast("Reading the page...");
    try {
      const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = img.width * k; c.height = img.height * k;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const res = await App.api("minutesScan", { data: c.toDataURL("image/jpeg", 0.8).split(",")[1] });
      area.value = (area.value ? area.value + "\n\n" : "") + res.text;
      App.toast("Added. Check it against the paper before saving.");
    } catch (e) { App.toast(e.message); }
    box.disabled = false; box.value = "";
  }
  App.forms.minutes = async (form) => {
    const f = form.elements;
    try {
      await App.api("minutesSave", { id: form.dataset.id, Title: f.Title.value, Date: f.Date.value, Body: f.Body.value });
      App.toast("Minutes saved.");
      history.back();
      setTimeout(load, 200);
    } catch (e) { App.toast(e.message); }
  };
  App.actions["min-delete"] = async (el) => {
    if (el.textContent === "Delete") { el.textContent = "Tap again to delete"; return; }
    try { await App.api("minutesDelete", { id: el.dataset.id }); history.back(); setTimeout(load, 200); }
    catch (e) { App.toast(e.message); }
  };
  App.actions["min-access"] = async () => {
    try {
      const res = await App.api("minutesAccess");
      App.sheet.show(App.sheetHead("Who can see minutes") + '<div class="sheet-pad"><p class="muted">Admins always can. Tap a member to allow or remove.</p>' +
        res.data.map((u) => btn("min-toggle", esc(u.name) + (u.on ? ": allowed" : ": no access"), 'data-id="' + esc(u.id) + '"')).join(" ") + "</div>", { full: true });
    } catch (e) { App.toast(e.message); }
  };
  App.actions["min-toggle"] = async (el) => {
    try {
      const on = !el.textContent.endsWith(": allowed");
      await App.api("minutesAccess", { userId: el.dataset.id, on: on });
      el.textContent = el.textContent.replace(/: .*$/, on ? ": allowed" : ": no access");
    } catch (e) { App.toast(e.message); }
  };
})(window.App);
