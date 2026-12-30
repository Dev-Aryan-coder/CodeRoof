// The user's CodeRoof account inside the IDE: sign in (device code), consent, plan usage and limits.
// The sign-in token is stored in the OS keychain (SecretStorage); account info is cached in globalState.

import * as os from 'os';
import * as vscode from 'vscode';
import { CODEROOF_AI } from '../core/cloud/switch';
import { CloudClient, CloudUsage, CloudUser } from '../core/cloud/client';

const TOKEN_SECRET = 'coderoof.accountToken';
const ACCOUNT_KEY = 'coderoof.account';
const CONSENT_KEY = 'coderoof.cloudConsent';
const LIMIT_KEY = 'coderoof.cloudLimitedUntil';

export interface AccountInfo { user: CloudUser; usage: CloudUsage | null; serverUrl: string }

/** What CodeRoof AI can do right now. */
export type CloudState = 'signed-out' | 'no-consent' | 'limited' | 'ready';

function cfg() { return vscode.workspace.getConfiguration('coderoof'); }

export class AccountService {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private limitNoticeShownFor = '';

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly log: (m: string) => void,
  ) {}

  serverUrl(): string { return cfg().get<string>('cloud.serverUrl', 'http://localhost:8080'); }
  websiteUrl(): string { return cfg().get<string>('cloud.websiteUrl', 'http://localhost:5173').replace(/\/+$/, ''); }
  client(): CloudClient { return new CloudClient(this.serverUrl()); }

  token(): Thenable<string | undefined> { return this.context.secrets.get(TOKEN_SECRET); }

  info(): AccountInfo | null {
    if (!CODEROOF_AI) return null;
    const i = this.context.globalState.get<AccountInfo>(ACCOUNT_KEY);
    // A sign-in belongs to one server; switching servers (local → live website) means signing in again.
    return i && i.serverUrl === this.serverUrl() ? i : null;
  }

  hasConsent(): boolean { return this.context.globalState.get<boolean>(CONSENT_KEY, false); }

  limitedUntil(): number { return this.context.globalState.get<number>(LIMIT_KEY, 0); }

  async state(): Promise<CloudState> {
    if (!CODEROOF_AI) return 'signed-out';
    if (!(await this.token()) || !this.info()) return 'signed-out';
    if (!this.hasConsent()) return 'no-consent';
    if (Date.now() < this.limitedUntil()) return 'limited';
    return 'ready';
  }

  /** One line for the status bar tooltip / test command. */
  describe(): string {
    const i = this.info();
    if (!i) return 'not signed in';
    const u = i.usage;
    return `${i.user.email}, ${i.user.planLabel} plan${u ? `, ${u.used}/${u.limit} today` : ''}`;
  }

  // ---- consent --------------------------------------------------------------------------------------

  /** Shown once before anything leaves the PC. */
  async askConsent(): Promise<boolean> {
    if (this.hasConsent()) return true;
    const pick = await vscode.window.showInformationMessage(
      'Allow CodeRoof AI?',
      {
        modal: true,
        detail:
          'To label an answer, CodeRoof sends a short excerpt to your CodeRoof server, which asks Groq:\n\n' +
          '• the first 500 characters of the AI answer — code blocks removed, keys/passwords/emails redacted\n' +
          '• the first 300 characters of your next message — cleaned the same way\n\n' +
          'Nothing else leaves your PC: no files, no code, no project names. Every request is logged in ' +
          '.coderoof/sent-log.jsonl so you can check. Each label uses 1 of your plan\'s daily labels.',
      },
      'Allow',
    );
    const ok = pick === 'Allow';
    await this.context.globalState.update(CONSENT_KEY, ok);
    this.log(ok ? 'CodeRoof AI: data-sharing consent given.' : 'CodeRoof AI: consent not given — CodeRoof AI stays off.');
    this.changed.fire();
    return ok;
  }

  async revokeConsent() {
    await this.context.globalState.update(CONSENT_KEY, false);
    this.log('CodeRoof AI: consent withdrawn — nothing will be sent.');
    this.changed.fire();
  }

  // ---- sign in / out ------------------------------------------------------------------------------

  /** Device-code sign-in: show a code, open the website, wait for the user to approve it there. */
  async signIn(): Promise<boolean> {
    const client = this.client();
    let start;
    try {
      start = await client.startDeviceLogin(`${vscode.env.appName} on ${os.hostname()}`);
    } catch (err) {
      vscode.window.showErrorMessage(
        `CodeRoof: can't reach the CodeRoof server at ${this.serverUrl()} — is it running? (${err instanceof Error ? err.message : err})`,
        'Open Settings',
      ).then(p => p && vscode.commands.executeCommand('workbench.action.openSettings', 'coderoof.cloud.serverUrl'));
      return false;
    }
    await vscode.env.clipboard.writeText(start.userCode);
    void vscode.env.openExternal(vscode.Uri.parse(start.verifyUrl));
    this.log(`Sign-in started — approve code ${start.userCode} at ${start.verifyUrl}`);

    const expires = Date.parse(start.expiresAt) || Date.now() + 10 * 60_000;
    const result = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `CodeRoof: approve code ${start.userCode} in your browser (copied)…`,
        cancellable: true,
      },
      async (progress, cancel) => {
        progress.report({ message: 'Waiting — log in on the website and click Approve.' });
        while (!cancel.isCancellationRequested && Date.now() < expires) {
          await new Promise(r => setTimeout(r, Math.max(1, start.intervalSec) * 1000));
          if (cancel.isCancellationRequested) break;
          let poll;
          try { poll = await client.pollDeviceLogin(start.deviceCode); } catch { continue; } // network blip — keep waiting
          if (poll.status === 'approved') return poll;
          if (poll.status !== 'pending') return poll.status;
        }
        return cancel.isCancellationRequested ? 'cancelled' : 'expired';
      },
    );

    if (typeof result === 'string') {
      if (result !== 'cancelled') vscode.window.showWarningMessage(`CodeRoof: sign-in ${result === 'denied' ? 'was denied on the website' : 'code expired — try again'}.`);
      return false;
    }
    await this.context.secrets.store(TOKEN_SECRET, result.token);
    await this.context.globalState.update(ACCOUNT_KEY, { user: result.user, usage: result.usage, serverUrl: this.serverUrl() } satisfies AccountInfo);
    await this.context.globalState.update(LIMIT_KEY, 0);
    this.log(`Signed in as ${result.user.email} (${result.user.planLabel}).`);
    this.changed.fire();
    vscode.window.showInformationMessage(`CodeRoof: signed in as ${result.user.email} — ${result.user.planLabel} plan, ${result.usage.limit} AI labels/day.`);
    return true;
  }

  async signOut() {
    const token = await this.token();
    if (token) await this.client().signOut(token);
    await this.clearLocal();
    this.log('Signed out of CodeRoof.');
  }

  private async clearLocal() {
    await this.context.secrets.delete(TOKEN_SECRET);
    await this.context.globalState.update(ACCOUNT_KEY, undefined);
    await this.context.globalState.update(LIMIT_KEY, 0);
    this.changed.fire();
  }

  /** Re-reads plan + usage (e.g. after upgrading on the website). Returns false if the sign-in is gone. */
  async refresh(): Promise<boolean> {
    if (!CODEROOF_AI) return false;
    const token = await this.token();
    if (!token) return false;
    try {
      const me = await this.client().me(token);
      if (!me) { await this.handleUnauthorized(); return false; }
      await this.context.globalState.update(ACCOUNT_KEY, { user: me.user, usage: me.usage, serverUrl: this.serverUrl() } satisfies AccountInfo);
      if (me.usage.remaining > 0) await this.context.globalState.update(LIMIT_KEY, 0); // upgraded or new day
      this.changed.fire();
      return true;
    } catch (err) {
      this.log(`Account refresh failed: ${err instanceof Error ? err.message : err}`);
      return true; // server offline — keep the sign-in
    }
  }

  // ---- results of classify calls ------------------------------------------------------------------

  async setUsage(usage: CloudUsage | null) {
    const i = this.info();
    if (!i || !usage) return;
    await this.context.globalState.update(ACCOUNT_KEY, { ...i, usage, user: { ...i.user, plan: usage.plan, planLabel: usage.planLabel } });
    this.changed.fire();
  }

  async markLimited(usage: CloudUsage | null, upgradeUrl: string | null, message: string) {
    const until = usage?.resetsAt ? Date.parse(usage.resetsAt) : Date.now() + 60 * 60_000;
    await this.context.globalState.update(LIMIT_KEY, until);
    await this.setUsage(usage);
    this.log(`CodeRoof AI limit reached — ${message} Resets ${new Date(until).toLocaleString()}.`);
    this.changed.fire();
    const key = String(until);
    if (this.limitNoticeShownFor === key) return;
    this.limitNoticeShownFor = key;
    const pick = await vscode.window.showWarningMessage(
      `CodeRoof AI: ${message} Rules keep working; answers they can't label wait until ${new Date(until).toLocaleTimeString()} — or upgrade.`,
      'Upgrade', 'Use Local AI…',
    );
    if (pick === 'Upgrade') void vscode.env.openExternal(vscode.Uri.parse(upgradeUrl ?? `${this.websiteUrl()}/#/plans`));
    if (pick === 'Use Local AI…') void vscode.commands.executeCommand('coderoof.chooseClassifier');
  }

  async handleUnauthorized() {
    await this.clearLocal();
    this.log('CodeRoof sign-in is no longer valid (signed out on the website?).');
    const pick = await vscode.window.showWarningMessage('CodeRoof: you were signed out. Sign in again to keep using CodeRoof AI.', 'Sign In');
    if (pick) void vscode.commands.executeCommand('coderoof.signIn');
  }

  dispose() { this.changed.dispose(); }
}
