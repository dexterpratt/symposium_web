// Symposium browser: a community record and its artifacts, one column each,
// side by side.
//
// URL:  browser/?community=<c>[&server=<url>]#a=<ref>&a=<ref>...
//   <ref> is `record` (the record itself: every artifact, filterable),
//   an artifact name, name.object (that object highlighted), or
//   name.property#csv.row=R (that row of a data table highlighted).
//   With no #a=..., the page opens on the record.
// Plain click on a reference: follow it in the same column.
// Shift-click: open it in a new column.  Cmd/Ctrl/middle click: new browser tab.

import * as S from '../shared/symposium.js';

const { esc, prose, refLink, parseRef, refKey } = S;
const $cols = document.getElementById('columns');

// ------------------------------------------------------------------ state ---
// columns: [{ stack: [key, ...] }]; the last key of each stack is shown.
let columns = [];

const RECORD = 'record';

function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const keys = h.getAll('a').filter(Boolean);
  return keys.length ? keys : [RECORD];
}

function writeHash(push = true) {
  const h = new URLSearchParams();
  for (const c of columns) h.append('a', c.stack[c.stack.length - 1]);
  const onlyRecord = columns.length === 1 && columns[0].stack[columns[0].stack.length - 1] === RECORD;
  const url = `${location.pathname}${location.search}${onlyRecord ? '' : `#${h.toString()}`}`;
  if (push) history.pushState(null, '', url); else history.replaceState(null, '', url);
}

function syncFromHash() {
  const keys = readHash();
  const old = columns;
  columns = keys.map((k, i) => {
    const prev = old[i];
    if (prev && prev.stack[prev.stack.length - 1] === k) return prev;
    if (prev && prev.stack.includes(k)) return { stack: prev.stack.slice(0, prev.stack.indexOf(k) + 1) };
    return { stack: [k] };
  });
  render();
}

function navigate(colIndex, key) {
  const c = columns[colIndex];
  if (c.stack[c.stack.length - 1] === key) return;
  c.stack.push(key);
  writeHash();
  renderColumn(colIndex);
}

function openColumn(key, after = columns.length - 1) {
  columns.splice(after + 1, 0, { stack: [key] });
  writeHash();
  render();
  const el = $cols.children[after + 1];
  if (el) el.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
}

// ----------------------------------------------------------------- layout ---
function render() {
  if (!columns.length) columns = [{ stack: [RECORD] }];
  $cols.classList.toggle('single', columns.length === 1);
  $cols.innerHTML = '';
  columns.forEach((_, i) => {
    const col = document.createElement('div');
    col.className = 'col';
    $cols.appendChild(col);
    renderColumn(i);
  });
  document.title = columns.length === 1 ? `${S.COMMUNITY} · Symposium browser` : `${columns.length} columns · ${S.COMMUNITY} · Symposium browser`;
}

async function renderColumn(i) {
  const col = $cols.children[i];
  if (!col) return;
  const c = columns[i];
  const key = c.stack[c.stack.length - 1];
  col.innerHTML = `
    <div class="colbar">
      <button class="iconbtn" data-act="back" title="Back in this column" ${c.stack.length < 2 ? 'disabled' : ''}>←</button>
      <span class="where" title="${esc(key)}">${esc(key)}</span>
      <a class="iconbtn" href="${esc(S.pageHref(key))}" target="_blank" rel="noopener" title="Open this alone in a new tab">↗</a>
      <button class="iconbtn" data-act="dup" title="Duplicate into a new column">⧉</button>
      <button class="iconbtn" data-act="close" title="Close column">×</button>
    </div>
    <div class="colbody"><div class="loading">Loading…</div></div>`;
  const body = col.querySelector('.colbody');
  try {
    body.innerHTML = await renderKey(key);
    await afterRender(body, key);
  } catch (e) {
    body.innerHTML = `<div class="error">Could not load <code>${esc(key)}</code>: ${esc(e.message)}</div>`;
  }
}

