/* Captain-only traveler photo chips in the Travis chat.
   When the captain opens the chat and the trip has named travelers, shows one
   compact, dismissible row of traveler faces. Tapping a face uploads a photo
   (downscaled to JPEG in the browser first) and the illustrated avatar
   replaces it in place. */
(function () {
  var params = new URLSearchParams(location.search);
  var slug = params.get("trip");
  if (!slug || params.get("live") !== "1") return;
  var api = function (p) { return "/api/trips/" + encodeURIComponent(slug) + "/crew/" + p; };
  var data = null;
  var loaded = false;
  var row = null;
  var input = null;
  var target = null;
  var busy = {};
  var notes = {};
  var dismissed = false;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function style() {
    if (document.getElementById("crewPhotoStyle")) return;
    var s = el("style");
    s.id = "crewPhotoStyle";
    s.textContent =
      ".crew-photo-row{display:flex;align-items:flex-start;gap:10px;overflow-x:auto;padding:4px 12px 6px 16px;scrollbar-width:none}" +
      ".crew-photo-row::-webkit-scrollbar{display:none}" +
      ".crew-photo-chip{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;gap:3px;width:50px;border:0;background:transparent;padding:0;cursor:pointer;color:inherit;font:inherit}" +
      ".crew-photo-face{position:relative;display:grid;place-items:center;width:42px;height:42px;border-radius:50%;overflow:hidden;border:1.5px dashed rgba(15,23,20,.28);background:rgba(15,23,20,.05);color:rgba(15,23,20,.55)}" +
      ".crew-photo-face img{width:100%;height:100%;object-fit:cover;display:block}" +
      ".crew-photo-face.has-avatar{border-style:solid;border-color:rgba(15,23,20,.12)}" +
      ".crew-photo-face.is-busy{animation:crewPhotoPulse 1.1s ease-in-out infinite}" +
      "@keyframes crewPhotoPulse{50%{opacity:.4}}" +
      ".crew-photo-name{max-width:50px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;font-weight:600}" +
      ".crew-photo-close{flex:0 0 auto;align-self:flex-start;margin-top:8px;width:26px;height:26px;border-radius:50%;border:0;background:transparent;color:rgba(15,23,20,.45);font-size:17px;line-height:1;cursor:pointer}" +
      ".crew-photo-close:hover{background:rgba(15,23,20,.06)}" +
      ".crew-photo-note{padding:0 16px 6px;font-size:12px;color:#c13515}" +
      "html[data-theme=dark] .crew-photo-face,.dark .crew-photo-face{border-color:rgba(255,255,255,.3);background:rgba(255,255,255,.08);color:rgba(255,255,255,.7)}";
    document.head.appendChild(s);
  }

  var camera = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg>';

  /* Downscale to JPEG before upload: keeps requests under Vercel's 4.5 MB body
     limit, and Safari decodes HEIC here so the server always gets JPEG. */
  function toJpeg(file) {
    var maxSide = 1280;
    function draw(source, w, h) {
      var scale = Math.min(1, maxSide / Math.max(w, h));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      return new Promise(function (resolve) {
        canvas.toBlob(function (blob) { resolve(blob); }, "image/jpeg", 0.86);
      });
    }
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return createImageBitmap(file); })
        .then(function (bmp) {
          return draw(bmp, bmp.width, bmp.height).then(function (b) { if (bmp.close) bmp.close(); return b; });
        })
        .catch(function () { return viaImage(file); });
    }
    return viaImage(file);

    function viaImage(f) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(f);
        var img = new Image();
        img.onload = function () { URL.revokeObjectURL(url); draw(img, img.naturalWidth, img.naturalHeight).then(resolve, reject); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
        img.src = url;
      });
    }
  }

  function render() {
    var chips = document.getElementById("travisChips");
    if (!chips) return;
    if (!data || dismissed || !data.captain || !data.travelers.length) {
      if (row) row.hidden = true;
      return;
    }
    style();
    if (!row) {
      row = el("div", "crew-photo-row");
      row.id = "crewPhotoRow";
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", "Traveler photos");
      input = el("input");
      input.type = "file";
      input.accept = "image/*";
      input.hidden = true;
      input.addEventListener("change", function () {
        var f = input.files && input.files[0];
        input.value = "";
        if (f && target) upload(target, f);
        target = null;
      });
      chips.parentNode.insertBefore(row, chips);
      chips.parentNode.insertBefore(input, chips);
    }
    row.hidden = false;
    row.innerHTML = "";
    data.travelers.forEach(function (t) {
      var b = el("button", "crew-photo-chip");
      b.type = "button";
      b.setAttribute("aria-label", (t.avatarUrl ? "Change photo for " : "Add photo for ") + t.name);
      var face = el("span", "crew-photo-face" + (t.avatarUrl ? " has-avatar" : "") + (busy[t.memberId] ? " is-busy" : ""));
      if (t.avatarUrl) {
        var img = el("img");
        img.src = t.avatarUrl;
        img.alt = "";
        face.appendChild(img);
      } else face.innerHTML = camera;
      b.appendChild(face);
      b.appendChild(el("span", "crew-photo-name", t.name));
      b.addEventListener("click", function () {
        if (busy[t.memberId]) return;
        target = t.memberId;
        input.click();
      });
      row.appendChild(b);
    });
    var close = el("button", "crew-photo-close", "\u00d7");
    close.type = "button";
    close.setAttribute("aria-label", "Hide traveler photos");
    close.addEventListener("click", function () {
      dismissed = true;
      render();

    });
    row.insertBefore(close, row.firstChild);
    var old = document.getElementById("crewPhotoNote");
    if (old) old.remove();
    var msg = Object.keys(notes).map(function (k) { return notes[k]; }).filter(Boolean)[0];
    if (msg) {
      var n = el("p", "crew-photo-note", msg);
      n.id = "crewPhotoNote";
      n.setAttribute("role", "alert");
      row.parentNode.insertBefore(n, row.nextSibling);
    }
  }

  function upload(memberId, file) {
    busy[memberId] = true;
    notes = {};
    render();
    toJpeg(file)
      .then(function (blob) {
        if (!blob) throw new Error("decode");
        var body = new FormData();
        body.append("photo", blob, "photo.jpg");
        return fetch(api(encodeURIComponent(memberId) + "/photo"), { method: "POST", body: body });
      }, function () {
        notes[memberId] = "That photo couldn't be read. Try a JPG or PNG.";
        return null;
      })
      .then(function (r) {
        if (!r) return;
        return r.json().catch(function () { return null; }).then(function (j) {
          if (!r.ok || !j || !j.ok || !j.avatarUrl) {
            notes[memberId] = (j && j.error) || "Couldn't create the avatar right now. Try again.";
            return;
          }
          data.travelers.forEach(function (t) { if (t.memberId === memberId) t.avatarUrl = j.avatarUrl; });
          refreshTrip(memberId, j.avatarUrl);
        });
      })
      .catch(function () { notes[memberId] = "Can't connect right now. Check your connection and try again."; })
      .then(function () { busy[memberId] = false; render(); });
  }

  function refreshTrip(memberId, avatarUrl) {
    // Update avatars in place across votes, crew and the header.
    try { window.dispatchEvent(new CustomEvent("travis:crew-avatar", { detail: { memberId: memberId, avatarUrl: avatarUrl } })); } catch (e) {}
  }

  function load() {
    if (loaded) { render(); return; }
    loaded = true;
    fetch(api("photos?surface=chat"), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ok || !j.captain || !j.crewProfiles) return;
        if (j.dismissed) return;
        if (!j.travelers.some(function (t) { return !t.placeholder; })) return;
        data = j;
        render();
      })
      .catch(function () { loaded = false; });
  }

  function watch() {
    var sheet = document.getElementById("travisSheet");
    if (!sheet) return;
    var check = function () { if (!sheet.classList.contains("hidden")) load(); };
    new MutationObserver(check).observe(sheet, { attributes: true, attributeFilter: ["class"] });
    check();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch);
  else watch();
})();
