// Runs the classifier chain after each capture and writes results to the shared ledger.

import * as fs from 'fs';
import * as vscode from 'vscode';
import { findCandidates, runChain } from '../core/classifier/chain';
import { classifyWithLlm, LlmConfig, listModels } from '../core/classifier/llm';
import { ClassifierMode, normalizeMode, Verdict } from '../core/classifier/types';
import { CODEROOF_AI } from '../core/cloud/switch';
import { ClassifyResult, cloudPayload } from '../core/cloud/client';
import { preview } from '../core/ledgerOps';
import { appendLog } from '../core/housekeeping';
import { coderoofPaths } from '../core/paths';
import { AccountService } from './accountService';
import { LedgerService } from './ledgerService';
import { STATUS_LABEL, STATUS_SYMBOL } from './ui/present';

/** Cap on AI calls per run, so a big catch-up never floods a slow PC or the user's daily CodeRoof AI labels. */
const MAX_MODEL_CALLS_PER_RUN = 20;

function cfg() { return vscode.workspace.getConfiguration('coderoof'); }

export class ClassifierService {
  private running = false;
  private again = false;
  private localStatus: { reachable: boolean; models: string[]; checkedAt: number } = { reachable: false, models: [], checkedAt: 0 };

  constructor(
    readonly account: AccountService,
    private readonly log: (m: string) => void,
  ) {}

  mode(): ClassifierMode { const m = normalizeMode(cfg().get<string>('classifier.mode', 'auto')); return m === 'cloud' && !CODEROOF_AI ? 'auto' : m; }
  threshold(): number { return cfg().get<number>('classifier.confidenceThreshold', 0.8); }

  localConfig(): LlmConfig {
    return {
      baseUrl: cfg().get<string>('local.baseUrl', 'http://localhost:1234/v1'),
      model: cfg().get<string>('local.model', ''),
      source: 'local',
      timeoutMs: 30000,
    };
  }

  // ---- Status ----------------------------------------------------------------------------------

  /** Is the local AI server up? Cached for 60 s. */
  async checkLocal(force = false) {
    if (!force && Date.now() - this.localStatus.checkedAt < 60_000) return this.localStatus;
    const models = await listModels(this.localConfig());
    this.localStatus = { reachable: models !== null, models: models ?? [], checkedAt: Date.now() };
    return this.localStatus;
  }

  private async cloudName(): Promise<string | null> {
    switch (await this.account.state()) {
      case 'ready': return `CodeRoof AI (${this.account.describe()})`;
      case 'limited': return `CodeRoof AI — daily limit reached (${this.account.describe()})`;
      case 'no-consent': return null;
      default: return null;
    }
  }

  /** Human description of what will actually be used right now (for tooltip / test command). */
  async describeActive(): Promise<string> {
    const m = this.mode();
    if (m === 'off') return 'Off — every answer stays Open until you decide';
    if (m === 'rules') return 'Rules only (no AI)';
    const cloud = await this.cloudName();
    if (m === 'cloud') {
      const st = await this.account.state();
      return cloud ? `Rules + ${cloud}`
        : st === 'no-consent' ? 'Rules only (CodeRoof AI not allowed yet — run Test Auto-Labelling)'
        : 'Rules only (not signed in — CodeRoof: Sign In)';
    }
    const local = await this.checkLocal();
    const localName = local.reachable
      ? `Local AI (${this.localConfig().model || local.models.find(x => !/embed/i.test(x)) || 'no model loaded'})`
      : null;
    if (m === 'local') return localName ? `Rules + ${localName}` : 'Rules only (local AI server not reachable)';
    return ['Rules', localName, cloud].filter(Boolean).join(' → ');
  }

  // ---- CodeRoof AI ------------------------------------------------------------------------------

  /** Logs exactly what was sent to the cloud (shown in the dashboard's "Data sent today" in Phase 7). */
  private logSent(root: string, payload: object) {
    try {
      appendLog(coderoofPaths(root).sentLog, JSON.stringify({
        ts: new Date().toISOString(), provider: 'coderoof-ai', payload,
      }));
    } catch { /* logging must never break classification */ }
  }