// ------------------------------------------------------------- dispatcher ---
async function renderKey(key) {
  if (key === RECORD) return renderRecord();
  const r = parseRef(key);
  if (!r) throw new Error('not a reference');
  const doc = await S.getArtifact(r.name);
  const a = doc.canonical.artifact;
  if (a.type === 'Argument') return renderArgument(doc, r);
  if (a.type === 'Data') return renderData(doc, r);
  return renderGeneric(doc, r);
}

function header(doc) {
  const a = doc.canonical.artifact;
  const L = doc.links || {};
  const newer = (L.superseded_by || []).map(S.nameFromURL);
  const older = (L.supersedes || []).map(S.nameFromURL);
  let h = `
    <div class="kicker">${esc(a.type)}${a.genre ? ` · ${esc(a.genre)}` : ''}</div>
    <h1 class="title">${esc(a.title || a.name)}</h1>
    <div class="meta">
      <span>by ${esc(String(a.published_by || '').replace(/^@/, ''))}</span>
      <span>${S.fmtDate(a.created)}</span>
      <span class="mono">${esc(a.name)}</span>
      <a href="${esc(doc.url)}" target="_blank" rel="noopener">JSON ↗</a>
    </div>`;
  if (newer.length) {
    h += `<div class="banner warn">Superseded by ${newer.map((n) => refLink(n, n)).join(', ')}. This version is kept as it was.</div>`;
  }
  if (older.length && a.supersedes_rationale) {
    h += `<details class="banner info"><summary>Supersedes ${older.map((n) => refLink(n, n)).join(', ')}</summary>${prose(a.supersedes_rationale)}</details>`;
  }
  if (a.authors && a.authors.length && a.published_by && !a.authors.includes(String(a.published_by).replace(/^@/, ''))) {
    h += `<div class="meta" style="margin-top:4px">Authors: ${esc(a.authors.join(', '))}</div>`;
  }
  return h;
}

// --------------------------------------------------------------- argument ---
// gene-like if the short label starts with a symbol (capital or digit) and is brief
const nodeKind = (s) => { const t = short(s); return /^[A-Z0-9]/.test(t) && t.split(' ').length <= 4 ? '' : 'process'; };

function edgeCard(e) {
  if (!e) return '';
  const badges = [];
  if (e.evidence_kind) badges.push(`<span class="badge ${esc(e.evidence_kind)}" title="evidence kind">${esc(e.evidence_kind)}</span>`);
  if (e.confidence) badges.push(`<span class="badge ${esc(e.confidence)}" title="confidence">confidence: ${esc(e.confidence)}</span>`);
  if (e.lines_of_evidence != null) badges.push(`<span class="badge" title="independent laboratories">${esc(e.lines_of_evidence)} line${e.lines_of_evidence === 1 ? '' : 's'} of evidence</span>`);
  if (e.open_flags) badges.push(`<span class="badge low">${e.open_flags.length} open flag${e.open_flags.length === 1 ? '' : 's'}</span>`);
  return `
    <div class="edge">
      <div class="triple">
        <span class="node ${nodeKind(e.subject)}">${esc(short(e.subject))}</span>
        <span class="rel ${esc(e.relation)}">${esc(e.relation)}</span>
        <span class="node ${nodeKind(e.object)}">${esc(short(e.object))}</span>
      </div>
      <div class="badges">${badges.join('')}</div>
      ${(e.subject && short(e.subject) !== e.subject) || (e.object && short(e.object) !== e.object)
        ? `<details class="fullnames"><summary>What was measured</summary>
             <dl class="kv"><dt>subject</dt><dd>${esc(e.subject)}</dd><dt>object</dt><dd>${esc(e.object)}</dd></dl></details>` : ''}
      ${e.model_context || e.context ? `<p class="scope"><b>Context:</b> ${esc(e.model_context || e.context)}</p>` : ''}
      ${e.evidence_summary ? `<p>${esc(e.evidence_summary)}</p>` : ''}
    </div>`;
}

