'use strict';
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (p, body) => {
  const r = await fetch('/api/' + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw new Error(r.status >= 500 ? 'AIpron had a problem on the server' : r.status === 404 ? 'That page or item no longer exists' : `AIpron said no (${r.status})`);
  return r.json();
};
window.addEventListener('unhandledrejection', (e) => { e.preventDefault(); toast(/fetch|network|load failed/i.test(String(e.reason && e.reason.message)) ? "Couldn't reach AIpron. Check the connection and try again." : `That didn't work: ${(e.reason && e.reason.message) || 'unknown error'}`); });
const S = { time: localStorage.getItem('t') || '0', sort: localStorage.getItem('s') || 'match', q: '', servings: 2, plan: new Set(), planWeek: sessionStorage.getItem('pw') || null };
try { S.time = sessionStorage.getItem('t') || S.time; } catch (e) {}
const X = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const mins = (r) => (r.time_min && r.time_max && r.time_min !== r.time_max ? `${r.time_min}–${r.time_max} min` : r.time_max ? `${r.time_max} min` : '');
const ago = (iso) => { if (!iso) return ''; const d = (Date.now() - new Date(iso)) / 60000; return d < 1 ? 'just now' : d < 60 ? `${Math.round(d)} min ago` : new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); };
const savedNote = (iso) => `<p class="saved small"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg> Saved automatically and shared with everyone in the house${iso ? ` · last change ${ago(iso)}` : ''}</p>`;
function toast(m, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(m)}</span>` + (action ? (action.fn ? ` <button type="button" class="tact">${esc(action.label)}</button>` : ` <a href="${action.href}" class="tact">${esc(action.label)}</a>`) : '');
  t.classList.add('show'); t.classList.toggle('act', !!action);
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), action ? (action.fn ? 8000 : 5000) : 1800);
  if (action) t.querySelector('.tact').onclick = () => { t.classList.remove('show'); if (action.fn) action.fn(); };
}
// One-tap changes that remove or move things get an Undo in the toast (the server keeps a snapshot).
async function undoable(msg, fn) {
  const { token } = await api('snap', {});
  const r = await fn();
  toast(msg, { label: 'Undo', fn: async () => { const u = await api('undo', { token }); await refreshPlan(); await route(); toast(u.ok ? 'Undone' : u.error); } });
  return r;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
function seg(name, opts, cur) {
  return `<div class="seg" role="group" aria-label="${esc(name)}">` + opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${esc(l)}</button>`).join('') + '</div>';
}
async function refreshPlan() {
  const p = await api('plan');
  S.plan = new Set(p.meals.map((m) => m.id));
  const c = $('#plan-count'); c.hidden = !p.meals.length; c.textContent = p.meals.length;
  return p;
}
async function togglePlan(id, btn) {
  const on = !S.plan.has(id);
  const wk = curWeek();
  if (on) await api('plan', { toggle: id, on, week: S.planWeek || wk });
  else await undoable('Removed from the meal plan', () => api('plan', { toggle: id, on: false }));
  await refreshPlan();
  if (btn) btn.outerHTML = planBtn(id);
  if (location.hash.startsWith('#/plan')) planPage();
  if (on) toast(`Added to ${weekName(S.planWeek || wk)}'s plan`, { href: '#/plan', label: 'See the plan' });
}
const HEART = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const heart = (id, on, title, cls = '') => `<button type="button" class="heart ${cls}" data-fav="${id}" aria-pressed="${!!on}" aria-label="${on ? 'Remove from favorites' : 'Add to favorites'}: ${esc(title)}" title="${on ? 'Favorite' : 'Add to favorites'}">${HEART}</button>`;
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-fav]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const on = b.getAttribute('aria-pressed') !== 'true';
  await api('fav', { id: +b.dataset.fav, on });
  document.querySelectorAll(`[data-fav="${b.dataset.fav}"]`).forEach((x) => { x.setAttribute('aria-pressed', on); x.setAttribute('aria-label', (on ? 'Remove from favorites' : 'Add to favorites')); });
  toast(on ? 'Added to favorites' : 'Removed from favorites');
});
const CHECK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
function planBtn(id, cls = '') {
  const on = S.plan.has(id);
  return on ? `<button type="button" class="btn sm planned ${cls}" data-plan="${id}" aria-pressed="true" title="Tap to take it off the plan">${CHECK} Planned</button>`
    : `<button type="button" class="btn sm outline ${cls}" data-plan="${id}" aria-pressed="false">Add to meal plan</button>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-plan]');
  if (b) { e.preventDefault(); togglePlan(+b.dataset.plan, b); }
  const z = e.target.closest('[data-zoom]');
  if (z) { const lb = document.createElement('div'); lb.className = 'lightbox'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-label', 'Photo, press Escape to close');
    lb.innerHTML = `<button type="button" class="x lbx" aria-label="Close">${X}</button><img src="${z.dataset.zoom}" alt="">`; lb.onclick = () => { lb.remove(); z.focus(); }; document.body.appendChild(lb); lb.querySelector('button').focus(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelector('.lightbox')?.click(); });
// ---------- weeks (shared by Plan, List and Calendar) ----------
const curWeek = () => iso(monday(new Date()));
const setWeek = (w) => { S.planWeek = w; sessionStorage.setItem('pw', w); };
function weekName(w) { const c = curWeek(); return w === c ? 'this week' : w === iso(addDays(new Date(c + 'T12:00'), 7)) ? 'next week' : w === iso(addDays(new Date(c + 'T12:00'), -7)) ? 'last week' : `the week of ${new Date(w + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric' })}`; }
const rng = (a, b) => { const A = new Date(a + 'T12:00'), B = new Date(b + 'T12:00'); const f = (d, o) => d.toLocaleDateString([], o); return A.getMonth() === B.getMonth() ? `${f(A, { month: 'short', day: 'numeric' })} to ${B.getDate()}` : `${f(A, { month: 'short', day: 'numeric' })} to ${f(B, { month: 'short', day: 'numeric' })}`; };
function weekBar(nW = 1) {
  const w = S.planWeek, end = iso(addDays(new Date(w + 'T12:00'), 7 * nW - 1));
  const nm = weekName(w); const t = nm.startsWith('the week') ? 'Week of ' + nm.slice(12) : nm[0].toUpperCase() + nm.slice(1);
  return `<div class="weekbar"><button type="button" class="btn sm" data-wk="-7" aria-label="Previous week">‹ <span class="hide-sm">Previous</span></button>
    <div class="wk"><strong>${esc(nW > 1 ? t + ' and the next' : t)}</strong><span class="small muted">${esc(rng(w, end))}</span></div>
    <div class="row" style="gap:6px">${w !== curWeek() ? '<button type="button" class="btn sm" data-wk="now">This week</button>' : ''}<button type="button" class="btn sm" data-wk="7" aria-label="Next week"><span class="hide-sm">Next</span> ›</button></div></div>`;
}
function bindWeek(again) { app.querySelectorAll('[data-wk]').forEach((b) => b.onclick = () => { setWeek(b.dataset.wk === 'now' ? curWeek() : iso(addDays(new Date(S.planWeek + 'T12:00'), +b.dataset.wk))); again(); }); }

// ---------- browse ----------
function recipeCard(c) {
  const need = c.missing.length ? `Need: ${c.missing.slice(0, 4).join(', ')}${c.missing.length > 4 ? ` +${c.missing.length - 4}` : ''}` : 'You have everything';
  return `<article class="rc">
    <a class="ph${c.basic ? ' sm' : ''}" href="#/r/${c.id}" tabindex="-1" aria-hidden="true">${c.hero ? `<img src="${c.hero}" alt="" loading="lazy">` : `<span class="phk">${esc(c.basic ? (c.tags[1] || 'basic') : 'no photo')}</span>`}</a>
    ${!c.basic ? heart(c.id, c.fav, c.title, 'onph') : ''}
    <div class="bd">
      <h2 class="rct"><a href="#/r/${c.id}">${esc(c.title)}</a></h2>
      ${c.subtitle ? `<div class="sub">${esc(c.subtitle)}</div>` : ''}
      <div class="meta"><span>Have ${c.have} of ${c.total}${Object.keys(c.swaps || {}).length ? ` <span class="swaptag" title="${esc(Object.entries(c.swaps).map(([n, w]) => `${w.use} for ${n}`).join('; '))}">${plural(Object.keys(c.swaps).length, 'swap')}</span>` : ''}</span><span>${mins(c)}</span></div>
      ${c.cooked ? `<div class="small" style="color:var(--green);font-weight:600">${c.score < 0 ? 'Skip next time · ' : ''}made ${c.cooked}×</div>` : ''}
      <div class="bar" aria-hidden="true"><i style="width:${c.pct}%"></i></div>
      <div class="need">${esc(need)}</div>
      <div class="act">${c.basic ? '<span class="pill">Sauce or blend</span>' : planBtn(c.id)}</div>
    </div></article>`;
}
async function browseList() {
  const list = await api('recipes?max=' + (S.time === 'long' ? 0 : S.time) + '&q=' + encodeURIComponent(S.q) + '&mode=' + (S.mode || ''));
  let rs = S.time === 'long' ? list.filter((c) => (c.time_max || 0) > 45) : list;
  if (S.sort === 'quick') rs = [...rs].sort((a, b) => (a.time_max || 999) - (b.time_max || 999) || b.pct - a.pct);
  return { rs, total: list.length };
}
const browseCount = (rs, total) => rs.length === total ? plural(total, S.mode === 'basics' ? 'sauce or blend' : 'recipe', S.mode === 'basics' ? 'sauces and blends' : 'recipes') : `${rs.length} of ${total}`;
const browseGrid = (rs) => rs.length ? `<div class="grid">${rs.map(recipeCard).join('')}</div>` : '<p class="empty">Nothing matches. Try a longer time, a different search, or add more to the pantry.</p>';
async function browse() {
  const [{ rs, total }, pan] = await Promise.all([browseList(), api('pantry')]);
  app.innerHTML = `
  <section class="hero">
    <div class="hero-top">
      <div><h1>What can we cook tonight?</h1>
      <p class="muted" style="margin:6px 0 0;max-width:62ch">Recipes are ranked by how much of each one you already have. ${pan.items.length ? `${plural(pan.items.length, 'item')} in the pantry.` : 'Add what you have on the <a href="#/pantry">Pantry</a> page.'}</p></div>
      <a class="btn" href="#/add">Add recipes</a>
      <form id="qf" role="search" class="sr" style="flex:1 1 280px;max-width:420px;margin:0"><label><span class="small muted">Search recipes, ingredients, tags</span>
        <input id="q" class="text" type="search" enterkeyhint="search" value="${esc(S.q)}" placeholder="e.g. salmon, poblano, tacos" autocomplete="off"></label></form>
    </div>
  </section>
  <div class="filters">
    <span class="lbl">Time</span>${seg('Cooking time', [['0', 'Any'], ['30', '≤ 30 min'], ['45', '≤ 45 min'], ['long', 'Longer']], S.time)}
    <span class="lbl">Sort</span>${seg('Sort by', [['match', 'Best match'], ['quick', 'Quickest']], S.sort)}
    <span class="lbl">Show</span>${seg('Show', [['', 'All'], ['favorites', 'Favorites'], ['new', 'Not tried'], ['basics', 'Sauces & blends']], S.mode || '')}
    <span class="small muted" id="b-count" aria-live="polite">${browseCount(rs, total)}</span>
  </div>
  <div id="results">${browseGrid(rs)}</div>`;
  const segs = app.querySelectorAll('.seg');
  segs[0].onclick = (e) => { const b = e.target.closest('button'); if (b) { S.time = b.dataset.v; localStorage.setItem('t', S.time); browse(); } };
  segs[1].onclick = (e) => { const b = e.target.closest('button'); if (b) { S.sort = b.dataset.v; localStorage.setItem('s', S.sort); browse(); } };
  segs[2].onclick = (e) => { const b = e.target.closest('button'); if (b) { S.mode = b.dataset.v; browse(); } };
  // Typing only refreshes the results, never the search box, so phone keyboards keep their place.
  const q = $('#q');
  const refresh = async () => { S.q = q.value; const seq = (refresh.n = (refresh.n || 0) + 1); const r = await browseList(); if (seq !== refresh.n || !$('#results')) return; $('#results').innerHTML = browseGrid(r.rs); $('#b-count').textContent = browseCount(r.rs, r.total); };
  q.oninput = () => { clearTimeout(browse.h); browse.h = setTimeout(refresh, 250); };
  $('#qf').onsubmit = async (e) => { e.preventDefault(); clearTimeout(browse.h); await refresh(); q.blur(); $('.filters')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
}

// ---------- recipe ----------
async function recipe(id) {
  const r = await api(`recipe/${id}?servings=${S.servings}`);
  const can4 = (r.servings || []).includes(4) || r.ingredients.some((i) => i.qty_4 != null);
  const main = r.ingredients.filter((i) => (i.group || 'main') === 'main');
  const opts = r.ingredients.filter((i) => (i.group || 'main') !== 'main');
  const ingLi = (i) => `<li class="${i.skipped ? 'skip' : ''}"><button type="button" class="dotbtn" data-pan="${esc(i.canonical)}" aria-label="${i.have && !i.swap ? 'Remove from' : 'Add to'} pantry: ${esc(i.canonical)}" aria-pressed="${i.have && !i.swap}"><span class="dot ${i.swap ? 'swap' : i.have ? 'on' : ''}"></span></button>
    <span style="flex:1">${esc(i.name)}${i.note && /^or /i.test(i.note) ? ` <span class="small muted">${esc(i.note)}</span>` : ''}${i.swap ? `<span class="small swapnote">Using your ${esc(i.swap.use)}.${i.swap.how ? ' ' + esc(i.swap.how) : ''}</span>` : ''}</span><span class="q">${i.skipped ? 'we skip this' : esc(showQty(i))}</span>
    <button type="button" class="skipbtn" data-skip="${esc(i.canonical)}" data-on="${i.skipped ? 1 : 0}" aria-label="${i.skipped ? 'Stop skipping' : 'Always skip'} ${esc(i.canonical)}">${i.skipped ? 'unskip' : 'skip'}</button></li>${i.kit || i.basic_id ? `<li class="kit small"><span>${i.kit ? `Make it: ${esc(i.kit.how)} ` : ''}${i.basic_id ? `<a href="#/r/${i.basic_id}">Full recipe →</a>` : ''}</span></li>` : ''}`;
  const have = main.filter((i) => i.have).length;
  app.innerHTML = `
  <a href="#/" class="small" style="text-decoration:none">← All recipes</a>
  <section class="rtop">
    ${r.kind === 'basic' ? '' : `<div class="img">${r.card.hero ? `<img src="${r.card.hero}" alt="${esc(r.title)}">` : ''}</div>`}
    <div class="info">
      <h1>${esc(r.title)}</h1>
      ${r.subtitle ? `<p style="margin:0;font-size:18px" class="muted">${esc(r.subtitle)}</p>` : ''}
      <div class="row">
        ${mins(r) ? `<span class="pill">${mins(r)}</span>` : ''}
        ${(r.tools || []).slice(0, 1).map((t) => `<span class="pill">${esc(t)}</span>`).join('')}
        ${(r.customized_options || []).map((o) => `<span class="pill">Swap: ${esc(o.name)}</span>`).join('')}
        ${r.kind === 'basic' ? `<span class="pill">${esc(r.basic_kind || 'basic')}</span>` : ''}
      </div>
      <div class="row"><strong>${r.kind === 'basic' ? 'Batch' : 'Servings'}</strong>${seg('Servings', can4 ? (r.kind === 'basic' ? [[2, '1×'], [4, '2×']] : [[2, '2'], [4, '4']]) : [[2, '2']], S.servings)}
        ${can4 && r.ingredients.some((i) => (i.note || '').match(/doubl/i)) && S.servings === 4 ? '<span class="small muted">4-serving amounts doubled from the card</span>' : ''}</div>
      ${r.history && r.history.length ? `<p class="small muted" style="margin:0">Cooked ${r.history.length}× · last ${esc(r.history[0].date)}${r.history.some((h) => h.rating > 0) ? ' · loved it' : ''}${r.history.find((h) => h.note) ? ` · "${esc(r.history.find((h) => h.note).note)}"` : ''}</p>` : ''}
      ${r.kind === 'basic' ? `<p class="small muted" style="margin:0">${esc(r.source)}${r.used_in_recipes.length ? ` · used in ${r.used_in_recipes.length} recipe${r.used_in_recipes.length > 1 ? 's' : ''}` : ''}</p>` : `<div class="row"><a class="btn primary" href="#/cook/${r.id}">Cook mode</a><button type="button" class="btn" data-cooked="${r.id}" data-title="${esc(r.title)}">We cooked it</button>${heart(r.id, r.card.fav, r.title, 'big')}</div>`}
      ${r.basics_used && r.basics_used.length ? `<div class="row"><span class="small"><strong>Sauces &amp; blends:</strong></span>${r.basics_used.map((b) => `<a class="pill" href="#/r/${b.id}">${esc(b.title)}</a>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:auto">${r.kind === 'basic' ? '' : planBtn(r.id)}
        ${r.card_pages.length ? '<button type="button" class="btn sm" id="cardbtn" aria-expanded="false">View original card</button>' : ''}
        ${r.card_pdf ? `<a class="btn sm" href="${r.card_pdf}" target="_blank" rel="noopener">Card PDF</a>` : ''}
        ${r.source_url ? `<a class="btn sm" href="${esc(r.source_url)}" target="_blank" rel="noopener">Source</a>` : ''}
        ${['Added', 'Paprika'].includes(r.source) ? '<button type="button" class="btn sm" id="delr">Delete</button>' : ''}</div>
    </div>
  </section>
  <div id="cardview" class="cardview" hidden>${r.card_pages.map((p, i) => `<a class="pg" href="${p}" target="_blank" rel="noopener"><img src="${p}" alt="Original card, side ${i + 1}" loading="lazy"></a>`).join('')}</div>
  <section class="cols">
    <aside class="ing panel stack">
      <div class="row" style="justify-content:space-between"><h2>Ingredients</h2><span class="small muted">You have ${have} of ${main.length}</span></div>
      <ul>${main.map(ingLi).join('')}</ul>
      ${opts.length ? `<h3 class="aisle">Customized options</h3><ul>${opts.map(ingLi).join('')}</ul>` : ''}
      ${(r.pantry || []).length ? `<p class="small muted" style="margin:0">From your pantry: ${esc(r.pantry.join(', '))}</p>` : ''}
      ${(r.tools || []).length ? `<p class="small muted" style="margin:0">Tools: ${esc(r.tools.join(', '))}</p>` : ''}
      <p class="small muted" style="margin:0"><span class="dot on" style="display:inline-block;vertical-align:-1px"></span> in the pantry · tap a dot to toggle</p>
      ${(r.spice_blends || []).map((b) => `<div class="notes small"><strong>${esc(b.name)}</strong>: ${esc((b.components || []).join(', ') || 'components not printed on this card')}. <a href="#/ingredients">Make it at home</a></div>`).join('')}
    </aside>
    <div class="steps">
      <h2>Steps</h2>
      ${r.steps.length ? r.steps.map((s) => `
        <article class="step">
          ${s.img ? `<div class="sp"><button type="button" class="zoom" data-zoom="${s.img}" aria-label="Enlarge step ${s.n} photo"><img src="${s.img}" alt="" loading="lazy"></button></div>` : ''}
          <div class="st"><h3><b>${s.n}.</b> ${esc(s.title || '')}</h3>
          <ul>${(s.lines || []).map((l) => `<li><label><input type="checkbox"><span>${esc(showTemps(l))}</span></label></li>`).join('')}</ul></div>
        </article>`).join('') : '<p class="empty">Steps were not captured from this card. Use the original card above.</p>'}
      ${(r.customized_steps || []).map((c) => `
        <article class="step custom"><div class="st"><h3>${esc(c.option)}${c.replaces_step ? ` <span class="small muted">replaces step ${c.replaces_step}</span>` : ''}</h3>
        <ul>${(c.lines || []).map((l) => `<li><label><input type="checkbox"><span>${esc(showTemps(l))}</span></label></li>`).join('')}</ul></div></article>`).join('')}
      ${(r.notes || []).length ? `<div class="notes stack"><h3 style="font-size:16px;font-family:var(--body)">${r.kind === 'basic' ? 'Notes' : 'Notes from the card'}</h3>${r.notes.map((n) => `<p style="margin:0">${esc(showTemps(n))}</p>`).join('')}</div>` : ''}
    </div>
  </section>
  ${r.used_in_recipes && r.used_in_recipes.length ? `<section class="stack" style="margin-top:32px"><h2>Used in</h2><div class="rel">${r.used_in_recipes.map((x) => `<a href="#/r/${x.id}"><strong>${esc(x.title)}</strong></a>`).join('')}</div></section>` : ''}
  ${r.kind !== 'basic' && r.related.length ? `<section class="stack" style="margin-top:32px"><h2>Use up the leftovers</h2>
    <p class="muted" style="margin:0">Other cards that share this recipe's ingredients.</p>
    <div class="rel">${r.related.map((x) => `<a href="#/r/${x.id}"><strong>${esc(x.title)}</strong><span class="small" style="color:var(--green)">Shares: ${esc(x.shares.join(', '))}</span></a>`).join('')}</div></section>` : ''}`;
  app.querySelector('.seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { S.servings = +b.dataset.v; recipe(id); } };
  const cb = $('#cardbtn');
  app.querySelectorAll('[data-skip]').forEach((b) => b.onclick = async () => {
    const on = b.dataset.on === '1';
    await api('pantry', on ? { skip_remove: [b.dataset.skip] } : { skip_add: [b.dataset.skip] });
    toast(on ? `${b.dataset.skip} back on the list` : `We'll always skip ${b.dataset.skip}`); recipe(id);
  });
  if ($('#delr')) $('#delr').onclick = async () => { if (confirmBox(`Delete ${r.title}? Scanned cards can't be deleted, only recipes added here.`)) { await api(`recipe/${r.id}/delete`, {}); toast('Deleted'); location.hash = '#/'; } };
  if (cb) cb.onclick = () => { const v = $('#cardview'); v.hidden = !v.hidden; cb.setAttribute('aria-expanded', !v.hidden); cb.textContent = v.hidden ? 'View original card' : 'Hide original card'; };
  app.querySelectorAll('[data-pan]').forEach((b) => b.onclick = async () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    await api('pantry', on ? { add: [b.dataset.pan], place: 'Fridge' } : { remove: [b.dataset.pan] });
    toast(on ? `Added ${b.dataset.pan} to pantry` : `Removed ${b.dataset.pan}`);
    recipe(id);
  });
}

// ---------- pantry ----------
async function pantryPage() {
  const p = await api('pantry');
  const place = S.place || 'Fridge';
  const groups = ['Fridge', 'Freezer', 'Pantry'].map((g) => [g, p.items.filter((i) => i.place === g)]);
  const haveSet = new Set(p.items.map((i) => i.item));
  app.innerHTML = `
  <div class="cols">
    <div class="mainc">
      <div><h1>Pantry &amp; fridge</h1><p class="muted" style="margin:6px 0 0;max-width:62ch">What's in the house right now. Everything here counts as "have" across recipes and shopping lists. Salt, pepper and olive oil are always assumed.</p>${savedNote(p.updated)}</div>
      <form id="pff" role="search" class="row" style="margin:0"><label class="vh" for="pf">Search the pantry</label><input id="pf" class="text" type="search" enterkeyhint="search" style="flex:1 1 240px;max-width:420px" placeholder="Find something in the pantry" autocomplete="off"><span class="small muted" id="pfn" aria-live="polite"></span></form>
      <form class="panel stack" id="addf">
        <label for="add" style="font-weight:600">Add ingredients <span class="small muted" style="font-weight:400">(comma separated is fine)</span></label>
        <div class="row">
          <input id="add" class="text" list="known" style="flex:1 1 240px;width:auto" placeholder="e.g. scallions, ground pork, feta" autocomplete="off">
          <datalist id="known">${p.all_ingredients.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          ${seg('Where it lives', [['Fridge', 'Fridge'], ['Freezer', 'Freezer'], ['Pantry', 'Pantry']], place)}
          <button class="btn primary">Add</button>
        </div>
        <div class="row"><span class="small muted">Common in your cards:</span>
          ${p.common.filter((c) => !haveSet.has(c)).slice(0, 14).map((c) => `<button type="button" class="chip add" data-quick="${esc(c)}">+ ${esc(c)}</button>`).join('')}</div>
      </form>
      <section class="panel stack"><div><h2 style="font-size:20px">Ingredients we always skip</h2>
        <p class="small muted" style="margin:4px 0 0">Never added to the shopping list and never counted against a recipe. The recipe still shows them, crossed out.</p></div>
        <div class="row">${p.skip.map((k) => `<button type="button" class="chip skip" data-unskip="${esc(k)}" aria-label="Stop skipping ${esc(k)}">${esc(k)} ${X}</button>`).join('') || '<span class="small muted">Nothing yet.</span>'}</div>
        <form id="skf" class="row"><label class="vh" for="ski">Ingredient to skip</label><input id="ski" class="text" list="allings" style="flex:1 1 200px;width:auto;min-height:42px" placeholder="e.g. capers">
          <datalist id="allings">${p.all_ingredients.map((c) => `<option value="${esc(c)}">`).join('')}</datalist><button class="btn sm">Always skip</button></form></section>
      <div class="pgrid">${groups.map(([g, its]) => `
        <section class="panel pl stack" style="padding:18px" data-pgroup>
          <div class="row" style="justify-content:space-between"><h2 style="font-size:20px">${g}</h2><span class="small muted">${plural(its.length, 'item')}</span></div>
          ${its.length ? `<ul>${its.map((i) => `<li class="prow" data-pname="${esc(i.item.toLowerCase())}"><span class="pname"><span style="font-weight:500">${esc(i.item)}</span><span class="small muted">in ${plural(i.uses, 'recipe')}${i.use_by ? ` · <span class="${i.use_by <= today() ? 'spoiltxt' : ''}">use by ${esc(dayLabel(i.use_by))}</span>` : ''}</span></span>
            <input class="amt" data-amt="${esc(i.item)}" value="${esc(i.amount || '')}" placeholder="amount" aria-label="Amount of ${esc(i.item)}">
            <button type="button" class="soon ${i.use_soon ? '' : 'off'}" data-soon="${esc(i.item)}" data-place="${g}" aria-pressed="${!!i.use_soon}">use soon</button>
            <button type="button" class="x" data-rm="${esc(i.item)}" aria-label="Used up: ${esc(i.item)}">${X}</button></li>`).join('')}</ul>` : '<p class="small muted" style="margin:0">Nothing here yet.</p>'}
        </section>`).join('')}</div>
    </div>
    <aside class="side">
      <section class="dark ready"><h2>You can cook now</h2>
        ${p.ready.length ? p.ready.map((r) => `<a href="#/r/${r.id}">${esc(r.title)} <span class="small" style="font-weight:400;opacity:.8">${mins(r)}</span></a>`).join('') : '<p style="margin:8px 0 0;opacity:.85">Nothing fully covered yet. See what is almost there.</p>'}
      </section>
      <section class="panel stack"><h2 style="font-size:20px">Almost there</h2>
        <p class="small muted" style="margin:0">Recipes you could make after buying three things or fewer.</p>
        ${p.close.map((c) => `<a href="#/r/${c.id}" class="almost"><strong>${esc(c.title)}</strong><span class="small" style="color:var(--need)">Buy: ${esc(c.missing.join(', '))}</span>${Object.keys(c.swaps || {}).length ? `<span class="small muted">Swapping in your ${esc(Object.values(c.swaps).map((w) => w.use).join(', '))}</span>` : ''}</a>`).join('') || '<p class="small muted" style="margin:0">Nothing is within three items yet. Add fresh basics like onions, garlic, lemons and a protein to see suggestions.</p>'}
      </section>
    </aside>
  </div>`;
  const add = async (names) => { if (!names.length) return; const place = S.place || 'Fridge';
    const r = await api('pantry', { add: names, place });
    const fixed = (r.notes || []).filter((n) => n.fixed), maybe = (r.notes || []).filter((n) => n.maybe);
    await pantryPage(); $('#add').focus();
    if (maybe.length) { const m = maybe[0];
      toast(`Added "${m.typed}". Did you mean ${m.maybe}?`, { label: `Use ${m.maybe}`, fn: async () => { await api('pantry', { remove: [m.typed], add: [m.maybe], place }); toast(`Changed to ${m.maybe}`); pantryPage(); } }); }
    else toast(`Added ${names.map((n) => (fixed.find((f) => f.typed === n.trim()) || {}).fixed || n).join(', ')}${fixed.length ? ` (fixed: ${fixed.map((f) => `${f.typed} → ${f.fixed}`).join(', ')})` : ''}`); };
  $('#addf').onsubmit = (e) => { e.preventDefault(); add($('#add').value.split(',').map((s) => s.trim()).filter(Boolean)); };
  app.querySelector('.seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { S.place = b.dataset.v; app.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', x === b)); } };
  app.querySelectorAll('[data-quick]').forEach((b) => b.onclick = () => add([b.dataset.quick]));
  // Pantry search: hides what doesn't match, keeps each place's heading so you see where things live.
  const pf = $('#pf'), pfFilter = () => { const ws = pf.value.toLowerCase().split(/\s+/).filter(Boolean); let n = 0;
    app.querySelectorAll('[data-pgroup]').forEach((sec) => { let k = 0; sec.querySelectorAll('[data-pname]').forEach((li) => { const on = ws.every((w) => li.dataset.pname.includes(w)); li.hidden = !on; k += on; }); sec.hidden = !!ws.length && !k; n += k; });
    $('#pfn').textContent = ws.length ? (n ? `${plural(n, 'match', 'matches')}` : 'Not in the pantry') : ''; };
  pf.oninput = pfFilter; $('#pff').onsubmit = (e) => { e.preventDefault(); pfFilter(); pf.blur(); $('.pgrid')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
  $('#skf').onsubmit = async (e) => { e.preventDefault(); const v = $('#ski').value.trim(); if (!v) return; await api('pantry', { skip_add: [v] }); toast(`We'll always skip ${v}`); pantryPage(); };
  app.querySelectorAll('[data-unskip]').forEach((b) => b.onclick = async () => { await undoable(`${b.dataset.unskip} is back on shopping lists`, () => api('pantry', { skip_remove: [b.dataset.unskip] })); pantryPage(); });
  app.querySelectorAll('[data-amt]').forEach((inp) => inp.onchange = async () => { await api('pantry', { set_amount: inp.dataset.amt, amount: inp.value }); toast('Saved'); });
  app.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => { await undoable(`Removed ${b.dataset.rm}`, () => api('pantry', { remove: [b.dataset.rm] })); pantryPage(); });
  app.querySelectorAll('[data-soon]').forEach((b) => b.onclick = async () => { await api('pantry', { add: [b.dataset.soon], place: b.dataset.place, use_soon: b.getAttribute('aria-pressed') !== 'true' }); pantryPage(); });
}

// ---------- plan ----------
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const dayLabel = (s) => { if (!s) return 'Unscheduled'; const d = new Date(s + 'T12:00'); const t = today(); return s === t ? 'Tonight' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); };
const weekDays = (w) => [...Array(7)].map((_, i) => iso(addDays(new Date(w + 'T12:00'), i)));
function listText(p) {
  const by = {};
  p.list.to_buy.filter((i) => !i.checked).forEach((i) => (by[i.aisle] = by[i.aisle] || []).push(`- ${i.item}${i.buy ? ` (${i.buy})` : i.amount ? ` (${i.amount})` : ''}`));
  const ex = (p.list.extras || []).filter((e) => !e.checked).map((e) => `- ${e.item}${e.amount ? ` (${e.amount})` : ''}`);
  if (ex.length) by['Extras'] = ex;
  return 'AIpron shopping list\n\n' + Object.entries(by).map(([a, l]) => a + '\n' + l.join('\n')).join('\n\n');
}
// The photo opens the recipe too (a bigger target than the title on a phone); the title link stays the one screen readers use.
const thumb = (m) => `<a class="th" href="#/r/${m.id}" tabindex="-1" aria-hidden="true">${m.hero ? `<img src="${m.hero}" alt="">` : ''}</a>`;
function headsUp(p) {
  const later = p.list.to_buy.filter((i) => i.buy_later).sort((a, b) => a.windows[0].from.localeCompare(b.windows[0].from));
  if (!later.length) {
    // No days set yet (or everything fits one shop): still flag what spoils fast, with what to do about it.
    const quick = p.list.to_buy.filter((i) => i.shelf_days && i.shelf_days <= 3 && !i.checked);
    if (!quick.length) return '';
    const noDay = p.meals.some((m) => !m.day);
    const names = quick.map((i, k) => `<strong>${esc(k ? i.item : i.item[0].toUpperCase() + i.item.slice(1))}</strong>`);
    const joined = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
    return `<section class="headsup" role="note"><h2>Heads up: some of this won't last the week <a class="qmark" href="#/help/fresh" aria-label="Help: perishables" style="text-decoration:none;color:inherit">?</a></h2>
      <p>${joined} ${quick.length > 1 ? 'keep' : 'keeps'} only about ${plural(Math.min(...quick.map((i) => i.shelf_days)), 'day')} in the fridge. ${noDay ? 'Give the meals that use them days, and AIpron will tell you when to buy each one, or cook those meals first.' : 'Cook the meals that use them first, or freeze them when you get home.'}</p>
      <p class="small" style="margin:0">Fresh meat and fish keep about 2 days in the fridge, and soft herbs and greens about 5. Buying them now and freezing works too.</p></section>`;
  }
  const lines = later.slice(0, 3).map((i) => { const w = i.windows[0]; const meals = p.meals.filter((m) => w.meal_days.includes(m.day) && (i.recipes || []).includes(m.title));
    return `Buy the <strong>${esc(i.item)}</strong> on ${esc(new Date(w.from + 'T12:00').toLocaleDateString([], { weekday: 'long' }))} or later, so it's fresh for ${esc(meals.map((m) => `${new Date(m.day + 'T12:00').toLocaleDateString([], { weekday: 'long' })}'s ${m.title}`).join(' and ') || 'its meal')}.`; });
  return `<section class="headsup" role="note"><h2>Heads up: some of this won't last the week <a class="qmark" href="#/help/fresh" aria-label="Help: why later" style="text-decoration:none;color:inherit">?</a></h2>
    <p>${lines.join(' ')}${later.length > 3 ? ` ${plural(later.length - 3, 'more item is', 'more items are')} on later trips in the list.` : ''}</p>
    <p class="small" style="margin:0">Fresh meat and fish keep about 2 days in the fridge, and soft herbs and greens about 5. Buying them now and freezing works too.</p></section>`;
}
async function planPage(sugg) {
  await refreshPlan();
  setWeek(S.planWeek || curWeek());
  const wk = S.planWeek, wn = weekName(wk);
  const [p, all] = await Promise.all([api('plan?week=' + wk), api('recipes?max=' + (S.planMax || 0))]);
  const inPlan = new Set(p.meals.map((m) => m.id));
  const bag = new Set(p.list.to_buy.map((i) => i.item));
  const left = p.list.leftovers || [];
  // One ranked "add another" list: leftovers first, then meals that reuse the list, then general fits.
  const seen = new Set(inPlan), more = [];
  (p.use_ups || []).forEach((u) => { if (!seen.has(u.id)) { seen.add(u.id); more.push([u, `uses your leftover ${u.uses_leftovers.filter((x) => left.some((l) => l.item === x)).join(', ')}${u.also_buy.length ? ` · ${plural(u.also_buy.length, 'thing')} to buy` : ' · nothing extra to buy'}`, 'Uses leftovers']); } });
  (p.unlocks || []).forEach((u) => { if (!seen.has(u.id)) { seen.add(u.id); more.push([u, `reuses ${u.uses_from_list.slice(0, 3).join(', ')}${u.also_buy.length ? ` · +${u.also_buy.length}: ${u.also_buy.slice(0, 3).join(', ')}` : ' · nothing extra'}`, 'Shares your list']); } });
  all.filter((c) => !seen.has(c.id)).map((c) => Object.assign(c, { fit: c.missing.filter((m) => bag.has(m)).length - c.missing.filter((m) => !bag.has(m)).length * 0.4 }))
    .sort((a, b) => b.fit - a.fit || b.pct - a.pct).slice(0, 8).forEach((c) => more.push([c, c.missing.length ? `need ${c.missing.length}` : 'you have everything', '']));
  const days = weekDays(wk);
  const planned = (m) => `<div class="meal in">${thumb(m)}
    <div class="mi"><a href="#/r/${m.id}">${esc(m.title)}</a><div class="small muted">${mins(m)}</div>
      <label class="small daysel">Day <select data-day="${m.id}"><option value="">No day yet</option>${days.map((d) => `<option value="${d}" ${d === m.day ? 'selected' : ''}>${dayLabel(d)}${d < today() ? ' (past)' : ''}</option>`).join('')}${m.day && !days.includes(m.day) ? `<option selected value="${m.day}">${dayLabel(m.day)}</option>` : ''}</select></label></div>
    <div class="mbtns"><a class="btn sm" href="#/cook/${m.id}">Cook</a><button type="button" class="btn sm" data-cooked="${m.id}" data-title="${esc(m.title)}">We cooked it</button>
      <button type="button" class="x" data-unplan="${m.id}" aria-label="Take ${esc(m.title)} off the plan" title="Take off the plan">${X}</button></div></div>`;
  const other = ([m, note, tag]) => `<div class="meal">${thumb(m)}<div class="mi"><a href="#/r/${m.id}">${esc(m.title)}</a><div class="small muted">${tag ? `<span class="tag">${tag}</span> ` : ''}${mins(m)}${note ? ' · ' + esc(note) : ''}</div></div>${planBtn(m.id)}</div>`;
  const n = p.list.to_buy.length + (p.list.extras || []).length;
  const PL = listParts(p, wk, wn);
  app.innerHTML = `${weekBar()}
  <div class="row" style="justify-content:space-between;align-items:end;margin-bottom:20px">
    <div><h1>Meals for ${esc(wn)}</h1><p class="muted" style="margin:6px 0 0;max-width:64ch">Pick 4 or 5 dinners and give them days. Anything you add from Recipes goes into ${esc(wn)}.</p>${savedNote()}</div>
    <div class="row">${seg('Max time for suggestions', [['0', 'Any time'], ['30', '≤ 30'], ['45', '≤ 45']], S.planMax || '0')}
      <button type="button" class="btn" id="sug">Suggest meals</button>
      ${p.meals.length ? '<button type="button" class="btn" id="clr">Clear the week</button>' : ''}</div>
  </div>
  ${sugg ? `<div class="panel stack" style="margin-bottom:20px;border-color:var(--green)"><div class="row" style="justify-content:space-between"><h2 style="font-size:20px">Suggested: ${plural(sugg.recipes.length, 'meal')}, ${plural(sugg.unique_items_to_buy, 'thing')} to buy</h2>
    <div class="row"><button type="button" class="btn primary" id="use">Use these</button><button type="button" class="btn" id="again">Try others</button></div></div>
    ${sugg.recipes.map((m) => `<div class="small"><a href="#/r/${m.id}"><strong>${esc(m.title)}</strong></a> · ${mins(m)}</div>`).join('')}
    <p class="small muted" style="margin:0">Shared purchases: ${esc(sugg.shopping_list.shared.join(', ') || 'none')}</p></div>` : ''}
  <div class="cols">
    <section class="mainc" style="gap:12px">
      <div class="row" style="justify-content:space-between"><h2>${plural(p.meals.length, 'meal')} planned</h2>
        ${p.meals.length > 1 ? '<button type="button" class="btn sm" id="arrange" title="Fish, ground meat and fresh herbs go first">Arrange for freshness</button>' : ''}</div>
      ${p.meals.map(planned).join('') || `<p class="empty">No meals for ${esc(wn)} yet. Add some from <a href="#/">Recipes</a>, or tap Suggest meals.</p>`}
      ${left.length ? `<section class="panel stack lefto" style="margin-top:8px">
        <div><h2>Leftovers after this shop <a class="qmark" href="#/help/plan" aria-label="Help: leftovers" style="text-decoration:none">?</a></h2><p class="muted small" style="margin:4px 0 0">Stores sell whole packs. This is what you'll have left once these meals are cooked, soonest to spoil first.</p></div>
        <div class="row">${left.map((l) => `<span class="pill ${l.shelf_days <= 3 ? 'warn' : ''}">${esc(l.item)}: ${esc(l.amount)}${l.shelf_days <= 3 ? ` · use within ${plural(l.shelf_days, 'day')}` : ''}</span>`).join('')}</div></section>` : ''}
      ${more.length ? `<section class="stack addmore" style="margin-top:12px;gap:10px"><div><h2>Add another meal</h2><p class="muted small" style="margin:4px 0 0">${p.meals.length ? 'Ranked by how well it fits what you are already buying.' : 'Good matches for what you have.'}</p></div>
        ${more.slice(0, 5).map(other).join('')}
        ${more.length > 5 ? `<details><summary class="btn sm">Show ${more.length - 5} more</summary><div class="stack" style="gap:10px;margin-top:10px">${more.slice(5).map(other).join('')}</div></details>` : ''}
        <p class="small" style="margin:0"><a href="#/ask?q=${encodeURIComponent('If we buy this shopping list, what else can we make this week, and what single extra item unlocks the most?')}">Ask the assistant about this list →</a></p></section>` : ''}
    </section>
    <aside class="side" style="flex-basis:360px">
      ${headsUp(p)}
      <a class="btn primary planlistbtn" href="#/list">Open the shopping list (${plural(n, 'item')})</a>
      <div class="planlist stack" style="gap:16px"><h2>Shopping for ${esc(wn)}</h2>${PL.bar}${PL.panel}</div>
    </aside>
  </div>`;
  bindWeek(() => planPage());
  bindList(p, wk, () => planPage());
  app.querySelector('.seg[aria-label="Max time for suggestions"]').onclick = (e) => { const b = e.target.closest('button'); if (b) { S.planMax = b.dataset.v; planPage(); } };
  $('#sug').onclick = async () => planPage(await api(`suggest?count=5&max=${S.planMax || 0}&keep=1`));
  if ($('#again')) $('#again').onclick = async () => planPage(await api(`suggest?count=5&max=${S.planMax || 0}`));
  if ($('#use')) $('#use').onclick = async () => { const allp = await api('plan'); const keep = allp.meals.filter((m) => !p.meals.some((x) => x.id === m.id)).map((m) => m.id);
    const add = sugg.recipes.map((r) => r.id);
    await api('plan', { ids: [...keep, ...add], servings: p.servings || 2, week: wk, new_ids: add });
    toast(`Added to ${wn}'s plan`); planPage(); };
  if ($('#clr')) $('#clr').onclick = async () => { const allp = await api('plan'); await undoable(`Cleared ${wn}`, () => api('plan', { ids: allp.meals.filter((m) => !p.meals.some((x) => x.id === m.id)).map((m) => m.id), servings: p.servings || 2 })); planPage(); };
  if ($('#arrange')) $('#arrange').onclick = async () => { await undoable('Most perishable meals first', () => api('plan', { arrange: wk > today() ? wk : today() })); planPage(); };
  app.querySelectorAll('[data-unplan]').forEach((b) => b.onclick = async () => { await undoable('Taken off the plan', () => api('plan', { toggle: +b.dataset.unplan, on: false })); planPage(); });
  app.querySelectorAll('[data-day]').forEach((sel) => sel.onchange = async () => { await api('plan', { day_for: +sel.dataset.day, day: sel.value || null, week: wk }); toast(sel.value ? `Set for ${dayLabel(sel.value)}` : 'No day yet'); planPage(); });
}
// The list renders in two places: beside the meals on the Plan page, and on its own for the store (List tab).
function listParts(p, wk, wn) {
  const L = p.list, ex = L.extras || [];
  const n = L.to_buy.length + ex.length, got = L.to_buy.filter((i) => i.checked).length + ex.filter((e) => e.checked).length;
  const later = L.to_buy.filter((i) => i.buy_later && !i.checked).sort((a, b) => a.windows[0].from.localeCompare(b.windows[0].from));
  const aisles = {}; L.to_buy.filter((i) => !i.buy_later && !i.checked).forEach((i) => (aisles[i.aisle] = aisles[i.aisle] || []).push(i));
  const sub = (i) => `${i.buy ? `buy ${esc(i.buy)}` : esc(i.amount)}${i.buy && i.amount ? ` · need ${esc(i.amount)}` : ''}${i.via && i.via.length ? ` · for ${esc(i.via.join(', '))}` : ''}${i.leftover && (i.shelf_days || 30) <= 30 ? ` · ${esc(i.leftover)} left over` : ''}${i.stale_pantry ? ` · the one you have is past its best by ${esc(shortDay(i.stale_pantry))}` : ''}${i.split ? ` · keeps ${i.shelf_days} days: buy again ${esc(dayLabel(i.windows[1].from))} for ${esc(dayLabel(i.windows[1].by))}` : ''}`;
  const item = (i) => `<label class="li"><input type="checkbox" data-chk="${esc(i.item)}" ${i.checked ? 'checked' : ''}><span class="nm">${esc(i.item)}<span class="sub2">${sub(i)}</span></span>${i.uses > 1 ? `<span class="tag">×${i.uses} meals</span>` : ''}</label>`;
  const xitem = (e) => `<label class="li"><input type="checkbox" data-xchk="${esc(e.item)}" ${e.checked ? 'checked' : ''}><span class="nm">${esc(e.item)}<span class="sub2">${esc(e.amount || '')}${e.always ? `${e.amount ? ' · ' : ''}every week` : ''}</span></span>
    <button type="button" class="x" data-xrm="${esc(e.item)}" aria-label="Remove ${esc(e.item)}">${X}</button></label>`;
  const cart = [...L.to_buy.filter((i) => i.checked).map(item), ...ex.filter((e) => e.checked).map(xitem)];
  return { bar: `${p.meals.length || ex.length ? `<section class="panel stack shopbar">
      <div class="row" style="justify-content:space-between"><strong>${got} of ${plural(n, 'item')} in the cart</strong>${p.meals.length ? `<span class="row" style="gap:8px"><span class="small">Servings</span>${seg('Servings', [[2, '2'], [4, '4']], p.servings)}</span>` : ''}</div>
      <div class="bar" aria-hidden="true"><i style="width:${n ? Math.round(100 * got / n) : 0}%"></i></div>
      <div class="row"><button type="button" class="btn sm ${got ? '' : 'primary'}" id="share">Share list</button><button type="button" class="btn sm ${got ? 'primary' : ''}" id="shopped">Done shopping</button></div></section>` : ''}`, panel: `<section class="panel stack">
      ${later.length && Object.keys(aisles).length ? '<h2 class="trip" style="font-size:18px">Buy now</h2>' : ''}
      ${Object.entries(aisles).map(([a, its]) => `<div><h3 class="aisle">${esc(a)}</h3>${its.map(item).join('')}</div>`).join('') || (p.meals.length && !later.length ? '<p class="small muted" style="margin:0">Everything for these meals is in the cart.</p>' : '')}
      ${later.length ? `<div class="later"><p class="small muted" style="margin:8px 0 0">These spoil fast, so they're on a later trip. Or buy them now and freeze.</p>
        ${[...new Set(later.map((i) => i.windows[0].from))].map((d) => `<h3 class="aisle trip">Buy ${esc(dayLabel(d))} or later <span class="qmark" tabindex="0" role="img" aria-label="Why later: these spoil before the meal they're for if bought today" title="Why later? These spoil before the meal they're for if you buy them today. Buy on this day or after, or buy now and freeze.">?</span></h3>${later.filter((i) => i.windows[0].from === d).map((i) => `<label class="li"><input type="checkbox" data-chk="${esc(i.item)}"><span class="nm">${esc(i.item)}<span class="sub2">${i.buy ? `buy ${esc(i.buy)} · ` : ''}keeps about ${plural(i.shelf_days, 'day')} · for ${esc(i.windows[0].meal_days.map(shortDay).join(' and '))}</span></span></label>`).join('')}`).join('')}</div>` : ''}
      <div><h3 class="aisle">Extras</h3>${ex.filter((e) => !e.checked).map(xitem).join('')}
        <form id="exf" class="row" style="margin-top:8px"><label class="vh" for="exi">Add an item</label><input id="exi" class="text" style="flex:1 1 140px;width:auto;min-height:42px" placeholder="Paper towels, milk...">
          <label class="small row" style="gap:6px"><input type="checkbox" id="exa"> every week</label><button class="btn sm">Add</button></form></div>
      ${cart.length ? `<details class="cart" ${S.cartOpen ? 'open' : ''}><summary><strong>In the cart (${cart.length})</strong> <span class="small muted">tap to ${S.cartOpen ? 'hide' : 'show'}</span></summary>${cart.join('')}</details>` : ''}
      ${L.already_have.length ? `<p class="small muted" style="margin:4px 0 0">Already have, left off: ${esc(L.already_have.join(', '))}</p>` : ''}
      ${(L.skipped || []).length ? `<p class="small muted" style="margin:0">Left off because you always skip: ${esc(L.skipped.join(', '))}</p>` : ''}
      ${(L.stocks_pantry || []).length ? `<p class="small muted" style="margin:0">Will restock the pantry: ${esc(L.stocks_pantry.join(', '))}</p>` : ''}
    </section>` };
}
function bindList(p, wk, again) {
  const L = p.list;
  const sg = app.querySelector('.shopbar .seg');
  if (sg) sg.onclick = async (e) => { const b = e.target.closest('button'); if (b) { const allp = await api('plan'); await api('plan', { ids: allp.meals.map((m) => m.id), servings: +b.dataset.v }); again(); } };
  if ($('#share')) $('#share').onclick = async () => { const txt = listText(p);
    try { if (navigator.share) await navigator.share({ title: 'Shopping list', text: txt }); else { await navigator.clipboard.writeText(txt); toast('List copied'); } } catch (e) { /* cancelled */ } };
  if ($('#shopped')) $('#shopped').onclick = async () => {
    const k = L.to_buy.filter((i) => i.checked).length, m = k || L.to_buy.length;
    if (!k && !confirmBox(`Nothing is ticked. Move all ${plural(m, 'item')} on the list into the pantry?`)) return;
    await undoable(`${plural(m, 'item')} moved to the pantry`, () => api('plan', { shopped: true, week: wk })); again(); };
  const cd = app.querySelector('details.cart'); if (cd) cd.ontoggle = () => { S.cartOpen = cd.open; };
  app.querySelectorAll('[data-chk]').forEach((c) => c.onchange = async () => { await api('plan', { check: `${wk}|${c.dataset.chk}`, on: c.checked }); again(); });
  app.querySelectorAll('[data-xchk]').forEach((c) => c.onchange = async () => { await api('plan', { extra_check: c.dataset.xchk, on: c.checked }); again(); });
  app.querySelectorAll('[data-xrm]').forEach((b) => b.onclick = async (e) => { e.preventDefault(); await undoable(`Removed ${b.dataset.xrm}`, () => api('plan', { extra_remove: b.dataset.xrm })); again(); });
  $('#exf').onsubmit = async (e) => { e.preventDefault(); const v = $('#exi').value.trim(); if (!v) return; const m = v.match(/^(.*?)\s*(?:\((.*)\))?$/); await api('plan', { extra: m[1], amount: m[2] || '', always: $('#exa').checked }); await again(); $('#exi')?.focus(); };
}
async function listPage() {
  await refreshPlan();
  setWeek(S.planWeek || curWeek());
  const wk = S.planWeek, wn = weekName(wk);
  const p = await api('plan?week=' + wk);
  const P = listParts(p, wk, wn);
  app.innerHTML = `${weekBar()}
  <div class="listwrap">
    <div class="stack" style="gap:6px"><h1>Shopping list</h1><p class="muted" style="margin:0">For ${esc(wn)}: ${plural(p.meals.length, 'meal')}. Ticks are shared, so two people can shop from one list.</p></div>
    ${P.bar}
    ${headsUp(p)}
    ${!p.meals.length ? `<p class="empty">No meals planned for ${esc(wn)}, so there's nothing to buy for them. <a href="#/plan">Plan some meals</a>.</p>` : ''}
    ${P.panel}
  </div>`;
  bindWeek(() => listPage());
  bindList(p, wk, listPage);
}

// ---------- ingredients ----------
async function ingredientsPage() {
  const [ings, bl] = await Promise.all([api('ingredients'), api('blends')]);
  const seen = new Set();
  const blends = bl.filter((b) => (b.components || []).length && !seen.has(b.name) && seen.add(b.name));
  app.innerHTML = `
  <h1>Ingredients</h1>
  <p class="muted" style="max-width:66ch">Every ingredient across your cards, most shared first. The top of this list is what is worth buying in bulk.</p>
  <div class="row" style="margin:12px 0 18px"><input id="f" class="text" style="max-width:360px" type="search" placeholder="Filter ingredients"></div>
  <table class="itab"><thead><tr><th>Ingredient</th><th>Recipes</th><th class="r">Used in</th></tr></thead><tbody>
  ${ings.map((i) => `<tr data-n="${esc(i.item)}"><td class="n">${i.have ? '<span class="dot on" style="display:inline-block;margin-right:6px"></span>' : ''}${esc(i.item)}<div class="small muted" style="font-weight:400">${esc(i.aisle)}</div></td><td>${i.recipes.length}</td>
  <td class="r small">${i.recipes.slice(0, 8).map((r) => `<a href="#/r/${r.id}">${esc(r.title)}</a>`).join(', ')}${i.recipes.length > 8 ? ` +${i.recipes.length - 8}` : ''}</td></tr>`).join('')}
  </tbody></table>
  <h2 style="margin:36px 0 6px">Spice blends</h2>
  <p class="muted" style="margin:0 0 14px;max-width:66ch">The meal kits ship these premixed. Cards list the components; ratios are AIpron's suggested home mix.</p>
  <div class="pgrid">${blends.map((b) => `<section class="panel stack" style="padding:18px"><h3 style="font-size:18px">${esc(b.name)}</h3>
    ${b.ratio ? `<ul style="margin:0;padding-left:18px">${b.ratio.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p style="margin:0">${esc(b.components.join(', '))}</p>`}
    ${b.recipe ? `<p class="small muted" style="margin:0">From <a href="#/r/${b.recipe_id}">${esc(b.recipe)}</a></p>` : ''}${b.tip ? `<p class="small muted" style="margin:0">${esc(b.tip)}</p>` : ''}</section>`).join('')}</div>`;
  $('#f').oninput = (e) => { const v = e.target.value.toLowerCase(); app.querySelectorAll('tr[data-n]').forEach((t) => (t.hidden = !t.dataset.n.includes(v))); };
}

// ---------- ask ----------
const CHAT = JSON.parse(sessionStorage.getItem('chat') || '[]');
function md(t) {
  let h = esc(t);
  h = h.replace(/\[([^\]]+)\]\((#\/r\/\d+)\)/g, '<a href="$2">$1</a>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  const lines = h.split('\n'); let out = '', inList = false;
  for (const l of lines) {
    const m = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (m) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${m[1]}</li>`; continue; }
    if (inList) { out += '</ul>'; inList = false; }
    if (l.trim()) out += `<p>${l.replace(/^#+\s*/, '')}</p>`;
  }
  return out + (inList ? '</ul>' : '');
}
async function askPage(pre) {
  const st = await api('ask/status').catch(() => ({ ok: false }));
  const chips = ['If we buy this week\'s list, what else can we make?', 'What can we make tonight in 30 minutes?', 'We have ground pork and bok choy to use up. Ideas?', 'Plan 4 dinners under 45 minutes that share ingredients', 'Which one extra item would unlock the most recipes?'];
  app.innerHTML = `
  <div class="askwrap">
    <div><h1>Ask AIpron</h1>
    ${st.ok ? (localStorage.getItem('askIntro') === 'hidden' ? '' : `<section class="callout" role="note"><div><strong>Ask connects AIpron to your own AI model${st.model ? ` (${esc(st.model)})` : ''}.</strong>
        <p style="margin:4px 0 0">It reads your recipes, pantry and meal plan before it answers, so you can ask things like "what can we make tonight?" or "how do I make this sauce?". It can add meals to the plan or update the pantry when you ask it to. It only searches the web if you say yes.</p>
        <p class="small" style="margin:6px 0 0"><a href="#/help/ask">How Ask works</a> · <a href="#/settings">Change the model</a></p></div>
        <button type="button" class="x" id="askintro-x" aria-label="Dismiss">${X}</button></section>`)
      : `<section class="callout warn" role="alert"><div><strong>${st.reason === 'not configured' ? 'Ask isn\'t set up yet.' : 'Ask can\'t reach its model server right now.'}</strong>
        <p style="margin:4px 0 0">${st.reason === 'not configured' ? 'Point it at an AI model server in Settings, such as oMLX, LM Studio, Ollama, or the Claude API.' : `The server didn't answer${st.reason ? ` (${esc(st.reason.slice(0, 140))})` : ''}. Check that the model server is running, or change it in Settings.`}</p>
        <p class="small" style="margin:6px 0 0"><a href="#/settings">Open Settings</a> · <a href="#/help/ask-setup">Setup help</a></p></div></section>`}</div>
    <div id="log" class="log" aria-live="polite">${CHAT.map((m) => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.content) : md(m.content)}</div>`).join('')}</div>
    ${st.ok || st.reason !== 'not configured' ? `<div class="row" id="chips">${chips.map((c) => `<button type="button" class="chip add" data-ask="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <form id="askf" class="askbar"><label for="askq" class="vh">Your question</label>
      <textarea id="askq" rows="2" placeholder="Ask about recipes, the pantry or this week's list"></textarea>
      <div class="row"><button class="btn primary">Ask</button>${CHAT.length ? '<button type="button" class="btn" id="newchat">New chat</button>' : ''}</div></form>`
    : '<p class="row"><a class="btn primary" href="#/settings">Set up Ask</a><a class="btn" href="#/help/ask-setup">How to set it up</a></p>'}
  </div>`;
  const log = $('#log'), q = $('#askq');
  const send = async (text) => {
    if (!text.trim()) return;
    CHAT.push({ role: 'user', content: text.trim() });
    log.insertAdjacentHTML('beforeend', `<div class="msg user">${esc(text)}</div><div class="msg assistant pending">Thinking<span class="dots">...</span></div>`);
    q.value = ''; log.lastElementChild.scrollIntoView({ block: 'nearest' });
    try {
      const pend = log.querySelector('.pending:last-child'), t0 = Date.now();
      const tick = setInterval(() => { const n = Math.round((Date.now() - t0) / 1000); if (pend && n >= 15) pend.innerHTML = `Still working (${n} s). Local models can take a minute.`; }, 1000);
      const r = await api('ask', { messages: CHAT }).finally(() => clearInterval(tick));
      const a = r.error ? r.error : r.answer || '(no answer)';
      if (!r.error) CHAT.push({ role: 'assistant', content: a }); else CHAT.pop();
      const quick = [];
      if (/search the web\?/i.test(a)) quick.push('Yes, search the web');
      if (/save (this|it)[^?]*\?/i.test(a)) quick.push('Yes, save it to AIpron');
      log.lastElementChild.outerHTML = `<div class="msg assistant">${md(a)}${r.tools_used && r.tools_used.length ? `<div class="small muted">Looked up: ${esc([...new Set(r.tools_used.map((t) => t.replace(/_/g, ' ')))].join(', '))}</div>` : ''}${quick.length ? `<div class="row" style="margin-top:8px">${quick.map((q) => `<button type="button" class="btn sm" data-quickask="${esc(q)}">${esc(q)}</button>`).join('')}</div>` : ''}</div>`;
      log.querySelectorAll('[data-quickask]').forEach((b) => b.onclick = () => { b.parentElement.remove(); send(b.dataset.quickask); });
      sessionStorage.setItem('chat', JSON.stringify(CHAT));
      refreshPlan();
    } catch (e) { log.lastElementChild.outerHTML = `<div class="msg assistant">Something went wrong (${esc(e.message)}).</div>`; CHAT.pop(); }
  };
  if ($('#askintro-x')) $('#askintro-x').onclick = () => { localStorage.setItem('askIntro', 'hidden'); $('#askintro-x').closest('.callout').remove(); };
  if (!q) return;
  $('#askf').onsubmit = (e) => { e.preventDefault(); send(q.value); };
  q.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(q.value); } };
  $('#chips').onclick = (e) => { const b = e.target.closest('[data-ask]'); if (b) send(b.dataset.ask); };
  if ($('#newchat')) $('#newchat').onclick = () => { CHAT.length = 0; sessionStorage.removeItem('chat'); askPage(); };
  if (pre) send(pre); else q.focus();
}

