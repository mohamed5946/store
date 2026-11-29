/* Souqna diagnostics log — standalone module, no Firebase.
 * Ring buffer in memory (cap 200) + persisted copy in localStorage
 * (key souqna-diagnostics-v1, cap 50 most recent). Every entry is
 * mirrored to the console. Opened from #diagnosticsLink into
 * #diagnosticsPanel (closed by #diagnosticsOverlay or the panel's
 * own close button). Nothing here sends data anywhere. */
(function () {
  'use strict';

  var STORAGE_KEY = 'souqna-diagnostics-v1';
  var MEMORY_CAP = 200;
  var STORAGE_CAP = 50;

  var buffer = [];

  function loadPersisted() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var list = JSON.parse(raw);
      if (Array.isArray(list)) buffer = list.slice(-MEMORY_CAP);
    } catch (_) { /* corrupted or unavailable storage: start empty */ }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(buffer.slice(-STORAGE_CAP)));
    } catch (_) { /* quota or unavailable storage: memory copy survives */ }
  }

  function log(level, event, details) {
    var entry = {
      t: new Date().toISOString(),
      level: level || 'info',
      event: String(event || ''),
      details: details === undefined ? null : details,
    };
    buffer.push(entry);
    if (buffer.length > MEMORY_CAP) buffer.splice(0, buffer.length - MEMORY_CAP);
    persist();
    try {
      var msg = '[Souqna] ' + entry.level + ' ' + entry.event;
      if (entry.level === 'error' && typeof console.error === 'function') console.error(msg, entry.details || '');
      else if (entry.level === 'warn' && typeof console.warn === 'function') console.warn(msg, entry.details || '');
      else if (typeof console.log === 'function') console.log(msg, entry.details || '');
    } catch (_) {}
    return entry;
  }

  function getLog() {
    return buffer.slice();
  }

  function clear() {
    buffer = [];
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
  }

  function download() {
    try {
      var blob = new Blob([JSON.stringify(buffer, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'souqna-diagnostics.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    } catch (_) { /* download unavailable: the panel still shows the log */ }
  }

  function renderPanel() {
    var panel = document.getElementById('diagnosticsPanel');
    if (!panel) return;
    var body = panel.querySelector('[data-diagnostics-body]') || panel;
    var lines = buffer.map(function (e) {
      var detail = '';
      try { detail = e.details == null ? '' : ' ' + JSON.stringify(e.details); } catch (_) {}
      return e.t + ' [' + e.level + '] ' + e.event + detail;
    });
    body.textContent = lines.length ? lines.join('\n') : 'لا توجد أحداث مسجلة بعد.';
  }

  function openPanel() {
    renderPanel();
    var panel = document.getElementById('diagnosticsPanel');
    var overlay = document.getElementById('diagnosticsOverlay');
    if (panel) { panel.hidden = false; panel.classList.add('open'); }
    if (overlay) { overlay.hidden = false; overlay.classList.add('show'); }
  }

  function closePanel() {
    var panel = document.getElementById('diagnosticsPanel');
    var overlay = document.getElementById('diagnosticsOverlay');
    if (panel) { panel.hidden = true; panel.classList.remove('open'); }
    if (overlay) { overlay.hidden = true; overlay.classList.remove('show'); }
  }

  function bindPanel() {
    var link = document.getElementById('diagnosticsLink');
    if (link) link.addEventListener('click', function (e) { e.preventDefault(); openPanel(); });
    var overlay = document.getElementById('diagnosticsOverlay');
    if (overlay) overlay.addEventListener('click', closePanel);
    var panel = document.getElementById('diagnosticsPanel');
    if (panel) {
      panel.querySelectorAll('[data-diagnostics-close]').forEach(function (b) {
        b.addEventListener('click', closePanel);
      });
      panel.querySelectorAll('[data-diagnostics-download]').forEach(function (b) {
        b.addEventListener('click', download);
      });
      panel.querySelectorAll('[data-diagnostics-clear]').forEach(function (b) {
        b.addEventListener('click', function () { clear(); renderPanel(); });
      });
    }
    if (!link) log('warn', 'diagnostics_link_missing', { hint: 'no #diagnosticsLink in this shell; use window.SouqnaDiagnostics.getLog()' });
  }

  loadPersisted();

  window.SouqnaDiagnostics = {
    log: log,
    getLog: getLog,
    clear: clear,
    download: download,
    open: openPanel,
    close: closePanel,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindPanel);
  } else {
    bindPanel();
  }

  log('info', 'diagnostics_ready', { persisted: buffer.length });
})();
