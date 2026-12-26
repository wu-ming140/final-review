/* 大学期末复习 · 六科合练
 * 纯静态单页应用；题库数据由 assets/data.js 提供，进度保存在 localStorage。
 */
(function () {
  'use strict';

  const DATA = window.QUIZ_DATA;
  const STORAGE_KEY = 'final-review-six-subjects-v1';
  const AUTO_TYPES = new Set(['single', 'multiple', 'tf', 'reading']);

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------------ *
   * Markdown / KaTeX rendering
   * ------------------------------------------------------------------ */

  function protectCodeSpans(escaped, codeSpans) {
    return escaped.replace(/`([^`]+)`/g, function (_, code) {
      const index = codeSpans.length;
      codeSpans.push('<code>' + code + '</code>');
      return '\u0000' + index + '\u0000';
    });
  }

  function formatInline(escaped) {
    const codeSpans = [];
    let text = protectCodeSpans(escaped, codeSpans);
    // Split around math so $...$ is passed through to KaTeX untouched.
    const parts = text.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*?\$)/g);
    const out = parts.map(function (part) {
      if (part.length >= 2 && part.slice(0, 2) === '$$') return part;
      if (part.length >= 2 && part[0] === '$' && part[part.length - 1] === '$') return part;
      part = part.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      part = part.replace(/~~([^~]+)~~/g, '<del>$1</del>');
      return part;
    }).join('');
    return out.replace(/\u0000(\d+)\u0000/g, function (_, index) {
      return codeSpans[Number(index)] || '';
    });
  }

  function splitTableRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    const cells = [];
    let current = '';
    let inCode = false;
    let math = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '`') {
        inCode = !inCode;
        current += ch;
        continue;
      }
      if (!inCode && ch === '$') {
        if (math === 0) {
          if (s[i + 1] === '$') {
            math = 2;
            current += '$$';
            i++;
            continue;
          }
          math = 1;
          current += '$';
          continue;
        }
        if (math === 1) {
          math = 0;
          current += '$';
          continue;
        }
        math = 0;
        current += '$$';
        i++;
        continue;
      }
      if (ch === '|' && !inCode && math === 0) {
        cells.push(current.trim());
        current = '';
        continue;
      }
      current += ch;
    }
    cells.push(current.trim());
    return cells;
  }

  function isEmptyLine(line) { return !line || !line.trim(); }
  function isFence(line) { return /^\s*```/.test(line); }
  function isTableStart(lines, i) {
    return /^\s*\|/.test(lines[i] || '') && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '');
  }
  function isListItem(line) { return /^\s*[-*]\s+/.test(line); }
  function isOrderedItem(line) { return /^\s*\d+[.)]\s+/.test(line); }
  function isListMarker(line) { return isListItem(line) || isOrderedItem(line); }
  function headingMatch(line) { return line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*$/); }
  function isQuote(line) { return /^\s*>\s?/.test(line); }
  function isHr(line) { return /^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line); }

  function renderListBlock(items) {
    if (!items.length) return '';
    const indents = Array.from(new Set(items.map(function (it) { return it.indent; }))).sort(function (a, b) { return a - b; });
    const levelOf = new Map();
    indents.forEach(function (value, index) { levelOf.set(value, index); });
    const root = { level: -1, children: [] };
    const stack = [root];
    items.forEach(function (item) {
      const level = levelOf.get(item.indent);
      while (stack.length > 1 && level <= stack[stack.length - 1].level) stack.pop();
      const node = {
        level: level,
        tag: item.tag,
        text: item.text,
        children: []
      };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    });

    function renderNodes(nodes) {
      let html = '';
      let i = 0;
      while (i < nodes.length) {
        const tag = nodes[i].tag;
        let j = i;
        while (j < nodes.length && nodes[j].tag === tag) j++;
        html += '<' + tag + '>';
        for (let k = i; k < j; k++) {
          const node = nodes[k];
          html += '<li>' + formatInline(escapeHtml(node.text));
          if (node.children.length) html += renderNodes(node.children);
          html += '</li>';
        }
        html += '</' + tag + '>';
        i = j;
      }
      return html;
    }

    return renderNodes(root.children);
  }

  function renderMarkdown(source) {
    if (source == null) return '';
    let text = String(source).replace(/\r\n?/g, '\n').trim();
    if (!text) return '';
    const lines = text.split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Display math block: a line that starts with $$ (delimiters may span lines).
      if (/^\s*\$\$/.test(line)) {
        const block = [];
        // Single-line $$...$$ block.
        if (line.trim().length > 4 && line.trim().endsWith('$$') && (line.trim().match(/\$\$/g) || []).length >= 2) {
          block.push(line);
          i++;
        } else {
          while (i < lines.length) {
            block.push(lines[i]);
            const trimmed = lines[i].trim();
            i++;
            if (trimmed !== '$$' && trimmed.endsWith('$$') && trimmed.length > 2) break;
            if (trimmed === '$$' && block.length > 1) break;
          }
        }
        out.push('<div class="math-block">' + escapeHtml(block.join('\n')) + '</div>');
        continue;
      }

      // Headings.
      const heading = headingMatch(line);
      if (heading) {
        const level = heading[1].length;
        out.push('<h' + level + '>' + formatInline(escapeHtml(heading[2])) + '</h' + level + '>');
        i++;
        continue;
      }

      // Fenced code block.
      if (isFence(line)) {
        i++;
        const code = [];
        while (i < lines.length && !isFence(lines[i])) {
          code.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        out.push('<pre class="code-block"><code>' + escapeHtml(code.join('\n')) + '</code></pre>');
        continue;
      }

      // Markdown table.
      if (isTableStart(lines, i)) {
        const header = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        let html = '<div class="table-wrap"><table class="md-table"><thead><tr>';
        html += header.map(function (c) {
          return '<th>' + formatInline(escapeHtml(c)) + '</th>';
        }).join('');
        html += '</tr></thead><tbody>';
        rows.forEach(function (row) {
          html += '<tr>' + row.map(function (c) {
            return '<td>' + formatInline(escapeHtml(c)) + '</td>';
          }).join('') + '</tr>';
        });
        html += '</tbody></table></div>';
        out.push(html);
        continue;
      }

      // Unordered and ordered lists, including nested lists.
      if (isListMarker(line)) {
        const items = [];
        while (i < lines.length && isListMarker(lines[i])) {
          const m = lines[i].match(/^([ \t]*)([-*+]|\d+[.)])\s+(.*)$/);
          if (!m) break;
          const indent = m[1].replace(/\t/g, '    ').length;
          const ordered = /^\d+[.)]$/.test(m[2]);
          items.push({ indent: indent, tag: ordered ? 'ol' : 'ul', text: m[3] });
          i++;
        }
        out.push(renderListBlock(items));
        continue;
      }

      // Blockquote.
      if (isQuote(line)) {
        const quote = [];
        while (i < lines.length && isQuote(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push('<blockquote>' + formatInline(escapeHtml(quote.join('\n'))).replace(/\n/g, '<br>') + '</blockquote>');
        continue;
      }

      // Horizontal rule.
      if (isHr(line)) {
        out.push('<hr>');
        i++;
        continue;
      }

      // Paragraph.
      const para = [];
      while (i < lines.length && !isEmptyLine(lines[i]) && !isFence(lines[i]) &&
             !/^\s*\|/.test(lines[i]) && !isListMarker(lines[i]) && !headingMatch(lines[i]) &&
             !isQuote(lines[i]) && !isHr(lines[i]) && !/^\s*\$\$/.test(lines[i])) {
        para.push(lines[i]);
        i++;
      }
      if (para.length) {
        out.push('<p>' + formatInline(escapeHtml(para.join('\n'))).replace(/\n/g, '<br>') + '</p>');
      } else {
        i++;
      }
    }
    return out.join('');
  }

  function renderMath(root) {
    if (!root || typeof window.renderMathInElement !== 'function') return;
    try {
      window.renderMathInElement(root, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '\\[', right: '\\]', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false }
        ],
        throwOnError: false,
        ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option']
      });
    } catch (e) {
      console.warn('KaTeX render skipped:', e);
    }
  }

  /* ------------------------------------------------------------------ *
   * Storage
   * ------------------------------------------------------------------ */

  function emptyStore() {
    return { progress: {}, lastSubject: null, mode: 'practice', lastDoc: {} };
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
            lastSubject: typeof parsed.lastSubject === 'string' ? parsed.lastSubject : null,
            mode: parsed.mode === 'study' ? 'study' : 'practice',
            lastDoc: parsed.lastDoc && typeof parsed.lastDoc === 'object' ? parsed.lastDoc : {}
          };
        }
      }
    } catch (e) { /* file:// / private mode may block localStorage */ }
    return emptyStore();
  }

  function saveStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (e) { /* ignore */ }
  }

  function subjectRecords(subjectId) {
    if (!store.progress[subjectId]) store.progress[subjectId] = {};
    return store.progress[subjectId];
  }

  function getRecord(q) {
    const map = store.progress[q.subjectId];
    return map ? map[q.id] : null;
  }

  function patchRecord(q, patch) {
    const map = store.progress[q.subjectId] || (store.progress[q.subjectId] = {});
    const rec = Object.assign({}, map[q.id] || {}, patch);
    map[q.id] = rec;
    saveStore();
    return rec;
  }

  function removeRecordState(q) {
    const map = store.progress[q.subjectId];
    if (!map) return;
    const rec = map[q.id];
    if (!rec) return;
    delete rec.state;
    delete rec.selected;
    if (rec.marked) map[q.id] = { marked: true };
    else delete map[q.id];
    saveStore();
  }

  /* ------------------------------------------------------------------ *
   * UI state
   * ------------------------------------------------------------------ */

  if (!DATA || !Array.isArray(DATA.subjects) || !DATA.subjects.length) {
    document.getElementById('questionCard').innerHTML =
      '<div class="error-box">没有找到题库数据。请确认 assets/data.js 与 index.html 在同一个网站目录中。</div>';
    return;
  }

  const SUBJECTS = DATA.subjects;
  const SUBJECT_BY_ID = new Map(SUBJECTS.map(function (s) { return [s.id, s]; }));

  let store = loadStore();
  const ui = {
    subjectId: null,
    currentId: null,
    statusFilter: 'all',
    typeFilter: null,
    paperFilter: 'all',
    mode: store.mode === 'study' ? 'study' : 'practice',
    studyDocId: null,
    currentStudyDoc: null,
    revealed: new Set(),
    multipleSelection: new Set()
  };

  const subjectTabsEl = $('#subjectTabs');
  const viewSwitchEl = $('#viewSwitch');
  const practiceWorkspaceEl = $('#practiceWorkspace');
  const studyWorkspaceEl = $('#studyWorkspace');
  const studyCardEl = $('#studyCard');
  const tocCardEl = $('#tocCard');
  const questionCardEl = $('#questionCard');
  const answerCardEl = $('#answerCard');
  const topStatsEl = $('#topStats');
  const subjectTitleEl = $('#subjectTitle');
  const subjectDescEl = $('#subjectDesc');
  const subjectEyebrowEl = $('#subjectEyebrow');

  function currentSubject() {
    return SUBJECT_BY_ID.get(ui.subjectId) || SUBJECTS[0];
  }

  function subjectQuestions(s) {
    return s.questions || [];
  }

  function baseQuestions() {
    const s = currentSubject();
    return subjectQuestions(s).filter(function (q) {
      const paperOk = ui.paperFilter === 'all' || q.paper === ui.paperFilter;
      const typeOk = !ui.typeFilter || q.typeLabel === ui.typeFilter;
      return paperOk && typeOk;
    });
  }

  function statusMatches(q, status) {
    if (status === 'all') return true;
    const rec = getRecord(q);
    if (status === 'unseen') return !(rec && rec.state);
    if (status === 'wrong') return !!(rec && rec.state === 'wrong');
    if (status === 'marked') return !!(rec && rec.marked);
    return true;
  }

  function filteredQuestions() {
    return baseQuestions().filter(function (q) {
      return statusMatches(q, ui.statusFilter);
    });
  }

  function filteredPosition(id) {
    return filteredQuestions().findIndex(function (q) { return q.id === id; });
  }

  function getQuestionById(id) {
    const s = currentSubject();
    return subjectQuestions(s).find(function (q) { return q.id === id; }) || null;
  }

  /* ------------------------------------------------------------------ *
   * Theme / subject tabs / header
   * ------------------------------------------------------------------ */

  function applySubjectTheme(s) {
    document.documentElement.style.setProperty('--subject', s.accent || '#0f766e');
    document.documentElement.style.setProperty('--subject-soft', s.accent2 || '#ccfbf1');
  }

  function renderSubjectTabs() {
    subjectTabsEl.innerHTML = SUBJECTS.map(function (s) {
      const active = s.id === ui.subjectId ? ' active' : '';
      return '<button type="button" class="subject-tab' + active + '" data-subject="' + escapeHtml(s.id) +
        '" style="--accent:' + escapeHtml(s.accent) + ';--accent-soft:' + escapeHtml(s.accent2) + '" title="' +
        escapeHtml(s.name) + '">' +
        '<span class="tab-icon">' + escapeHtml(s.icon) + '</span>' +
        '<span class="tab-name">' + escapeHtml(s.short) + '</span></button>';
    }).join('');
    const activeTab = subjectTabsEl.querySelector('.subject-tab.active');
    if (activeTab && typeof activeTab.scrollIntoView === 'function') {
      try {
        activeTab.scrollIntoView({ block: 'nearest', inline: 'center' });
      } catch (e) { /* ignore */ }
    }
  }

  function formatChars(count) {
    const n = Number(count) || 0;
    if (n >= 10000) {
      return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万字';
    }
    return n + ' 字';
  }

  function renderHeader() {
    const s = currentSubject();
    subjectEyebrowEl.textContent = ui.mode === 'study' ? '学习资料' : '当前科目';
    subjectTitleEl.textContent = s.name;
    if (ui.mode === 'study') {
      const doc = ui.currentStudyDoc;
      subjectDescEl.textContent = doc
        ? doc.label + ' · 约 ' + formatChars(doc.chars)
        : '正在加载学习资料…';
    } else {
      subjectDescEl.textContent = s.desc || '';
    }
    const qs = subjectQuestions(s);
    const total = qs.length;
    const records = qs.map(getRecord).filter(function (r) { return r && r.state; });
    const done = records.length;
    const correct = records.filter(function (r) { return r.state === 'correct'; }).length;
    const acc = done ? Math.round(correct / done * 100) : null;
    topStatsEl.innerHTML =
      '<div class="stat"><span class="stat-label">已完成</span><strong>' + done + '</strong><span class="stat-total">/ ' + total + '</span></div>' +
      '<div class="stat dot"><span class="stat-label">已掌握</span><strong>' + correct + '</strong></div>' +
      '<div class="stat dot"><span class="stat-label">正确率</span><strong>' + (acc == null ? '—' : acc + '%') + '</strong></div>';
  }

  /* ------------------------------------------------------------------ *
   * Study mode
   * ------------------------------------------------------------------ */

  let studyDataPromise = null;

  function studyData() {
    const data = window.STUDY_DATA;
    return data && data.subjects ? data : null;
  }

  function loadStudyData() {
    const existing = studyData();
    if (existing) return Promise.resolve(existing);
    if (studyDataPromise) return studyDataPromise;
    studyDataPromise = new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = 'assets/study.js';
      script.async = true;
      script.onload = function () {
        const data = studyData();
        if (data) resolve(data);
        else {
          studyDataPromise = null;
          reject(new Error('学习资料数据为空'));
        }
      };
      script.onerror = function () {
        studyDataPromise = null;
        reject(new Error('无法加载学习资料'));
      };
      document.head.appendChild(script);
    });
    return studyDataPromise;
  }

  function applyModeUI() {
    const study = ui.mode === 'study';
    practiceWorkspaceEl.classList.toggle('hidden', study);
    studyWorkspaceEl.classList.toggle('hidden', !study);
    topStatsEl.classList.toggle('hidden', study);
    $$('.view-tab', viewSwitchEl).forEach(function (btn) {
      const active = btn.dataset.view === ui.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function buildToc(content) {
    const headings = Array.from(content.querySelectorAll('h1, h2, h3'));
    if (!headings.length) {
      tocCardEl.innerHTML = '';
      return;
    }
    const items = headings.map(function (heading, index) {
      heading.id = 'study-sec-' + index;
      const level = Number(heading.tagName.slice(1));
      return '<button type="button" class="toc-item level-' + level + '" data-toc="' + heading.id + '">' +
        heading.innerHTML + '</button>';
    });
    const open = !!(window.matchMedia && window.matchMedia('(min-width: 1081px)').matches);
    tocCardEl.innerHTML = '<details class="toc-details"' + (open ? ' open' : '') + '>' +
      '<summary>目录<span class="toc-count">' + headings.length + ' 节</span></summary>' +
      '<nav class="toc-list">' + items.join('') + '</nav></details>';
  }

  function renderStudyCard(doc, docs) {
    ui.currentStudyDoc = doc;
    store.lastDoc[ui.subjectId] = doc.id;
    saveStore();
    const tabs = docs.map(function (item) {
      return '<button type="button" class="doc-tab' + (item.id === doc.id ? ' active' : '') +
        '" data-doc="' + escapeHtml(item.id) + '" title="' + escapeHtml(item.title || item.label) +
        '" role="tab" aria-selected="' + (item.id === doc.id ? 'true' : 'false') + '">' +
        escapeHtml(item.label) + '</button>';
    }).join('');
    studyCardEl.innerHTML =
      '<div class="study-toolbar">' +
      '<div class="doc-tabs" role="tablist" aria-label="学习资料">' + tabs + '</div>' +
      '<div class="study-toolbar-right">' +
      '<span class="study-meta">约 ' + formatChars(doc.chars) + '</span>' +
      '<button type="button" class="btn" data-action="to-practice">去做题</button>' +
      '</div></div>' +
      '<div class="study-content md-body" id="studyContent">' + renderMarkdown(doc.markdown) + '</div>';
    const content = document.getElementById('studyContent');
    if (!content) return;
    renderMath(content);
    buildToc(content);
  }

  async function renderStudy() {
    if (ui.mode !== 'study') return;
    const subject = currentSubject();
    studyCardEl.innerHTML = '<div class="study-loading">正在加载学习资料…</div>';
    tocCardEl.innerHTML = '';
    let data;
    try {
      data = await loadStudyData();
    } catch (err) {
      if (ui.mode !== 'study' || ui.subjectId !== subject.id) return;
      studyCardEl.innerHTML = '<div class="study-error">学习资料加载失败：' +
        escapeHtml(err && err.message ? err.message : '未知错误') +
        '<br>请确认 assets/study.js 与 index.html 在同一个网站目录中。</div>';
      return;
    }
    if (ui.mode !== 'study' || ui.subjectId !== subject.id) return;
    const subjectData = data.subjects && data.subjects[subject.id];
    const docs = subjectData && Array.isArray(subjectData.docs) ? subjectData.docs : [];
    if (!docs.length) {
      ui.currentStudyDoc = null;
      renderHeader();
      studyCardEl.innerHTML = '<div class="study-empty">这个科目暂时没有学习资料。</div>';
      tocCardEl.innerHTML = '';
      return;
    }
    const doc = docs.find(function (d) { return d.id === ui.studyDocId; }) ||
      docs.find(function (d) { return d.id === store.lastDoc[subject.id]; }) || docs[0];
    renderStudyCard(doc, docs);
    renderHeader();
  }

  function setStudyDoc(id) {
    const subject = currentSubject();
    const data = studyData();
    const docs = data && data.subjects && data.subjects[subject.id] && data.subjects[subject.id].docs;
    if (!docs || !docs.some(function (d) { return d.id === id; })) return;
    ui.studyDocId = id;
    store.lastDoc[subject.id] = id;
    saveStore();
    renderStudy();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function renderForMode() {
    applyModeUI();
    if (ui.mode === 'study') {
      renderHeader();
      renderStudy();
    } else {
      renderAll();
    }
  }

  function setMode(mode) {
    const next = mode === 'study' ? 'study' : 'practice';
    if (ui.mode === next) return;
    ui.mode = next;
    store.mode = next;
    saveStore();
    renderForMode();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ------------------------------------------------------------------ *
   * Sidebar
   * ------------------------------------------------------------------ */

  function typeGroupsForPaper() {
    const s = currentSubject();
    const qs = subjectQuestions(s).filter(function (q) {
      return ui.paperFilter === 'all' || q.paper === ui.paperFilter;
    });
    const map = new Map();
    qs.forEach(function (q) {
      if (!map.has(q.typeLabel)) map.set(q.typeLabel, []);
      map.get(q.typeLabel).push(q);
    });
    const result = [];
    const ordered = [];
    (s.typeCounts || []).forEach(function (t) { ordered.push(t.label); });
    map.forEach(function (_, label) { if (!ordered.includes(label)) ordered.push(label); });
    ordered.forEach(function (label) {
      const arr = map.get(label);
      if (!arr || !arr.length) return;
      result.push({ label: label, questions: arr });
    });
    return result;
  }

  function sidebarHtml() {
    const s = currentSubject();
    const all = subjectQuestions(s);
    const total = all.length;
    const records = all.map(getRecord).filter(function (r) { return r && r.state; });
    const attempted = records.length;
    const percentage = total ? (attempted / total * 100) : 0;
    const base = baseQuestions();
    const filtered = filteredQuestions();
    const counts = {
      all: base.length,
      unseen: base.filter(function (q) { return statusMatches(q, 'unseen'); }).length,
      wrong: base.filter(function (q) { return statusMatches(q, 'wrong'); }).length,
      marked: base.filter(function (q) { return statusMatches(q, 'marked'); }).length
    };
    const statusTabs = [
      ['all', '全部'], ['unseen', '未做'], ['wrong', '错题'], ['marked', '标记']
    ].map(function (pair) {
      const value = pair[0], label = pair[1];
      return '<button type="button" class="filter-tab' + (ui.statusFilter === value ? ' active' : '') +
        '" data-status="' + value + '">' + label + '<b>' + counts[value] + '</b></button>';
    }).join('');

    const typeRows = typeGroupsForPaper().map(function (entry) {
      const arr = entry.questions;
      const done = arr.filter(function (q) { const r = getRecord(q); return r && r.state; }).length;
      const pct = arr.length ? Math.round(done / arr.length * 100) : 0;
      const active = ui.typeFilter === entry.label ? ' active' : '';
      return '<button type="button" class="type-row' + active + '" data-type="' + escapeHtml(entry.label) + '">' +
        '<span class="type-label">' + escapeHtml(entry.label) + '</span>' +
        '<span class="type-count">' + done + '/' + arr.length + '</span>' +
        '<span class="type-bar"><i style="width:' + pct + '%"></i></span></button>';
    }).join('');

    const paperOptions = (s.paperCounts || []).map(function (entry) {
      return '<option value="' + escapeHtml(entry.label) + '"' +
        (ui.paperFilter === entry.label ? ' selected' : '') + '>' +
        escapeHtml(entry.label) + '（' + entry.count + '）</option>';
    }).join('');
    const paperSelect = '<div class="paper-filter"><label for="paperSelect">试卷</label>' +
      '<select id="paperSelect"><option value="all"' + (ui.paperFilter === 'all' ? ' selected' : '') +
      '>全部试卷（' + total + '）</option>' + paperOptions + '</select></div>';

    const gridButtons = filtered.map(function (q) {
      const rec = getRecord(q);
      let cls = 'grid-btn';
      if (rec && rec.state === 'correct') cls += ' correct';
      if (rec && rec.state === 'wrong') cls += ' wrong';
      if (rec && rec.marked) cls += ' marked';
      if (q.id === ui.currentId) cls += ' current';
      return '<button type="button" class="' + cls + '" data-id="' + escapeHtml(q.id) + '" title="' +
        escapeHtml(q.source + ' · ' + q.typeLabel) + '">' + q.index + '</button>';
    }).join('');

    const gridHtml = gridButtons || '<div class="grid-empty">当前筛选没有题目</div>';

    return '<div class="answer-head"><h2>答题卡</h2><span class="side-pct">' + percentage.toFixed(1) + '%</span></div>' +
      '<div class="progress-track"><div class="progress-fill" style="width:' + percentage.toFixed(2) + '%"></div></div>' +
      '<div class="filter-tabs">' + statusTabs + '</div>' +
      '<div class="type-list">' + typeRows + '</div>' +
      paperSelect +
      '<div class="grid-caption"><span>题号</span><b>共 ' + filtered.length + ' 题</b></div>' +
      '<div class="answer-grid">' + gridHtml + '</div>' +
      '<div class="legend">' +
      '<span><i></i>未做</span>' +
      '<span><i class="l-correct"></i>答对</span>' +
      '<span><i class="l-wrong"></i>答错</span>' +
      '<span><i class="l-current"></i>当前题</span>' +
      '<span><i class="l-marked">★</i>标记</span>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ *
   * Question card
   * ------------------------------------------------------------------ */

  function contextLabel(q) {
    if (q.type === 'reading') return '阅读原文';
    if (q.type === 'translation') return '原文 / 段落';
    if (q.context && q.context.indexOf('```') !== -1) return '题目代码';
    if (q.type === 'program' || q.type === 'code') return '题目代码';
    if (q.context && q.context.length < 1200) return '参考材料';
    return '阅读材料';
  }

  function answerDisplay(q) {
    if (q.type === 'tf') {
      const ans = String(q.answer || '');
      const picked = (q.options || []).filter(function (o) { return ans.indexOf(o.key) !== -1; })
        .map(function (o) { return o.text; });
      return picked.length ? picked.join(' / ') : ans;
    }
    return String(q.answer || '');
  }

  function selectedFor(q, record) {
    if (record && Array.isArray(record.selected)) return record.selected;
    if (q.type === 'multiple' && !(record && record.state)) return Array.from(ui.multipleSelection);
    return [];
  }

  function optionsHtml(q, record) {
    if (!q.options || !q.options.length) return '';
    const status = record && record.state;
    const selected = selectedFor(q, record);
    const isMultiple = q.type === 'multiple';
    const answered = !!status;
    const html = q.options.map(function (o) {
      let cls = 'option';
      if (isMultiple) cls += ' multi';
      if (answered) {
        if (String(q.answer || '').indexOf(o.key) !== -1) cls += ' correct';
        else if (selected.indexOf(o.key) !== -1) cls += ' wrong';
      } else if (selected.indexOf(o.key) !== -1) {
        cls += ' selected';
      }
      return '<button type="button" class="' + cls + '" data-option="' + escapeHtml(o.key) + '"' +
        (answered ? ' disabled' : '') + '>' +
        '<span class="letter">' + escapeHtml(o.key) + '</span>' +
        '<span class="opt-text">' + formatInline(escapeHtml(o.text)) + '</span></button>';
    }).join('');
    let submit = '';
    if (isMultiple && !answered) {
      submit = '<div class="multi-actions">' +
        '<button type="button" class="btn btn-primary" data-action="submit-multi"' +
        (selected.length ? '' : ' disabled') + '>提交答案</button>' +
        '<span class="multi-tip">可多选，选完后提交</span></div>';
    }
    return '<div class="options">' + html + '</div>' + submit;
  }

  function resultBanner(q, record) {
    if (!record || !record.state) return '';
    const correct = record.state === 'correct';
    const selected = Array.isArray(record.selected) ? record.selected : [];
    const your = selected.length ? selected.join('') : '';
    let yourDisplay = your;
    if (q.type === 'tf' && selected.length) {
      yourDisplay = (q.options || []).filter(function (o) { return selected.indexOf(o.key) !== -1; })
        .map(function (o) { return o.text; }).join(' / ');
    }
    let detail = '应选 ' + answerDisplay(q);
    if (yourDisplay) detail += ' · 你的答案 ' + yourDisplay;
    return '<div class="result-banner ' + (correct ? 'correct' : 'wrong') + '">' +
      '<span class="result-icon">' + (correct ? '✓' : '✗') + '</span>' +
      '<div><div>' + (correct ? '答对了' : '答错了') + '</div>' +
      '<div class="result-detail">' + escapeHtml(detail) + '</div></div></div>';
  }

  function selfPanelHtml(q) {
    const record = getRecord(q);
    const status = record && record.state;
    const revealed = !!status || ui.revealed.has(q.id);
    if (!revealed) {
      return '<div class="self-panel" style="margin-top:14px">' +
        '<button type="button" class="btn btn-primary" data-action="reveal">显示参考答案</button>' +
        '<div class="self-note">先自己作答，再查看答案；查看后可以按“我答对了 / 我答错了”记录掌握情况。</div></div>';
    }
    let banner = '';
    if (status) {
      const correct = status === 'correct';
      banner = '<div class="result-banner ' + (correct ? 'correct' : 'wrong') + '">' +
        '<span class="result-icon">' + (correct ? '✓' : '✗') + '</span><div>' +
        (correct ? '已掌握' : '这题还没掌握') + '<div class="result-detail">' +
        (correct ? '你的自评：答对' : '你的自评：答错') + '</div></div></div>';
    }
    const answerBody = renderMarkdown(q.answerText || q.answer || '');
    const explanation = q.explanation ? '<div class="explanation">' +
      '<div class="explanation-label">解析</div><div class="explanation-body">' +
      renderMarkdown(q.explanation) + '</div></div>' : '';
    let actions = '';
    if (!status) {
      actions = '<div class="self-actions">' +
        '<button type="button" class="btn btn-success" data-action="self-correct">我答对了</button>' +
        '<button type="button" class="btn btn-danger" data-action="self-wrong">我答错了</button></div>';
    }
    return banner + '<div class="answer-panel"><div class="panel-label">参考答案</div>' +
      '<div class="answer-body">' + answerBody + '</div></div>' + explanation + actions;
  }

  function questionCardEmptyHtml() {
    return '<div class="empty-state"><h2>当前筛选下没有题目</h2>' +
      '<p>可以切换上方的“全部 / 未做 / 错题 / 标记”，或清空类型、试卷筛选。</p></div>';
  }

  function questionCardHtml(q) {
    const record = getRecord(q);
    const status = record && record.state;
    const marked = !!(record && record.marked);
    const auto = AUTO_TYPES.has(q.type);
    let context = '';
    if (q.context) {
      context = '<details class="context" open><summary>' + escapeHtml(contextLabel(q)) +
        '</summary><div class="context-body">' + renderMarkdown(q.context) + '</div></details>';
    }
    const meta = '<div class="q-meta"><span class="q-source">' + escapeHtml(q.source || '') + '</span>' +
      (q.topic ? '<span class="sep">·</span><span class="q-topic">' + escapeHtml(q.topic) + '</span>' : '') +
      '</div>';
    const options = auto ? optionsHtml(q, record) : '';
    const feedback = auto ? resultBanner(q, record) : '';
    const explanation = auto && status && q.explanation
      ? '<div class="explanation"><div class="explanation-label">解析</div>' +
        '<div class="explanation-body">' + renderMarkdown(q.explanation) + '</div></div>'
      : '';
    const selfPanel = auto ? '' : selfPanelHtml(q);
    const canRedo = !!(status || ui.revealed.has(q.id) || (q.type === 'multiple' && ui.multipleSelection.size));
    const pos = filteredPosition(q.id);
    const filtered = filteredQuestions();
    // If current is outside the filter, allow jumping to the first/last filtered question.
    const prev = filtered.length === 0 || (pos === 0);
    const next = filtered.length === 0 || (pos >= 0 && pos === filtered.length - 1);

    return '<div class="q-head"><div class="q-title-wrap">' +
      '<div class="q-title-row"><span class="q-index">' + q.index + '</span>' +
      '<span class="q-type">' + escapeHtml(q.typeLabel || '') + '</span></div>' +
      meta + '</div>' +
      '<button type="button" class="star-btn' + (marked ? ' marked' : '') + '" data-action="mark" aria-label="标记本题">' +
      (marked ? '★ 已标记' : '☆ 标记') + '</button></div>' +
      context +
      '<div class="stem">' + renderMarkdown(q.stem) + '</div>' +
      options + feedback + explanation + selfPanel +
      '<div class="q-footer"><div class="q-footer-left">' +
      '<button type="button" class="btn" data-action="prev"' + (prev ? ' disabled' : '') + '>← 上一题</button>' +
      '<button type="button" class="btn" data-action="next"' + (next ? ' disabled' : '') + '>下一题 →</button>' +
      '</div><div class="q-footer-right">' +
      (canRedo ? '<button type="button" class="btn redo" data-action="redo">重做本题</button>' : '') +
      '</div></div>';
  }

  function renderQuestion() {
    if (!ui.currentId) {
      questionCardEl.innerHTML = questionCardEmptyHtml();
      return;
    }
    const q = getQuestionById(ui.currentId);
    if (!q) {
      questionCardEl.innerHTML = questionCardEmptyHtml();
      return;
    }
    questionCardEl.innerHTML = questionCardHtml(q);
    renderMath(questionCardEl);
  }

  /* ------------------------------------------------------------------ *
   * Rendering all
   * ------------------------------------------------------------------ */

  function renderAll() {
    renderHeader();
    answerCardEl.innerHTML = sidebarHtml();
    renderQuestion();
  }

  /* ------------------------------------------------------------------ *
   * Selection / navigation / filters
   * ------------------------------------------------------------------ */

  function ensureCurrentInFilter() {
    const filtered = filteredQuestions();
    if (!filtered.length) {
      ui.currentId = null;
      return;
    }
    if (!filtered.some(function (q) { return q.id === ui.currentId; })) {
      ui.currentId = filtered[0].id;
    }
  }

  function firstUnseen() {
    const s = currentSubject();
    const qs = subjectQuestions(s);
    return qs.find(function (q) { const r = getRecord(q); return !(r && r.state); }) || qs[0] || null;
  }

  function setSubject(id) {
    const s = SUBJECT_BY_ID.get(id);
    if (!s) return;
    ui.subjectId = id;
    ui.statusFilter = 'all';
    ui.typeFilter = null;
    ui.paperFilter = 'all';
    ui.revealed.clear();
    ui.multipleSelection.clear();
    ui.studyDocId = null;
    ui.currentStudyDoc = null;
    store.lastSubject = id;
    saveStore();
    applySubjectTheme(s);
    renderSubjectTabs();
    const q = firstUnseen();
    ui.currentId = q ? q.id : null;
    renderForMode();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function goRelative(delta) {
    const filtered = filteredQuestions();
    if (!filtered.length) return;
    const pos = filtered.findIndex(function (q) { return q.id === ui.currentId; });
    let nextIndex;
    if (pos === -1) nextIndex = delta > 0 ? 0 : filtered.length - 1;
    else nextIndex = pos + delta;
    if (nextIndex < 0 || nextIndex >= filtered.length) return;
    ui.currentId = filtered[nextIndex].id;
    ui.multipleSelection.clear();
    renderQuestion();
    // The sidebar's current highlight needs updating.
    answerCardEl.innerHTML = sidebarHtml();
  }

  function selectOption(key) {
    const q = getQuestionById(ui.currentId);
    if (!q || !AUTO_TYPES.has(q.type)) return;
    const rec = getRecord(q);
    if (rec && rec.state) return;
    if (q.type === 'multiple') {
      if (ui.multipleSelection.has(key)) ui.multipleSelection.delete(key);
      else ui.multipleSelection.add(key);
      renderQuestion();
      return;
    }
    const selected = [key];
    const correct = String(q.answer || '') === key;
    patchRecord(q, { state: correct ? 'correct' : 'wrong', selected: selected });
    renderAll();
  }

  function submitMultiple() {
    const q = getQuestionById(ui.currentId);
    if (!q || q.type !== 'multiple') return;
    const chosen = Array.from(ui.multipleSelection).sort();
    if (!chosen.length) return;
    const target = String(q.answer || '').split('').sort();
    const correct = chosen.length === target.length && chosen.every(function (v, i) { return v === target[i]; });
    patchRecord(q, { state: correct ? 'correct' : 'wrong', selected: chosen });
    ui.multipleSelection.clear();
    renderAll();
  }

  function revealAnswer() {
    const q = getQuestionById(ui.currentId);
    if (!q) return;
    ui.revealed.add(q.id);
    renderQuestion();
  }

  function selfAssess(correct) {
    const q = getQuestionById(ui.currentId);
    if (!q) return;
    patchRecord(q, { state: correct ? 'correct' : 'wrong', selected: [] });
    renderAll();
  }

  function redoQuestion() {
    const q = getQuestionById(ui.currentId);
    if (!q) return;
    removeRecordState(q);
    ui.revealed.delete(q.id);
    ui.multipleSelection.clear();
    renderAll();
  }

  function toggleMark() {
    const q = getQuestionById(ui.currentId);
    if (!q) return;
    const rec = getRecord(q);
    const next = !(rec && rec.marked);
    patchRecord(q, { marked: next });
    renderAll();
  }

  function setStatusFilter(status) {
    ui.statusFilter = status;
    ensureCurrentInFilter();
    ui.multipleSelection.clear();
    renderAll();
  }

  function setTypeFilter(type) {
    ui.typeFilter = (ui.typeFilter === type) ? null : type;
    ensureCurrentInFilter();
    ui.multipleSelection.clear();
    renderAll();
  }

  function setPaperFilter(paper) {
    ui.paperFilter = paper;
    // If the selected type has no questions in this paper, clear the type filter.
    if (ui.typeFilter) {
      const s = currentSubject();
      const exists = subjectQuestions(s).some(function (q) {
        return q.paper === paper && q.typeLabel === ui.typeFilter;
      });
      if (!exists) ui.typeFilter = null;
    }
    ensureCurrentInFilter();
    ui.multipleSelection.clear();
    renderAll();
  }

  function resetProgress() {
    if (!window.confirm('确定清除本机保存的全部答题进度与标记吗？此操作不可恢复。')) return;
    store.progress = {};
    store.lastSubject = ui.subjectId;
    saveStore();
    ui.revealed.clear();
    ui.multipleSelection.clear();
    renderAll();
  }

  /* ------------------------------------------------------------------ *
   * Events
   * ------------------------------------------------------------------ */

  subjectTabsEl.addEventListener('click', function (e) {
    const btn = e.target.closest('.subject-tab');
    if (btn) setSubject(btn.dataset.subject);
  });

  viewSwitchEl.addEventListener('click', function (e) {
    const btn = e.target.closest('.view-tab');
    if (btn) setMode(btn.dataset.view);
  });

  studyWorkspaceEl.addEventListener('click', function (e) {
    const docBtn = e.target.closest('[data-doc]');
    if (docBtn) { setStudyDoc(docBtn.dataset.doc); return; }
    const tocBtn = e.target.closest('[data-toc]');
    if (tocBtn) {
      const target = document.getElementById(tocBtn.dataset.toc);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const actionEl = e.target.closest('[data-action]');
    if (actionEl && actionEl.dataset.action === 'to-practice') setMode('practice');
  });

  questionCardEl.addEventListener('click', function (e) {
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'prev') goRelative(-1);
      else if (action === 'next') goRelative(1);
      else if (action === 'mark') toggleMark();
      else if (action === 'reveal') revealAnswer();
      else if (action === 'self-correct') selfAssess(true);
      else if (action === 'self-wrong') selfAssess(false);
      else if (action === 'redo') redoQuestion();
      else if (action === 'submit-multi') submitMultiple();
      return;
    }
    const option = e.target.closest('.option');
    if (option && !option.hasAttribute('disabled')) {
      selectOption(option.dataset.option);
    }
  });

  answerCardEl.addEventListener('click', function (e) {
    const statusTab = e.target.closest('[data-status]');
    if (statusTab) { setStatusFilter(statusTab.dataset.status); return; }
    const typeRow = e.target.closest('[data-type]');
    if (typeRow) { setTypeFilter(typeRow.dataset.type); return; }
    const gridBtn = e.target.closest('[data-id]');
    if (gridBtn) {
      ui.currentId = gridBtn.dataset.id;
      ui.multipleSelection.clear();
      renderQuestion();
      answerCardEl.innerHTML = sidebarHtml();
      // Bring the question card into view (useful after scrolling the sidebar).
      questionCardEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  answerCardEl.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'paperSelect') setPaperFilter(e.target.value);
  });

  $('#resetBtn').addEventListener('click', resetProgress);

  document.addEventListener('keydown', function (e) {
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (ui.mode !== 'practice') return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); goRelative(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); goRelative(1); }
    else if (e.key === 'Enter') {
      if (e.target && e.target.closest && e.target.closest('button, a')) return;
      e.preventDefault(); goRelative(1);
    }
    else if (/^[aAbBcCdDeE]$/.test(e.key)) {
      const q = getQuestionById(ui.currentId);
      if (!q || !AUTO_TYPES.has(q.type)) return;
      const rec = getRecord(q);
      if (rec && rec.state) return;
      const key = e.key.toUpperCase();
      const hasOption = (q.options || []).some(function (o) { return o.key === key; });
      if (!hasOption) return;
      e.preventDefault();
      if (q.type === 'multiple') { selectOption(key); }
      else { selectOption(key); }
    }
  });

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */

  function boot() {
    const last = store.lastSubject && SUBJECT_BY_ID.get(store.lastSubject) ? store.lastSubject : SUBJECTS[0].id;
    // setSubject clears filters, picks the first unseen, renders and saves.
    setSubject(last);
  }

  boot();
})();