// ---------- cooked dialog ----------
const confirmBox = (m) => window.confirm(m);
function cookedDialog(id, title, after) {
  const d = document.createElement('dialog');
  d.className = 'dlg';
  d.innerHTML = `<form method="dialog" class="stack">
    <h2>We cooked ${esc(title)}</h2>
    <fieldset class="stack" style="border:0;padding:0;margin:0"><legend class="small muted" style="margin-bottom:6px">How was it?</legend>
      <div class="seg" role="radiogroup" aria-label="Rating">
        <label><input type="radio" name="r" value="1"> Loved it</label><label><input type="radio" name="r" value="0" checked> Fine</label><label><input type="radio" name="r" value="-1"> Skip next time</label></div></fieldset>
    ${(() => { const ppl = ((S.cfg && S.cfg.people) || '').split(',').map((n) => n.trim()).filter(Boolean); return ppl.length ? `<label class="small">Who's rating <select name="who" class="text sel"><option>Everyone</option>${ppl.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>` : '<input type="hidden" name="who" value=""><p class="small muted" style="margin:0">To rate meals per person, add names in <a href="#/settings">Settings</a>.</p>'; })()}
    <label class="small stack" style="gap:4px">Note (optional)<input name="note" class="text" placeholder="More garlic next time"></label>
    <label class="small row" style="gap:8px;align-items:flex-start"><input type="checkbox" name="deduct" checked style="margin-top:3px"><span>Take what it used out of the pantry<br><span class="muted">Untick if you used things that aren't in AIpron's pantry.</span></span></label>
    <div class="row"><button class="btn primary" value="ok">Save</button><button class="btn" value="cancel">Cancel</button></div></form>`;
  document.body.appendChild(d);
  d.addEventListener('close', async () => {
    if (d.returnValue === 'ok') {
      const f = d.querySelector('form');
      const r = await api('cooked', { recipe_id: id, rating: +f.r.value, who: f.who.value, note: f.note.value, date: today(), deduct: f.deduct.checked });
      const ch = r.pantry_changes || [];
      toast(ch.length ? `Logged. Pantry: ${ch.map((x) => x.left ? `${x.item} ${x.left} left` : `${x.item} used up`).join(', ')}` : 'Logged. Nothing in the pantry to deduct', ch.length ? { href: '#/pantry', label: 'Pantry' } : null);
      await refreshPlan();
      if (after) after();
    }
    d.remove();
  });
  d.showModal();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cooked]');
  if (b) { e.preventDefault(); cookedDialog(+b.dataset.cooked, b.dataset.title, () => route()); }
});

// ---------- cook mode ----------
let wake = null;
async function cookMode(id) {
  const r = await api(`recipe/${id}?servings=${S.servings}`);
  const tp = $('#tpill'); if (tp) tp.href = `#/cook/${id}`;
  let i = 0;
  const steps = r.steps.length ? r.steps : [{ n: 1, title: 'Follow the original card', lines: ['Steps were not captured for this card.'] }];
  try { wake = await navigator.wakeLock?.request('screen'); } catch (e) { wake = null; }
  const timers = (txt) => { const out = []; const re = /(\d+)\s*(?:to|-|–)?\s*(\d+)?\s*(minutes?|mins?|hours?)/gi; let m; while ((m = re.exec(txt))) { const v = +(m[2] || m[1]) * (/h/i.test(m[3]) ? 60 : 1); if (v > 0 && v <= 240 && !out.includes(v)) out.push(v); } return out; };
  const draw = () => {
    const s = steps[i];
    const txt = (s.lines || []).join(' ');
    app.innerHTML = `<section class="cook">
      <div class="cookhead"><a href="#/r/${r.id}" class="btn sm">Exit cook mode</a><span class="small muted">Step ${i + 1} of ${steps.length} · screen stays on</span></div>
      <p class="small muted" style="margin:0">${esc(r.title)}</p>
      <div class="cookbody">${s.img ? `<img src="${s.img}" alt="Step ${s.n} photo" class="cookimg">` : ''}
        <div class="stack cooktext"><h1>${s.n}. ${esc(s.title || '')}</h1>
        <ul class="cooklines">${(s.lines || []).map((l) => `<li><label><input type="checkbox"><span>${esc(showTemps(l))}</span></label></li>`).join('')}</ul>
        <div class="row">${timers(txt).map((m) => `<button type="button" class="btn" data-timer="${m}">Start ${m} min timer</button>`).join('')}</div></div></div>
      <div id="tmrs" class="row"></div>
      <details class="panel"><summary><strong>Ingredients</strong> (${r.servings_selected} servings)</summary><ul class="small" style="columns:2;margin:10px 0 0">${r.ingredients.filter((x) => (x.group || 'main') === 'main').map((x) => `<li>${esc(showQty(x))} ${esc(x.name)}</li>`).join('')}</ul></details>
      <div class="cooknav"><button type="button" class="btn" id="prev" ${i ? '' : 'disabled'}>Back</button>
        ${i < steps.length - 1 ? '<button type="button" class="btn primary" id="next">Next step</button>' : `<button type="button" class="btn primary" data-cooked="${r.id}" data-title="${esc(r.title)}">We cooked it</button>`}</div>
    </section>`;
    $('#prev').onclick = () => go(-1);
    if ($('#next')) $('#next').onclick = () => go(1);
    app.querySelectorAll('[data-timer]').forEach((b) => b.onclick = () => startTimer(+b.dataset.timer, `${s.title || 'Step ' + s.n}`));
    drawTimers();
  };
  const go = (d) => { const n = i + d; if (n < 0 || n >= steps.length) return; i = n; draw(); window.scrollTo(0, 0); };
  cookMode.key = (e) => { if (!location.hash.startsWith('#/cook') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return; if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
  let sx = null;
  cookMode.ts = (e) => { sx = location.hash.startsWith('#/cook') ? [e.touches[0].clientX, e.touches[0].clientY] : null; };
  cookMode.te = (e) => { if (!sx) return; const dx = e.changedTouches[0].clientX - sx[0], dy = e.changedTouches[0].clientY - sx[1]; sx = null; if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? 1 : -1); };
  draw();
}
document.addEventListener('keydown', (e) => cookMode.key && cookMode.key(e));
document.addEventListener('touchstart', (e) => cookMode.ts && cookMode.ts(e), { passive: true });
document.addEventListener('touchend', (e) => cookMode.te && cookMode.te(e), { passive: true });
const TIMERS = [];
function startTimer(m, label) { TIMERS.push({ end: Date.now() + m * 60000, label, done: false }); drawTimers(); if (!startTimer.h) startTimer.h = setInterval(drawTimers, 1000); }
function beep() { try { const a = new (window.AudioContext || window.webkitAudioContext)(); [0, .35, .7].forEach((t) => { const o = a.createOscillator(); o.frequency.value = 880; o.connect(a.destination); o.start(a.currentTime + t); o.stop(a.currentTime + t + .2); }); } catch (e) {} navigator.vibrate?.([300, 150, 300]); }
function drawTimers() {
  const el = $('#tmrs');
  TIMERS.forEach((t) => { if (!t.done && Date.now() >= t.end) { t.done = true; beep(); toast(`Timer done: ${t.label}`); } });
  // A small pill on every other page so a running timer is never out of sight.
  const pill = $('#tpill'); const live = TIMERS.filter((t) => !t.done || Date.now() - t.end < 60000);
  if (pill) { const t = live.sort((a, b) => a.end - b.end)[0]; pill.hidden = !t || !!el;
    if (t) { const ms = Math.max(0, t.end - Date.now()); pill.textContent = t.done ? `Timer done: ${t.label}` : `${t.label}: ${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`; pill.classList.toggle('done', t.done); } }
  if (!el) return;
  el.innerHTML = TIMERS.map((t, k) => { const ms = Math.max(0, t.end - Date.now()); const mm = Math.floor(ms / 60000), ss = Math.floor(ms / 1000) % 60;
    return `<span class="timer ${t.done ? 'done' : ''}">${esc(t.label)}: ${t.done ? 'done' : `${mm}:${String(ss).padStart(2, '0')}`} <button type="button" class="x" style="min-width:32px;min-height:32px" data-tx="${k}" aria-label="Dismiss timer">${X}</button></span>`; }).join('');
  el.querySelectorAll('[data-tx]').forEach((b) => b.onclick = () => { TIMERS.splice(+b.dataset.tx, 1); drawTimers(); });
}
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/cook') && wake) { wake.release?.(); wake = null; } });

// ---------- add recipe ----------
async function addPage() {
  const kind = S.addKind || 'meal';
  const fileBtn = (id, accept, label, name) => `<label class="btn sm filepick"><input type="file" ${id ? `id="${id}"` : ''} ${name ? `name="${name}"` : ''} accept="${accept}" class="vh"><span>${label}</span></label>`;
  app.innerHTML = `<div class="askwrap" style="max-width:900px">
    <div><h1>Add recipes</h1><p class="muted" style="margin:6px 0 0">Type or paste a meal, a sauce or a spice blend, or import your Paprika collection.</p></div>
    <form class="panel stack" id="af"><div class="row" style="justify-content:space-between"><h2>Type or paste</h2>${seg('What are you adding', [['meal', 'A meal'], ['basic', 'A sauce or blend']], kind)}</div>
      ${kind === 'basic' ? '<p class="small muted" style="margin:0">Sauces, dressings, glazes and spice blends go in the Sauces &amp; blends library. Meals that use one link to it, and you can make it from there.</p>' : ''}
      <div class="row"><label class="stack grow" style="gap:4px"><span class="small">${kind === 'basic' ? 'Name' : 'Title'}</span><input name="title" class="text" required placeholder="${kind === 'basic' ? 'Smoky taco seasoning' : ''}"></label>
        ${kind === 'basic' ? `<label class="stack" style="gap:4px"><span class="small">Kind</span><select name="bkind" class="text sel">${[['sauce', 'Sauce'], ['blend', 'Spice blend'], ['dressing', 'Dressing'], ['glaze', 'Glaze'], ['mayo', 'Flavored mayo'], ['butter', 'Compound butter'], ['pickle', 'Pickle'], ['other', 'Other']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`
          : '<label class="stack grow" style="gap:4px"><span class="small">Subtitle (optional)</span><input name="subtitle" class="text" placeholder="with Rice &amp; Snow Peas"></label>'}</div>
      ${kind === 'basic' ? `<div class="row"><label class="stack grow" style="gap:4px"><span class="small">Makes (optional)</span><input name="makes" class="text" placeholder="about ⅓ cup, enough for 2 servings"></label>
        <label class="stack grow" style="gap:4px"><span class="small">Used in (optional, meal names separated by commas)</span><input name="used_in" class="text" list="mealnames" placeholder="Spicy Pork Tacos"></label></div><datalist id="mealnames"></datalist>`
      : `<div class="row"><label class="stack" style="gap:4px"><span class="small">Serves</span><input name="servings" type="number" min="1" value="2" class="text" style="width:100px"></label>
        <label class="stack" style="gap:4px"><span class="small">Total minutes</span><input name="time" type="number" min="0" class="text" style="width:120px"></label>
        <label class="stack grow" style="gap:4px"><span class="small">Tags (comma separated)</span><input name="tags" class="text" placeholder="chicken, mexican"></label></div>`}
      <label class="stack" style="gap:4px"><span class="small">Ingredients, one per line</span><textarea name="ingredients" rows="8" class="text ta" placeholder="${kind === 'basic' ? '1 Tbsp smoked paprika&#10;1 tsp garlic powder&#10;½ tsp ground cumin' : '1 1/2 cups long grain white rice&#10;2 cloves garlic, minced&#10;1 lb ground pork'}"></textarea></label>
      <label class="stack" style="gap:4px"><span class="small">${kind === 'basic' ? 'How to make it, one paragraph per step' : 'Steps, one paragraph per step'}</span><textarea name="steps" rows="${kind === 'basic' ? 4 : 8}" class="text ta"></textarea></label>
      ${kind === 'basic' ? '<label class="stack" style="gap:4px"><span class="small">Note (optional)</span><input name="notes" class="text" placeholder="Keeps 2 weeks in a jar"></label>' : `<div class="stack" style="gap:4px"><span class="small">Photo (optional)</span><div class="row">${fileBtn('', 'image/*', 'Choose a photo', 'photo')}<span class="small muted" id="phn">No photo chosen</span></div></div>`}
      <div id="prev" class="small"></div>
      <div class="row"><button type="button" class="btn" id="pv">Check ingredients</button><button class="btn primary">${kind === 'basic' ? 'Save to Sauces & blends' : 'Save recipe'}</button></div></form>
    <section class="panel stack"><h2>Import from Paprika</h2>
      <p class="small muted" style="margin:0">In Paprika: select recipes, then File → Export → Paprika Recipe Format. Choose the <code>.paprikarecipes</code> file here. Photos come across; recipes already in AIpron are skipped.</p>
      <div class="row">${fileBtn('pf', '.paprikarecipes,.paprikarecipe', 'Choose a Paprika file')}<span class="small muted" id="pfn">No file chosen</span><button type="button" class="btn primary" id="pgo">Import</button></div><div id="pres" class="small"></div></section></div>`;
  const f = $('#af');
  app.querySelector('#af .seg').onclick = (e) => { const b = e.target.closest('button'); if (b && b.dataset.v !== kind) { S.addKind = b.dataset.v; addPage(); } };
  if (kind === 'basic') api('recipes?max=0').then((rs) => { $('#mealnames').innerHTML = rs.map((r) => `<option value="${esc(r.title)}">`).join(''); });
  if (f.photo) f.photo.onchange = () => { $('#phn').textContent = f.photo.files[0] ? f.photo.files[0].name : 'No photo chosen'; };
  $('#pf').onchange = () => { $('#pfn').textContent = $('#pf').files[0] ? $('#pf').files[0].name : 'No file chosen'; };
  const body = () => kind === 'basic'
    ? { kind: 'basic', title: f.title.value, basic_kind: f.bkind.value, makes: f.makes.value, used_in: f.used_in.value, ingredients: f.ingredients.value, steps: f.steps.value, notes: f.notes.value }
    : { title: f.title.value, subtitle: f.subtitle.value, servings: +f.servings.value || 2, time_max: +f.time.value || null, tags: f.tags.value, ingredients: f.ingredients.value, steps: f.steps.value };
  $('#pv').onclick = async () => { const r = await api('add', Object.assign(body(), { preview: 1, servings: kind === 'basic' ? 2 : +f.servings.value || 2 }));
    $('#prev').innerHTML = `<table class="itab"><thead><tr><th>Line</th><th>Matched to</th><th>${kind === 'basic' ? 'Amount' : 'Per 2 servings'}</th></tr></thead><tbody>${r.ingredients.map((i) => `<tr><td>${esc(i.raw)}</td><td class="n">${esc(i.canonical)}</td><td>${esc(fmtq(i.qty_2))} ${esc(i.unit)}</td></tr>`).join('')}</tbody></table><p class="small muted">${plural(r.steps.length, 'step')} found.</p>`; };
  f.onsubmit = async (e) => { e.preventDefault(); const b = body(); const file = f.photo && f.photo.files[0];
    if (file) b.photo = await new Promise((res) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.readAsDataURL(file); });
    const r = await api('add', b); if (r.id) { toast(kind === 'basic' ? 'Saved to Sauces & blends' : 'Recipe saved'); location.hash = `#/r/${r.id}`; } else toast(r.error || 'Could not save'); };
  $('#pgo').onclick = async () => { const file = $('#pf').files[0]; if (!file) return toast('Choose a Paprika export first');
    $('#pres').textContent = 'Importing...';
    const res = await fetch('/api/import/paprika', { method: 'POST', body: file }); const r = await res.json();
    $('#pres').innerHTML = `Added ${r.added.length}${r.added.length ? `: ${esc(r.added.slice(0, 20).join(', '))}${r.added.length > 20 ? '...' : ''}` : ''}. ${r.skipped_existing.length ? `Skipped ${r.skipped_existing.length} already here.` : ''}`; };
}
const fmtq = (q) => q == null ? '' : String(Math.round(q * 100) / 100);

// ---------- calendar ----------
const monday = (d) => { const x = new Date(d); const k = (x.getDay() + 6) % 7; x.setDate(x.getDate() - k); x.setHours(12, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const shortDay = (s) => new Date(s + 'T12:00').toLocaleDateString([], { weekday: 'short' });
async function calendarPage() {
  const c = await api('calendar');
  const p = c.plan;
  setWeek(S.planWeek || curWeek());
  const start = new Date(S.planWeek + 'T12:00');
  const nW = S.calWeeks || 1;
  const days = [...Array(7 * nW)].map((_, i) => iso(addDays(start, i)));
  const wks = [...Array(nW)].map((_, i) => days[i * 7]);
  const t = today();
  const byDay = {}; p.meals.forEach((m) => { if (m.day) (byDay[m.day] = byDay[m.day] || []).push(m); });
  const unsched = p.meals.filter((m) => !m.day && wks.includes(m.wk));
  const past = p.meals.filter((m) => m.day && m.day < t);
  const shop = {};
  p.list.to_buy.forEach((i) => (i.windows || []).forEach((w) => { if (w.later) (shop[w.from] = shop[w.from] || []).push(i.item); }));
  const chip = (m) => `<div class="mchip" data-drag="${m.id}" tabindex="0" role="button" aria-label="${esc(m.title)}. Drag to a day, or press to select then choose a day">
      ${m.hero ? `<img src="${m.hero}" alt="">` : ''}<span class="mt"><span class="mtt">${esc(m.title)}</span><span class="small muted">${mins(m)}</span>${(m.spoil || []).length ? `<span class="spoil small" title="This is about what's already in your fridge, not what you'll buy">Your ${esc(m.spoil.map((x) => x.item).join(', '))}: off by ${esc(shortDay(m.spoil[0].use_by))}</span>` : ''}</span>
      <span class="mbt"><a class="x sm" href="#/r/${m.id}" aria-label="Open ${esc(m.title)}" draggable="false"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg></a>
      ${m.day ? `<button type="button" class="x sm" data-unday="${m.id}" aria-label="Unschedule ${esc(m.title)}">${X}</button>` : ''}</span></div>`;
  app.innerHTML = `
  <div class="row" style="justify-content:space-between;align-items:end;margin-bottom:16px">
    <div><h1>Calendar</h1><p class="muted" style="margin:6px 0 0">Drag meals onto days. On a phone, tap a meal, then tap a day.</p></div>
    <div class="row">${seg('Weeks shown', [[1, '1 week'], [2, '2 weeks']], nW)}
      ${p.meals.length > 1 ? '<button type="button" class="btn sm" id="arrange2">Arrange for freshness</button>' : ''}</div>
  </div>
  ${past.length ? `<section class="panel stack wrapup" style="margin-bottom:18px">
    <div><h2 style="font-size:20px">Wrap up past days</h2><p class="small muted" style="margin:4px 0 0">These were planned for days that have passed. Logging them as cooked takes what they used out of the pantry.</p></div>
    ${past.map((m) => `<div class="row wrow"><strong style="flex:1 1 200px">${esc(m.title)} <span class="small muted" style="font-weight:400">${dayLabel(m.day)}</span></strong>
      <button type="button" class="btn sm primary" data-wc="${m.id}">We cooked it</button><button type="button" class="btn sm" data-wd="${m.id}">Didn't cook</button><button type="button" class="btn sm" data-wm="${m.id}">Unschedule</button></div>`).join('')}
    ${past.length > 1 ? '<div class="row"><button type="button" class="btn sm" id="wall">All cooked</button><button type="button" class="btn sm" id="wnone">None cooked</button></div>' : ''}
  </section>` : ''}
  ${weekBar(nW)}
  <div class="calwrap">
    <div class="cal" role="list">${days.map((d) => `<section class="cday ${d === t ? 'today' : ''} ${d < t ? 'pastd' : ''}" data-drop="${d}" role="listitem" aria-label="${dayLabel(d)}">
      <header><span class="dn">${shortDay(d)}</span><span class="dd">${new Date(d + 'T12:00').getDate()}</span>${d === t ? '<span class="tag">Today</span>' : ''}</header>
      ${(shop[d] || []).length ? `<div class="shopnote small"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true" style="vertical-align:-2px"><path d="M3 4h2l2.4 11h11L21 7H6.2"/><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/></svg> Buy: ${esc(shop[d].join(', '))}</div>` : ''}
      ${(byDay[d] || []).map(chip).join('')}
      <div class="dropzone small muted">Drop here</div></section>`).join('')}</div>
    <aside class="side calside">
      <section class="panel stack ${!unsched.length && p.meals.length ? 'allset' : ''}" data-drop="">
        ${unsched.length || !p.meals.length ? `<h2 style="font-size:20px">Unscheduled</h2>
        ${unsched.map(chip).join('') || '<p class="small muted" style="margin:0">No meals planned yet. <a href="#/plan">Add some</a>.</p>'}`
        : `<h2 style="font-size:20px"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true" style="vertical-align:-3px;margin-right:6px"><path d="M5 12l5 5L20 7"/></svg>All set</h2>
        <p class="small" style="margin:0">Nice one: every meal you picked has a day. Drag a meal back here to unschedule it.</p>`}
        <a class="small" href="#/list">Shopping list for ${esc(weekName(S.planWeek))} →</a>
      </section>
      <section class="panel stack"><h2 style="font-size:20px">Shopping trips <a class="qmark" href="#/help/fresh" aria-label="Help: shopping trips" style="text-decoration:none">?</a></h2>
        <p class="small muted" style="margin:0">Some things are on a later trip so they're still fresh on the day you cook them. Hover or tap an item to see why.</p>
        ${(() => { const trips = {}; p.list.to_buy.forEach((i) => { const ws = (i.windows || []).filter((w) => w.later); if (ws.length) ws.forEach((w) => (trips[w.from] = trips[w.from] || []).push(i.item)); else (trips[t] = trips[t] || []).push(i.item); if (i.split) i.windows.slice(1).forEach((w) => { if (!w.later) return; }); });
          const info = {}; p.list.to_buy.forEach((i) => { info[i.item] = i; });
          const why = (n, d) => { const i = info[n]; if (!i || !i.shelf_days) return `${n} keeps well, so buy it with everything else.`; if (d === t) return `${n} keeps about ${i.shelf_days} days, which covers its meals this week.`; return `${n} keeps about ${i.shelf_days} day${i.shelf_days > 1 ? 's' : ''} in the fridge. Buying it ${dayLabel(d)} or later means it's still fresh for ${(i.windows[0].meal_days || []).map(shortDay).join(' and ')}.`; };
          const ks = Object.keys(trips).sort(); return ks.length ? ks.map((d) => `<div><strong class="small">${d === t ? 'Now' : esc(dayLabel(d))}</strong><p class="small muted" style="margin:2px 0 0">${(d === t ? trips[d].slice(0, 6) : trips[d]).map((n) => `<span class="tip" tabindex="0" title="${esc(why(n, d))}">${esc(n)}</span>`).join(', ')}${d === t && trips[d].length > 6 ? ` and ${trips[d].length - 6} more` : ''}</p>${d !== t ? `<p class="small" style="margin:2px 0 0">${esc(why(trips[d][0], d))}</p>` : ''}</div>`).join('') : '<p class="small muted" style="margin:0">Nothing to buy for these meals.</p>'; })()}
        <a class="small" href="#/list">Full shopping list →</a></section>
      <section class="panel stack"><h2 style="font-size:20px">Calendar sync</h2>
        <p class="small" style="margin:0">Apple Calendar: ${c.last_sync ? `last checked ${esc(ago(c.last_sync))}` : 'not subscribed yet'}.<br>Google Calendar: ${c.gcal.configured ? (c.gcal.last_push ? `last push ${esc(ago(c.gcal.last_push))}` : 'set up, not pushed yet') : 'not set up'}.</p>
        <a class="small" href="#/settings">Calendar settings →</a></section>
    </aside>
  </div>`;
  bindWeek(() => calendarPage());
  app.querySelector('.seg').onclick = (e) => { const b = e.target.closest('button'); if (b) { S.calWeeks = +b.dataset.v; calendarPage(); } };
  if ($('#arrange2')) $('#arrange2').onclick = async () => { await undoable('Most perishable meals first', () => api('plan', { arrange: S.planWeek > t ? S.planWeek : t })); calendarPage(); };
  const setDay = async (id, day) => { const m = p.meals.find((x) => x.id === id); const was = m && m.day;
    if (day) { await api('plan', { day_for: id, day }); toast(`Moved to ${dayLabel(day)}`); } else await undoable(was ? `Took it off ${dayLabel(was)}` : 'No day yet', () => api('plan', { day_for: id, day: null, week: S.planWeek }));
    calendarPage(); };
  app.querySelectorAll('[data-unday]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); setDay(+b.dataset.unday, null); });
  const wrap = async (w, msg) => { await undoable(msg, () => api('calendar', { wrap: w })); await refreshPlan(); calendarPage(); };
  app.querySelectorAll('[data-wc]').forEach((b) => b.onclick = () => wrap({ cooked: [+b.dataset.wc] }, 'Logged as cooked'));
  app.querySelectorAll('[data-wd]').forEach((b) => b.onclick = () => wrap({ drop: [+b.dataset.wd] }, 'Taken off the plan'));
  app.querySelectorAll('[data-wm]').forEach((b) => b.onclick = () => wrap({ move: { [b.dataset.wm]: null } }, 'Moved to Unscheduled'));
  if ($('#wall')) $('#wall').onclick = () => wrap({ cooked: past.map((m) => m.id) }, 'All logged as cooked');
  if ($('#wnone')) $('#wnone').onclick = () => wrap({ drop: past.map((m) => m.id) }, 'All taken off the plan');
  // drag: pointer events (works with mouse and touch); tap-to-select fallback
  let drag = null;
  const target = (x, y) => document.elementFromPoint(x, y)?.closest('[data-drop]');
  app.querySelectorAll('[data-drag]').forEach((el) => {
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, a')) return;
      drag = { el, id: +el.dataset.drag, x: e.clientX, y: e.clientY, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || drag.el !== el) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
      if (!drag.moved) { drag.moved = true; drag.ghost = el.cloneNode(true); drag.ghost.className = 'mchip ghost'; document.body.appendChild(drag.ghost); el.classList.add('dragging'); document.body.classList.add('isdrag'); }
      drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
      app.querySelectorAll('.over').forEach((x) => x.classList.remove('over'));
      target(e.clientX, e.clientY)?.classList.add('over');
    });
    el.addEventListener('pointerup', (e) => {
      if (!drag || drag.el !== el) return;
      const d = drag; drag = null;
      document.body.classList.remove('isdrag');
      if (d.moved) { d.ghost.remove(); el.classList.remove('dragging'); const tg = target(e.clientX, e.clientY); app.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); if (tg) setDay(d.id, tg.dataset.drop); return; }
      S.sel = S.sel === d.id ? null : d.id;
      app.querySelectorAll('[data-drag]').forEach((x) => x.classList.toggle('sel', +x.dataset.drag === S.sel));
      document.body.classList.toggle('picking', !!S.sel);
      if (S.sel) toast('Now tap a day');
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.sel = +el.dataset.drag; app.querySelectorAll('[data-drag]').forEach((x) => x.classList.toggle('sel', +x.dataset.drag === S.sel)); document.body.classList.add('picking'); toast('Now choose a day (Tab to it, then Enter)'); } });
  });
  app.querySelectorAll('[data-drop]').forEach((z) => {
    z.addEventListener('click', (e) => { if (!S.sel || e.target.closest('[data-drag], a, button, input, summary')) return; const id = S.sel; S.sel = null; document.body.classList.remove('picking'); setDay(id, z.dataset.drop); });
    z.tabIndex = z.tabIndex >= 0 ? z.tabIndex : 0;
    z.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && S.sel && e.target === z) { e.preventDefault(); const id = S.sel; S.sel = null; document.body.classList.remove('picking'); setDay(id, z.dataset.drop); } });
  });
}

// ---------- help ----------
const HELP = [
  ['start', 'Getting started', `<p>AIpron holds your recipe cards, knows what's in the house, and builds the shopping list. A normal week looks like this:</p>
   <ol><li><strong>Pantry:</strong> tell AIpron what you already have. Everyone in the house sees the same list.</li>
   <li><strong>Recipes:</strong> pick 4 or 5 dinners. Each card shows how much you already have ("Have 6 of 11").</li>
   <li><strong>Calendar:</strong> drag each meal onto a day.</li>
   <li><strong>List:</strong> shop from the list. Tap <em>Done shopping</em> when you're back.</li>
   <li><strong>Cook:</strong> use Cook mode, then <em>We cooked it</em>. The pantry updates.</li></ol>
   <p>Everything saves on its own the moment you change it. There's no Save button, and clearing cookies doesn't lose anything.</p>`],
  ['recipes', 'Recipes', `<ul><li><strong>Best match</strong> puts the recipes you have the most for at the top. <strong>Quickest</strong> sorts by time.</li>
   <li><strong>Time</strong> filters by the card's upper cooking time: 30 minutes or less, 45 or less, or longer.</li>
   <li><strong>Show:</strong> Favorites (the heart), Not tried, and Sauces & blends.</li>
   <li><strong>The heart</strong> marks a favorite. Rating a meal "Loved it" adds the heart for you.</li>
   <li><strong>Need:</strong> what you'd still have to buy. Salt, pepper, olive oil and anything you always skip don't count.</li></ul>`],
  ['recipe', 'A recipe page', `<ul><li><strong>Servings</strong> switches between 2 and 4. Where a card only printed 2-serving amounts, the 4-serving amounts are doubled.</li>
   <li><strong>The dot</strong> next to an ingredient adds it to (or removes it from) the pantry.</li>
   <li><strong>skip</strong> means "we never buy this" (capers, say). It stays visible, crossed out, but never goes on a shopping list.</li>
   <li><strong>Make it / Full recipe</strong> appears under meal-kit-only items like spice blends and premixed sauces. It shows the home version.</li>
   <li><strong>View original card</strong> shows the scan. <strong>Card PDF</strong> opens the original file.</li>
   <li><strong>Use up the leftovers</strong> lists other recipes that share ingredients with this one.</li></ul>`],
  ['cook', 'Cook mode and "We cooked it"', `<ul><li><strong>Cook mode</strong> shows one step at a time in large text and keeps the screen awake. Times in a step ("4 to 5 minutes") become timer buttons that beep when done.</li>
   <li><strong>We cooked it</strong> logs the meal with a rating (Loved it, Fine, Skip next time), who rated it and an optional note. It takes the meal off the plan.</li>
   <li><strong>Pantry deduction:</strong> if an ingredient has an amount in the pantry, the recipe's amount is subtracted, and the item is removed when it runs out. If there's no amount, only perishables (meat, fish, herbs, greens) are removed. Pantry staples like soy sauce stay.</li></ul>`],
  ['pantry', 'Pantry & fridge', `<ul><li>Add items by name (comma-separated is fine), or tap a suggestion. Choose Fridge, Freezer or Pantry.</li>
   <li><strong>Amounts</strong> are optional. Type one (for example "16 oz") to get exact deductions when you cook. <em>Done shopping</em> fills them in for you.</li>
   <li><strong>Use soon</strong> is a flag for things you want to get through first.</li>
   <li><strong>Use by:</strong> perishables in the fridge or pantry get a date, which is the day they went in plus how long they usually keep. Freezer items don't. These are rules of thumb, not food-safety advice.</li>
   <li><strong>Ingredients we always skip</strong> never reach a shopping list and never count against a recipe.</li>
   <li><strong>You can cook now / Almost there</strong> update as the pantry changes. Almost there lists recipes three or fewer items short, counting swaps you already have.</li><li><strong>Typos are fine.</strong> AIpron recognizes common names and misspellings ("tumeric", "parmesean", "green onions"). Clear typos are corrected for you; close calls ask "Did you mean...?" and keep what you typed.</li></ul>`],
  ['plan', 'Meal plan & shopping list', `<ul><li>Use <strong>Previous</strong> and <strong>Next</strong> to plan this week, next week or later. Meal plan, List and Calendar all show the same week, and anything you add from Recipes goes into that week.</li>
   <li><strong>Suggest meals</strong> picks dinners that share ingredients, so less goes to waste. <strong>Add another meal</strong> ranks more ideas: ones that use your leftovers first, then ones that reuse what you're buying.</li>
   <li>The <strong>✕</strong> on a planned meal takes it off the plan. Most changes like this show <em>Undo</em> for a few seconds.</li>
   <li><strong>The list</strong> combines amounts across meals and sorts them by aisle. Items used by more than one meal are tagged "×2 meals". Meal-kit blends become the real spices you'd buy.</li>
   <li><strong>Buy 2 × 1 lb pack:</strong> stores sell whole packs, so the list shows what to buy and what will be <strong>left over</strong>. <em>Use them up</em> suggests meals for the leftovers.</li>
   <li><strong>Extras</strong> are non-recipe items like paper towels. Tick <em>every week</em> to keep one on the list permanently.</li>
   <li><strong>The List page</strong> is for the store. Ticked items move into <em>In the cart</em>, and the bar shows how far along you are. Ticks are shared, so two people can split the shop.</li>
   <li><strong>Done shopping</strong> moves the ticked items into the pantry, with amounts. If nothing is ticked it asks before moving everything, and you can undo it.</li>
   <li><strong>Share list</strong> sends the list as text, ready for Messages.</li></ul>`],
  ['fresh', 'Why some things are on a later trip', `<p>Fresh meat and fish keep about 2 days in the fridge, soft herbs and greens about 5, and hardy vegetables much longer. When a meal is scheduled several days out, buying its chicken today means it's past its best on the day.</p>
   <ul><li>AIpron works out a <strong>buy-from date</strong> for each perishable from the day it's cooked. The list splits into <em>Buy now</em> and <em>Buy [day] or later</em>.</li>
   <li>The yellow <strong>Heads up</strong> card on the list explains which items, and which meals they're for.</li>
   <li>If one purchase can cover two meals close together, it says so. If they're too far apart, it tells you to buy twice.</li>
   <li>Buying now and freezing is always fine. Move the item to the Freezer in the pantry.</li>
   <li><strong>Arrange for freshness</strong> reorders your meals so the most perishable ones come first.</li></ul>`],
  ['calendar', 'Calendar', `<ul><li><strong>Drag</strong> a meal onto a day. On a phone, tap the meal, then tap the day. The ✕ unschedules it, and the arrow opens the recipe.</li>
   <li><strong>1 week / 2 weeks</strong> changes how much you see. <strong>Today</strong> jumps back to the current week.</li>
   <li><strong>Shopping trips</strong> shows what to buy on which day. Hover over or tap an item to see why.</li>
   <li><strong>Wrap up past days:</strong> meals planned for days that have passed ask whether you cooked them, so next week starts clean.</li>
   <li><strong>Calendar sync</strong> shows when Apple Calendar last checked in and when AIpron last pushed to Google. The links and dinner time are in Settings. <a href="#/help/calendar-setup">Setup steps</a></li>
   <li><strong>Google Calendar</strong> push is built but needs a one-time Google setup first.</li></ul>`],
  ['ask', 'Ask AIpron', `<ul><li>A chat with the AI model server chosen in Settings. If that server runs on your own network, your questions stay there unless you agree to a web search.</li>
   <li>It answers from your recipes, pantry and plan. For example: "What can we make tonight in 30 minutes?" or "We have ground pork to use up. Ideas?"</li>
   <li>If something isn't in your recipes, it offers to search the web. It checks your preferred recipe source first (set in Settings) and can save what it finds into AIpron.</li>
   <li>Other assistants (Claude, for example) can use the same data. The connector address is in <a href="#/settings">Settings</a>, under Ask.</li></ul>`],
  ['add', 'Adding recipes', `<ul><li><strong>Recipes → Add recipes:</strong> type or paste a recipe with one ingredient per line and one paragraph per step. <em>Check ingredients</em> shows how each line was understood.</li>
   <li><strong>A sauce or blend:</strong> switch to <em>A sauce or blend</em> at the top of the form. Give it a kind, what it makes, and the meals it goes with, and it joins the Sauces &amp; blends library.</li>
   <li><strong>Paprika:</strong> export from Paprika (File → Export → Paprika Recipe Format) and import the file. Photos come across, and duplicates are skipped.</li>
   <li><strong>Through an assistant:</strong> "Add these recipes to AIpron", with the recipes pasted in.</li>
   <li>Recipes you add can be deleted. The scanned cards can't.</li></ul>`],
  ['basics', 'Sauces & blends', `<p>Meal-kit cards often use premixed items (a house spice blend, a soy glaze, a romesco). AIpron keeps a library of them under Sauces & blends. Recipes marked <em>From the cards</em> are made exactly as printed on a card. <em>Suggested home version</em> means the card only listed the ingredients, so the ratios are an estimate. Each one links to the meals that use it. To add your own, go to Recipes → Add recipes and choose <em>A sauce or blend</em>.</p>`],
  ['data', 'Your data and backups', `<ul><li>AIpron keeps everything on the server it runs on. Nothing is stored in the browser.</li>
   <li>Recipes, photos, the pantry, the plan and cooking history live in AIpron's data folder, so backing up that folder backs up everything. Settings such as the API key are kept out of the exported copy.</li>
   <li>The light/dark setting is the only thing stored per device.</li></ul>`],
];
HELP.push(
  ['settings', 'Settings', `<p>The gear icon at the top opens Settings. Changes there apply to everyone in the house. Light or dark mode is the exception: each device keeps its own.</p>
   <ul><li><strong>Household:</strong> the names offered when you rate a meal.</li>
   <li><strong>Measurements:</strong> US, metric, or both. <a href="#/help/measurements">More</a></li>
   <li><strong>Ask:</strong> which AI model server answers questions. <a href="#/help/ask-setup">More</a></li>
   <li><strong>Calendar:</strong> dinner time, the Apple Calendar link, and Google Calendar. <a href="#/help/calendar-setup">More</a></li></ul>`],
  ['measurements', 'Measurements', `<ul><li><strong>US</strong> shows amounts as printed on the cards: cups, tablespoons, ounces and °F.</li>
   <li><strong>Metric</strong> shows liquids in ml, weights and dry goods in grams (½ cup panko becomes 30 g), and oven temperatures in °C, rounded to sensible numbers. Teaspoons and tablespoons stay as they are, since metric kitchens use them too. Counts (2 limes, 1 head of garlic) don't change, and a dry ingredient AIpron doesn't know the weight of keeps its cup measure.</li>
   <li><strong>Both</strong> shows the US amount with the metric one in brackets.</li>
   <li>Shopping-list pack sizes stay in US units, which is how US stores label them.</li>
   <li>The <a href="#/measure">Measure</a> page has conversion tables, a converter and a recipe scaler.</li></ul>`],
  ['ask-setup', 'Setting up Ask', `<p>Ask sends your question, plus a summary of your recipes, pantry and plan, to an AI model server. It then answers from that.</p>
   <ol><li><strong>Request type:</strong> pick <em>OpenAI-compatible</em> for oMLX, LM Studio, Ollama, vLLM, OpenRouter or OpenAI. Pick <em>Anthropic</em> for the Claude API.</li>
   <li><strong>Server address:</strong> the base URL, usually ending in <code>/v1</code>. For oMLX it's often <code>http://host:8000/v1</code>, for Ollama <code>http://host:11434/v1</code>, and for the Claude API <code>https://api.anthropic.com/v1</code>.</li>
   <li><strong>API key:</strong> only if the server needs one. It's stored on the AIpron server, never sent back to the browser, and left out of backups.</li>
   <li>Press <strong>Test connection</strong>. If it connects, the model list fills in. Pick one and save.</li></ol>
   <p>The model needs to support "tools" (function calling) to look things up. Most current open models do. With a cloud server, your questions and recipe summary are sent to that provider.</p>`],
  ['backup', 'Backup and restore', `<ul><li><strong>Household backup</strong> is a small file with your pantry, meal plans, cooking history, favorites, skipped ingredients, settings and every recipe.</li>
   <li><strong>Full backup</strong> adds every photo and card scan, so it's much larger.</li>
   <li><strong>Restore</strong> shows what's in the file and asks before changing anything. It replaces the pantry, plan, history and settings, and saves a copy of the current data first so a restore can be undone.</li>
   <li>The API key for Ask is never put in a backup. After restoring on a new server, enter it again in Settings.</li></ul>`],
  ['calendar-setup', 'Calendar setup', `<h3>Apple Calendar (iPhone, iPad, Mac)</h3>
   <ol><li>In Settings → Calendar, press <strong>Copy link</strong>.</li>
   <li>iPhone: Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar, then paste. Mac: Calendar → File → New Calendar Subscription.</li>
   <li>Scheduled meals appear as dinner events at your dinner time and refresh about hourly. Your device needs to be able to reach AIpron for the calendar to update.</li></ol>
   <h3>Google Calendar</h3>
   <p>Google won't let an app add events without a Google identity, so this needs a one-time setup in Google Cloud:</p>
   <ol><li>At console.cloud.google.com, create a project and enable the <strong>Google Calendar API</strong>.</li>
   <li>Create a <strong>service account</strong> and download a JSON key for it. Save it as <code>gcal-key.json</code> in AIpron's data folder.</li>
   <li>In Google Calendar, share your calendar with the service account's email and choose <strong>Make changes to events</strong>.</li>
   <li>In Settings → Calendar, enter the calendar ID and press <strong>Push now</strong>. After that, changes push automatically.</li></ol>
   <p>AIpron adds an event for each scheduled meal, moves it when you drag the meal, and removes it if you unschedule it. Meals you've cooked stay on the calendar.</p>`]
);
// ---------- help visuals ----------
const IC = {
  start: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  recipes: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
  recipe: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  cook: '<path d="M4 11h16v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M2 11h20M9 7c0-1.5 1-2 1-3.5M14 7c0-1.5 1-2 1-3.5"/>',
  pantry: '<path d="M7 7h10v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z"/><path d="M6 4h12v3H6zM10 12h4"/>',
  plan: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  fresh: '<path d="M6 19c0-7 5-12 13-13-1 8-6 13-13 13z"/><path d="M6 19l7-7"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  ask: '<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M8 10h8M8 13h5"/>',
  add: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M12 11v6M9 14h6"/>',
  basics: '<path d="M5 11a7 7 0 0 0 14 0z"/><path d="M15 4l-3 7"/>',
  data: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  measurements: '<path d="M6 4h10l-1 16H7z"/><path d="M9 8h3M9 12h3M9 16h3"/>',
  'ask-setup': '<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0z"/><path d="M12 16v5"/>',
  'calendar-setup': '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M9 15l2 2 4-4"/>',
  backup: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
};
const icon = (k, size = 24) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || IC.start}</svg>`;
const LOOP = [['pantry', 'Pantry', 'Note what you have'], ['recipes', 'Pick meals', 'Best matches first'], ['calendar', 'Give them days', 'Drag onto the week'], ['plan', 'Shop', 'One combined list'], ['cook', 'Cook', 'Step by step']];
const loopViz = () => `<figure class="loop" aria-label="A week with AIpron: pantry, pick meals, give them days, shop, cook, and the pantry updates">
  <ol>${LOOP.map(([k, t, d], i) => `<li><a href="#/help/${k === 'recipes' ? 'recipes' : k === 'calendar' ? 'calendar' : k}"><span class="lic">${icon(k, 26)}</span><strong>${t}</strong><span class="small muted">${d}</span></a>${i < LOOP.length - 1 ? '<span class="larr" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>' : ''}</li>`).join('')}</ol>
  <figcaption class="small"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/></svg> After you cook, the pantry updates itself, and next week starts from there.</figcaption></figure>`;
const freshViz = () => { const D = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return `<figure class="fviz" aria-label="Chicken keeps about 2 days. Bought Monday, it is past its best before a Saturday meal. Bought Thursday, it is fresh on Saturday.">
  <div class="fdays">${D.map((d) => `<span>${d}</span>`).join('')}</div>
  <div class="frow"><span class="flab">Bought Monday</span><div class="ftrack"><span class="fbar bad" style="left:0;width:calc(100%/7*3)">keeps 2 days</span><span class="fnote bad" style="left:calc(100%/7*3)">past its best by Saturday</span><span class="fmark" style="left:calc(100%/7*5.5)"></span></div></div>
  <div class="frow"><span class="flab">Bought Thursday</span><div class="ftrack"><span class="fbar good" style="left:calc(100%/7*3);width:calc(100%/7*3)">keeps 2 days, fresh for Saturday</span><span class="fmark ok" style="left:calc(100%/7*5.5)"></span></div></div>
  <figcaption class="small muted"><span class="fkey"></span> Saturday's dinner. Buy the chicken Thursday or later, or buy it Monday and freeze it.</figcaption></figure>`; };
