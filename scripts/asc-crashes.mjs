// iOS crash signals from App Store Connect (read-only): version state, TestFlight crash feedback, diagnostic signatures of the latest builds.
process.argv[1] = process.argv[1] || 'asc-crashes.mjs';
const { api } = await import('../ios/tools/asc.mjs');
const a = (await api('GET', '/v1/apps?filter[bundleId]=com.dai.meetingplz')).json.data[0];
const v = (await api('GET', `/v1/apps/${a.id}/appStoreVersions?limit=3`)).json.data || [];
console.log('  versions:', v.map((x) => x.attributes.versionString + ' ' + x.attributes.appStoreState).join(', '));
const c = await api('GET', `/v1/apps/${a.id}/betaFeedbackCrashSubmissions?limit=200`);
console.log('  TestFlight crash feedback:', c.status === 200 ? c.json.data.length : `n/a (${c.status})`);
const b = (await api('GET', `/v1/builds?filter[app]=${a.id}&limit=3&sort=-uploadedDate`)).json.data || [];
for (const x of b) {
  const d = await api('GET', `/v1/builds/${x.id}/diagnosticSignatures?limit=50`);
  console.log(`  build ${x.attributes.version} diagnostic signatures:`, d.status === 200 ? d.json.data.length : `n/a (${d.status}, expired or none)`);
}
