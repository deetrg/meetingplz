#!/usr/bin/env bash
# MeetingPlz daily crash check: D1 client_errors (web, ext, desktop, ios, server, cron), local Mac DiagnosticReports,
# App Store Connect (TestFlight crash feedback + build 16+ diagnostics) and site/API/cron health. Read-only.
# Usage: scripts/crash-check.sh [days=7]
set -u
DAYS="${1:-7}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
W="${WRANGLER:-$HOME/.aside/cn-tools/node_modules/.bin/wrangler}"
SITE="${SITE:-https://meetingplz.nonolingo.com}"
SINCE="$(date -u -v-"$((DAYS-1))"d +%F 2>/dev/null || date -u -d "-$((DAYS-1)) days" +%F)"
echo "MeetingPlz crash check $(date '+%F %H:%M %Z')  window: last $DAYS days (UTC day >= $SINCE)"
echo
echo "== Health"
for p in / /app /chrome; do printf '  %-14s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' "$SITE$p")"; done
printf '  %-14s %s (401 = worker up)\n' "/api/me" "$(curl -s -o /dev/null -w '%{http_code}' "$SITE/api/me")"
echo
echo "== D1 client_errors by client/kind"
cd "$ROOT/server"
"$W" d1 execute meetingplz-db --remote --json --command \
  "SELECT client, kind, SUM(count) AS n, COUNT(*) AS distinct_errors FROM client_errors WHERE day >= '$SINCE' GROUP BY client, kind ORDER BY n DESC" 2>/dev/null \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const r=JSON.parse(s)[0].results;if(!r.length)console.log("  0 errors");for(const x of r)console.log(`  ${x.client.padEnd(8)} ${x.kind.padEnd(19)} ${String(x.n).padStart(5)} reports, ${x.distinct_errors} distinct`)}catch(e){console.log("  D1 read failed")}})'
echo
echo "== D1 top 10 errors (excluding kind=test)"
"$W" d1 execute meetingplz-db --remote --json --command \
  "SELECT day, client, kind, version, count, substr(message,1,90) AS message, substr(source,1,60) AS source FROM client_errors WHERE day >= '$SINCE' AND kind != 'test' ORDER BY count DESC, last_at DESC LIMIT 10" 2>/dev/null \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const r=JSON.parse(s)[0].results;if(!r.length)console.log("  none");for(const x of r)console.log(`  ${x.day} ${x.client}/${x.kind} v${x.version||"?"} x${x.count}  ${x.message}  @ ${x.source}`)}catch(e){console.log("  D1 read failed")}})'
echo
echo "== Mac DiagnosticReports (MeetingPlz, last $DAYS days)"
N=$(find "$HOME/Library/Logs/DiagnosticReports" /Library/Logs/DiagnosticReports -maxdepth 2 -iname '*meetingplz*' -mtime -"$DAYS" 2>/dev/null | wc -l | tr -d ' ')
echo "  $N report(s)"; find "$HOME/Library/Logs/DiagnosticReports" /Library/Logs/DiagnosticReports -maxdepth 2 -iname '*meetingplz*' -mtime -"$DAYS" 2>/dev/null | head -5 | sed 's/^/  /'
echo
echo "== App Store Connect (iOS)"
if [ -f "$HOME/.appstoreconnect/private_keys/AuthKey_3SRX7UKS6U.p8" ]; then
  node --input-type=module -e '
import {api} from "'"$ROOT"'/ios/tools/asc.mjs";
const a=(await api("GET","/v1/apps?filter[bundleId]=com.dai.meetingplz")).json.data[0];
const v=(await api("GET",`/v1/apps/${a.id}/appStoreVersions?limit=3`)).json.data||[];
console.log("  versions:",v.map(x=>x.attributes.versionString+" "+x.attributes.appStoreState).join(", "));
const c=await api("GET",`/v1/apps/${a.id}/betaFeedbackCrashSubmissions?limit=200`);
console.log("  TestFlight crash feedback:",c.status===200?c.json.data.length:"n/a ("+c.status+")");
const b=(await api("GET",`/v1/builds?filter[app]=${a.id}&limit=3&sort=-uploadedDate`)).json.data||[];
for(const x of b){const d=await api("GET",`/v1/builds/${x.id}/diagnosticSignatures?limit=50`);console.log(`  build ${x.attributes.version} diagnostic signatures:`,d.status===200?d.json.data.length:"n/a ("+d.status+")")}
' 2>&1 | sed 's/^\(  \)*/  /'
else echo "  no ASC key"; fi
echo
echo "(cron worker failures land in D1 as client=cron)"
