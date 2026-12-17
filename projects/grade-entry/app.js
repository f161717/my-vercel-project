'use strict';

/* =========================================================
   常數與預設資料
   ========================================================= */
const STORAGE_KEY = 'grade-entry-system-v1';
const GRADES = [1, 3, 5];
const CLASS_COUNT = { 1: 4, 3: 5, 5: 5 };
const MAX_STUDENTS = 30;
const DEFAULT_STUDENT_COUNT = 30;
const CN = ['', '一', '二', '三', '四', '五'];
const CLASS_ROSTER = window.CLASS_ROSTER || {};

function defaultRules() {
  return {
    violationClean: 100,  // 違規 0 次（或加分表現）的分數
    violationWorst: 60,   // 全班違規最多次的分數
    cap: 100,             // 總分上限（含加分）
    passing: 60           // 及格分數
  };
}

/** 預設的範圍換算設定：原始 -25～+3 → 該項分數 75～105。 */
function defaultRange(enabled = false) {
  return { enabled, srcMin: -25, srcMax: 3, dstMin: 75, dstMax: 105 };
}

const RANGE_ITEM_IDS = [
  'g1-a',
  'g3-participation', 'g3-supplies',
  'g5-participation', 'g5-supplies'
];

function makeScheme35(g) {
  return [
    { id: `g${g}-participation`, section: '課堂參與', name: '課堂參與', weight: 30, type: 'score', range: defaultRange(true) },
    { id: `g${g}-supplies`, section: '學習態度', name: '攜帶學用品', weight: 10, type: 'score', range: defaultRange(true) },
    { id: `g${g}-intel`, section: '智能學習成果', name: '智能學習成果', weight: 30, type: 'score', range: defaultRange(false) },
    { id: `g${g}-exam1`, section: '實作表現', name: '考試一', weight: 15, type: 'score', range: defaultRange(false) },
    { id: `g${g}-exam2`, section: '實作表現', name: '考試二', weight: 15, type: 'score', range: defaultRange(false) },
    { id: `g${g}-bonus`, section: '實作表現', name: '加分', weight: 0, type: 'bonus' }
  ];
}

function defaultSchemes() {
  return {
    1: [
      { id: 'g1-a', section: '', name: '成績一', weight: 40, type: 'score', range: defaultRange(true) },
      { id: 'g1-b', section: '', name: '成績二', weight: 30, type: 'score', range: defaultRange(false) },
      { id: 'g1-c', section: '', name: '成績三', weight: 30, type: 'score', range: defaultRange(false) }
    ],
    3: makeScheme35(3),
    5: makeScheme35(5)
  };
}

function rosterStudents(classId) {
  const roster = CLASS_ROSTER[classId];
  if (Array.isArray(roster) && roster.length) {
    return roster.map((row) => ({
      id: `s-${classId}-${row.seat}`,
      seat: Number(row.seat),
      name: String(row.name || ''),
      scores: {}
    }));
  }
  return Array.from({ length: DEFAULT_STUDENT_COUNT }, (_, i) => ({
    id: `s-${classId}-${i + 1}`,
    seat: i + 1,
    name: '',
    scores: {}
  }));
}

function createDefaultState() {
  const classes = {};
  for (const g of GRADES) {
    for (let c = 1; c <= CLASS_COUNT[g]; c++) {
      const id = `${g}-${c}`;
      classes[id] = {
        grade: g,
        name: `${CN[g]}年${CN[c]}班`,
        students: rosterStudents(id)
      };
    }
  }
  return {
    version: 1,
    rules: defaultRules(),
    schemes: defaultSchemes(),
    classes
  };
}

