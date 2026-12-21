import assert from 'node:assert/strict';
import test from 'node:test';
import { EvoAuthApi } from './auth-api.js';

test('as consultas de pagamento aguardam o limite da GateGuard; outras chamadas mantêm 30 segundos', async t => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; });
  const timers = [];
  const requests = [];
  globalThis.window = {
    setTimeout: (_callback, milliseconds) => { timers.push(milliseconds); return timers.length; },
    clearTimeout: () => {},
  };
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    return Response.json({ ok: true });
  };
  const api = new EvoAuthApi();
  api.currentToken = async () => 'firebase-test-token';
  const session = { sessionToken: 'profile-test-token', profile: 1 };

  await api.paymentCheckout({}, session);
  await api.paymentStatus({}, session);
  await api.backend('/api/account', {});

  assert.deepEqual(timers, [100_000, 100_000, 30_000]);
  assert.deepEqual(requests.map(request => new URL(request.url).pathname), [
    '/api/payment/checkout', '/api/payment/status', '/api/account',
  ]);
  assert.equal(requests[0].init.timeoutMs, undefined);
});