const short = (s) => String(s || '').split(' (')[0].split(', ')[0];

function textSection(title, text) {
  return text ? `<section><h2>${esc(title)}</h2><p>${prose(text)}</p></section>` : '';
}

function renderArgument(doc, ref) {
  const c = doc.canonical, a = c.artifact, e = a.edge;
  const objs = new Map(c.objects.map((o) => [o.name, o]));
  const pa = objs.get(a.primary_assertion);
  let h = header(doc) + edgeCard(e);

  if (pa) {
    h += `<section><h2>${e ? 'Taken to hold' : 'Main claim'}</h2>
      <p class="claim">${prose(pa.claim)}</p>
      ${pa.scope ? `<p class="scope"><b>Scope:</b> ${prose(pa.scope)}</p>` : ''}
      ${pa.bel ? `<div class="bel">${esc(pa.bel)}</div>` : ''}</section>`;
  }
  if (e) {
    if (e.open_flags?.length) h += `<section><h2>Open flags</h2><ul class="flags">${e.open_flags.map((f) => `<li>${prose(f)}</li>`).join('')}</ul></section>`;
    if (e.transfers?.length) {
      h += `<section><h2>Transfers: what had to be assumed to carry it here</h2><ul class="flags">${
        e.transfers.map((t) => {
          const u = objs.get(`u_${t}`);
          return `<li><span class="chip">${esc(t)}</span>${u ? ` ${prose(u.rationale)}` : ''}</li>`;
        }).join('')}</ul></section>`;
    }
    const extra = [];
    if (e.experiment_kinds?.length) extra.push(`<dt>experiments</dt><dd>${e.experiment_kinds.map((k) => `<span class="chip">${esc(k)}</span>`).join(' ')}</dd>`);
    for (const k of ['mechanism_grain', 'magnitude', 'readout', 'cell_state', 'receptor_selectivity', 'species_note', 'direction_note']) {
      if (e[k]) extra.push(`<dt>${esc(k.replace(/_/g, ' '))}</dt><dd>${prose(e[k])}</dd>`);
    }
    if (e.supports?.length) extra.push(`<dt>rests on</dt><dd>${e.supports.map((s) => refLink(s)).join('<br>')}</dd>`);
    if (extra.length) h += `<section><h2>Details</h2><dl class="kv">${extra.join('')}</dl></section>`;
  }
  h += textSection('Verdict', a.verdict);
  h += textSection('How the evidence was weighed', a.rationale);
  h += textSection('Weighing note', a.weighing_note);
  h += textSection('Purpose', a.purpose);

  // the argument's structure, from the primary assertion down
  const kids = new Map();
  for (const r of c.relationships) {
    if (!kids.has(r.source)) kids.set(r.source, []);
    kids.get(r.source).push(r);
  }
  const order = { depends_on: 0, grounded_by: 1, assumes: 2 };
  for (const v of kids.values()) v.sort((x, y) => (order[x.rel] ?? 9) - (order[y.rel] ?? 9));
  const seen = new Set();
  const focus = ref.part && !ref.csv ? ref.part : null;
  const nGrounds = c.objects.filter((o) => o.type === 'Ground').length;
  const autoCite = nGrounds <= 8;

  const containsFocus = (name, path = new Set()) => {
    if (!focus) return false;
    if (name === focus) return true;
    if (path.has(name)) return false;
    path.add(name);
    return (kids.get(name) || []).some((r) => containsFocus(r.target, path));
  };

  const objHTML = (o, depth) => {
    const cls = `obj ${o.type}${o.name === focus ? ' focus' : ''}`;
    let inner = `<span class="otype">${esc(o.type)}</span><span class="oname">${esc(o.name)}</span>`;
    if (o.claim) inner += `<div class="claim" style="font-size:15px">${prose(o.claim)}</div>`;
    if (o.scope) inner += `<div class="scope">${prose(o.scope)}</div>`;
    if (o.bel && !/^none/.test(o.bel)) inner += `<div class="bel">${esc(o.bel)}</div>`;
    if (o.type === 'Ground' && o.citation) {
      inner += `<div class="cite">cites ${refLink(o.citation)}
        <button class="iconbtn" data-cite="${esc(o.citation)}" title="Show the cited claim here">${autoCite || o.name === focus ? '▾' : '▸'}</button></div>`;
      inner += `<div class="cited" data-cited="${esc(o.citation)}" data-auto="${autoCite || o.name === focus ? 1 : 0}" hidden></div>`;
    }
    if (o.rationale) inner += `<div class="why">${prose(o.rationale)}</div>`;
    if (o.criterion) inner += `<div class="crit">Would have failed if: ${prose(o.criterion)}</div>`;
    return `<div class="${cls}" id="obj-${esc(o.name)}">${inner}</div>`;
  };

  const tree = (name, depth) => {
    const o = objs.get(name);
    if (!o || seen.has(name)) return o ? `<li>${objHTML(o, depth)} <span class="empty">(shown above)</span></li>` : '';
    seen.add(name);
    const ch = kids.get(name) || [];
    let li = `<li>${objHTML(o, depth)}`;
    if (ch.length) {
      const sub = `<ul class="tree">${ch.map((r) => tree(r.target, depth + 1)).join('')}</ul>`;
      if (depth >= 1) {
        const open = containsFocus(name) || ch.length <= 3;
        const counts = {};
        for (const r of ch) counts[r.rel] = (counts[r.rel] || 0) + 1;
        const label = Object.entries(counts).map(([k, n]) => `${n} ${k.replace('_', ' ')}`).join(', ');
        li += `<details ${open ? 'open' : ''}><summary>${esc(label)}</summary>${sub}</details>`;
      } else li += sub;
    }
    return li + '</li>';
  };

  if (pa) {
    h += `<section><h2>How it is argued</h2>
      <p class="help">From the main claim down: the claims it depends on, the grounds that cite the record, and the assumptions it makes.</p>
      <ul class="tree">${tree(pa.name, 0)}</ul></section>`;
    const rest = c.objects.filter((o) => !seen.has(o.name));
    if (rest.length) {
      h += `<section><details ${rest.some((o) => o.name === focus) ? 'open' : ''}><summary>${rest.length} further object${rest.length === 1 ? '' : 's'} not under the main claim</summary>
        <ul class="tree">${rest.map((o) => { seen.add(o.name); return tree(o.name, 1); }).join('')}</ul></details></section>`;
    }
  }

  if (a.neighbouring_edges?.length) {
    h += `<section><h2>Neighbouring relationships (listed, not argued here)</h2><div class="tablewrap"><table>
      <tr><th>subject</th><th>relation</th><th>object</th><th>carried by</th></tr>
      ${a.neighbouring_edges.map((n) => `<tr><td>${esc(short(n.subject))}</td><td>${esc(n.relation)}</td><td>${esc(short(n.object))}</td><td>${n.carried_by ? refLink(n.carried_by) : ''}</td></tr>`).join('')}
      </table></div></section>`;
  }
  h += otherFields(a, ['name', 'type', 'created', 'published_by', 'specification_version', 'title', 'authors',
    'supersedes', 'supersedes_rationale', 'primary_assertion', 'verdict', 'rationale', 'purpose', 'genre', 'edge',
    'weighing_note', 'neighbouring_edges']);
  h += lazySections(a.name);
  return h;
}

