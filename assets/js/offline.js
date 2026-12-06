// Offline outbox for agents: incidents and result sheets are saved on the phone first,
// then sent when there is a connection. Every item has its own UUID (also the database row id),
// so a retry can never create a duplicate.
(function () {
  "use strict";
  var App = window.App; if (!App || !App.sb) return;
  var sb = App.sb, h = App.h, DBN = "pas-outbox", STORE = "items";
  var ctxUid = null, offlineMode = false, netBad = false, chip = null, current = null, waiting = null;

  // ---- phone storage (IndexedDB) ----
  function open() { return new Promise(function (res, rej) { var r = indexedDB.open(DBN, 1); r.onupgradeneeded = function () { r.result.createObjectStore(STORE, { keyPath: "id" }); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function run(mode, fn) {
    return open().then(function (db) { return new Promise(function (res, rej) {
      var t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
      t.oncomplete = function () { db.close(); res(req && req.result); };
      t.onerror = t.onabort = function () { db.close(); rej(t.error || new Error("Storage failed")); };
    }); });
  }
  function put(it) { return run("readwrite", function (s) { return s.put(it); }); }
  function del(id) { return run("readwrite", function (s) { return s["delete"](id); }); }
  function list(uid) { uid = uid || ctxUid; return run("readonly", function (s) { return s.getAll(); }).then(function (a) { return (a || []).filter(function (x) { return x.uid === uid; }).sort(function (x, y) { return x.createdAt < y.createdAt ? -1 : 1; }); }); }
  function count(uid) { return list(uid).then(function (a) { return a.length; }); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var x = Array.prototype.map.call(b, function (v) { return ("0" + v.toString(16)).slice(-2); }).join("");
    return x.slice(0, 8) + "-" + x.slice(8, 12) + "-" + x.slice(12, 16) + "-" + x.slice(16, 20) + "-" + x.slice(20);
  }

  // ---- saving ----
  async function enqueue(kind, row, file, uid) {
    uid = uid || ctxUid;
    var meta = file ? App.checkEvidence(file) : null, id = uuid(), now = new Date().toISOString();
    var it = { id: id, uid: uid, kind: kind, row: Object.assign({}, row, { id: id, client_created_at: now }), file: file || null, fileKind: meta ? meta.kind : null, ext: meta ? meta.ext : null, createdAt: now, status: "pending", attempts: 0, error: "" };
    try { await put(it); }
    catch (e) { throw new Error(/quota/i.test(String(e && (e.name || e.message))) ? "This phone is out of storage. Free some space and try again." : "Could not save on this phone: " + (e && e.message)); }
    paint(); return it;
  }

  // ---- sending ----
  function classify(err) {
    var m = String((err && (err.message || err)) || ""), s = Number(err && (err.status || err.statusCode) || 0), c = err && err.code;
    if (c === "23505" || s === 409 || /already exists|duplicate/i.test(m)) return "duplicate";
    if (s === 401 || /jwt|invalid token|not authenticated/i.test(m)) return "auth";
    if (/failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|aborted|offline|err_internet/i.test(m)) return "network";
    if (s >= 500 || s === 408 || s === 429 || (!s && !c)) return "transient";
    return "permanent";
  }
  async function fail(it, msg) { it.status = "failed"; it.error = msg; await put(it); return "failed"; }
  async function ownsResult(it) { var r = await sb.from("results").select("id").eq("id", it.id).maybeSingle(); if (r.error) throw r.error; return !!r.data; }
  async function send(it) {
    try {
      if (it.file && !it.uploaded) {
        var path = it.uid + "/" + it.id + "-" + it.kind + "." + it.ext;
        var up = await sb.storage.from("evidence").upload(path, it.file, { contentType: it.file.type, upsert: false });
        if (up.error && classify(up.error) !== "duplicate") throw up.error;
        it.row[it.fileKind === "video" ? "video_path" : "photo_path"] = path; it.uploaded = true; await put(it);
      }
      var ins = await sb.from(it.kind === "incident" ? "incidents" : "results").insert(it.row);
      if (ins.error) {
        if (classify(ins.error) !== "duplicate") throw ins.error;
        if (it.kind === "result" && !(await ownsResult(it))) return fail(it, "A result is already on record for your polling unit. Ask an administrator, or use a correction request.");
      }
      await del(it.id); return "sent";
    } catch (err) {
      var k = classify(err), msg = (err && err.message) || "Could not send";
      if (k === "auth") { var rf = null; try { rf = await sb.auth.refreshSession(); } catch (e) {} it.error = "Log in again to send this."; it.attempts++; await put(it); return rf && rf.data && rf.data.session ? "retry" : "login"; }
      if (k === "network") { netBad = true; it.attempts++; it.error = "Waiting for a connection"; await put(it); return "stop"; }
      if (k === "transient") { it.attempts++; it.error = msg; await put(it); return "stop"; }
      return fail(it, msg);
    }
  }
  async function doSync() {
    var res = { sent: 0, failed: 0, pending: 0, login: false };
    var s = null; try { s = (await sb.auth.getSession()).data.session; } catch (e) {}
    if (!s || s.user.id !== ctxUid) { var l0 = await list(); res.pending = l0.filter(function (x) { return x.status !== "failed"; }).length; res.failed = l0.length - res.pending; res.login = !!(res.pending && !offlineMode && !netBad); return res; }
    var items = await list(); netBad = false;
    for (var i = 0; i < items.length; i++) {
      var it = items[i]; if (it.status === "failed") continue;
      var r = await send(it); if (r === "retry") r = await send(it);
      if (r === "sent") res.sent++; else if (r === "login") { res.login = true; break; } else if (r === "stop") break;
    }
    var rest = await list(); res.pending = rest.filter(function (x) { return x.status !== "failed"; }).length; res.failed = rest.length - res.pending;
    if (res.sent) offlineMode = false;
    return res;
  }
  function withLock(fn) {
    if (navigator.locks && navigator.locks.request) return navigator.locks.request("pas-sync", { ifAvailable: true }, function (lk) { return lk ? fn() : { sent: 0, failed: 0, pending: -1, busy: true }; });
    return fn();
  }
  function once() { return withLock(doSync).then(function (r) { paint(); return r; }, function (e) { paint(); return { sent: 0, failed: 0, pending: -1, error: e }; }); }
  function sync() {
    if (!current) { current = once(); current.then(function () { current = null; }); return current; }
    if (!waiting) { waiting = current.then(function () { waiting = null; return sync(); }); }
    return waiting;
  }

  // ---- screen ----
  function isOnline() { return !offlineMode && !netBad && navigator.onLine !== false; }
  async function paint() {
    if (!chip) return;
    var n = 0, f = 0; try { var a = await list(); f = a.filter(function (x) { return x.status === "failed"; }).length; n = a.length - f; } catch (e) {}
    chip.textContent = (isOnline() ? "Online" : "Offline") + (n ? " \u00b7 " + n + " waiting" : "") + (f ? " \u00b7 " + f + " need attention" : "");
    var bar = document.getElementById("offbar");
    if (bar && !offlineMode) bar.remove();
  }
  function summary(it) { var r = it.row; return it.kind === "incident" ? "Incident: " + r.type + " (" + r.urgency + ")" : "Result sheet: PDP " + r.pdp + ", APC " + r.apc + ", ADC " + r.adc + ", Others " + r.others + ", Rejected " + r.rejected; }
  async function showQueue() {
    var box = h("div", {}), a = await list();
    if (!a.length) box.appendChild(h("p", { "class": "empty", text: "Nothing is waiting. Everything has been sent." }));
    a.forEach(function (it) {
      var st = it.status === "failed" ? "Could not be sent: " + it.error : (it.error || "Waiting to send");
      var row = h("div", { "class": "ag" }, [h("b", { text: summary(it) }), h("p", { "class": "sub", text: "Saved " + App.fmt(it.createdAt) + (it.file ? " \u00b7 with " + it.fileKind : "") }), h("p", { text: st })]);
      var b = [];
      if (it.status === "failed") b.push(h("button", { "class": "btn sm", type: "button", text: "Try again", onclick: async function () { it.status = "pending"; it.error = ""; await put(it); close(); sync().then(function () { showQueue(); }); } }));
      b.push(h("button", { "class": "btn red sm", type: "button", text: "Discard", onclick: async function () { if (!confirm("Discard this? It will NOT be sent.")) return; await del(it.id); close(); paint(); showQueue(); } }));
      row.appendChild(h("div", { "class": "btns" }, b)); box.appendChild(row);
    });
    box.appendChild(h("button", { "class": "btn alt block", type: "button", text: "Send now", onclick: function () { sync().then(function () { close(); showQueue(); }); } }));
    var close = App.modal("Saved on this phone", box);
  }
  function start(ctx) {
    if (ctxUid) return; ctxUid = ctx.user.id; offlineMode = !!ctx.offline;
    var lo = document.querySelector(".top-in .out");
    chip = h("button", { "class": "out", type: "button", style: "margin-right:8px", onclick: showQueue });
    if (lo) lo.parentNode.insertBefore(chip, lo); else document.body.appendChild(chip);
    if (offlineMode) { var m = document.getElementById("main"); if (m) m.insertBefore(h("div", { "class": "msg warn", id: "offbar", text: "You are offline. You can still report incidents and submit your result. They are saved on this phone and sent automatically when you are back online." }), m.children[1] || null); }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    window.addEventListener("online", function () { netBad = false; sync(); });
    window.addEventListener("offline", function () { paint(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) sync(); });
    setInterval(sync, 20000);
    paint(); sync();
  }
  window.Offline = { start: start, enqueue: enqueue, sync: sync, count: count, list: list, showQueue: showQueue, _classify: classify };
})();
