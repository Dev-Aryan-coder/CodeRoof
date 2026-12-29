// Cleans text before it is sent to ANY model. For Groq (cloud) this is what leaves the machine.

const SECRET_PATTERNS: [RegExp, string][] = [
  [/\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED_KEY]'],          // OpenAI / Stripe style
  [/\b(?:sk|pk|rk|whsec|rzp)_(?:live_|test_)?[A-Za-z0-9]{12,}\b/g, '[REDACTED_KEY]'],  // Stripe, Razorpay
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED_KEY]'],
  [/\bnpm_[A-Za-z0-9]{30,}\b/g, '[REDACTED_KEY]'],
  [/\bglpat-[A-Za-z0-9_-]{16,}/g, '[REDACTED_KEY]'],
  [/\bhf_[A-Za-z0-9]{25,}\b/g, '[REDACTED_KEY]'],
  [/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, '[REDACTED_KEY]'],
  [/\bgsk_[A-Za-z0-9]{20,}\b/g, '[REDACTED_KEY]'],                     // Groq
  [/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[REDACTED_KEY]'],                   // Google
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_KEY]'],                         // AWS
  [/\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, '[REDACTED_KEY]'],               // GitHub
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED_KEY]'],            // Slack
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 [REDACTED]'],
  // KEY=value / "password": "value" style
  [/\b([A-Za-z0-9_]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)[A-Za-z0-9_]*)(\s*[:=]\s*["']?)([^\s"',;]{4,})/gi, '$1$2[REDACTED]'],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s:/@]+:[^\s@/]+@/gi, '$1[REDACTED]@'],   // user:pass@ in URLs
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]'],
  [/\b[A-Fa-f0-9]{40,}\b/g, '[REDACTED_HEX]'],
];

/** Replaces fenced code blocks with a short placeholder — classification never needs the code itself. */
export function stripCodeBlocks(text: string): string {
  return text.replace(/```([\w+#.-]*)[^\n]*\n([\s\S]*?)```/g, (_m, lang: string, body: string) => {
    const lines = body.split('\n').filter(l => l.trim()).length;
    return `[code block: ${lines} line${lines === 1 ? '' : 's'}${lang ? `, ${lang}` : ''}]`;
  });
}

export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((t, [re, rep]) => t.replace(re, rep), text);
}

const NAMED_SECRET = /([A-Za-z0-9_]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)[A-Za-z0-9_]*["']?\s*(?:(?::\s*\w+\s*)?[:=][^"'`\n]{0,80}|["'\])]*\s*(?:\|\||\?\?)\s*))(["'`])([^"'`\n]{4,})\2/gi;
const GENERIC = 'password|passwd';
/** Hides secrets in code that is shown to a person, line for line. Unlike redactSecrets it keeps `token = readToken()`: only written-out values go. */
export function maskCode(text: string): string {
  const lines = text.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, m => '[REDACTED_PRIVATE_KEY]' + '\n'.repeat(m.split('\n').length - 1));
  return SECRET_PATTERNS.filter(([re]) => !re.source.includes(GENERIC)).reduce((t, [re, rep]) => t.replace(re, rep), lines).replace(NAMED_SECRET, '$1$2[HIDDEN]$2');
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1) + '…';
}

/** Full pipeline: code → placeholder, secrets → masked, then cut to `max` characters. */
export function sanitize(text: string, max = 500): string {
  return truncate(redactSecrets(stripCodeBlocks(text)).replace(/\n{3,}/g, '\n\n').trim(), max);
}
