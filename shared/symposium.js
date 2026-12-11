// Shared client for reading a public Symposium community record.
// Used by every app in symposium_web.  No build step, no dependencies.
//
// The server and community default to the NOTCH1 work and can be overridden in
// the page URL:  ?server=https://symposium.ndexbio.org&community=notch1_scratch

const params = new URLSearchParams(location.search);
export const SERVER = (params.get('server') || 'https://symposium.ndexbio.org').replace(/\/$/, '');
export const COMMUNITY = params.get('community') || 'notch1_scratch';
export const BASE = `${SERVER}/v1/communities/${COMMUNITY}`;

// Carry the server/community choice onto every in-site link.
export const QUERY = location.search;

const cache = new Map();

export async function getJSON(url) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url, { headers: { Accept: 'application/json' } }).then(async (r) => {
      if (!r.ok) {
        const err = new Error(`${r.status} ${r.statusText} for ${url}`);
        err.status = r.status;
        throw err;
      }
      return r.json();
    }));
    cache.get(url).catch(() => cache.delete(url));
  }
  return cache.get(url);
}

export const artifactURL = (name) => `${BASE}/artifacts/${encodeURIComponent(name)}`;
export const getArtifact = (name) => getJSON(artifactURL(name));
export const getProperty = (name, prop) =>
  getJSON(`${artifactURL(name)}/properties/${encodeURIComponent(prop)}`);
export const getCitedBy = (name) => getJSON(`${artifactURL(name)}/cited-by`);
export const getFindings = (name) => getJSON(`${artifactURL(name)}/findings`);
export const getRecord = () => getJSON(`${BASE}/record`);
export const listArtifactsPage = (cursor) =>
  getJSON(`${BASE}/artifacts?limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);

// Every artifact in the record (follows the `next` cursor).
export async function listArtifacts() {
  const all = [];
  let cursor = null;
  do {
    const page = await listArtifactsPage(cursor);
    all.push(...page.items);
    cursor = page.next;
  } while (cursor);
  return all;
}

export const nameFromURL = (u) => decodeURIComponent(String(u).split('/artifacts/')[1] || '').split('/')[0];

// A reference as written in the record:
//   name | @name | name.object | name.property#csv.row=R&col=C | '@name.obj, with prose'
export function parseRef(ref) {
  if (!ref) return null;
  let s = String(ref).trim().replace(/^@/, '');
  s = s.split(',')[0].split(' ')[0].replace(/[.;]+$/, '');
  const [head, frag = ''] = s.split('#');
  const dot = head.indexOf('.');
  const name = dot < 0 ? head : head.slice(0, dot);
  const part = dot < 0 ? '' : head.slice(dot + 1);
  if (!/^[A-Za-z0-9_]+$/.test(name)) return null;
  const out = { name, part, raw: ref };
  if (frag.startsWith('csv.')) {
    const q = new URLSearchParams(frag.slice(4));
    out.csv = { property: part, row: q.get('row') || '', col: q.get('col') || '' };
  }
  return out;
}

// The canonical form used in this site's URLs: name, name.object, name.prop#csv.row=..
export function refKey(r) {
  if (!r) return '';
  if (r.csv) return `${r.name}.${r.csv.property}#csv.row=${r.csv.row}${r.csv.col ? `&col=${r.csv.col}` : ''}`;
  return r.part ? `${r.name}.${r.part}` : r.name;
}

// RFC 4180 CSV -> array of rows (array of strings).
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', i = 0, q = false;
  while (i < text.length) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        q = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { q = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function csvObjects(text) {
  const [header, ...rest] = parseCSV(text);
  return { header, rows: rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? '']))) };
}

// ---------------------------------------------------------------- rendering
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Link to the browser page for one reference (opens in a new browser tab on
// cmd/ctrl/middle click; the argument page intercepts plain clicks).
export function pageHref(key, page = './') {
  return `${page}${QUERY}#a=${encodeURIComponent(key)}`;
}

// Prose from the record: escape it, then turn [text](@ref) and [text](https://..)
// into links, and bare @refs into links.
export function prose(text) {
  let s = esc(text);
  s = s.replace(/\[([^\]]+)\]\((@[^)\s]+|https?:\/\/[^)\s]+)\)/g, (m, label, target) => {
    if (target.startsWith('@')) {
      const r = parseRef(target);
      return r ? `<a class="ref" data-ref="${esc(refKey(r))}" href="${esc(pageHref(refKey(r)))}">${label}</a>` : m;
    }
    return `<a href="${target}" target="_blank" rel="noopener">${label}</a>`;
  });
  s = s.replace(/(^|[\s(])@([A-Za-z0-9_]+(?:\.[A-Za-z0-9_\-]+)?)/g, (m, pre, ref) => {
    const r = parseRef(ref);
    return r ? `${pre}<a class="ref" data-ref="${esc(refKey(r))}" href="${esc(pageHref(refKey(r)))}">@${ref}</a>` : m;
  });
  return s;
}

export function refLink(ref, label) {
  const r = parseRef(ref);
  if (!r) return esc(ref);
  const key = refKey(r);
  return `<a class="ref" data-ref="${esc(key)}" href="${esc(pageHref(key))}">${esc(label ?? shortRef(r))}</a>`;
}

export function shortRef(r) {
  if (!r) return '';
  if (r.csv) return `${r.name} · row ${r.csv.row}`;
  return r.part ? `${r.name} · ${r.part}` : r.name;
}

export const fmtDate = (s) => (s ? new Date(s).toISOString().slice(0, 10) : '');