const packViz = () => `<figure class="pviz" aria-label="A 1 pound pack of ground pork is 16 ounces. Tuesday's meal uses 10 ounces, leaving 6 ounces for another meal.">
  <div class="pbar"><span class="pused" style="width:62.5%">10 oz · Tuesday's noodles</span><span class="pleft" style="width:37.5%">6 oz left</span></div>
  <div class="row small" style="justify-content:space-between"><span>1 lb pack of ground pork (16 oz)</span><span class="muted">"Use them up" suggests a meal for the 6 oz</span></div></figure>`;
const VIZ = { start: loopViz, fresh: freshViz, plan: packViz };

const HELP_GROUPS = [['Using AIpron', ['start', 'recipes', 'recipe', 'cook', 'pantry', 'plan', 'fresh', 'calendar', 'ask', 'add', 'basics', 'data']], ['Settings', ['settings', 'measurements', 'ask-setup', 'calendar-setup', 'backup']]];
function helpPage() {
  const id = (location.hash.match(/^#\/help\/([\w-]+)/) || [])[1];
  const H = Object.fromEntries(HELP.map((x) => [x[0], x]));
  const nav = `<nav class="helpnav" aria-label="Help topics">${HELP_GROUPS.map(([g, ids]) => `<h2 class="aisle" style="margin:10px 0 4px">${esc(g)}</h2>${ids.map((k) => `<a href="#/help/${k}" ${k === id ? 'aria-current="page" class="on"' : ''}><span class="hic">${icon(k, 18)}</span>${esc(H[k][1])}</a>`).join('')}`).join('')}
    <h2 class="aisle" style="margin:10px 0 4px">Tools</h2><a href="#/measure"><span class="hic">${icon('measurements', 18)}</span>Measure & convert</a></nav>`;
  if (!id || !H[id]) {
    app.innerHTML = `<div class="helpwrap">${nav}<div class="helpbody">
      <h1>Help</h1><p class="muted" style="margin:0;max-width:60ch">AIpron works in a weekly loop. Tap any step to read about it, or pick a topic below.</p>
      ${loopViz()}
      ${HELP_GROUPS.map(([g, ids]) => `<section class="hgroup"><h2>${esc(g)}</h2><ul class="hlist">${ids.filter((k) => k !== 'start').map((k) => `<li><a href="#/help/${k}"><span class="hic big">${icon(k, 22)}</span><span><strong>${esc(H[k][1])}</strong><span class="small muted">${esc(SUM[k] || '')}</span></span></a></li>`).join('')}</ul></section>`).join('')}
    </div></div>`;
    return;
  }
  const flat = HELP_GROUPS.flatMap((g) => g[1]);
  const k = flat.indexOf(id), prev = flat[k - 1], next = flat[k + 1];
  app.innerHTML = `<div class="helpwrap">${nav}<div class="helpbody"><a href="#/help" class="small" style="text-decoration:none">← All help</a>
    <section class="panel helpsec"><div class="htitle"><span class="hic big">${icon(id, 26)}</span><h1>${esc(H[id][1])}</h1></div>${VIZ[id] ? VIZ[id]() : ''}${H[id][2]}</section>
    <div class="row" style="justify-content:space-between">${prev ? `<a class="btn sm" href="#/help/${prev}">← ${esc(H[prev][1])}</a>` : '<span></span>'}${next ? `<a class="btn sm" href="#/help/${next}">${esc(H[next][1])} →</a>` : ''}</div></div></div>`;
}
const SUM = { recipes: 'Sorting, filters and favorites', recipe: 'Servings, skipping and the original card', cook: 'Cook mode, timers and logging a meal', pantry: 'What you have and when it goes off', plan: 'The list, pack sizes and leftovers', fresh: 'Why some things wait for a later trip', calendar: 'Dragging meals onto days', ask: 'Questions answered from your own data', add: 'Typing, pasting or importing from Paprika', basics: 'Sauces and spice blends from the cards', data: 'Where your data lives', settings: 'What the gear icon controls', measurements: 'US, metric or both', 'ask-setup': 'Connecting a model server', 'calendar-setup': 'Apple and Google calendars', backup: 'Saving and bringing back a copy' };

// ---------- measure ----------
const VOL = { tsp: 4.92892, Tbsp: 14.7868, 'fl oz': 29.5735, cup: 236.588, pint: 473.176, quart: 946.353, gallon: 3785.41, ml: 1, l: 1000 };
const WT = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
const DENS = [['Water, milk, broth', 236], ['All-purpose flour', 120], ['Granulated sugar', 200], ['Brown sugar (packed)', 213], ['Powdered sugar', 120], ['Butter', 227], ['Long grain white rice (dry)', 185], ['Rolled oats', 90], ['Honey', 340], ['Olive oil', 216], ['Grated parmesan', 100], ['Shredded cheese', 113], ['Chopped nuts', 120], ['Panko breadcrumbs', 60]];
const fmtN = (n) => { if (!isFinite(n)) return ''; if (n >= 100) return Math.round(n).toLocaleString(); if (n >= 10) return (Math.round(n * 10) / 10).toString(); return (Math.round(n * 100) / 100).toString(); };
const asFrac = (n) => { const w = Math.floor(n + 1e-9), f = n - w; const F = [[0, ''], [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']]; let best = F[0]; F.forEach((x) => { if (Math.abs(f - x[0]) < Math.abs(f - best[0])) best = x; }); const W = best[0] === 1 ? w + 1 : w; const s = (W ? W : '') + best[1]; return Math.abs(f - best[0]) < 0.04 ? (s || '0') : null; };
function measurePage() {
  const units = [...Object.keys(VOL), ...Object.keys(WT), '°F', '°C'];
  app.innerHTML = `<div class="stack" style="gap:24px">
    <div><h1>Measure</h1><p class="muted" style="margin:6px 0 0">US kitchen measurements, a converter, and a recipe scaler. Cup-to-weight figures are typical; flour weights vary with how you scoop.</p></div>
    <section class="panel stack conv"><h2>Converter</h2>
      <div class="row"><label class="stack" style="gap:4px"><span class="small">Amount</span><input id="cv-n" class="text" inputmode="decimal" value="1" style="width:120px"></label>
        <label class="stack" style="gap:4px"><span class="small">From</span><select id="cv-f" class="text sel">${units.map((u) => `<option ${u === 'cup' ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
        <button type="button" class="btn sm" id="cv-swap" aria-label="Swap units" style="align-self:end">⇄</button>
        <label class="stack" style="gap:4px"><span class="small">To</span><select id="cv-t" class="text sel">${units.map((u) => `<option ${u === 'g' ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
        <label class="stack grow" style="gap:4px"><span class="small">Ingredient (for cups ↔ weight)</span><select id="cv-i" class="text sel">${DENS.map(([n, g], k) => `<option value="${g}" ${k === 1 ? 'selected' : ''}>${esc(n)} (1 cup ≈ ${g} g)</option>`).join('')}</select></label></div>
      <p class="cvout" id="cv-out" aria-live="polite"></p></section>
    <section class="panel stack"><h2>Scale a recipe</h2>
      <div class="row"><label class="small">Recipe serves <input id="sc-a" class="amt" type="number" min="1" value="4"></label><label class="small">I want <input id="sc-b" class="amt" type="number" min="1" value="2"></label><span class="small muted" id="sc-f"></span></div>
      <label class="stack" style="gap:4px"><span class="small">Paste ingredients, one per line</span><textarea id="sc-in" class="text ta" rows="6" placeholder="1 1/2 cups rice&#10;2 Tbsp soy sauce&#10;1 lb ground pork"></textarea></label>
      <div id="sc-out" class="small"></div></section>
    <div class="pgrid">
      <section class="panel stack"><h2>Volume</h2><table class="mtab"><thead><tr><th>Measure</th><th>Equals</th><th>Metric</th></tr></thead><tbody>
        <tr><td>1 tsp</td><td>⅓ Tbsp</td><td>5 ml</td></tr><tr><td>1 Tbsp</td><td>3 tsp</td><td>15 ml</td></tr><tr><td>⅛ cup</td><td>2 Tbsp</td><td>30 ml</td></tr>
        <tr><td>¼ cup</td><td>4 Tbsp</td><td>60 ml</td></tr><tr><td>⅓ cup</td><td>5 Tbsp + 1 tsp</td><td>80 ml</td></tr><tr><td>½ cup</td><td>8 Tbsp</td><td>120 ml</td></tr>
        <tr><td>⅔ cup</td><td>10 Tbsp + 2 tsp</td><td>160 ml</td></tr><tr><td>¾ cup</td><td>12 Tbsp</td><td>180 ml</td></tr><tr><td>1 cup</td><td>16 Tbsp · 8 fl oz</td><td>240 ml</td></tr>
        <tr><td>1 pint</td><td>2 cups</td><td>475 ml</td></tr><tr><td>1 quart</td><td>4 cups</td><td>950 ml</td></tr><tr><td>1 gallon</td><td>16 cups</td><td>3.8 l</td></tr></tbody></table></section>
      <section class="panel stack"><h2>Weight</h2><table class="mtab"><thead><tr><th>US</th><th>Metric</th></tr></thead><tbody>
        <tr><td>1 oz</td><td>28 g</td></tr><tr><td>4 oz (¼ lb)</td><td>113 g</td></tr><tr><td>8 oz (½ lb)</td><td>227 g</td></tr><tr><td>12 oz (¾ lb)</td><td>340 g</td></tr>
        <tr><td>16 oz (1 lb)</td><td>454 g</td></tr><tr><td>2.2 lb</td><td>1 kg</td></tr></tbody></table>
        <h3 class="aisle">Butter</h3><table class="mtab"><tbody><tr><td>1 stick</td><td>½ cup · 8 Tbsp · 4 oz · 113 g</td></tr><tr><td>1 Tbsp</td><td>14 g</td></tr></tbody></table></section>
      <section class="panel stack"><h2>1 cup weighs about</h2><table class="mtab"><tbody>${DENS.map(([n, g]) => `<tr><td>${esc(n)}</td><td>${g} g · ${fmtN(g / 28.3495)} oz</td></tr>`).join('')}</tbody></table></section>
      <section class="panel stack"><h2>Oven</h2><table class="mtab"><thead><tr><th>°F</th><th>°C</th><th>Fan °C</th><th>Gas</th></tr></thead><tbody>
        ${[[250, 120, 100, '½'], [300, 150, 130, 2], [325, 165, 145, 3], [350, 175, 155, 4], [375, 190, 170, 5], [400, 200, 180, 6], [425, 220, 200, 7], [450, 230, 210, 8], [475, 245, 225, 9]].map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></section>
      <section class="panel stack"><h2>Safe internal temps</h2><table class="mtab"><tbody>
        <tr><td>Chicken, turkey (whole or ground)</td><td>165°F · 74°C</td></tr><tr><td>Ground beef, pork, lamb</td><td>160°F · 71°C</td></tr>
        <tr><td>Pork chops, roasts (rest 3 min)</td><td>145°F · 63°C</td></tr><tr><td>Beef, lamb steaks (rest 3 min)</td><td>145°F · 63°C</td></tr>
        <tr><td>Fish</td><td>145°F · 63°C</td></tr><tr><td>Leftovers, reheated</td><td>165°F · 74°C</td></tr></tbody></table>
        <p class="small muted" style="margin:0">USDA minimums, the same ones printed on the cards.</p></section>
      <section class="panel stack"><h2>Cans & packs</h2><table class="mtab"><tbody>
        <tr><td>15 oz can beans</td><td>about 1½ cups drained</td></tr><tr><td>14.5 oz can tomatoes</td><td>about 1¾ cups</td></tr><tr><td>13.5 oz can coconut milk</td><td>about 1⅔ cups</td></tr>
        <tr><td>1 lemon</td><td>2 to 3 Tbsp juice · 1 Tbsp zest</td></tr><tr><td>1 lime</td><td>about 2 Tbsp juice</td></tr><tr><td>1 garlic clove</td><td>about 1 tsp minced</td></tr><tr><td>1 bunch scallions</td><td>6 to 8 stalks</td></tr></tbody></table></section>
    </div></div>`;
  const n = $('#cv-n'), f = $('#cv-f'), tt = $('#cv-t'), ing = $('#cv-i'), out = $('#cv-out');
  const fam = (u) => (u in VOL ? 'v' : u in WT ? 'w' : 't');
  const calc = () => {
    const v = parseFloat(String(n.value).replace(/(\d+)\s+(\d+)\/(\d+)/, (m, a, b, c) => +a + b / c).replace(/^(\d+)\/(\d+)$/, (m, a, b) => a / b));
    const a = f.value, b = tt.value;
    ing.closest('label').hidden = !((fam(a) === 'v' && fam(b) === 'w') || (fam(a) === 'w' && fam(b) === 'v'));
    if (!isFinite(v)) { out.textContent = 'Enter a number, like 1.5 or 1 1/2.'; return; }
    let r = null;
    if (fam(a) === 't' || fam(b) === 't') { if (fam(a) === 't' && fam(b) === 't') r = a === b ? v : a === '°F' ? (v - 32) * 5 / 9 : v * 9 / 5 + 32; }
    else if (fam(a) === fam(b)) r = fam(a) === 'v' ? v * VOL[a] / VOL[b] : v * WT[a] / WT[b];
    else { const gPerMl = +ing.value / 236.588; r = fam(a) === 'v' ? v * VOL[a] * gPerMl / WT[b] : v * WT[a] / gPerMl / VOL[b]; }
    if (r === null) { out.textContent = "Those units don't convert (temperature only converts to temperature)."; return; }
    const fr = ['tsp', 'Tbsp', 'cup'].includes(b) ? asFrac(r) : null;
    out.innerHTML = `<strong>${esc(n.value)} ${esc(a)}</strong> = <strong>${fmtN(r)} ${esc(b)}</strong>${fr && fr !== fmtN(r) ? ` <span class="muted">(about ${fr} ${esc(b)})</span>` : ''}`;
  };
  [n, f, tt, ing].forEach((el) => el.addEventListener('input', calc));
  $('#cv-swap').onclick = () => { const x = f.value; f.value = tt.value; tt.value = x; calc(); };
  calc();
  const sc = async () => {
    const a = +$('#sc-a').value || 1, b = +$('#sc-b').value || 1, k = b / a;
    $('#sc-f').textContent = `× ${fmtN(k)}`;
    const lines = $('#sc-in').value.split('\n').filter((l) => l.trim());
    $('#sc-out').innerHTML = lines.length ? `<ul class="scl">${lines.map((l) => { const m = l.match(/^\s*((?:\d+\s+)?\d+(?:[./]\d+)?|[½⅓⅔¼¾⅛])\s*(.*)$/); if (!m) return `<li>${esc(l)}</li>`;
      let q = m[1].replace('½', '.5').replace('⅓', '.333').replace('⅔', '.667').replace('¼', '.25').replace('¾', '.75').replace('⅛', '.125');
      q = q.includes(' ') ? q.split(' ').reduce((s2, p) => s2 + (p.includes('/') ? p.split('/')[0] / p.split('/')[1] : +p), 0) : q.includes('/') ? q.split('/')[0] / q.split('/')[1] : +q;
      const r = q * k; return `<li><strong>${asFrac(r) || fmtN(r)}</strong> ${esc(m[2])}</li>`; }).join('')}</ul>` : '';
  };
  ['sc-a', 'sc-b', 'sc-in'].forEach((id) => $('#' + id).addEventListener('input', sc));
  sc();
}

// ---------- settings ----------
S.cfg = null;
async function loadCfg() { S.cfg = await api('settings'); return S.cfg; }
const ML = { tsp: 4.93, Tbsp: 14.79, 'fl oz': 29.57, cup: 236.6 };
const GR = { oz: 28.35, lb: 453.6 };
function metricOf(q, unit) {
  if (q == null) return null;
  if (ML[unit]) { const ml = q * ML[unit]; return ml >= 1000 ? `${Math.round(ml / 100) / 10} l` : `${ml < 20 ? Math.round(ml) : Math.round(ml / 5) * 5} ml`; }
  if (GR[unit]) { const g = q * GR[unit]; return g >= 1000 ? `${Math.round(g / 100) / 10} kg` : `${Math.round(g / 5) * 5 || Math.round(g)} g`; }
  return null;
}
// Metric: liquids become ml, dry goods measured by the cup become grams when we know the weight, and spoons stay
// spoons (metric kitchens use them too). Anything else keeps the card's units rather than turning panko into ml.
const LIQUID = /water|broth|stock|milk|cream|buttermilk|\boil\b|vinegar|juice|wine|sauce|syrup|honey|mirin|sake|beer|yogurt|mayo|ketchup|dressing|liquid|coconut milk|sriracha/;
const DRY_G = [[/panko/, 60], [/bread ?crumbs/, 108], [/powdered sugar|confectioners/, 120], [/brown sugar/, 213], [/sugar/, 200], [/flour/, 125], [/cornstarch/, 128], [/cornmeal|polenta/, 150],
  [/quinoa/, 170], [/couscous/, 175], [/lentil/, 190], [/farro/, 200], [/rice/, 185], [/oats/, 90], [/parmesan|pecorino|grana/, 100], [/cheese|cheddar|mozzarella|jack|feta|goat/, 113],
  [/almond|peanut|cashew|walnut|pecan|pistachio|nut/, 120], [/raisin|currant|cranberr/, 150], [/chocolate chip/, 170], [/peas|corn kernels|\bcorn\b/, 145], [/butter/, 227], [/spinach|arugula|greens/, 30],
  [/cilantro|parsley|basil|mint|dill/, 20]];
function showQty(i) {
  const mode = (S.cfg && S.cfg.units) || 'us';
  const us = i.qty_text || '';
  if (mode === 'us' || i.qty == null) return us;
  const name = String(i.canonical || i.name || '').toLowerCase();
  let m = null;
  if (GR[i.unit]) m = metricOf(i.qty, i.unit);
  else if (ML[i.unit] && !['tsp', 'Tbsp'].includes(i.unit)) {
    if (LIQUID.test(name)) m = metricOf(i.qty, i.unit);
    else { const d = DRY_G.find(([re]) => re.test(name)); if (d) { const g = i.qty * (ML[i.unit] / ML.cup) * d[1]; m = g >= 1000 ? `${Math.round(g / 100) / 10} kg` : `${g < 20 ? Math.round(g) : Math.round(g / 5) * 5} g`; } }
  }
  if (!m) return us;
  return mode === 'metric' ? m : `${us} (${m})`;
}
function showTemps(t) {
  const mode = (S.cfg && S.cfg.units) || 'us';
  if (mode === 'us') return t;
  return t.replace(/(\d{3})\s*°\s*F/g, (x, f) => { const c = Math.round(((+f - 32) * 5 / 9) / 5) * 5; return mode === 'metric' ? `${c}°C` : `${f}°F (${c}°C)`; });
}
async function settingsPage() {
  const c = await loadCfg();
  const L = c.llm;
  app.innerHTML = `<div class="askwrap" style="max-width:860px">
    <div><h1>Settings</h1><p class="muted" style="margin:6px 0 0">These apply to everyone in the house, except light or dark mode, which each device keeps for itself.</p></div>
    <section class="panel stack"><h2>Household</h2>
      <label class="stack" style="gap:4px"><span class="small">Names, separated by commas (used when you rate a meal)</span><input class="text" id="s-people" value="${esc(c.people)}"></label></section>
    <section class="panel stack"><div class="row" style="justify-content:space-between"><h2>Measurements</h2><a class="small" href="#/help/measurements">Help</a></div>
      <p class="small muted" style="margin:0">Changes how amounts and oven temperatures appear on recipes and in cook mode. The cards are printed in US units, so metric amounts are converted and rounded.</p>
      ${seg('Units', [['us', 'US (cups, oz, °F)'], ['metric', 'Metric (ml, g, °C)'], ['both', 'Both']], c.units)}
      <p class="small" style="margin:0" id="s-units-eg"></p></section>
    <section class="panel stack"><div class="row" style="justify-content:space-between"><h2>Ask: AI model server</h2><a class="small" href="#/help/ask-setup">Help</a></div>
      <p class="small muted" style="margin:0">The Ask page sends questions to the AI model server you set here.</p>
      <label class="stack" style="gap:4px"><span class="small">Request type</span><select id="s-prov" class="text sel">
        <option value="openai" ${L.provider === 'openai' ? 'selected' : ''}>OpenAI-compatible (oMLX, LM Studio, Ollama, vLLM, OpenRouter, OpenAI)</option>
        <option value="anthropic" ${L.provider === 'anthropic' ? 'selected' : ''}>Anthropic (Claude API)</option></select></label>
      <label class="stack" style="gap:4px"><span class="small">Server address</span><input class="text" id="s-url" value="${esc(L.url)}" placeholder="http://localhost:8000/v1"></label>
      <label class="stack" style="gap:4px"><span class="small">API key ${L.key_set ? `<span class="muted">(saved, ends ${esc(L.key_hint)}; leave blank to keep it)</span>` : ''}</span><input class="text" id="s-key" type="password" autocomplete="off" placeholder="${L.key_set ? '••••••••' : 'Paste the key, if the server needs one'}"></label>
      <div class="row"><button type="button" class="btn sm" id="s-test">Test connection</button><span class="small" id="s-test-out" aria-live="polite"></span></div>
      <label class="stack" style="gap:4px"><span class="small">Model</span><select id="s-model" class="text sel"><option value="${esc(L.model)}">${esc(L.model || 'Use the server default')}</option></select></label>
      <label class="stack" style="gap:4px"><span class="small">Preferred recipe source for web searches (optional, for example the meal kit your cards come from)</span><input class="text" id="s-src" value="${esc(c.source || '')}" placeholder="A recipe site or meal kit you like"></label>
      <label class="small row" style="gap:8px"><input type="checkbox" id="s-think" ${L.no_think ? 'checked' : ''}> Turn off "thinking" for faster answers (Qwen and similar models)</label>
      <p class="small muted" style="margin:0" id="s-llm-st">Changes here save on their own, like the rest of this page.</p>
      <h3 class="aisle">Other assistants</h3>
      <p class="small" style="margin:0">Claude Code, Claude Desktop and other MCP clients on your network can use AIpron's recipes, pantry and plan at this address: <code class="cpy">${esc(location.origin)}/mcp</code>. <a href="${APP.repo}/blob/main/docs/guides/Using-AIpron-from-Claude.md" target="_blank" rel="noopener">How to connect</a></p></section>
    <section class="panel stack"><div class="row" style="justify-content:space-between"><h2>Calendar</h2><a class="small" href="#/help/calendar-setup">Help</a></div>
      <label class="small row" style="gap:8px">Dinner time <input type="time" id="s-dt" value="${esc(c.dinner_time)}" class="amt" style="width:120px"></label>
      <h3 class="aisle">Apple Calendar (subscribe)</h3>
      <div class="row"><input class="text" readonly id="s-ics" value="${esc(location.origin + c.ics_path)}" style="flex:1 1 240px;width:auto;min-height:40px;font-size:13px"><button type="button" class="btn sm" id="s-ics-copy">Copy link</button><button type="button" class="btn sm" id="s-ics-reset">New link</button></div>
      <p class="small ${c.ics_last ? '' : 'muted'}" style="margin:0">${c.ics_last ? `A calendar last checked this link ${esc(ago(c.ics_last))}.` : 'No calendar has subscribed yet.'} "New link" stops the old one from working.</p>
      <h3 class="aisle">Google Calendar (push)</h3>
      ${c.gcal.configured ? `<label class="stack" style="gap:4px"><span class="small">Calendar ID</span><input class="text" id="s-gid" value="${esc(c.gcal.calendar_id)}"></label>
        <p class="small muted" style="margin:0">Shared with <code>${esc(c.gcal.service_email)}</code>.</p>
        <label class="small row" style="gap:8px"><input type="checkbox" id="s-gon" ${c.gcal.enabled ? 'checked' : ''}> Push meals automatically</label>
        <div class="row"><button type="button" class="btn sm" id="s-gpush">Push now</button><span class="small">${c.gcal.last_push ? `Last push ${esc(ago(c.gcal.last_push))}: ${esc(c.gcal.last_result || '')}` : 'Not pushed yet.'}</span></div>`
      : '<p class="small muted" style="margin:0">Not set up. Pushing to Google needs a one-time Google Cloud setup; see <a href="#/help/calendar-setup">Help</a>.</p>'}
    </section>
    <section class="panel stack" id="backup"><div class="row" style="justify-content:space-between"><h2>Backup &amp; restore</h2><a class="small" href="#/help/backup">Help</a></div>
      <p class="small muted" style="margin:0">Download a copy of AIpron to keep somewhere safe, or bring one back. The API key is never included.</p>
      <div class="bkgrid">
        <a class="bkopt" href="/api/backup" download><strong>Household backup</strong><span class="small muted">Pantry, meal plans, cooking history, favorites, settings and every recipe. Small file.</span></a>
        <a class="bkopt" href="/api/backup?photos=1" download><strong>Full backup</strong><span class="small muted" id="bk-size">Everything above plus all photos and card scans.</span></a>
      </div>
      <h3 class="aisle">Restore</h3>
      <div class="row"><label class="btn sm"><input type="file" id="rs-file" accept=".zip,application/zip" class="vh">Choose a backup file</label><label class="small row" style="gap:6px"><input type="checkbox" id="rs-rec" checked> Also restore recipes and photos in the file</label></div>
      <div id="rs-out" class="small" aria-live="polite"></div>
    </section>
    <a class="panel aboutlink" href="#/about"><span><strong>About AIpron</strong><span class="small muted">Version ${APP.version}, license, and ways to support it</span></span><span aria-hidden="true">→</span></a></div>`;
  const eg = () => { const m = S.cfg.units; $('#s-units-eg').textContent = m === 'us' ? 'Example: 1½ cups, 10 oz, 425°F' : m === 'metric' ? 'Example: 355 ml, 285 g, 220°C' : 'Example: 1½ cups (355 ml), 10 oz (285 g), 425°F (220°C)'; };
  eg();
  app.querySelector('.seg').onclick = async (e) => { const b = e.target.closest('button'); if (!b) return; await api('settings', { units: b.dataset.v }); S.cfg.units = b.dataset.v; app.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', x === b)); eg(); toast('Measurements saved'); };
  $('#s-people').onchange = async (e) => { await api('settings', { people: e.target.value }); toast('Names saved'); };
  $('#s-test').onclick = async () => {
    const out = $('#s-test-out'); out.textContent = 'Testing...';
    const r = await api('settings/test', { provider: $('#s-prov').value, url: $('#s-url').value, key: $('#s-key').value });
    if (r.ok) { out.innerHTML = `<span style="color:var(--green);font-weight:600">Connected.</span> ${r.models.length} model${r.models.length === 1 ? '' : 's'} available.`;
      const cur = $('#s-model').value; $('#s-model').innerHTML = r.models.map((m) => `<option ${m === cur ? 'selected' : ''}>${esc(m)}</option>`).join(''); await saveLLM();
      out.insertAdjacentHTML('beforeend', ' <span class="muted">Checking it answers...</span>');
      const pr = await api('ask/status?probe=1');
      out.lastElementChild.outerHTML = pr.ok ? `<span>It answered in ${pr.seconds} s.</span>` : `<br><span class="spoiltxt">It lists models but didn't answer.</span> ${esc(pr.error)}`; }
    else out.innerHTML = `<span class="spoiltxt">Couldn't connect.</span> ${esc(r.error)}`;
  };
  const saveLLM = async () => {
    const body = { source: $('#s-src').value, llm_provider: $('#s-prov').value, llm_url: $('#s-url').value, llm_model: $('#s-model').value, llm_no_think: $('#s-think').checked };
    if ($('#s-key').value) body.llm_key = $('#s-key').value;
    await api('settings', body); $('#s-llm-st').textContent = `Saved ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`; toast('Model settings saved');
  };
  ['#s-prov', '#s-url', '#s-key', '#s-model', '#s-src', '#s-think'].forEach((k) => { $(k).onchange = saveLLM; });
  $('#s-dt').onchange = async (e) => { await api('settings', { dinner_time: e.target.value }); toast('Dinner time saved'); };
  $('#s-ics-copy').onclick = async () => { try { await navigator.clipboard.writeText($('#s-ics').value); toast('Link copied'); } catch (e) { $('#s-ics').select(); } };
  $('#s-ics-reset').onclick = async () => { if (confirmBox('Make a new link? Calendars using the old one will stop updating.')) { await api('settings', { reset_ics: true }); toast('New link made'); settingsPage(); } };
  api('backup/info').then((i) => { $('#bk-size').textContent = `Everything above plus all photos and card scans, about ${i.photos_mb} MB.`; });
  $('#rs-file').onchange = async () => {
    const f = $('#rs-file').files[0]; if (!f) return;
    const out = $('#rs-out'); out.textContent = 'Checking the file...';
    const r = await (await fetch('/api/restore?check=1', { method: 'POST', body: f })).json();
    if (!r.ok) { out.innerHTML = `<span class="spoiltxt">${esc(r.error || "This file can't be restored.")}</span>`; return; }
    const m = r.manifest, c = m.counts || {};
    out.innerHTML = `<div class="callout warn" style="margin-top:4px"><div><strong>Restore the backup from ${esc(new Date(m.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}?</strong>
      <p style="margin:4px 0 0">It holds ${m.recipes} recipes, ${c.pantry || 0} pantry items, ${c.plan || 0} planned meals and ${c.cooked || 0} cooked meals${m.photos ? `, plus ${m.photos} photos` : ''}. This replaces the pantry, plan, history and settings you have now. A copy of the current data is saved first, so you can undo this.</p>
      <div class="row" style="margin-top:8px"><button type="button" class="btn sm primary" id="rs-go">Restore</button><button type="button" class="btn sm" id="rs-no">Cancel</button></div></div></div>`;
    $('#rs-no').onclick = () => { out.innerHTML = ''; $('#rs-file').value = ''; };
    $('#rs-go').onclick = async () => {
      $('#rs-go').disabled = true; $('#rs-go').textContent = 'Restoring...';
      const res = await (await fetch('/api/restore?recipes=' + ($('#rs-rec').checked ? 1 : 0), { method: 'POST', body: f })).json();
      if (res.ok) { toast('Backup restored'); await refreshPlan(); await loadCfg(); out.innerHTML = `<span style="color:var(--green);font-weight:600">Restored.</span> ${res.recipes} recipes${res.photos ? ` and ${res.photos} photos` : ''} brought back. Your previous data was saved as ${esc(res.safety_copy)}.`; }
      else out.innerHTML = `<span class="spoiltxt">${esc(res.error)}</span>`;
    };
  };
  if ($('#s-gid')) $('#s-gid').onchange = async (e) => { await api('calendar', { gcal_id: e.target.value }); toast('Calendar saved'); };
  if ($('#s-gon')) $('#s-gon').onchange = async (e) => { await api('calendar', { gcal_on: e.target.checked }); toast(e.target.checked ? 'Automatic push on' : 'Automatic push off'); };
  if ($('#s-gpush')) $('#s-gpush').onclick = async () => { $('#s-gpush').disabled = true; $('#s-gpush').textContent = 'Pushing...'; await api('calendar', { gcal_push: true }); settingsPage(); };
}


// ---------- about ----------
const APP = { version: '0.27', repo: 'https://github.com/distantsoil/AIpron' };
const SUPPORT = [['Support on Ko-fi', 'https://ko-fi.com/distantsoil', '<path d="M4 8h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 9h1.5a2.5 2.5 0 0 1 0 5H17M10 11.5c-1-1-2.5-.5-2.5.8 0 1.4 2.5 2.7 2.5 2.7s2.5-1.3 2.5-2.7c0-1.3-1.5-1.8-2.5-.8z"/>'],
  ['Sponsor on GitHub', 'https://github.com/sponsors/distantsoil', '<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/>'],
  ['Give via Stripe', 'https://donate.stripe.com/00wfZg3Hhgk3bV5eFw3Je00', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>']];
const ext = (href, label) => `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
function aboutPage() {
  app.innerHTML = `<div class="askwrap about" style="max-width:760px">
    <a href="#/settings" class="small" style="text-decoration:none">← Settings</a>
    <section class="abouthead">
      <svg width="64" height="64" viewBox="0 0 30 30" aria-hidden="true"><rect x="1" y="1" width="28" height="28" rx="8" fill="#1F5C43"/><path d="M10 9c0 3 2 4 5 4s5-1 5-4M9 13h12l-1.5 9h-9z" fill="none" stroke="#F6F5F1" stroke-width="1.8" stroke-linejoin="round"/></svg>
      <div><h1><span class="ai">AI</span>pron</h1><p class="muted" style="margin:4px 0 0">Version ${APP.version}</p></div></section>
    <p class="lead">Recipes, pantry, meal plans and one shopping list for the whole house, running on your own server. Your data stays with you.</p>
    <section class="panel stack"><h2>Made by</h2>
      <p style="margin:0">Mark Crowle-Groves. AIpron started as a way to cook through a stack of meal-kit recipe cards without buying twice or wasting half a pack of anything.</p>
      <p class="small muted" style="margin:0">Built with AI assistance.</p></section>
    <section class="panel stack"><h2>Keep AIpron free</h2>
      <p style="margin:0">AIpron is free for households. If it saves you a shop or two, a contribution helps keep it going.</p>
      <div class="supgrid">${SUPPORT.map(([l, h, ic]) => `<a class="supbtn" href="${h}" target="_blank" rel="noopener"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg>${l}</a>`).join('')}</div></section>
    <section class="panel stack"><h2>License</h2>
      <p style="margin:0">AIpron is released under the ${ext('https://polyformproject.org/licenses/noncommercial/1.0.0', 'PolyForm Noncommercial License 1.0.0')}.</p>
      <ul class="small" style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px">
        <li>Free to use, change and share for personal, household, hobby, research and nonprofit use.</li>
        <li>Not for commercial use, such as selling it, hosting it as a paid service, or running it inside a business.</li>
        <li>For a commercial license, get in touch through ${ext(APP.repo, 'GitHub')}.</li></ul>
      <p class="small muted" style="margin:0">This is a plain-English summary. The license text is what counts.</p></section>
    <section class="panel stack"><h2>Links</h2>
      <div class="hlist" style="grid-template-columns:1fr">
        ${[['Source code', APP.repo, 'The code, and how to run your own copy with Docker', '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>'], ['Guides for setting up', APP.repo + '/tree/main/docs/guides', 'Installing, updating, backups and connecting an AI model', '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M9 7h6"/>'], ['Report a problem or ask for a feature', APP.repo + '/issues', 'Opens GitHub Issues', '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>']]
          .map(([t, h, d, ic]) => `<a href="${h}" target="_blank" rel="noopener"><span class="hic big"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg></span><span><strong>${t}</strong><span class="small muted">${d}</span></span></a>`).join('')}</div></section>
    <section class="panel stack"><h2>Credits</h2>
      <p class="small" style="margin:0">Type set in Bricolage Grotesque and Instrument Sans (SIL Open Font License). Built with Python, Starlette and the Model Context Protocol SDK.</p>
      <p class="small muted" style="margin:0">AIpron isn't affiliated with or endorsed by any meal-kit company. Recipe cards, photos and brand names belong to their owners.</p></section>
    <p class="small muted" style="text-align:center;margin:0">© 2026 M Crowle-Groves</p>
  </div>`;
}

// ---------- theme ----------
const ICON = { auto: '<path d="M12 3a9 9 0 1 0 0 18z" fill="currentColor"/><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/>',
  light: '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="2"/>',
  dark: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' };
const LBL = { auto: 'follows device', light: 'light', dark: 'dark' };
function applyTheme(t) {
  localStorage.setItem('theme', t);
  const d = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = d ? '#1B1F1D' : '#1F5C43';
  const b = $('#theme'); b.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">${ICON[t]}</svg>`;
  b.setAttribute('aria-label', `Theme: ${LBL[t]}. Change theme`); b.title = `Theme: ${LBL[t]}`;
}
$('#theme').onclick = () => { const order = ['auto', 'light', 'dark']; const cur = localStorage.getItem('theme') || 'auto'; const n = order[(order.indexOf(cur) + 1) % 3]; applyTheme(n); toast(`Theme: ${LBL[n]}`); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(localStorage.getItem('theme') || 'auto'));
applyTheme(localStorage.getItem('theme') || 'auto');

// ---------- router ----------
async function route() {
  const h = location.hash.slice(1) || '/';
  const nav = h.startsWith('/settings') || h.startsWith('/about') ? 'settings' : h.startsWith('/help') ? 'help' : h.startsWith('/measure') ? 'measure' : h.startsWith('/ask') ? 'ask' : h.startsWith('/cal') ? 'cal' : h.startsWith('/plan') ? 'plan' : h.startsWith('/list') ? 'list' : h.startsWith('/pantry') ? 'pantry' : h.startsWith('/ingredients') ? 'ingredients' : h.startsWith('/cook') || h.startsWith('/add') ? '' : 'recipes';
  document.querySelectorAll('[data-nav]').forEach((a) => { const on = a.dataset.nav === nav; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const more = $('#morebtn'); if (more) more.classList.toggle('on', ['cal', 'ask', 'measure', 'ingredients', 'help', 'settings'].includes(nav));
  document.body.classList.toggle('cooking', h.startsWith('/cook'));
  document.getElementById('moresheet')?.close?.();
  const bar = $('#loadbar'); clearTimeout(route.lb); route.lb = setTimeout(() => bar && bar.classList.add('on'), 150);
  try {
    const m = h.match(/^\/r\/(\d+)/);
    const ck = h.match(/^\/cook\/(\d+)/);
    if (ck) await cookMode(+ck[1]);
    else if (h.startsWith('/add')) await addPage();
    else if (m) await recipe(+m[1]);
    else if (nav === 'ask') { const pq = new URLSearchParams(h.split('?')[1] || '').get('q'); if (pq) history.replaceState(null, '', '#/ask'); await askPage(pq); }
    else if (nav === 'plan') await planPage();
    else if (nav === 'list') await listPage();
    else if (nav === 'cal') await calendarPage();
    else if (nav === 'help') helpPage();
    else if (h.startsWith('/about')) aboutPage();
    else if (nav === 'settings') await settingsPage();
    else if (nav === 'measure') measurePage();
    else if (nav === 'pantry') await pantryPage();
    else if (nav === 'ingredients') await ingredientsPage();
    else await browse();
    const h1 = app.querySelector('h1')?.textContent;
    document.title = h1 && h !== '/' ? `${h1} · AIpron` : 'AIpron';
  } catch (e) {
    const off = /fetch|network|load failed/i.test(e.message);
    app.innerHTML = `<section class="panel stack errbox" role="alert"><h1>${off ? "Couldn't reach AIpron" : "This page didn't load"}</h1>
      <p class="muted" style="margin:0">${off ? 'Check that this device is on the home network (or connected remotely), then try again.' : `${esc(e.message)}. Trying again usually fixes it.`}</p>
      <div class="row"><button type="button" class="btn primary" id="retry">Try again</button><a class="btn" href="#/">Go to Recipes</a></div></section>`;
    $('#retry').onclick = route;
  }
  clearTimeout(route.lb); bar && bar.classList.remove('on');
  if (!route.first) { window.scrollTo(0, 0); app.focus({ preventScroll: true }); }
  route.first = false;
}
route.first = true;
// Keep devices in sync: when someone else changes the pantry or plan, refresh quietly.
let lastStamp = null;
async function syncCheck() {
  if (document.hidden) return;
  try {
    const { stamp } = await api('stamp');
    if (lastStamp && stamp !== lastStamp) {
      await refreshPlan();
      const busy = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      const h = location.hash.split('?')[0];
      if (!busy && !document.querySelector('dialog[open]')) { if (h === '#/plan') { await planPage(); toast('Updated from another device'); } else if (h === '#/list') { await listPage(); toast('Updated from another device'); } else if (h === '#/calendar' && !document.body.classList.contains('isdrag')) { await calendarPage(); toast('Updated from another device'); } else if (h === '#/pantry') { await pantryPage(); toast('Updated from another device'); } }
    }
    lastStamp = stamp;
  } catch (e) {}
}
setInterval(syncCheck, 15000);
document.addEventListener('visibilitychange', syncCheck);
window.addEventListener('focus', syncCheck);
window.addEventListener('hashchange', route);
if (!S.planWeek) setWeek(curWeek());
const ms = document.getElementById('moresheet');
if (ms) { $('#morebtn').onclick = () => ms.showModal(); ms.addEventListener('click', (e) => { if (e.target === ms || e.target.closest('a,[data-close]')) ms.close(); }); }
Promise.all([refreshPlan(), loadCfg().catch(() => null)]).finally(route);
