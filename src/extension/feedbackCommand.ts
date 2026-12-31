// CodeRoof: Send Feedback… — asks what it is and for a sentence, then opens a filled-in GitHub form or copies the text.
// CodeRoof itself sends nothing: the person presses the last button on GitHub, or pastes the text.

import * as vscode from 'vscode';
import { Feedback, FeedbackKind, feedbackMessage, feedbackUrl } from '../core/feedback';

const KINDS: (vscode.QuickPickItem & { about: FeedbackKind; ask: string })[] = [
  { about: 'problem', label: '$(bug) Something does not work', ask: 'What did you do, and what happened?' },
  { about: 'false-alarm', label: '$(warning) CodeRoof said something wrong', ask: 'What did CodeRoof say, and what is really true?' },
  { about: 'idea', label: '$(lightbulb) I have an idea', ask: 'What would help you?' },
  { about: 'praise', label: '$(heart) I like it', ask: 'What was useful? What did it find?' },
];

export function registerFeedbackCommand(context: vscode.ExtensionContext): void {
  context.subscriptions.push(vscode.commands.registerCommand('coderoof.sendFeedback', async () => {
    const kind = await vscode.window.showQuickPick(KINDS, { title: 'CodeRoof: Send Feedback (1/3)', placeHolder: 'What is it about?' });
    if (!kind) return;
    const text = await vscode.window.showInputBox({
      title: 'CodeRoof: Send Feedback (2/3)', prompt: `${kind.ask} Please no passwords or private code.`, ignoreFocusOut: true,
    });
    if (text === undefined) return;
    const f: Feedback = {
      kind: kind.about, text, version: String(context.extension.packageJSON.version),
      editor: `${vscode.env.appName} ${vscode.version}`, system: process.platform,
    };
    const where = await vscode.window.showQuickPick([
      { id: 'github', label: '$(github) Open the filled-in form on GitHub', detail: 'Everybody can read it. You need a GitHub account, and you press the last button yourself.' },
      { id: 'copy', label: '$(copy) Copy the text', detail: 'For WhatsApp, a mail or a chat with the developer.' },
    ], { title: 'CodeRoof: Send Feedback (3/3)', placeHolder: 'Added to your text: the versions of CodeRoof and the editor, and your system. No code.', ignoreFocusOut: true });
    if (!where) return;

    if (where.id === 'copy') {
      await vscode.env.clipboard.writeText(feedbackMessage(f));
      void vscode.window.showInformationMessage('CodeRoof: copied. Paste it into a chat or a mail to the developer. Thank you!');
      return;
    }
    const { url, cut } = feedbackUrl(f);
    // The plain text of the address: a Uri object would change "&" and "#" inside the person's text.
    const opened = await vscode.env.openExternal(url as unknown as vscode.Uri);
    if (opened && !cut) return;
    await vscode.env.clipboard.writeText(feedbackMessage(f));
    void vscode.window.showInformationMessage(opened
      ? 'CodeRoof: your text was too long for the form, so its end is missing there. The whole text is copied: paste it into the form.'
      : 'CodeRoof: the browser did not open. Your text is copied, so you can send it in another way.');
  }));
}
