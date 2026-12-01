/* Family Hub – expenses, shopping & health, synced to Google Sheets */
(() => {
  'use strict';

  /* ================= Utilities ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const monthOf = (dateStr) => String(dateStr || '').slice(0, 7);
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
  const bool = (v) => v === true || v === 'true' || v === 'TRUE' || v === 1 || v === '1';
  const parseDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const addMonths = (mk, n) => { const d = parseDate(mk + '-01'); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7); };
  const monthLabel = (mk, opts = { month: 'long', year: 'numeric' }) => parseDate(mk + '-01').toLocaleDateString(undefined, opts);
  const daysUntil = (s) => Math.round((parseDate(s) - parseDate(today())) / 864e5);
  // Dates from Sheets may arrive as "2026-12-01" or as a UTC timestamp like "2026-11-30T22:00:00.000Z"
  // (midnight 1 Dec in the sheet's time zone). A date-only cell is always midnight somewhere
  // between UTC-12 and UTC+12, so rounding to the nearest UTC day gives the right calendar
  // date no matter which time zone this device is in.
  const normDate = (v) => {
    const s = String(v ?? '').trim();
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      const t = Date.parse(s);
      if (!isNaN(t)) return new Date(t + 12 * 36e5).toISOString().slice(0, 10);
    }
    return s.slice(0, 10);
  };
  const splitEmoji = (s) => {
    const m = String(s).match(/^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*)\s*(.*)$/u);
    return m ? { icon: m[1], name: m[2] } : { icon: '', name: String(s) };
  };

  const LS = {
    get(k, f) { try { const v = localStorage.getItem('fh:' + k); return v ? JSON.parse(v) : f; } catch { return f; } },
    set(k, v) { try { localStorage.setItem('fh:' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
  };

  /* ================= Defaults ================= */
  const DEFAULTS = {
    members: ['Me', 'Partner', 'Kids'],
    currency: 'USD',
    altCurrency: 'LBP',
    altRate: 89500,
    budget: 2000,
    expenseCats: ['🛒 Groceries', '🏠 Housing', '⚡ Utilities', '📱 Phone & Internet', '🚗 Transport', '⛽ Fuel', '🍽️ Dining out', '💊 Health', '🎓 Education', '👕 Clothing', '🎉 Fun', '🧾 Other'],
    incomeCats: ['💼 Salary', '💻 Freelance', '🎁 Gift', '📈 Other income'],
    aisles: ['🥦 Produce', '🥛 Dairy & Eggs', '🥩 Meat & Fish', '🍞 Bakery', '🥫 Pantry', '🧊 Frozen', '🥤 Drinks', '🧼 Household', '🧴 Personal care', '📦 Other'],
  };
  const AISLE_HINTS = {
    '🥦 Produce': /apple|banana|tomato|potato|onion|garlic|lettuce|cucumber|carrot|lemon|orange|fruit|veg|pepper|parsley|mint|avocado|grape|berr/i,
    '🥛 Dairy & Eggs': /milk|cheese|yog|labneh|butter|egg|cream|laban/i,
    '🥩 Meat & Fish': /chicken|beef|meat|fish|tuna|salmon|lamb|turkey|shrimp|sausage/i,
    '🍞 Bakery': /bread|pita|croissant|cake|bun|toast|man.?oushe/i,
    '🥫 Pantry': /rice|pasta|oil|flour|sugar|salt|sauce|bean|lentil|coffee|tea|cereal|honey|jam|spice|can/i,
    '🧊 Frozen': /frozen|ice/i,
    '🥤 Drinks': /water|juice|soda|cola|drink/i,
    '🧼 Household': /soap|deterg|tissue|paper|bag|clean|bleach|sponge|foil|dish/i,
    '🧴 Personal care': /shampoo|tooth|diaper|lotion|deodor|razor|pad/i,
  };
  const LAB_PRESETS = {
    'Glucose (fasting)': ['mg/dL', 70, 99],
    'HbA1c': ['%', 4, 5.6],
    'Total cholesterol': ['mg/dL', 0, 200],
    'LDL cholesterol': ['mg/dL', 0, 100],
    'HDL cholesterol': ['mg/dL', 40, 100],
    'Triglycerides': ['mg/dL', 0, 150],
    'Hemoglobin': ['g/dL', 12, 17.5],
    'Ferritin': ['ng/mL', 30, 300],
    'Vitamin D': ['ng/mL', 30, 100],
    'Vitamin B12': ['pg/mL', 200, 900],
    'TSH': ['mIU/L', 0.4, 4],
    'Creatinine': ['mg/dL', 0.6, 1.3],
    'ALT': ['U/L', 7, 56],
    'Uric acid': ['mg/dL', 3.5, 7.2],
    'Blood pressure (systolic)': ['mmHg', 90, 120],
    'Blood pressure (diastolic)': ['mmHg', 60, 80],
    'Weight': ['kg', '', ''],
  };
  const KIND_TO_SHEET = { tx: 'Transactions', shop: 'Shopping', meds: 'Medications', labs: 'Labs' };
  const SHEET_TO_KIND = Object.fromEntries(Object.entries(KIND_TO_SHEET).map(([k, v]) => [v, k]));

  /* ================= State ================= */
  let config = LS.get('config', { url: '', token: '', theme: 'auto', lastSync: 0 });
  let db = LS.get('db', null) || { tx: [], shop: [], meds: [], labs: [], settings: {} };
  let queue = LS.get('queue', []);
  const ui = {
    view: 'dashboard',
    month: today().slice(0, 7),
    trendN: 6,
    txType: 'all',
    txCat: '',
    txSearch: '',
    healthTab: 'meds',
    member: '',
  };
  const charts = {};

  const S = () => ({ ...DEFAULTS, ...db.settings });
  const persist = () => { LS.set('db', db); LS.set('queue', queue); };
  const saveConfig = () => LS.set('config', config);

  /* ================= Money formatting ================= */
  function fmt(v, cur = S().currency, compact = false) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency', currency: cur, notation: compact ? 'compact' : 'standard',
        maximumFractionDigits: compact ? 1 : (Math.abs(v) >= 1000 || cur === 'LBP' ? 0 : 2),
      }).format(v);
    } catch {
      return `${cur} ${Math.round(v).toLocaleString()}`;
    }
  }
  function curSymbol(cur) {
    try {
      const p = new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((x) => x.type === 'currency');
      return p ? p.value : cur;
    } catch { return cur; }
  }
  function toBase(amount, cur) {
    const s = S();
    if (!cur || cur === s.currency) return amount;
    if (cur === s.altCurrency && num(s.altRate) > 0) return amount / num(s.altRate);
    return amount;
  }

  /* ================= Normalisers ================= */
  const norm = {
    tx: (r) => ({ ...r, id: String(r.id), amount: num(r.amount), base: num(r.base ?? r.amount), type: r.type === 'income' ? 'income' : 'expense', date: normDate(r.date) }),
    shop: (r) => ({ ...r, id: String(r.id), done: bool(r.done), qty: String(r.qty ?? '') }),
    meds: (r) => ({ ...r, id: String(r.id), active: r.active === '' || r.active === undefined ? true : bool(r.active), startDate: normDate(r.startDate), refillDate: normDate(r.refillDate) }),
    labs: (r) => ({ ...r, id: String(r.id), value: num(r.value), refLow: r.refLow === '' || r.refLow == null ? '' : num(r.refLow), refHigh: r.refHigh === '' || r.refHigh == null ? '' : num(r.refHigh), date: normDate(r.date) }),
  };

  /* ================= Data mutations ================= */
  function applyOpLocal(op) {
    if (op.sheet === 'Settings') {
      if (op.op === 'upsert') { try { db.settings[op.row.id] = JSON.parse(op.row.value); } catch { /* ignore */ } }
      return;
    }
    const kind = SHEET_TO_KIND[op.sheet];
    if (!kind) return;
    if (op.op === 'delete') { db[kind] = db[kind].filter((r) => r.id !== op.id); return; }
    const row = norm[kind](op.row);
    const i = db[kind].findIndex((r) => r.id === row.id);
    if (i >= 0) db[kind][i] = row; else db[kind].push(row);
  }
  function commit(op) {
    applyOpLocal(op);
    queue.push(op);
    persist();
    render();
    scheduleSync();
  }
  function upsert(kind, row) {
    const now = Date.now();
    commit({ op: 'upsert', sheet: KIND_TO_SHEET[kind], row: { createdAt: now, ...row, updatedAt: now } });
  }
  function remove(kind, id) { commit({ op: 'delete', sheet: KIND_TO_SHEET[kind], id }); }
  function saveSettings(patch) {
    Object.entries(patch).forEach(([k, v]) => {
      const op = { op: 'upsert', sheet: 'Settings', row: { id: k, value: JSON.stringify(v), updatedAt: Date.now() } };
      applyOpLocal(op);
      queue.push(op);
    });
    persist();
    render();
    scheduleSync();
  }

  /* ================= Sync with Google Sheets ================= */
  let syncing = false;
  let syncTimer = null;
  function setStatus(state, label) {
    const pill = $('#sync-pill');
    pill.className = 'sync-pill ' + state;
    const labels = { local: 'Local only', ok: 'Synced', syncing: 'Syncing', error: 'Offline', pending: `${queue.length} pending` };
    $('.label', pill).textContent = label || labels[state] || state;
  }
  function scheduleSync(delay = 700) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, delay);
  }
  async function api(body, timeout = 25000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(config.url, {
        method: 'POST',
        body: JSON.stringify({ ...body, token: config.token || '' }),
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        signal: ctl.signal,
        redirect: 'follow',
      });
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  }
  async function sync({ silent = true } = {}) {
    if (!config.url) { setStatus('local'); return false; }
    if (syncing) { scheduleSync(1500); return false; }
    if (!navigator.onLine) { setStatus(queue.length ? 'pending' : 'error'); return false; }
    syncing = true;
    setStatus('syncing');
    const ops = queue.slice();
    try {
      const res = await api({ action: 'sync', ops });
      if (!res || !res.ok) throw new Error((res && res.error) || 'Sync failed');
      queue = queue.slice(ops.length);
      const d = res.data || {};
      db.tx = (d.Transactions || []).map(norm.tx);
      db.shop = (d.Shopping || []).map(norm.shop);
      db.meds = (d.Medications || []).map(norm.meds);
      db.labs = (d.Labs || []).map(norm.labs);
      db.settings = {};
      (d.Settings || []).forEach((r) => { try { db.settings[r.id] = JSON.parse(r.value); } catch { db.settings[r.id] = r.value; } });
      queue.forEach(applyOpLocal); // changes made while the request was in flight
      config.lastSync = Date.now();
      saveConfig();
      persist();
      setStatus(queue.length ? 'pending' : 'ok');
      if (queue.length) scheduleSync(300);
      render();
      if (!silent) toast('Synced with Google Sheets');
      return true;
    } catch (e) {
      console.warn('Sync error', e);
      setStatus('error', e.name === 'AbortError' ? 'Timed out' : (String(e.message).includes('passcode') ? 'Wrong passcode' : 'Offline'));
      if (!silent) toast('Sync failed: ' + (e.name === 'AbortError' ? 'timed out' : e.message));
      return false;
    } finally {
      syncing = false;
    }
  }
  window.addEventListener('online', () => scheduleSync(200));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(200); });

  /* ================= Toast ================= */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  /* ================= Bottom sheet ================= */
  function openSheet({ title, body, submitLabel = 'Save', onSubmit, onDelete, onOpen, noFooter }) {
    const dlg = $('#sheet');
    dlg.innerHTML = `
      <form class="sheet-form" novalidate>
        <div class="sheet-grip"></div>
        <header class="sheet-head"><h2 id="sheet-title">${esc(title)}</h2>
          <button type="button" class="icon-btn" data-close aria-label="Close">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4 6.4 5Z"/></svg>
          </button></header>
        <div class="sheet-body">${body}</div>
        ${noFooter ? '' : `<footer class="sheet-foot">
          ${onDelete ? '<button type="button" class="btn danger" data-del>Delete</button>' : ''}
          <button type="submit" class="btn primary">${esc(submitLabel)}</button></footer>`}
      </form>`;
    const form = $('form', dlg);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      if (onSubmit && onSubmit(data, form) === false) return;
      dlg.close();
    });
    $('[data-close]', dlg).onclick = () => dlg.close();
    const del = $('[data-del]', dlg);
    if (del) {
      del.onclick = () => {
        if (del.dataset.armed) { onDelete(); dlg.close(); return; }
        del.dataset.armed = '1';
        del.textContent = 'Tap again to delete';
        setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = 'Delete'; } }, 3000);
      };
    }
    dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
    dlg.onclose = () => { Object.values(charts).forEach((c) => c && c.canvas && !c.canvas.isConnected && c.destroy()); };
    dlg.showModal();
    if (onOpen) onOpen(form);
    return form;
  }
  const field = (label, input, hint = '') => `<label class="field"><span>${esc(label)}</span>${input}${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
  const options = (list, selected) => list.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return `<option value="${esc(v)}"${String(v) === String(selected) ? ' selected' : ''}>${esc(l)}</option>`;
  }).join('');

  /* ================= Forms ================= */
  function catGrid(type, selected) {
    const cats = type === 'income' ? S().incomeCats : S().expenseCats;
    const sel = cats.includes(selected) ? selected : cats[0];
    return cats.map((c) => {
      const { icon, name } = splitEmoji(c);
      return `<label><input type="radio" name="category" value="${esc(c)}"${c === sel ? ' checked' : ''}><span><b>${esc(icon || '•')}</b>${esc(name)}</span></label>`;
    }).join('');
  }
  function txForm(tx = null, preset = {}) {
    const s = S();
    const t = tx || { type: 'expense', date: today(), currency: s.currency, member: s.members[0] || '', ...preset };
    const curList = [s.currency, ...(s.altCurrency && s.altCurrency !== s.currency ? [s.altCurrency] : [])];
    openSheet({
      title: tx ? 'Edit transaction' : 'New transaction',
      submitLabel: tx ? 'Save changes' : 'Add',
      body: `
        <div class="seg full" role="radiogroup" aria-label="Type">
          <label><input type="radio" name="type" value="expense"${t.type !== 'income' ? ' checked' : ''}><span>Expense</span></label>
          <label><input type="radio" name="type" value="income"${t.type === 'income' ? ' checked' : ''}><span>Income</span></label>
        </div>
        <div class="amount-wrap">
          <span class="cur-sym" id="cur-sym">${esc(curSymbol(t.currency || s.currency))}</span>
          <input class="amount-input num" name="amount" type="text" inputmode="decimal" placeholder="0" value="${t.amount ? esc(t.amount) : ''}" aria-label="Amount" autocomplete="off">
          <div class="cur-row">${curList.length > 1 ? `<select name="currency" aria-label="Currency">${options(curList, t.currency || s.currency)}</select>` : `<input type="hidden" name="currency" value="${esc(s.currency)}"><span class="small muted">${esc(s.currency)}</span>`}</div>
        </div>
        <div class="field"><span>Category</span><div class="cat-grid" id="cat-grid">${catGrid(t.type, t.category)}</div></div>
        <div class="form-row">
          ${field('Date', `<input type="date" name="date" value="${esc(t.date)}" required>`)}
          ${field('Who', `<select name="member">${options(['', ...s.members].map((m) => [m, m || '—']), t.member)}</select>`)}
        </div>
        ${field('Note', `<input name="note" value="${esc(t.note || '')}" placeholder="e.g. Spinneys weekly shop" autocomplete="off">`)}`,
      onOpen(form) {
        $$('input[name=type]', form).forEach((r) => r.addEventListener('change', () => { $('#cat-grid', form).innerHTML = catGrid(r.value, ''); }));
        if (form.currency && form.currency.tagName === 'SELECT') form.currency.addEventListener('change', () => { $('#cur-sym', form).textContent = curSymbol(form.currency.value); });
        if (!tx) setTimeout(() => form.amount.focus(), 60);
      },
      onSubmit(d, form) {
        const amount = num(d.amount);
        if (!(amount > 0)) { toast('Enter an amount'); form.amount.focus(); return false; }
        if (!d.date) { toast('Pick a date'); return false; }
        upsert('tx', {
          ...(tx || {}), id: tx ? tx.id : uid(), type: d.type, amount, currency: d.currency,
          base: Math.round(toBase(amount, d.currency) * 100) / 100,
          category: d.category, date: d.date, member: d.member, note: d.note.trim(),
        });
        toast(tx ? 'Saved' : (d.type === 'income' ? 'Income added' : 'Expense added'));
        if (preset.after) preset.after();
      },
      onDelete: tx ? () => { remove('tx', tx.id); toast('Deleted'); } : null,
    });
  }

  function guessAisle(name) {
    const hit = Object.entries(AISLE_HINTS).find(([, re]) => re.test(name));
    return hit && S().aisles.includes(hit[0]) ? hit[0] : S().aisles[S().aisles.length - 1];
  }
  function parseQuick(text) {
    let name = text.trim();
    let qty = '';
    let m = name.match(/^(\d+(?:[.,]\d+)?\s*(?:x|kg|g|l|ml|pcs|pack|packs|box|bottles?)?)\s+(.+)$/i);
    if (m) { qty = m[1]; name = m[2]; } else if ((m = name.match(/^(.+?)\s+x\s*(\d+)$/i))) { name = m[1]; qty = m[2]; }
    return { name: name.charAt(0).toUpperCase() + name.slice(1), qty };
  }
  function shopForm(item) {
    const s = S();
    openSheet({
      title: 'Edit item',
      body: `
        ${field('Item', `<input name="name" value="${esc(item.name)}" required>`)}
        <div class="form-row">
          ${field('Quantity', `<input name="qty" value="${esc(item.qty)}" placeholder="e.g. 2 or 1 kg">`)}
          ${field('Aisle', `<select name="aisle">${options(s.aisles, item.aisle)}</select>`)}
        </div>`,
      onSubmit(d) {
        if (!d.name.trim()) { toast('Name is required'); return false; }
        upsert('shop', { ...item, name: d.name.trim(), qty: d.qty.trim(), aisle: d.aisle });
      },
      onDelete: () => remove('shop', item.id),
    });
  }
  function logPurchase() {
    const done = db.shop.filter((i) => i.done);
    if (!done.length) { toast('Tick the items you bought first'); return; }
    const cat = S().expenseCats.find((c) => /grocer/i.test(c)) || S().expenseCats[0];
    txForm(null, {
      category: cat,
      note: 'Shopping: ' + done.map((i) => i.name).slice(0, 8).join(', ') + (done.length > 8 ? '…' : ''),
      after: () => { done.forEach((i) => remove('shop', i.id)); },
    });
  }

  function medForm(med = null) {
    const s = S();
    const m = med || { member: ui.member || s.members[0] || '', active: true, startDate: today(), schedule: 'Once daily' };
    openSheet({
      title: med ? 'Edit medication' : 'New medication',
      submitLabel: med ? 'Save changes' : 'Add',
      body: `
        ${field('Medication', `<input name="name" value="${esc(m.name || '')}" placeholder="e.g. Metformin" required autocomplete="off">`)}
        <div class="form-row">
          ${field('For', `<select name="member">${options(s.members, m.member)}</select>`)}
          ${field('Dose', `<input name="dose" value="${esc(m.dose || '')}" placeholder="500 mg">`)}
        </div>
        <div class="form-row">
          ${field('How often', `<select name="schedule">${options(['Once daily', 'Twice daily', '3 times daily', 'Every other day', 'Weekly', 'As needed'], m.schedule)}</select>`)}
          ${field('Times', `<input name="times" value="${esc(m.times || '')}" placeholder="08:00, 20:00">`)}
        </div>
        <div class="form-row">
          ${field('Started', `<input type="date" name="startDate" value="${esc(m.startDate || '')}">`)}
          ${field('Refill by', `<input type="date" name="refillDate" value="${esc(m.refillDate || '')}">`)}
        </div>
        ${field('Notes', `<input name="notes" value="${esc(m.notes || '')}" placeholder="With food, prescribed by Dr. …">`)}
        <label class="row" style="padding:0;min-height:44px"><input type="checkbox" name="active" style="width:22px;min-height:22px" ${m.active ? 'checked' : ''}><span class="main">Currently taking</span></label>`,
      onSubmit(d) {
        if (!d.name.trim()) { toast('Name is required'); return false; }
        upsert('meds', { ...(med || {}), id: med ? med.id : uid(), name: d.name.trim(), member: d.member, dose: d.dose.trim(), schedule: d.schedule, times: d.times.trim(), startDate: d.startDate, refillDate: d.refillDate, notes: d.notes.trim(), active: !!d.active });
        toast('Saved');
      },
      onDelete: med ? () => remove('meds', med.id) : null,
    });
  }

  function labForm(lab = null, preset = {}) {
    const s = S();
    const tests = [...new Set([...Object.keys(LAB_PRESETS), ...db.labs.map((l) => l.test)])].sort();
    const l = lab || { member: ui.member || s.members[0] || '', date: today(), ...preset };
    openSheet({
      title: lab ? 'Edit result' : 'New test result',
      submitLabel: lab ? 'Save changes' : 'Add',
      body: `
        ${field('Test', `<input name="test" list="test-list" value="${esc(l.test || '')}" placeholder="e.g. HbA1c" required autocomplete="off"><datalist id="test-list">${tests.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`)}
        <div class="form-row">
          ${field('Value', `<input name="value" inputmode="decimal" value="${l.value ?? ''}" required>`)}
          ${field('Unit', `<input name="unit" value="${esc(l.unit || '')}" placeholder="mg/dL">`)}
        </div>
        <div class="form-row">
          ${field('Normal from', `<input name="refLow" inputmode="decimal" value="${l.refLow ?? ''}">`)}
          ${field('Normal to', `<input name="refHigh" inputmode="decimal" value="${l.refHigh ?? ''}">`)}
        </div>
        <div class="form-row">
          ${field('For', `<select name="member">${options(s.members, l.member)}</select>`)}
          ${field('Date', `<input type="date" name="date" value="${esc(l.date)}" required>`)}
        </div>
        ${field('Notes', `<input name="notes" value="${esc(l.notes || '')}" placeholder="Lab name, fasting, etc.">`)}
        <p class="hint" style="margin:0">Normal ranges are typical adult values; use the range printed on your lab report.</p>`,
      onOpen(form) {
        form.test.addEventListener('change', () => {
          const last = db.labs.filter((x) => x.test === form.test.value).sort((a, b) => b.date.localeCompare(a.date))[0];
          const p = last ? [last.unit, last.refLow, last.refHigh] : LAB_PRESETS[form.test.value];
          if (!p) return;
          if (!form.unit.value) form.unit.value = p[0];
          if (form.refLow.value === '') form.refLow.value = p[1];
          if (form.refHigh.value === '') form.refHigh.value = p[2];
        });
      },
      onSubmit(d) {
        if (!d.test.trim() || d.value.trim() === '' || !Number.isFinite(parseFloat(d.value))) { toast('Test name and a numeric value are required'); return false; }
        upsert('labs', { ...(lab || {}), id: lab ? lab.id : uid(), test: d.test.trim(), value: num(d.value), unit: d.unit.trim(), refLow: d.refLow === '' ? '' : num(d.refLow), refHigh: d.refHigh === '' ? '' : num(d.refHigh), member: d.member, date: d.date, notes: d.notes.trim() });
        toast('Result saved');
      },
      onDelete: lab ? () => remove('labs', lab.id) : null,
    });
  }

  /* ================= Charts ================= */
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  function baseChartOpts() {
    return {
      responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: css('--surface'), titleColor: css('--text'), bodyColor: css('--text-2'),
          borderColor: css('--border'), borderWidth: 1, padding: 10, cornerRadius: 10, boxPadding: 4, usePointStyle: true,
        },
      },
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: css('--text-3'), font: { size: 11 } } },
        y: { grid: { color: css('--grid') }, border: { display: false }, ticks: { color: css('--text-3'), font: { size: 11 }, maxTicksLimit: 5 } },
      },
    };
  }
  function mountChart(key, canvas, cfg) {
    if (charts[key]) charts[key].destroy();
    if (!window.Chart || !canvas) return;
    charts[key] = new Chart(canvas, cfg);
  }

  /* ================= Aggregations ================= */
  function monthStats(mk) {
    let inc = 0, exp = 0;
    const cats = {};
    db.tx.forEach((t) => {
      if (monthOf(t.date) !== mk) return;
      if (t.type === 'income') inc += t.base;
      else { exp += t.base; cats[t.category || 'Other'] = (cats[t.category || 'Other'] || 0) + t.base; }
    });
    return { inc, exp, net: inc - exp, cats };
  }
  function labStatus(l) {
    if (l.refLow !== '' && l.value < l.refLow) return ['bad', '▼ Low'];
    if (l.refHigh !== '' && l.value > l.refHigh) return ['bad', '▲ High'];
    if (l.refLow !== '' || l.refHigh !== '') return ['good', '✓ Normal'];
    return ['', ''];
  }
  function labGroups(member) {
    const g = {};
    db.labs.filter((l) => !member || l.member === member).forEach((l) => {
      const k = l.member + '|' + l.test;
      (g[k] = g[k] || []).push(l);
    });
    return Object.values(g).map((arr) => arr.sort((a, b) => a.date.localeCompare(b.date)))
      .sort((a, b) => b[b.length - 1].date.localeCompare(a[a.length - 1].date));
  }

  /* ================= Views ================= */
  const TITLES = { dashboard: 'Home', money: 'Money', shopping: 'Shopping', health: 'Health', settings: 'Settings' };

  function monthBar() {
    const chev = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
    return `<div class="month-bar"><div class="month-pill">
      <button data-act="month" data-d="-1" aria-label="Previous month">${chev('M15 5l-7 7 7 7')}</button>
      <span class="label">${esc(monthLabel(ui.month))}</span>
      <button data-act="month" data-d="1" aria-label="Next month" ${ui.month >= today().slice(0, 7) ? 'disabled' : ''}>${chev('M9 5l7 7-7 7')}</button>
    </div></div>`;
  }
  function txRow(t) {
    const { icon, name } = splitEmoji(t.category || '');
    const alt = t.currency && t.currency !== S().currency ? ` · ${fmt(t.amount, t.currency)}` : '';
    return `<button class="row" data-act="edit-tx" data-id="${esc(t.id)}">
      <span class="ico ${t.type === 'income' ? 'inc' : 'exp'}">${esc(icon || (t.type === 'income' ? '💰' : '🧾'))}</span>
      <span class="main"><span class="title">${esc(t.note || name || 'Transaction')}</span>
        <span class="sub">${esc(name)}${t.member ? ' · ' + esc(t.member) : ''}${esc(alt)}</span></span>
      <span class="amt ${t.type === 'income' ? 'inc' : ''}">${t.type === 'income' ? '+' : '−'}${esc(fmt(t.base))}</span>
    </button>`;
  }
  function emptyState(icon, text, btn = '') {
    return `<div class="empty"><div class="e-ico">${icon}</div><div>${text}</div>${btn}</div>`;
  }

  function viewDashboard() {
    const s = S();
    const st = monthStats(ui.month);
    const budget = num(s.budget);
    const pct = budget > 0 ? Math.min(100, (st.exp / budget) * 100) : 0;
    const savings = st.inc > 0 ? Math.round((st.net / st.inc) * 100) : null;
    const cats = Object.entries(st.cats).sort((a, b) => b[1] - a[1]);
    const topCats = cats.slice(0, 5);
    const otherSum = cats.slice(5).reduce((a, [, v]) => a + v, 0);
    if (otherSum) topCats.push(['📦 Everything else', otherSum]);
    const maxCat = topCats.length ? topCats[0][1] : 1;
    const recent = db.tx.filter((t) => monthOf(t.date) === ui.month).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5);
    const toBuy = db.shop.filter((i) => !i.done).length;
    const activeMeds = db.meds.filter((m) => m.active);
    const refills = activeMeds.filter((m) => m.refillDate && daysUntil(m.refillDate) <= 7);
    const flagged = labGroups('').map((g) => g[g.length - 1]).filter((l) => labStatus(l)[0] === 'bad');

    return `
      ${!config.url ? `<div class="banner"><span class="b-ico">📄</span><div><b>Connect Google Sheets</b><p>Data is only on this phone until you connect.</p></div><button class="btn" data-nav="settings">Set up</button></div>` : ''}
      ${monthBar()}
      <div class="stack">
        <section class="hero" aria-label="Month summary">
          <div class="kicker"><span>Left this month</span><span>${esc(monthLabel(ui.month, { month: 'short', year: 'numeric' }))}</span></div>
          <div class="big num ${st.net < 0 ? 'neg' : ''}">${esc(fmt(st.net))}</div>
          <div class="hero-split">
            <div><div class="k"><i style="background:var(--income)"></i>Income</div><div class="v num">${esc(fmt(st.inc))}</div></div>
            <div><div class="k"><i style="background:var(--expense)"></i>Expenses</div><div class="v num">${esc(fmt(st.exp))}</div></div>
          </div>
          ${budget > 0 ? `<div class="budget">
            <div class="budget-track" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="Budget used"><div class="budget-fill ${st.exp > budget ? 'over' : pct >= 80 ? 'warn' : ''}" style="width:${pct}%"></div></div>
            <div class="budget-meta"><span>${st.exp > budget ? 'Over budget by ' + esc(fmt(st.exp - budget)) : esc(fmt(budget - st.exp)) + ' left'}</span><span>${Math.round((st.exp / budget) * 100)}% of ${esc(fmt(budget))}</span></div>
          </div>` : ''}
        </section>

        <div class="grid-3">
          <div class="tile"><span class="t-ico" style="background:var(--good-soft)">🐷</span><div class="v num">${savings === null ? '—' : savings + '%'}</div><div class="k">Saved</div></div>
          <div class="tile"><span class="t-ico" style="background:var(--expense-soft)">📅</span><div class="v num">${esc(fmt(st.exp / daysInScope(ui.month), S().currency, true))}</div><div class="k">Per day</div></div>
          <button class="tile" data-nav="shopping"><span class="t-ico" style="background:var(--accent-soft)">🛒</span><div class="v num">${toBuy}</div><div class="k">To buy</div></button>
        </div>

        <section class="card">
          <div class="card-head"><div><h2>Income vs expenses</h2></div>
            <div class="seg" role="tablist">${[6, 12].map((n) => `<button class="${ui.trendN === n ? 'on' : ''}" data-act="trend" data-n="${n}">${n}M</button>`).join('')}</div>
          </div>
          <div class="legend" style="margin-bottom:8px"><span><i style="background:var(--income)"></i>Income</span><span><i style="background:var(--expense)"></i>Expenses</span></div>
          <div class="chart-box"><canvas id="trend-chart" aria-label="Monthly income and expenses chart" role="img"></canvas></div>
        </section>

        <section class="card">
          <div class="card-head"><h2>Top spending</h2><button class="link-btn" data-nav="money">See all</button></div>
          ${topCats.length ? topCats.map(([c, v]) => { const { icon, name } = splitEmoji(c); return `
            <div class="cat-row"><span class="cat-ico">${esc(icon || '🧾')}</span><span class="cat-name">${esc(name)}</span><span class="cat-amt num">${esc(fmt(v))}<span class="cat-pct">${Math.round((v / st.exp) * 100)}%</span></span>
            <div class="cat-bar"><span style="width:${Math.max(2, (v / maxCat) * 100)}%"></span></div></div>`; }).join('')
            : emptyState('🧾', 'No expenses this month yet.', '<button class="btn primary" data-act="add-tx">Add expense</button>')}
        </section>

        ${refills.length || flagged.length ? `<div><div class="section-title"><span>Health alerts</span><button class="link-btn" data-nav="health">Open</button></div><div class="list">
          ${refills.map((m) => { const d = daysUntil(m.refillDate); return `<button class="row" data-act="edit-med" data-id="${esc(m.id)}"><span class="ico" style="background:var(--warn-soft)">💊</span><span class="main"><span class="title">Refill ${esc(m.name)}</span><span class="sub">${esc(m.member)} · ${d < 0 ? 'overdue' : d === 0 ? 'today' : `in ${d} day${d > 1 ? 's' : ''}`}</span></span><span class="tag ${d <= 3 ? 'bad' : 'warn'}">${d < 0 ? 'Overdue' : d === 0 ? 'Today' : d + 'd'}</span></button>`; }).join('')}
          ${flagged.slice(0, 4).map((l) => `<button class="row" data-act="lab-detail" data-key="${esc(l.member + '|' + l.test)}"><span class="ico" style="background:var(--bad-soft)">🩸</span><span class="main"><span class="title">${esc(l.test)}</span><span class="sub">${esc(l.member)} · ${esc(l.value)} ${esc(l.unit || '')}</span></span><span class="tag bad">${esc(labStatus(l)[1])}</span></button>`).join('')}
        </div></div>` : ''}

        ${recent.length ? `<div><div class="section-title"><span>Recent</span><button class="link-btn" data-nav="money">See all</button></div><div class="list">${recent.map(txRow).join('')}</div></div>` : ''}
      </div>`;
  }
  function daysInScope(mk) {
    const t = today();
    if (mk === t.slice(0, 7)) return Number(t.slice(8, 10));
    const d = parseDate(mk + '-01'); d.setMonth(d.getMonth() + 1, 0);
    return d.getDate();
  }
  function afterDashboard() {
    const months = Array.from({ length: ui.trendN }, (_, i) => addMonths(ui.month, i - ui.trendN + 1));
    const stats = months.map(monthStats);
    const radius = { topLeft: 4, topRight: 4 };
    mountChart('trend', $('#trend-chart'), {
      type: 'bar',
      data: {
        labels: months.map((m) => monthLabel(m, { month: 'short' })),
        datasets: [
          { label: 'Income', data: stats.map((s) => s.inc), backgroundColor: css('--income'), borderRadius: radius, borderSkipped: 'bottom', maxBarThickness: 22, categoryPercentage: 0.7, barPercentage: 0.9 },
          { label: 'Expenses', data: stats.map((s) => s.exp), backgroundColor: css('--expense'), borderRadius: radius, borderSkipped: 'bottom', maxBarThickness: 22, categoryPercentage: 0.7, barPercentage: 0.9 },
        ],
      },
      options: (() => {
        const o = baseChartOpts();
        o.scales.y.ticks.callback = (v) => fmt(v, S().currency, true);
        o.plugins.tooltip.callbacks = {
          title: (items) => monthLabel(months[items[0].dataIndex]),
          label: (c) => ` ${c.dataset.label}: ${fmt(c.parsed.y)}`,
          footer: (items) => `Net: ${fmt(stats[items[0].dataIndex].net)}`,
        };
        o.plugins.tooltip.footerColor = css('--text');
        o.onClick = (_, els) => { if (els.length) { ui.month = months[els[0].index]; render(); } };
        return o;
      })(),
    });
  }

  function viewMoney() {
    const s = S();
    const q = ui.txSearch.toLowerCase();
    const list = db.tx
      .filter((t) => monthOf(t.date) === ui.month)
      .filter((t) => ui.txType === 'all' || t.type === ui.txType)
      .filter((t) => !ui.txCat || t.category === ui.txCat)
      .filter((t) => !q || `${t.note} ${t.category} ${t.member}`.toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
    const st = monthStats(ui.month);
    const byDay = {};
    list.forEach((t) => (byDay[t.date] = byDay[t.date] || []).push(t));
    const usedCats = [...new Set(db.tx.filter((t) => monthOf(t.date) === ui.month).map((t) => t.category).filter(Boolean))];
    const catList = [...s.expenseCats, ...s.incomeCats].filter((c) => usedCats.includes(c)).concat(usedCats.filter((c) => !s.expenseCats.includes(c) && !s.incomeCats.includes(c)));

    return `
      ${monthBar()}
      <div class="stack">
        <div class="summary">
          <div><div class="k"><i style="background:var(--income)"></i>In</div><div class="v num">${esc(fmt(st.inc, S().currency, st.inc >= 1e5))}</div></div>
          <div><div class="k"><i style="background:var(--expense)"></i>Out</div><div class="v num">${esc(fmt(st.exp, S().currency, st.exp >= 1e5))}</div></div>
          <div><div class="k">Net</div><div class="v num" style="color:${st.net < 0 ? 'var(--bad)' : 'var(--good)'}">${st.net < 0 ? '−' : '+'}${esc(fmt(Math.abs(st.net), S().currency, Math.abs(st.net) >= 1e5))}</div></div>
        </div>
        <div class="seg full lg">${[['all', 'All'], ['expense', 'Expenses'], ['income', 'Income']].map(([v, l]) => `<button class="${ui.txType === v ? 'on' : ''}" data-act="tx-type" data-v="${v}">${l}</button>`).join('')}</div>
        <div class="search"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10 4a6 6 0 1 0 3.7 10.7l4.8 4.8 1.4-1.4-4.8-4.8A6 6 0 0 0 10 4Zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z"/></svg>
          <input type="search" id="tx-search" placeholder="Search notes, categories, people" value="${esc(ui.txSearch)}" aria-label="Search transactions"></div>
        ${catList.length ? `<div class="chips"><button class="chip ${!ui.txCat ? 'on' : ''}" data-act="tx-cat" data-v="">All categories</button>${catList.map((c) => `<button class="chip ${ui.txCat === c ? 'on' : ''}" data-act="tx-cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      </div>
      <div id="tx-list">${list.length ? Object.entries(byDay).map(([day, items]) => {
        const dayNet = items.reduce((a, t) => a + (t.type === 'income' ? t.base : -t.base), 0);
        return `<div class="day-head"><span>${esc(parseDate(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</span><span class="num">${dayNet >= 0 ? '+' : '−'}${esc(fmt(Math.abs(dayNet)))}</span></div>
          <div class="list">${items.map(txRow).join('')}</div>`;
      }).join('') : `<div class="card" style="margin-top:14px">${emptyState('💸', q || ui.txCat || ui.txType !== 'all' ? 'Nothing matches these filters.' : 'No transactions in ' + esc(monthLabel(ui.month)) + '.', '<button class="btn primary" data-act="add-tx">Add transaction</button>')}</div>`}</div>`;
  }

  function viewShopping() {
    const s = S();
    const items = db.shop;
    const done = items.filter((i) => i.done);
    const groups = {};
    items.filter((i) => !i.done).forEach((i) => (groups[i.aisle || 'Other'] = groups[i.aisle || 'Other'] || []).push(i));
    const order = (a) => { const i = s.aisles.indexOf(a); return i < 0 ? 999 : i; };
    const item = (i) => `<div class="shop-item ${i.done ? 'done' : ''}">
      <button class="check ${i.done ? 'on' : ''}" data-act="toggle-shop" data-id="${esc(i.id)}" aria-label="${i.done ? 'Uncheck' : 'Check'} ${esc(i.name)}" aria-pressed="${i.done}"><span></span></button>
      <button class="name-btn" data-act="edit-shop" data-id="${esc(i.id)}"><span class="name">${esc(i.name)}</span></button>
      ${i.qty ? `<span class="qty">${esc(i.qty)}</span>` : ''}
    </div>`;
    return `
      <div class="stack" style="margin-top:8px">
        <form class="quick-add add-bar" id="quick-add" autocomplete="off">
          <input name="q" placeholder="Add an item… e.g. 2 Milk" aria-label="Add item" enterkeyhint="done">
          <button class="add-go" type="submit" aria-label="Add item"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
        </form>
        ${items.length ? (() => { const C = 2 * Math.PI * 22; const f = done.length / items.length; return `<div class="card shop-progress">
          <svg class="ring" viewBox="0 0 52 52" aria-hidden="true"><circle class="bg" cx="26" cy="26" r="22"/><circle class="fg" cx="26" cy="26" r="22" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}"/></svg>
          <div style="flex:1"><b>${items.length - done.length ? `${items.length - done.length} left to buy` : 'Everything is in the cart 🎉'}</b><span class="small muted">${done.length} of ${items.length} in the cart</span></div></div>`; })() : ''}
      </div>
      ${items.length ? '' : `<div class="card" style="margin-top:14px">${emptyState('🛒', 'Your list is empty.<br><span class="small">Type above and press Enter. Items are sorted by aisle automatically.</span>')}</div>`}
      ${Object.keys(groups).sort((a, b) => order(a) - order(b)).map((g) => `<div class="section-title">${esc(g)}</div><div class="list">${groups[g].map(item).join('')}</div>`).join('')}
      ${done.length ? `<div class="section-title">✅ In the cart</div><div class="list">${done.map(item).join('')}</div>
        <div class="shop-actions" style="margin-top:14px">
          <button class="btn soft" data-act="clear-shop">Clear ${done.length}</button>
          <button class="btn primary" data-act="log-shop">Log as expense</button>
        </div>` : ''}`;
  }

  function sparkline(values) {
    if (values.length < 2) return '<svg class="spark" viewBox="0 0 96 40"></svg>';
    const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
    const pts = values.map((v, i) => [4 + (i * 88) / (values.length - 1), 36 - ((v - min) / span) * 32]);
    const last = pts[pts.length - 1];
    return `<svg class="spark" viewBox="0 0 96 40" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((p) => p.join(',')).join(' ')}"/><circle cx="${last[0]}" cy="${last[1]}" r="3.5" fill="currentColor" stroke="var(--surface)" stroke-width="2"/></svg>`;
  }
  function viewHealth() {
    const s = S();
    const meds = db.meds.filter((m) => !ui.member || m.member === ui.member).sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name));
    const groups = labGroups(ui.member);
    return `
      <div class="stack" style="margin-top:8px">
        <div class="chips"><button class="chip ${!ui.member ? 'on' : ''}" data-act="member" data-v="">Everyone</button>${s.members.map((m) => `<button class="chip ${ui.member === m ? 'on' : ''}" data-act="member" data-v="${esc(m)}">${esc(m)}</button>`).join('')}</div>
        <div class="seg full lg">${[['meds', '💊 Medications'], ['labs', '🩸 Test results']].map(([v, l]) => `<button class="${ui.healthTab === v ? 'on' : ''}" data-act="health-tab" data-v="${v}">${l}</button>`).join('')}</div>
      </div>
      <div style="margin-top:14px">
      ${ui.healthTab === 'meds' ? (meds.length ? `<div class="cards">${meds.map((m) => {
        const due = m.refillDate ? daysUntil(m.refillDate) : null;
        return `<button class="card med-card ${m.active ? '' : 'inactive'}" data-act="edit-med" data-id="${esc(m.id)}">
          <span class="ico">💊</span>
          <span style="flex:1;min-width:0"><div class="title">${esc(m.name)}${m.dose ? ` <span class="muted" style="font-weight:500">${esc(m.dose)}</span>` : ''}</div>
          <div class="sub">${esc(m.member)} · ${esc(m.schedule || '')}${m.times ? ' · ' + esc(m.times) : ''}</div>
          <div class="tags">${m.active ? '<span class="tag good">● Active</span>' : '<span class="tag">Stopped</span>'}
            ${due !== null && m.active ? `<span class="tag ${due <= 3 ? 'bad' : due <= 7 ? 'warn' : ''}">${due < 0 ? '⚠ Refill overdue' : due === 0 ? '⚠ Refill today' : `Refill in ${due} day${due > 1 ? 's' : ''}`}</span>` : ''}
            ${m.notes ? `<span class="tag">${esc(m.notes)}</span>` : ''}</div></span></button>`;
      }).join('')}</div>` : `<div class="card">${emptyState('💊', 'No medications yet.', '<button class="btn primary" data-act="add-med">Add medication</button>')}</div>`)
      : (groups.length ? `<div class="cards">${groups.map((g) => {
        const last = g[g.length - 1];
        const prev = g[g.length - 2];
        const [cls, label] = labStatus(last);
        const delta = prev ? last.value - prev.value : null;
        return `<button class="card lab-card" data-act="lab-detail" data-key="${esc(last.member + '|' + last.test)}">
          <span><div class="title">${esc(last.test)}</div><div class="small muted">${esc(last.member)} · ${esc(parseDate(last.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }))}</div></span>
          ${sparkline(g.map((x) => x.value))}
          <span><span class="val num">${esc(last.value)}<small>${esc(last.unit || '')}</small></span>
            <div class="tags" style="margin-top:4px">${label ? `<span class="tag ${cls}">${label}</span>` : ''}${delta !== null && delta !== 0 ? `<span class="tag">${delta > 0 ? '↑' : '↓'} ${esc(Math.abs(Math.round(delta * 100) / 100))} vs last</span>` : ''}</div></span>
        </button>`;
      }).join('')}</div>` : `<div class="card">${emptyState('🩸', 'No test results yet.<br><span class="small">Add blood tests, blood pressure or weight to see trends.</span>', '<button class="btn primary" data-act="add-lab">Add result</button>')}</div>`)}
      </div>`;
  }
  function labDetail(key) {
    const [member, test] = key.split('|');
    const rows = db.labs.filter((l) => l.member === member && l.test === test).sort((a, b) => a.date.localeCompare(b.date));
    if (!rows.length) return;
    const last = rows[rows.length - 1];
    const hasLow = rows.some((r) => r.refLow !== ''), hasHigh = rows.some((r) => r.refHigh !== '');
    openSheet({
      title: `${test} · ${member}`,
      noFooter: true,
      body: `
        <div class="card">
          <div class="small muted" style="margin-bottom:6px">${esc(last.unit || 'Value')}${hasLow || hasHigh ? ' · shaded band = normal range' : ''}</div>
          <div class="chart-box"><canvas id="lab-chart" role="img" aria-label="${esc(test)} trend"></canvas></div>
        </div>
        <div class="card" style="padding:8px 14px"><table class="table"><thead><tr><th>Date</th><th class="r">Value</th><th>Status</th></tr></thead><tbody>
          ${rows.slice().reverse().map((r) => { const [c, l] = labStatus(r); return `<tr data-act="edit-lab" data-id="${esc(r.id)}" style="cursor:pointer"><td>${esc(r.date)}</td><td class="r num"><b>${esc(r.value)}</b> ${esc(r.unit || '')}</td><td>${l ? `<span class="tag ${c}">${l}</span>` : ''}</td></tr>`; }).join('')}
        </tbody></table><p class="hint">Tap a row to edit it.</p></div>
        <button type="button" class="btn primary block" data-act="add-lab-same">Add new ${esc(test)} result</button>`,
      onOpen(form) {
        $('[data-act=add-lab-same]', form).onclick = () => { $('#sheet').close(); labForm(null, { test, member, unit: last.unit, refLow: last.refLow, refHigh: last.refHigh }); };
        $$('tr[data-act=edit-lab]', form).forEach((tr) => { tr.onclick = () => { const r = db.labs.find((x) => x.id === tr.dataset.id); $('#sheet').close(); labForm(r); }; });
        const labels = rows.map((r) => parseDate(r.date).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }));
        const band = css('--good-soft');
        const o = baseChartOpts();
        o.plugins.tooltip.filter = (i) => i.datasetIndex === 2;
        o.plugins.tooltip.callbacks = { title: (i) => rows[i[0].dataIndex].date, label: (c) => ` ${c.parsed.y} ${last.unit || ''}  ${labStatus(rows[c.dataIndex])[1]}` };
        mountChart('lab', $('#lab-chart', form), {
          type: 'line',
          data: {
            labels,
            datasets: [
              { data: rows.map((r) => (r.refHigh === '' ? null : r.refHigh)), borderWidth: 0, pointRadius: 0, fill: hasLow ? '+1' : 'origin', backgroundColor: band, spanGaps: true, hidden: !hasHigh, order: 3 },
              { data: rows.map((r) => (r.refLow === '' ? null : r.refLow)), borderWidth: 0, pointRadius: 0, spanGaps: true, hidden: !hasLow, order: 2 },
              { label: test, data: rows.map((r) => r.value), borderColor: css('--income'), backgroundColor: css('--income'), borderWidth: 2, tension: 0.25, pointRadius: 4, pointHoverRadius: 6, pointBorderColor: css('--surface'), pointBorderWidth: 2, order: 0 },
            ],
          },
          options: o,
        });
      },
    });
  }

  function viewSettings() {
    const s = S();
    const last = config.lastSync ? new Date(config.lastSync).toLocaleString() : 'never';
    return `
      <div class="stack" style="margin-top:8px">
        <section class="card">
          <div class="card-head"><h2>📄 Google Sheets</h2><span class="tag ${config.url ? 'good' : 'warn'}">${config.url ? '● Connected' : 'Not connected'}</span></div>
          <form id="conn-form" class="stack">
            ${field('Apps Script web app URL', `<input name="url" type="url" value="${esc(config.url)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off">`)}
            ${field('Passcode (optional)', `<input name="token" type="password" value="${esc(config.token)}" autocomplete="off">`, 'Only needed if you ran setPasscode() in the script.')}
            <div class="grid-2"><button class="btn" type="button" data-act="sync-now">Sync now</button><button class="btn primary" type="submit">Save & connect</button></div>
            <div class="small muted">Last sync: ${esc(last)}${queue.length ? ` · ${queue.length} change(s) waiting` : ''}</div>
          </form>
          <details style="margin-top:12px"><summary style="cursor:pointer;font-weight:600">How to set it up (5 minutes)</summary>
            <ol class="steps" style="margin-top:10px">
              <li>Create a new Google Sheet (e.g. “Family Hub”).</li>
              <li>Open <b>Extensions → Apps Script</b>, delete the sample code and paste <a href="apps-script/Code.gs" target="_blank" rel="noopener">Code.gs</a>.</li>
              <li>Click <b>Deploy → New deployment → Web app</b>. Execute as <b>Me</b>, access <b>Anyone</b>.</li>
              <li>Authorise, copy the <code>/exec</code> URL and paste it above.</li>
              <li>Open the app on your partner's phone and paste the same URL. Tabs are created automatically.</li>
            </ol></details>
        </section>

        <section class="card">
          <div class="card-head"><h2>📲 iPhone: triple-tap to add</h2></div>
          <p class="small muted" style="margin:0 0 12px">Triple-tap the back of your iPhone, type the amount and what you bought, and it's saved to the sheet. The category is picked from your words (“bread” → Groceries).</p>
          ${config.url ? `<div class="field"><span>Your script link</span>
              <div class="quick-add"><input readonly value="${esc(config.url)}" aria-label="Script link"><button type="button" class="btn soft" data-act="copy" data-v="${esc(config.url)}">Copy</button></div></div>`
            : '<p class="small" style="color:var(--warn)">Connect Google Sheets above first.</p>'}
          <details style="margin-top:14px"><summary>Build the shortcut (4 actions)</summary>
            <ol class="steps" style="margin-top:10px">
              <li>Open <b>Shortcuts</b> → <b>+</b>. Name it <b>Add expense</b>.</li>
              <li><b>Ask for Input</b> → Input Type <b>Number</b>, Prompt <i>How much?</i></li>
              <li><b>Ask for Input</b> → Input Type <b>Text</b>, Prompt <i>What did you buy?</i></li>
              <li><b>Get Contents of URL</b> → paste your script link. Tap <b>›</b>: Method <b>POST</b>, Request Body <b>JSON</b>, then add 5 <b>Text</b> fields:
                <br><code>action</code> → <code>quickAdd</code>
                <br><code>reply</code> → <code>text</code>
                <br><code>token</code> → your passcode
                <br><code>amount</code> → long-press, choose <i>Provided Input</i> (How much?)
                <br><code>note</code> → <i>Provided Input</i> (What did you buy?)</li>
              <li><b>Show Notification</b> → set it to <i>Contents of URL</i>. You'll see “✅ Added USD 4.5 · Groceries · Bread”.</li>
              <li>iPhone <b>Settings → Accessibility → Touch → Back Tap → Triple Tap</b> → <b>Add expense</b>.</li>
            </ol>
            <p class="hint" style="margin-top:10px">Optional extra fields: <code>category</code> (e.g. Fuel), <code>currency</code> (e.g. LBP), <code>member</code>, <code>type</code> = <code>income</code>. Built it once? Share it to your partner's iPhone: long-press the shortcut → Share → Copy iCloud Link.</p>
          </details>
        </section>

        <section class="card">
          <div class="card-head"><h2>👨‍👩‍👧 Family & money</h2></div>
          <form id="prefs-form" class="stack">
            ${field('Family members', `<input name="members" value="${esc(s.members.join(', '))}">`, 'Comma separated. Used for “who paid” and health records.')}
            <div class="form-row">
              ${field('Main currency', `<input name="currency" value="${esc(s.currency)}" maxlength="3" style="text-transform:uppercase">`)}
              ${field('Monthly budget', `<input name="budget" inputmode="decimal" value="${esc(s.budget)}">`)}
            </div>
            <div class="form-row">
              ${field('Second currency', `<input name="altCurrency" value="${esc(s.altCurrency || '')}" maxlength="3" style="text-transform:uppercase" placeholder="none">`)}
              ${field(`Rate (1 ${s.currency} =)`, `<input name="altRate" inputmode="decimal" value="${esc(s.altRate || '')}">`)}
            </div>
            ${field('Expense categories', `<textarea name="expenseCats" rows="5">${esc(s.expenseCats.join('\n'))}</textarea>`, 'One per line. Start with an emoji for an icon.')}
            ${field('Income categories', `<textarea name="incomeCats" rows="3">${esc(s.incomeCats.join('\n'))}</textarea>`)}
            ${field('Shopping aisles', `<textarea name="aisles" rows="4">${esc(s.aisles.join('\n'))}</textarea>`)}
            <button class="btn primary block" type="submit">Save preferences</button>
            <p class="hint" style="margin:0">Preferences are stored in the <code>Settings</code> tab, so every phone shares them.</p>
          </form>
        </section>

        <section class="card">
          <div class="card-head"><h2>🎨 Appearance</h2></div>
          <div class="seg full">${[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button class="${config.theme === v ? 'on' : ''}" data-act="theme" data-v="${v}">${l}</button>`).join('')}</div>
        </section>

        <section class="card">
          <div class="card-head"><h2>💾 Backup</h2></div>
          <div class="grid-2"><button class="btn" data-act="export">Export JSON</button><button class="btn" data-act="export-csv">Export CSV</button></div>
          ${!config.url && !db.tx.length ? '<button class="btn block" style="margin-top:10px" data-act="demo">Load sample data</button>' : ''}
        </section>
        <p class="small muted" style="text-align:center">Family Hub v6 · data lives in your own Google Sheet</p>
      </div>`;
  }
  function afterSettings() {
    $('#conn-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const url = f.url.value.trim();
      if (url && !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) { toast('That does not look like an Apps Script URL'); return; }
      config.url = url;
      config.token = f.token.value;
      saveConfig();
      if (!url) { setStatus('local'); toast('Disconnected – data stays on this phone'); render(); return; }
      // push local settings & data the first time we connect
      if (!config.connectedOnce) {
        queue.push(...Object.entries(db.settings).map(([k, v]) => ({ op: 'upsert', sheet: 'Settings', row: { id: k, value: JSON.stringify(v), updatedAt: Date.now() } })));
        config.connectedOnce = true;
        saveConfig();
      }
      const ok = await sync({ silent: false });
      if (ok) render();
    };
    $('#prefs-form').onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const lines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
      const cur = f.currency.value.trim().toUpperCase() || 'USD';
      saveSettings({
        members: f.members.value.split(',').map((x) => x.trim()).filter(Boolean),
        currency: cur,
        budget: num(f.budget.value),
        altCurrency: f.altCurrency.value.trim().toUpperCase(),
        altRate: num(f.altRate.value),
        expenseCats: lines(f.expenseCats.value),
        incomeCats: lines(f.incomeCats.value),
        aisles: lines(f.aisles.value),
      });
      toast('Preferences saved');
    };
  }

  /* ================= Render ================= */
  function render() {
    const v = ui.view;
    const hr = new Date().getHours();
    const greet = hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    const left = db.shop.filter((i) => !i.done).length;
    const kickers = {
      dashboard: `${greet} · ${new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`,
      money: 'Income & expenses',
      shopping: left ? `${left} item${left > 1 ? 's' : ''} to buy` : 'All done',
      health: 'Medications & test results',
      settings: 'Sync & preferences',
    };
    $('#page-title').textContent = TITLES[v];
    $('#page-kicker').textContent = kickers[v] || '';
    $$('.tab').forEach((t) => t.classList.toggle('on', t.dataset.nav === v));
    const badge = $('#badge-shop');
    const n = db.shop.filter((i) => !i.done).length;
    badge.hidden = !n;
    badge.textContent = n;
    if ($('#sheet').open && v === ui._lastView) { /* keep the open sheet; refresh view behind it */ }
    const view = $('#view');
    const scroll = window.scrollY;
    const focused = document.activeElement && document.activeElement.id;
    const caret = focused && document.activeElement.selectionStart;
    view.innerHTML = ({ dashboard: viewDashboard, money: viewMoney, shopping: viewShopping, health: viewHealth, settings: viewSettings })[v]();
    if (v === ui._lastView) window.scrollTo(0, scroll);
    ui._lastView = v;
    if (focused && document.getElementById(focused)) {
      const el = document.getElementById(focused);
      el.focus();
      try { el.setSelectionRange(caret, caret); } catch { /* not a text input */ }
    }
    if (v === 'dashboard') afterDashboard();
    if (v === 'settings') afterSettings();
    if (v === 'shopping') {
      $('#quick-add').onsubmit = (e) => {
        e.preventDefault();
        const input = e.target.q;
        const text = input.value.trim();
        if (!text) return;
        const { name, qty } = parseQuick(text);
        const existing = db.shop.find((i) => i.name.toLowerCase() === name.toLowerCase());
        if (existing) upsert('shop', { ...existing, done: false, qty: qty || existing.qty });
        else upsert('shop', { id: uid(), name, qty, aisle: guessAisle(name), done: false, addedBy: '' });
        $('#quick-add input').focus();
      };
    }
    if (v === 'money') {
      $('#tx-search').oninput = (e) => { ui.txSearch = e.target.value; render(); };
    }
  }

  function go(view) {
    ui.view = view;
    render();
    window.scrollTo(0, 0);
    try { history.replaceState(null, '', '#' + view); } catch { /* sandboxed */ }
  }

  /* ================= Events ================= */
  document.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) { go(nav.dataset.nav); return; }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const id = a.dataset.id;
    switch (a.dataset.act) {
      case 'month': ui.month = addMonths(ui.month, Number(a.dataset.d)); render(); break;
      case 'trend': ui.trendN = Number(a.dataset.n); render(); break;
      case 'add-tx': txForm(); break;
      case 'edit-tx': txForm(db.tx.find((t) => t.id === id)); break;
      case 'tx-type': ui.txType = a.dataset.v; render(); break;
      case 'tx-cat': ui.txCat = a.dataset.v; render(); break;
      case 'toggle-shop': { const it = db.shop.find((i) => i.id === id); if (it) { upsert('shop', { ...it, done: !it.done }); if (navigator.vibrate) navigator.vibrate(10); } break; }
      case 'edit-shop': shopForm(db.shop.find((i) => i.id === id)); break;
      case 'clear-shop': db.shop.filter((i) => i.done).forEach((i) => remove('shop', i.id)); toast('Cleared'); break;
      case 'log-shop': logPurchase(); break;
      case 'member': ui.member = a.dataset.v; render(); break;
      case 'health-tab': ui.healthTab = a.dataset.v; render(); break;
      case 'health-labs': ui.healthTab = 'labs'; go('health'); break;
      case 'add-med': medForm(); break;
      case 'edit-med': medForm(db.meds.find((m) => m.id === id)); break;
      case 'add-lab': labForm(); break;
      case 'lab-detail': labDetail(a.dataset.key); break;
      case 'sync-now': sync({ silent: false }); break;
      case 'theme':
        config.theme = a.dataset.v; saveConfig();
        if (config.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = config.theme;
        render(); break;
      case 'export': download('family-hub-backup.json', JSON.stringify(db, null, 2), 'application/json'); break;
      case 'export-csv': {
        const head = ['date', 'type', 'amount', 'currency', 'base', 'category', 'member', 'note'];
        const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        download('family-hub-transactions.csv', [head.join(','), ...db.tx.map((t) => head.map((h) => csvCell(t[h])).join(','))].join('\n'), 'text/csv');
        break;
      }
      case 'demo': loadDemo(); break;
      case 'copy': {
        const text = a.dataset.v;
        const done = () => toast('Copied');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => { a.previousElementSibling.select(); document.execCommand('copy'); done(); });
        else { a.previousElementSibling.select(); document.execCommand('copy'); done(); }
        break;
      }
      default: break;
    }
  });
  $('#fab').addEventListener('click', () => {
    if (ui.view === 'shopping') { const i = $('#quick-add input'); if (i) { i.focus(); i.scrollIntoView({ block: 'center' }); } return; }
    if (ui.view === 'health') { ui.healthTab === 'labs' ? labForm() : medForm(); return; }
    txForm();
  });
  $('#sync-pill').addEventListener('click', () => (config.url ? sync({ silent: false }) : go('settings')));

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function loadDemo() {
    const s = S();
    const m0 = today().slice(0, 7);
    const rnd = (a, b) => Math.round(a + Math.random() * (b - a));
    for (let k = 5; k >= 0; k--) {
      const mk = addMonths(m0, -k);
      const lastDay = k === 0 ? Number(today().slice(8, 10)) : 28;
      const d = (n) => `${mk}-${pad(Math.min(n, lastDay))}`;
      upsertQuiet('tx', { id: uid(), type: 'income', amount: 3200, currency: s.currency, base: 3200, category: s.incomeCats[0], date: d(1), member: s.members[0], note: 'Monthly salary' });
      if (k % 2 === 0) upsertQuiet('tx', { id: uid(), type: 'income', amount: rnd(300, 700), currency: s.currency, category: s.incomeCats[1], date: d(15), member: s.members[1] || '', note: 'Design project' });
      upsertQuiet('tx', { id: uid(), type: 'expense', amount: 900, currency: s.currency, base: 900, category: s.expenseCats[1], date: d(2), member: s.members[0], note: 'Rent' });
      upsertQuiet('tx', { id: uid(), type: 'expense', amount: rnd(90, 160), currency: s.currency, category: s.expenseCats[2], date: d(5), member: s.members[0], note: 'Electricity & generator' });
      upsertQuiet('tx', { id: uid(), type: 'expense', amount: 45, currency: s.currency, base: 45, category: s.expenseCats[3], date: d(6), member: s.members[1] || '', note: 'Internet' });
      [3, 10, 17, 24].forEach((day) => upsertQuiet('tx', { id: uid(), type: 'expense', amount: rnd(70, 140), currency: s.currency, category: s.expenseCats[0], date: d(day), member: s.members[day % 2], note: 'Weekly groceries' }));
      upsertQuiet('tx', { id: uid(), type: 'expense', amount: rnd(60, 120), currency: s.currency, category: s.expenseCats[5], date: d(12), member: s.members[0], note: 'Fuel' });
      upsertQuiet('tx', { id: uid(), type: 'expense', amount: rnd(40, 150), currency: s.currency, category: s.expenseCats[6], date: d(20), member: s.members[1] || '', note: 'Dinner out' });
      upsertQuiet('tx', { id: uid(), type: 'expense', amount: rnd(20, 60), currency: s.currency, category: s.expenseCats[7], date: d(8), member: s.members[0], note: 'Pharmacy' });
    }
    ['2 Milk', 'Eggs x12', 'Tomatoes', 'Pita bread', '1 kg Chicken', 'Rice', 'Dish soap', 'Bananas'].forEach((q, i) => {
      const { name, qty } = parseQuick(q);
      upsertQuiet('shop', { id: uid(), name, qty, aisle: guessAisle(name), done: i > 5 });
    });
    const p = s.members[0];
    upsertQuiet('meds', { id: uid(), member: p, name: 'Vitamin D3', dose: '5000 IU', schedule: 'Once daily', times: '08:00', startDate: addMonths(m0, -4) + '-01', refillDate: ymd(new Date(Date.now() + 4 * 864e5)), active: true, notes: 'With breakfast' });
    upsertQuiet('meds', { id: uid(), member: s.members[1] || p, name: 'Iron', dose: '65 mg', schedule: 'Once daily', times: '20:00', startDate: addMonths(m0, -2) + '-10', refillDate: '', active: true, notes: '' });
    [[-10, 18, 5.9, 212], [-6, 24, 5.7, 198], [-3, 31, 5.5, 186], [0, 38, 5.4, 179]].forEach(([mo, vd, a1c, chol]) => {
      const date = addMonths(m0, mo) + '-01';
      upsertQuiet('labs', { id: uid(), member: p, test: 'Vitamin D', value: vd, unit: 'ng/mL', refLow: 30, refHigh: 100, date });
      upsertQuiet('labs', { id: uid(), member: p, test: 'HbA1c', value: a1c, unit: '%', refLow: 4, refHigh: 5.6, date });
      upsertQuiet('labs', { id: uid(), member: p, test: 'Total cholesterol', value: chol, unit: 'mg/dL', refLow: 0, refHigh: 200, date });
    });
    persist();
    toast('Sample data loaded');
    go('dashboard');
  }
  function upsertQuiet(kind, row) {
    const now = Date.now();
    if (kind === 'tx' && row.base === undefined) row.base = row.amount;
    const op = { op: 'upsert', sheet: KIND_TO_SHEET[kind], row: { createdAt: now, updatedAt: now, ...row } };
    applyOpLocal(op);
    queue.push(op);
  }

  /* ================= Boot ================= */
  const initial = location.hash.slice(1);
  if (TITLES[initial]) ui.view = initial;
  render();
  setStatus(config.url ? (queue.length ? 'pending' : 'ok') : 'local');
  if (config.url) sync();
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render());
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
