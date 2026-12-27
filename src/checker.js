// Read-only Polygon token checker. Works in browsers and Node.
// It only makes eth_chainId / eth_getBalance / eth_getCode / eth_call requests:
// nothing here can sign, approve or send a transaction.
import { TOKENS } from './polygon-tokens.js';

export const CHAIN_ID = 137;
export const RPCS = ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'];
const NATIVE = '0x0000000000000000000000000000000000001010';
const BATCH = 40;
const TIMEOUT_MS = 20000;

const known = new Map(TOKENS.map(([address, symbol, name, decimals]) => [address, { address, symbol, name, decimals }]));

export const isAddress = (s) => /^0x[0-9a-fA-F]{40}$/.test(s);

/** Pull token addresses out of free text; report anything that is not one. */
export function parseAddresses(text) {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  return {
    addresses: [...new Set(parts.filter(isAddress).map((a) => a.toLowerCase()))],
    invalid: parts.filter((p) => !isAddress(p)),
  };
}

// ---------- RPC ----------

const isRevert = (e) => e?.code === 3 || /revert|invalid opcode|out of gas/i.test(e?.message ?? '');

async function postBatch(url, calls, fetchFn) {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: '2.0', id, ...c }))),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await res.json();
  if (!Array.isArray(body)) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body;
}

/**
 * Run read calls, falling back to the next endpoint for any that fail.
 * Each result is { value } , { reverted: true } or { error }. A failed lookup is
 * never turned into a zero balance.
 */
export async function rpc(calls, { fetchFn = fetch, rpcs = RPCS } = {}) {
  const out = calls.map(() => ({ error: 'no response' }));
  let pending = calls.map((_, i) => i);
  for (const url of rpcs) {
    const failed = [];
    for (let i = 0; i < pending.length; i += BATCH) {
      const idx = pending.slice(i, i + BATCH);
      try {
        const body = await postBatch(url, idx.map((n) => calls[n]), fetchFn);
        const byId = new Map(body.map((r) => [r.id, r]));
        idx.forEach((n, id) => {
          const r = byId.get(id);
          if (typeof r?.result === 'string') out[n] = { value: r.result };
          else if (isRevert(r?.error)) out[n] = { reverted: true };
          else { out[n] = { error: r?.error?.message ?? 'no response' }; failed.push(n); }
        });
      } catch (e) {
        for (const n of idx) { out[n] = { error: e.message }; failed.push(n); }
      }
    }
    pending = failed;
    if (!pending.length) break;
  }
  return out;
}

const ethCall = (to, data) => ({ method: 'eth_call', params: [{ to, data }, 'latest'] });
const balanceOf = (token, wallet) => ethCall(token, '0x70a08231' + wallet.slice(2).toLowerCase().padStart(64, '0'));

// ---------- decoding ----------

/** One uint256, or null when the contract did not return one. */
export function decodeUint(hex) {
  return /^0x[0-9a-f]{64,}$/i.test(hex ?? '') ? BigInt(hex.slice(0, 66)) : null;
}

/** ABI string, or the older bytes32 form. Invisible/control characters are kept out of the output. */
export function decodeString(hex) {
  const h = (hex ?? '').slice(2);
  if (h.length < 64) return null;
  let data;
  if (h.length === 64) data = h.replace(/(00)+$/, '');
  else {
    const offset = Number(BigInt('0x' + h.slice(0, 64))) * 2;
    if (!Number.isSafeInteger(offset) || offset + 64 > h.length) return null;
    const len = Number(BigInt('0x' + h.slice(offset, offset + 64))) * 2;
    if (offset + 64 + len > h.length) return null;
    data = h.slice(offset + 64, offset + 64 + len);
  }
  const bytes = Uint8Array.from(data.match(/../g) ?? [], (b) => parseInt(b, 16));
  return new TextDecoder().decode(bytes).replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 120);
}

export function formatUnits(value, decimals) {
  const s = value.toString().padStart(decimals + 1, '0');
  const whole = s.slice(0, s.length - decimals).replace(/\B(?=(\d{3})+$)/g, ',');
  const frac = decimals ? s.slice(-decimals).replace(/0+$/, '') : '';
  return frac ? `${whole}.${frac}` : whole;
}

