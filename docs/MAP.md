# Project map

Made by `node .agents/kit-tools/map.cjs` on 2026-12-26. Make it again after adding pages, API addresses, tables or files. Only the notes are written by hand.

## Notes

<!-- notes: written by hand, kept when the map is made again -->
- CodeRoof is an Antigravity/VS Code extension + CLI that captures AI chat turns into `.coderoof/ledger.json`, tracks Agreed/Disagreed/Open decisions, syncs agreed rules to `.agents/rules/coderoof-decisions.md`, verifies code via 0-AI `codecheck` & Code-as-Evidence, and exports verbatim agreed-only PDF/Word/Markdown reports.
- Core journey: `src/hook/hook.ts` -> `src/core/ingest.ts` -> `src/core/sanitizer.ts` -> `src/core/classifier/{rules,llm,chain}.ts` -> `src/core/evidence.ts` -> `src/core/decisions.ts` -> `src/core/reports/export.ts` (CLI: `src/cli/coderoof.ts`).
- New for the hackathon: `src/core/telemetry.ts` and `src/trace/fi.ts` (opt-in `@traceai/fi-core`), `src/core/verify/{claims,tools,gate,index,render}.ts` (`coderoof verify`). Planned: `prompt.ts`, `agent.ts`, and `evals/{dataset.json,run_evals.mjs,run_evals.py}`.
- Dangerous / high-fan-in places: `src/core/classifier/rules.ts` & `chain.ts` (reach 18 files; known false-agreement bug on questions starting with "Okay/Sure"), `src/extension/ledgerService.ts` (used by 18 files, no direct unit test), `accountService.ts` & `classifierService.ts` (localhost defaults), `media/dashboard/dashboard.js` (577 lines).
<!-- /notes -->

## Parts

| Part | Job | Folder | Code files | Lines | Test files |
|---|---|---|---|---|---|
| CodeRoof |  | . | 66 | 9505 | 20 |

## Shared files

Look here before writing a new helper. A change here reaches many places.

