// The user's own AI: the API keys in the secret store of the editor, or their Antigravity. One place for everything that needs an AI.

import * as vscode from 'vscode';
import { AiConfig, aiFromEnv, aiFromKeys, hostOf, services } from '../core/verify/ai';
import { CHECKS_A_DAY, countOwnAi, ownAi } from '../core/verify/ownAi';

export const KEYS = { groq: 'coderoof.verify.groqKey', openrouter: 'coderoof.verify.openrouterKey' } as const;

/** The API key that the user saved (or the environment has), or null. */
export async function keyAi(context: vscode.ExtensionContext): Promise<AiConfig | null> {
  return aiFromEnv() ?? aiFromKeys({ groq: await context.secrets.get(KEYS.groq), openrouter: await context.secrets.get(KEYS.openrouter) }, { first: context.globalState.get<string>('coderoof.verify.first') });
}

/** Which AI shall explain the files? Goes to the key input when there is none yet. Undefined = closed. */
export async function pickAi(context: vscode.ExtensionContext, root: string): Promise<AiConfig | undefined> {
  const own = ownAi(), left = CHECKS_A_DAY - countOwnAi(root);
  for (;;) {
    const key = await keyAi(context);
    const pick = await vscode.window.showQuickPick([
      own ? { label: '$(sparkle) My Antigravity AI', description: left > 0 ? 'no key needed' : 'enough for today', detail: 'Uses the limit of your Antigravity account, the same one as your chat', id: 'own' as const }
        : { label: '$(circle-slash) My Antigravity AI', description: 'not found', detail: 'The command line program of Antigravity (agy) is not installed on this computer', id: 'none' as const },
      ...(key ? [{ label: '$(key) My API key', description: services(key).map(hostOf).join(', then '), detail: 'Your code goes to this service, with your own key', id: 'key' as const }] : []),
      { label: key ? '$(edit) Change my API keys…' : '$(add) Add my API key…', description: 'Groq or OpenRouter', detail: 'Both have a free plan. The key stays in the secret store of the editor', id: 'add' as const },
    ], { title: 'CodeRoof: which AI shall explain your files?', ignoreFocusOut: true });
    if (!pick) return undefined;
    if (pick.id === 'own' && left > 0) return own!;
    if (pick.id === 'own') { void vscode.window.showInformationMessage(`CodeRoof: ${CHECKS_A_DAY} checks with your Antigravity AI today. That is enough, it needs some of its limit for your chat. An API key works at any time.`); return undefined; }
    if (pick.id === 'none') { void vscode.window.showWarningMessage('CodeRoof: the command line program of Antigravity (`agy`) was not found on this computer. An API key works too.'); return undefined; }
    if (pick.id === 'key') return key!;
    const saved = await vscode.commands.executeCommand<boolean>('coderoof.setVerifyKey', true);
    if (!saved) return undefined;
  }
}
