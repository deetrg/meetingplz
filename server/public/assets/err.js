/* MeetingPlz crash reporting (self-hosted, anonymous): uncaught errors and unhandled promise rejections go to our own
 * /api/client-error. No cookies, no user id. Max 5 reports per page load, duplicates skipped. */
(function () {
  'use strict';
  var sent = 0, seen = {};
  function report(kind, message, source, stack) {
    try {
      message = String(message || '').slice(0, 300);
      if (!message || sent >= 5 || seen[kind + message]) return;
      seen[kind + message] = 1; sent++;
      var body = JSON.stringify({ client: 'web', kind: kind, message: message, source: String(source || location.pathname).split(/[?#]/)[0], stack: String(stack || '').slice(0, 2000), version: 'web', platform: String(navigator.platform || '').slice(0, 60) });
      if (navigator.sendBeacon && navigator.sendBeacon('/api/client-error', new Blob([body], { type: 'text/plain' }))) return;
      fetch('/api/client-error', { method: 'POST', body: body, keepalive: true, headers: { 'content-type': 'text/plain' } }).catch(function () {});
    } catch (e) {}
  }
  window.addEventListener('error', function (e) {
    if (!e || (!e.message && !e.error)) return; // resource load errors (img/script 404) have no message
    report('error', e.message || (e.error && e.error.message), (e.filename || '') + (e.lineno ? ':' + e.lineno + ':' + (e.colno || 0) : ''), e.error && e.error.stack);
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    report('unhandledrejection', (r && (r.message || r.name)) || String(r), location.pathname, r && r.stack);
  });
  window.MPReportError = report;
})();
