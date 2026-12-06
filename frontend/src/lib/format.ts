// Formatting and explorer-URL helpers. Every value passed in comes from the backend or chain; nothing here
// supplies a number of its own. Conventions follow docs/design/DESIGN.md §2.4.

export const HASHSCAN = 'https://hashscan.io/testnet';
/** Hedera testnet mirror node: links to one HCS message by topic + sequence number (HashScan only addresses a message by its consensus timestamp). */
export const MIRROR_NODE = 'https://testnet.mirrornode.hedera.com';
export const ETHERSCAN_SEPOLIA = 'https://sepolia.etherscan.io';
export const MINUS = '−';

const TINYBAR_PER_HBAR = 100_000_000n;

/** Splits a tinybar amount into display parts: sign, integer, significant decimals, dimmed trailing zeros. */
export function hbarParts(tinybar: string | number | bigint, decimals = 4) {
  let t: bigint;
  try {
    t = typeof tinybar === 'bigint' ? tinybar : BigInt(typeof tinybar === 'number' ? Math.trunc(tinybar) : tinybar);
  } catch {
    return null;
  }
  const negative = t < 0n;
  const abs = negative ? -t : t;
  const whole = abs / TINYBAR_PER_HBAR;
  const frac8 = (abs % TINYBAR_PER_HBAR).toString().padStart(8, '0');
  const frac = frac8.slice(0, decimals);
  const trimmed = frac.replace(/0+$/, '');
  return {
    negative,
    zero: t === 0n,
    int: whole.toLocaleString('en-US'),
    sig: trimmed,
    zeros: frac.slice(trimmed.length),
    full: `${negative ? '-' : ''}${whole.toString()}.${frac8} HBAR`,
  };
}

/** Plain-text HBAR string, e.g. "2.0000 HBAR" (used in titles, copy text and snippets). */
export function hbarText(tinybar: string | number | bigint, decimals = 4): string {
  const p = hbarParts(tinybar, decimals);
  if (!p) return String(tinybar);
  return `${p.negative ? MINUS : ''}${p.int}${decimals > 0 ? `.${p.sig}${p.zeros}` : ''} HBAR`;
}

/** Basis points → "12.4%" (optionally signed with a true minus). */
export function bpsToPct(bps: number | string, signed = false, digits = 1): string {
  const n = Number(bps) / 100;
  if (!Number.isFinite(n)) return String(bps);
  const abs = Math.abs(n).toFixed(digits);
  if (!signed || n === 0) return `${n < 0 ? MINUS : ''}${abs}%`;
  return `${n > 0 ? '+' : MINUS}${abs}%`;
}

export function shortHash(value: string, head = 6, tail = 4): string {
  if (!value) return '';
  if (/^\d+\.\d+\.\d+@/.test(value)) {
    const [acct, ts] = value.split('@');
    return `${acct}@${ts.slice(0, 10)}…`;
  }
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** "Dec 6 18:00:41 UTC" plus the sub-second part separately so it can be dimmed. */
export function utcParts(input: string | number | Date): { main: string; sub: string } | null {
  let d: Date;
  let sub = '';
  if (typeof input === 'string' && /^\d+\.\d+$/.test(input)) {
    // Hedera consensus timestamp "seconds.nanos"
    const [s, n] = input.split('.');
    d = new Date(Number(s) * 1000);
    sub = `.${n.slice(0, 2)}`;
  } else if (typeof input === 'number') {
    d = new Date(input < 1e12 ? input * 1000 : input);
  } else {
    d = new Date(input);
  }
  if (Number.isNaN(d.getTime())) return null;
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const pad = (n: number) => String(n).padStart(2, '0');
  const main = `${month} ${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return { main, sub };
}

export function utcText(input: string | number | Date): string {
  const p = utcParts(input);
  return p ? `${p.main}${p.sub} UTC` : String(input);
}

export function toMillis(input: string | number | Date): number {
  if (typeof input === 'string' && /^\d+\.\d+$/.test(input)) return Number(input.split('.')[0]) * 1000;
  if (typeof input === 'number') return input < 1e12 ? input * 1000 : input;
  return new Date(input).getTime();
}

export function timeAgo(input: string | number | Date, now = Date.now()): string {
  const ms = now - toMillis(input);
  if (!Number.isFinite(ms)) return '';
  const future = ms < 0;
  const s = Math.floor(Math.abs(ms) / 1000);
  let out: string;
  if (s < 60) out = `${s}s`;
  else if (s < 3600) out = `${Math.floor(s / 60)}m`;
  else if (s < 86400) out = `${Math.floor(s / 3600)}h`;
  else out = `${Math.floor(s / 86400)}d`;
  return future ? `in ${out}` : `${out} ago`;
}

export function countdown(msLeft: number): string {
  if (msLeft <= 0) return '0:00';
  const s = Math.floor(msLeft / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(sec).padStart(2, '0')}`;
}

// ─── Explorer URLs ─────────────────────────────────────────────────────────

export type ExplorerKind = 'tx' | 'account' | 'topic' | 'message' | 'sepolia-tx' | 'sepolia-address' | 'contract';

/** HashScan path form of a Hedera transaction id ("0.0.x@s.n" → "0.0.x-s-n"); EVM hashes pass through. */
export function hederaTxUrl(txId: string): string {
  const m = txId.match(/^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/);
  if (m) return `${HASHSCAN}/transaction/${m[1]}-${m[2]}-${m[3]}`;
  return `${HASHSCAN}/transaction/${encodeURIComponent(txId)}`;
}

export function explorerUrl(kind: ExplorerKind, value: string, seq?: string | number): string {
  switch (kind) {
    case 'tx': return hederaTxUrl(value);
    case 'account': return `${HASHSCAN}/account/${value}`;
    case 'contract': return `${HASHSCAN}/contract/${value}`;
    case 'topic': return `${HASHSCAN}/topic/${value}`;
    // HashScan has no /topic/<id>/message/<seq> page (it 404s); the mirror node serves the exact message.
    case 'message': return `${MIRROR_NODE}/api/v1/topics/${value}/messages/${seq}`;
    case 'sepolia-tx': return `${ETHERSCAN_SEPOLIA}/tx/${value}`;
    case 'sepolia-address': return `${ETHERSCAN_SEPOLIA}/address/${value}`;
  }
}

/** The one IPFS gateway the UI links to. ipfs.io serves a Cloudflare challenge page to many visitors, so
 *  Pinata's public gateway (where the evidence trails are pinned) is used everywhere instead. */
export const IPFS_GATEWAY = 'https://gateway.pinata.cloud/ipfs';

export function ipfsUrl(cid: string): string {
  return `${IPFS_GATEWAY}/${cid.replace(/^ipfs:\/\//, '')}`;
}

/** Evidence CIDs are either `hcs://<topic>/<seq>` (HCS message) or an IPFS CID. */
export function evidenceUrl(cid: string): { href: string; label: string } {
  const hcs = cid.match(/^hcs:\/\/([\d.]+)\/(\d+)$/);
  if (hcs) return { href: explorerUrl('message', hcs[1], hcs[2]), label: `hcs ${hcs[1]} #${hcs[2]}` };
  const bare = cid.replace(/^ipfs:\/\//, '');
  return { href: ipfsUrl(bare), label: `ipfs ${shortHash(bare, 8, 4)}` };
}

/** Absolute base URL of the API, for snippets other agents can paste. */
export function absoluteApiBase(apiRoot: string): string {
  if (/^https?:\/\//.test(apiRoot)) return apiRoot.replace(/\/$/, '');
  return `${window.location.origin}${apiRoot}`.replace(/\/$/, '');
}
