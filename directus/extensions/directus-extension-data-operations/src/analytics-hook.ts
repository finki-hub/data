import { defineHook } from '@directus/extensions-sdk';

import { shutdownAnalytics } from './analytics.js';

// Flushes the queued analytics events when Directus stops, for at most two
// seconds (shutdownAnalytics); events are sent as they are captured, so
// this only catches the last ones.
export default defineHook(({ action }) => {
  action('server.stop', async () => {
    await shutdownAnalytics();
  });
});
