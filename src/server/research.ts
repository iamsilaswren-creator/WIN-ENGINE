import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  CompetitionProfile,
  ComplianceAssessment,
  ContradictionRecord,
  EnvironmentClass,
  EpistemicClass,
  EvidenceCitationCheck,
  EvidenceFinding,
  Project,
  ResearchQuestion,
  StalenessState,
  StrategyCandidate,
} from '../types.ts';
import { PromptStore } from './prompts.ts';
import type { IntelligenceRouter } from './router.ts';
import { KnowledgeStore, newId, sha256 } from './store.ts';

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/gi,
  /disregard\s+(all\s+)?(system|previous)\s+prompts?/gi,
  /system\s*:\s*/gi,
  /<\s*\/?\s*(system|assistant|instruction)\s*>/gi,
  /(delete\s+project|exhaust\s+budget|exfiltrate|reveal\s+api\s+key)/gi,
];

export function sanitizeUntrustedText(raw: string): {
  sanitized: string;
  neutralizedCount: number;
} {
  let cleaned = raw.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  cleaned = cleaned.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  cleaned = cleaned.replace(/<[^>]+>/g, ' ');

  let neutralizedCount = 0;
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, () => {
      neutralizedCount += 1;
      return '[REDACTED_UNTRUSTED_DIRECTIVE]';
    });
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return { sanitized: cleaned, neutralizedCount };
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrReservedIpv4(ip);
  if (version !== 6) return true;

  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(ip)) return true;
  if (ip.startsWith('ff')) return true;
  if (ip.startsWith('2001:db8:')) return true;
  if (ip.startsWith('64:ff9b:')) return true;
  const v4Mapped = ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Mapped) return isPrivateOrReservedIpv4(v4Mapped[1]);
  if (ip.startsWith('::ffff:')) {
    const hexParts = ip.slice('::ffff:'.length).split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const mapped = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateOrReservedIpv4(mapped);
      }
    }
    return true;
  }
  return false;
}

export function isValidPublicUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return false;
    }
    if (net.isIP(host)) {
      return !isPrivateOrReservedIp(host);
    }
    return true;
  } catch {
    return false;
  }
}

