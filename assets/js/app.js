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
  function navbar(kind, active) {
    var L = kind === "agent" ? [["profile", "/agent/profile", "Profile"], ["report", "/agent/report", "Report incident"], ["result", "/agent/result", "Submit result"]]
      : kind === "admin" ? [["dashboard", "/admin/dashboard", "Dashboard"], ["agents", "/admin/agents", "Manage agents"], ["results", "/admin/results", "Results received"], ["incidents", "/admin/incidents", "Incidents"]] : [];
    var top = h("header", { "class": "top" }, [h("div", { "class": "top-in" }, [h("a", { "class": "brand", href: "/", text: "Polling Agent System" }), h("span", { "class": "sp" })])]);
    if (kind !== "public") top.firstChild.appendChild(h("button", { "class": "out", type: "button", text: "Log out", onclick: logout }));
    else { top.firstChild.appendChild(h("a", { "class": "out", href: "/login", text: "Log in", style: "text-decoration:none" })); }
    if (L.length) { var t = h("nav", { "class": "tabs", "aria-label": "Sections" }); L.forEach(function (l) { var a = h("a", { href: l[1], text: l[2] }); if (l[0] === active) a.setAttribute("aria-current", "page"); t.appendChild(a); }); top.appendChild(t); }
    var n = $("#nav"); n.innerHTML = ""; n.appendChild(top);
  }
  function logout() { (sb ? sb.auth.signOut() : Promise.resolve()).then(function () { try { sessionStorage.clear(); } catch (e) {} location.href = "/login"; }); }
  function setOk(uid) { try { sessionStorage.setItem("pc_ok", uid); } catch (e) {} }
  function getOk() { try { return sessionStorage.getItem("pc_ok"); } catch (e) { return null; } }
  async function guardAgent() {
    if (!sb) { notConfigured(); throw 0; }
    var s = (await sb.auth.getSession()).data.session;
    if (!s || getOk() !== s.user.id) { location.replace("/login"); throw 0; }
    var r = await sb.from("agents").select("*").eq("id", s.user.id).maybeSingle();
    if (!r.data) { await sb.auth.signOut(); try { sessionStorage.clear(); } catch (e) {} location.replace("/login?removed=1"); throw 0; }
    return { user: s.user, agent: r.data };
  }
  async function guardAdmin() {
    if (!sb) { notConfigured(); throw 0; }
    var s = (await sb.auth.getSession()).data.session;
    if (!s) { location.replace("/login?admin=1"); throw 0; }
    var r = await sb.from("admins").select("user_id").eq("user_id", s.user.id).maybeSingle();
    if (!r.data) { location.replace("/login?admin=1&denied=1"); throw 0; }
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
  window.App = { C: C, sb: sb, ok: ok, LGAS: LGAS, URG: URG, STAT: STAT, $: $, h: h, fmt: fmt, cap: cap, msg: msg, toast: toast, modal: modal, notConfigured: notConfigured, opts: opts, genPasscode: genPasscode, navbar: navbar, logout: logout, setOk: setOk, guardAgent: guardAgent, guardAdmin: guardAdmin, uploadPhoto: uploadPhoto, uploadEvidence: uploadEvidence, signedMap: signedMap, incCard: incCard };
})();
