import { runCron } from '../src/notify.js';
import { recordError } from '../src/errors.js';

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCron(env, event.scheduledTime || Date.now()).catch(async (e) => {
      console.log('cron error', String(e && e.stack));
      await recordError(env, { client: 'cron', kind: 'exception', message: String((e && e.message) || e), source: 'scheduled', stack: String((e && e.stack) || '') });
      throw e;
    }));
  },
  // GET / for a quick health check (no data returned)
  async fetch() {
    return new Response('meetingplz-cron ok', { status: 200 });
  },
};