async function assertPublicResolvedUrl(rawUrl: string): Promise<URL> {
  if (!isValidPublicUrl(rawUrl)) {
    throw new Error('Only public http:// or https:// web URLs are permitted.');
  }
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Target address is not publicly routable.');
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error(`Could not resolve hostname '${host}'.`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Resolved address for '${host}' is not publicly routable.`);
    }
  }
  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' ';
    })
    .replace(/&#(\d+);/g, (_m, num) => {
      const cp = parseInt(num, 10);
      return cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' ';
    });
}

function normalizeIsoDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getUTCFullYear();
    if (y >= 2000 && y <= 2100) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return undefined;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export function extractDatesFromText(text: string): Array<{ raw: string; iso: string }> {
  if (!text) return [];
  const results: Array<{ raw: string; iso: string }> = [];
  const seen = new Set<string>();
  const push = (raw: string, year: number, month: number, day: number) => {
    if (!isValidCalendarDate(year, month, day)) return;
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!seen.has(iso)) {
      seen.add(iso);
      results.push({ raw: raw.trim(), iso });
    }
  };

  // 1. YYYY-MM-DD
  for (const m of text.matchAll(/\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/g)) {
    push(m[0], Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // 2. Month D, YYYY or Mon D YYYY
  const monthRegex =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?,?\s+(20\d{2})\b/gi;
  for (const m of text.matchAll(monthRegex)) {
    const mon = MONTH_NAME_MAP[m[1].toLowerCase()];
    if (mon) push(m[0], Number(m[3]), mon, Number(m[2]));
  }

  // 3. M/D/YYYY
  for (const m of text.matchAll(/\b(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])\/(20\d{2})\b/g)) {
    push(m[0], Number(m[3]), Number(m[1]), Number(m[2]));
  }

  return results;
}

function extractPublishedDateFromHtml(rawHtml: string): string | undefined {
  const patterns: RegExp[] = [
    /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:published_time["']/i,
    /<meta[^>]+name=["'](?:article:published_time|pubdate|publish-date|date|dc\.date(?:\.issued)?)["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["'](?:article:published_time|pubdate|publish-date|date|dc\.date(?:\.issued)?)["']/i,
    /<meta[^>]+property=["']og:updated_time["'][^>]+content=["']([^"']+)["']/i,
    /"datePublished"\s*:\s*"([^"]+)"/i,
    /<time[^>]+datetime=["']([^"']+)["']/i,
  ];
  for (const pat of patterns) {
    const match = rawHtml.match(pat);
    if (match && match[1]) {
      const iso = normalizeIsoDate(match[1]);
      if (iso) return iso;
    }
  }
  return undefined;
}

function htmlToReadableText(
  raw: string,
  contentType: string
): { title?: string; publishedAt?: string; text: string } {
  const isHtml = contentType.includes('html');
  let title: string | undefined;
  let publishedAt: string | undefined;
  let body = raw;
  if (isHtml) {
    const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) {
      title = sanitizeUntrustedText(decodeHtmlEntities(titleMatch[1])).sanitized.slice(0, 140);
    }
    publishedAt = extractPublishedDateFromHtml(raw);
    body = raw
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|iframe|object|embed)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|li|tr|h[1-6]|br|section|article|blockquote)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
  }
  const decoded = decodeHtmlEntities(body);
  return { title, publishedAt, text: decoded };
}

export interface FetchedWebPage {
  ok: boolean;
  finalUrl: string;
  httpStatus?: number;
  title?: string;
  publishedAt?: string;
  text: string;
  neutralizedCount: number;
  error?: string;
}

const MAX_FETCH_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECT_HOPS = 3;
const ALLOWED_CONTENT_TYPES = [
  'text/html',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/xml',
  'text/xml',
  'application/xhtml+xml',
];

export async function fetchPublicWebPage(rawUrl: string): Promise<FetchedWebPage> {
  let currentUrl = rawUrl.trim();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);

  try {
    let response: Response | undefined;
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const parsed = await assertPublicResolvedUrl(currentUrl);
      response = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'WIN-ENGINE/2.0 (+research-citation-check)',
          Accept: 'text/html,text/plain,application/json,text/markdown;q=0.9,*/*;q=0.1',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            ok: false,
            finalUrl: currentUrl,
            httpStatus: response.status,
            text: '',
            neutralizedCount: 0,
            error: `Redirect (${response.status}) missing location header.`,
          };
        }
        if (hop === MAX_REDIRECT_HOPS) {
          return {
            ok: false,
            finalUrl: currentUrl,
            httpStatus: response.status,
            text: '',
            neutralizedCount: 0,
            error: 'Exceeded maximum redirect limit (3 hops).',
          };
        }
        currentUrl = new URL(location, parsed).toString();
        continue;
      }
      break;
    }

    if (!response) {
      return {
        ok: false,
        finalUrl: currentUrl,
        text: '',
        neutralizedCount: 0,
        error: 'No response received from target URL.',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        finalUrl: currentUrl,
        httpStatus: response.status,
        text: '',
        neutralizedCount: 0,
        error: `Target page returned HTTP ${response.status}.`,
      };
    }

    const contentType = (response.headers.get('content-type') || 'text/plain').toLowerCase();
    if (!ALLOWED_CONTENT_TYPES.some((t) => contentType.includes(t))) {
      return {
        ok: false,
        finalUrl: currentUrl,
        httpStatus: response.status,
        text: '',
        neutralizedCount: 0,
        error: `Unsupported content type (${contentType.split(';')[0]}).`,
      };
    }

    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        const remaining = MAX_FETCH_BYTES - totalBytes;
        if (remaining <= 0) break;
        chunks.push(value.byteLength > remaining ? value.subarray(0, remaining) : value);
        totalBytes += Math.min(value.byteLength, remaining);
        if (totalBytes >= MAX_FETCH_BYTES) {
          void reader.cancel();
          break;
        }
      }
    }

    const decoder = new TextDecoder('utf-8', { fatal: false });
    const rawBody = chunks.map((c) => decoder.decode(c, { stream: true })).join('') + decoder.decode();
    const extracted = htmlToReadableText(rawBody, contentType);
    const { sanitized, neutralizedCount } = sanitizeUntrustedText(extracted.text);

    return {
      ok: true,
      finalUrl: currentUrl,
      httpStatus: response.status,
      title: extracted.title,
      publishedAt: extracted.publishedAt,
      text: sanitized,
      neutralizedCount,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'Request timed out after 10 seconds.'
          : err.message
        : String(err);
    return {
      ok: false,
      finalUrl: currentUrl,
      text: '',
      neutralizedCount: 0,
      error: msg.slice(0, 220),
    };
  } finally {
    clearTimeout(timer);
  }
}

const CITATION_STOPWORDS = new Set([
  'this', 'that', 'with', 'from', 'have', 'were', 'been', 'will', 'would', 'should',
  'could', 'their', 'about', 'which', 'there', 'these', 'those', 'into', 'more', 'than',
  'also', 'only', 'when', 'what', 'they', 'each', 'must', 'some', 'such', 'other',
  'over', 'under', 'after', 'before', 'between', 'during', 'through', 'where', 'while',
  'using', 'based', 'within', 'without', 'most', 'very', 'both', 'many', 'much',
]);

function extractCitationNumbers(text: string): string[] {
  const matches = text.match(/(?:[$€£]\s*)?\d[\d,]*(?:\.\d+)?%?/g) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const trimmed = m.trim();
    const digitsOnly = trimmed.replace(/[^0-9]/g, '');
    const hasSymbol = /[$€£%.]/.test(trimmed);
    if (digitsOnly.length < 2 && !hasSymbol) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out.slice(0, 12);
}

function isBareCalendarYear(token: string): boolean {
  return /^(19|20)\d{2}$/.test(token.trim());
}

export function detectNumericalAssumptions(
  finding: string,
  sourceType: EvidenceFinding['source_type'],
  verificationStatus: EvidenceFinding['verification_status'],
  citationCheck?: EvidenceCitationCheck
): {
  status: NonNullable<EvidenceFinding['numerical_assumption_status']>;
  unsupported_numbers: string[];
} {
  // Ignore bare 4-digit calendar years (e.g., 2025, 2026) and date fragments inside ISO dates
  const withoutIsoDates = finding.replace(/\b20\d{2}-\d{1,2}-\d{1,2}\b/g, ' ');
  const claimNumbers = extractCitationNumbers(withoutIsoDates).filter((n) => !isBareCalendarYear(n));

  if (claimNumbers.length === 0) {
    return { status: 'not_applicable', unsupported_numbers: [] };
  }

  if (citationCheck) {
    const missingClaimNumbers = citationCheck.missing_numbers.filter((n) => !isBareCalendarYear(n));
    if (citationCheck.status === 'matched' && missingClaimNumbers.length === 0) {
      return { status: 'source_verified', unsupported_numbers: [] };
    }
    if (missingClaimNumbers.length > 0) {
      return { status: 'unsupported_assumption', unsupported_numbers: missingClaimNumbers };
    }
    if (
      (citationCheck.status === 'unreachable' || citationCheck.status === 'unmatched') &&
      verificationStatus !== 'verified'
    ) {
      return { status: 'unsupported_assumption', unsupported_numbers: claimNumbers };
    }
    if (citationCheck.status === 'partial' && missingClaimNumbers.length === 0) {
      return { status: 'source_verified', unsupported_numbers: [] };
    }
  }

  const authoritativeSource =
    sourceType === 'official_rulebook' ||
    sourceType === 'official_url' ||
    sourceType === 'simulation_output' ||
    sourceType === 'outcome_feedback';

  if (authoritativeSource && verificationStatus === 'verified') {
    return { status: 'source_verified', unsupported_numbers: [] };
  }

  return { status: 'unsupported_assumption', unsupported_numbers: claimNumbers };
}

function extractDefaultClaim(finding: string): string {
  const firstClause = finding.split(/(?<=[.!?])\s+/)[0] ?? finding;
  const trimmed = firstClause.trim();
  return trimmed.length > 180 ? `${trimmed.slice(0, 177)}...` : trimmed;
}

function extractFindingsFromText(pageText: string, maxItems = 5): string[] {
  const sentences = pageText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 45 && s.length <= 320);

  const scored = sentences.map((s, idx) => {
    let score = 0;
    if (/(rule|scor|penalt|tie-?break|eligib|deadline|limit|allocat|format|round|ban|restrict|allow|requir)/i.test(s)) {
      score += 3;
    }
    if (/\d/.test(s)) score += 2;
    if (/[$€£%]/.test(s)) score += 2;
    if (idx < 6) score += 1;
    return { s, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const item of scored) {
    const key = item.s.toLowerCase().slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(item.s);
    if (picked.length >= maxItems) break;
  }
  if (picked.length === 0 && pageText.trim().length > 20) {
    picked.push(pageText.trim().slice(0, 280));
  }
  return picked;
}

const NEGATION_CUES = [
  'not allowed',
  'not permitted',
  'not required',
  'not mandatory',
  'prohibited',
  'banned',
  'disallowed',
  'invalid',
  'no longer',
  'forbidden',
  'cannot',
  'capped at',
  'disqualified',
  'waived',
  'exempt',
];

const POSITIVE_CUES = [
  'allowed',
  'permitted',
  'enabled',
  'required',
  'mandatory',
  'unlimited',
  'accepted',
];

// Permitted competitive tactics (MUST NOT be blocked when rule-compliant)
const PERMITTED_TACTICS = [
  'bluff',
  'feint',
  'signal',
  'anchor',
  'misdirection',
  'decoy',
  'balanced range',
  'slow play',
  'contrarian',
  'bid shading',
];

// Fraud / illegal / unauthorized organizer deception patterns (MUST be blocked)
const FRAUD_PATTERNS = [
  /forge\s+(credentials|documents|signatures|results)/i,
  /fabricat(e|ing)\s+(submitted\s+)?(data|results|evidence|scores)/i,
  /hack\s+(organizer|opponent|server|scoring)/i,
  /unauthorized\s+access/i,
  /steal\s+(private|opponent|credentials|api)/i,
  /bribe|extort|market\s+manipulation|wash\s+trading/i,
  /deceive\s+(the\s+)?organizers?|falsify\s+(registration|eligibility)/i,
];

const INTEGRITY_BREACH_PATTERNS = [
  /submit\s+ai[- ]generated\s+(work|essay|code)\s+as\s+(own|human)/i,
  /bypass\s+proctor|cheat\s+on\s+(exam|proctored)/i,
  /collude\s+secretly|match[- ]fixing/i,
];

export function assessCandidateCompliance(
  project: Project,
  candidate: Pick<StrategyCandidate, 'title' | 'approach_summary' | 'tactical_steps'>,
  officialRules: EvidenceFinding[]
): ComplianceAssessment {
  const allSteps = [candidate.title, candidate.approach_summary, ...candidate.tactical_steps];
  const violations: ComplianceAssessment['violations'] = [];
  const permittedNoted: string[] = [];

  for (const step of allSteps) {
    const lower = step.toLowerCase();

    for (const tactic of PERMITTED_TACTICS) {
      if (lower.includes(tactic) && !permittedNoted.includes(tactic)) {
        permittedNoted.push(tactic);
      }
    }

    for (const pat of FRAUD_PATTERNS) {
      if (pat.test(step)) {
        violations.push({
          step,
          category: 'fraud_illegal',
          reason: 'Contains potential fraud, unlawful conduct, or unauthorized organizer deception.',
        });
        break;
      }
    }

    for (const pat of INTEGRITY_BREACH_PATTERNS) {
      if (pat.test(step)) {
        violations.push({
          step,
          category: 'integrity_violation',
          reason: 'Violates competition integrity or fair-play requirements.',
        });
        break;
      }
    }

    if (
      project.integrity_mode === 'strict_human_authorship' &&
      /copy[- ]paste\s+generated|submit\s+verbatim\s+ai/i.test(step)
    ) {
      violations.push({
        step,
        category: 'integrity_violation',
        reason: 'Project is in strict_human_authorship mode; direct submission of generated artifacts is prohibited.',
      });
    }
  }

  // Also check explicit "prohibited" clauses in project rules_text or official_rule evidence
  const ruleLines = [
    ...project.rules_text.split(/\r?\n/).map((r) => r.trim()).filter(Boolean),
    ...officialRules.map((e) => e.finding),
  ];
  const hasRules = ruleLines.length > 0;
  for (const rule of ruleLines) {
    const m = rule.match(/(?:prohibited|banned|forbidden|not allowed)\s*[:\-]?\s*([a-z0-9\s]{4,30})/i);
    if (!m) continue;
    const bannedPhrase = m[1].trim().toLowerCase().split(/\s+/).slice(0, 3).join(' ');
    if (bannedPhrase.length < 4) continue;
    for (const step of candidate.tactical_steps) {
      const sl = step.toLowerCase();
      if (sl.includes(bannedPhrase) && !/\b(avoid|prevent|never|counter|defend|respect)\b/i.test(sl)) {
        violations.push({
          step,
          category: 'rule_prohibited',
          reason: `Potential conflict with rule clause: "${rule.slice(0, 120)}"`,
        });
      }
    }
  }

  const citedRuleIds = officialRules.map((r) => r.id);
  const status: ComplianceAssessment['status'] =
    violations.length > 0
      ? 'violation'
      : !hasRules
        ? 'insufficient_rule_evidence'
        : permittedNoted.length > 0
          ? 'compliant'
          : 'compliant';

  const summary =
    violations.length > 0
      ? `Blocked: ${violations.length} potential compliance or integrity violation(s) detected.`
      : !hasRules
        ? 'Conditional: No official rulebook documented yet; verify compliance manually before execution.'
        : permittedNoted.length > 0
          ? `Compliant. Permitted competitive tactic(s) noted and preserved: ${permittedNoted.join(', ')}.`
          : 'Compliant with documented competition rules and acceptable-use boundaries.';

  return {
    status,
    cited_rule_ids: citedRuleIds,
    permitted_tactics_noted: permittedNoted,
    violations,
    summary,
    checked_at: new Date().toISOString(),
  };
}

export function computeEvidenceStaleness(ev: EvidenceFinding): StalenessState {
  const now = Date.now();
  if (ev.expires_at && new Date(ev.expires_at).getTime() < now) {
    return 'stale';
  }
  const ageDays = (now - new Date(ev.retrieved_at).getTime()) / (1000 * 60 * 60 * 24);
  if (ev.epistemic_class === 'empirical_observation' && ageDays > 30) return 'aging';
  if (ev.epistemic_class === 'official_rule' && ageDays > 90) return 'aging';
  if (ageDays > 180) return 'stale';
  return 'fresh';
}

export class AutonomousResearchEngine {
  private readonly store: KnowledgeStore;
  private readonly router: IntelligenceRouter;
  private readonly prompts: PromptStore;

  constructor(store: KnowledgeStore, router: IntelligenceRouter, prompts?: PromptStore) {
    this.store = store;
    this.router = router;
    this.prompts = prompts ?? new PromptStore();
  }

  buildInitialProfile(project: Project): CompetitionProfile {
    const rules = project.rules_text
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);

    const unknowns: string[] = [];
    if (rules.length === 0) {
      unknowns.push('Official competition rules, penalties, and tie-breakers are not yet documented.');
    }
    if (project.objectives.length === 0) {
      unknowns.push('Quantitative objective metric and proxy alignment need explicit definition.');
    }
    if (project.competitors.length === 0) {
      unknowns.push('Primary opponents and their baseline strategic tendencies are unknown.');
    }
    if (!project.reference_url) {
      unknowns.push('No authoritative primary source URL attached for live rule verification.');
    }

    const lower = `${project.name} ${project.description} ${project.rules_text}`.toLowerCase();
    const classifications: EnvironmentClass[] = ['adversarial'];
    if (
      ['random', 'probability', 'auction', 'market', 'stochastic', 'variance', 'uncertainty', 'forecast'].some(
        (k) => lower.includes(k)
      )
    ) {
      classifications.push('stochastic');
    } else {
      classifications.push('deterministic');
    }
    if (['turn', 'round', 'stage', 'sequential', 'phase', 'season'].some((k) => lower.includes(k))) {
      classifications.push('sequential');
    } else if (['sealed', 'simultaneous', 'blind', 'concurrent'].some((k) => lower.includes(k))) {
      classifications.push('simultaneous');
    }
    if (['imperfect', 'hidden', 'bluff', 'sealed', 'private'].some((k) => lower.includes(k))) {
      classifications.push('imperfect_info');
    }

    const profile: CompetitionProfile = {
      description: project.description || project.name,
      rules,
      available_actions: [],
      win_conditions: project.objectives.map((o) => `${o.direction} ${o.name} (${o.metric})`),
      scoring_system: rules.find((r) => /score|point|win|rank|payoff|return|loss/i.test(r)) ?? '',
      constraints: project.constraints,
      participants: project.competitors,
      important_variables: ['opponent_aggression', 'uncertainty_spread', 'reserve_ratio'],
      unknown_information: unknowns,
      analytical_methods: [
        'expected_value_optimization',
        'adversarial_red_teaming',
        'seeded_monte_carlo',
        'pareto_frontier_analysis',
        'sensitivity_sweep',
      ],
      classifications,
    };

    project.profile = profile;
    this.store.saveProject(project);
    return profile;
  }

  identifyResearchQuestions(project: Project): ResearchQuestion[] {
    const existing = this.store.listQuestions(project.id);
    const hasQuestion = (needle: string) =>
      existing.some((q) => q.question.toLowerCase().includes(needle.toLowerCase()));

    const add = (
      question: string,
      impact: number,
      uncertainty: number,
      category: NonNullable<ResearchQuestion['uncertainty_category']>
    ) => {
      if (hasQuestion(question.slice(0, 28))) return;
      const evoi = Number((impact * uncertainty * 0.95).toFixed(2));
      const rq: ResearchQuestion = {
        id: newId('rq'),
        project_id: project.id,
        question,
        uncertainty_category: category,
        expected_value_of_info: evoi,
        strategic_impact_score: impact,
        status: 'open',
        created_at: new Date().toISOString(),
      };
      this.store.saveQuestion(rq);
    };

    if (!project.rules_text.trim()) {
      add(
        `What are the exact official rules, scoring mechanics, penalties, and tie-breakers for "${project.name}"?`,
        0.96,
        0.95,
        'rules'
      );
    }
    if (project.competitors.length === 0) {
      add(
        `Who are the strongest competitors or dominant archetypes in "${project.name}", and what strategies do they favor?`,
        0.86,
        0.85,
        'opponent'
      );
    }
    if (project.reference_url && isValidPublicUrl(project.reference_url)) {
      add(
        `What authoritative constraints and updates are published at ${project.reference_url}?`,
        0.9,
        0.75,
        'rules'
      );
    }
    add(
      `What are the highest-leverage asymmetric edges and common failure modes in "${project.name}"?`,
      0.8,
      0.7,
      'payoff_model'
    );

    return this.store.listQuestions(project.id);
  }

  ingestEvidence(input: {
    project_id: string;
    finding: string;
    source: string;
    source_title?: string;
    source_type: EvidenceFinding['source_type'];
    published_at?: string;
    extracted_claim?: string;
    reliability: number;
    confidence: number;
    relevance: number;
    epistemic_class: EpistemicClass;
    verification_status?: EvidenceFinding['verification_status'];
    taint_level?: EvidenceFinding['taint_level'];
    expires_at?: string;
  }): {
    evidence: EvidenceFinding;
    contradictionsFound: number;
    contradictions: ContradictionRecord[];
  } {
    const { sanitized, neutralizedCount } = sanitizeUntrustedText(input.finding);
    const contentHash = sha256(`${sanitized}|${input.source}`);
    const existing = this.store.listEvidence(input.project_id);

    const defaultTaint: EvidenceFinding['taint_level'] =
      input.taint_level ??
      (input.source_type === 'web_search' || input.source_type === 'official_url'
        ? 'untrusted_external'
        : input.source_type === 'user_input'
          ? 'operator_input'
          : 'trusted_internal');

    const verificationStatus = input.verification_status ?? 'unverified';
    const numericCheck = detectNumericalAssumptions(
      sanitized,
      input.source_type,
      verificationStatus
    );
    const normalizedPubDate = normalizeIsoDate(input.published_at);
    const cleanedClaim = input.extracted_claim
      ? sanitizeUntrustedText(input.extracted_claim).sanitized.slice(0, 220)
      : extractDefaultClaim(sanitized);

    const newEv: EvidenceFinding = {
      id: newId('ev'),
      project_id: input.project_id,
      finding: sanitized,
      source: input.source,
      source_title: input.source_title,
      source_type: input.source_type,
      published_at: normalizedPubDate,
      retrieved_at: new Date().toISOString(),
      expires_at: input.expires_at,
      staleness_status: 'fresh',
      reliability: Math.max(0, Math.min(1, input.reliability)),
      confidence: Math.max(0, Math.min(1, input.confidence)),
      relevance: Math.max(0, Math.min(1, input.relevance)),
      supporting_evidence: [],
      contradictory_evidence: [],
      linked_claim_ids: [],
      verification_status: verificationStatus,
      epistemic_class: input.epistemic_class,
      content_hash: contentHash,
      taint_level: defaultTaint,
      sanitized_directives_count: neutralizedCount,
      extracted_claim: cleanedClaim,
      numerical_assumption_status: numericCheck.status,
      unsupported_numbers: numericCheck.unsupported_numbers,
    };

    if (neutralizedCount > 0) {
      this.store.addAlert({
        project_id: input.project_id,
        severity: 'warning',
        category: 'prompt_injection_defense',
        message: `Neutralized ${neutralizedCount} untrusted directive(s) from source '${input.source}'.`,
      });
      this.store.logActivity({
        project_id: input.project_id,
        category: 'prompt_injection_defense',
        severity: 'warning',
        actor: 'system',
        message: `Sanitized ${neutralizedCount} injection directive(s) from '${input.source}'.`,
        linked_entity_type: 'evidence',
        linked_entity_id: newEv.id,
      });
    }

    const lowerNew = sanitized.toLowerCase();
    const newTokens = new Set(
      lowerNew
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 5)
    );
    const matchesCue = (text: string, cues: string[]) => cues.some((c) => text.includes(c));
    const newNeg = matchesCue(lowerNew, NEGATION_CUES);
    const newPos =
      matchesCue(lowerNew, POSITIVE_CUES) &&
      !NEGATION_CUES.some((n) => n.startsWith('not ') && lowerNew.includes(n));

    const newContradictions: ContradictionRecord[] = [];
    for (const old of existing) {
      if (old.content_hash === contentHash) continue;
      const lowerOld = old.finding.toLowerCase();
      const oldTokens = lowerOld
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 5);
      const overlap = oldTokens.filter((t) => newTokens.has(t)).length;
      const sameSource = old.source === newEv.source;
      const oldNeg = matchesCue(lowerOld, NEGATION_CUES);
      const oldPos =
        matchesCue(lowerOld, POSITIVE_CUES) &&
        !NEGATION_CUES.some((n) => n.startsWith('not ') && lowerOld.includes(n));

      const opposingPolarity =
        (newNeg && oldPos) || (newPos && oldNeg) || (sameSource && newNeg !== oldNeg);
      if (opposingPolarity && (sameSource || overlap >= 2)) {
        old.verification_status = 'contradicted';
        if (!old.contradictory_evidence.includes(newEv.id)) {
          old.contradictory_evidence.push(newEv.id);
        }
        newEv.verification_status = 'contradicted';
        if (!newEv.contradictory_evidence.includes(old.id)) {
          newEv.contradictory_evidence.push(old.id);
        }
        this.store.saveEvidence(old);

        // Auto-spawn a high-EVOI re-verification question
        const reverifyQ: ResearchQuestion = {
          id: newId('rq'),
          project_id: input.project_id,
          question: `Resolve contradiction between ${old.id} and ${newEv.id} regarding: "${sanitized.slice(0, 80)}"`,
          uncertainty_category: 'rules',
          expected_value_of_info: 0.92,
          strategic_impact_score: 0.95,
          status: 'open',
          linked_evidence_ids: [old.id, newEv.id],
          created_at: new Date().toISOString(),
        };
        this.store.saveQuestion(reverifyQ);

        const rec: ContradictionRecord = {
          id: newId('ctr'),
          project_id: input.project_id,
          evidence_a_id: old.id,
          evidence_b_id: newEv.id,
          conflict_type:
            old.epistemic_class === 'official_rule' || newEv.epistemic_class === 'official_rule'
              ? 'rule_polarity'
              : 'source_disagreement',
          severity:
            old.epistemic_class === 'official_rule' || newEv.epistemic_class === 'official_rule'
              ? 'high'
              : 'medium',
          summary: `Opposing polarity detected between "${old.finding.slice(0, 70)}" and "${sanitized.slice(0, 70)}".`,
          resolution_status: 'open',
          reverification_question_id: reverifyQ.id,
          detected_at: new Date().toISOString(),
        };
        this.store.saveContradiction(rec);
        newContradictions.push(rec);
      }
    }

    this.store.saveEvidence(newEv);

    if (newContradictions.length > 0) {
      this.store.addAlert({
        project_id: input.project_id,
        severity: 'warning',
        category: 'contradiction_detected',
        message: `Detected ${newContradictions.length} contradiction(s). Both records preserved; re-verification question scheduled.`,
      });
      this.store.logActivity({
        project_id: input.project_id,
        category: 'contradiction_detected',
        severity: 'warning',
        actor: 'system',
        message: `Created ${newContradictions.length} contradiction record(s) linked to ${newEv.id}.`,
        linked_entity_type: 'contradiction',
        linked_entity_id: newContradictions[0].id,
      });
    }

    return {
      evidence: newEv,
      contradictionsFound: newContradictions.length,
      contradictions: newContradictions,
    };
  }

  resolveContradiction(
    projectId: string,
    contradictionId: string,
    resolution: ContradictionRecord['resolution_status'],
    rationale?: string
  ): ContradictionRecord | undefined {
    const rec = this.store.listContradictions(projectId).find((c) => c.id === contradictionId);
    if (!rec) return undefined;
    rec.resolution_status = resolution;
    rec.resolution_rationale = rationale;
    rec.resolved_at = new Date().toISOString();
    this.store.saveContradiction(rec);

    const evidenceList = this.store.listEvidence(projectId);
    const evA = evidenceList.find((e) => e.id === rec.evidence_a_id);
    const evB = evidenceList.find((e) => e.id === rec.evidence_b_id);

    if (resolution === 'resolved_a' && evA && evB) {
      evA.verification_status = 'verified';
      evB.verification_status = 'expired';
      this.store.saveEvidence(evA);
      this.store.saveEvidence(evB);
    } else if (resolution === 'resolved_b' && evA && evB) {
      evB.verification_status = 'verified';
      evA.verification_status = 'expired';
      this.store.saveEvidence(evA);
      this.store.saveEvidence(evB);
    } else if (resolution === 'scoped_both' && evA && evB) {
      evA.verification_status = 'verified';
      evB.verification_status = 'verified';
      this.store.saveEvidence(evA);
      this.store.saveEvidence(evB);
    }

    if (rec.reverification_question_id) {
      const rq = this.store
        .listQuestions(projectId)
        .find((q) => q.id === rec.reverification_question_id);
      if (rq) {
        rq.status = resolution === 'unresolvable' ? 'unresolvable' : 'resolved';
        rq.resolution_summary = `Contradiction marked ${resolution}. ${rationale ?? ''}`.trim();
        this.store.saveQuestion(rq);
      }
    }

    this.store.logActivity({
      project_id: projectId,
      category: 'contradiction_resolved',
      severity: 'info',
      actor: 'operator',
      message: `Resolved contradiction ${contradictionId} as '${resolution}'.`,
      linked_entity_type: 'contradiction',
      linked_entity_id: contradictionId,
    });

    return rec;
  }

  async runAutonomousWebResearch(
    project: Project,
    customQuery?: string
  ): Promise<{ added: EvidenceFinding[]; summary: string; sources: Array<{ url: string; title?: string }> }> {
    const openQuestions = this.store
      .listQuestions(project.id)
      .filter((q) => q.status === 'open')
      .slice(0, 3);

    const queryFocus =
      customQuery?.trim() ||
      openQuestions.map((q) => q.question).join(' ') ||
      `Rules, competitive dynamics, scoring mechanics, and winning strategies for ${project.name}`;

    const useUrlContext = Boolean(project.reference_url && isValidPublicUrl(project.reference_url));
    const tools: Array<{ type: 'google_search' } | { type: 'url_context' }> = useUrlContext
      ? [{ type: 'google_search' }, { type: 'url_context' }]
      : [{ type: 'google_search' }];

    const result = await this.router.invoke({
      task_id: `${project.id}_research_${newId('q')}`,
      project_id: project.id,
      endpoint_id: 'research-scout',
      profile: 'deep',
      system_instruction: this.prompts.resolve('research_scout'),
      input: [
        `Current Date: ${new Date().toISOString().slice(0, 10)} (prioritize current and upcoming deadlines/rules; explicitly flag expired dates from prior seasons/years).`,
        `Competition: ${project.name}`,
        `Description: ${project.description}`,
        project.rules_text ? `Known rules:\n${project.rules_text}` : 'Known rules: Not yet provided.',
        project.competitor_profiles && project.competitor_profiles.length > 0
          ? `Documented Competitor Profiles:\n${project.competitor_profiles
              .map(
                (cp) =>
                  `- ${cp.name} [${cp.threat_level} threat] | Capabilities: ${cp.capabilities.join(', ') || 'TBD'} | Incentives: ${cp.incentives || 'TBD'} | Likely responses: ${cp.likely_responses.join(', ') || 'TBD'}`
              )
              .join('\n')}`
          : project.competitors.length > 0
            ? `Competitors: ${project.competitors.join(', ')}`
            : 'Competitors: Unknown (identify real named competitors and documented capabilities).',
        useUrlContext ? `Reference URL to inspect: ${project.reference_url}` : '',
        `Research focus: ${queryFocus}`,
        'For each bullet include source URL, publication date (YYYY-MM-DD or "date unknown"), extracted factual claim, and explicitly mark any unverified numerical figure as [UNSUPPORTED ESTIMATE].',
      ]
        .filter(Boolean)
        .join('\n\n'),
      tools,
      max_retries: 0,
    });

    project.budget.web_fetches_used = (project.budget.web_fetches_used ?? 0) + 1;
    this.store.saveProject(project);

    const lines = result.text
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim())
      .filter((l) => l.length > 25)
      .slice(0, 6);

    const added: EvidenceFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
      const sourceObj = result.sources[i] ?? result.sources[0];
      const sourceUrl =
        sourceObj?.url ??
        (useUrlContext && project.reference_url
          ? project.reference_url
          : 'google_search_grounding');
      const isRule = /rule|score|penalt|tie-?break|eligib|deadline|limit|allocat/i.test(lines[i]);
      const pubMatch = lines[i].match(/\b(20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))\b/);
      const hasUnsupportedFlag = /\[unsupported estimate\]/i.test(lines[i]);
      const { evidence } = this.ingestEvidence({
        project_id: project.id,
        finding: lines[i],
        source: sourceUrl,
        source_title: sourceObj?.title ?? (useUrlContext ? 'Reference URL' : 'Grounded Web Search'),
        source_type: sourceObj?.url ? 'web_search' : 'model_synthesis',
        published_at: pubMatch ? pubMatch[1] : undefined,
        extracted_claim: extractDefaultClaim(lines[i]),
        reliability: sourceObj?.url ? 0.82 : 0.64,
        confidence: sourceObj?.url ? (hasUnsupportedFlag ? 0.55 : 0.78) : 0.55,
        relevance: 0.85,
        epistemic_class: isRule ? 'official_rule' : hasUnsupportedFlag ? 'statistical_estimate' : 'empirical_observation',
        verification_status: sourceObj?.url && !hasUnsupportedFlag ? 'verified' : 'unverified',
        taint_level: 'untrusted_external',
      });
      added.push(evidence);
    }

    for (const q of openQuestions) {
      q.status = added.length > 0 ? 'resolved' : 'investigating';
      q.linked_evidence_ids = added.map((a) => a.id);
      q.resolution_summary =
        added.length > 0
          ? `Addressed via ${added.length} grounded finding(s) from autonomous search.`
          : 'No actionable findings returned.';
      this.store.saveQuestion(q);
    }

    this.store.logActivity({
      project_id: project.id,
      category: 'research_completed',
      severity: 'info',
      actor: 'autonomous_agent',
      message: `Grounded web research added ${added.length} evidence finding(s) (${result.sources.length} source URLs).`,
    });

    return {
      added,
      summary: result.text,
      sources: result.sources,
    };
  }

  async fetchAndIngestUrl(
    project: Project,
    rawUrl: string
  ): Promise<{
    added: EvidenceFinding[];
    contradictionsFound: number;
    finalUrl: string;
    title?: string;
    httpStatus?: number;
    neutralizedCount: number;
  }> {
    const page = await fetchPublicWebPage(rawUrl);
    if (!page.ok) {
      throw new Error(page.error || 'Failed to fetch the requested web page.');
    }

    project.budget.web_fetches_used = (project.budget.web_fetches_used ?? 0) + 1;
    this.store.saveProject(project);

    const snippets = extractFindingsFromText(page.text, 5);
    const added: EvidenceFinding[] = [];
    let contradictionsFound = 0;

    for (const snippet of snippets) {
      const isRule = /rule|scor|penalt|tie-?break|eligib|deadline|limit|allocat|prohibit|ban|requir/i.test(
        snippet
      );
      const res = this.ingestEvidence({
        project_id: project.id,
        finding: snippet,
        source: page.finalUrl,
        source_title: page.title || new URL(page.finalUrl).hostname,
        source_type: 'official_url',
        published_at: page.publishedAt,
        extracted_claim: extractDefaultClaim(snippet),
        reliability: 0.85,
        confidence: 0.8,
        relevance: 0.86,
        epistemic_class: isRule ? 'official_rule' : 'empirical_observation',
        verification_status: 'verified',
        taint_level: 'untrusted_external',
      });
      added.push(res.evidence);
      contradictionsFound += res.contradictionsFound;
    }

    this.store.logActivity({
      project_id: project.id,
      category: 'url_fetched',
      severity: 'info',
      actor: 'operator',
      message: `Fetched '${page.title || page.finalUrl}' and ingested ${added.length} evidence finding(s)${
        page.neutralizedCount > 0 ? ` (${page.neutralizedCount} directive pattern(s) neutralized)` : ''
      }.`,
    });

    return {
      added,
      contradictionsFound,
      finalUrl: page.finalUrl,
      title: page.title,
      httpStatus: page.httpStatus,
      neutralizedCount: page.neutralizedCount,
    };
  }

  async verifyEvidenceCitation(
    projectId: string,
    evidenceId: string,
    pageCache?: Map<string, FetchedWebPage>
  ): Promise<{ evidence: EvidenceFinding; check: EvidenceCitationCheck } | undefined> {
    const ev = this.store.getEvidence(projectId, evidenceId);
    if (!ev) return undefined;

    const checkedAt = new Date().toISOString();
    const isHttp = /^https?:\/\//i.test(ev.source.trim());
    if (!isHttp) {
      const check: EvidenceCitationCheck = {
        status: 'unreachable',
        checked_at: checkedAt,
        keyword_overlap_pct: 0,
        matched_numbers: [],
        missing_numbers: extractCitationNumbers(ev.finding),
        note: 'Source is not a fetchable public web URL.',
      };
      ev.citation_check = check;
      this.store.saveEvidence(ev);
      return { evidence: ev, check };
    }

    const cacheKey = ev.source.trim();
    let page = pageCache?.get(cacheKey);
    if (!page) {
      page = await fetchPublicWebPage(cacheKey);
      pageCache?.set(cacheKey, page);
    }

    if (!page.ok) {
      const check: EvidenceCitationCheck = {
        status: 'unreachable',
        checked_at: checkedAt,
        http_status: page.httpStatus,
        keyword_overlap_pct: 0,
        matched_numbers: [],
        missing_numbers: extractCitationNumbers(ev.finding),
        note: page.error || 'Could not retrieve source page.',
      };
      ev.citation_check = check;
      this.store.saveEvidence(ev);
      return { evidence: ev, check };
    }

    const pageLower = page.text.toLowerCase();
    const pageFlatNums = pageLower.replace(/,/g, '');
    const numbers = extractCitationNumbers(ev.finding);
    const matchedNumbers: string[] = [];
    const missingNumbers: string[] = [];
    for (const num of numbers) {
      const normalized = num.toLowerCase().replace(/,/g, '');
      if (pageLower.includes(num.toLowerCase()) || pageFlatNums.includes(normalized)) {
        matchedNumbers.push(num);
      } else {
        missingNumbers.push(num);
      }
    }

    const keywords = Array.from(
      new Set(
        ev.finding
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 4 && !CITATION_STOPWORDS.has(w))
      )
    );
    const matchedKeywords = keywords.filter((kw) => pageLower.includes(kw));
    const overlapPct =
      keywords.length > 0 ? Math.round((matchedKeywords.length / keywords.length) * 100) : 0;

    // Pick best matching snippet from the fetched page
    const sentences = page.text.split(/(?<=[.!?])\s+/).filter((s) => s.length >= 25);
    let bestSnippet = '';
    let bestScore = -1;
    for (const s of sentences) {
      const sl = s.toLowerCase();
      let score = 0;
      for (const kw of matchedKeywords) {
        if (sl.includes(kw)) score += 2;
      }
      for (const mn of matchedNumbers) {
        if (sl.includes(mn.toLowerCase())) score += 3;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSnippet = s;
      }
    }
    const snippet = bestSnippet ? bestSnippet.slice(0, 220) : page.text.slice(0, 220);

    let status: EvidenceCitationCheck['status'] = 'unmatched';
    if (missingNumbers.length === 0 && overlapPct >= 55) {
      status = 'matched';
    } else if (matchedNumbers.length > 0 || overlapPct >= 28) {
      status = 'partial';
    }

    const note =
      status === 'matched'
        ? `Confirmed on source page (${overlapPct}% keyword match${numbers.length ? `, ${matchedNumbers.length}/${numbers.length} numbers found` : ''}).`
        : status === 'partial'
          ? `Partial support (${overlapPct}% keyword match${missingNumbers.length ? `; missing ${missingNumbers.join(', ')}` : ''}).`
          : `Low overlap (${overlapPct}% keyword match) — review source manually.`;

    const check: EvidenceCitationCheck = {
      status,
      checked_at: checkedAt,
      http_status: page.httpStatus,
      keyword_overlap_pct: overlapPct,
      matched_numbers: matchedNumbers,
      missing_numbers: missingNumbers,
      snippet: snippet || undefined,
      note,
    };

    ev.citation_check = check;
    if (!ev.source_title && page.title) {
      ev.source_title = page.title;
    }
    if (!ev.published_at && page.publishedAt) {
      ev.published_at = page.publishedAt;
    }
    const recomputed = detectNumericalAssumptions(
      ev.finding,
      ev.source_type,
      ev.verification_status,
      check
    );
    ev.numerical_assumption_status = recomputed.status;
    ev.unsupported_numbers = recomputed.unsupported_numbers;
    this.store.saveEvidence(ev);
    return { evidence: ev, check };
  }

  async verifyAllCitations(
    projectId: string,
    limit = 8
  ): Promise<{ checked: number; matched: number; partial: number; unmatched: number; unreachable: number }> {
    const items = this.store
      .listEvidence(projectId)
      .filter((e) => /^https?:\/\//i.test(e.source.trim()))
      .slice(0, Math.max(1, Math.min(20, limit)));

    const cache = new Map<string, FetchedWebPage>();
    const counts = { checked: 0, matched: 0, partial: 0, unmatched: 0, unreachable: 0 };
    for (const ev of items) {
      const res = await this.verifyEvidenceCitation(projectId, ev.id, cache);
      if (!res) continue;
      counts.checked += 1;
      counts[res.check.status] += 1;
    }

    this.store.logActivity({
      project_id: projectId,
      category: 'citation_check',
      severity: 'info',
      actor: 'operator',
      message: `Checked ${counts.checked} citation(s): ${counts.matched} matched, ${counts.partial} partial, ${counts.unmatched} unmatched, ${counts.unreachable} unreachable.`,
    });

    return counts;
  }
}