function normalizeRange(range) {
  if (!range || typeof range !== 'object') return null;
  const num = (value, fallback) => {
    if (value === null || value === undefined || String(value).trim() === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    enabled: !!range.enabled,
    srcMin: num(range.srcMin, -25),
    srcMax: num(range.srcMax, 3),
    dstMin: num(range.dstMin, 75),
    dstMax: num(range.dstMax, 105)
  };
}

function normalizeState(input) {
  const def = createDefaultState();
  if (!input || typeof input !== 'object') return def;

  const s = input;
  s.version = 1;
  s.rules = Object.assign({}, def.rules, s.rules || {});

  if (!s.schemes || typeof s.schemes !== 'object') s.schemes = def.schemes;
  for (const g of GRADES) {
    if (!Array.isArray(s.schemes[g]) || s.schemes[g].length === 0) {
      s.schemes[g] = def.schemes[g];
    }
    s.schemes[g] = s.schemes[g].map((it) => ({
      id: String(it.id || `item-${Math.random().toString(36).slice(2, 8)}`),
      section: String(it.section || ''),
      name: String(it.name || '未命名'),
      weight: Number(it.weight) || 0,
      type: ['score', 'violation', 'bonus'].includes(it.type) ? it.type : 'score',
      range: normalizeRange(it.range)
    }));
  }

  if (!s.classes || typeof s.classes !== 'object') s.classes = {};
  for (const id in def.classes) {
    if (!s.classes[id]) {
      s.classes[id] = def.classes[id];
    } else {
      const cls = s.classes[id];
      cls.grade = def.classes[id].grade;
      if (!cls.name) cls.name = def.classes[id].name;
      if (!Array.isArray(cls.students)) cls.students = [];
      cls.students = cls.students.map((st, i) => ({
        id: String(st.id || `s-${id}-${i + 1}`),
        seat: Number(st.seat) || i + 1,
        name: String(st.name || ''),
        scores: (st.scores && typeof st.scores === 'object') ? st.scores : {}
      }));
    }
  }
  migrateParticipation(s);
  migrateRanges(s);
  return s;
}

/**
 * 舊版三／五年級的課堂參與拆成「專注度、發言、團隊互動」三欄，
 * 新版合併成單一「課堂參與 30%」欄位。這裡把舊資料平均後搬到新欄位。
 */
function migrateParticipation(s) {
  for (const g of [3, 5]) {
    const items = s.schemes[g] || [];
    const oldIds = [`g${g}-focus`, `g${g}-speak`, `g${g}-team`];
    const found = oldIds.filter((id) => items.some((it) => it.id === id));
    if (found.length !== 3) continue;

    const newId = `g${g}-participation`;
    const firstIndex = items.findIndex((it) => it.id === oldIds[0]);
    items.splice(firstIndex, 3, {
      id: newId,
      section: '課堂參與',
      name: '課堂參與',
      weight: 30,
      type: 'score'
    });

    for (const cls of Object.values(s.classes)) {
      if (Number(cls.grade) !== g) continue;
      for (const st of cls.students) {
        if (!st.scores) continue;
        const values = oldIds
          .map((id) => parseFloat(st.scores[id]))
          .filter((n) => Number.isFinite(n));
        if (values.length) {
          const avg = values.reduce((a, b) => a + b, 0) / values.length;
          st.scores[newId] = String(Math.round(avg * 100) / 100);
        }
        for (const id of oldIds) delete st.scores[id];
      }
    }
  }
}

/**
 * 為舊資料補上範圍換算設定。
 * 課堂參與／攜帶學用品（三、五年級）與一年級成績一預設啟用 -25～+3 → 75～105；
 * 其他分數欄位預設不啟用，可在設定中自行勾選。
 */
function migrateRanges(s) {
  for (const g of GRADES) {
    for (const item of s.schemes[g] || []) {
      if (item.range) {
        item.range = normalizeRange(item.range);
        continue;
      }
      if (item.type !== 'score') continue;
      item.range = defaultRange(RANGE_ITEM_IDS.includes(item.id));
    }
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    console.warn('讀取本機資料失敗，改用預設值。', err);
    return createDefaultState();
  }
}

let state = loadState();
let ui = { grade: 1, classId: '1-1' };

/**
 * 若某班完全沒有姓名與成績，自動套用 roster.js 的名單。
 * 已有資料的班級不會被覆蓋。
 */
function applyRosterIfBlank() {
  for (const classId in state.classes) {
    const roster = CLASS_ROSTER[classId];
    if (!Array.isArray(roster) || roster.length === 0) continue;
    const cls = state.classes[classId];
    const untouched = cls.students.every((st) =>
      !String(st.name || '').trim() && Object.keys(st.scores || {}).length === 0
    );
    if (untouched) {
      cls.students = roster.map((row) => ({
        id: `s-${classId}-${row.seat}`,
        seat: Number(row.seat),
        name: String(row.name || ''),
        scores: {}
      }));
    }
  }
}

/* =========================================================
   小工具
   ========================================================= */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function uid() {
  return 's-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function average(nums) {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function median(nums) {
  if (!nums.length) return null;
  const arr = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function fmt(n, digits = 2) {
  return n === null || n === undefined || Number.isNaN(n) ? '—' : n.toFixed(digits);
}

function numLabel(n) {
  return Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1);
}

function numAttr(n) {
  return Number.isFinite(Number(n)) ? String(Number(n)) : '';
}

function esc(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function classIdsForGrade(grade) {
  return Object.keys(state.classes)
    .filter((id) => state.classes[id].grade === Number(grade))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function getItems() {
  return state.schemes[ui.grade] || [];
}

function getClass() {
  return state.classes[ui.classId];
}

function getStudents() {
  const cls = getClass();
  return cls ? cls.students : [];
}

function groupSections(items) {
  const sections = [];
  for (const item of items) {
    const name = item.section || '';
    let last = sections[sections.length - 1];
    if (!last || last.name !== name) {
      last = { name, items: [] };
      sections.push(last);
    }
    last.items.push(item);
  }
  return sections;
}

/* =========================================================
   輸入解析與計分
   ========================================================= */
function parseRaw(raw) {
  const s = String(raw === null || raw === undefined ? '' : raw).trim();
  if (!s) return { empty: true, sign: 0, num: null, invalid: false };
  const m = s.match(/^([+-])?\s*(\d+(?:\.\d+)?)$/);
  if (!m) return { empty: false, sign: 0, num: null, invalid: true };
  return {
    empty: false,
    sign: m[1] === '-' ? -1 : m[1] === '+' ? 1 : 0,
    num: parseFloat(m[2]),
    invalid: false
  };
}

function isRangeItem(item) {
  return !!(item && item.type === 'score' && item.range && item.range.enabled);
}

/**
 * 將原始輸入線性換算成該項分數。
 * 例如 -25～+3 → 75～105：-25→75、0→101.8、+3→105。
 * 超出原始範圍仍照同一條公式延伸，最低以 0 分計。
 */
function rangeInfo(item, parsed) {
  if (!isRangeItem(item) || !parsed || parsed.empty || parsed.invalid) return null;
  const r = item.range;
  const raw = parsed.sign === -1 ? -parsed.num : parsed.num;
  const span = r.srcMax - r.srcMin;
  const converted = span > 0
    ? r.dstMin + (raw - r.srcMin) * (r.dstMax - r.dstMin) / span
    : r.dstMin;
  return {
    raw,
    value: Math.max(0, converted),
    outOfRange: raw < r.srcMin || raw > r.srcMax
  };
}

/**
 * 單欄分數：
 * - score：0–100；輸入 +n 視為加分表現，以滿分計。
 *   若啟用範圍換算，則 +n 視為數字 +n，先換算成該項分數。
 * - violation：空白或 0 次 = clean；最多次 = worst；中間線性換算；+n 視為表現良好，以 clean 計。
 * - bonus：回傳原始加分點數，直接加至總分。
 */
function itemScore(item, parsed, ctx) {
  const rules = state.rules;
  if (item.type === 'bonus') {
    if (parsed.empty || parsed.invalid) return null;
    if (parsed.sign === -1) return 0;
    return parsed.num;
  }
  if (item.type === 'violation') {
    if (parsed.empty) return rules.violationClean;
    if (parsed.invalid) return null;
    if (parsed.sign === 1) return rules.violationClean;
    const max = ctx.max[item.id] || 0;
    if (max <= 0) return rules.violationClean;
    const ratio = Math.min(parsed.num, max) / max;
    return rules.violationClean - ratio * (rules.violationClean - rules.violationWorst);
  }
  const range = rangeInfo(item, parsed);
  if (range) return range.value;
  if (parsed.empty || parsed.invalid) return null;
  if (parsed.sign === 1) return 100;
  return clamp(parsed.num, 0, 100);
}

function buildCtx(students, items) {
  const max = {};
  for (const item of items.filter((it) => it.type === 'violation')) {
    let m = 0;
    for (const st of students) {
      const p = parseRaw(st.scores[item.id]);
      if (!p.empty && !p.invalid && p.sign !== 1) m = Math.max(m, p.num);
    }
    max[item.id] = m;
  }
  return { max };
}

function computeRows(students, items) {
  const ctx = buildCtx(students, items);
  const weightSum = items
    .filter((it) => it.type !== 'bonus')
    .reduce((sum, it) => sum + (Number(it.weight) || 0), 0);

  return students.map((st, index) => {
    const scores = {};
    let weighted = 0;
    let bonus = 0;
    let violations = 0;
    let hasData = false;
    let missing = false;

    for (const item of items) {
      const parsed = parseRaw(st.scores[item.id]);
      if (!parsed.empty) hasData = true;

      if (item.type === 'bonus') {
        const b = (parsed.empty || parsed.invalid || parsed.sign === -1) ? 0 : (parsed.num || 0);
        bonus += b;
        scores[item.id] = parsed.empty ? null : b;
        continue;
      }

      const score = itemScore(item, parsed, ctx);
      scores[item.id] = score;
      if (score !== null) weighted += score * (Number(item.weight) || 0);

      if (item.type === 'score') {
        if (parsed.empty || parsed.invalid || score === null) missing = true;
      } else if (item.type === 'violation') {
        if (parsed.invalid) missing = true;
        if (!parsed.empty && parsed.sign !== 1) violations += parsed.num;
      }
    }

    let total = null;
    if (hasData) {
      total = weightSum > 0 ? weighted / weightSum : 0;
      total = clamp(total + bonus, 0, Number(state.rules.cap) || 100);
    }

    return {
      student: st,
      seat: Number(st.seat) || index + 1,
      scores,
      total,
      hasData,
      missing,
      violations,
      bonus
    };
  });
}

/* =========================================================
   儲存與提示
   ========================================================= */
let saveTimer = null;
let lastSavedAt = null;

function saveState() {
  if (syncPending) {
    // 避免用舊資料蓋掉另一分頁的變更：先合併再存
    flushPendingSync();
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    lastSavedAt = new Date();
    renderSaveStatus();
  } catch (err) {
    toast('儲存失敗，瀏覽器空間可能已滿');
    console.error(err);
  }
}

function scheduleSave() {
  if (syncPending) {
    // 他分頁有新資料還沒套用：先把自己正在改的格子記下來，等離開格子再合併寫入
    rememberActiveEdit();
    renderSaveStatus();
    return;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveState, 300);
}

function renderSaveStatus() {
  const el = $('#saveStatus');
  if (!el) return;
  if (syncPending) {
    el.textContent = '另一分頁有新變更，離開這一格後自動同步';
    return;
  }
  if (!lastSavedAt) {
    el.textContent = '資料自動儲存在本機';
    return;
  }
  const p = (n) => String(n).padStart(2, '0');
  el.textContent = `已儲存 ${p(lastSavedAt.getHours())}:${p(lastSavedAt.getMinutes())}`;
}

/* =========================================================
   多分頁：同步、警告、避免互相覆蓋
   ========================================================= */
const TAB_KEY_PREFIX = 'grade-entry-tab-';
const TAB_TTL = 6000;      // 心跳超過 6 秒視為已關閉
const TAB_BEAT = 2000;     // 每 2 秒心跳一次

const myTabId = 'tab-' + Math.random().toString(36).slice(2, 10);
const otherTabs = new Map();   // 其他分頁 id -> 最後心跳時間
let syncPending = false;       // true = 他分頁有變更，等目前編輯中的格子離焦後再套用
const pendingEdits = new Map(); // 延後同步期間自己改過的格子（key = sid|item / sid|__name）

function isEditingCell() {
  const a = document.activeElement;
  return !!(a && a.closest && a.closest('#gradeTable') && a.matches('.score-input, .name-input'));
}

function rememberActiveEdit() {
  const a = document.activeElement;
  if (!a || !a.matches || !a.matches('.score-input, .name-input')) return;
  const edit = {
    sid: a.dataset.sid,
    item: a.classList.contains('score-input') ? a.dataset.item : null,
    isName: a.classList.contains('name-input'),
    value: a.value
  };
  pendingEdits.set(edit.sid + '|' + (edit.isName ? '__name' : edit.item), edit);
}

function applyEditToState(target, edit) {
  for (const classId in target.classes) {
    const st = (target.classes[classId].students || []).find((s) => s.id === edit.sid);
    if (!st) continue;
    if (edit.isName) st.name = edit.value;
    else st.scores[edit.item] = edit.value;
    return true;
  }
  return false;
}

/** 把「最新存檔的資料」載回來，再把自己剛剛在這一頁改的格子套上去，然後存回去。 */
let syncWatch = null;

/** 保險機制：萬一 focusout 沒觸發，每 0.4 秒檢查一次是否已離開編輯中的格子。 */
function ensureSyncWatch() {
  if (syncWatch) return;
  syncWatch = setInterval(() => {
    if (!syncPending) {
      clearInterval(syncWatch);
      syncWatch = null;
      return;
    }
    if (!isEditingCell()) flushPendingSync();
  }, 400);
}

function flushPendingSync() {
  if (!syncPending) return;
  const edits = Array.from(pendingEdits.values());
  pendingEdits.clear();
  syncPending = false;
  if (syncWatch) {
    clearInterval(syncWatch);
    syncWatch = null;
  }
  state = loadState();
  for (const edit of edits) applyEditToState(state, edit);
  saveState();
  renderAll();
  toast('已同步其他分頁的變更');
}

function reloadFromStorage() {
  state = loadState();
  renderAll();
  toast('已同步其他分頁的變更');
}

function showTabWarning(visible) {
  const el = $('#tabWarning');
  if (el) el.hidden = !visible;
}

function pruneOtherTabs() {
  const now = Date.now();
  for (const [id, ts] of otherTabs) {
    if (now - ts > TAB_TTL) otherTabs.delete(id);
  }
  showTabWarning(otherTabs.size > 0);
}

function tabHeartbeat() {
  try {
    localStorage.setItem(TAB_KEY_PREFIX + myTabId, String(Date.now()));
  } catch (err) { /* 無法寫入時略過 */ }
  pruneOtherTabs();
}

function removeMyTab() {
  try { localStorage.removeItem(TAB_KEY_PREFIX + myTabId); } catch (err) { /* ignore */ }
}

function initTabPresence() {
  try {
    const now = Date.now();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(TAB_KEY_PREFIX)) continue;
      const id = key.slice(TAB_KEY_PREFIX.length);
      if (id === myTabId) continue;
      const ts = Number(localStorage.getItem(key));
      if (ts && now - ts <= TAB_TTL) otherTabs.set(id, ts);
    }
  } catch (err) { /* ignore */ }
  tabHeartbeat();
  setInterval(tabHeartbeat, TAB_BEAT);
  window.addEventListener('pagehide', removeMyTab);
}

function onStorageEvent(e) {
  if (e.key === STORAGE_KEY) {
    // 另一個分頁儲存了成績資料
    if (isEditingCell()) {
      syncPending = true;
      rememberActiveEdit();
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      ensureSyncWatch();
      renderSaveStatus();
      return;
    }
    if (syncPending) {
      flushPendingSync();
      return;
    }
    reloadFromStorage();
    return;
  }
  if (e.key && e.key.startsWith(TAB_KEY_PREFIX)) {
    const id = e.key.slice(TAB_KEY_PREFIX.length);
    if (id === myTabId) return;
    if (e.newValue === null) otherTabs.delete(id);
    else otherTabs.set(id, Number(e.newValue) || Date.now());
    pruneOtherTabs();
  }
}

let toastTimer = null;
function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* =========================================================
   畫面渲染
   ========================================================= */
function renderGradeTabs() {
  $('#gradeTabs').innerHTML = GRADES.map((g) => `
    <button class="grade-tab${g === ui.grade ? ' active' : ''}" data-grade="${g}"
      role="tab" aria-selected="${g === ui.grade}" type="button">${CN[g]}年級</button>
  `).join('');
}

function renderClassTabs() {
  const ids = classIdsForGrade(ui.grade);
  $('#classTabs').innerHTML = ids.map((id) => {
    const cls = state.classes[id];
    return `<button class="class-tab${id === ui.classId ? ' active' : ''}" data-class="${id}"
      role="tab" aria-selected="${id === ui.classId}" type="button">${esc(cls.name)}
      <span class="muted" style="font-weight:500">${cls.students.length}人</span></button>`;
  }).join('');
}

function itemHead(item) {
  const badge = item.type === 'bonus' ? '加分' : `${item.weight}%`;
  const range = isRangeItem(item)
    ? `原始 ${numLabel(item.range.srcMin)}～${numLabel(item.range.srcMax)}｜換算 ${numLabel(item.range.dstMin)}～${numLabel(item.range.dstMax)}`
    : '';
  const cls = isRangeItem(item) ? ' range' : '';
  const title = range ? ` title="${esc(range)}"` : '';
  return `<th class="item-head ${item.type}${cls}"${title}>${esc(item.name)}<span class="item-weight">${badge}</span></th>`;
}

function renderTable() {
  const items = getItems();
  const students = getStudents();
  const sections = groupSections(items);
  const hasSections = sections.length > 1 || !!sections[0]?.name;
  const table = $('#gradeTable');
  cellSel = null;

  let html = '<thead>';
  if (hasSections) {
    html += '<tr><th rowspan="2" class="col-seat">座號</th><th rowspan="2" class="col-name">姓名</th>';
    for (const sec of sections) {
      const weight = sec.items.reduce((sum, it) => sum + (Number(it.weight) || 0), 0);
      html += `<th colspan="${sec.items.length}" class="section-head">${esc(sec.name)}
        <span class="section-weight">${weight}%</span></th>`;
    }
    html += '<th rowspan="2" class="col-total">總分</th><th rowspan="2" class="col-del"></th></tr><tr>';
    for (const sec of sections) {
      for (const item of sec.items) html += itemHead(item);
    }
    html += '</tr>';
  } else {
    html += '<tr><th class="col-seat">座號</th><th class="col-name">姓名</th>';
    for (const item of items) html += itemHead(item);
    html += '<th class="col-total">總分</th><th class="col-del"></th></tr>';
  }
  html += '</thead><tbody>';

  if (students.length === 0) {
    html += `<tr><td colspan="${items.length + 4}" class="empty-row">尚無學生，請按「＋ 新增學生」。</td></tr>`;
  }

  students.forEach((st, index) => {
    html += `<tr data-sid="${esc(st.id)}">`;
    html += `<td class="seat">${esc(st.seat || index + 1)}</td>`;
    html += `<td class="name-cell"><input class="name-input" data-sid="${esc(st.id)}"
      value="${esc(st.name)}" placeholder="姓名" aria-label="座號 ${esc(st.seat || index + 1)} 姓名"></td>`;
    for (const item of items) {
      const raw = st.scores[item.id] ?? '';
      html += `<td class="cell ${item.type}">
        <div class="cell-inner">
          <input class="score-input" data-sid="${esc(st.id)}" data-item="${esc(item.id)}"
            value="${esc(raw)}" inputmode="decimal" placeholder="${item.type === 'bonus' ? '+5' : '—'}"
            aria-label="${esc(item.name)}">
          <span class="calc-hint"></span>
        </div>
      </td>`;
    }
    html += '<td class="total-cell"><span class="total">—</span><span class="flags"></span></td>';
    html += `<td class="del-cell"><button class="row-del" data-sid="${esc(st.id)}"
      title="刪除學生" aria-label="刪除學生" type="button">✕</button></td>`;
    html += '</tr>';
  });

  html += '</tbody><tfoot><tr>';
  html += '<td class="seat">平均</td><td class="name-cell">全班</td>';
  for (const item of items) html += `<td class="avg-cell" data-item="${esc(item.id)}">—</td>`;
  html += '<td class="total-cell"><span id="avgTotal">—</span></td><td></td>';
  html += '</tr></tfoot>';

  table.innerHTML = html;
  refreshComputed();
}

function renderLiveSummary(rows) {
  const withData = rows.filter((r) => r.hasData);
  const totals = withData.map((r) => r.total);
  const passing = Number(state.rules.passing) || 60;
  const passCount = withData.filter((r) => r.total >= passing).length;
  const incomplete = withData.filter((r) => r.missing).length;
  const violations = withData.reduce((sum, r) => sum + r.violations, 0);

  const cards = [
    { label: '已輸入', value: `${withData.length}<small> / ${rows.length} 人</small>` },
    { label: '班平均', value: fmt(average(totals), 2) },
    { label: '最高分', value: totals.length ? fmt(Math.max(...totals), 1) : '—' },
    { label: '最低分', value: totals.length ? fmt(Math.min(...totals), 1) : '—' },
    { label: '及格率', value: withData.length ? `${Math.round(passCount / withData.length * 100)}%` : '—' },
    { label: '違規合計', value: `${violations}<small> 次</small>` },
    { label: '未完成', value: `${incomplete}<small> 人</small>` }
  ];
  $('#liveSummary').innerHTML = cards.map((c, i) => `
    <div class="summary-card${i === 1 ? ' accent' : ''}">
      <div class="label">${c.label}</div>
      <div class="value">${c.value}</div>
    </div>
  `).join('');
}

function refreshComputed() {
  const items = getItems();
  const students = getStudents();
  if (!students.length) {
    renderLiveSummary([]);
    return;
  }
  const ctx = buildCtx(students, items);
  const rows = computeRows(students, items);
  const byId = new Map(rows.map((r) => [r.student.id, r]));
  const tbody = $('#gradeTable tbody');

  for (const st of students) {
    const row = byId.get(st.id);
    const tr = tbody.querySelector(`tr[data-sid="${st.id}"]`);
    if (!tr || !row) continue;

    const totalEl = tr.querySelector('.total');
    const flagsEl = tr.querySelector('.flags');
    totalEl.textContent = row.hasData ? fmt(row.total, 2) : '—';
    flagsEl.innerHTML = row.hasData && row.missing ? '<span class="flag">未完成</span>' : '';
    tr.classList.toggle('fail', row.hasData && row.total < (Number(state.rules.passing) || 60));

    for (const item of items) {
      const input = tr.querySelector(`input[data-item="${item.id}"]`);
      if (!input) continue;
      const parsed = parseRaw(st.scores[item.id]);
      const range = rangeInfo(item, parsed);
      const hint = input.parentElement.querySelector('.calc-hint');
      input.classList.toggle('invalid', parsed.invalid);
      input.classList.toggle('out-of-range', !!range && range.outOfRange);
      input.title = '';

      let text = '';
      let invalid = false;
      if (parsed.invalid) {
        text = '格式錯誤';
        invalid = true;
      } else if (range) {
        text = `→ ${fmt(range.value, 1)}` + (range.outOfRange ? '（超出）' : '');
        if (range.outOfRange) {
          input.title = `超出設定範圍 ${numLabel(item.range.srcMin)}～${numLabel(item.range.srcMax)}，已依公式換算`;
        }
      } else if (item.type === 'violation' && !parsed.empty) {
        text = parsed.sign === 1 ? '→ ' + state.rules.violationClean : '→ ' + Math.round(itemScore(item, parsed, ctx));
      } else if (item.type === 'score' && parsed.sign === 1) {
        text = '→ 100';
      } else if (item.type === 'bonus' && !parsed.empty) {
        text = '+' + (Number.isInteger(parsed.num) ? parsed.num : parsed.num.toFixed(1));
      }
      hint.textContent = text;
      hint.classList.toggle('invalid', invalid);
      hint.classList.toggle('out-of-range', !!range && range.outOfRange);
    }
  }

  // 表尾各欄平均
  for (const item of items) {
    const values = rows
      .filter((r) => r.hasData)
      .map((r) => r.scores[item.id])
      .filter((v) => v !== null && v !== undefined && !Number.isNaN(v));
    const cell = document.querySelector(`.avg-cell[data-item="${item.id}"]`);
    if (!cell) continue;
    cell.textContent = values.length ? fmt(average(values), 1) : '—';
    cell.title = values.length
      ? `最高 ${fmt(Math.max(...values), 1)}／最低 ${fmt(Math.min(...values), 1)}`
      : '';
  }

  const totals = rows.filter((r) => r.hasData).map((r) => r.total);
  const avgTotal = $('#avgTotal');
  if (avgTotal) avgTotal.textContent = totals.length ? fmt(average(totals), 2) : '—';

  renderLiveSummary(rows);
}

function renderAll() {
  ui.grade = Number(ui.grade);
  const ids = classIdsForGrade(ui.grade);
  if (!ids.includes(ui.classId)) ui.classId = ids[0];
  if (!ui.classId) return;

  renderGradeTabs();
  renderClassTabs();
  renderTable();
  renderSaveStatus();

  const addBtn = $('#btnAddStudent');
  addBtn.disabled = getStudents().length >= MAX_STUDENTS;
  addBtn.textContent = getStudents().length >= MAX_STUDENTS ? '已達 30 人' : '＋ 新增學生';
}

/* =========================================================
   統計
   ========================================================= */
function gradePill(total) {
  if (total >= 90) return '<span class="grade-pill a">優</span>';
  if (total >= 80) return '<span class="grade-pill b">甲</span>';
  if (total >= 70) return '<span class="grade-pill c">乙</span>';
  if (total >= 60) return '<span class="grade-pill d">丙</span>';
  return '<span class="grade-pill f">丁</span>';
}

function collectStatRows(scope) {
  const grade = ui.grade;
  const items = state.schemes[grade];
  let rows = [];

  if (scope === 'class') {
    rows = computeRows(getStudents(), items).map((r) => ({
      ...r,
      className: getClass().name,
      classId: ui.classId
    }));
  } else {
    for (const classId of classIdsForGrade(grade)) {
      const cls = state.classes[classId];
      const classRows = computeRows(cls.students, items).map((r) => ({
        ...r,
        className: cls.name,
        classId
      }));
      rows = rows.concat(classRows);
    }
  }
  return rows.filter((r) => r.hasData);
}

function renderStats() {
  const scope = $('#statScope').value;
  const grade = ui.grade;
  const items = state.schemes[grade];
  const rows = collectStatRows(scope);
  const totals = rows.map((r) => r.total);
  const passing = Number(state.rules.passing) || 60;
  const passCount = rows.filter((r) => r.total >= passing).length;
  const incomplete = rows.filter((r) => r.missing).length;
  const label = scope === 'class'
    ? `${CN[grade]}年級 · ${getClass().name}`
    : `${CN[grade]}年級 · 全年級（${classIdsForGrade(grade).length} 班）`;

  $('#statMeta').textContent = `${label} · 已輸入 ${rows.length} 人`;

  const cards = [
    ['人數', rows.length],
    ['平均', fmt(average(totals), 2)],
    ['中位數', fmt(median(totals), 2)],
    ['最高', totals.length ? fmt(Math.max(...totals), 1) : '—'],
    ['最低', totals.length ? fmt(Math.min(...totals), 1) : '—'],
    ['及格率', rows.length ? Math.round(passCount / rows.length * 100) + '%' : '—'],
    ['未完成', incomplete]
  ];
  $('#statCards').innerHTML = cards.map(([labelText, value]) => `
    <div class="stat-card"><div class="label">${labelText}</div><div class="value">${value}</div></div>
  `).join('');

  // 分數分布
  const buckets = [
    { label: '90–100', min: 90, max: Infinity, count: 0 },
    { label: '80–89', min: 80, max: 90, count: 0 },
    { label: '70–79', min: 70, max: 80, count: 0 },
    { label: '60–69', min: 60, max: 70, count: 0 },
    { label: '60 以下', min: -Infinity, max: 60, count: 0 }
  ];
  for (const t of totals) {
    const b = buckets.find((x) => t >= x.min && t < x.max);
    if (b) b.count++;
  }
  const maxCount = Math.max(1, ...buckets.map((b) => b.count));
  $('#statDist').innerHTML = buckets.map((b) => `
    <div class="dist-row">
      <span class="dist-label">${b.label}</span>
      <div class="dist-bar"><i style="width:${(b.count / maxCount * 100).toFixed(1)}%"></i></div>
      <span class="dist-count">${b.count} 人</span>
    </div>
  `).join('') + `<div class="muted" style="font-size:12px;margin-top:8px">共 ${rows.length} 人；及格 ${passCount} 人、未及格 ${rows.length - passCount} 人。</div>`;

  // 各項成績
  let itemRows = '';
  for (const item of items) {
    const values = rows.map((r) => r.scores[item.id]).filter((v) => v !== null && v !== undefined && !Number.isNaN(v));
    let note = '';
    if (item.type === 'violation') {
      const v = rows.reduce((sum, r) => sum + (r.violations || 0), 0);
      note = `違規合計 ${v} 次`;
    } else if (item.type === 'bonus') {
      const v = rows.reduce((sum, r) => sum + (r.bonus || 0), 0);
      note = `加分合計 ${fmt(v, 1)} 分`;
    } else {
      note = `比例 ${item.weight}%`;
      if (isRangeItem(item)) {
        note += `（換算 ${numLabel(item.range.dstMin)}–${numLabel(item.range.dstMax)}）`;
      }
    }
    itemRows += `<tr>
      <td class="left">${esc(item.name)}</td>
      <td>${fmt(average(values), 1)}</td>
      <td>${values.length ? fmt(Math.max(...values), 1) : '—'}</td>
      <td>${values.length ? fmt(Math.min(...values), 1) : '—'}</td>
      <td class="left muted">${note}</td>
    </tr>`;
  }
  $('#statItems').innerHTML = `<table class="data-table">
    <thead><tr><th class="left">欄位</th><th>平均</th><th>最高</th><th>最低</th><th class="left">備註</th></tr></thead>
    <tbody>${itemRows || '<tr><td colspan="5" class="muted">尚無資料</td></tr>'}</tbody>
  </table>`;

  // 班級比較（全年級）
  const classesWrap = $('#statClassesWrap');
  if (scope === 'grade') {
    classesWrap.hidden = false;
    const classRows = classIdsForGrade(grade).map((classId) => {
      const cls = state.classes[classId];
      const r = computeRows(cls.students, items).filter((x) => x.hasData);
      const ts = r.map((x) => x.total);
      return {
        name: cls.name,
        count: r.length,
        avg: average(ts),
        pass: r.length ? Math.round(r.filter((x) => x.total >= passing).length / r.length * 100) : null,
        incomplete: r.filter((x) => x.missing).length
      };
    });
    $('#statClasses').innerHTML = `<table class="data-table">
      <thead><tr><th class="left">班級</th><th>已輸入</th><th>平均</th><th>及格率</th><th>未完成</th></tr></thead>
      <tbody>${classRows.map((c) => `<tr>
        <td class="left">${esc(c.name)}</td>
        <td>${c.count}</td>
        <td class="total">${fmt(c.avg, 2)}</td>
        <td>${c.pass === null ? '—' : c.pass + '%'}</td>
        <td>${c.incomplete}</td>
      </tr>`).join('')}</tbody>
    </table>`;
  } else {
    classesWrap.hidden = true;
  }

  // 排名
  const ranked = [...rows].sort((a, b) => b.total - a.total || a.seat - b.seat);
  let rank = 0;
  let previous = null;
  ranked.forEach((r, i) => {
    if (previous === null || r.total !== previous) rank = i + 1;
    previous = r.total;
    r.rank = rank;
  });
  $('#statRank').innerHTML = ranked.length ? `<table class="data-table">
    <thead><tr><th>名次</th>${scope === 'grade' ? '<th class="left">班級</th>' : ''}<th>座號</th><th class="left">姓名</th><th>總分</th><th>等第</th></tr></thead>
    <tbody>${ranked.map((r) => `<tr>
      <td>${r.rank}</td>
      ${scope === 'grade' ? `<td class="left">${esc(r.className)}</td>` : ''}
      <td>${r.seat}</td>
      <td class="left">${esc(r.student.name) || '（未填姓名）'}</td>
      <td class="total">${fmt(r.total, 2)}</td>
      <td>${gradePill(r.total)}</td>
    </tr>`).join('')}</tbody>
  </table>` : '<p class="muted">尚無可排名的資料。</p>';
}

function openStats() {
  $('#statScope').value = 'class';
  renderStats();
  showModal('statsModal');
}

/* =========================================================
   設定
   ========================================================= */
let draft = null;
let settingsTab = 'rules';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function openSettings() {
  draft = { rules: clone(state.rules), schemes: clone(state.schemes) };
  settingsTab = 'rules';
  renderSettings();
  showModal('settingsModal');
}

function rangePreviewText(range) {
  if (!range || !range.enabled) return '未啟用';
  const { srcMin, srcMax, dstMin, dstMax } = range;
  if (![srcMin, srcMax, dstMin, dstMax].every(Number.isFinite)) return '請填數字';
  if (srcMax <= srcMin) return '範圍錯誤';
  const span = srcMax - srcMin;
  const points = [srcMin];
  if (srcMin < 0 && srcMax > 0) points.push(0);
  points.push(srcMax);
  return points.map((raw) => {
    const value = Math.max(0, dstMin + (raw - srcMin) * (dstMax - dstMin) / span);
    const rawText = raw > 0 ? `+${numLabel(raw)}` : numLabel(raw);
    return `${rawText}→${fmt(value, 1)}`;
  }).join('／');
}

function rangeRow(grade, item) {
  const range = item.range || defaultRange(false);
  const disabled = range.enabled ? '' : ' disabled';
  const attrs = `data-grade="${grade}" data-item-id="${esc(item.id)}"`;
  return `<tr data-range-row data-grade="${grade}" data-item-id="${esc(item.id)}">
    <td class="left">${esc(item.name)}</td>
    <td class="center"><input type="checkbox" ${attrs} data-field="rangeEnabled"${range.enabled ? ' checked' : ''}></td>
    <td><input type="number" step="0.1" ${attrs} data-field="rangeSrcMin" value="${numAttr(range.srcMin)}"${disabled}></td>
    <td><input type="number" step="0.1" ${attrs} data-field="rangeSrcMax" value="${numAttr(range.srcMax)}"${disabled}></td>
    <td><input type="number" step="0.1" ${attrs} data-field="rangeDstMin" value="${numAttr(range.dstMin)}"${disabled}></td>
    <td><input type="number" step="0.1" ${attrs} data-field="rangeDstMax" value="${numAttr(range.dstMax)}"${disabled}></td>
    <td class="range-preview muted" data-range-preview>${rangePreviewText(range)}</td>
  </tr>`;
}

function schemeBlock(grade) {
  const items = draft.schemes[grade] || [];
  const sections = groupSections(items);
  let rows = '';

  for (const sec of sections) {
    if (sec.name) {
      const weight = sec.items.reduce((sum, it) => sum + (Number(it.weight) || 0), 0);
      rows += `<tr class="section-row"><td colspan="3">${esc(sec.name)} <span style="font-weight:500">（${weight}%）</span></td></tr>`;
    }
    for (const item of sec.items) {
      const weightCell = item.type === 'bonus'
        ? '<span class="muted">—</span>'
        : `<input type="number" min="0" max="200" step="1" data-grade="${grade}" data-item-id="${esc(item.id)}" data-field="weight" value="${item.weight}">`;
      const typeCell = item.type === 'bonus'
        ? '<span class="tag bonus">加分（加總分）</span>'
        : `<select class="type-select" data-grade="${grade}" data-item-id="${esc(item.id)}" data-field="type">
            <option value="score"${item.type === 'score' ? ' selected' : ''}>分數${isRangeItem(item) ? '（範圍換算）' : '（0–100）'}</option>
            <option value="violation"${item.type === 'violation' ? ' selected' : ''}>違規次數</option>
          </select>`;
      rows += `<tr>
        <td><input class="text-input" data-grade="${grade}" data-item-id="${esc(item.id)}" data-field="name" value="${esc(item.name)}"></td>
        <td>${weightCell}</td>
        <td>${typeCell}</td>
      </tr>`;
    }
  }

  const total = items.filter((it) => it.type !== 'bonus')
    .reduce((sum, it) => sum + (Number(it.weight) || 0), 0);

  const scoreItems = items.filter((it) => it.type === 'score');
  const rangeSection = scoreItems.length ? `
    <div class="range-block">
      <h5>分數範圍換算</h5>
      <p class="muted" style="font-size:12px;margin:4px 0 8px">
        勾選後，輸入的原始分數會先換算成該項分數，再乘上比例。低於 0 分以 0 分計；超出範圍會以橘色標示。
      </p>
      <table class="mini-table range-table">
        <thead><tr>
          <th class="left">欄位</th><th>啟用</th><th>原始最低</th><th>原始最高</th>
          <th>換算最低</th><th>換算最高</th><th class="left">預覽</th>
        </tr></thead>
        <tbody>${scoreItems.map((item) => rangeRow(grade, item)).join('')}</tbody>
      </table>
    </div>` : '';

  return `<div class="scheme-block" data-grade="${grade}">
    <div class="scheme-head">
      <h4>${CN[grade]}年級</h4>
      <span class="weight-sum${total === 100 ? ' ok' : ''}">比例合計 ${total}%</span>
    </div>
    <table class="mini-table">
      <thead><tr><th style="width:45%">欄位名稱</th><th style="width:22%">比例（%）</th><th>輸入方式</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="muted" style="font-size:12px;margin:6px 0 0">
      比例不必剛好 100，系統會依合計比例換算；「違規次數」欄位可輸入 <b>-3</b> 或 <b>3</b> 代表違規 3 次。
    </p>
    ${rangeSection}
  </div>`;
}

function renderSettings() {
  $$('#settingsTabs .tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.tab === settingsTab);
  });

  const body = $('#settingsBody');
  if (settingsTab === 'rules') {
    body.innerHTML = `
      <div class="form-grid">
        <label>違規 0 次（或加分表現）的分數
          <input type="number" min="0" max="100" step="1" data-rule="violationClean" value="${draft.rules.violationClean}">
        </label>
        <label>全班違規最多次的分數
          <input type="number" min="0" max="100" step="1" data-rule="violationWorst" value="${draft.rules.violationWorst}">
        </label>
        <label>總分上限（含加分）
          <input type="number" min="0" max="150" step="1" data-rule="cap" value="${draft.rules.cap}">
        </label>
        <label>及格分數
          <input type="number" min="0" max="100" step="1" data-rule="passing" value="${draft.rules.passing}">
        </label>
      </div>
      <div class="rule-block">
        <h3>違規次數怎麼換算？</h3>
        <ul>
          <li>0 次（或空白）以 <b>${draft.rules.violationClean} 分</b>計算。</li>
          <li>全班最多次以 <b>${draft.rules.violationWorst} 分</b>計算，中間依次數比例線性換算。</li>
          <li>輸入 <code>+5</code> 視為加分表現，該欄以 <b>${draft.rules.violationClean} 分</b>計算。</li>
        </ul>
      </div>
      <div class="rule-block">
        <h3>加分欄怎麼計算？</h3>
        <ul>
          <li>輸入 <code>+5</code> 或 <code>5</code>，直接把 5 分加至總分。</li>
          <li>總分最高為 <b>${draft.rules.cap} 分</b>。</li>
        </ul>
      </div>`;
  } else if (settingsTab === 'g1') {
    body.innerHTML = schemeBlock(1);
  } else if (settingsTab === 'g3') {
    body.innerHTML = schemeBlock(3);
  } else if (settingsTab === 'g5') {
    body.innerHTML = schemeBlock(5);
  }
  updateWeightSums();
}

