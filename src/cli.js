#!/usr/bin/env node
import { checkTokens, discoverTokens, parseAddresses, isAddress } from './checker.js';

const LABEL = { listed: 'LISTED', danger: 'LIKELY SCAM', unknown: 'UNVERIFIED', 'not-token': 'NOT A TOKEN', error: 'CHECK FAILED' };
const args = process.argv.slice(2);
const w = args.indexOf('--wallet');
const wallet = w >= 0 ? args.splice(w, 2)[1] : undefined;
const { addresses, invalid } = parseAddresses(args.join(' '));

let unsafe = [];
try {
  if (w >= 0 && !isAddress(wallet ?? '')) throw new Error('--wallet needs a public address: 0x followed by 40 characters');
  if (invalid.length) throw new Error(`${invalid.length} value(s) are not token addresses. Never enter a private key or seed phrase`);
  if (!wallet && !addresses.length) throw new Error('Usage: npm run check -- [--wallet 0x...] [token address ...]');
  if (wallet && process.env.ETHERSCAN_API_KEY) {
    const found = await discoverTokens(wallet, process.env.ETHERSCAN_API_KEY);
    addresses.push(...found.addresses);
    unsafe = found.unsafe;
    if (found.truncated) console.log('Note: only the newest 1,000 token transfers were searched.');
  }
  const r = await checkTokens({ wallet, extra: addresses, unsafe });
  if (r.native) console.log(`POL (native): ${r.native.amount ?? `lookup failed (${r.native.error})`}`);
  for (const t of r.tokens) {
    console.log(`\n[${LABEL[t.status]}] ${t.symbol ?? '?'} - ${t.name ?? 'no name'}\n  ${t.address}`);
    if (t.balance !== null) console.log(`  Balance: ${t.balance}`);
    for (const reason of t.reasons) console.log(`  ${reason}`);
  }
  if (wallet && !r.tokens.length) console.log('No listed tokens found.');
  if (r.failed.length) { console.log(`\nIncomplete: ${r.failed.length} balance lookup(s) failed: ${r.failed.join(', ')}`); process.exitCode = 2; }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
