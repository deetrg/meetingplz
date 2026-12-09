/* MeetingPlz crash reporting (self-hosted, anonymous): uncaught errors and unhandled rejections in the service worker,
 * popup and reminder page go to <api>/api/client-error. No token, no user id. Max 5 reports per context, duplicates skipped. */
(function (g) {
  var API = 'https://meetingplz.pages.dev';
  var sent = 0, seen = {};
  function version() { try { return g.chrome.runtime.getManifest().version; } catch (e) { return ''; } }
  function report(kind, r, source) {
    try {
      var message = String((r && (r.message || r.name)) || r || '').slice(0, 300);
      if (!message || sent >= 5 || seen[kind + message]) return;
      seen[kind + message] = 1; sent++;
      var body = JSON.stringify({ client: 'ext', kind: kind, message: message, source: String(source || (g.location && g.location.pathname) || '').split(/[?#]/)[0], stack: String((r && r.stack) || '').slice(0, 2000), version: version(), platform: String((g.navigator && g.navigator.platform) || '').slice(0, 60) });
      g.fetch(API + '/api/client-error', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: body }).catch(function () {});
    } catch (e) {}
  }
  if (g.addEventListener) {
    g.addEventListener('error', function (e) {
      if (!e || (!e.message && !e.error)) return;
      report('error', e.error || e.message, (e.filename || '') + (e.lineno ? ':' + e.lineno + ':' + (e.colno || 0) : ''));
    });
    g.addEventListener('unhandledrejection', function (e) { report('unhandledrejection', e && e.reason); });
  }
  g.MPZReportError = report;
})(typeof self !== 'undefined' ? self : globalThis);