function updateWeightSums() {
  $$('#settingsBody .scheme-block').forEach((block) => {
    const grade = block.dataset.grade;
    const total = Array.from(block.querySelectorAll('input[data-field="weight"]'))
      .reduce((sum, input) => sum + (parseFloat(input.value) || 0), 0);
    const badge = block.querySelector('.weight-sum');
    if (badge) {
      badge.textContent = `比例合計 ${total}%`;
      badge.classList.toggle('ok', total === 100);
    }
  });
}

function syncRangeRow(row) {
  if (!row) return;
  const enabledEl = row.querySelector('[data-field="rangeEnabled"]');
  const enabled = !!(enabledEl && enabledEl.checked);
  row.querySelectorAll('input[data-field^="range"]').forEach((input) => {
    if (input.dataset.field === 'rangeEnabled') return;
    input.disabled = !enabled;
  });
  const read = (field) => parseFloat(row.querySelector(`[data-field="${field}"]`)?.value);
  const range = {
    enabled,
    srcMin: read('rangeSrcMin'),
    srcMax: read('rangeSrcMax'),
    dstMin: read('rangeDstMin'),
    dstMax: read('rangeDstMax')
  };
  const preview = row.querySelector('[data-range-preview]');
  if (preview) preview.textContent = rangePreviewText(range);
}