| File | What it does | Names | Used by |
|---|---|---|---|
| src/core/types.ts | Shared data model. | TurnStatus, Source, Turn, Evidence, CodeKind | 38 |
| src/core/ledgerOps.ts | Pure ledger operations used by commands (no vscode imports). | StatusCounts, countByStatus, setManualStatus, isChatter, newestFirst | 21 |
| src/core/paths.ts | All CodeRoof files for a project live under /.coderoof/ | coderoofPaths | 18 |
| src/extension/ledgerService.ts | One shared ledger per window: the watcher, commands, status bar and sidebar all use this instance, so nobody overwrites anybody else's changes. | LedgerService | 18 |
| src/core/store.ts | LedgerStore — CodeRoof's own permanent copy of every turn (.coderoof/ledger.json). | LoadOutcome, mergeLedgers, LedgerStore | 17 |
| src/core/reports/model.ts | What goes into a report. | ReportVariant, ReportItem, ReportSection, ReportModel, FileModified | 15 |
| src/core/codebase/scan.ts | Phase 13 (Pro) — whole-codebase scan. | CODEBASE, IndexedFile, CodebaseIndex, codebaseDir, languageOf | 10 |
| src/core/dashboard.ts | Data for the dashboard webview and the recap popup. | DashboardTurn, SentEntry, AccountView, DashboardState, MAX_ANSWER_CHARS | 9 |
| src/core/reports/export.ts | Writes report files. | ReportFormat, ExportResult, fileModifiedIn, renderReport, renderModel | 9 |
| src/core/classifier/types.ts | What a classifier says about the user's reaction to the previous AI answer. | Verdict, ClassifierMode, normalizeMode | 8 |
| src/core/codebase/summaries.ts | Phase 13 (Pro) — per-file summaries written by the IDE's AI in /codebase-understand chats. | SummaryEntry, SummaryCache, readSummaries, parseSummaries, isUnderstandTurn | 8 |
| src/core/config.ts |  | isConnected, readConfig, writeConfig | 8 |
| src/core/classifier/chain.ts | The classifier chain + applying results to the ledger. | ChainDeps, runChain, guardAgreement, Candidate, findCandidates | 7 |
| src/core/codebase/map.ts | Phase 13 (Pro) — project map from the scan. | CodebaseMap, buildMap, renderMap, writeMap | 7 |
| src/core/topics.ts | Phase 6 — topics + "does this replace an earlier decision?" suggestions. | SUBJECTS, guessTopic, normalizeTopic, isChoiceTopic, topicTitle | 7 |
| src/core/install.ts | "Connect Project": sets up .coderoof/ and registers the Stop hook in .agents/hooks.json. | HOOK_GROUP, ConnectResult, hookCommand, connectProject, installTools | 6 |
| src/core/codebase/checks.ts | Phase 13 (Pro) — whole-codebase checks, all 0 AI and offline (except `npm audit`, only when asked for): review → codecheck metrics for every file, wor | FileScore, reviewCodebase, renderReview, Endpoint, TestGaps | 5 |
| src/core/codecheck/files.ts | Which files a code command looks at. | CODE_EXT, MAX_BYTES, isSecretFile, isCodeFile, walkProject | 5 |
| src/core/decisions.ts | Phase 6 — Decision Sync: the answers the user AGREED with, written as an Antigravity rule file (.agents/rules/coderoof-decisions.md, `trigger: always_ | DECISIONS_REL, MAX_DECISIONS, gist, renderDecisions, syncDecisions | 5 |
| src/core/sanitizer.ts | Cleans text before it is sent to ANY model. | stripCodeBlocks, redactSecrets, truncate, sanitize | 5 |
| src/core/transcript.ts | Parses Antigravity's transcript_full.jsonl (format verified in Phase 0 — see CODEROOF.md §13 Phase 0 Results). | TranscriptStep, RawTurn, parseTranscript, cleanUserText, isCoderoofCommand | 5 |
| src/extension/accountService.ts | The user's CodeRoof account inside the IDE: sign in (device code), consent, plan usage and limits. | AccountInfo, CloudState, AccountService | 5 |
| src/extension/ui/present.ts | Shared labels/icons so the sidebar, status bar and pickers look the same. | STATUS_ORDER, STATUS_LABEL, STATUS_SYMBOL, statusIcon, relativeTime | 5 |
| src/core/cloud/client.ts | Talks to the CodeRoof server (Spring Boot): IDE sign-in + "CodeRoof AI" auto-labelling. | CloudUser, CloudUsage, DeviceStart, PollResult, ClassifyResult | 4 |
| src/core/codebase/guide.ts | Phase 13 (Pro) — the "Codebase Guide" (PDF / Word / Markdown), 0 AI tokens to build. | buildCodebaseGuide, GuideResult, exportCodebaseGuide | 4 |
| src/core/codecheck/index.ts | `coderoof.js codecheck [files…]` — facts about code for /codereview, /codeunderstand, /codetest. | CodecheckResult, runCodecheck, Finding, findings, renderCodecheck | 4 |
| src/core/codecheck/metrics.ts | 0-AI code facts for one file: size, functions, nesting, repeated blocks, TODOs, secrets, tests, unused exports. | LIMITS, FunctionInfo, FileFacts, stripNoise, findDuplicates | 4 |
| src/core/demoData.ts | Phase 11 — demo data for the judges demo. | DEMO_PREFIX, isDemo, demoTurns, removeDemoData, loadDemoData | 4 |
| src/core/ingest.ts | Ingest: .coderoof/inbox.jsonl (from the Stop hook) → read Antigravity transcripts → upsert Turns. | IngestResult, isSafeTranscriptPath, ingest | 4 |
| src/extension/classifierService.ts | Runs the classifier chain after each capture and writes results to the shared ledger. | ClassifierService | 4 |
| src/extension/turnViewer.ts | Read-only Markdown view of one turn (opened when you click a turn in the sidebar). | TURN_SCHEME, turnUri, TurnViewer | 4 |
| src/core/classifier/llm.ts | Level 2/3: an AI model through the OpenAI-compatible "chat completions" API. | LlmConfig, buildPrompt, parseVerdict, listModels, LlmCallResult | 3 |
| src/core/classifier/rules.ts | Level 1: deterministic rules. | looksLikeQuestion, classifyByRules | 3 |
| src/core/codecheck/codeReport.ts | `coderoof.js codereport` — 0-AI facts for /codereport: files touched + code answers from the ledger. | renderCodeReportFacts | 3 |
| src/core/evidence.ts | Phase 9 — Code-as-Evidence. | EVIDENCE, normalizeLine, codeLines, fileLineSet, CheckedFile | 3 |
| src/core/reports/markdown.ts | Tiny Markdown reader used by the PDF and Word builders. | Inline, Block, parseBlocks, parseInline | 3 |
| src/core/summary.ts | .coderoof/summary.md — a small always-current overview (counts + last 10 decisions). | renderSummary, writeSummary | 3 |
| src/core/codebase/cloudExplain.ts | Phase 13 / W5 (CodeRoof Pro) — file explanations by CodeRoof AI (server, codebase credits) instead of the IDE's AI. | CLOUD_EXPLAIN, CloudFilePayload, cloudFilePayload, cloudExplainTurn | 2 |
| src/core/reset.ts | "CodeRoof: Reset Project Data" — starts the project's ledger from zero WITHOUT destroying anything: the data files are moved into .coderoof/reset-/, s | ResetResult, resetProjectData, hookLogTail | 2 |
| src/extension/decisionSync.ts | Phase 6 — keeps .agents/rules/coderoof-decisions.md in step with the agreed answers (2 s after any change), so Antigravity's agent sees the project's  | decisionSyncEnabled, DecisionSync | 2 |

...and 3 more. Use `node .agents/kit-tools/impact.cjs <name>` to look one up.

## Folders

| Folder | Files | For example |
|---|---|---|
| (top folder) | 2 | esbuild.mjs, vitest.config.mjs |
| media/dashboard | 2 | dashboard.js, menu.js |
| scripts | 1 | skills.py |
| src/cli | 1 | coderoof.ts |
| src/core/classifier | 4 | llm.ts, chain.ts, rules.ts, types.ts |
| src/core/cloud | 1 | client.ts |
| src/core/codebase | 7 | guide.ts, explain.ts, scan.ts, checks.ts |
| src/core/codecheck | 4 | metrics.ts, files.ts, index.ts, codeReport.ts |
| src/core | 16 | store.ts, dashboard.ts, evidence.ts, types.ts |
| src/core/reports | 5 | pdf.ts, model.ts, docx.ts, markdown.ts |
| src/extension | 17 | extension.ts, dashboardPanel.ts, accountService.ts, codebaseCommands.ts |
| src/extension/ui | 4 | present.ts, ledgerTree.ts, statusBar.ts, notifications.ts |
| src/hook | 2 | hookCore.ts, hook.ts |

## Very long files

Hard to change safely. Split them when you work there anyway.

| File | Lines |
|---|---|
| media/dashboard/dashboard.js | 577 |
| scripts/skills.py | 488 |
