# M-boxes

A read-only token checker for Polygon. Give it a public wallet address, some token contract addresses, or both, and it shows balances and flags tokens that look fake. It never connects to a wallet and cannot sign or send anything.

**Never enter a seed phrase or private key.** Real airdrops don't need one.

## Use it

Web page: `npm start`, then open http://localhost:8000. It is a static site, so any static host works too.

Command line (Node 20+, no install needed):

```
npm run check -- --wallet 0xYourPublicAddress 0xTokenAddress
```

## Results

| Result | Meaning |
| --- | --- |
| Listed | The contract address is on the bundled Uniswap token list. Not a statement about value or safety as an investment. |
| Likely scam | The name contains a link, claim/reward wording or lookalike letters, copies a listed token from a different address, or Etherscan rates the token unsafe (needs an API key). |
| Unverified | A token that is not on the list. Compare its address with the project's official site. |
| Not a token | No contract there, or not a standard ERC-20 (for example an NFT). |
| Check failed | The network lookup failed. Try again. |

These are rules of thumb: a scam with an ordinary name shows as Unverified, and a real token can be flagged.

## Finding unlisted tokens

Free Polygon endpoints can't list everything a wallet holds. By default only the listed tokens and the addresses you enter are checked. With an Etherscan API key, the newest 1,000 token transfers are searched as well. Enter the key on the page, or set `ETHERSCAN_API_KEY` for the command line. Don't commit the key.

## Not covered

Prices, liquidity, token approvals, airdrop eligibility, NFTs and networks other than Polygon.

## Development

`npm test` runs the tests. `src/polygon-tokens.js` is derived from [@uniswap/default-token-list](https://github.com/Uniswap/default-token-list) (GPL-3.0-or-later).