/** 把目前設定頁面上的輸入值寫回 draft（切換頁籤或按儲存前都會呼叫）。 */
function readSettingsFields() {
  // 讀取規則
  $$('#settingsBody [data-rule]').forEach((input) => {
    const key = input.dataset.rule;
    const value = parseFloat(input.value);
    if (Number.isFinite(value)) draft.rules[key] = clamp(value, 0, 200);
  });

  // 讀取欄位設定
  $$('#settingsBody [data-item-id]').forEach((input) => {
    const grade = Number(input.dataset.grade);
    const item = (draft.schemes[grade] || []).find((it) => it.id === input.dataset.itemId);
    if (!item) return;
    const field = input.dataset.field;
    if (field === 'name') {
      const value = input.value.trim();
      if (value) item.name = value;
    } else if (field === 'weight') {
      item.weight = Math.max(0, parseFloat(input.value) || 0);
    } else if (field === 'type') {
      item.type = input.value;
    } else if (field === 'rangeEnabled') {
      if (!item.range) item.range = defaultRange(false);
      item.range.enabled = input.checked;
    } else if (field && field.startsWith('range')) {
      if (!item.range) item.range = defaultRange(false);
      const key = field.slice(5);
      const rangeKey = key.charAt(0).toLowerCase() + key.slice(1);
      const value = parseFloat(input.value);
      item.range[rangeKey] = Number.isFinite(value) ? value : null;
    }
  });
}

