const DB_NAME = 'ExpenseTrackerPWA_DB';
const DB_VERSION = 1;
const CHART_COLORS = ['#0f766e', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d'];

let db = null;
let state = {
  expenses: [],
  categories: [],
  dailyBudgets: {}, // { 'YYYY-MM-DD': number (BHD) }
  settings: {
    dailyBudget: 15.000,
    monthlyBudget: 450.000,
    usdToBhdRate: 0.376
  },
  calendarDate: new Date()
};

function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatBHD(val) {
  return `BHD ${Number(val || 0).toFixed(3)}`;
}

/* ---------------- IndexedDB Setup ---------------- */
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains('expenses')) {
        database.createObjectStore('expenses', { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains('categories')) {
        database.createObjectStore('categories', { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains('dailyBudgets')) {
        database.createObjectStore('dailyBudgets', { keyPath: 'date' });
      }
      if (!database.objectStoreNames.contains('settings')) {
        database.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function dbPut(storeName, item) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function dbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function initData() {
  db = await openDB();
  const [expenses, categories, budgets, settingsList] = await Promise.all([
    dbGetAll('expenses'),
    dbGetAll('categories'),
    dbGetAll('dailyBudgets'),
    dbGetAll('settings')
  ]);

  state.expenses = expenses.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  state.categories = categories;

  if (!state.categories.some(c => c.id === 'none')) {
    const defaultCat = { id: 'none', name: 'None', icon: '🏷️', locked: true };
    await dbPut('categories', defaultCat);
    state.categories.unshift(defaultCat);
  }

  state.dailyBudgets = {};
  budgets.forEach(b => { state.dailyBudgets[b.date] = Number(b.amount); });

  settingsList.forEach(s => {
    if (s.key === 'dailyBudget') state.settings.dailyBudget = Number(s.value);
    if (s.key === 'monthlyBudget') state.settings.monthlyBudget = Number(s.value);
    if (s.key === 'usdToBhdRate') state.settings.usdToBhdRate = Number(s.value);
  });

  // Snapshot today's budget if not already saved
  const today = getTodayKey();
  if (state.dailyBudgets[today] === undefined) {
    state.dailyBudgets[today] = state.settings.dailyBudget;
    await dbPut('dailyBudgets', { date: today, amount: state.settings.dailyBudget });
  }

  renderAll();
}

/* ---------------- Rendering ---------------- */
function getCategory(id) {
  return state.categories.find(c => c.id === id) || { name: 'None', icon: '🏷️' };
}

function renderAll() {
  renderCategorySelect();
  renderToday();
  renderHistory();
  renderCharts();
  renderConfig();
}

function renderCategorySelect() {
  const sel = document.getElementById('expenseCategory');
  sel.innerHTML = state.categories
    .map(c => `<option value="${c.id}">${c.icon} ${c.name}</option>`)
    .join('');
}

function renderToday() {
  const today = getTodayKey();
  const todayItems = state.expenses.filter(e => e.date === today);
  const total = todayItems.reduce((sum, e) => sum + Number(e.amountBHD), 0);
  const budget = state.dailyBudgets[today] ?? state.settings.dailyBudget;
  const pct = budget > 0 ? Math.round((total / budget) * 100) : 0;

  const heroCard = document.getElementById('todayHeroCard');
  heroCard.classList.toggle('over-budget', budget > 0 && total > budget);

  document.getElementById('todayTotal').textContent = formatBHD(total);
  document.getElementById('todayBudgetPct').textContent = `${pct}% of daily budget`;
  document.getElementById('todayBudgetLimit').textContent = `Budget: ${formatBHD(budget)}`;
  document.getElementById('todayProgressBar').style.width = `${Math.min(pct, 100)}%`;

  const listEl = document.getElementById('todayList');
  if (todayItems.length === 0) {
    listEl.innerHTML = `<div class="empty-state">No expenses recorded today.</div>`;
    return;
  }
  listEl.innerHTML = todayItems.map(e => renderExpenseItem(e)).join('');
}

function renderHistory() {
  const listEl = document.getElementById('historyList');
  if (state.expenses.length === 0) {
    listEl.innerHTML = `<div class="empty-state">No expenses yet.</div>`;
    return;
  }
  listEl.innerHTML = state.expenses.map(e => renderExpenseItem(e, true)).join('');
}

function renderExpenseItem(e, showDate = false) {
  const cat = getCategory(e.categoryId);
  const timeStr = new Date(e.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const datePart = showDate ? `${e.date} • ` : '';
  const origTag = e.originalCurrency === 'USD'
    ? `<div class="item-orig">($${Number(e.originalAmount).toFixed(2)})</div>`
    : '';

  return `
    <div class="expense-item">
      <div class="item-left">
        <div class="item-icon">${cat.icon}</div>
        <div>
          <div class="item-title">${e.note || cat.name}</div>
          <div class="item-sub">${datePart}${timeStr} • ${cat.name}</div>
        </div>
      </div>
      <div class="item-right">
        <div class="item-amount">${formatBHD(e.amountBHD)}</div>
        ${origTag}
        <button type="button" class="btn-danger-outline" data-delete-id="${e.id}">Delete</button>
      </div>
    </div>
  `;
}

function renderConfig() {
  document.getElementById('dailyBudgetInput').value = state.settings.dailyBudget.toFixed(3);
  document.getElementById('monthlyBudgetInput').value = state.settings.monthlyBudget.toFixed(3);
  document.getElementById('exchangeRateInput').value = state.settings.usdToBhdRate.toFixed(3);

  const catList = document.getElementById('categoryList');
  catList.innerHTML = state.categories.map(c => `
    <div class="category-item">
      <div class="item-left">
        <span class="item-icon">${c.icon}</span>
        <span class="item-title">${c.name}</span>
      </div>
      ${c.locked ? '<span class="item-sub">Default</span>' : `<button type="button" class="btn-danger-outline" data-delete-cat="${c.id}">Remove</button>`}
    </div>
  `).join('');
}

/* ---------------- Charts & Calendar ---------------- */
function renderCharts() {
  renderPieChart();
  renderLineChart();
  renderCalendar();
}

function renderPieChart() {
  const container = document.getElementById('pieChartContainer');
  const legend = document.getElementById('pieLegend');
  const totals = {};
  let grandTotal = 0;

  state.expenses.forEach(e => {
    totals[e.categoryId] = (totals[e.categoryId] || 0) + Number(e.amountBHD);
    grandTotal += Number(e.amountBHD);
  });

  if (grandTotal <= 0) {
    container.innerHTML = `<div class="empty-state">Add expenses to view category breakdown.</div>`;
    legend.innerHTML = '';
    return;
  }

  let startAngle = 0;
  let paths = '';
  let legendHtml = '';
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);

  entries.forEach(([catId, amount], idx) => {
    const color = CHART_COLORS[idx % CHART_COLORS.length];
    const pct = amount / grandTotal;
    const angle = pct * Math.PI * 2;
    const endAngle = startAngle + angle;
    const x1 = 90 + 75 * Math.cos(startAngle);
    const y1 = 90 + 75 * Math.sin(startAngle);
    const x2 = 90 + 75 * Math.cos(endAngle);
    const y2 = 90 + 75 * Math.sin(endAngle);
    const largeArc = angle > Math.PI ? 1 : 0;

    if (entries.length === 1) {
      paths += `<circle cx="90" cy="90" r="75" fill="${color}" />`;
    } else {
      paths += `<path d="M90,90 L${x1},${y1} A75,75 0 ${largeArc},1 ${x2},${y2} Z" fill="${color}" />`;
    }
    startAngle = endAngle;

    const cat = getCategory(catId);
    legendHtml += `
      <div class="legend-item">
        <span class="legend-dot" style="background:${color}"></span>
        <span>${cat.icon} ${cat.name}: ${(pct * 100).toFixed(1)}%</span>
      </div>
    `;
  });

  container.innerHTML = `<svg width="180" height="180" viewBox="0 0 180 180">${paths}</svg>`;
  legend.innerHTML = legendHtml;
}

function renderLineChart() {
  const container = document.getElementById('lineChartContainer');
  const year = state.calendarDate.getFullYear();
  const month = state.calendarDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const dailyTotals = Array(daysInMonth).fill(0);
  state.expenses.forEach(e => {
    const [y, m, d] = e.date.split('-').map(Number);
    if (y === year && m - 1 === month) {
      dailyTotals[d - 1] += Number(e.amountBHD);
    }
  });

  const maxVal = Math.max(...dailyTotals, state.settings.dailyBudget, 1);
  const w = 320, h = 150, pad = 20;
  const stepX = (w - pad * 2) / Math.max(daysInMonth - 1, 1);

  const points = dailyTotals.map((val, i) => {
    const x = pad + i * stepX;
    const y = h - pad - (val / maxVal) * (h - pad * 2);
    return `${x},${y}`;
  }).join(' ');

  const budgetY = h - pad - (state.settings.dailyBudget / maxVal) * (h - pad * 2);

  container.innerHTML = `
    <svg width="100%" viewBox="0 0 ${w} ${h}">
      <line x1="${pad}" y1="${budgetY}" x2="${w - pad}" y2="${budgetY}" stroke="#dc2626" stroke-dasharray="4 4" stroke-width="1"/>
      <polyline fill="none" stroke="#0f766e" stroke-width="2.5" points="${points}" />
    </svg>
  `;
}

function renderCalendar() {
  const year = state.calendarDate.getFullYear();
  const month = state.calendarDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayKey = getTodayKey();

  document.getElementById('calendarTitle').textContent = state.calendarDate.toLocaleDateString([], { month: 'long', year: 'numeric' });
  const grid = document.getElementById('calendarGrid');
  let html = '';

  for (let i = 0; i < firstDay; i++) {
    html += `<div class="cal-day empty"></div>`;
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const total = state.expenses
      .filter(e => e.date === dateKey)
      .reduce((s, e) => s + Number(e.amountBHD), 0);
    const budget = state.dailyBudgets[dateKey] ?? state.settings.dailyBudget;

    let cls = 'cal-day';
    if (dateKey > todayKey) cls += ' future';
    else if (total > budget) cls += ' over';
    else cls += ' under';
    if (dateKey === todayKey) cls += ' today';

    html += `<div class="${cls}" data-cal-date="${dateKey}" data-cal-total="${total}" data-cal-budget="${budget}">${d}</div>`;
  }
  grid.innerHTML = html;
}

/* ---------------- Events ---------------- */
function updateConversionPreview() {
  const amt = parseFloat(document.getElementById('expenseAmount').value);
  const cur = document.getElementById('expenseCurrency').value;
  const preview = document.getElementById('conversionPreview');

  if (cur === 'USD' && amt > 0) {
    const bhd = amt * state.settings.usdToBhdRate;
    preview.textContent = `≈ ${formatBHD(bhd)} (Rate: ${state.settings.usdToBhdRate})`;
    preview.classList.remove('hidden');
  } else {
    preview.classList.add('hidden');
  }
}

document.getElementById('expenseAmount').addEventListener('input', updateConversionPreview);
document.getElementById('expenseCurrency').addEventListener('change', updateConversionPreview);

document.getElementById('expenseForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawAmt = parseFloat(document.getElementById('expenseAmount').value);
  const cur = document.getElementById('expenseCurrency').value;
  if (!rawAmt || rawAmt <= 0) return;

  const amountBHD = cur === 'USD'
    ? Number((rawAmt * state.settings.usdToBhdRate).toFixed(3))
    : Number(rawAmt.toFixed(3));

  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    date: getTodayKey(),
    timestamp: new Date().toISOString(),
    amountBHD,
    originalCurrency: cur,
    originalAmount: rawAmt,
    usdToBhdRate: state.settings.usdToBhdRate,
    categoryId: document.getElementById('expenseCategory').value || 'none',
    note: document.getElementById('expenseNote').value.trim()
  };

  await dbPut('expenses', item);
  state.expenses.unshift(item);
  e.target.reset();
  updateConversionPreview();
  renderAll();
});

document.addEventListener('click', async (e) => {
  if (e.target.dataset.deleteId) {
    const id = e.target.dataset.deleteId;
    await dbDelete('expenses', id);
    state.expenses = state.expenses.filter(item => item.id !== id);
    renderAll();
  }
  if (e.target.dataset.deleteCat) {
    const id = e.target.dataset.deleteCat;
    await dbDelete('categories', id);
    state.categories = state.categories.filter(c => c.id !== id);
    renderAll();
  }
  if (e.target.dataset.calDate) {
    const { calDate, calTotal, calBudget } = e.target.dataset;
    document.getElementById('calendarDetail').textContent =
      `${calDate}: Spent ${formatBHD(calTotal)} / Budget ${formatBHD(calBudget)}`;
  }
});

document.getElementById('budgetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const daily = parseFloat(document.getElementById('dailyBudgetInput').value) || 0;
  const monthly = parseFloat(document.getElementById('monthlyBudgetInput').value) || 0;
  const rate = parseFloat(document.getElementById('exchangeRateInput').value) || 0.376;

  state.settings = { dailyBudget: daily, monthlyBudget: monthly, usdToBhdRate: rate };
  await Promise.all([
    dbPut('settings', { key: 'dailyBudget', value: daily }),
    dbPut('settings', { key: 'monthlyBudget', value: monthly }),
    dbPut('settings', { key: 'usdToBhdRate', value: rate })
  ]);

  const today = getTodayKey();
  state.dailyBudgets[today] = daily;
  await dbPut('dailyBudgets', { date: today, amount: daily });
  renderAll();
});

document.getElementById('categoryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const icon = document.getElementById('categoryIcon').value.trim();
  const name = document.getElementById('categoryName').value.trim();
  if (!icon || !name) return;

  const newCat = { id: `cat-${Date.now()}`, name, icon, locked: false };
  await dbPut('categories', newCat);
  state.categories.push(newCat);
  e.target.reset();
  renderAll();
});

/* Tabs */
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(s => s.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${target}`).classList.add('active');
  });
});

document.getElementById('prevMonthBtn').addEventListener('click', () => {
  state.calendarDate.setMonth(state.calendarDate.getMonth() - 1);
  renderCharts();
});

document.getElementById('nextMonthBtn').addEventListener('click', () => {
  state.calendarDate.setMonth(state.calendarDate.getMonth() + 1);
  renderCharts();
});

/* Export / Import */
function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

document.getElementById('exportJsonBtn').addEventListener('click', () => {
  const payload = JSON.stringify({
    expenses: state.expenses,
    categories: state.categories,
    dailyBudgets: state.dailyBudgets,
    settings: state.settings
  }, null, 2);
  downloadFile(payload, `expenses-backup-${getTodayKey()}.json`, 'application/json');
});

document.getElementById('exportCsvBtn').addEventListener('click', () => {
  const rows = [['Date', 'Timestamp', 'Category', 'Note', 'Amount (BHD)', 'Original Currency', 'Original Amount']];
  state.expenses.forEach(e => {
    const cat = getCategory(e.categoryId);
    rows.push([e.date, e.timestamp, cat.name, `"${(e.note || '').replace(/"/g, '""')}"`, e.amountBHD, e.originalCurrency, e.originalAmount]);
  });
  downloadFile(rows.map(r => r.join(',')).join('\n'), `expenses-${getTodayKey()}.csv`, 'text/csv');
});

document.getElementById('importJsonInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const data = JSON.parse(text);
  if (Array.isArray(data.expenses)) {
    for (const item of data.expenses) await dbPut('expenses', item);
  }
  if (Array.isArray(data.categories)) {
    for (const cat of data.categories) await dbPut('categories', cat);
  }
  await initData();
  e.target.value = '';
});

/* Online / Offline Indicator & SW Registration */
function updateNetworkBadge() {
  const badge = document.getElementById('offlineStatus');
  if (navigator.onLine) {
    badge.textContent = 'Ready Offline';
    badge.classList.remove('offline');
  } else {
    badge.textContent = 'Offline Mode';
    badge.classList.add('offline');
  }
}

window.addEventListener('online', updateNetworkBadge);
window.addEventListener('offline', updateNetworkBadge);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(console.error);
  });
}

updateNetworkBadge();
initData();
