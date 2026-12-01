"use strict";
/* Member photos. They live in a private Drive folder and only admins can fetch them.
   Each phone keeps a small copy so the lists open fast and work without signal. */
(function (App) {
  const { $, $$, esc, state } = App;
  const mem = new Map();          // photo id -> data address
  const tried = new Set();        // ids already asked for in this session

  App.cachePhoto = (id, dataUri) => { mem.set(id, dataUri); App.idb.set("photo:" + id, dataUri); };

  App.avatarHTML = (m, size) => {
    const cls = "pic" + (size ? " " + size : "");
    const src = m.PhotoID && mem.get(m.PhotoID);
    if (src) return '<img class="' + cls + '" src="' + esc(src) + '" alt="">';
    return '<span class="' + cls + '"' + (m.PhotoID ? ' data-photo="' + esc(m.PhotoID) + '"' : "") + ' aria-hidden="true">' + esc(App.initials(App.fullName(m))) + "</span>";
  };

  let busy = false;
  async function fetchMissing() {
    if (busy || !App.isAdmin()) return;
    const ids = Array.from(new Set($$("[data-photo]").map((e) => e.dataset.photo)));
    if (!ids.length) return;
    busy = true;
    try {
      const need = [];
      for (const id of ids) {
        if (mem.has(id)) continue;
        const saved = await App.idb.get("photo:" + id);
        if (saved) mem.set(id, saved); else if (!tried.has(id)) need.push(id);
      }
      swap();
      for (let i = 0; i < need.length && state.online; i += 6) {
        const batch = need.slice(i, i + 6);
        batch.forEach((id) => tried.add(id));
        try {
          const res = await App.api("getPhotos", { ids: batch });
          Object.keys(res.photos || {}).forEach((id) => App.cachePhoto(id, res.photos[id]));
        } catch (e) { if (e.network) batch.forEach((id) => tried.delete(id)); break; }
        swap();
      }
    } finally { busy = false; }
  }
  function swap() {
    $$("[data-photo]").forEach((el) => {
      const src = mem.get(el.dataset.photo);
      if (!src) return;
      const img = document.createElement("img");
      img.className = el.className;
      img.src = src;
      img.alt = "";
      el.replaceWith(img);
    });
  }
  const hydrate = App.debounce(fetchMissing, 80);
  new MutationObserver(hydrate).observe(document.body, { childList: true, subtree: true });

  /* ---------- picking and shrinking a photo ---------- */
  // Crops to a centred square and shrinks to 320 pixels, which is plenty for a face and keeps it about 20 KB.
  App.prepFace = async (file) => {
    if (!/^image\//.test(file.type)) throw new Error("Pick a photo (JPEG, PNG or WebP).");
    if (file.size > 25 * 1024 * 1024) throw new Error("That photo is too big. Pick one under 25 MB.");
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That photo couldn't be opened.")); i.src = url; });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - side) / 2, sy = (img.naturalHeight - side) / 2;
      let size = 320, q = 0.82;
      for (let n = 0; n < 4; n++) {
        const c = document.createElement("canvas");
        c.width = c.height = size;
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
        g.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        const data = c.toDataURL("image/jpeg", q);
        const b64 = data.split(",")[1];
        if (b64.length < 90000) return { b64: b64, preview: data };
        size = Math.round(size * 0.8); q = Math.max(0.6, q - 0.08);
      }
      throw new Error("That photo is still too large after shrinking. Try another.");
    } finally { URL.revokeObjectURL(url); }
  };

  /* ---------- the photo box inside the member form ---------- */
  let form = null;   // { photoId, fresh }
  App.memberPhoto = {
    start(photoId) { form = { photoId: photoId || "", fresh: null }; },
    html(name) {
      return '<div class="field wide photo-field"><span>Photo <em>(optional)</em></span><div id="memPhoto" class="photo-row"></div>' +
        '<input type="file" id="memFile" accept="image/*" data-change="member-photo" hidden></div>';
    },
    draw(name) {
      const box = $("#memPhoto");
      if (!box || !form) return;
      const src = form.fresh ? form.fresh.preview : form.photoId ? mem.get(form.photoId) : "";
      const init = esc(App.initials(name || "?"));
      box.innerHTML = (src ? '<img class="pic xl" src="' + esc(src) + '" alt="Member photo">' : '<span class="pic xl"' + (form.photoId ? ' data-photo="' + esc(form.photoId) + '"' : "") + ' aria-hidden="true">' + init + "</span>") +
        '<div class="photo-actions"><button type="button" class="btn btn-small btn-line" data-act="member-photo-pick">' + App.icon("camera", 16) + "<span>" + (src || form.photoId ? "Change photo" : "Take or choose a photo") + "</span></button>" +
        (src || form.photoId ? '<button type="button" class="btn btn-small btn-quiet" data-act="member-photo-remove">Remove</button>' : "") + "</div>";
      if (form.photoId && !src) { hydrateSoon(); }
    },
    // Called when the form is saved. Returns the PhotoID to store, uploading first if needed.
    async resolve() {
      if (!form) return undefined;
      if (form.fresh) {
        if (!state.online) throw new Error("Photos need a connection. Save without the photo now and add it later.");
        const up = await App.api("uploadImage", { mime: "image/jpeg", data: form.fresh.b64, kind: "member" }, { timeout: 90000 });
        App.cachePhoto(up.fileId, form.fresh.preview);
        return up.fileId;
      }
      return form.photoId;
    },
    clear() { form = null; }
  };
  const hydrateSoon = () => { fetchMissing(); };

  App.actions["member-photo-pick"] = () => $("#memFile").click();
  App.actions["member-photo-remove"] = () => { form.fresh = null; form.photoId = ""; App.memberPhoto.draw(nameFromForm()); };
  const nameFromForm = () => { const f = $("form[data-form=record]"); return f ? ((f.elements.FirstName.value || "") + " " + (f.elements.Surname.value || "")).trim() : ""; };
  App.changes["member-photo"] = async (input) => {
    const f = input.files && input.files[0];
    input.value = "";
    if (!f) return;
    try { form.fresh = await App.prepFace(f); App.memberPhoto.draw(nameFromForm()); }
    catch (e) { const er = $("#formError"); if (er) er.textContent = e.message; }
  };
})(window.App);
