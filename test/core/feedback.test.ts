import { describe, expect, it } from 'vitest';
import { Feedback, feedbackBody, feedbackMessage, feedbackTitle, feedbackUrl, ISSUES_URL, MAX_URL } from '../../src/core/feedback';

const f = (text: string, more: Partial<Feedback> = {}): Feedback =>
  ({ kind: 'problem', text, version: '0.14.1', editor: 'Antigravity 1.107.0', system: 'win32', ...more });

describe('Send feedback', () => {
  it('fills the GitHub form, and special characters arrive unchanged', () => {
    const text = 'Login & sign-up #3 = 100% wrong? a+b "x" नमस्ते 🙏\nsecond line';
    const { url, cut } = feedbackUrl(f(text));
    const u = new URL(url);
    expect(cut).toBe(false);
    expect(`${u.origin}${u.pathname}`).toBe(ISSUES_URL);
    expect(u.hash).toBe('');
    expect([...u.searchParams.keys()]).toEqual(['title', 'body']);
    expect(u.searchParams.get('title')).toBe('Problem: Login & sign-up #3 = 100% wrong? a+b "x" नमस्ते 🙏');
    expect(u.searchParams.get('body')).toBe(`${text}\n\n---\nCodeRoof 0.14.1 · Antigravity 1.107.0 · Windows`);
  });

  it('a long text is cut for the address at a whole character, and the message keeps all of it', () => {
    for (const text of ['x'.repeat(5000), '🙏'.repeat(2000), 'नमस्ते '.repeat(500)]) {
      const { url, cut } = feedbackUrl(f(text));
      expect(cut).toBe(true);
      expect(url.length).toBeLessThanOrEqual(MAX_URL);
      expect(url.length).toBeGreaterThan(MAX_URL - 60); // uses the space
      expect(new URL(url).searchParams.get('body')).toMatch(/…\n\n---\nCodeRoof 0\.14\.1/);
      expect(feedbackMessage(f(text))).toContain(text.trim());
    }
  });

  it('an empty text and half an emoji work too', () => {
    expect(feedbackTitle(f('  '))).toBe('Problem');
    expect(feedbackBody(f(''))).toContain('Please write here');
    expect(() => feedbackUrl(f('broken \ud83d paste'))).not.toThrow();
    expect(feedbackTitle(f('', { kind: 'false-alarm' }))).toBe('CodeRoof was wrong');
  });

  it('a key that was pasted by mistake never leaves in the title, the form or the message', () => {
    const key = 'sk-abcdefghijklmnopqrstuvwxyz123456';
    const x = f(`it fails with ${key}`);
    for (const out of [feedbackTitle(x), feedbackMessage(x), decodeURIComponent(feedbackUrl(x).url)]) expect(out).not.toContain(key);
  });
});
