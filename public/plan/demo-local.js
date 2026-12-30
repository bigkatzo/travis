/**
 * Public Madrid demo (/demo/madrid): keep every visitor interaction in this browser.
 * Loaded before app.js. Only active inside the /demo/madrid frame.
 */
(function () {
  "use strict";
  var active = false;
  try {
    active = /^\/demo\/madrid(?:\/|$)/.test(location.pathname) || new URLSearchParams(location.search).get("demo") === "local";
    if (!active && window.parent !== window) {
      active = /^\/demo\/madrid/.test(window.parent.location.pathname);
    }
  } catch (e) {}
  if (!active) return;
  window.__TRAVIS_LOCAL_DEMO = true;
  document.addEventListener("DOMContentLoaded", function () {
    var exit = document.createElement("a");
    exit.href = "/app";
    exit.target = "_top";
    exit.textContent = "Exit demo";
    exit.style.cssText = "position:fixed;z-index:10000;top:calc(10px + env(safe-area-inset-top,0px));right:12px;padding:7px 12px;border-radius:999px;background:#FFDA55;color:#171921;font:700 13px/1 system-ui,sans-serif;text-decoration:none;box-shadow:0 6px 16px rgba(0,0,0,.2)";
    document.body.appendChild(exit);
    var picker = document.getElementById("pickerOverlay");
    var splash = document.getElementById("splash");
    function sync() {
      var open = (picker && !picker.classList.contains("hidden")) || (splash && !splash.classList.contains("hidden"));
      exit.style.display = open ? "" : "none";
    }
    var mo = new MutationObserver(sync);
    if (picker) mo.observe(picker, { attributes: true, attributeFilter: ["class"] });
    if (splash) mo.observe(splash, { attributes: true, attributeFilter: ["class"] });
    sync();
  });

  var KEY = "travis_madrid_demo_local_v2";
  var nativeFetch = window.fetch.bind(window);

  function loadLocal() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "{}") || {};
    } catch (e) {
      return {};
    }
  }
  function saveLocal(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {}
  }
  function json(body) {
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  }
  function pathOf(input) {
    try {
      var url = typeof input === "string" ? input : input && input.url ? input.url : String(input);
      return new URL(url, location.origin);
    } catch (e) {
      return null;
    }
  }
  function methodOf(input, init) {
    return String((init && init.method) || (input && input.method) || "GET").toUpperCase();
  }
  function bodyOf(input, init) {
    if (init && typeof init.body === "string") return Promise.resolve(init.body);
    if (input && typeof input.clone === "function") return input.clone().text();
    return Promise.resolve("");
  }

  function applyVote(state, body) {
    var action = typeof body.action === "string" ? body.action : "vote";
    var voter = String(body.voter || "").slice(0, 64);
    var now = new Date().toISOString();
    state.votes = state.votes || {};
    state.activity = state.activity || [];
    state.proposals = state.proposals || [];
    state.notes = state.notes || {};
    state.presence = state.presence || {};
    state.contactSaved = state.contactSaved || {};
    state.round2 = state.round2 || { flight: { votes: {}, proposers: {} }, stay: { votes: {}, proposers: {} } };
    if (action === "contact") {
      if (voter) state.contactSaved[voter] = true;
    } else if (action === "presence") {
      if (voter) {
        var prev = state.presence[voter] || {};
        state.presence[voter] = { joinedAt: prev.joinedAt || now, trip: body.status === "canceled" || body.status === "declined" ? "canceled" : null, at: now };
      }
    } else if (action === "propose") {
      var pid = String(body.id || "prop_" + Date.now().toString(36));
      state.proposals = [{ id: pid, slotId: String(body.slotId || ""), name: String(body.name || ""), area: String(body.area || ""), note: String(body.note || ""), proposedBy: voter, proposedTime: String(body.proposedTime || ""), at: now }].concat(state.proposals.filter(function (p) { return p.id !== pid; }));
      state.votes[voter] = state.votes[voter] || {};
      state.votes[voter][pid] = { vote: "yes", comment: "", proposedTime: String(body.proposedTime || ""), at: now };
    } else if (action === "round2") {
      var kind = body.kind === "stay" ? "stay" : "flight";
      var cat = state.round2[kind] || (state.round2[kind] = { votes: {}, proposers: {} });
      if (!body.itemId) delete cat.votes[voter];
      else {
        cat.votes[voter] = { itemId: String(body.itemId), at: now };
        cat.proposers[String(body.itemId)] = cat.proposers[String(body.itemId)] || voter;
      }
    } else if (action === "note") {
      var nid = String(body.itemId || body.packageId || "");
      if (nid) state.notes[nid] = (state.notes[nid] || []).concat([{ id: "note_" + Date.now().toString(36), by: voter, text: String(body.text || "").slice(0, 500), at: now }]);
    } else {
      var itemId = String(body.itemId || body.packageId || "");
      if (voter && itemId) {
        state.votes[voter] = state.votes[voter] || {};
        if (body.vote === null || body.vote === "") delete state.votes[voter][itemId];
        else state.votes[voter][itemId] = { vote: body.vote || "yes", comment: String(body.comment || ""), proposedTime: String(body.proposedTime || ""), at: now };
      }
    }
    return state;
  }

  function votesResponse(state, profile) {
    return {
      ok: true,
      storage: "local",
      votes: state.votes || {},
      activity: state.activity || [],
      proposals: state.proposals || [],
      round2: state.round2 || { flight: { votes: {}, proposers: {} }, stay: { votes: {}, proposers: {} } },
      notes: state.notes || {},
      presence: state.presence || {},
      contactSaved: state.contactSaved || {},
      myContact: null,
      storeMeta: { demo: true },
      clientDirect: false,
      profile: profile || null,
    };
  }

  window.fetch = function (input, init) {
    var url = pathOf(input);
    if (!url || url.origin !== location.origin) return nativeFetch(input, init);
    var method = methodOf(input, init);
    var path = url.pathname;

    if (path === "/api/votes") {
      var local = loadLocal();
      if (method === "GET") {
        if (local.votesState) return json(votesResponse(local.votesState, url.searchParams.get("profile")));
        // First visit: read the seeded demo ballot (read only), then keep a local copy.
        return nativeFetch(input, init).then(function (res) {
          return res.clone().json().then(function (j) {
            if (j && j.ok) {
              var l = loadLocal();
              if (!l.votesState) {
                l.votesState = j;
                saveLocal(l);
              }
            }
            if (j && j.ok) return json(votesResponse(j, url.searchParams.get("profile")));
            return res;
          }, function () { return res; });
        });
      }
      return bodyOf(input, init).then(function (raw) {
        var body = {};
        try { body = JSON.parse(raw || "{}"); } catch (e) {}
        var l = loadLocal();
        var base = l.votesState;
        var ready = base ? Promise.resolve(base) : nativeFetch("/api/votes", { cache: "no-store" }).then(function (r) { return r.json(); }).catch(function () { return {}; });
        return ready.then(function (b) {
          var l2 = loadLocal();
          l2.votesState = applyVote(l2.votesState || b || {}, body);
          saveLocal(l2);
          return json(votesResponse(l2.votesState, body.voter));
        });
      });
    }

    if (path === "/api/trip-state") {
      var l3 = loadLocal();
      if (method === "GET") {
        var blob = l3.tripState || {};
        return json({ ok: true, tripId: "rafa-maia-madrid-2027", calendar: blob.calendar || [], expenses: blob.expenses || [], roster: blob.roster || [], locks: blob.locks || {}, party_size: blob.party_size || {}, updatedAt: blob.updatedAt || null, storage: "local" });
      }
      return bodyOf(input, init).then(function (raw) {
        var body = {};
        try { body = JSON.parse(raw || "{}"); } catch (e) {}
        var l = loadLocal();
        var next = Object.assign({}, l.tripState || {}, { updatedAt: new Date().toISOString() });
        if (Array.isArray(body.calendar)) next.calendar = body.calendar.slice(0, 500);
        if (Array.isArray(body.expenses)) next.expenses = body.expenses.slice(0, 500);
        if (Array.isArray(body.roster)) next.roster = body.roster.slice(0, 200);
        if (body.locks && typeof body.locks === "object") next.locks = body.locks;
        l.tripState = next;
        saveLocal(l);
        return json({ ok: true, storage: "local" });
      });
    }

    // Never send invites, notifications, payments or bookings from the demo.
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
      if (/^\/api\/(trips|payments|whatsapp)/.test(path)) {
        return json({ ok: false, demo: true, error: "Not available in the demo" });
      }
    }
    if (/^\/api\/trips\/[^/]+\/(invite|notifications)/.test(path)) {
      return json({ ok: false, demo: true });
    }
    return nativeFetch(input, init);
  };
})();
