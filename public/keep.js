/* Saves what an app from Build keeps. One save at a time for each app, and always the newest. */
import { call, toast } from './ui.js';

const jobs = new Map(); // chat -> { next, busy, told }

export function keepData(id, data) {
  if (!jobs.has(id)) jobs.set(id, {});
  const job = jobs.get(id);
  job.next = data;
  job.busy ??= (async () => {
    while (job.next) {
      const now = job.next;
      job.next = null;
      try { await call('PUT', `apps/${id}/data`, { data: now }); } catch (e) { if (!job.told && e.status !== 404) { job.told = true; toast(e.message, 6000); } }
    }
    job.busy = null;
  })();
}
/** Resolves when everything the app kept so far is saved. */
export const saved = (id) => Promise.resolve(jobs.get(id)?.busy);