function saveSettings() {
  readSettingsFields();

  // 驗證範圍換算
  for (const g of GRADES) {
    for (const item of draft.schemes[g] || []) {
      if (item.type !== 'score' || !item.range || !item.range.enabled) continue;
      const r = item.range;
      if (![r.srcMin, r.srcMax, r.dstMin, r.dstMax].every(Number.isFinite)) {
        toast(`${CN[g]}年級「${item.name}」的換算範圍請填寫數字`);
        return;
      }
      if (r.srcMax <= r.srcMin) {
        toast(`${CN[g]}年級「${item.name}」的原始最高必須大於原始最低`);
        return;
      }
      if (r.dstMax < r.dstMin) {
        toast(`${CN[g]}年級「${item.name}」的換算最高不可小於換算最低`);
        return;
      }
      if (r.dstMin < 0) {
        toast(`${CN[g]}年級「${item.name}」的換算最低不可小於 0`);
        return;
      }
    }
  }

  // 驗證比例
  for (const g of GRADES) {
    const items = draft.schemes[g] || [];
    const total = items.filter((it) => it.type !== 'bonus')
      .reduce((sum, it) => sum + (Number(it.weight) || 0), 0);
    if (total <= 0) {
      toast(`${CN[g]}年級的比例合計必須大於 0`);
      return;
    }
  }
  if (draft.rules.violationWorst > draft.rules.violationClean) {
    toast('「違規最多次」的分數不可高於「0 次」的分數');
    return;
  }

  state.rules = draft.rules;
  state.schemes = draft.schemes;
  saveState();
  renderAll();
  hideModal('settingsModal');
  toast('設定已儲存');
}