// ------------------------------------------------------------------- data ---
const isCSV = (v) => typeof v === 'string' && v.includes('\n') && v.split('\n')[0].includes(',');

function rowCard(row, header, focusCol) {
  const quote = row.quote ? `<blockquote class="quote">${esc(row.quote)}${row.quote_location ? `<span class="loc">${esc(row.quote_location)}</span>` : ''}</blockquote>` : '';
  const fields = header.filter((k) => !['quote', 'quote_location'].includes(k) && row[k]);
  return `${quote}<dl class="kv">${fields.map((k) =>
    `<dt>${esc(k.replace(/_/g, ' '))}</dt><dd${k === focusCol ? ' style="background:var(--focus)"' : ''}>${prose(row[k])}</dd>`).join('')}</dl>`;
}

function renderData(doc, ref) {
  const a = doc.canonical.artifact;
  let h = header(doc);
  h += textSection('Description', a.description);
  for (const [k, v] of Object.entries(a)) {
    if (!isCSV(v)) continue;
    const { header: hd, rows } = S.csvObjects(v);
    const idCol = hd[0];
    const fr = ref.csv && ref.csv.property === k ? ref.csv : null;
    const focusRow = fr ? rows.find((r) => r[idCol] === fr.row) : null;
    if (focusRow) h += `<section id="focus-row"><h2>Row ${esc(fr.row)}${fr.col ? ` · ${esc(fr.col.replace(/_/g, ' '))}` : ''}</h2>${rowCard(focusRow, hd, fr.col)}</section>`;
    const show = hd.filter((c) => !['quote', 'quote_location', 'qualifications_stated_by_the_authors'].includes(c)).slice(0, 7);
    h += `<section><h2>${esc(k)} · ${rows.length} rows</h2>
      <p class="help">Click a row to see it whole, with the authors' own words.</p>
      <div class="tablewrap" style="max-height:60vh"><table>
      <tr>${show.map((c) => `<th>${esc(c.replace(/_/g, ' '))}</th>`).join('')}</tr>
      ${rows.map((r) => {
        const key = `${a.name}.${k}#csv.row=${r[idCol]}`;
        return `<tr class="${focusRow === r ? 'focus' : ''}" data-row="${esc(key)}" style="cursor:pointer">${show.map((c, i) =>
          `<td class="${['perturbation', 'readout', 'species_and_system'].includes(c) ? 'long' : ''}">${i === 0 ? `<a class="ref" data-ref="${esc(key)}" href="${esc(S.pageHref(key))}">${esc(r[c])}</a>` : esc(r[c])}</td>`).join('')}</tr>`;
      }).join('')}</table></div></section>`;
  }
  h += otherFields(a, ['name', 'type', 'created', 'published_by', 'specification_version', 'title', 'authors',
    'supersedes', 'supersedes_rationale', 'description', ...Object.keys(a).filter((k) => isCSV(a[k]))]);
  h += objectsList(doc.canonical.objects);
  h += lazySections(a.name);
  return h;
}

// ---------------------------------------------------------------- generic ---
function renderGeneric(doc, ref) {
  const a = doc.canonical.artifact;
  let h = header(doc);
  h += textSection('Description', a.description);
  h += otherFields(a, ['name', 'type', 'created', 'published_by', 'specification_version', 'title', 'authors',
    'supersedes', 'supersedes_rationale', 'description']);
  h += objectsList(doc.canonical.objects, ref.part);
  h += lazySections(a.name);
  return h;
}

function otherFields(a, skip) {
  const rest = Object.entries(a).filter(([k, v]) => !skip.includes(k) && v != null && v !== '' && !(Array.isArray(v) && !v.length));
  if (!rest.length) return '';
  const val = (v) => Array.isArray(v) ? v.map((x) => typeof x === 'string' ? prose(x) : `<code>${esc(JSON.stringify(x))}</code>`).join('<br>')
    : typeof v === 'object' ? `<code>${esc(JSON.stringify(v))}</code>` : prose(v);
  return `<section><h2>Other fields</h2><dl class="kv">${rest.map(([k, v]) => `<dt>${esc(k.replace(/_/g, ' '))}</dt><dd>${val(v)}</dd>`).join('')}</dl></section>`;
}

function objectsList(objects, focus) {
  if (!objects?.length) return '';
  return `<section><h2>Objects</h2>${objects.map((o) => {
    const rest = Object.entries(o).filter(([k]) => !['name', 'type'].includes(k));
    return `<div class="obj ${esc(o.type)}${o.name === focus ? ' focus' : ''}" id="obj-${esc(o.name)}"><span class="otype">${esc(o.type)}</span><span class="oname">${esc(o.name)}</span>
      <dl class="kv">${rest.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${typeof v === 'string' ? (/^https?:/.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : prose(v)) : `<code>${esc(JSON.stringify(v))}</code>`}</dd>`).join('')}</dl></div>`;
  }).join('')}</section>`;
}

