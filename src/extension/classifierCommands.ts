import * as os from 'os';
import * as vscode from 'vscode';
import { CODEROOF_AI } from '../core/cloud/switch';
import { classifyWithLlm } from '../core/classifier/llm';
import { classifyByRules } from '../core/classifier/rules';
import { ClassifierService } from './classifierService';
import { LedgerService } from './ledgerService';

const LM_STUDIO_URL = 'http://localhost:1234/v1';
const OLLAMA_URL = 'http://localhost:11434/v1';

export function registerClassifierCommands(
  context: vscode.ExtensionContext,
  classifier: ClassifierService,
  ledger: () => LedgerService | undefined,
  log: (m: string) => void,
  refresh: () => Promise<void>,
) {
  const account = classifier.account;
  const conf = () => vscode.workspace.getConfiguration('coderoof');
  const set = (key: string, value: unknown) => conf().update(key, value, vscode.ConfigurationTarget.Global);
  const rerun = () => { const l = ledger(); if (l) void classifier.run(l); };

  /** Old buttons and shortcuts: without CodeRoof AI there is nothing to sign in to, so they lead to the user's own AI. */
  const noAccounts = () => { if (!CODEROOF_AI) void vscode.commands.executeCommand('coderoof.setVerifyKey'); return !CODEROOF_AI; };

  /** Sign in (if needed) and ask for consent (if needed). True when CodeRoof AI can be used. */
  const ensureCloud = async (): Promise<boolean> => {
    if ((await account.state()) === 'signed-out' && !(await account.signIn())) return false;
    return account.askConsent();
  };

  context.subscriptions.push(
    // One picker for the levels, with a RAM hint for weak PCs.
    vscode.commands.registerCommand('coderoof.chooseClassifier', async () => {
      const ramGb = Math.round(os.totalmem() / 1024 ** 3);
      const lowRam = ramGb < 8;
      const signedIn = account.info();
      const pick = await vscode.window.showQuickPick([
        { label: '$(sparkle) Auto (recommended)', description: CODEROOF_AI ? 'Rules → local AI if running → CodeRoof AI if signed in' : 'Rules, then a local AI if one is running', mode: 'auto' },
        { label: '$(law) Rules only', description: lowRam ? `No AI — best for this PC (${ramGb} GB RAM)` : 'No AI, instant, works on any PC', mode: 'rules' },
        { label: '$(server) Local AI — LM Studio', description: `${LM_STUDIO_URL} · nothing leaves your PC`, mode: 'local', url: LM_STUDIO_URL },
        { label: '$(server) Local AI — Ollama', description: `${OLLAMA_URL} · nothing leaves your PC`, mode: 'local', url: OLLAMA_URL },
        ...(CODEROOF_AI ? [{
          label: '$(cloud) CodeRoof AI (cloud)',
          description: signedIn ? `${account.describe()} · code & secrets removed first` : 'For weak PCs · needs a free CodeRoof account',
          mode: 'cloud',
        }] : []),
        { label: '$(circle-slash) Off', description: 'Every answer stays Open until you decide', mode: 'off' },
      ], { title: `CodeRoof: how should answers be auto-labelled? (this PC: ${ramGb} GB RAM)` });
      if (!pick) return;
      if (pick.mode === 'cloud' && !(await ensureCloud())) {
        vscode.window.showInformationMessage('CodeRoof: CodeRoof AI not turned on — your previous setting is kept.');
        return;
      }
      await set('classifier.mode', pick.mode);
      if (pick.url) await set('local.baseUrl', pick.url);
      await refresh();
      vscode.commands.executeCommand('coderoof.testClassifier');
    }),

    vscode.commands.registerCommand('coderoof.signIn', async () => {
      if (noAccounts()) return;
      if (!(await account.signIn())) return;
      await account.askConsent();
      await refresh();
      rerun();
    }),

    vscode.commands.registerCommand('coderoof.signOut', async () => {
      if (noAccounts()) return;
      if (!account.info()) { vscode.window.showInformationMessage('CodeRoof: you are not signed in.'); return; }
      await account.signOut();
      await refresh();
      vscode.window.showInformationMessage('CodeRoof: signed out. Rules and local AI keep working.');
    }),

    // Plan, today's usage and shortcuts to the website.
    // W6: switch between the server on this laptop and the live one (Render + Vercel). Each server has its own sign-in.
    vscode.commands.registerCommand('coderoof.chooseServer', async () => {
      if (noAccounts()) return;
      const cfg = vscode.workspace.getConfiguration('coderoof');
      const LOCAL = { server: 'http://localhost:8080', website: 'http://localhost:5173' };
      const saved = context.globalState.get<{ server: string; website: string }>('coderoof.liveServer');
      const now = { server: account.serverUrl(), website: account.websiteUrl() };
      const pick = await vscode.window.showQuickPick([
        { label: '$(device-desktop) This laptop', description: `${LOCAL.server} · ${LOCAL.website}`, id: 'local' },
        ...(saved ? [{ label: '$(globe) Live (internet)', description: `${saved.server} · ${saved.website}`, id: 'live' }] : []),
        { label: saved ? '$(edit) Change the live addresses…' : '$(globe) Live (internet) — enter the addresses…', id: 'edit' },
      ], { title: `CodeRoof server — now: ${now.server}` });
      if (!pick) return;
      let target = pick.id === 'local' ? LOCAL : saved;
      if (pick.id === 'edit') {
        const clean = (v: string) => v.trim().replace(/\/+$/, '');
        const valid = (v: string) => (/^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(clean(v)) ? null : 'Enter the full address, starting with https:// (copy it from the Vercel or Render page)');
        const website = await vscode.window.showInputBox({ title: 'Live CodeRoof website (Vercel)', value: saved?.website ?? 'https://', prompt: 'The address Vercel shows for the site, e.g. coderoof.vercel.app (keep https:// in front)', validateInput: valid, ignoreFocusOut: true });
        if (!website) return;
        const server = await vscode.window.showInputBox({ title: 'Live CodeRoof server (Render)', value: saved?.server ?? 'https://', prompt: 'The address Render shows for the backend, e.g. coderoof-backend.onrender.com (keep https:// in front)', validateInput: valid, ignoreFocusOut: true });
        if (!server) return;
        target = { server: clean(server), website: clean(website) };
        await context.globalState.update('coderoof.liveServer', target);
      }
      if (!target) return;
      await cfg.update('cloud.serverUrl', target.server, vscode.ConfigurationTarget.Global);
      await cfg.update('cloud.websiteUrl', target.website, vscode.ConfigurationTarget.Global);
      await refresh();
      log(`CodeRoof server set to ${target.server} (website ${target.website}).`);
      const next = account.info()
        ? `CodeRoof now uses ${target.server}. You are signed in there.`
        : `CodeRoof now uses ${target.server}. Sign in to use CodeRoof AI there (each server has its own account).`;
      const p2 = await vscode.window.showInformationMessage(next, ...(account.info() ? [] : ['Sign In']));
      if (p2) await vscode.commands.executeCommand('coderoof.signIn');
    }),

    vscode.commands.registerCommand('coderoof.account', async () => {
      if (noAccounts()) return;
      if (!account.info()) {
        const p = await vscode.window.showInformationMessage(
          'CodeRoof: sign in with your CodeRoof account to use CodeRoof AI (free daily labels, no API key needed).', 'Sign In');
        if (p) await vscode.commands.executeCommand('coderoof.signIn');
        return;
      }
      await account.refresh();
      const i = account.info();
      if (!i) return;
      const u = i.usage;
      type Item = vscode.QuickPickItem & { run?: () => unknown };
      const items: Item[] = [
        { label: `$(account) ${i.user.name} — ${i.user.email}`, description: `${i.user.planLabel} plan` },
        ...(u ? [{ label: `$(graph) ${u.used} / ${u.limit} CodeRoof AI labels used today`, description: `resets ${new Date(u.resetsAt).toLocaleString()}` }] : []),
        { label: '', kind: vscode.QuickPickItemKind.Separator },
        { label: '$(link-external) Open my dashboard', run: () => vscode.env.openExternal(vscode.Uri.parse(`${account.websiteUrl()}/#/dashboard`)) },
        { label: '$(rocket) Upgrade plan…', run: () => vscode.env.openExternal(vscode.Uri.parse(`${account.websiteUrl()}/#/plans`)) },
        account.hasConsent()
          ? { label: '$(shield) Stop sending data to CodeRoof AI', description: 'withdraw consent', run: () => account.revokeConsent() }
          : { label: '$(shield) Allow CodeRoof AI…', description: 'shows exactly what is sent', run: () => account.askConsent() },
        { label: '$(sign-out) Sign out', run: () => vscode.commands.executeCommand('coderoof.signOut') },
      ];
      const pick = await vscode.window.showQuickPick(items, { title: 'CodeRoof account' });
      await pick?.run?.();
      await refresh();
    }),

    // Shows what is active and runs one sample through it.
    vscode.commands.registerCommand('coderoof.testClassifier', async () => {
      await classifier.checkLocal(true);
      const active = await classifier.describeActive();
      await refresh();
      const sampleAnswer = 'Use `new StringBuilder(str).reverse().toString()` to reverse a string in Java.';
      const sampleNext = 'hmm, what about strings with emojis?';
      const lines = [`Auto-labelling: ${active}`];
      const rules = classifyByRules('thanks, works!');
      lines.push(`Rules test ("thanks, works!") → ${rules?.status} ${Math.round((rules?.confidence ?? 0) * 100)}%`);

      const local = await classifier.checkLocal();
      const mode = classifier.mode();
      if ((mode === 'auto' || mode === 'local') && local.reachable) {
        const started = Date.now();
        const v = await classifyWithLlm(classifier.localConfig(), sampleAnswer, sampleNext);
        lines.push(v
          ? `Local AI test → ${v.status} ${Math.round(v.confidence * 100)}% in ${((Date.now() - started) / 1000).toFixed(1)}s ("${v.reason}")`
          : 'Local AI test → no usable answer (is a chat model loaded in LM Studio / Ollama?)');
      } else if (mode === 'local') {
        lines.push(`Local AI: not reachable at ${classifier.localConfig().baseUrl} (start the server in LM Studio → Developer, or run Ollama).`);
      }

      if (mode === 'auto' || mode === 'cloud') {
        const st = await account.state();
        if (st === 'ready') {
          const started = Date.now();
          const r = await classifier.askCloud(sampleAnswer, sampleNext); // sample text only — not logged as project data
          lines.push(r.kind === 'ok'
            ? `CodeRoof AI test → ${r.verdict.status} ${Math.round(r.verdict.confidence * 100)}% in ${((Date.now() - started) / 1000).toFixed(1)}s (${r.usage ? `${r.usage.used}/${r.usage.limit} today` : ''})`
            : r.kind === 'limit' ? `CodeRoof AI: ${r.message}`
            : r.kind === 'unauthorized' ? 'CodeRoof AI: signed out — sign in again'
            : `CodeRoof AI test failed: ${r.message}`);
        } else if (mode === 'cloud' || st !== 'signed-out') {
          lines.push(st === 'signed-out' ? 'CodeRoof AI: not signed in (CodeRoof: Sign In).'
            : st === 'no-consent' ? 'CodeRoof AI: not allowed yet (CodeRoof: Account → Allow CodeRoof AI).'
            : `CodeRoof AI: daily limit reached (${account.describe()}).`);
        }
      }
      log(lines.join(' | '));
      vscode.window.showInformationMessage(lines.join('  •  '), 'Change…').then(p => {
        if (p) vscode.commands.executeCommand('coderoof.chooseClassifier');
      });
      rerun();
    }),
  );
}