/* =========================================================
   計分說明
   ========================================================= */
function renderRulesDoc() {
  const r = state.rules;
  $('#rulesBody').innerHTML = `
    <div class="rule-block">
      <h3>一般分數欄</h3>
      <ul>
        <li>未啟用範圍換算時，直接輸入 <code>0</code>–<code>100</code> 的分數。</li>
        <li>未啟用範圍換算時，輸入 <code>+5</code> 代表加分表現，該欄以 100 分計算。</li>
        <li>啟用範圍換算時，依設定將原始分數換算成該項分數（可超過 100），再乘上比例。</li>
      </ul>
    </div>

    <div class="rule-block">
      <h3>分數範圍換算</h3>
      <ul>
        <li>在「設定 → 各年級」中勾選「啟用」後，輸入的原始分數會先換算成該項分數，再乘上比例。</li>
        <li>例如原始 <code>-25</code>～<code>+3</code> 換算 <code>75</code>～<code>105</code>：
          <code>-25 → 75</code>、<code>0 → 101.8</code>、<code>+3 → 105</code>。</li>
        <li>低於 0 分以 0 分計；超出原始範圍會以橘色標示，但仍依同一條公式換算。</li>
      </ul>
    </div>

    <div class="rule-block">
      <h3>違規次數欄</h3>
      <ul>
        <li>在設定中把欄位改成「違規次數」後，輸入 <code>-3</code> 或 <code>3</code> 代表違規 3 次。</li>
        <li><b>0 次或空白</b>：以 <b>${r.violationClean} 分</b>計算。</li>
        <li><b>全班最多次</b>：以 <b>${r.violationWorst} 分</b>計算。</li>
        <li>其他次數依比例線性換算；輸入 <code>+5</code> 視為加分表現，以 <b>${r.violationClean} 分</b>計算。</li>
      </ul>
      <div class="formula">
        範例：全班最多違規 4 次，某生違規 1 次 →
        ${r.violationClean} −（1 ÷ 4）×（${r.violationClean} − ${r.violationWorst}）＝
        <b>${(r.violationClean - (1 / 4) * (r.violationClean - r.violationWorst)).toFixed(1)} 分</b>
      </div>
    </div>

    <div class="rule-block">
      <h3>加分欄</h3>
      <ul>
        <li>輸入 <code>+5</code> 或 <code>5</code>，直接把 5 分加至總分。</li>
        <li>總分最高為 <b>${r.cap} 分</b>；及格分數為 <b>${r.passing} 分</b>。</li>
      </ul>
    </div>

    <div class="rule-block">
      <h3>總分計算</h3>
      <div class="formula">
        總分 ＝ Σ（各欄分數 × 該欄比例）÷ Σ（比例）＋ 加分，最高 ${r.cap} 分。
      </div>
      <ul>
        <li>三／五年級預設比例：課堂參與 30%、學習態度 10%、智能學習成果 30%、實作表現 30%（考試一、考試二各 15%，加分另計）。</li>
        <li>一年級預設三個成績欄 40%／30%／30%，可在設定中調整。</li>
      </ul>
    </div>

    <div class="rule-block">
      <h3>資料保存</h3>
      <ul>
        <li>輸入後會自動儲存在<b>這台電腦的瀏覽器</b>；更換瀏覽器或清除瀏覽器資料會看不到。</li>
        <li>建議定期按「備份」下載 JSON 檔；換電腦時用「還原」匯入。</li>
      </ul>
    </div>`;
}

/* =========================================================
   Modal
   ========================================================= */
function showModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.hidden = false;
  document.body.classList.add('modal-open');
}

function hideModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.hidden = true;
  if ($$('.modal:not([hidden])').length === 0) {
    document.body.classList.remove('modal-open');
  }
}

/* =========================================================
   匯出 / 匯入 / 列印
   ========================================================= */
function gradeLetter(total) {
  if (total >= 90) return '優';
  if (total >= 80) return '甲';
  if (total >= 70) return '乙';
  if (total >= 60) return '丙';
  return '丁';
}

function csvCell(value) {
  const s = String(value === null || value === undefined ? '' : value);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function exportClassCsv() {
  const cls = getClass();
  const items = state.schemes[ui.grade];
  const rows = computeRows(cls.students, items);
  const byId = new Map(rows.map((r) => [r.student.id, r]));

  const header = ['座號', '姓名'];
  for (const item of items) {
    if (isRangeItem(item)) {
      header.push(`${item.name}（原始）`, `${item.name}（換算）`);
    } else {
      header.push(item.name + (item.type === 'bonus' ? '（加分）' : ''));
    }
  }
  header.push('總分', '等第');
  const lines = [header.map(csvCell).join(',')];

  cls.students.forEach((st, index) => {
    const row = byId.get(st.id);
    const cells = [st.seat || index + 1, st.name];
    for (const item of items) {
      if (isRangeItem(item)) {
        const raw = st.scores[item.id] ?? '';
        const range = rangeInfo(item, parseRaw(raw));
        cells.push(raw, range ? fmt(range.value, 2) : '');
      } else {
        cells.push(st.scores[item.id] ?? '');
      }
    }
    cells.push(row && row.hasData ? row.total.toFixed(2) : '');
    cells.push(row && row.hasData ? gradeLetter(row.total) : '');
    lines.push(cells.map(csvCell).join(','));
  });

  const csv = '\uFEFF' + lines.join('\r\n');
  download(`成績_${cls.name}_${today()}.csv`, csv, 'text/csv;charset=utf-8');
  toast(`已匯出 ${cls.name} 成績`);
}

/* ---------- Excel（.xlsx）匯出 ---------- */
function xlsxEsc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function xlsxCol(index) {
  let n = index;
  let name = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    name = String.fromCharCode(65 + m) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function crc32(bytes) {
  if (!crc32.table) {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      table[i] = c >>> 0;
    }
    crc32.table = table;
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    crc = crc32.table[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** 把多個檔案打包成未壓縮的 ZIP（xlsx 就是一種 ZIP）。 */
function zipStore(entries) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;

  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xFFFF;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  const u16 = (n) => [n & 0xFF, (n >>> 8) & 0xFF];
  const u32 = (n) => [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF];

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
    const crc = crc32(data);
    const local = new Uint8Array([
      ...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0),
      ...u16(dosTime), ...u16(dosDate),
      ...u32(crc), ...u32(data.length), ...u32(data.length),
      ...u16(nameBytes.length), ...u16(0)
    ]);
    chunks.push(local, nameBytes, data);
    central.push({ nameBytes, crc, size: data.length, offset });
    offset += local.length + nameBytes.length + data.length;
  }

  const centralStart = offset;
  let centralSize = 0;
  for (const e of central) {
    const header = new Uint8Array([
      ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0),
      ...u16(dosTime), ...u16(dosDate),
      ...u32(e.crc), ...u32(e.size), ...u32(e.size),
      ...u16(e.nameBytes.length), ...u16(0), ...u16(0),
      ...u16(0), ...u16(0), ...u32(0),
      ...u32(e.offset)
    ]);
    chunks.push(header, e.nameBytes);
    centralSize += header.length + e.nameBytes.length;
  }

  chunks.push(new Uint8Array([
    ...u32(0x06054b50), ...u16(0), ...u16(0),
    ...u16(central.length), ...u16(central.length),
    ...u32(centralSize), ...u32(centralStart), ...u16(0)
  ]));

  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function xlsxStyles() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center"/></xf>
</cellXfs>
</styleSheet>`;
}

function xlsxSheet(columns, rows) {
  const lastCol = xlsxCol(columns.length);
  const lastRow = rows.length + 1;
  const cols = columns.map((col, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${col.width}" customWidth="1"/>`).join('');
  const header = columns.map((col, i) =>
    `<c r="${xlsxCol(i + 1)}1" t="inlineStr" s="1"><is><t xml:space="preserve">${xlsxEsc(col.header)}</t></is></c>`).join('');

  const body = rows.map((row, r) => {
    const rowNum = r + 2;
    const cells = row.map((value, i) => {
      if (value === null || value === undefined || value === '') return '';
      const ref = xlsxCol(i + 1) + rowNum;
      const kind = columns[i].kind;
      const style = kind === 'text' ? 0 : kind === 'num2' ? 2 : 3;
      if (typeof value === 'number' && Number.isFinite(value)) {
        return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xlsxEsc(value)}</t></is></c>`;
    }).join('');
    return `<row r="${rowNum}">${cells}</row>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${lastCol}${lastRow}"/>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="16"/>
<cols>${cols}</cols>
<sheetData><row r="1">${header}</row>${body}</sheetData>
</worksheet>`;
}

function xlsxPackage(sheets) {
  const files = [];
  const overrides = sheets.map((s, i) =>
    `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');

  files.push({
    name: '[Content_Types].xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${overrides}
</Types>`
  });

  files.push({
    name: '_rels/.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  });

  const sheetTags = sheets.map((s, i) =>
    `<sheet name="${xlsxEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  files.push({
    name: 'xl/workbook.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView activeTab="0"/></bookViews>
<sheets>${sheetTags}</sheets>
</workbook>`
  });

  const sheetRels = sheets.map((s, i) =>
    `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  files.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheetRels}
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  });

  files.push({ name: 'xl/styles.xml', data: xlsxStyles() });
  sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: s.xml }));
  return files;
}

