// Sidebar menu (webview view). Labelled buttons; all text escaped.
// @ts-check
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const root = /** @type {HTMLElement} */ (document.getElementById('root'));
  const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
  const I = (/** @type {string} */ d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICON = {
    dash: I('<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>'),
    beaker: I('<path d="M6 2h4M6.5 2v4L3 13a1 1 0 0 0 .9 1.5h8.2A1 1 0 0 0 13 13L9.5 6V2"/><path d="M4.5 10h7"/>'),
    folder: I('<path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M8 7.5v3M6.5 9h3"/>'),
    book: I('<path d="M3 2.5h7.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2z"/><path d="M3 11.5a2 2 0 0 1 2-2h7.5"/>'),
    review: I('<path d="M2 4h8M2 8h8M2 12h5"/><path d="m10.5 11.5 1.5 1.5 3-3"/>'),
    sync: I('<path d="M13 7a5 5 0 0 0-9-2.5M3 9a5 5 0 0 0 9 2.5"/><path d="M4 2v3h3M12 14v-3H9"/>'),
    pdf: I('<path d="M4 1.5h5.5L13 5v9.5H4z"/><path d="M9 1.5V5h4M6 9h5M6 11.5h3"/>'),
    code: I('<path d="m5.5 4.5-4 3.5 4 3.5M10.5 4.5l4 3.5-4 3.5"/>'),
    pause: I('<path d="M5.5 3v10M10.5 3v10"/>'),
    play: I('<path d="M5 3l8 5-8 5z"/>'),
    spark: I('<path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M3.5 3.5l2 2M10.5 10.5l2 2M12.5 3.5l-2 2M5.5 10.5l-2 2"/>'),
    user: I('<circle cx="8" cy="5.5" r="2.5"/><path d="M3 14c.8-2.7 2.7-4 5-4s4.2 1.3 5 4"/>'),
    bell: I('<path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3z"/><path d="M6.5 14h3"/>'),
    shield: I('<path d="M8 1.5 13 3.5v4c0 3.2-2 5.6-5 7-3-1.4-5-3.8-5-7v-4z"/><path d="m5.8 8 1.6 1.6 2.9-3.1"/>'),
    chat: I('<path d="M2.5 3h11v8H8l-3 2.5V11H2.5z"/><path d="M5.5 6h5M5.5 8.2h3"/>'),
    logs: I('<path d="M3 2.5h10v11H3z"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>'),
  };
  /** @param {string} cmd @param {string} icon @param {string} label @param {string} [sub] @param {number} [badge] */
  const item = (cmd, icon, label, sub, badge) =>
    `<button class="item" data-cmd="${cmd}" title="${esc(label)}">${icon}<span class="label">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>${badge ? `<span class="badge">${badge}</span>` : ''}</button>`;

  /** @param {any} s */
  function render(s) {
    const version = s.version ? `<div class="version">CodeRoof ${esc(s.version)}</div>` : '';
    if (!s.connected) {
      root.innerHTML = `<div class="welcome"><b>CodeRoof isn't recording this project yet.</b><br>
        After connecting, every AI answer in this project's chat is saved so you can mark it Agreed, Disagreed or Open — and export only what you agreed.</div>
        <button class="connect" data-cmd="connect">Connect Project</button>
        <button class="connect ghost" data-cmd="createDemoProject" title="Copies a tiny todo API, connects it and opens it">Create a demo project</button>
        <div class="section"><h4>Help</h4>${item('sendFeedback', ICON.chat, 'Send feedback', 'Problem, idea or question')}${item('showLogs', ICON.logs, 'Show logs')}</div>${version}`;
      return;
    }
    const c = s.counts;
    const todo = (s.toDecide ?? c.NEEDS_REVIEW) + (s.replaceCount || 0);
    root.innerHTML = `
      <div class="status">
        <div class="row"><span class="project" title="${esc(s.project)}">${esc(s.project)}</span>
          <button class="pill ${s.recording ? '' : 'off'}" data-cmd="toggleRecording" title="${s.recording ? 'Click to pause recording' : 'Click to resume recording'}"><span class="dot"></span>${s.recording ? 'Recording' : 'Paused'}</button></div>
        <div class="counts">
          <button class="count agreed" data-view="AGREED" title="Show agreed answers"><b>${c.AGREED}</b><span>Agreed</span></button>
          <button class="count disagreed" data-view="DISAGREED" title="Show disagreed answers"><b>${c.DISAGREED}</b><span>Disagreed</span></button>
          <button class="count" data-view="OPEN" title="Show open answers"><b>${c.OPEN}</b><span>Open</span></button>
          <button class="count review" data-view="NEEDS_REVIEW" title="Show answers that need you"><b>${s.toDecide ?? c.NEEDS_REVIEW}</b><span>To decide</span></button>
        </div>
        ${todo ? `<button class="todo" data-view="NEEDS_REVIEW">${ICON.review}<span>Decide now</span><span class="n">${todo}</span></button>`
          : `<button class="todo done" disabled>${ICON.review}<span>All caught up</span></button>`}
        <button class="pilot ${s.autopilot?.on ? 'on' : ''}" data-cmd="toggleAutopilot" title="${s.autopilot?.on ? 'Click to switch Autopilot off' : 'Click to switch Autopilot on'}">${ICON.shield}<span class="label">Autopilot<small>${esc(s.autopilot?.line)}</small></span><span class="switch"><i></i></span></button>
      </div>
      <div class="section"><h4>View</h4>
        ${item('openDashboard', ICON.dash, 'Open Dashboard', `${s.total} answers · search, filter, bulk actions`)}
        ${item('reviewQueue', ICON.review, 'Review one by one', 'Quick picker', (s.toDecide ?? c.NEEDS_REVIEW) + c.OPEN || undefined)}
        ${item('ingestNow', ICON.sync, 'Sync chats now', 'Read new answers right away')}
      </div>
      <div class="section"><h4>Feedback</h4>
        ${item('sendFeedback', ICON.chat, 'Send feedback', 'Problem, false alarm or idea')}
      </div>
      <div class="section"><h4>Reports · 0 AI tokens</h4>
        ${item('exportReport', ICON.pdf, 'Export Report', 'Agreed answers → PDF, Word or Markdown')}
        ${item('exportCodeReport', ICON.code, 'Export Code Report', 'All code explanations & reviews')}
        ${item('openDecisions', ICON.book, 'Decisions the AI follows', s.decisionCount ? `${s.decisionCount} agreed · read in every new chat` : 'Agree answers to add them')}
      </div>
      <div class="section"><h4>Whole codebase <span class="pro">${s.account ? 'PRO' : 'PRO · free for now'}</span></h4>
        ${item('scanCodebase', ICON.folder, 'Scan codebase', 'Map + what needs a summary · 0 AI')}
        ${item('explainCodebaseCloud', ICON.spark, s.account ? 'Explain files with CodeRoof AI' : 'Explain files with my AI', s.account ? '1 codebase credit per new or changed file' : 'Your Antigravity or your own API key')}
        ${item('exportCodebaseGuide', ICON.book, 'Export Codebase Guide', 'Map, file summaries, findings')}
      </div>
      <div class="section"><h4>Settings</h4>
        ${item('toggleRecording', s.recording ? ICON.pause : ICON.play, s.recording ? 'Pause recording' : 'Resume recording')}
        ${item('toggleAutoCheck', ICON.review, s.autoCheck ? 'Check answers by itself: on' : 'Check answers by itself: off', s.autoCheck ? 'Lies go back to the AI once' : 'Click to switch it on')}
        ${item('ownAi', ICON.spark, s.ownAi === 'off' ? 'My Antigravity AI checks too: off' : 'My Antigravity AI checks too: on', s.ownAi === 'always' ? 'After every answer that changed files' : s.ownAi === 'verify' ? 'What is open after Verify' : 'For points that cannot be checked')}
        ${item('chooseClassifier', ICON.spark, 'Auto-labelling', s.mode)}
        ${item('setVerifyKey', ICON.user, 'My AI', 'Antigravity, Groq or OpenRouter')}
        ${s.account ? item('account', ICON.user, 'CodeRoof account', s.account) + item('chooseServer', ICON.sync, 'CodeRoof server', 'This laptop or live (internet)') : ''}
        ${item('showRecap', ICON.bell, 'Show recap now')}
        ${item('showLogs', ICON.logs, 'Show logs')}
      </div>
      <div class="section"><h4>Demo</h4>
        ${s.demoCount ? item('removeDemoData', ICON.beaker, 'Remove demo data', `${s.demoCount} sample answers · your real ones stay`)
          : item('loadDemoData', ICON.beaker, 'Load demo data', 'A sample session — works offline')}
        ${item('createDemoProject', ICON.folder, 'Create demo project', 'A tiny todo API, connected')}
      </div>${version}`;
  }

  root.addEventListener('click', e => {
    const t = /** @type {HTMLElement} */ (e.target);
    const v = /** @type {HTMLElement|null} */ (t.closest('[data-view]'));
    if (v) { vscode.postMessage({ type: 'dashboard', view: v.dataset.view }); return; }
    const c = /** @type {HTMLElement|null} */ (t.closest('[data-cmd]'));
    if (c) vscode.postMessage({ type: 'command', name: c.dataset.cmd });
  });
  window.addEventListener('message', e => { if (e.data?.type === 'state') render(e.data.state); });
  vscode.postMessage({ type: 'ready' });
})();
