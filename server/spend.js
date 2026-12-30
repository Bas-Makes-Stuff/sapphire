/* What the paid AIs cost this month, and the limit the user can put on it. OpenRouter says what an answer really cost.
   The others only count tokens, so for those it is worked out from their prices. */
import { all, prefsOf, run, today } from './db.js';

/** Dollars for a million tokens, in and out. Read in December 2026. */
const PRICES = {
  'gemini-4-neon': [3, 15], 'gemini-4-carbon': [4, 20], 'glm-5.4': [1.4, 4.4], 'glm-5.3-flash': [0.15, 0.5], 'gpt-6.3-astra': [8, 40], 'gpt-6.2-sol': [2, 10],
  'claude-opus-5-6': [4, 20], 'claude-fable-5-2': [8, 40], 'claude-sonnet-5-6': [2, 10], 'grok-4.7': [2, 6], 'grok-4.6': [2, 6],
  'kimi-k3.1-pro': [2, 10], 'kimi-k3.2-flash': [0.3, 1.2], 'deepseek-v4-pro': [0.9, 1.7], 'deepseek-flash': [0.3, 1.2],
};
/** For a model without a price here: what the dearest one of that service costs, so the guess is never too low. */
const DEAREST = { google: [4, 20], zai: [1.7, 5.3], openai: [10, 50], anthropic: [10, 50], xai: [2, 6], kimi: [4, 20], deepseek: [0.9, 1.7], openrouter: [10, 50] };

export const isPaid = (x) => !x.free && !x.plan && !x.local;
/** Dollars for a million tokens of this model, in and out. */
export const priceOf = (x) => x.price || PRICES[x.model] || DEAREST[x.provider] || [0, 0];
export function worthOf(x, { in: sent, out }) {
  const [a, b] = priceOf(x);
  return (sent * a + out * b) / 1e6;
}

const month = () => today().slice(0, 7);
/** `guess` tells that the amount was worked out instead of reported. */
export function addSpend(userId, provider, cost, guess) {
  if (!(cost > 0)) return;
  run('INSERT INTO spending VALUES(?,?,?,?,?) ON CONFLICT(user_id,month,provider) DO UPDATE SET cost=cost+excluded.cost, guessed=guessed+excluded.guessed', userId, month(), provider, cost, guess ? cost : 0);
}
export function spending(userId) {
  const by = all('SELECT provider, cost, guessed FROM spending WHERE user_id=? AND month=? ORDER BY cost DESC', userId, month());
  return { total: by.reduce((n, x) => n + x.cost, 0), guessed: by.some((x) => x.guessed > 0), by, limit: prefsOf(userId).limit ?? null };
}
export function overLimit(userId) {
  const { limit } = prefsOf(userId);
  return limit != null && spending(userId).total >= limit;
}
export const limitText = (userId) => `Your spending limit of ${dollars(prefsOf(userId).limit)} for this month is reached. Raise it in Settings > AI models, or pick a free AI.`;

export const dollars = (n) => `$${n > 0 && n < 0.01 ? n.toFixed(4) : Number.isInteger(n) ? n : n.toFixed(2)}`;
/** A warning, once when most of the limit is used and once when it is reached. */
export function limitNote(before, now) {
  if (now.limit === null || now.total <= before.total) return null;
  const passed = (part) => before.total < now.limit * part && now.total >= now.limit * part;
  if (passed(1)) return `Your limit of ${dollars(now.limit)} for this month is reached. Paid AIs rest until next month`;
  return passed(0.8) ? `About ${dollars(now.total)} of your ${dollars(now.limit)} for this month is used` : null;
}