function uniqueSheetName(name, used) {
  const base = String(name || '工作表').replace(/[\\/?*[\]:]/g, '').slice(0, 31) || '工作表';
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) {
    const suffix = `(${n})`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
    n++;
  }
  used.add(candidate);
  return candidate;
}

/** 數字字串轉數字；非數字（含 +5 這種加分寫法）保留文字。 */
function numberish(raw, allowPlus) {
  const s = String(raw === null || raw === undefined ? '' : raw).trim();
  if (!s) return '';
  const pattern = allowPlus ? /^[+-]?\d+(\.\d+)?$/ : /^-?\d+(\.\d+)?$/;
  return pattern.test(s) ? Number(s) : s;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/** 匯出目前年級：每個班級一個工作表。 */
function exportGradeXlsx() {
  const grade = ui.grade;
  const items = state.schemes[grade] || [];
  const columns = [
    { header: '座號', width: 6, kind: 'seat' },
    { header: '姓名', width: 12, kind: 'text' }
  ];
  for (const item of items) {
    if (isRangeItem(item)) {
      columns.push({ header: `${item.name}（原始）`, width: 12, kind: 'num' });
      columns.push({ header: `${item.name}（換算）`, width: 12, kind: 'num2' });
    } else {
      columns.push({ header: item.name + (item.type === 'bonus' ? '（加分）' : ''), width: 12, kind: 'num' });
    }
  }
  columns.push({ header: '總分', width: 9, kind: 'num2' });
  columns.push({ header: '等第', width: 6, kind: 'center' });

  const used = new Set();
  const sheets = classIdsForGrade(grade).map((classId) => {
    const cls = state.classes[classId];
    const rows = computeRows(cls.students, items);
    const byId = new Map(rows.map((r) => [r.student.id, r]));
    const data = cls.students.map((st, index) => {
      const row = byId.get(st.id);
      const cells = [st.seat || index + 1, st.name];
      for (const item of items) {
        const raw = st.scores[item.id] ?? '';
        if (isRangeItem(item)) {
          const range = rangeInfo(item, parseRaw(raw));
          cells.push(numberish(raw, true), range ? round2(range.value) : '');
        } else {
          cells.push(numberish(raw, false));
        }
      }
      cells.push(row && row.hasData ? round2(row.total) : '');
      cells.push(row && row.hasData ? gradeLetter(row.total) : '');
      return cells;
    });
    return { name: uniqueSheetName(cls.name, used), xml: xlsxSheet(columns, data) };
  });

  const bytes = zipStore(xlsxPackage(sheets));
  download(`成績_${CN[grade]}年級_${today()}.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  toast(`已匯出${CN[grade]}年級 ${sheets.length} 個班級的 Excel 檔`);
}

function exportBackup() {
  download(`成績系統備份_${today()}.json`, JSON.stringify(state, null, 2), 'application/json');
  toast('已下載備份檔');
}

async function importBackup(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || !data.classes || !data.schemes) {
      throw new Error('格式不符');
    }
    if (!confirm('還原備份會覆蓋目前所有資料，確定要繼續嗎？')) return;
    state = normalizeState(data);
    saveState();
    ui = { grade: 1, classId: classIdsForGrade(1)[0] };
    renderAll();
    toast('已還原備份');
  } catch (err) {
    alert('無法還原：檔案格式不正確。');
    console.error(err);
  } finally {
    $('#importFile').value = '';
  }
}

function printCurrent() {
  const cls = getClass();
  $('#printHead').textContent = `${cls.name}　成績表　（列印日期：${today()}）`;
  window.print();
}

/* =========================================================
   名單維護
   ========================================================= */
function findStudent(sid) {
  const cls = getClass();
  return cls ? cls.students.find((st) => st.id === sid) : null;
}

function addStudent() {
  const cls = getClass();
  if (!cls) return;
  if (cls.students.length >= MAX_STUDENTS) {
    toast('每班最多 30 人');
    return;
  }
  const maxSeat = cls.students.reduce((max, st) => Math.max(max, Number(st.seat) || 0), 0);
  cls.students.push({ id: uid(), seat: maxSeat + 1, name: '', scores: {} });
  saveState();
  renderAll();
  const rows = $('#gradeTable tbody').querySelectorAll('tr');
  const last = rows[rows.length - 1];
  if (last) last.querySelector('.name-input')?.focus();
}

function deleteStudent(sid) {
  const cls = getClass();
  if (!cls) return;
  const index = cls.students.findIndex((st) => st.id === sid);
  if (index < 0) return;
  const st = cls.students[index];
  const label = st.name || `座號 ${st.seat || index + 1}`;
  if (!confirm(`刪除「${label}」的整列資料？`)) return;
  cls.students.splice(index, 1);
  saveState();
  renderAll();
  toast('已刪除');
}

/* =========================================================
   多格選取、複製與貼上
   ========================================================= */
let cellSel = null;        // 選取範圍：{ r1, c1, r2, c2 }（列、欄索引）
let suppressSelect = false; // Shift 點選延伸範圍時，避免自動全選文字

/** 目前表格的可編輯格線：每一列為 [姓名, 分數1, 分數2, …]。 */
function cellGrid() {
  return Array.from(document.querySelectorAll('#gradeTable tbody tr'))
    .map((tr) => {
      const name = tr.querySelector('.name-input');
      const scores = Array.from(tr.querySelectorAll('.score-input'));
      return name ? [name, ...scores] : scores;
    })
    .filter((row) => row.length);
}

function cellCoord(grid, element) {
  for (let r = 0; r < grid.length; r++) {
    const c = grid[r].indexOf(element);
    if (c >= 0) return { r, c };
  }
  return null;
}

function selectionRect() {
  return {
    r1: Math.min(cellSel.r1, cellSel.r2),
    r2: Math.max(cellSel.r1, cellSel.r2),
    c1: Math.min(cellSel.c1, cellSel.c2),
    c2: Math.max(cellSel.c1, cellSel.c2)
  };
}

function isMultiSelection() {
  if (!cellSel) return false;
  const rect = selectionRect();
  return rect.r1 !== rect.r2 || rect.c1 !== rect.c2;
}

function paintSelection() {
  const grid = cellGrid();
  const rect = cellSel ? selectionRect() : null;
  grid.forEach((row, r) => {
    row.forEach((element, c) => {
      const on = !!rect && r >= rect.r1 && r <= rect.r2 && c >= rect.c1 && c <= rect.c2;
      const cell = element.closest('td');
      if (cell) cell.classList.toggle('sel', on);
    });
  });
}

function selectedText() {
  const grid = cellGrid();
  const rect = selectionRect();
  const lines = [];
  for (let r = rect.r1; r <= rect.r2; r++) {
    const cells = [];
    for (let c = rect.c1; c <= rect.c2; c++) {
      cells.push(grid[r] && grid[r][c] ? grid[r][c].value : '');
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

/** 寫入一格並觸發原本的 input 處理（更新 state、重算、存檔）。 */
function writeCell(element, value) {
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

/** 從 start 開始，把 TSV 內容依「列 × 欄」分散填入；回傳寫入與忽略的格數。 */
function pasteBlock(text, start) {
  const grid = cellGrid();
  const rows = text
    .replace(/\r\n?/g, '\n')
    .replace(/\n+$/, '')
    .split('\n')
    .map((line) => line.split('\t'));
  let wrote = 0;
  let skipped = 0;
  let last = { r: start.r, c: start.c };

  rows.forEach((values, i) => {
    values.forEach((value, j) => {
      const r = start.r + i;
      const c = start.c + j;
      const element = grid[r] && grid[r][c];
      if (!element) {
        if (String(value).trim() !== '') skipped++;
        return;
      }
      writeCell(element, String(value).trim());
      wrote++;
      last = { r, c };
    });
  });

  cellSel = { r1: start.r, c1: start.c, r2: last.r, c2: last.c };
  paintSelection();
  return { wrote, skipped };
}

/* =========================================================
   事件綁定
   ========================================================= */
function wireEvents() {
  $('#gradeTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-grade]');
    if (!btn) return;
    ui.grade = Number(btn.dataset.grade);
    ui.classId = classIdsForGrade(ui.grade)[0];
    renderAll();
  });

  $('#classTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-class]');
    if (!btn) return;
    ui.classId = btn.dataset.class;
    renderAll();
  });

  const table = $('#gradeTable');

  table.addEventListener('input', (e) => {
    const input = e.target;
    if (input.classList.contains('score-input')) {
      const st = findStudent(input.dataset.sid);
      if (!st) return;
      st.scores[input.dataset.item] = input.value;
      scheduleSave();
      refreshComputed();
    } else if (input.classList.contains('name-input')) {
      const st = findStudent(input.dataset.sid);
      if (!st) return;
      st.name = input.value;
      scheduleSave();
    }
  });

  // 多格選取：點一格後，Shift＋點另一格可選取矩形範圍
  table.addEventListener('mousedown', (e) => {
    const input = e.target.closest('.score-input, .name-input');
    if (!input) return;
    const grid = cellGrid();
    const pos = cellCoord(grid, input);
    if (!pos) return;

    if (e.shiftKey && cellSel) {
      e.preventDefault();
      cellSel.r2 = pos.r;
      cellSel.c2 = pos.c;
      paintSelection();
      suppressSelect = true;
      input.focus({ preventScroll: true });
      suppressSelect = false;
      if (input.classList.contains('score-input')) {
        input.setSelectionRange(input.value.length, input.value.length);
      }
      return;
    }

    cellSel = { r1: pos.r, c1: pos.c, r2: pos.r, c2: pos.c };
    paintSelection();
  });

  table.addEventListener('focusin', (e) => {
    if (e.target.classList.contains('score-input') && !suppressSelect) e.target.select();
    if (!cellSel) return;
    const pos = cellCoord(cellGrid(), e.target);
    if (!pos) return;
    const rect = selectionRect();
    if (pos.r < rect.r1 || pos.r > rect.r2 || pos.c < rect.c1 || pos.c > rect.c2) {
      cellSel = null;
      paintSelection();
    }
  });

  // 複製：多格選取時輸出 TSV（可直接貼回 Excel）
  document.addEventListener('copy', (e) => {
    if (!isMultiSelection()) return;
    const active = document.activeElement;
    if (!active || !active.closest || !active.closest('#gradeTable')) return;
    if (!e.clipboardData) return;
    e.clipboardData.setData('text/plain', selectedText());
    e.preventDefault();
  });

  // 貼上：含 Tab 或換行的內容，從目前這一格開始分散填入
  table.addEventListener('paste', (e) => {
    const input = e.target.closest('.score-input, .name-input');
    if (!input) return;
    const data = e.clipboardData || window.clipboardData;
    const text = data ? data.getData('text') : '';
    if (!text || !/[\t\n]/.test(text)) return; // 單一值：交給瀏覽器原生貼上
    e.preventDefault();
    const start = cellCoord(cellGrid(), input) || { r: 0, c: 0 };
    const { wrote, skipped } = pasteBlock(text, start);
    if (wrote) {
      toast(`已貼上 ${wrote} 格` + (skipped ? `（${skipped} 格超出表格，已忽略）` : ''));
    }
  });

  table.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const input = e.target;

    if (!input.classList.contains('score-input')) {
      if (e.key === 'Enter' && input.classList.contains('name-input')) {
        e.preventDefault();
        const next = input.closest('tr').nextElementSibling;
        if (next) next.querySelector('.name-input')?.focus();
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const sameColumn = Array.from(table.querySelectorAll(`.score-input[data-item="${input.dataset.item}"]`));
      const index = sameColumn.indexOf(input);
      if (index >= 0 && index + 1 < sameColumn.length) {
        sameColumn[index + 1].focus();
      } else {
        input.blur();
      }
      return;
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const sameColumn = Array.from(table.querySelectorAll(`.score-input[data-item="${input.dataset.item}"]`));
      const index = sameColumn.indexOf(input);
      const target = sameColumn[index + (e.key === 'ArrowDown' ? 1 : -1)];
      if (target) target.focus();
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const rowInputs = Array.from(input.closest('tr').querySelectorAll('.score-input'));
      const index = rowInputs.indexOf(input);
      const target = rowInputs[index + (e.key === 'ArrowRight' ? 1 : -1)];
      if (target) target.focus();
    }
  });

  // Delete／Backspace：一次清除多格選取範圍
  table.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    if (!isMultiSelection()) return;
    e.preventDefault();
    const grid = cellGrid();
    const rect = selectionRect();
    let cleared = 0;
    for (let r = rect.r1; r <= rect.r2; r++) {
      for (let c = rect.c1; c <= rect.c2; c++) {
        const element = grid[r] && grid[r][c];
        if (element && element.value !== '') {
          writeCell(element, '');
          cleared++;
        }
      }
    }
    paintSelection();
    if (cleared) toast(`已清除 ${cleared} 格`);
  });

  table.addEventListener('click', (e) => {
    const btn = e.target.closest('.row-del');
    if (btn) deleteStudent(btn.dataset.sid);
  });

  $('#btnAddStudent').addEventListener('click', addStudent);
  $('#btnStats').addEventListener('click', openStats);
  $('#btnRules').addEventListener('click', () => {
    renderRulesDoc();
    showModal('rulesModal');
  });
  $('#btnSettings').addEventListener('click', openSettings);
  $('#btnSaveSettings').addEventListener('click', saveSettings);
  $('#btnResetSettings').addEventListener('click', () => {
    if (!confirm('要恢復所有欄位與規則的預設值嗎？（儲存後才會套用）')) return;
    draft = { rules: defaultRules(), schemes: defaultSchemes() };
    renderSettings();
    toast('已載入預設值，請按「儲存設定」套用');
  });

  $('#settingsTabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (!tab) return;
    if (tab.dataset.tab === settingsTab) return;
    readSettingsFields();
    settingsTab = tab.dataset.tab;
    renderSettings();
  });

  $('#settingsBody').addEventListener('input', (e) => {
    if (e.target.matches('input[data-field="weight"]')) updateWeightSums();
    const row = e.target.closest('[data-range-row]');
    if (row && e.target.matches('input[data-field^="range"]')) syncRangeRow(row);
    readSettingsFields();
  });

  $('#settingsBody').addEventListener('change', (e) => {
    if (e.target.matches('input[data-field="rangeEnabled"]')) {
      syncRangeRow(e.target.closest('[data-range-row]'));
      readSettingsFields();
    }
  });

  $('#statScope').addEventListener('change', renderStats);

  $('#btnCsv').addEventListener('click', exportClassCsv);
  $('#btnXlsx').addEventListener('click', exportGradeXlsx);
  $('#btnBackup').addEventListener('click', exportBackup);
  $('#btnRestore').addEventListener('click', () => $('#importFile').click());
  $('#btnPrint').addEventListener('click', printCurrent);
  $('#importFile').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importBackup(file);
  });

  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close]');
    if (closer) hideModal(closer.dataset.close);
  });

  $$('.modal').forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) hideModal(modal.id);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = $$('.modal:not([hidden])');
    if (open.length) hideModal(open[open.length - 1].id);
  });

  // 離開正在編輯的格子後，若他分頁有新變更，就立即合併同步
  table.addEventListener('focusout', () => {
    if (!syncPending) return;
    setTimeout(() => {
      if (!syncPending) return;
      if (isEditingCell()) {
        rememberActiveEdit();
        return;
      }
      flushPendingSync();
    }, 0);
  });

  // 另一個分頁儲存資料（或開關分頁心跳）時觸發
  window.addEventListener('storage', onStorageEvent);

  window.addEventListener('beforeunload', () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (syncPending) {
      // 關閉前先把最新的他分頁資料載回來，再套上自己改的格子，避免覆蓋
      const edits = Array.from(pendingEdits.values());
      pendingEdits.clear();
      syncPending = false;
      state = loadState();
      for (const edit of edits) applyEditToState(state, edit);
    }
    saveState();
  });
}

/* =========================================================
   啟動
   ========================================================= */
function init() {
  applyRosterIfBlank();
  const ids = classIdsForGrade(1);
  ui = { grade: 1, classId: ids[0] };
  renderAll();
  wireEvents();
  renderSaveStatus();
  initTabPresence();
}

init();