// ---------- verdict ----------

const LOOKALIKES = { а: 'a', в: 'b', с: 'c', е: 'e', н: 'h', і: 'i', к: 'k', м: 'm', о: 'o', р: 'p', ѕ: 's', т: 't', у: 'y', х: 'x', α: 'a', β: 'b', ε: 'e', η: 'h', ι: 'i', κ: 'k', μ: 'm', ν: 'n', ο: 'o', ρ: 'p', τ: 't', υ: 'y', χ: 'x', '₮': 't' };
const fold = (s) => [...s.normalize('NFKC').toLowerCase()].map((c) => LOOKALIKES[c] ?? c).join('').replace(/[^\p{L}\p{N}]/gu, '');

const listedSymbols = new Map();
const listedNames = new Map();
for (const t of known.values()) {
  const s = fold(t.symbol);
  if (!listedSymbols.has(s)) listedSymbols.set(s, []);
  listedSymbols.get(s).push(t);
  listedNames.set(fold(t.name), t);
}

const LINK = /https?:|www\W|t\.me|\b(t|bit)\.ly\b|discord\W?gg|\b[a-z0-9-]+\s*\.\s*(com|org|net|io|xyz|app|site|online|live|pro|vip|top|cc|gg|me|co|fi|finance|claims?|events?|click|link|network|win|gift|lat|us|info)\b/i;
const BAIT = /\b(claim|visit|reward|rewards|voucher|bonus|gift|airdrop|winner|redeem|eligible|activate)\b/i;
// Alphabets used to imitate Latin tickers, and accented letters such as the first one in "ÚSDC".
const DISGUISE = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}\p{Script=Lisu}\p{Script=Khmer}]|[^\p{ASCII}\P{Script=Latin}]/u;

/**
 * status: 'listed' | 'danger' | 'unknown' | 'not-token' | 'error'
 * "listed" means the contract is the one on the list, not that it is a good investment.
 */
export function classify({ address, name, symbol, decimals, hasCode, error, unsafe }) {
  if (known.has(address)) return { status: 'listed', reasons: ['Contract address matches the trusted token list'] };
  if (error && !unsafe) return { status: 'error', reasons: [`Could not check: ${error}`] };
  if (!hasCode && !unsafe) return { status: 'not-token', reasons: ['No contract at this address on Polygon'] };

  const reasons = unsafe ? ['Etherscan rates this token unsafe'] : [];
  const label = `${name ?? ''} ${symbol ?? ''}`;
  if (LINK.test(label)) reasons.push('Name contains a web address. Do not visit it');
  if (symbol && DISGUISE.test(symbol)) reasons.push('Symbol uses lookalike or accented letters to imitate another token');
  if (BAIT.test(label)) reasons.push('Name uses claim/reward bait wording');
  const real = (symbol && listedSymbols.get(fold(symbol))) || (name && listedNames.get(fold(name)) && [listedNames.get(fold(name))]);
  if (real) reasons.push(`Same name or symbol as ${real[0].symbol}, but the listed contract is ${real.map((t) => t.address).join(' or ')}`);
  if (reasons.length) return { status: 'danger', reasons };

  if (decimals === null || (!name && !symbol)) return { status: 'not-token', reasons: ['Contract is not a standard ERC-20 token (it may be an NFT)'] };
  return { status: 'unknown', reasons: ["Not on the trusted list. Compare this address with the project's official site"] };
}

// ---------- main ----------

/** Check a wallet's listed tokens plus any extra token addresses. wallet may be omitted.
 * unsafe: addresses that Etherscan rates unsafe, from discoverTokens. */