  /** One CodeRoof AI call. Handles limit / sign-out / outage; returns the raw result for the test command. */
  async askCloud(prevAnswer: string, nextMsg: string, root?: string): Promise<ClassifyResult> {
    const token = await this.account.token();
    if (!token) return { kind: 'unauthorized' };
    const payload = cloudPayload(prevAnswer, nextMsg);
    if (root) this.logSent(root, payload);
    const r = await this.account.client().classify(token, payload);
    if (r.kind === 'ok') await this.account.setUsage(r.usage);
    else if (r.kind === 'limit') void this.account.markLimited(r.usage, r.upgradeUrl, r.message);
    else if (r.kind === 'unauthorized') void this.account.handleUnauthorized();
    else this.log(`CodeRoof AI unavailable: ${r.message}`);
    return r;
  }

  // ---- Running ---------------------------------------------------------------------------------

  /** Classify every turn that now has a follow-up message. Safe to call often; runs one batch at a time. */
  async run(ledger: LedgerService): Promise<void> {
    if (this.running) { this.again = true; return; }
    this.running = true;
    try {
      do {
        this.again = false;
        await this.runOnce(ledger);
      } while (this.again);
    } finally {
      this.running = false;
    }
  }

  private async runOnce(ledger: LedgerService) {
    const candidates = findCandidates(ledger.turns());
    if (candidates.length === 0) return;

    const mode = this.mode();
    const threshold = this.threshold();
    const local = (mode === 'auto' || mode === 'local') && (await this.checkLocal()).reachable ? this.localConfig() : null;
    // signed-out / no consent → CodeRoof AI is simply not part of the chain.
    // limited → it IS part of the chain but "unavailable", so undecided answers wait for the reset instead of becoming Open.
    const cloudState = mode === 'auto' || mode === 'cloud' ? await this.account.state() : 'signed-out';
    let modelCalls = 0;
    let deferred = 0;

    for (const c of candidates) {
      // Set when a model SHOULD have answered but couldn't (limit, network, call budget).
      let modelUnavailable = false;
      const withBudget = async (fn: () => Promise<Verdict | null>) => {
        if (modelCalls++ >= MAX_MODEL_CALLS_PER_RUN) { modelUnavailable = true; return null; }
        const v = await fn();
        if (!v) modelUnavailable = true;
        return v;
      };
      const cloud = cloudState === 'ready'
        ? (a: string, n: string) => withBudget(async () => {
            if ((await this.account.state()) !== 'ready') return null; // limit hit earlier in this run
            const r = await this.askCloud(a, n, ledger.root);
            return r.kind === 'ok' ? r.verdict : null;
          })
        : cloudState === 'limited'
          ? async () => { modelUnavailable = true; return null; }
          : undefined;

      const verdict = await runChain(c.turn.answer, c.nextMessage, {
        mode,
        threshold,
        local: local ? (a, n) => withBudget(() => classifyWithLlm(local, a, n)) : undefined,
        cloud,
      });

      // Don't give up on an answer just because the AI was temporarily unavailable — retry on the next capture.
      if (modelUnavailable && (!verdict || verdict.source === 'rules')) {
        deferred++;
        continue;
      }

      const status = ledger.applyVerdict(c.turn.id, verdict, threshold);
      if (status && status !== 'OPEN') {
        const how = verdict ? `${verdict.source}, ${Math.round(verdict.confidence * 100)}%` : '';
        this.log(`Auto: ${STATUS_SYMBOL[status]} ${STATUS_LABEL[status]} — ${preview(c.turn.prompt, 50)} (${how}: ${verdict?.reason ?? ''})`);
        vscode.window.setStatusBarMessage(`CodeRoof auto: ${STATUS_SYMBOL[status]} ${STATUS_LABEL[status]} — ${preview(c.turn.prompt, 40)}`, 5000);
      }
    }
    if (deferred) this.log(`AI unavailable for ${deferred} answer(s) (daily limit / offline / busy) — will retry later.`);
  }
}
