(function () {
  var C = window.APP_CONFIG || {};
  var ok = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY && !/YOUR_/.test(C.SUPABASE_URL + C.SUPABASE_ANON_KEY) && window.supabase);
  var sb = ok ? window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY) : null;
  var LGAS = ["Akko", "Balanga", "Billiri", "Dukku", "Funakaye", "Gombe", "Kaltungo", "Kwami", "Nafada", "Shongom", "Yamaltu/Deba"];
  var URG = ["low", "medium", "high", "critical"], STAT = { "new": "New", reviewing: "Under review", saved: "Saved", resolved: "Resolved" };
  function $(s, r) { return (r || document).querySelector(s); }
  function h(tag, a, kids) {
    var e = document.createElement(tag);
    for (var k in (a || {})) { if (k === "text") e.textContent = a[k]; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), a[k]); else e.setAttribute(k, a[k]); }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function fmt(ts) { try { return new Date(ts).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ""; }
  function msg(box, text, cls) { box.className = "msg " + (cls || "ok"); box.textContent = text; }
  function toast(text, cls) { var t = h("div", { "class": "toast " + (cls || ""), role: "status", text: text }); document.body.appendChild(t); setTimeout(function () { t.remove(); }, 6000); }
  function modal(title, body) {
    var ov = h("div", { "class": "ov" });
    var box = h("div", { "class": "mod", role: "dialog", "aria-modal": "true" }, [h("div", { "class": "mod-h" }, [h("h2", { text: title }), h("button", { "class": "x", type: "button", "aria-label": "Close", text: "\u00d7" })]), body]);
    ov.appendChild(box);
    function close() { ov.remove(); }
    box.querySelector(".x").addEventListener("click", close);
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
    document.body.appendChild(ov);
    return close;
  }
  function notConfigured() {
    var m = $("#main") || document.body;
    m.insertBefore(h("div", { "class": "msg warn", text: "Not configured yet. Add your Supabase URL and anon key in assets/js/config.js (see README)." }), m.firstChild);
  }
  function opts(sel, list, ph) { sel.appendChild(h("option", { value: "", text: ph })); list.forEach(function (x) { sel.appendChild(h("option", { value: x, text: x })); }); }
  function genPasscode() { var c = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", a = new Uint32Array(6), s = ""; crypto.getRandomValues(a); for (var i = 0; i < 6; i++) s += c[a[i] % c.length]; return s; }
  var navKind = "public";
  function navbar(kind, active) {
    navKind = kind;
    var L = kind === "agent" ? [["profile", "/agent/profile", "Profile"], ["report", "/agent/report", "Report incident"], ["result", "/agent/result", "Submit result"]]
      : kind === "admin" ? [["dashboard", "/admin/dashboard", "Dashboard"], ["agents", "/admin/agents", "Manage agents"], ["results", "/admin/results", "Results received"], ["incidents", "/admin/incidents", "Incidents"]] : [];
    var top = h("header", { "class": "top" }, [h("div", { "class": "top-in" }, [h("a", { "class": "brand", href: "/", text: "Polling Agent System" }), h("span", { "class": "sp" })])]);
    if (kind !== "public") top.firstChild.appendChild(h("button", { "class": "out", type: "button", text: "Log out", onclick: logout }));
    else { top.firstChild.appendChild(h("a", { "class": "out", href: "/login", text: "Log in", style: "text-decoration:none" })); }
    if (L.length) { var t = h("nav", { "class": "tabs", "aria-label": "Sections" }); L.forEach(function (l) { var a = h("a", { href: l[1], text: l[2] }); if (l[0] === active) a.setAttribute("aria-current", "page"); t.appendChild(a); }); top.appendChild(t); }
    var n = $("#nav"); n.innerHTML = ""; n.appendChild(top);
  }
  function logout() { (sb ? sb.auth.signOut() : Promise.resolve()).then(function () { try { sessionStorage.clear(); } catch (e) {} location.href = navKind === "admin" ? "/admin/login" : "/login"; }); }
  function setOk(uid) { try { sessionStorage.setItem("pc_ok", uid); } catch (e) {} }
  function getOk() { try { return sessionStorage.getItem("pc_ok"); } catch (e) { return null; } }
  async function guardAgent() {
    if (!sb) { notConfigured(); throw 0; }
    var s = (await sb.auth.getSession()).data.session;
    if (!s || getOk() !== s.user.id) { location.replace("/login"); throw 0; }
    var r = await sb.from("agents").select("id,username,email,full_name,phone,lga,ward,pu,checked_in,trained,stipend,created_at").eq("id", s.user.id).maybeSingle();
    if (!r.data) { await sb.auth.signOut(); try { sessionStorage.clear(); } catch (e) {} location.replace("/login?removed=1"); throw 0; }
    return { user: s.user, agent: r.data };
  }
  async function guardAdmin() {
    if (!sb) { notConfigured(); throw 0; }
    var s = (await sb.auth.getSession()).data.session;
    if (!s) { location.replace("/admin/login"); throw 0; }
    var r = await sb.from("admins").select("user_id").eq("user_id", s.user.id).maybeSingle();
    if (!r.data) { location.replace("/admin/login?denied=1"); throw 0; }
    try { Alerts.start(); } catch (e) {}
    return { user: s.user };
  }
  function shrink(file, max) {
    max = max || 1600;
    return new Promise(function (res, rej) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var r = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) { URL.revokeObjectURL(u); b ? res(b) : rej(new Error("Could not process the image")); }, "image/jpeg", 0.82);
      };
      img.onerror = function () { rej(new Error("That file is not a valid image")); };
      img.src = u;
    });
  }
  async function uploadEvidence(file, uid, tag) {
    if (!file) return null;
    var isImage = file.type.indexOf("image/") === 0;
    var isVideo = file.type.indexOf("video/") === 0;
    if (!isImage && !isVideo) throw new Error("Choose an image or video file.");
    var maxBytes = isVideo ? 100 * 1024 * 1024 : 12 * 1024 * 1024;
    if (file.size > maxBytes) throw new Error(isVideo ? "Video must be 100 MB or smaller." : "Image must be 12 MB or smaller.");
    var ext = (file.name.split(".").pop() || (isImage ? "jpg" : "mp4")).toLowerCase().replace(/[^a-z0-9]/g, "");
    var path = uid + "/" + Date.now() + "-" + tag + "." + ext;
    var result = await sb.storage.from("evidence").upload(path, file, { contentType: file.type, upsert: false });
    if (result.error) throw result.error;
    return { path: path, kind: isImage ? "image" : "video" };
  }
  async function uploadPhoto(file, uid, tag) {
    var item = await uploadEvidence(file, uid, tag);
    return item ? item.path : "";
  }
  async function signedMap(paths) {
    paths = paths.filter(Boolean); var m = {}; if (!paths.length) return m;
    var r = await sb.storage.from("evidence").createSignedUrls(paths, 3600);
    (r.data || []).forEach(function (x) { if (x.signedUrl) m[x.path] = x.signedUrl; });
    return m;
  }
  function incCard(x, fn) {
    var c = h("button", { "class": "inc u-" + x.urgency, type: "button" }, [
      h("div", { "class": "inc-h" }, [h("span", { "class": "pill u-" + x.urgency, text: cap(x.urgency) }), h("b", { text: x.type }), x.status === "new" ? h("span", { "class": "pill new", text: "NEW" }) : h("span", { "class": "pill ok", text: STAT[x.status] || x.status })]),
      h("small", { text: x.lga + " / " + x.ward + " / " + x.pu + " \u00b7 " + x.agent_name + " \u00b7 " + fmt(x.created_at) })]);
    c.addEventListener("click", fn); return c;
  }

  // ---- polling-unit assignment helpers ----
  // Reads every row of a query, 1000 at a time (Supabase returns at most 1000 per request).
  // mk() must return a NEW query each call. The first page is requested without .range().
  async function fetchAll(mk) {
    var out = [], from = 0, r = await mk();
    for (;;) {
      if (r.error) throw r.error;
      out = out.concat(r.data || []);
      if (!r.data || r.data.length < 1000) return out;
      from += 1000; r = await mk().range(from, from + 999);
    }
  }
  // Fills three dependent selects (LGA > ward > polling unit) from [{id,lga,ward,pu}].
  // Option value of the unit select is the polling_units id. label(u) customises the unit text.
  function unitCascade(units, S, label) {
    var prevL = S.lga.value, prevW = S.ward.value, by = {};
    function fill(sel, ph, items) { sel.innerHTML = ""; sel.appendChild(h("option", { value: "", text: ph })); items.forEach(function (x) { sel.appendChild(h("option", { value: x[0], text: x[1] })); }); sel.disabled = !items.length; }
    function names(o) { return Object.keys(o).sort(function (a, b) { return a.localeCompare(b); }); }
    units.forEach(function (u) { by[u.lga] = by[u.lga] || {}; (by[u.lga][u.ward] = by[u.lga][u.ward] || []).push(u); });
    function fillUnits() { var l = (by[S.lga.value] || {})[S.ward.value] || []; fill(S.pu, "Select polling unit", l.map(function (u) { return [u.id, label ? label(u) : u.pu]; })); }
    function fillWards() { var l = by[S.lga.value] || {}; fill(S.ward, "Select ward", names(l).map(function (w) { return [w, w]; })); fillUnits(); }
    fill(S.lga, "Select LGA", names(by).map(function (l) { return [l, l]; }));
    S.lga.onchange = fillWards; S.ward.onchange = fillUnits;
    fillWards();
    if (prevL && by[prevL]) { S.lga.value = prevL; fillWards(); if (prevW && by[prevL][prevW]) { S.ward.value = prevW; fillUnits(); } }
  }
  // For agent pages that need a polling unit: shows a notice and hides the forms if the agent has none.
  function blockIfUnassigned(ctx) {
    if (ctx.agent.lga) return false;
    var m = $("#main");
    m.insertBefore(h("div", { "class": "msg warn", text: "You are not assigned to a polling unit right now. Please contact the campaign administrators. Your account and past submissions are safe." }), m.children[1] || null);
    Array.prototype.forEach.call(m.querySelectorAll(".card"), function (c) { c.hidden = true; });
    return true;
  }

  // ---- admin alerts: sound + popups for new results/incidents, 5-minute reminders ----
  // Detection = poll every 15 s (works without any setup); realtime just triggers an immediate check.
  var Alerts = (function () {
    var POLL = 15000, REMIND = 5 * 60000, BEEPS = { low: 3, medium: 3, high: 4, critical: 5 };
    var ctx = null, started = false, btn = null, popup = null, busy = false;
    var lastR = "1970-01-01T00:00:00Z", lastI = lastR, seenR = {}, seenI = {};
    function muted() { try { return localStorage.getItem("alerts_off") === "1"; } catch (e) { return false; } }
    function setMuted(v) { try { localStorage.setItem("alerts_off", v ? "1" : "0"); } catch (e) {} paint(); }
    function audio() { if (!ctx) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ctx = new C(); ctx.onstatechange = paint; } catch (e) { return null; } } return ctx; }
    function unlock() { var c = audio(); if (c && c.state === "suspended") { try { c.resume(); } catch (e) {} } paint(); }
    function paint() { if (btn) btn.textContent = muted() ? "Sound: off" : (ctx && ctx.state === "running") ? "Sound: on" : "Click to enable sound"; }
    function beep(n) {
      if (muted()) return false; var c = audio(); if (!c || c.state !== "running") return false;
      var t = c.currentTime + 0.03;
      for (var i = 0; i < n; i++) { var o = c.createOscillator(), g = c.createGain(); o.type = "sine"; o.frequency.value = 880; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.22); t += 0.32; }
      return true;
    }
    function iso(ms) { return new Date(ms).toISOString(); }
    function since(t) { return iso(Math.max(0, Date.parse(t) - 120000)); }   // 2-minute overlap; duplicates are removed by id
    function q(table, cols) { return sb.from(table).select(cols); }
    async function prime() {
      try {
        var r = await Promise.all([q("results", "id,created_at").order("created_at", { ascending: false }).limit(200), q("incidents", "id,created_at").order("created_at", { ascending: false }).limit(200)]);
        if (r[0].error || r[1].error) return false;
        (r[0].data || []).forEach(function (x) { seenR[x.id] = 1; if (x.created_at > lastR) lastR = x.created_at; });
        (r[1].data || []).forEach(function (x) { seenI[x.id] = 1; if (x.created_at > lastI) lastI = x.created_at; });
        return true;
      } catch (e) { return false; }
    }
    function remind(list) {
      var st = {}; try { st = JSON.parse(sessionStorage.getItem("inc_remind") || "{}"); } catch (e) {}
      var now = Date.now(), due = list.filter(function (x) { return !st[x.id] || now - st[x.id] >= REMIND; });
      if (!due.length || (popup && document.body.contains(popup))) return;
      due.forEach(function (x) { st[x.id] = now; }); try { sessionStorage.setItem("inc_remind", JSON.stringify(st)); } catch (e) {}
      beep(3);
      var body = h("div", {}, [h("p", { text: due.length + (due.length === 1 ? " incident is" : " incidents are") + " still waiting for review:" })]);
      due.slice(0, 10).forEach(function (x) {
        var mins = Math.max(5, Math.round((now - Date.parse(x.created_at)) / 60000));
        body.appendChild(h("p", { style: "margin:10px 0" }, [h("span", { "class": "pill u-" + x.urgency, text: cap(x.urgency) }), " ", h("b", { text: x.type }), " ", h("a", { href: "/admin/incidents?id=" + x.id, text: "Open" }), h("br"), h("small", { text: x.lga + " / " + x.ward + " / " + x.pu + " \u00b7 " + x.agent_name + " \u00b7 waiting " + mins + " min", style: "color:var(--mut)" })]));
      });
      if (due.length > 10) body.appendChild(h("p", { "class": "sub", text: "and " + (due.length - 10) + " more. See the Incidents page." }));
      body.appendChild(h("p", { "class": "sub", text: "You will be reminded again every 5 minutes until the incident is reviewed or resolved." }));
      popup = body; modal("Incident reminder", body);
    }
    async function check() {
      if (busy || !sb) return; busy = true;
      try {
        var cols = "id,type,urgency,agent_name,lga,ward,pu,created_at";
        var r = await Promise.all([
          q("results", "id,agent_name,lga,ward,pu,created_at").gt("created_at", since(lastR)).order("created_at", { ascending: true }).limit(100),
          q("incidents", cols).gt("created_at", since(lastI)).order("created_at", { ascending: true }).limit(100),
          q("incidents", cols).eq("status", "new").lt("created_at", iso(Date.now() - REMIND)).order("created_at", { ascending: true }).limit(50)]);
        var nr = (r[0].data || []).filter(function (x) { return !seenR[x.id]; }), ni = (r[1].data || []).filter(function (x) { return !seenI[x.id]; });
        nr.forEach(function (x) { seenR[x.id] = 1; if (x.created_at > lastR) lastR = x.created_at; });
        ni.forEach(function (x) { seenI[x.id] = 1; if (x.created_at > lastI) lastI = x.created_at; });
        if (nr.length) { beep(1); toast(nr.length === 1 ? "Result received: " + nr[0].pu + ", " + nr[0].ward : nr.length + " new results received"); }
        if (ni.length) {
          var n = 3, top = ni[0]; ni.forEach(function (x) { if ((BEEPS[x.urgency] || 3) > n) { n = BEEPS[x.urgency]; top = x; } });
          beep(n); toast(ni.length === 1 ? "New " + top.urgency + " incident: " + top.type : ni.length + " new incidents (highest: " + top.urgency + ")", top.urgency);
        }
        remind(r[2].data || []);
      } catch (e) { if (window.console) console.error("alerts check failed:", e && e.message); } finally { busy = false; }
    }
    async function start() {
      if (started || !sb) return; started = true;
      var lo = document.querySelector(".top-in .out");
      btn = h("button", { "class": "out", type: "button", style: "margin-right:8px" });
      if (lo) lo.parentNode.insertBefore(btn, lo); else document.body.appendChild(btn);
      btn.onclick = function () {
        var c = audio();
        if (muted()) { setMuted(false); unlock(); setTimeout(function () { beep(1); paint(); }, 80); }
        else if (!c || c.state !== "running") { unlock(); setTimeout(function () { beep(1); paint(); }, 80); }
        else setMuted(true);
      };
      audio(); paint();
      document.addEventListener("pointerdown", unlock, true); document.addEventListener("keydown", unlock, true);
      for (var i = 0; i < 5; i++) { if (await prime()) break; await new Promise(function (r) { setTimeout(r, 3000); }); }
      setInterval(check, POLL);
      document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
      try { sb.channel("admin-alerts").on("postgres_changes", { event: "INSERT", schema: "public", table: "results" }, check).on("postgres_changes", { event: "INSERT", schema: "public", table: "incidents" }, check).subscribe(); } catch (e) {}
      check();
    }
    return { start: start, check: check, beep: beep, _seen: function () { return { r: seenR, i: seenI }; } };
  })();
  window.App = { C: C, sb: sb, ok: ok, LGAS: LGAS, URG: URG, STAT: STAT, $: $, h: h, fmt: fmt, cap: cap, msg: msg, toast: toast, modal: modal, notConfigured: notConfigured, opts: opts, genPasscode: genPasscode, navbar: navbar, logout: logout, setOk: setOk, guardAgent: guardAgent, guardAdmin: guardAdmin, uploadPhoto: uploadPhoto, uploadEvidence: uploadEvidence, signedMap: signedMap, alerts: Alerts, incCard: incCard, fetchAll: fetchAll, unitCascade: unitCascade, blockIfUnassigned: blockIfUnassigned };
})();
