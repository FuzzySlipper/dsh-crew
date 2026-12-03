// dsh-crew-updater's Settings page: DSH's version, how far it is behind
// upstream, and a button that runs dsh-crew's update.sh. Plain JavaScript
// against the host's React, wrapped for DSH's client module loader; the server
// half (src/index.ts) answers /dsh-crew-updater/status and /update.
window.__ModuleLoader__.load({ id: "dsh-crew-updater", factory: (require) => { var module = { exports: {} }; var exports = module.exports;
"use strict";
var React = require("react");
var h = React.createElement;
var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, useCallback = React.useCallback;

var ROUTE = "/dsh-crew-updater";
var LABEL = "Updates";

function ago(iso) {
  if (!iso) return "";
  var s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return Math.round(s / 60) + " min ago";
  if (s < 129600) return Math.round(s / 3600) + " h ago";
  return Math.round(s / 86400) + " days ago";
}

var box = { border: "1px solid color-mix(in srgb, currentColor 18%, transparent)", borderRadius: 10, padding: "14px 16px", marginBottom: 12 };
var muted = { opacity: 0.65, fontSize: "0.85em" };
var row = { display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap", margin: "4px 0" };
var button = function (primary, disabled) {
  return {
    font: "inherit", fontSize: "0.9em", padding: "6px 14px", borderRadius: 8, cursor: disabled ? "default" : "pointer",
    border: "1px solid color-mix(in srgb, currentColor 25%, transparent)", opacity: disabled ? 0.5 : 1,
    background: primary ? "#4d6bfe" : "transparent", color: primary ? "#fff" : "inherit",
  };
};

function Repo(props) {
  var r = props.repo;
  if (r.error) return h("div", { style: box }, h("strong", null, r.name), h("div", { style: { color: "#e5484d", marginTop: 6 } }, r.error));
  var behind = r.behind === null ? "no upstream branch" : r.behind === 0 ? "up to date" : r.behind + " commit" + (r.behind === 1 ? "" : "s") + " behind " + r.upstream;
  return h("div", { style: box },
    h("div", { style: row },
      h("strong", null, r.name),
      r.version ? h("span", null, r.version) : null,
      h("span", { style: { fontWeight: 600, color: r.behind ? "#d97706" : "#16a34a" } }, behind)),
    h("div", { style: row }, h("code", null, r.commit), h("span", null, r.subject), h("span", { style: muted }, ago(r.committedAt))),
    r.behind && r.upstreamVersion && r.upstreamVersion !== r.version ? h("div", { style: row }, h("span", { style: muted }, "Upstream is " + r.upstreamVersion + " (" + r.upstreamCommit + ")")) : null,
    r.ahead ? h("div", { style: row }, h("span", { style: muted }, r.ahead + " local commit" + (r.ahead === 1 ? "" : "s") + " not upstream; the update fast-forwards only and stops if it cannot.")) : null,
    r.dirty ? h("div", { style: row }, h("span", { style: muted }, "The checkout has uncommitted changes; they are kept.")) : null,
    h("div", { style: muted }, r.dir));
}

function Section() {
  var _s = useState(null), status = _s[0], setStatus = _s[1];
  var _e = useState(null), error = _e[0], setError = _e[1];
  var _b = useState(false), busy = _b[0], setBusy = _b[1];
  var _c = useState(false), confirming = _c[0], setConfirming = _c[1];
  var _r = useState(false), restarting = _r[0], setRestarting = _r[1];
  var sawRun = useRef(null);
  var logRef = useRef(null);

  var load = useCallback(function (refresh) {
    return fetch(ROUTE + "/status" + (refresh ? "?refresh=1" : ""), { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("status " + r.status); return r.json(); })
      .then(function (s) { setStatus(s); setError(null); setRestarting(false); return s; })
      .catch(function (e) { setError(String(e.message || e)); throw e; });
  }, []);

  useEffect(function () { load(false).catch(function () {}); }, [load]);

  var running = status && status.run.state === "running";
  // While a run is going (or DSH is restarting under it), poll; when a run this
  // page watched finishes well, reload so the new client loads.
  useEffect(function () {
    if (!running && !restarting) return undefined;
    var timer = setInterval(function () {
      load(false).then(function (s) {
        if (sawRun.current && s.run.unit === sawRun.current && s.run.state === "succeeded") {
          sawRun.current = null;
          setTimeout(function () { window.location.reload(); }, 2500);
        }
      }).catch(function () { setRestarting(true); });
    }, 3000);
    return function () { clearInterval(timer); };
  }, [running, restarting, load]);

  useEffect(function () { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [status && status.run.log]);

  function update() {
    setBusy(true); setConfirming(false);
    fetch(ROUTE + "/update", { method: "POST", credentials: "same-origin" })
      .then(function (r) { return r.json().then(function (b) { if (!r.ok) throw new Error(b.error || "status " + r.status); return b; }); })
      .then(function (b) { sawRun.current = b.unit; return load(false); })
      .catch(function (e) { setError(String(e.message || e)); })
      .then(function () { setBusy(false); });
  }

  if (!status) return h("div", { style: { padding: 4 } }, error ? h("div", { style: { color: "#e5484d" } }, "Could not read the update status: " + error) : "Checking…");

  var run = status.run;
  var behind = (status.dsh.behind || 0) + (status.crew.behind || 0);
  var runLine = {
    none: null,
    running: "Updating since " + ago(run.startedAt) + ". DSH restarts at the end; this page reloads by itself.",
    succeeded: "Last update finished " + ago(run.endedAt) + ".",
    failed: "Last update failed " + ago(run.endedAt) + " (exit " + run.exitCode + "). Nothing after the failing step ran; see the log.",
    interrupted: "Last update stopped without finishing (" + (run.unit || "unit") + " is gone). See the log.",
  }[run.state];

  return h("div", { style: { padding: 4, maxWidth: 820 } },
    h("p", { style: Object.assign({}, muted, { marginTop: 0 }) }, "Checked " + ago(status.checkedAt) + ". Updating pulls both repositories, rebuilds DSH, updates the web profile's plugins and dsh-crew's own plugins, and restarts dsh-web. Turns running in any session stop at the restart."),
    h(Repo, { repo: status.dsh }),
    h(Repo, { repo: status.crew }),
    h("div", { style: Object.assign({}, row, { margin: "12px 0" }) },
      confirming
        ? [h("span", { key: "q" }, "Restart DSH when the update finishes?"),
           h("button", { key: "y", style: button(true, busy), disabled: busy, onClick: update }, "Yes, update"),
           h("button", { key: "n", style: button(false, false), onClick: function () { setConfirming(false); } }, "Cancel")]
        : [h("button", { key: "u", style: button(true, busy || running), disabled: busy || running, onClick: function () { setConfirming(true); } }, running ? "Updating…" : behind ? "Update now" : "Update anyway"),
           h("button", { key: "c", style: button(false, busy || running), disabled: busy || running, onClick: function () { setBusy(true); load(true).catch(function () {}).then(function () { setBusy(false); }); } }, "Check again")]),
    restarting ? h("div", { style: row }, "DSH is restarting; waiting for it…") : null,
    error && !restarting ? h("div", { style: { color: "#e5484d", margin: "6px 0" } }, error) : null,
    runLine ? h("div", { style: row }, runLine) : null,
    run.log ? h("pre", { ref: logRef, style: { maxHeight: 320, overflow: "auto", fontSize: 12, lineHeight: 1.4, padding: 10, borderRadius: 8, background: "color-mix(in srgb, currentColor 6%, transparent)", whiteSpace: "pre-wrap" } }, run.log) : null);
}

exports.name = "dsh-crew-updater-client";
exports.inject = ["slots"];
exports.apply = function (ctx) {
  ctx.slots.inject("settings.section", function () {
    ctx.slots.register({ name: "settings.section", id: "dsh-crew-updater", order: 90, label: LABEL, inject: function () { return {}; } }, Section);
    return null;
  });
};
return module.exports; } });
