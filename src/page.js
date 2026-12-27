import { checkTokens, discoverTokens, parseAddresses } from './checker.js';
import { LIST_SOURCE } from './polygon-tokens.js';

const LABEL = { listed: 'Listed contract', danger: 'Likely scam', unknown: 'Unverified', 'not-token': 'Not a token', error: 'Check failed' };
const $ = (id) => document.getElementById(id);
$('source').textContent = `"Listed" means the address is on the ${LIST_SOURCE}. It does not mean the token is valuable or safe to buy. Prices and liquidity are not checked.`;

// Token names come from strangers, so everything is inserted as text, never as HTML.
const line = (cls, text) => Object.assign(document.createElement('p'), { className: cls, textContent: text });

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const wallet = $('wallet').value.trim();
  const key = $('key').value.trim();
  const { addresses, invalid } = parseAddresses($('extra').value);
  $('results').replaceChildren();
  if (invalid.length) {
    $('message').textContent = 'Some of the token entries are not contract addresses. Each one is 0x followed by 40 characters.';
    return;
  }
  $('go').disabled = true;
  $('message').textContent = 'Checking Polygon…';
  const notes = [];
  let unsafe = [];
  try {
    if (wallet && key) {
      try {
        const found = await discoverTokens(wallet, key);
        addresses.push(...found.addresses);
        unsafe = found.unsafe;
        if (found.truncated) notes.push('Only the newest 1,000 token transfers were searched.');
      } catch (e) {
        notes.push(`Automatic search failed, so unlisted tokens may be missing. ${e.message}`);
      }
    }
    const r = await checkTokens({ wallet: wallet || undefined, extra: addresses, unsafe });
    if (r.native) notes.unshift(`POL balance: ${r.native.amount ?? 'lookup failed'}`);
    if (r.failed.length) notes.push(`Incomplete: ${r.failed.length} balance lookups failed. Try again.`);
    if (!r.tokens.length) notes.push(`No balances found among ${r.listedCount} listed tokens.`);
    $('message').textContent = notes.join('\n');
    $('results').replaceChildren(...r.tokens.map((t) => {
      const li = document.createElement('li');
      li.append(line(`status ${t.status}`, LABEL[t.status]), line('', `${t.symbol ?? '?'} · ${t.name ?? 'no name'}`));
      if (t.balance !== null) li.append(line('', `Balance: ${t.balance}`));
      li.append(line('address', t.address), ...t.reasons.map((x) => line('', x)));
      return li;
    }));
  } catch (e) {
    $('message').textContent = e.message;
  } finally {
    $('go').disabled = false;
  }
});
