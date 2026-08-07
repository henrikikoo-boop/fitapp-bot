#!/usr/bin/env node

/**
 * Small staging-only webhook load generator for Sprint 0.
 *
 * Usage:
 *   node scripts/load-webhooks.mjs https://staging.example/webhooks/telegram SECRET 500 60
 *
 * The last two arguments are messages/minute and duration in seconds. Run it
 * once per target (500, 1000 and 3000) and capture p50/p95/p99 from the
 * receiver's metrics endpoint. Never point this at production.
 */

const [url, secret, rateArg = '500', durationArg = '60'] = process.argv.slice(2);
if (!url || !secret) {
  console.error('usage: node scripts/load-webhooks.mjs <webhook-url> <telegram-secret> [messages-per-minute] [duration-seconds]');
  process.exit(2);
}

const messagesPerMinute = Number(rateArg);
const durationSeconds = Number(durationArg);
if (!Number.isFinite(messagesPerMinute) || messagesPerMinute <= 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
  throw new Error('messages-per-minute and duration-seconds must be positive numbers');
}

const intervalMs = 60_000 / messagesPerMinute;
const endAt = Date.now() + durationSeconds * 1_000;
let updateId = Date.now();
let sent = 0;
let accepted = 0;
let failed = 0;
const latencies = [];

while (Date.now() < endAt) {
  const started = performance.now();
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-telegram-bot-api-secret-token': secret,
    },
    body: JSON.stringify({
      update_id: updateId++,
      message: { message_id: updateId, chat: { id: `load-${updateId % 1000}` }, text: '/ping' },
    }),
  });
  sent += 1;
  latencies.push(performance.now() - started);
  if (response.status >= 200 && response.status < 300) accepted += 1;
  else failed += 1;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, intervalMs - (performance.now() - started))));
}

latencies.sort((a, b) => a - b);
const percentile = (p) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0;
console.log(JSON.stringify({
  targetMessagesPerMinute: messagesPerMinute,
  durationSeconds,
  sent,
  accepted,
  failed,
  clientLatencyMs: { p50: percentile(0.50), p95: percentile(0.95), p99: percentile(0.99) },
}, null, 2));
