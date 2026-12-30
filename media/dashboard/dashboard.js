// CodeRoof dashboard (webview). No libraries. All text is escaped before it touches the DOM.
// Built so a long chat is NOT manual work: it opens on "To decide" (only what needs you), small talk is hidden,
// answers are grouped by chat + day (older days folded), and many answers can be decided in one click.
// @ts-check
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const saved = vscode.getState() || {};
  /** @type {any} */
  let state = null;
  const ui = {
    view: 'NEEDS_REVIEW',           // always start on "To decide"
    viewChosen: false,              // true once the user picks a view (then we stop auto-switching)
    query: '',
    mode: saved.mode || 'list',     // 'list' | 'cards'
    smallTalk: !!saved.smallTalk,
    expanded: new Set(),            // answer ids opened
    groupsOpen: new Set(),          // group keys opened by the user
    groupsClosed: new Set(),        // group keys closed by the user
    selected: new Set(),
    editing: /** @type {string|null} */ (null),
    shown: 80,
    code: new Map(),                // answer → its files with code ('wait' while asked)
    codeAsked: new Map(),           // answer id → key in `code`
    filesOpen: new Map(),           // `answer|file` → opened or closed by the user
  };
  const persist = () => vscode.setState({ mode: ui.mode, smallTalk: ui.smallTalk });

  const STATUS = {
    NEEDS_REVIEW: { label: 'To decide', sym: '?', color: 'var(--review)' },
    AGREED: { label: 'Agreed', sym: '✓', color: 'var(--agreed)' },
    DISAGREED: { label: 'Disagreed', sym: '✗', color: 'var(--disagreed)' },
    OPEN: { label: 'Open', sym: '○', color: 'var(--open)' },
    SUPERSEDED: { label: 'Replaced', sym: '↺', color: 'var(--superseded)' },
  };
  const SOURCE = { rules: 'rules', local: 'local AI', cloud: 'CodeRoof AI', groq: 'Groq', manual: 'you', evidence: 'your code', pending: 'waiting' };
  const KIND = { codereview: 'Code review', codeunderstand: 'Explanation', codetest: 'Test check', codereport: 'Code overview',
    'codebase-understand': 'Codebase · PRO', 'codebase-review': 'Codebase review · PRO', 'codebase-test': 'Codebase tests · PRO', 'codebase-security': 'Security · PRO' };

  const svg = (/** @type {string} */ d, w = 1.5) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICON = {
    inbox: svg('<path d="M2 9.5 4 3h8l2 6.5V13H2z"/><path d="M2 9.5h3.5l1 1.5h3l1-1.5H14"/>'),
    all: svg('<path d="M3 4h10M3 8h10M3 12h10"/>'),
    check: svg('<path d="m3 8.5 3 3 7-7"/>', 1.8),
    x: svg('<path d="m4 4 8 8M12 4l-8 8"/>', 1.8),
    circle: svg('<circle cx="8" cy="8" r="5"/>'),
    history: svg('<path d="M3 8a5 5 0 1 0 1.5-3.5M3 2.5V5h2.5"/><path d="M8 5.5V8l2 1.5"/>'),
    code: svg('<path d="m5.5 4.5-4 3.5 4 3.5M10.5 4.5l4 3.5-4 3.5"/>', 1.6),
    chat: svg('<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/>'),
    note: svg('<path d="M3 13h3l7-7-3-3-7 7v3Z"/>'),
    open: svg('<path d="M9 3h4v4M13 3 7 9M11 9v4H3V5h4"/>'),
    pdf: svg('<path d="M4 1.5h5.5L13 5v9.5H4z"/><path d="M9 1.5V5h4"/>'),
    sync: svg('<path d="M13 7a5 5 0 0 0-9-2.5M3 9a5 5 0 0 0 9 2.5"/><path d="M4 2v3h3M12 14v-3H9"/>'),
    chev: svg('<path d="m6 4 4 4-4 4"/>', 1.7),
    book: svg('<path d="M3 2.5h7.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2z"/><path d="M3 11.5a2 2 0 0 1 2-2h7.5"/>'),
    warn: svg('<path d="M8 2 1.5 13.5h13z"/><path d="M8 6.5v3.5M8 12v.01"/>'),
    tag: svg('<path d="M2 2.5h5.5L14 9l-5 5-6.5-6.5z"/><circle cx="5.5" cy="5.5" r="1"/>'),
    spark: svg('<path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l2 2M10 10l2 2M12 4l-2 2M6 10l-2 2"/>'),
  };

  // ---------- helpers ----------
  const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
  const send = (/** @type {any} */ msg) => vscode.postMessage(msg);
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (document.querySelector(sel));

  function ago(/** @type {string} */ iso) {
    const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    if (!isFinite(s)) return '';
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
    return '';
  }
  /** "5m ago · 2:35 PM", and with the date when it was not today. The same as whenText in ui/present.ts. */
  function when(/** @type {string} */ iso) {
    const d = new Date(iso), now = new Date();
    if (isNaN(d.getTime())) return '';
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const day = d.toDateString() === now.toDateString() ? '' : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })}, `;
    return [ago(iso), day + time].filter(Boolean).join(' · ');
  }
  const dayKey = (/** @type {string} */ iso) => new Date(iso).toDateString();
  function dayLabel(/** @type {string} */ iso) {
    const d = new Date(iso);
    const today = new Date();
    const y = new Date(); y.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }

  function inline(/** @type {string} */ t) {
    return t
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '<u>$1</u>');
  }
  /** Small, safe Markdown renderer: fences, headings, lists, quotes, rules, paragraphs. */
  function markdown(/** @type {string} */ src) {
    const lines = src.replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let para = [];
    /** @type {null | {ordered: boolean, items: string[]}} */
    let list = null;
    const flushPara = () => { if (para.length) { out.push(`<p>${inline(esc(para.join(' ')))}</p>`); para = []; } };
    const flushList = () => {
      if (list) { const tag = list.ordered ? 'ol' : 'ul'; out.push(`<${tag}>${list.items.map(i => `<li>${inline(esc(i))}</li>`).join('')}</${tag}>`); list = null; }
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fence = /^\s*(`{3,}|~{3,})/.exec(line);
      if (fence) {
        flushPara(); flushList();
        const body = [];
        for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]);
        out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        flushPara(); flushList();
        const cells = (/** @type {string} */ l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => inline(esc(c.trim().replace(/\\\|/g, '|'))));
        const head = cells(line), rows = [];
        for (i += 2; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) rows.push(cells(lines[i]));
        i--;
        out.push(`<table><tr>${head.map(c => `<th>${c}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`);
        continue;
      }
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      const li = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
      if (h) { flushPara(); flushList(); const n = Math.min(4, h[1].length + 1); out.push(`<h${n}>${inline(esc(h[2]))}</h${n}>`); }
      else if (li) {
        flushPara();
        const ordered = /\d/.test(li[1]);
        if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
        list.items.push(li[2]);
      } else if (/^\s*>\s?/.test(line)) { flushPara(); flushList(); out.push(`<blockquote>${inline(esc(line.replace(/^\s*>\s?/, '')))}</blockquote>`); }
      else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { flushPara(); flushList(); out.push('<hr>'); }
      else if (!line.trim()) { flushPara(); flushList(); }
      else { flushList(); if (/^\s*\*\*[^*]+(?::\*\*|\*\*:)/.test(line)) flushPara(); para.push(line.trim()); }
    }
    flushPara(); flushList();
    return out.join('');
  }

  function toast(/** @type {string} */ text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ---------- data ----------
  const byId = (/** @type {string} */ id) => state.turns.find((/** @type {any} */ t) => t.id === id);
  const counted = () => state.turns.filter((/** @type {any} */ t) => ui.smallTalk || !t.chatter);
  function countFor(/** @type {string} */ view) {
    const ts = counted();
    if (view === 'ALL') return ts.length;
    if (view === 'CODE') return ts.filter(isCode).length;
    if (view === 'NEEDS_REVIEW') return ts.filter(needsYou).length;
    return ts.filter((/** @type {any} */ t) => t.status === view).length;
  }
  /** "Code answers": CodeRoof's code commands + every answer for which the AI wrote or edited project files. */
  const isCode = (/** @type {any} */ t) => !!t.kind || !!t.wrote?.length;
  /** "To decide": answers the labeller wasn't sure about + agreed answers that may replace an older decision. */
  // Older copies of a re-asked code answer never need a decision (the newest one counts).
  const needsYou = (/** @type {any} */ t) => (t.status === 'NEEDS_REVIEW' && !t.newerId) || !!t.replaces;
  const changedNote = (/** @type {any} */ t) => {
    const parts = [];
    if (t.changedFiles?.length) parts.push(`${t.changedFiles.join(', ')} changed after this answer — it may describe older code.`);
    if (t.deletedFiles?.length) parts.push(`${t.deletedFiles.join(', ')} no longer exist${t.deletedFiles.length === 1 ? 's' : ''}.`);
    return parts.join(' ');
  };
  const topicName = (/** @type {string|null} */ t) => t ? t.split(/[-_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ') : '';

  function visibleTurns() {
    const q = ui.query.trim().toLowerCase();
    return counted().filter((/** @type {any} */ t) => {
      if (ui.view === 'NEEDS_REVIEW' ? !needsYou(t) : ui.view === 'CODE' ? !isCode(t) : ui.view !== 'ALL' && t.status !== ui.view) return false;
      if (!q) return true;
      return (t.prompt + '\n' + t.answer + '\n' + (t.note || '') + '\n' + (t.files || []).join(' ') + '\n' + (t.wrote || []).join(' ') + '\n' + (t.topic || '') + '\n' + (state.chats[t.sessionId] || '')).toLowerCase().includes(q);
    });
  }
  /** Groups by day + chat, newest first. */
  function groupsOf(/** @type {any[]} */ list) {
    /** @type {Map<string, {key: string, day: string, chat: string, turns: any[]}>} */
    const m = new Map();
    for (const t of list) {
      const key = `${dayKey(t.timestamp)}|${t.sessionId}`;
      if (!m.has(key)) m.set(key, { key, day: dayLabel(t.timestamp), chat: state.chats[t.sessionId] || 'Chat', turns: [] });
      m.get(key)?.turns.push(t);
    }
    return [...m.values()];
  }
  /** Older days fold by default in the history views; "To decide", Code and search show everything. */
  function isOpen(/** @type {{key: string, day: string}} */ g) {
    if (ui.groupsClosed.has(g.key)) return false;
    if (ui.groupsOpen.has(g.key)) return true;
    if (ui.query.trim() || ui.view === 'NEEDS_REVIEW' || ui.view === 'CODE') return true;
    return g.day === 'Today';
  }

  // ---------- render: header + nav ----------
  function renderHeader() {
    $('#project').textContent = state.project;
    const rec = $('#rec');
    rec.classList.toggle('off', !state.recording);
    $('#rec-label').textContent = state.recording ? 'Recording' : 'Paused';
    rec.title = state.recording ? 'Recording every AI answer — click to pause' : 'Paused — click to resume recording';
  }

  function renderNav() {
    const item = (/** @type {string} */ view, /** @type {string} */ icon, /** @type {string} */ label, /** @type {string} */ hint) => {
      const n = countFor(view);
      const strong = view === 'NEEDS_REVIEW' && n > 0;
      return `<button class="nav-item ${ui.view === view ? 'on' : ''}" data-view="${view}" title="${esc(hint)}" aria-current="${ui.view === view}">
        <span class="ic" style="${STATUS[view] ? `color:${STATUS[view].color}` : ''}">${icon}</span><span class="nl">${esc(label)}</span>
        <span class="nc ${strong ? 'hot' : ''}">${n}</span></button>`;
    };
    $('#nav').innerHTML = `
      <div class="nav-sec">Decide</div>
      ${item('NEEDS_REVIEW', ICON.inbox, 'To decide', 'Answers the auto-labeller was not sure about — only these need you')}
      <div class="nav-sec">Answers</div>
      ${item('ALL', ICON.all, 'All answers', 'Everything, grouped by chat and day')}
      ${item('AGREED', ICON.check, 'Agreed', 'In your report, word for word')}
      ${item('DISAGREED', ICON.x, 'Disagreed', 'Rejected or corrected')}
      ${item('OPEN', ICON.circle, 'Open', 'No decision — not in the report')}
      ${countFor('SUPERSEDED') ? item('SUPERSEDED', ICON.history, 'Replaced', 'Earlier decisions replaced by newer ones') : ''}
      ${item('CODE', ICON.code, 'Code answers', 'Answers where the AI wrote or changed files, and /codeunderstand, /codereview, /codetest, /codereport')}
      <label class="nav-toggle" title="Short 'hi' / 'thanks' exchanges">
        <input type="checkbox" id="smalltalk" ${ui.smallTalk ? 'checked' : ''}> Show small talk <span class="nc">${state.chatterCount}</span></label>
      <div class="nav-sec">Export · 0 AI tokens</div>
      <button class="nav-item" data-cmd="exportReport"><span class="ic">${ICON.pdf}</span><span class="nl">Report</span></button>
      <button class="nav-item" data-cmd="exportCodeReport"><span class="ic">${ICON.code}</span><span class="nl">Code Report</span></button>
      <div class="nav-sec">Settings</div>
      <button class="nav-item" data-cmd="chooseClassifier"><span class="ic">${ICON.spark}</span><span class="nl">Auto-labelling</span></button>
      <button class="nav-item" data-cmd="ingestNow"><span class="ic">${ICON.sync}</span><span class="nl">Sync chats</span></button>`;
    for (const b of document.querySelectorAll('#mode [data-mode]')) {
      b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.mode === ui.mode);
    }
  }

  // ---------- render: banner + selection bar ----------
  function renderBanner() {
    const el = $('#banner');
    const sug = state.turns.filter((/** @type {any} */ t) => t.suggestion && !t.newerId && (ui.smallTalk || !t.chatter)).length;
    if (ui.view === 'NEEDS_REVIEW' && sug > 0) {
      el.innerHTML = `<div class="banner-in">${ICON.spark}<span><b>The AI has a suggestion for ${sug} of these.</b> Check them quickly, then accept them all at once.</span>
        <button class="btn small primary" data-action="accept-all">Accept AI suggestions (${sug})</button></div>`;
    } else el.innerHTML = '';
  }

  function renderSelbar() {
    const n = ui.selected.size;
    $('#selbar').innerHTML = n ? `<div class="selbar-in"><b>${n} selected</b>
      <button class="act agree" data-bulk="AGREED">${ICON.check} Agree all</button>
      <button class="act reject" data-bulk="DISAGREED">${ICON.x} Disagree all</button>
      <button class="act open" data-bulk="OPEN">${ICON.circle} Open all</button>
      <span class="foot-spacer"></span><button class="act link" data-action="clear-sel">Clear</button></div>` : '';
  }

  // ---------- render: answers ----------
  function metaLine(/** @type {any} */ t) {
    const conf = t.confidence == null || t.source === 'manual' ? '' :
      `<span class="conf" title="How sure the auto-labeller was">${Math.round(t.confidence * 100)}% <span class="bar"><i style="width:${Math.round(t.confidence * 100)}%"></i></span></span>`;
    const by = t.source === 'pending' ? 'waiting for auto-label' : `by ${SOURCE[t.source] || t.source}`;
    const kind = t.kind ? `<span class="tag code">${esc(KIND[t.kind] || t.kind)}</span>` : '';
    const files = (t.files || []).slice(0, 3).map((/** @type {string} */ f) => `<span class="tag">${esc(f)}</span>`).join('');
    const topic = t.kind ? '' : `<button class="tag topic" data-action="topic" title="Topic — answers on the same topic can replace each other. Click to change.">${ICON.tag} ${t.topic ? esc(topicName(t.topic)) : 'Add topic'}</button>`;
    return `<div class="meta">${kind}${topic}${files}<span>${esc(by)}</span>${conf}
      ${t.reason && t.source !== 'manual' ? `<span title="Why">“${esc(t.reason)}”</span>` : ''}${t.model ? `<span>${esc(t.model)}</span>` : ''}</div>`;
  }

  /** What the Verifier found. A click opens the details. */
  function verifiedBox(/** @type {any} */ t) {
    const v = t.verified;
    if (!v) return '';
    const none = !v.wrong && !v.supported && !v.unknown && !v.found;
    return `<div class="${v.wrong || v.found ? 'stale-box' : 'ev-box'} verified"><span><b>Verified:</b> ${none ? 'nothing to check in this answer' : esc(v.text)}${v.reading ? '<br><span class="reading">⏳ First result. Your Antigravity AI is still reading the open points…</span>' : ''}</span>${none ? '' : '<button class="act link" data-action="view">See the proof</button>'}</div>`;
  }

  /** "Deep check" in one line. */
  function deepBox(/** @type {any} */ t) {
    const d = t.deep;
    if (!d) return '';
    if (d.reading) return '<div class="ev-box verified"><span class="reading">⏳ Deep check: your Antigravity AI is playing real situations through the code…</span></div>';
    return `<div class="${d.bad ? 'stale-box' : 'ev-box'} verified"><span><b>Deep check:</b> ${esc(d.text)}</span><button class="act link" data-action="view">See what can happen</button></div>`;
  }

  /** What to do now: the ready message for the chat, and the suggested code. */
  function repairBox(/** @type {any} */ t) {
    if (!t.repair) return '';
    return `<div class="repair-box"><button class="btn small primary" data-action="repair" title="One message with everything that was found. It is copied, then press Ctrl+V and Enter in the chat">Copy repair prompt</button>${t.suggestions ? '<button class="btn small" data-action="suggestion" title="Your file on the left, the suggestion on the right. Nothing is changed">Suggested code</button>' : ''}<span>Paste it into the AI chat</span></div>`;
  }

  /** Asked once per answer; asked again when the AI worked on. */
  const codeKey = (/** @type {any} */ t) => `${t.id}|${t.wrote.length}|${t.answer.length}`;
  const KINDS = { new: ['NEW', 'New file'], changed: ['CHANGED', 'The file existed, these lines changed'], written: ['WRITTEN', 'It is not known whether this file existed before'] };
  const s1 = (/** @type {number} */ n, /** @type {string} */ w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  /** Opening an answer again reads its files again (they may have changed since). */
  const forgetCode = (/** @type {string} */ id) => { ui.code.delete(ui.codeAsked.get(id)); };

  function codeRows(/** @type {any[]} */ rows) {
    return rows.map(([k, a, b, text]) => k === '@' ? '<div class="dl gap"><i></i><i></i><b></b><span>⋯</span></div>'
      : `<div class="dl ${k === '+' ? 'add' : k === '-' ? 'del' : ''}"><i>${a ?? ''}</i><i>${b ?? ''}</i><b>${k}</b><span>${esc(text) || ' '}</span></div>`).join('');
  }

  /** The files the AI wrote for this answer: new ones with their code, changed ones with the lines out and in. */
  function wroteBox(/** @type {any} */ t) {
    const w = t.wrote || [];
    if (!w.length) return '';
    const names = `<div class="names">${w.map((/** @type {string} */ f) => `<code>${esc(f)}</code>`).join(' ')}</div>`;
    if (!ui.expanded.has(t.id)) return `<div class="wrote"><b>The AI wrote or changed ${s1(w.length, 'file')}</b> <button class="act link" data-action="toggle">Show the code</button>${names}</div>`;
    const key = codeKey(t), files = ui.code.get(key);
    if (files === undefined) { ui.code.set(key, 'wait'); ui.codeAsked.set(t.id, key); send({ type: 'code', id: t.id }); }
    if (files === undefined || files === 'wait') return `<div class="wrote"><b>The AI wrote or changed ${s1(w.length, 'file')}</b> · reading the code…${names}</div>`;
    if (!files || !files.length) return `<div class="wrote"><b>The AI wrote or changed ${s1(w.length, 'file')}</b>${names}<p>The code cannot be shown: there is no stored copy, and Antigravity's log of this chat is not there any more.</p></div>`;
    const n = (/** @type {string} */ k) => files.filter((/** @type {any} */ f) => f.kind === k).length;
    const head = [n('new') && s1(n('new'), 'new file'), n('changed') && s1(n('changed'), 'changed file'), n('written') && s1(n('written'), 'written file')].filter(Boolean).join(' · ');
    return `<div class="wrote"><b>${head}</b>${files.map((/** @type {any} */ f) => {
      const id = `${t.id}|${f.path}`;
      const open = ui.filesOpen.has(id) ? ui.filesOpen.get(id) : f.kind === 'changed' || files.length === 1;
      const notes = [
        f.secret && 'This file can hold keys, so its text is not shown.',
        f.oldUnknown && 'The old code is not known, so this is the whole new file.',
        !f.secret && !f.rows.length && 'No line is different.',
        f.now === 'different' && 'The file was changed again after this answer.',
        f.now === 'missing' && 'This file is not in the project any more.',
      ].filter(Boolean).join(' ');
      return `<details class="file" data-file="${esc(id)}" ${open ? 'open' : ''}>
        <summary><span class="k ${f.kind}" title="${KINDS[f.kind][1]}">${KINDS[f.kind][0]}</span><code>${esc(f.path)}</code><span class="pm"><em>+${f.added}</em>${f.kind === 'new' ? '' : ` <s>−${f.removed}</s>`}</span>
          ${f.now === 'missing' ? '' : `<button class="act link" data-action="open-file" data-file="${esc(f.path)}">Open</button>`}</summary>
        ${open ? `${notes ? `<p>${notes}</p>` : ''}${f.rows.length ? `<div class="diff" tabindex="0"><div>${codeRows(f.rows)}</div></div>` : ''}${f.cut ? `<p>${s1(f.cut, 'more line')}. Open the file to see all of it.</p>` : ''}` : ''}
      </details>`;
    }).join('')}</div>`;
  }

  function suggestionChip(/** @type {any} */ t) {
    if (!t.suggestion || t.newerId) return '';
    const s = STATUS[t.suggestion];
    return `<button class="sugg" data-action="status" data-status="${t.suggestion}" title="Accept the AI's suggestion" style="--c:${s.color}">AI suggests: ${s.sym} ${t.suggestion === 'AGREED' ? 'Agree' : 'Disagree'}</button>`;
  }

  /** Full answer body (card mode, or an expanded list row). */
  function body(/** @type {any} */ t, /** @type {boolean} */ clampLong) {
    const editing = ui.editing === t.id;
    const long = t.answer.length > 420 || t.answer.split('\n').length > 6;
    const expanded = ui.expanded.has(t.id);
    const replaceBox = t.replaces ? `<div class="replace">
        <div class="replace-q">${ICON.history}<span><b>Does this replace an earlier decision?</b> On <b>${esc(topicName(t.topic))}</b> you agreed earlier (${esc(new Date(t.replaces.date).toLocaleDateString())}):
          <span class="old">“${esc(t.replaces.prompt)}”</span></span></div>
        <div class="replace-a"><button class="btn small primary" data-action="supersede-yes">Yes, the new answer replaces it</button>
          <button class="btn small" data-action="supersede-no">No, keep both</button>
          <button class="act link" data-action="view-old" data-old="${esc(t.replaces.id)}">${ICON.open} See the old answer</button></div></div>` : '';
    const replacedBy = t.replacedBy ? `<div class="replaced-by">${ICON.history} Replaced by a newer decision: “${esc(t.replacedBy.prompt)}”</div>` : '';
    const olderBox = t.newerId ? `<div class="older-box">${ICON.history}<span><b>You asked this again later.</b> The newer answer is the one in your Code Report — no need to decide on this one.</span>
        <button class="act link" data-action="goto-newer" data-newer="${esc(t.newerId)}">Show the newer answer</button></div>` : '';
    const changed = changedNote(t);
    const staleBox = changed ? `<div class="stale-box">${ICON.warn}<span><b>Check:</b> ${esc(changed)} Ask again for an up-to-date answer.</span></div>` : '';
    const ev = t.evidence;
    const evBox = !ev ? '' : ev.removed
      ? `<div class="stale-box">${ICON.warn}<span><b>Code removed:</b> this answer's code was taken out of ${esc(ev.file)} again soon after. Did it not work?</span>
          <button class="act link" data-action="open-evidence">Open ${esc(ev.file.split('/').pop())}</button></div>`
      : `<div class="ev-box">${ICON.check}<span><b>You used this answer:</b> ${ev.matched} of ${ev.total} of its code lines are in ${esc(ev.file)}, so it counts as Agreed.</span>
          <button class="act link" data-action="open-evidence">Open ${esc(ev.file.split('/').pop())}</button></div>`;
    const fs = t.fileSummaries && t.fileSummaries.length ? t.fileSummaries : null;
    const fileBox = !fs ? '' : `<div class="file-box"><div class="file-box-head"><b>Each file's summary</b>
        <span>✓ / ✗ one file — wins over the buttons below. Disagreed files are asked again by /codebase-understand and left out of the Codebase Guide.</span></div>
        ${fs.map((/** @type {any} */ f) => {
          const eff = f.verdict || (t.status === 'AGREED' || t.status === 'DISAGREED' ? t.status : null);
          return `<div class="file-row ${eff === 'AGREED' ? 'ok' : eff === 'DISAGREED' ? 'no' : ''}"><code>${esc(f.path)}</code>
            ${f.verdict ? '' : `<span class="file-follow">${eff ? 'as the answer' : 'not decided'}</span>`}
            <button class="act agree ${f.verdict === 'AGREED' ? 'on' : ''}" data-action="file-verdict" data-file="${esc(f.path)}" data-verdict="AGREED" title="Agree with this file's summary">${ICON.check}</button>
            <button class="act reject ${f.verdict === 'DISAGREED' ? 'on' : ''}" data-action="file-verdict" data-file="${esc(f.path)}" data-verdict="DISAGREED" title="Disagree with this file's summary">${ICON.x}</button></div>`;
        }).join('')}</div>`;
    return `${replaceBox}${replacedBy}${olderBox}${staleBox}${evBox}${verifiedBox(t)}${deepBox(t)}${repairBox(t)}${wroteBox(t)}${metaLine(t)}
      <div class="answer ${clampLong && long && !expanded ? 'clamped' : ''}">${markdown(t.answer)}${t.answerTruncated ? '<p class="trunc">Very long answer — open it in the editor to see all of it.</p>' : ''}</div>
      ${fileBox}
      ${t.note && !editing ? `<div class="note"><b>Your note:</b> ${esc(t.note)}</div>` : ''}
      ${editing ? `<div class="note-edit"><textarea placeholder="What should the AI do differently? (saved as your note)">${esc(t.note || '')}</textarea>
        <div class="row"><button class="btn small" data-action="cancel-note">Cancel</button><button class="btn small primary" data-action="save-note">Save note</button></div></div>` : ''}
      <div class="card-foot">
        <button class="act agree ${t.status === 'AGREED' ? 'on' : ''}" data-action="status" data-status="AGREED" title="Agree (Ctrl+Alt+A)">${ICON.check} Agree</button>
        <button class="act reject ${t.status === 'DISAGREED' ? 'on' : ''}" data-action="status" data-status="DISAGREED" title="Disagree (Ctrl+Alt+R)">${ICON.x} Disagree</button>
        <button class="act open ${t.status === 'OPEN' ? 'on' : ''}" data-action="status" data-status="OPEN" title="Keep open (Ctrl+Alt+O)">${ICON.circle} Open</button>
        <button class="act verify" data-action="verify" title="Are the claims of this answer true in your project?">${ICON.search || ICON.spark} ${t.verified ? 'Verify again' : 'Verify'}</button>
        <button class="act verify" data-action="deep" ${t.deep && t.deep.reading ? 'disabled' : ''} title="What happens when somebody really uses this? Uses your own Antigravity AI, about 2 questions.">${ICON.spark} Deep check</button>
        ${suggestionChip(t)}
        <span class="foot-spacer"></span>
        ${clampLong && long ? `<button class="act link" data-action="toggle">${expanded ? 'Show less' : 'Show full answer'}</button>` : ''}
        <button class="act link" data-action="note">${ICON.note} ${t.note ? 'Edit note' : 'Add note'}</button>
        <button class="act link" data-action="view" title="Open in the editor">${ICON.open} Open</button>
      </div>`;
  }

  const checkbox = (/** @type {any} */ t) =>
    `<input type="checkbox" class="pick" data-pick="${esc(t.id)}" ${ui.selected.has(t.id) ? 'checked' : ''} aria-label="Select this answer">`;

  function row(/** @type {any} */ t) {
    const s = STATUS[t.status] || STATUS.OPEN;
    const open = ui.expanded.has(t.id) || ui.editing === t.id;
    return `<article class="row-item ${open ? 'open' : ''} ${t.newerId ? 'older' : ''}" data-id="${esc(t.id)}" data-status="${t.status}">
      <div class="row-head" data-action="row">
        ${checkbox(t)}
        <span class="status">${s.sym} ${s.label}</span>
        ${t.kind ? `<span class="tag code">${esc(KIND[t.kind] || t.kind)}</span>` : ''}
        ${t.wrote?.length ? `<span class="tag code" title="${esc(t.wrote.join(', '))}">${t.wrote.length} file${t.wrote.length === 1 ? '' : 's'}</span>` : ''}
        <span class="row-prompt">${esc(t.prompt) || '<i>(empty message)</i>'}</span>
        ${t.note ? `<span class="has-note" title="${esc(t.note)}">${ICON.note}</span>` : ''}
        ${open ? '' : suggestionChip(t)}
        ${t.replaces && !open ? `<span class="sugg rep" style="--c:var(--review)" title="Click to decide">${ICON.history} Replaces an older answer?</span>` : ''}
        ${t.evidence && !t.evidence.removed && t.status === 'AGREED' && !open ? `<span class="tag ev-tag" title="Its code is in ${esc(t.evidence.file)} — counted as Agreed">${ICON.check} used in ${esc(t.evidence.file.split('/').pop())}</span>` : ''}
        ${t.newerId && !open ? `<span class="tag older-tag" title="The same question was asked again — the newer answer counts">Newer answer exists</span>` : ''}
        ${changedNote(t) && !open ? `<span class="sugg rep" style="--c:var(--review)" title="${esc(changedNote(t))}">${ICON.warn} File changed</span>` : ''}
        <span class="time" title="${esc(new Date(t.timestamp).toLocaleString())}">${esc(when(t.timestamp))}</span>
        <span class="chev">${ICON.chev}</span>
      </div>
      ${open ? `<div class="row-body">${body(t, false)}</div>` : ''}
    </article>`;
  }

  function card(/** @type {any} */ t) {
    const s = STATUS[t.status] || STATUS.OPEN;
    return `<article class="card ${ui.expanded.has(t.id) ? 'expanded' : ''} ${t.newerId ? 'older' : ''}" data-id="${esc(t.id)}" data-status="${t.status}">
      <div class="card-head">${checkbox(t)}<span class="status">${s.sym} ${s.label}</span>
        <div class="prompt">${esc(t.prompt) || '<i>(empty message)</i>'}</div>
        <span class="time" title="${esc(new Date(t.timestamp).toLocaleString())}">${esc(when(t.timestamp))}</span></div>
      ${body(t, true)}
    </article>`;
  }

  function emptyState() {
    if (!state.turns.length) {
      return `<div class="empty"><div class="empty-ic">${ICON.chat}</div><h2>No AI answers yet</h2>Ask the AI something in this project's chat — every answer shows up here.<br><br>
        <button class="btn" data-cmd="ingestNow">${ICON.sync} Sync chats now</button></div>`;
    }
    if (ui.view === 'NEEDS_REVIEW' && !ui.query.trim()) {
      const o = countFor('OPEN');
      return `<div class="empty done"><div class="empty-ic ok">${ICON.check}</div><h2>All caught up</h2>
        Nothing needs your decision right now — the auto-labeller handled the rest, and no answer replaces an older one.<br>
        ${o ? `${o} answer${o === 1 ? ' is' : 's are'} Open (no reaction yet) — that's fine, Open answers simply stay out of your report.` : ''}<br><br>
        <button class="btn" data-view="ALL">See all answers</button> <button class="btn primary" data-cmd="exportReport">${ICON.pdf} Export report</button></div>`;
    }
    return `<div class="empty"><h2>Nothing here</h2>${ui.query.trim() ? 'No answer matches your search.' : ui.view === 'CODE' ? 'Answers appear here when the AI writes or changes files, or when you use /codereview, /codeunderstand or /codetest.' : 'No answers in this view yet.'}</div>`;
  }

  function renderList() {
    const el = $('#list');
    const list = visibleTurns();
    renderBanner();
    renderSelbar();
    if (!list.length) { el.innerHTML = emptyState(); return; }
    let budget = ui.shown;
    const parts = [];
    for (const g of groupsOf(list)) {
      if (budget <= 0) break;
      const open = isOpen(g);
      const ids = g.turns.map(t => t.id);
      const allSel = ids.every(id => ui.selected.has(id));
      const decided = g.turns.filter(t => t.status === 'AGREED' || t.status === 'DISAGREED').length;
      parts.push(`<section class="group ${open ? 'open' : ''}" data-group="${esc(g.key)}">
        <div class="group-head">
          <input type="checkbox" class="pick" data-pick-group="${esc(g.key)}" ${allSel ? 'checked' : ''} aria-label="Select this chat">
          <button class="group-toggle" data-action="group" aria-expanded="${open}"><span class="chev">${ICON.chev}</span>
            <span class="g-day">${esc(g.day)}</span><span class="g-chat">${ICON.chat} ${esc(g.chat)}</span></button>
          <span class="g-count">${g.turns.length} answer${g.turns.length === 1 ? '' : 's'}${decided && decided < g.turns.length ? ` · ${decided} decided` : ''}</span>
        </div>
        ${open ? `<div class="group-body">${g.turns.slice(0, budget).map(ui.mode === 'cards' ? card : row).join('')}</div>` : ''}
      </section>`);
      if (open) budget -= g.turns.length;
    }
    const left = list.length - ui.shown;
    el.innerHTML = parts.join('') + (budget <= 0 && left > 0 ? `<button class="btn more" data-action="more">Show more</button>` : '');
  }

  // ---------- render: side panels ----------
  function renderSide() {
    const c = state.counts;
    const total = Math.max(1, state.total);
    const seg = ['AGREED', 'DISAGREED', 'NEEDS_REVIEW', 'OPEN', 'SUPERSEDED'];
    const decided = c.AGREED + c.DISAGREED;
    $('#overview').innerHTML = `
      <h3>Overview <span class="right">${state.total} answers</span></h3>
      <div class="big">${c.AGREED}<small>agreed · in your report</small></div>
      <div class="stack">${seg.map(k => c[k] ? `<span style="width:${(c[k] / total) * 100}%;background:${STATUS[k].color}" title="${STATUS[k].label}: ${c[k]}"></span>` : '').join('')}</div>
      <div class="legend">${seg.filter(k => k !== 'SUPERSEDED' || c[k]).map(k => `<button class="k" data-view="${k}"><i style="background:${STATUS[k].color}"></i>${STATUS[k].label}</button><span class="v">${c[k]}</span>`).join('')}</div>
      ${state.decisionsFile ? `<button class="decisions" data-cmd="openDecisions" title="${esc(state.decisionsFile)}">${ICON.book} <span><b>${c.AGREED}</b> agreed decision${c.AGREED === 1 ? '' : 's'} the AI follows in new chats</span></button>` : ''}
      <p class="muted" style="margin:10px 0 0">${decided ? `${Math.round((decided / total) * 100)}% of answers have a decision.` : 'Mark answers to build your report.'}</p>`;

    $('#labelling').innerHTML = `<h3>Auto-labelling</h3>
      <p class="muted" style="margin:0">${esc(state.classifier.description)}</p>
      <div class="btns"><button class="btn small" data-cmd="chooseClassifier">Change…</button><button class="btn small" data-cmd="testClassifier">Test</button></div>`;

    const a = state.account;
    let acc;
    if (a.state === 'off') {
      acc = `<p class="muted" style="margin:0">Reads code and explains files. Use your Antigravity (no key), or your own Groq or OpenRouter key.</p>
        <div class="btns"><button class="btn small" data-cmd="setVerifyKey">Choose…</button><button class="btn small" data-cmd="explainCodebaseCloud">Explain files</button></div>`;
    } else if (!a.signedIn) {
      acc = `<p class="muted" style="margin:0">Sign in with your CodeRoof account to use CodeRoof AI for labelling (free daily labels).</p>
        <div class="btns"><button class="btn small primary" data-cmd="signIn">Sign in</button></div>`;
    } else {
      const pct = a.limit ? Math.min(100, Math.round((a.used / a.limit) * 100)) : 0;
      acc = `<div class="kv"><span class="k">Account</span><span class="v" title="${esc(a.email)}">${esc(a.email)}</span></div>
        <div class="kv"><span class="k">Plan</span><span class="v">${esc(a.plan)}</span></div>
        ${a.limit != null ? `<div class="usage ${pct >= 100 ? 'full' : ''}"><i style="width:${pct}%"></i></div>
        <div class="kv"><span class="k">Labels today</span><span class="v">${a.used} / ${a.limit}</span></div>` : ''}
        ${a.state === 'no-consent' ? '<p class="muted">CodeRoof AI is not allowed yet — run Test to give consent.</p>' : ''}
        ${a.state === 'limited' ? '<p class="muted">Daily limit reached — answers wait for the reset or a local AI.</p>' : ''}
        <div class="btns"><button class="btn small" data-cmd="account">Account & usage…</button></div>`;
    }
    $('#account').innerHTML = `<h3>${a.state === 'off' ? 'My AI' : 'CodeRoof AI'}</h3>${acc}`;

    const sent = state.sentToday;
    $('#privacy').innerHTML = `<h3>Privacy</h3>
      <div class="kv"><span class="k">Data sent today</span><span class="v">${sent.length ? `${sent.length} request${sent.length === 1 ? '' : 's'}` : '<b style="color:var(--agreed)">nothing</b>'}</span></div>
      <p class="muted" style="margin:6px 0 0">Labels: code blocks and secrets are removed before anything is sent. Verifier with AI: sends the answer and small pieces of your code, only after you allowed it for this project. Explain files and Deep check: whole files, asked first. Secrets are masked. Rules and local AI never leave this PC.</p>
      ${sent.length ? `<ul class="sent">${sent.slice(0, 30).map((/** @type {any} */ e) => `<li><b>${esc(new Date(e.ts).toLocaleTimeString())}</b> ${esc(e.preview)}</li>`).join('')}</ul>` : ''}
      <div class="btns"><button class="btn small" data-cmd="toggleRecording">${state.recording ? 'Pause recording' : 'Resume recording'}</button></div>`;

    $('#commands').innerHTML = `<h3>Chat commands <span class="right">click to copy</span></h3>
      <div class="cmds">${state.commands.map((/** @type {any} */ c) => `<button class="cmd" data-copy="${esc(c.name)}" title="Copy ${esc(c.name)}"><code>${esc(c.name)}</code><span>${esc(c.what)}</span></button>`).join('')}</div>`;
  }

  function render() {
    if (!state) return;
    // Nothing to decide on first load → start on All answers instead of an empty inbox.
    if (!ui.viewChosen && ui.view === 'NEEDS_REVIEW' && countFor('NEEDS_REVIEW') === 0 && state.turns.length) ui.view = 'ALL';
    // Selection only keeps answers that still exist.
    for (const id of [...ui.selected]) if (!byId(id)) ui.selected.delete(id);
    renderHeader();
    renderNav();
    renderList();
    renderSide();
  }

  function setView(/** @type {string} */ v) {
    ui.view = v; ui.viewChosen = true; ui.shown = 80; ui.selected.clear();
    renderNav(); renderList();
    window.scrollTo(0, 0); // not scrollIntoView: the first answer would slide under the sticky bars
  }

  // ---------- events ----------
  document.addEventListener('change', e => {
    const t = /** @type {HTMLInputElement} */ (e.target);
    if (t.id === 'smalltalk') { ui.smallTalk = t.checked; persist(); renderNav(); renderList(); return; }
    if (t.dataset.pick) { t.checked ? ui.selected.add(t.dataset.pick) : ui.selected.delete(t.dataset.pick); renderSelbar(); return; }
    if (t.dataset.pickGroup) {
      const g = groupsOf(visibleTurns()).find(x => x.key === t.dataset.pickGroup);
      for (const x of g ? g.turns : []) t.checked ? ui.selected.add(x.id) : ui.selected.delete(x.id);
      renderList();
    }
  });

  document.addEventListener('click', e => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target.closest('input.pick')) return; // handled by 'change'
    const v = /** @type {HTMLElement|null} */ (target.closest('[data-view]'));
    if (v) { setView(v.dataset.view || 'ALL'); return; }
    const md = /** @type {HTMLElement|null} */ (target.closest('[data-mode]'));
    if (md) { ui.mode = md.dataset.mode || 'list'; persist(); renderNav(); renderList(); return; }
    const cmd = /** @type {HTMLElement|null} */ (target.closest('[data-cmd]'));
    if (cmd) { send({ type: 'command', name: cmd.dataset.cmd }); return; }
    const copy = /** @type {HTMLElement|null} */ (target.closest('[data-copy]'));
    if (copy) { send({ type: 'copy', text: copy.dataset.copy || '' }); toast(`Copied ${copy.dataset.copy} — paste it in the chat`); return; }
    const bulk = /** @type {HTMLElement|null} */ (target.closest('[data-bulk]'));
    if (bulk) {
      const ids = [...ui.selected];
      send({ type: 'bulkStatus', ids, status: bulk.dataset.bulk });
      toast(`${ids.length} answer${ids.length === 1 ? '' : 's'} → ${STATUS[bulk.dataset.bulk || 'OPEN'].label}`);
      ui.selected.clear(); renderSelbar();
      return;
    }
    const act = /** @type {HTMLElement|null} */ (target.closest('[data-action]'));
    if (!act) return;
    const action = act.dataset.action;
    if (action === 'more') { ui.shown += 80; renderList(); return; }
    if (action === 'accept-all') { send({ type: 'acceptSuggestions' }); return; }
    if (action === 'clear-sel') { ui.selected.clear(); renderList(); return; }
    if (action === 'group') {
      const g = /** @type {HTMLElement|null} */ (act.closest('[data-group]'));
      const key = g?.dataset.group || '';
      const wasOpen = g?.classList.contains('open');
      if (wasOpen) { ui.groupsClosed.add(key); ui.groupsOpen.delete(key); } else { ui.groupsOpen.add(key); ui.groupsClosed.delete(key); }
      renderList();
      return;
    }
    const el = /** @type {HTMLElement|null} */ (act.closest('[data-id]'));
    const id = el?.dataset.id;
    if (!el || !id) return;
    switch (action) {
      case 'row':
        if (target.closest('button')) return;
        forgetCode(id);
        ui.expanded.has(id) ? ui.expanded.delete(id) : ui.expanded.add(id);
        if (!ui.expanded.has(id) && ui.editing === id) ui.editing = null;
        renderList();
        break;
      case 'status': {
        send({ type: 'setStatus', id, status: act.dataset.status });
        const st = STATUS[act.dataset.status || 'OPEN'];
        toast(`${st.sym} ${st.label}`);
        break;
      }
      case 'toggle': forgetCode(id); ui.expanded.has(id) ? ui.expanded.delete(id) : ui.expanded.add(id); renderList(); break;
      case 'open-file': e.preventDefault(); send({ type: 'openFile', id, file: act.dataset.file }); break;
      case 'verify': send({ type: 'verify', id }); break;
      case 'deep': send({ type: 'deep', id }); break;
      case 'repair': send({ type: 'repair', id }); toast('Copied. Ctrl+V, then Enter in the chat'); break;
      case 'suggestion': send({ type: 'suggestion', id }); break;
      case 'view': send({ type: 'view', id }); break;
      case 'open-evidence': send({ type: 'openEvidence', id }); break;
      case 'file-verdict': {
        const t = byId(id);
        const f = t?.fileSummaries?.find((/** @type {any} */ x) => x.path === act.dataset.file);
        if (!f) break;
        const v = f.verdict === act.dataset.verdict ? null : act.dataset.verdict;   // click again = clear
        send({ type: 'setFileVerdict', id, file: f.path, verdict: v });
        toast(v ? `${STATUS[v].sym} ${f.path.split('/').pop()}` : `${f.path.split('/').pop()} follows the answer`);
        break;
      }
      case 'view-old': send({ type: 'view', id: act.dataset.old }); break;
      case 'goto-newer': {
        const nid = act.dataset.newer || '';
        const newer = byId(nid);
        if (!newer) break;
        if (!visibleTurns().some((/** @type {any} */ x) => x.id === nid)) { ui.view = 'CODE'; ui.viewChosen = true; ui.query = ''; search.value = ''; renderNav(); }
        ui.expanded.add(nid);
        const g = groupsOf(visibleTurns()).find(x => x.turns.some((/** @type {any} */ y) => y.id === nid));
        if (g) { ui.groupsOpen.add(g.key); ui.groupsClosed.delete(g.key); }
        renderList();
        document.querySelector(`[data-id="${CSS.escape(nid)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        break;
      }
      case 'topic': send({ type: 'editTopic', id }); break;
      case 'supersede-yes': send({ type: 'supersede', id, accept: true }); toast('Older answer replaced — it leaves your report'); break;
      case 'supersede-no': send({ type: 'supersede', id, accept: false }); toast('Keeping both'); break;
      case 'note':
        ui.editing = id; ui.expanded.add(id); renderList();
        /** @type {HTMLTextAreaElement|null} */ (document.querySelector(`[data-id="${CSS.escape(id)}"] textarea`))?.focus();
        break;
      case 'cancel-note': ui.editing = null; renderList(); break;
      case 'save-note': {
        const ta = /** @type {HTMLTextAreaElement|null} */ (el.querySelector('textarea'));
        send({ type: 'setNote', id, note: ta?.value ?? '' });
        ui.editing = null;
        toast('Note saved');
        break;
      }
    }
  });

  // Status buttons inside a list row's header are handled above; clicks on the row toggle it.
  const search = /** @type {HTMLInputElement} */ ($('#search'));
  let timer = 0;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => { ui.query = search.value; ui.shown = 80; renderList(); }, 120);
  });
  document.addEventListener('keydown', e => {
    const tag = document.activeElement?.tagName;
    if (e.key === '/' && tag !== 'TEXTAREA' && tag !== 'INPUT') { e.preventDefault(); search.focus(); }
    if (e.key === 'Escape') {
      if (ui.editing) { ui.editing = null; renderList(); } else if (ui.selected.size) { ui.selected.clear(); renderList(); }
    }
  });

  // A file is opened or closed: its code is only built when it is open.
  document.addEventListener('click', e => {
    const sum = /** @type {HTMLElement} */ (e.target).closest?.('details.file > summary');
    if (!sum || e.defaultPrevented) return;
    e.preventDefault();
    const d = /** @type {HTMLDetailsElement} */ (sum.parentElement);
    ui.filesOpen.set(d.dataset.file, !d.open);
    renderList();
    /** @type {HTMLElement|null} */ (document.querySelector(`details.file[data-file="${CSS.escape(d.dataset.file || '')}"] > summary`))?.focus({ preventScroll: true });
  });

  window.addEventListener('message', e => {
    const msg = e.data;
    if (msg?.type === 'code' && ui.codeAsked.has(msg.id)) { ui.code.set(ui.codeAsked.get(msg.id), msg.files || null); if (state) renderList(); }
    if (msg?.type === 'state') { state = msg.state; render(); }
    if (msg?.type === 'setView' && typeof msg.view === 'string') { if (state) setView(msg.view); else { ui.view = msg.view; ui.viewChosen = true; } }
  });
  send({ type: 'ready' });
})();
