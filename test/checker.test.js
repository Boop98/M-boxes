import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, decodeString, decodeUint, formatUnits, parseAddresses, rpc, checkTokens, discoverTokens } from '../src/checker.js';

const USDC = '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359';
const FAKE = '0x' + '12'.repeat(20);
const WALLET = '0x' + '34'.repeat(20);
const verdict = (name, symbol, more = {}) => classify({ address: FAKE, name, symbol, decimals: 18, hasCode: true, ...more }).status;
const word = (n) => n.toString(16).padStart(64, '0');
const reply = (fn) => async (url, o) => ({ status: 200, json: async () => JSON.parse(o.body).map((c) => ({ id: c.id, ...fn(c, url) })) });

test('verdicts', () => {
  assert.equal(classify({ address: USDC }).status, 'listed');
  assert.equal(verdict('USD Coin', 'USDC'), 'danger');
  assert.equal(verdict('Anything', 'USD\u0421'), 'danger'); // Cyrillic C
  assert.equal(verdict('\ua4d1\u0555\ua4e1', '\u04200\ua4e1'), 'danger'); // fake POL
  assert.equal(verdict('x', '\u00daSD\u0421'), 'danger');
  assert.equal(verdict('Accrued', 'www`discord`gg/abc'), 'danger');
  assert.equal(verdict('Token', '\u5e01'), 'unknown'); // ordinary non-Latin symbol
  assert.equal(verdict('Visit abc-drop.xyz', 'ABC'), 'danger');
  assert.equal(verdict('Claim now', 'QQQ'), 'danger');
  assert.equal(verdict('Some New Project', 'SNPQ'), 'unknown');
  assert.equal(verdict('Some New Project', 'SNPQ', { unsafe: true }), 'danger');
  assert.equal(verdict(null, null, { hasCode: false }), 'not-token');
  assert.equal(verdict('Cool Cats', 'CATZ', { decimals: null }), 'not-token');
  assert.equal(verdict(null, null, { error: 'timeout' }), 'error');
});

test('decoding and formatting', () => {
  assert.equal(decodeString('0x' + word(32) + word(4) + '55534443' + '0'.repeat(56)), 'USDC');
  assert.equal(decodeString('0x' + '4d4b52' + '0'.repeat(58)), 'MKR');
  assert.equal(decodeString('0x' + 'f'.repeat(128)), null);
  assert.equal(decodeUint('0x'), null);
  assert.equal(formatUnits(1234567890n, 6), '1,234.56789');
  assert.equal(formatUnits(5n, 18), '0.000000000000000005');
  assert.equal(formatUnits(1000n, 0), '1,000');
  assert.deepEqual(parseAddresses(`${FAKE}\nnope`), { addresses: [FAKE], invalid: ['nope'] });
});

test('rpc falls back per call and does not retry reverts', async () => {
  const seen = [];
  const fetchFn = reply((c, url) => {
    seen.push(url + c.method);
    if (c.method === 'bad') return { error: { code: 3, message: 'execution reverted' } };
    return url === 'a' ? { error: { code: -1, message: 'rate limit' } } : { result: '0x1' };
  });
  assert.deepEqual(await rpc([{ method: 'ok' }, { method: 'bad' }], { fetchFn, rpcs: ['a', 'b'] }), [{ value: '0x1' }, { reverted: true }]);
  assert.deepEqual(seen, ['aok', 'abad', 'bok']);
});

test('failed balance lookups are reported, not shown as zero', async () => {
  const fetchFn = reply((c) => c.method === 'eth_chainId' ? { result: '0x89' }
    : c.method === 'eth_getBalance' ? { result: '0x0' }
    : c.params[0].to === USDC ? { error: { code: -1, message: 'rate limit' } } : { result: '0x' + word(0) });
  const r = await checkTokens({ wallet: WALLET }, { fetchFn });
  assert.deepEqual(r.failed, ['USDC']);
});

test('refuses an endpoint on the wrong network', async () => {
  await assert.rejects(checkTokens({ wallet: WALLET }, { fetchFn: reply(() => ({ result: '0x1' })) }), /Polygon endpoint/);
});

test('Etherscan discovery', async () => {
  const respond = (body) => ({ fetchFn: async () => ({ status: 200, json: async () => body }) });
  const row = { contractAddress: FAKE, statusRep: '2' };
  assert.deepEqual(await discoverTokens(WALLET, 'k', respond({ status: '1', message: 'OK', result: [row, row] })), { addresses: [FAKE], unsafe: [FAKE], truncated: false });
  assert.deepEqual((await discoverTokens(WALLET, 'k', respond({ status: '0', message: 'No transactions found', result: [] }))).addresses, []);
  await assert.rejects(discoverTokens(WALLET, 'k', respond({ status: '0', message: 'NOTOK', result: 'Invalid API Key' })), /Invalid API Key/);
});