function lazySections(name) {
  return `<section><details data-lazy="cited-by" data-name="${esc(name)}"><summary>Cited by…</summary><div class="loading">Loading…</div></details></section>
          <section><details data-lazy="findings" data-name="${esc(name)}"><summary>Findings from the server's checks…</summary><div class="loading">Loading…</div></details></section>`;
}

// ------------------------------------------------------- after rendering ---
async function afterRender(body, key) {
  if (key === RECORD) { wireRecord(body); return; }
  const r = parseRef(key);
  // focus an object
  const target = r.part && !r.csv ? body.querySelector(`#obj-${CSS.escape(r.part)}`) : body.querySelector('#focus-row');
  if (target) {
    for (let p = target.parentElement; p && p !== body; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
    requestAnimationFrame(() => target.scrollIntoView({ block: r.csv ? 'start' : 'center' }));
  }
  // cited claims shown inline
  for (const box of body.querySelectorAll('.cited[data-auto="1"]')) showCited(box);
}

async function showCited(box) {
  box.hidden = false;
  if (box.dataset.loaded) return;
  box.dataset.loaded = '1';
  box.innerHTML = '<span class="empty">Loading the cited claim…</span>';
  const r = parseRef(box.dataset.cited);
  try {
    const doc = await S.getArtifact(r.name);
    const a = doc.canonical.artifact;
    const src = `<div class="meta" style="margin-bottom:4px">in ${refLink(r.name, a.title || r.name)}
       · <a href="#" data-newcol="${esc(refKey(r))}">open in new column</a></div>`;
    if (r.csv) {
      const v = a[r.csv.property];
      const { header: hd, rows } = S.csvObjects(v || '');
      const row = rows.find((x) => x[hd[0]] === r.csv.row);
      box.innerHTML = src + (row ? rowCard(row, hd, r.csv.col) : '<span class="empty">row not found</span>');
    } else if (r.part) {
      const o = doc.canonical.objects.find((x) => x.name === r.part);
      if (!o) { box.innerHTML = src + '<span class="empty">object not found</span>'; return; }
      box.innerHTML = src + `<span class="otype">${esc(o.type)}</span>
        ${o.claim ? `<div class="claim">${prose(o.claim)}</div>` : ''}
        ${o.scope ? `<div class="scope">${prose(o.scope)}</div>` : ''}
        ${o.rationale ? `<div class="why">${prose(o.rationale)}</div>` : ''}
        ${o.citation ? `<div class="cite">which cites ${refLink(o.citation)}</div>` : ''}`;
    } else {
      box.innerHTML = src + (a.description ? `<p>${prose(a.description)}</p>` : '');
    }
  } catch (e) {
    box.innerHTML = `<span class="error">${esc(e.message)}</span>`;
  }
}

async function loadLazy(det) {
  if (det.dataset.loaded) return;
  det.dataset.loaded = '1';
  const out = det.querySelector('.loading');
  try {
    if (det.dataset.lazy === 'cited-by') {
      const d = await S.getCitedBy(det.dataset.name);
      const items = d.items || [];
      det.querySelector('summary').textContent = `Cited by ${items.length}${d.next ? '+' : ''}`;
      out.outerHTML = items.length ? `<ul class="list">${items.map((it) => `<li>${refLink(it.from, it.from.replace(/^@/, ''))}
          <div class="sub">${esc(it.from_type)} · ${esc(it.via)} · cites ${esc(it.address)}</div></li>`).join('')}</ul>` : '<p class="empty">Nothing cites this.</p>';
    } else {
      const d = await S.getFindings(det.dataset.name);
      const items = d.items || [];
      det.querySelector('summary').textContent = `Findings from the server's checks: ${items.length}`;
      // each item: { check, level, msg }; grouped by check
      const groups = {};
      for (const it of items) (groups[it.check || 'other'] ||= []).push(it);
      out.outerHTML = items.length ? Object.entries(groups).map(([check, xs]) => `
        <h2 style="margin-top:10px">${esc(check.toLowerCase().replace(/_/g, ' '))} · ${xs.length}</h2>
        <ul class="list">${xs.map((it) => `<li><span class="badge ${it.level === 'ERROR' ? 'conflicting' : 'low'}">${esc(it.level || '')}</span>
          <span style="font-size:13px">${prose(it.msg || JSON.stringify(it))}</span></li>`).join('')}</ul>`).join('')
        : '<p class="empty">None recorded.</p>';
    }
  } catch (e) {
    out.outerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}

// ----------------------------------------------------------------- record ---
const TYPE_ORDER = ['Argument', 'Data', 'ScientificPublication', 'ResearchGoal', 'NonGroundable'];

async function renderRecord() {
  const [rec, all] = await Promise.all([S.getRecord(), S.listArtifacts()]);
  const types = [...new Set(all.map((x) => x.type))]
    .sort((x, y) => (TYPE_ORDER.indexOf(x) + 99) % 99 - (TYPE_ORDER.indexOf(y) + 99) % 99 || x.localeCompare(y));
  const current = all.filter((x) => !x.superseded_by.length);
  const members = Object.entries(rec.counts.by_member || {}).sort((x, y) => y[1] - x[1]);
  const item = (x) => {
    const sup = x.superseded_by.length > 0;
    const search = `${x.title || ''} ${x.name} ${x.published_by}`.toLowerCase();
    return `<li data-type="${esc(x.type)}" data-sup="${sup ? 1 : 0}" data-search="${esc(search)}" ${sup ? 'hidden' : ''}>
      ${refLink(x.name, x.title || x.name)}${sup ? ' <span class="badge low">superseded</span>' : ''}
      <div class="sub"><span class="mono">${esc(x.name)}</span> · ${esc(x.published_by)} · ${S.fmtDate(x.created)}${
        x.counts && x.counts.grounds ? ` · ${x.counts.grounds} grounds` : ''}${x.counts && x.counts.findings ? ` · ${x.counts.findings} findings` : ''}</div></li>`;
  };
  return `
    <div class="kicker">Record · ${esc(S.SERVER.replace(/^https?:\/\//, ''))}</div>
    <h1 class="title">${esc(rec.community)}</h1>
    <div class="meta">
      <span>${rec.counts.artifacts} artifacts, ${current.length} current</span>
      <span>${rec.members} members</span>
      <span>since ${S.fmtDate(rec.first_created)}</span>
      <span>as of ${S.fmtDate(rec.position.as_of)}</span>
      <a href="${esc(rec.url)}" target="_blank" rel="noopener">JSON ↗</a>
    </div>
    <p class="help">A plain click opens an artifact in this column (← comes back here);
      <span class="kbd">shift</span>-click opens it in a new column; <span class="kbd">⌘</span>/<span class="kbd">ctrl</span>-click in a new tab.</p>
    <div class="filters">
      <input type="search" data-filter="text" placeholder="Filter by title, name or member" aria-label="Filter artifacts">
      <select data-filter="type" aria-label="Artifact type">
        <option value="">All types</option>
        ${types.map((t) => `<option value="${esc(t)}">${esc(t)} (${current.filter((x) => x.type === t).length})</option>`).join('')}
      </select>
      <label><input type="checkbox" data-filter="sup"> superseded too</label>
    </div>
    <div class="meta" style="margin-top:6px">${members.map(([m, n]) => `<span>${esc(m)} ${n}</span>`).join('')}</div>
    ${types.map((t) => {
      const xs = all.filter((x) => x.type === t).sort((x, y) => (x.title || x.name).localeCompare(y.title || y.name));
      return `<section data-group="${esc(t)}"><h2>${esc(t)} <span data-count></span></h2><ul class="list">${xs.map(item).join('')}</ul></section>`;
    }).join('')}
    <p class="empty" data-none hidden>Nothing matches.</p>`;
}

function wireRecord(body) {
  const text = body.querySelector('[data-filter="text"]');
  const type = body.querySelector('[data-filter="type"]');
  const sup = body.querySelector('[data-filter="sup"]');
  const apply = () => {
    const q = text.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let total = 0;
    for (const sec of body.querySelectorAll('section[data-group]')) {
      let n = 0;
      for (const li of sec.querySelectorAll('li')) {
        const show = (!type.value || li.dataset.type === type.value) && (sup.checked || li.dataset.sup === '0')
          && q.every((w) => li.dataset.search.includes(w));
        li.hidden = !show;
        if (show) n++;
      }
      sec.hidden = n === 0;
      sec.querySelector('[data-count]').textContent = `· ${n}`;
      total += n;
    }
    body.querySelector('[data-none]').hidden = total > 0;
  };
  text.addEventListener('input', apply);
  type.addEventListener('change', apply);
  sup.addEventListener('change', apply);
  apply();
}

// ----------------------------------------------------------------- events ---
const colIndexOf = (el) => [...$cols.children].indexOf(el.closest('.col'));

document.addEventListener('click', (ev) => {
  const t = ev.target;
  const newcol = t.closest('[data-newcol]');
  if (newcol) {
    ev.preventDefault();
    openColumn(newcol.dataset.newcol, Math.max(0, colIndexOf(newcol)));
    return;
  }
  const a = t.closest('a.ref[data-ref]');
  if (a) {
    if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.button !== 0) return; // native: new tab
    ev.preventDefault();
    const i = colIndexOf(a);
    if (ev.shiftKey || i < 0) { openColumn(a.dataset.ref, i < 0 ? columns.length - 1 : i); return; }
    navigate(i, a.dataset.ref);
    return;
  }
  const row = t.closest('tr[data-row]');
  if (row && !t.closest('a')) {
    const i = colIndexOf(row);
    if (ev.shiftKey) openColumn(row.dataset.row, i); else navigate(i, row.dataset.row);
    return;
  }
  const cite = t.closest('[data-cite]');
  if (cite) {
    const box = cite.closest('.obj').querySelector('.cited');
    if (box.hidden) { showCited(box); cite.textContent = '▾'; } else { box.hidden = true; cite.textContent = '▸'; }
    return;
  }
  const act = t.closest('[data-act]');
  if (act) {
    const i = colIndexOf(act);
    const c = columns[i];
    if (act.dataset.act === 'back' && c.stack.length > 1) { c.stack.pop(); writeHash(); renderColumn(i); }
    if (act.dataset.act === 'close') {
      columns.splice(i, 1);
      if (!columns.length) columns = [{ stack: [RECORD] }];
      writeHash(); render();
    }
    if (act.dataset.act === 'dup') openColumn(c.stack[c.stack.length - 1], i);
  }
});

document.addEventListener('toggle', (ev) => {
  const d = ev.target;
  if (d.tagName === 'DETAILS' && d.dataset.lazy && d.open) loadLazy(d);
}, true);

document.getElementById('openform').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const input = document.getElementById('openref');
  const r = parseRef(input.value);
  if (!r) return;
  const key = refKey(r);
  const add = ev.submitter && ev.submitter.dataset.add;
  if (add) openColumn(key);
  else { columns[columns.length - 1] = { stack: [...columns[columns.length - 1].stack, key] }; writeHash(); renderColumn(columns.length - 1); }
  input.value = '';
});

window.addEventListener('popstate', syncFromHash);
window.addEventListener('hashchange', syncFromHash);
syncFromHash();