export async function checkTokens({ wallet, extra = [], unsafe = [] }, opts = {}) {
  if (wallet && !isAddress(wallet)) throw new Error('Wallet must be a public address: 0x followed by 40 characters');
  if (!wallet && !extra.length) throw new Error('Enter a wallet address or at least one token address');
  extra = [...new Set(extra.map((a) => a.toLowerCase()))].filter((a) => a !== NATIVE);

  // Never report results from an endpoint serving a different network.
  const rpcs = [];
  for (const url of opts.rpcs ?? RPCS) {
    const [r] = await rpc([{ method: 'eth_chainId', params: [] }], { ...opts, rpcs: [url] });
    if (r.value && Number(r.value) === CHAIN_ID) rpcs.push(url);
  }
  if (!rpcs.length) throw new Error('Could not reach a Polygon endpoint. Try again shortly');
  const read = (calls) => rpc(calls, { ...opts, rpcs });

  const unlisted = extra.filter((a) => !known.has(a));
  const meta = await read(unlisted.flatMap((a) => [
    { method: 'eth_getCode', params: [a, 'latest'] },
    ethCall(a, '0x06fdde03'), // name()
    ethCall(a, '0x95d89b41'), // symbol()
    ethCall(a, '0x313ce567'), // decimals()
  ]));
  const extras = unlisted.map((address, i) => {
    const [code, name, symbol, dec] = meta.slice(i * 4, i * 4 + 4);
    const d = decodeUint(dec.value);
    return {
      address,
      unsafe: unsafe.includes(address),
      name: decodeString(name.value),
      symbol: decodeString(symbol.value),
      decimals: d !== null && d <= 255n ? Number(d) : null,
      hasCode: Boolean(code.value) && code.value !== '0x',
      error: [code, name, symbol, dec].find((r) => r.error)?.error,
    };
  });

  const candidates = [...(wallet ? known.values() : extra.filter((a) => known.has(a)).map((a) => known.get(a))), ...extras];
  let native = null;
  let balances = [];
  if (wallet) {
    const [n, ...rest] = await read([
      { method: 'eth_getBalance', params: [wallet, 'latest'] },
      ...candidates.map((t) => balanceOf(t.address, wallet)),
    ]);
    native = n.error ? { error: n.error } : { amount: formatUnits(BigInt(n.value), 18) };
    balances = rest;
  }

  const requested = new Set(extra);
  const tokens = [];
  const failed = [];
  candidates.forEach((t, i) => {
    const raw = decodeUint(balances[i]?.value);
    if (wallet && balances[i].error) failed.push(t.symbol ?? t.address);
    if (!requested.has(t.address) && !raw) return;
    const balance = !wallet ? null : balances[i].error ? 'lookup failed' : raw === null ? null : t.decimals === null ? `${raw} (raw)` : formatUnits(raw, t.decimals);
    tokens.push({ address: t.address, name: t.name, symbol: t.symbol, balance, ...classify(t) });
  });
  const order = ['danger', 'error', 'unknown', 'not-token', 'listed'];
  tokens.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return { native, tokens, failed, listedCount: known.size };
}

/**
 * Optional: find every ERC-20 contract that has recently moved in or out of a wallet,
 * using Etherscan's V2 API and the user's own key. Reads the newest `limit` transfers.
 */
export async function discoverTokens(wallet, apiKey, { fetchFn = fetch, limit = 1000 } = {}) {
  if (!isAddress(wallet)) throw new Error('Wallet must be a public address');
  const q = new URLSearchParams({ chainid: CHAIN_ID, module: 'account', action: 'tokentx', address: wallet, page: 1, offset: limit, sort: 'desc', apikey: apiKey });
  const res = await fetchFn(`https://api.etherscan.io/v2/api?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await res.json();
  if (!Array.isArray(body.result)) throw new Error(`Etherscan: ${body.result ?? body.message ?? `HTTP ${res.status}`}`);
  if (body.status !== '1' && body.result.length === 0 && !/no transactions/i.test(body.message ?? '')) throw new Error(`Etherscan: ${body.message}`);
  const contracts = (rows) => [...new Set(rows.map((t) => t.contractAddress).filter(isAddress).map((a) => a.toLowerCase()))];
  return {
    addresses: contracts(body.result),
    unsafe: contracts(body.result.filter((t) => t.statusRep === '2')),
    truncated: body.result.length >= limit,
  };
}
