/* ══════════════════════════════════════════════════════
   attendance.js — 근로자 근태 관리 모듈
   - 월간 달력 기반 일일 근태 입력 (조퇴 / 연차 / 결근 + 메모)
   - 근태관리대장(전체근로자) 및 근로자별 근태현황 조회
   - A4 전용 인쇄 (결재란 없음) 및 UTF-8 CSV 내보내기
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const CACHE_KEY_PREFIX = 'attendance_app_cache_v1_';
  const ATTENDANCE_TYPES = {
    early_leave: { label: '조퇴', short: '조퇴', cls: 'is-early' },
    annual_leave: { label: '연차', short: '연차', cls: 'is-annual' },
    absent: { label: '결근', short: '결근', cls: 'is-absent' }
  };
  const ATTENDANCE_TYPE_ORDER = ['early_leave', 'annual_leave', 'absent'];

  const ctx = () => window.WorkAppContext;
  const getSupabase = () => ctx()?.getSupabaseClient?.() || null;
  const getAuth = () => ctx()?.getAuthState?.() || { user: null, hasAccess: false };

  function escapeHtml(str) {
    if (ctx()?.escapeHtml) return ctx().escapeHtml(str);
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getLocalDateString(d = new Date()) {
    if (ctx()?.getLocalDateString) return ctx().getLocalDateString(d);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getLocalMonthString(d = new Date()) {
    if (ctx()?.getLocalMonthString) return ctx().getLocalMonthString(d);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  function getMonthBounds(monthStr) {
    if (ctx()?.getMonthBounds) return ctx().getMonthBounds(monthStr);
    const [y, m] = monthStr.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    return {
      start: `${y}-${String(m).padStart(2, '0')}-01`,
      end: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
    };
  }

  function shiftMonthString(monthStr, delta) {
    if (ctx()?.shiftMonthString) return ctx().shiftMonthString(monthStr, delta);
    const [y, m] = monthStr.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return getLocalMonthString(d);
  }

  function getWeekdayLabel(dateStr) {
    if (ctx()?.getWeekdayLabel) return ctx().getWeekdayLabel(dateStr);
    const [y, m, d] = dateStr.split('-').map(Number);
    return ['일', '월', '화', '수', '목', '금', '토'][new Date(y, m - 1, d).getDay()] || '';
  }

  function formatKoreanMonth(monthStr) {
    if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr || '';
    const [y, m] = monthStr.split('-').map(Number);
    return `${y}년 ${m}월`;
  }

  function formatKoreanFullDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
    const [y, m, d] = dateStr.split('-');
    const weekday = getWeekdayLabel(dateStr);
    return weekday ? `${y}. ${Number(m)}. ${Number(d)}. (${weekday})` : `${y}. ${Number(m)}. ${Number(d)}.`;
  }

  function formatShortMonthDay(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
    const [, m, d] = dateStr.split('-');
    return `${Number(m)}/${Number(d)}`;
  }

  function showToast(msg) {
    ctx()?.showToast?.(msg);
  }

  function setDbWarning(msg) {
    ctx()?.setDbWarning?.(msg);
  }

  function getTypeMeta(type) {
    return ATTENDANCE_TYPES[type] || ATTENDANCE_TYPES.early_leave;
  }

  function getWorkerStatus(worker) {
    if (window.OvertimeApp?.getWorkerStatus) {
      return window.OvertimeApp.getWorkerStatus(worker);
    }
    const s = worker?.employment_status;
    if (s === 'active' || s === 'leave' || s === 'retired') return s;
    return worker?.is_active === false ? 'retired' : 'active';
  }

  function getActiveWorkers() {
    return state.workers.filter((w) => getWorkerStatus(w) === 'active');
  }

  function getWorkerKey(worker) {
    return `id:${Number(worker.id)}`;
  }

  function getEntryWorkerKey(entry) {
    if (entry.worker_id !== null && entry.worker_id !== undefined && entry.worker_id !== '') {
      return `id:${Number(entry.worker_id)}`;
    }
    return `name:${String(entry.worker_name || '').trim()}`;
  }

  function resolveWorkerName(workerKey, fallbackName = '') {
    if (workerKey.startsWith('id:')) {
      const id = Number(workerKey.slice(3));
      const found = state.workers.find((w) => Number(w.id) === id);
      if (found) return found.name;
    }
    return fallbackName || '이름 없음';
  }

  // ── 상태 ──
  const todayMonth = getLocalMonthString();
  const initialBounds = getMonthBounds(todayMonth);

  const state = {
    entries: [],
    workers: [],
    loadedUserId: null,
    dataLoadSeq: 0,
    dbMissingTable: false,

    // 달력 상태
    currentMonth: todayMonth,

    // 현황 보고서 상태
    activeReport: null, // null | 'all' | 'worker'
    reportPeriodMode: 'month', // 'month' | 'year' | 'range'
    reportYear: Number(todayMonth.slice(0, 4)),
    reportStartDate: initialBounds.start,
    reportEndDate: initialBounds.end,
    selectedReportWorkerKey: '',

    // 모달 상태
    modalDate: getLocalDateString(),
    modalType: 'early_leave',
    editingEntryId: null
  };

  // ── 로컬 캐시 ──
  function getCacheKey(userId) {
    return userId ? `${CACHE_KEY_PREFIX}${userId}` : '';
  }

  function saveLocalCache(userId = getAuth().user?.id) {
    const auth = getAuth();
    if (!userId || !auth.hasAccess || state.dbMissingTable) return;
    try {
      localStorage.setItem(
        getCacheKey(userId),
        JSON.stringify({
          ownerId: userId,
          entries: state.entries
        })
      );
    } catch (_) {}
  }

  function loadLocalCache(userId = getAuth().user?.id) {
    const auth = getAuth();
    if (!userId || !auth.hasAccess) return false;
    try {
      const raw = localStorage.getItem(getCacheKey(userId));
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed.ownerId !== userId) return false;
      if (Array.isArray(parsed.entries)) state.entries = parsed.entries;
      return true;
    } catch (_) {
      return false;
    }
  }

  function clearAllUserCaches() {
    try {
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(CACHE_KEY_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch (_) {}
  }

  function clearData() {
    state.dataLoadSeq += 1;
    state.loadedUserId = null;
    state.entries = [];
    state.dbMissingTable = false;
    state.activeReport = null;
    state.selectedReportWorkerKey = '';
    state.editingEntryId = null;
  }

  // ── Supabase 데이터 로딩 ──
  async function fetchAllAttendanceRows(userId) {
    const supabaseClient = getSupabase();
    if (!supabaseClient || !userId) return [];
    let all = [];
    let page = 0;
    const pageSize = 1000;
    let keepGoing = true;

    while (keepGoing) {
      const { data, error } = await supabaseClient
        .from('attendance_entries')
        .select('*')
        .eq('user_id', userId)
        .order('attendance_date', { ascending: false })
        .order('id', { ascending: false })
        .range(page * pageSize, (page + 1) * pageSize - 1);

      if (error) throw error;

      if (Array.isArray(data) && data.length > 0) {
        all = all.concat(data);
        if (data.length < pageSize) {
          keepGoing = false;
        } else {
          page++;
        }
      } else {
        keepGoing = false;
      }
    }

    return all;
  }

  async function loadAttendanceData(expectedUserId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !expectedUserId || !auth.hasAccess) {
      clearData();
      renderAll();
      return;
    }

    const loadSeq = ++state.dataLoadSeq;

    try {
      const entries = await fetchAllAttendanceRows(expectedUserId);
      if (loadSeq !== state.dataLoadSeq || getAuth().user?.id !== expectedUserId) {
        return;
      }
      state.entries = entries || [];
      state.dbMissingTable = false;
      saveLocalCache(expectedUserId);
    } catch (err) {
      if (loadSeq !== state.dataLoadSeq || getAuth().user?.id !== expectedUserId) {
        return;
      }
      console.error('[Attendance] Failed to load data:', err);
      const msg = String(err.message || '').toLowerCase();
      const code = String(err.code || '');
      if (msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205') {
        state.dbMissingTable = true;
        setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 근태 관리 DB 저장이 활성화됩니다.');
      } else {
        setDbWarning('근태 데이터 조회 중 오류가 발생했습니다: ' + err.message);
        loadLocalCache(expectedUserId);
      }
    }

    renderAll();
  }

  function syncWorkersFromOvertime() {
    if (window.OvertimeApp?.getWorkers) {
      const list = window.OvertimeApp.getWorkers();
      if (Array.isArray(list)) {
        state.workers = list;
      }
    }
  }

  function renderAll() {
    renderCalendar();
    renderReportControls();
    renderActiveReport();
  }

  // ══════════════════════════════════════════════════════
  // 월간 달력 렌더링
  // ══════════════════════════════════════════════════════
  function getEntriesByDateForMonth(monthStr) {
    const map = new Map();
    const prefix = `${monthStr}-`;
    const workerOrder = new Map(state.workers.map((w, idx) => [Number(w.id), idx]));

    state.entries.forEach((e) => {
      if (!e.attendance_date || !e.attendance_date.startsWith(prefix)) return;
      if (!map.has(e.attendance_date)) map.set(e.attendance_date, []);
      map.get(e.attendance_date).push(e);
    });

    map.forEach((list) => {
      list.sort((a, b) => {
        const orderA = a.worker_id ? (workerOrder.get(Number(a.worker_id)) ?? 9999) : 9999;
        const orderB = b.worker_id ? (workerOrder.get(Number(b.worker_id)) ?? 9999) : 9999;
        if (orderA !== orderB) return orderA - orderB;
        const typeA = ATTENDANCE_TYPE_ORDER.indexOf(a.attendance_type);
        const typeB = ATTENDANCE_TYPE_ORDER.indexOf(b.attendance_type);
        if (typeA !== typeB) return typeA - typeB;
        return Number(a.id) - Number(b.id);
      });
    });

    return map;
  }

  function renderCalendar() {
    const monthInput = document.getElementById('attMonthInput');
    const monthDisplay = document.getElementById('attMonthDisplay');
    const grid = document.getElementById('attCalendarGrid');
    const earlyCountEl = document.getElementById('attMonthEarlyCount');
    const annualCountEl = document.getElementById('attMonthAnnualCount');
    const absentCountEl = document.getElementById('attMonthAbsentCount');

    if (monthInput) monthInput.value = state.currentMonth;
    if (monthDisplay) monthDisplay.textContent = formatKoreanMonth(state.currentMonth);
    if (!grid) return;

    const [year, month] = state.currentMonth.split('-').map(Number);
    const firstWeekday = new Date(year, month - 1, 1).getDay(); // 0=Sun..6=Sat
    const daysInMonth = new Date(year, month, 0).getDate();
    const todayStr = getLocalDateString();

    const entriesByDate = getEntriesByDateForMonth(state.currentMonth);

    let earlyTotal = 0;
    let annualTotal = 0;
    let absentTotal = 0;
    entriesByDate.forEach((list) => {
      list.forEach((e) => {
        if (e.attendance_type === 'early_leave') earlyTotal += 1;
        else if (e.attendance_type === 'annual_leave') annualTotal += 1;
        else if (e.attendance_type === 'absent') absentTotal += 1;
      });
    });

    if (earlyCountEl) earlyCountEl.textContent = String(earlyTotal);
    if (annualCountEl) annualCountEl.textContent = String(annualTotal);
    if (absentCountEl) absentCountEl.textContent = String(absentTotal);

    const cells = [];

    // 이전 달 빈 칸
    for (let i = 0; i < firstWeekday; i++) {
      cells.push('<div class="att-cal-empty" aria-hidden="true"></div>');
    }

    // 해당 월 날짜 셀
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const weekday = (firstWeekday + day - 1) % 7;
      const dayEntries = entriesByDate.get(dateStr) || [];

      const cls = ['att-cal-day'];
      if (weekday === 0) cls.push('is-sun');
      if (weekday === 6) cls.push('is-sat');
      if (dateStr === todayStr) cls.push('is-today');
      if (dayEntries.length > 0) cls.push('has-entries');

      const maxVisible = 3;
      const visibleItems = dayEntries.slice(0, maxVisible);
      const overflowCount = dayEntries.length - maxVisible;

      const pillsHtml = visibleItems
        .map((entry) => {
          const meta = getTypeMeta(entry.attendance_type);
          const workerName = resolveWorkerName(getEntryWorkerKey(entry), entry.worker_name);
          const title = entry.memo ? `${meta.label} ${workerName} (${entry.memo})` : `${meta.label} ${workerName}`;
          return `
            <span class="att-cal-pill ${meta.cls}" title="${escapeHtml(title)}">
              <span class="att-cal-pill-type">${escapeHtml(meta.short)}</span>
              <span class="att-cal-pill-name">${escapeHtml(workerName)}</span>
            </span>
          `;
        })
        .join('');

      const overflowHtml = overflowCount > 0
        ? `<span class="att-cal-more">+${overflowCount}건</span>`
        : '';

      const ariaLabel = dayEntries.length > 0
        ? `${formatKoreanFullDate(dateStr)} 근태 ${dayEntries.length}건`
        : `${formatKoreanFullDate(dateStr)} 근태 입력`;

      cells.push(`
        <button
          type="button"
          class="${cls.join(' ')}"
          data-att-date="${dateStr}"
          role="gridcell"
          aria-label="${escapeHtml(ariaLabel)}"
        >
          <span class="att-cal-day-num">${day}</span>
          <div class="att-cal-day-items">${pillsHtml}${overflowHtml}</div>
        </button>
      `);
    }

    // 마지막 주 채우기
    const totalRendered = firstWeekday + daysInMonth;
    const trailingEmpty = (7 - (totalRendered % 7)) % 7;
    for (let i = 0; i < trailingEmpty; i++) {
      cells.push('<div class="att-cal-empty" aria-hidden="true"></div>');
    }

    grid.innerHTML = cells.join('');

    grid.querySelectorAll('[data-att-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openAttendanceModal(btn.dataset.attDate);
      });
    });
  }

  function setupCalendarEvents() {
    const btnPrev = document.getElementById('attBtnPrevMonth');
    const btnNext = document.getElementById('attBtnNextMonth');
    const btnThis = document.getElementById('attBtnThisMonth');
    const monthInput = document.getElementById('attMonthInput');

    const moveToMonth = (nextMonth) => {
      if (!nextMonth || !/^\d{4}-\d{2}$/.test(nextMonth)) return;
      state.currentMonth = nextMonth;
      renderCalendar();
      if (state.activeReport && state.reportPeriodMode === 'month') {
        renderActiveReport();
      }
    };

    if (btnPrev) btnPrev.addEventListener('click', () => moveToMonth(shiftMonthString(state.currentMonth, -1)));
    if (btnNext) btnNext.addEventListener('click', () => moveToMonth(shiftMonthString(state.currentMonth, 1)));
    if (btnThis) btnThis.addEventListener('click', () => moveToMonth(getLocalMonthString()));
    if (monthInput) {
      monthInput.addEventListener('change', (e) => {
        if (e.target.value) moveToMonth(e.target.value);
      });
    }
  }

  // ══════════════════════════════════════════════════════
  // 날짜 클릭 시 근태 입력 / 수정 / 삭제 모달
  // ══════════════════════════════════════════════════════
  function getDayEntries(dateStr) {
    return state.entries
      .filter((e) => e.attendance_date === dateStr)
      .sort((a, b) => Number(a.id) - Number(b.id));
  }

  function syncModalTypeButtons() {
    document.querySelectorAll('#attendanceForm [data-att-type]').forEach((btn) => {
      const active = btn.dataset.attType === state.modalType;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function populateModalWorkerSelect(dateStr, selectedWorkerKey = '') {
    const select = document.getElementById('attWorkerSelect');
    const noWorkersHint = document.getElementById('attNoWorkersHint');
    if (!select) return;

    const activeWorkers = getActiveWorkers();
    const dayEntries = getDayEntries(dateStr);
    const dayEntryByKey = new Map(dayEntries.map((e) => [getEntryWorkerKey(e), e]));

    const candidateWorkers = [...activeWorkers];
    // 수정 중인 기존 근로자가 휴직/퇴직 상태인 경우에도 선택지에 포함
    if (selectedWorkerKey && selectedWorkerKey.startsWith('id:')) {
      const selId = Number(selectedWorkerKey.slice(3));
      if (!candidateWorkers.some((w) => Number(w.id) === selId)) {
        const found = state.workers.find((w) => Number(w.id) === selId);
        if (found) candidateWorkers.push(found);
      }
    }

    if (noWorkersHint) {
      noWorkersHint.hidden = activeWorkers.length > 0;
    }

    const options = ['<option value="">근로자를 선택하세요</option>'];
    candidateWorkers.forEach((w) => {
      const key = getWorkerKey(w);
      const existing = dayEntryByKey.get(key);
      const status = getWorkerStatus(w);
      const statusSuffix = status === 'leave' ? ' [휴직]' : status === 'retired' ? ' [퇴직]' : '';
      const existingSuffix = existing ? ` (${getTypeMeta(existing.attendance_type).label} 등록됨)` : '';
      options.push(
        `<option value="${escapeHtml(key)}">${escapeHtml(w.name)}${escapeHtml(statusSuffix)}${escapeHtml(existingSuffix)}</option>`
      );
    });

    // 근로자가 삭제되어 worker_id가 null인 기록을 수정할 때의 스냅샷 옵션
    if (selectedWorkerKey && selectedWorkerKey.startsWith('name:')) {
      const nameOnly = selectedWorkerKey.slice(5);
      options.push(
        `<option value="${escapeHtml(selectedWorkerKey)}">${escapeHtml(nameOnly)} [삭제된 근로자]</option>`
      );
    }

    select.innerHTML = options.join('');
    select.value = selectedWorkerKey || '';
  }

  function applyEntryToModalForm(entry) {
    const editIdEl = document.getElementById('attEditEntryId');
    const memoEl = document.getElementById('attMemoInput');
    const btnDelete = document.getElementById('attBtnDeleteEntry');
    const btnSubmit = document.getElementById('attBtnSubmit');

    if (entry) {
      state.editingEntryId = Number(entry.id);
      state.modalType = entry.attendance_type || 'early_leave';
      if (editIdEl) editIdEl.value = String(entry.id);
      if (memoEl) memoEl.value = entry.memo || '';
      if (btnDelete) btnDelete.hidden = false;
      if (btnSubmit) btnSubmit.textContent = '수정 저장';
    } else {
      state.editingEntryId = null;
      state.modalType = 'early_leave';
      if (editIdEl) editIdEl.value = '';
      if (memoEl) memoEl.value = '';
      if (btnDelete) btnDelete.hidden = true;
      if (btnSubmit) btnSubmit.textContent = '저장';
    }
    syncModalTypeButtons();
  }

  function renderModalDayList(dateStr) {
    const section = document.getElementById('attModalDayListSection');
    const countEl = document.getElementById('attModalDayCount');
    const listEl = document.getElementById('attModalDayList');
    if (!section || !listEl) return;

    const dayEntries = getDayEntries(dateStr);
    if (dayEntries.length === 0) {
      section.hidden = true;
      listEl.innerHTML = '';
      return;
    }

    section.hidden = false;
    if (countEl) countEl.textContent = `${dayEntries.length}건`;

    listEl.innerHTML = dayEntries
      .map((entry) => {
        const meta = getTypeMeta(entry.attendance_type);
        const workerName = resolveWorkerName(getEntryWorkerKey(entry), entry.worker_name);
        return `
          <div class="att-modal-day-item">
            <div class="att-modal-day-info">
              <span class="att-type-badge ${meta.cls}">${escapeHtml(meta.label)}</span>
              <strong class="att-modal-day-worker">${escapeHtml(workerName)}</strong>
              ${entry.memo ? `<span class="att-modal-day-memo">${escapeHtml(entry.memo)}</span>` : ''}
            </div>
            <div class="att-modal-day-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-att-modal-edit="${entry.id}">수정</button>
              <button type="button" class="btn btn-danger btn-xs" data-att-modal-del="${entry.id}">삭제</button>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-att-modal-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = state.entries.find((e) => Number(e.id) === Number(btn.dataset.attModalEdit));
        if (!entry) return;
        const key = getEntryWorkerKey(entry);
        populateModalWorkerSelect(dateStr, key);
        applyEntryToModalForm(entry);
      });
    });

    listEl.querySelectorAll('[data-att-modal-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const entryId = Number(btn.dataset.attModalDel);
        const ok = await deleteAttendanceEntry(entryId);
        if (ok) {
          if (state.editingEntryId === entryId) {
            populateModalWorkerSelect(dateStr, '');
            applyEntryToModalForm(null);
          } else {
            const currentKey = document.getElementById('attWorkerSelect')?.value || '';
            populateModalWorkerSelect(dateStr, currentKey);
          }
          renderModalDayList(dateStr);
        }
      });
    });
  }

  function openAttendanceModal(dateStr, editEntryId = null) {
    if (!getAuth().hasAccess || !dateStr) return;

    state.modalDate = dateStr;
    const titleEl = document.getElementById('attendanceDialogTitle');
    const dateInput = document.getElementById('attFormDate');
    if (titleEl) titleEl.textContent = `📅 ${formatKoreanFullDate(dateStr)} 근태 입력`;
    if (dateInput) dateInput.value = dateStr;

    const targetEntry = editEntryId
      ? state.entries.find((e) => Number(e.id) === Number(editEntryId))
      : null;

    if (targetEntry) {
      const key = getEntryWorkerKey(targetEntry);
      populateModalWorkerSelect(dateStr, key);
      applyEntryToModalForm(targetEntry);
    } else {
      populateModalWorkerSelect(dateStr, '');
      applyEntryToModalForm(null);
    }

    renderModalDayList(dateStr);

    const dialog = document.getElementById('attendanceDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  async function handleAttendanceSubmit(event) {
    event.preventDefault();
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    if (state.dbMissingTable) {
      alert('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 먼저 실행해 주세요.');
      return;
    }

    const dateStr = document.getElementById('attFormDate')?.value || state.modalDate;
    const workerKey = document.getElementById('attWorkerSelect')?.value || '';
    const memo = (document.getElementById('attMemoInput')?.value || '').trim();

    if (!workerKey) {
      alert('근로자를 선택해 주세요.');
      return;
    }

    let workerId = null;
    let workerName = '';
    if (workerKey.startsWith('id:')) {
      workerId = Number(workerKey.slice(3));
      const found = state.workers.find((w) => Number(w.id) === workerId);
      workerName = found ? found.name : '';
    } else if (workerKey.startsWith('name:')) {
      workerName = workerKey.slice(5);
    }

    if (!workerName) {
      alert('선택한 근로자 정보를 찾을 수 없습니다.');
      return;
    }

    // 동일 날짜·근로자 기존 기록이 있으면 수정으로 처리
    let existingId = state.editingEntryId;
    if (!existingId && workerId !== null) {
      const dup = state.entries.find(
        (e) => e.attendance_date === dateStr && Number(e.worker_id) === Number(workerId)
      );
      if (dup) existingId = Number(dup.id);
    }

    const submitBtn = document.getElementById('attBtnSubmit');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '저장 중...';
    }

    try {
      const nowIso = new Date().toISOString();
      if (existingId) {
        const { data, error } = await supabaseClient
          .from('attendance_entries')
          .update({
            worker_id: workerId,
            worker_name: workerName,
            attendance_type: state.modalType,
            memo,
            updated_at: nowIso
          })
          .eq('id', existingId)
          .eq('user_id', auth.user.id)
          .select();
        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error('본인이 작성한 근태 내역만 수정할 수 있습니다.');
        }
        const updated = data[0];
        state.entries = state.entries.map((e) => (Number(e.id) === Number(updated.id) ? updated : e));
        showToast(`${workerName} 근태(${getTypeMeta(state.modalType).label})를 수정했습니다.`);
      } else {
        const { data, error } = await supabaseClient
          .from('attendance_entries')
          .insert({
            user_id: auth.user.id,
            attendance_date: dateStr,
            worker_id: workerId,
            worker_name: workerName,
            attendance_type: state.modalType,
            memo
          })
          .select();
        if (error) throw error;
        if (Array.isArray(data) && data.length > 0) {
          state.entries = [data[0], ...state.entries];
        }
        showToast(`${workerName} 근태(${getTypeMeta(state.modalType).label})를 저장했습니다.`);
      }

      saveLocalCache(auth.user.id);
      renderAll();

      const dialog = document.getElementById('attendanceDialog');
      if (dialog && dialog.open) dialog.close();
    } catch (err) {
      console.error('[Attendance] Save failed:', err);
      alert('근태 저장 실패: ' + err.message);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = state.editingEntryId ? '수정 저장' : '저장';
      }
    }
  }

  async function deleteAttendanceEntry(entryId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return false;

    const target = state.entries.find((e) => Number(e.id) === Number(entryId));
    if (!target) return false;

    const workerName = resolveWorkerName(getEntryWorkerKey(target), target.worker_name);
    const typeLabel = getTypeMeta(target.attendance_type).label;
    if (!confirm(`${target.attendance_date} ${workerName}님의 '${typeLabel}' 기록을 삭제하시겠습니까?`)) {
      return false;
    }

    try {
      const { data, error } = await supabaseClient
        .from('attendance_entries')
        .delete()
        .eq('id', entryId)
        .eq('user_id', auth.user.id)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('본인이 작성한 근태 내역만 삭제할 수 있습니다.');
      }

      state.entries = state.entries.filter((e) => Number(e.id) !== Number(entryId));
      saveLocalCache(auth.user.id);
      renderAll();
      showToast('근태 기록을 삭제했습니다.');
      return true;
    } catch (err) {
      console.error('[Attendance] Delete failed:', err);
      alert('근태 삭제 실패: ' + err.message);
      return false;
    }
  }

  function setupAttendanceModal() {
    const form = document.getElementById('attendanceForm');
    const workerSelect = document.getElementById('attWorkerSelect');
    const btnDelete = document.getElementById('attBtnDeleteEntry');
    const btnGoAddWorker = document.getElementById('attBtnGoAddWorker');

    document.querySelectorAll('#attendanceForm [data-att-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.modalType = btn.dataset.attType;
        syncModalTypeButtons();
      });
    });

    if (workerSelect) {
      workerSelect.addEventListener('change', () => {
        const key = workerSelect.value;
        const dateStr = document.getElementById('attFormDate')?.value || state.modalDate;
        if (!key) {
          applyEntryToModalForm(null);
          return;
        }
        const existing = getDayEntries(dateStr).find((e) => getEntryWorkerKey(e) === key);
        applyEntryToModalForm(existing || null);
      });
    }

    if (btnDelete) {
      btnDelete.addEventListener('click', async () => {
        if (!state.editingEntryId) return;
        const deletedId = state.editingEntryId;
        const ok = await deleteAttendanceEntry(deletedId);
        if (ok) {
          const dateStr = document.getElementById('attFormDate')?.value || state.modalDate;
          populateModalWorkerSelect(dateStr, '');
          applyEntryToModalForm(null);
          renderModalDayList(dateStr);
        }
      });
    }

    if (btnGoAddWorker) {
      btnGoAddWorker.addEventListener('click', () => {
        document.getElementById('attendanceDialog')?.close();
        window.OvertimeApp?.openAddWorkerModal?.();
      });
    }

    if (form) {
      form.addEventListener('submit', handleAttendanceSubmit);
    }
  }

  // ══════════════════════════════════════════════════════
  // 달력 하단 현황: 근태관리대장(전체근로자) / 근로자별 근태현황
  // ══════════════════════════════════════════════════════
  function getReportRange() {
    if (state.reportPeriodMode === 'year') {
      const y = Number(state.reportYear) || Number(getLocalMonthString().slice(0, 4));
      return {
        start: `${y}-01-01`,
        end: `${y}-12-31`,
        label: `${y}년 전체`
      };
    }

    if (state.reportPeriodMode === 'range') {
      let start = state.reportStartDate || initialBounds.start;
      let end = state.reportEndDate || initialBounds.end;
      if (start > end) {
        const tmp = start;
        start = end;
        end = tmp;
      }
      return {
        start,
        end,
        label: `${start} ~ ${end}`
      };
    }

    const bounds = getMonthBounds(state.currentMonth);
    return {
      start: bounds.start,
      end: bounds.end,
      label: formatKoreanMonth(state.currentMonth)
    };
  }

  function getPeriodEntries(range) {
    return state.entries.filter(
      (e) => e.attendance_date >= range.start && e.attendance_date <= range.end
    );
  }

  function buildAllWorkersSummary(periodEntries) {
    const map = new Map();

    // 1) 재직 근로자 전체 기본 포함 (정렬 순서 유지)
    getActiveWorkers().forEach((w) => {
      const key = getWorkerKey(w);
      map.set(key, {
        key,
        name: w.name,
        status: getWorkerStatus(w),
        earlyCount: 0,
        annualCount: 0,
        absentCount: 0,
        totalCount: 0,
        entries: []
      });
    });

    // 2) 기간 내 기록이 있는 휴직·퇴직·삭제 근로자도 포함
    periodEntries.forEach((e) => {
      const key = getEntryWorkerKey(e);
      if (!map.has(key)) {
        const linked = e.worker_id
          ? state.workers.find((w) => Number(w.id) === Number(e.worker_id))
          : null;
        map.set(key, {
          key,
          name: linked ? linked.name : (e.worker_name || '이름 없음'),
          status: linked ? getWorkerStatus(linked) : 'retired',
          earlyCount: 0,
          annualCount: 0,
          absentCount: 0,
          totalCount: 0,
          entries: []
        });
      }

      const row = map.get(key);
      if (e.attendance_type === 'early_leave') row.earlyCount += 1;
      else if (e.attendance_type === 'annual_leave') row.annualCount += 1;
      else if (e.attendance_type === 'absent') row.absentCount += 1;
      row.totalCount += 1;
      row.entries.push(e);
    });

    const rows = Array.from(map.values());
    rows.forEach((row) => {
      row.entries.sort((a, b) => a.attendance_date.localeCompare(b.attendance_date) || (Number(a.id) - Number(b.id)));
      row.detailText = row.entries
        .map((e) => {
          const label = getTypeMeta(e.attendance_type).label;
          const dateLabel = formatShortMonthDay(e.attendance_date);
          return e.memo ? `${dateLabel} ${label}(${e.memo})` : `${dateLabel} ${label}`;
        })
        .join(', ');
    });

    return rows;
  }

  function getSelectableReportWorkers() {
    const map = new Map();
    state.workers.forEach((w) => {
      const key = getWorkerKey(w);
      map.set(key, {
        key,
        name: w.name,
        status: getWorkerStatus(w)
      });
    });
    state.entries.forEach((e) => {
      const key = getEntryWorkerKey(e);
      if (!map.has(key)) {
        map.set(key, {
          key,
          name: e.worker_name || '이름 없음',
          status: 'retired'
        });
      }
    });
    return Array.from(map.values());
  }

  function renderReportControls() {
    const btnAll = document.getElementById('attBtnViewAll');
    const btnWorker = document.getElementById('attBtnViewWorker');
    const periodBar = document.getElementById('attReportPeriodBar');
    const yearWrap = document.getElementById('attPeriodYearWrap');
    const rangeWrap = document.getElementById('attPeriodRangeWrap');
    const yearSelect = document.getElementById('attReportYearSelect');
    const startInput = document.getElementById('attReportStartDate');
    const endInput = document.getElementById('attReportEndDate');

    if (btnAll) {
      const active = state.activeReport === 'all';
      btnAll.classList.toggle('active', active);
      btnAll.setAttribute('aria-pressed', String(active));
    }
    if (btnWorker) {
      const active = state.activeReport === 'worker';
      btnWorker.classList.toggle('active', active);
      btnWorker.setAttribute('aria-pressed', String(active));
    }

    if (periodBar) periodBar.hidden = state.activeReport === null;

    document.querySelectorAll('[data-att-period-mode]').forEach((btn) => {
      const isMode = btn.dataset.attPeriodMode === state.reportPeriodMode;
      btn.classList.toggle('active', isMode);
      btn.setAttribute('aria-pressed', String(isMode));
    });

    if (yearWrap) yearWrap.hidden = state.reportPeriodMode !== 'year';
    if (rangeWrap) rangeWrap.hidden = state.reportPeriodMode !== 'range';

    if (yearSelect) {
      const baseYear = Number(getLocalMonthString().slice(0, 4));
      const yearsSet = new Set([baseYear - 1, baseYear, baseYear + 1, state.reportYear]);
      state.entries.forEach((e) => {
        if (e.attendance_date && /^\d{4}-/.test(e.attendance_date)) {
          yearsSet.add(Number(e.attendance_date.slice(0, 4)));
        }
      });
      const years = Array.from(yearsSet).filter(Number.isFinite).sort((a, b) => b - a);
      yearSelect.innerHTML = years.map((y) => `<option value="${y}">${y}년</option>`).join('');
      yearSelect.value = String(state.reportYear);
    }

    if (startInput) startInput.value = state.reportStartDate;
    if (endInput) endInput.value = state.reportEndDate;
  }

  function renderActiveReport() {
    const allCard = document.getElementById('attReportAllCard');
    const workerCard = document.getElementById('attReportWorkerCard');

    if (allCard) allCard.hidden = state.activeReport !== 'all';
    if (workerCard) workerCard.hidden = state.activeReport !== 'worker';

    if (state.activeReport === 'all') {
      renderAllWorkersReport();
    } else if (state.activeReport === 'worker') {
      renderWorkerReport();
    }
  }

  function renderAllWorkersReport() {
    const range = getReportRange();
    const periodEntries = getPeriodEntries(range);
    const rows = buildAllWorkersSummary(periodEntries);

    const periodPill = document.getElementById('attReportAllPeriodPill');
    const emptyEl = document.getElementById('attReportAllEmpty');
    const wrapEl = document.getElementById('attReportAllTableWrap');
    const tbody = document.getElementById('attReportAllBody');
    const tfoot = document.getElementById('attReportAllFoot');
    const btnPrint = document.getElementById('attBtnPrintAll');
    const btnCsv = document.getElementById('attBtnCsvAll');

    if (periodPill) periodPill.textContent = range.label;

    const hasRows = rows.length > 0;
    if (btnPrint) btnPrint.disabled = !hasRows;
    if (btnCsv) btnCsv.disabled = !hasRows;
    if (emptyEl) emptyEl.hidden = hasRows;
    if (wrapEl) wrapEl.hidden = !hasRows;

    if (!hasRows || !tbody || !tfoot) return;

    let sumEarly = 0;
    let sumAnnual = 0;
    let sumAbsent = 0;
    let sumTotal = 0;

    tbody.innerHTML = rows
      .map((row, idx) => {
        sumEarly += row.earlyCount;
        sumAnnual += row.annualCount;
        sumAbsent += row.absentCount;
        sumTotal += row.totalCount;

        const detailBadges = row.entries.length > 0
          ? row.entries
              .map((e) => {
                const meta = getTypeMeta(e.attendance_type);
                const memoPart = e.memo ? `(${escapeHtml(e.memo)})` : '';
                return `<span class="att-inline-chip ${meta.cls}">${formatShortMonthDay(e.attendance_date)} ${escapeHtml(meta.label)}${memoPart}</span>`;
              })
              .join(' ')
          : '<span class="att-muted-dash">-</span>';

        const statusTag = row.status === 'leave'
          ? ' <span class="att-worker-status-note">(휴직)</span>'
          : row.status === 'retired'
            ? ' <span class="att-worker-status-note">(퇴직)</span>'
            : '';

        return `
          <tr>
            <td>${idx + 1}</td>
            <th scope="row">${escapeHtml(row.name)}${statusTag}</th>
            <td class="num-col">${row.earlyCount > 0 ? `${row.earlyCount}회` : '-'}</td>
            <td class="num-col">${row.annualCount > 0 ? `${row.annualCount}회` : '-'}</td>
            <td class="num-col">${row.absentCount > 0 ? `${row.absentCount}회` : '-'}</td>
            <td class="num-col total-cell">${row.totalCount}회</td>
            <td class="att-detail-cell" data-empty="${row.entries.length === 0 ? 'true' : 'false'}">${detailBadges}</td>
          </tr>
        `;
      })
      .join('');

    tfoot.innerHTML = `
      <tr>
        <th scope="row" colspan="2">합계 (${rows.length}명)</th>
        <td class="num-col">${sumEarly}회</td>
        <td class="num-col">${sumAnnual}회</td>
        <td class="num-col">${sumAbsent}회</td>
        <td class="num-col total-cell">${sumTotal}회</td>
        <td class="empty-mobile-cell"></td>
      </tr>
    `;
  }

  function renderWorkerReport() {
    const range = getReportRange();
    const periodEntries = getPeriodEntries(range);
    const workers = getSelectableReportWorkers();

    const periodPill = document.getElementById('attReportWorkerPeriodPill');
    const select = document.getElementById('attReportWorkerSelect');
    const emptyPrompt = document.getElementById('attWorkerEmptyPrompt');
    const contentEl = document.getElementById('attWorkerReportContent');
    const summaryBox = document.getElementById('attWorkerSummaryBox');
    const noEntriesEl = document.getElementById('attWorkerNoEntries');
    const wrapEl = document.getElementById('attWorkerTableWrap');
    const tbody = document.getElementById('attWorkerTableBody');
    const tfoot = document.getElementById('attWorkerTableFoot');
    const btnPrint = document.getElementById('attBtnPrintWorker');
    const btnCsv = document.getElementById('attBtnCsvWorker');

    if (periodPill) periodPill.textContent = range.label;

    if (select) {
      const options = ['<option value="">근로자를 선택하세요</option>'];
      workers.forEach((w) => {
        const suffix = w.status === 'leave' ? ' [휴직]' : w.status === 'retired' ? ' [퇴직]' : '';
        options.push(`<option value="${escapeHtml(w.key)}">${escapeHtml(w.name)}${escapeHtml(suffix)}</option>`);
      });
      select.innerHTML = options.join('');
      if (state.selectedReportWorkerKey && workers.some((w) => w.key === state.selectedReportWorkerKey)) {
        select.value = state.selectedReportWorkerKey;
      } else {
        state.selectedReportWorkerKey = '';
        select.value = '';
      }
    }

    const selectedKey = state.selectedReportWorkerKey;
    const hasSelection = Boolean(selectedKey);
    if (btnPrint) btnPrint.disabled = !hasSelection;
    if (btnCsv) btnCsv.disabled = !hasSelection;
    if (emptyPrompt) emptyPrompt.hidden = hasSelection;
    if (contentEl) contentEl.hidden = !hasSelection;

    if (!hasSelection) return;

    const selectedWorker = workers.find((w) => w.key === selectedKey);
    const workerName = selectedWorker ? selectedWorker.name : resolveWorkerName(selectedKey, '');
    const workerEntries = periodEntries
      .filter((e) => getEntryWorkerKey(e) === selectedKey)
      .sort((a, b) => a.attendance_date.localeCompare(b.attendance_date) || (Number(a.id) - Number(b.id)));

    let earlyCount = 0;
    let annualCount = 0;
    let absentCount = 0;
    workerEntries.forEach((e) => {
      if (e.attendance_type === 'early_leave') earlyCount += 1;
      else if (e.attendance_type === 'annual_leave') annualCount += 1;
      else if (e.attendance_type === 'absent') absentCount += 1;
    });

    if (summaryBox) {
      summaryBox.innerHTML = `
        <div class="ot-single-worker-kpi">
          <span class="kpi-label">근로자</span>
          <strong>${escapeHtml(workerName)}</strong>
        </div>
        <div class="ot-single-worker-kpi att-kpi-early">
          <span class="kpi-label">조퇴</span>
          <strong>${earlyCount}회</strong>
        </div>
        <div class="ot-single-worker-kpi att-kpi-annual">
          <span class="kpi-label">연차</span>
          <strong>${annualCount}회</strong>
        </div>
        <div class="ot-single-worker-kpi att-kpi-absent">
          <span class="kpi-label">결근</span>
          <strong>${absentCount}회</strong>
        </div>
      `;
    }

    const hasEntries = workerEntries.length > 0;
    if (noEntriesEl) noEntriesEl.hidden = hasEntries;
    if (wrapEl) wrapEl.hidden = !hasEntries;

    if (!hasEntries || !tbody || !tfoot) return;

    tbody.innerHTML = workerEntries
      .map((entry) => {
        const meta = getTypeMeta(entry.attendance_type);
        return `
          <tr>
            <th scope="row">${formatKoreanFullDate(entry.attendance_date)}</th>
            <td><span class="att-type-badge ${meta.cls}">${escapeHtml(meta.label)}</span></td>
            <td data-empty="${entry.memo ? 'false' : 'true'}">${escapeHtml(entry.memo || '')}</td>
            <td class="action-col no-print">
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-xs" data-att-edit="${entry.id}">수정</button>
                <button type="button" class="btn btn-danger btn-xs" data-att-del="${entry.id}">삭제</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tfoot.innerHTML = `
      <tr>
        <th scope="row">합계 (${workerEntries.length}건)</th>
        <td colspan="3">조퇴 ${earlyCount}회 · 연차 ${annualCount}회 · 결근 ${absentCount}회</td>
      </tr>
    `;

    tbody.querySelectorAll('[data-att-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = state.entries.find((e) => Number(e.id) === Number(btn.dataset.attEdit));
        if (entry) openAttendanceModal(entry.attendance_date, entry.id);
      });
    });

    tbody.querySelectorAll('[data-att-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteAttendanceEntry(Number(btn.dataset.attDel));
      });
    });
  }

  // ══════════════════════════════════════════════════════
  // A4 인쇄 및 CSV 내보내기
  // ══════════════════════════════════════════════════════
  function triggerAttendancePrint(mode, sheetHtml) {
    const printSheet = document.getElementById('overtimePrintSheet');
    if (!printSheet) return;

    printSheet.innerHTML = sheetHtml;
    document.body.dataset.printMode = mode;

    const cleanup = () => {
      delete document.body.dataset.printMode;
      printSheet.innerHTML = '';
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    window.print();
  }

  function printAllWorkersAttendance() {
    const range = getReportRange();
    const periodEntries = getPeriodEntries(range);
    const rows = buildAllWorkersSummary(periodEntries);
    if (rows.length === 0) {
      showToast('인쇄할 근태 내역이 없습니다.');
      return;
    }

    const todayStr = getLocalDateString();
    const accountId = ctx()?.formatAccountIdentifier?.(getAuth().user?.email || '') || '';
    let sumEarly = 0;
    let sumAnnual = 0;
    let sumAbsent = 0;
    let sumTotal = 0;

    const rowsHtml = rows
      .map((row, idx) => {
        sumEarly += row.earlyCount;
        sumAnnual += row.annualCount;
        sumAbsent += row.absentCount;
        sumTotal += row.totalCount;
        return `
          <tr>
            <td class="center-col">${idx + 1}</td>
            <td>${escapeHtml(row.name)}</td>
            <td class="num-col">${row.earlyCount > 0 ? `${row.earlyCount}회` : '-'}</td>
            <td class="num-col">${row.annualCount > 0 ? `${row.annualCount}회` : '-'}</td>
            <td class="num-col">${row.absentCount > 0 ? `${row.absentCount}회` : '-'}</td>
            <td class="num-col"><strong>${row.totalCount}회</strong></td>
            <td>${escapeHtml(row.detailText || '-')}</td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">근태관리대장 (전체근로자)</h1>
          <div class="ot-print-meta">
            <span><strong>조회 기간:</strong> ${escapeHtml(range.label)}</span>
            <span><strong>대상 인원:</strong> ${rows.length}명</span>
            <span><strong>작성일:</strong> ${todayStr}</span>
            ${accountId ? `<span><strong>담당 계정:</strong> ${escapeHtml(accountId)}</span>` : ''}
          </div>
        </div>

        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>성명</th>
              <th>조퇴</th>
              <th>연차</th>
              <th>결근</th>
              <th>합계</th>
              <th>상세 내역</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <th colspan="2">합계 (${rows.length}명)</th>
              <td class="num-col">${sumEarly}회</td>
              <td class="num-col">${sumAnnual}회</td>
              <td class="num-col">${sumAbsent}회</td>
              <td class="num-col">${sumTotal}회</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        <p class="ot-print-note">※ 구분 기준: 조퇴 / 연차 / 결근</p>
      </div>
    `;

    triggerAttendancePrint('overtime-attendance-all', html);
  }

  function printSingleWorkerAttendance() {
    const selectedKey = state.selectedReportWorkerKey;
    if (!selectedKey) {
      showToast('먼저 근로자를 선택해 주세요.');
      return;
    }

    const range = getReportRange();
    const periodEntries = getPeriodEntries(range);
    const workers = getSelectableReportWorkers();
    const selectedWorker = workers.find((w) => w.key === selectedKey);
    const workerName = selectedWorker ? selectedWorker.name : resolveWorkerName(selectedKey, '');

    const workerEntries = periodEntries
      .filter((e) => getEntryWorkerKey(e) === selectedKey)
      .sort((a, b) => a.attendance_date.localeCompare(b.attendance_date) || (Number(a.id) - Number(b.id)));

    let earlyCount = 0;
    let annualCount = 0;
    let absentCount = 0;
    workerEntries.forEach((e) => {
      if (e.attendance_type === 'early_leave') earlyCount += 1;
      else if (e.attendance_type === 'annual_leave') annualCount += 1;
      else if (e.attendance_type === 'absent') absentCount += 1;
    });

    const todayStr = getLocalDateString();
    const detailRows = workerEntries.length > 0
      ? workerEntries
          .map((e, idx) => {
            const weekday = getWeekdayLabel(e.attendance_date);
            const meta = getTypeMeta(e.attendance_type);
            return `
              <tr>
                <td class="center-col">${idx + 1}</td>
                <td class="center-col">${e.attendance_date} (${weekday})</td>
                <td class="center-col"><span class="att-print-badge ${meta.cls}">${escapeHtml(meta.label)}</span></td>
                <td>${escapeHtml(e.memo || '')}</td>
              </tr>
            `;
          })
          .join('')
      : `
          <tr>
            <td colspan="4" class="center-col">선택한 기간에 기록된 근태 내역이 없습니다.</td>
          </tr>
        `;

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">근로자별 근태현황</h1>
          <div class="ot-print-meta">
            <span><strong>조회 기간:</strong> ${escapeHtml(range.label)}</span>
            <span><strong>작성일:</strong> ${todayStr}</span>
          </div>
        </div>

        <div class="ot-print-worker-info">
          <div><strong>성명:</strong> ${escapeHtml(workerName)}</div>
          <div><strong>총 근태 건수:</strong> ${workerEntries.length}건</div>
          <div><strong>조퇴 / 연차:</strong> 조퇴 ${earlyCount}회 · 연차 ${annualCount}회</div>
          <div><strong>결근:</strong> ${absentCount}회</div>
        </div>

        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>날짜</th>
              <th>구분</th>
              <th>메모</th>
            </tr>
          </thead>
          <tbody>${detailRows}</tbody>
          <tfoot>
            <tr>
              <th colspan="2">합계 (${workerEntries.length}건)</th>
              <td class="center-col">조퇴 ${earlyCount} · 연차 ${annualCount} · 결근 ${absentCount}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;

    triggerAttendancePrint('overtime-attendance-worker', html);
  }

  function csvCell(val) {
    return `"${String(val ?? '').replace(/"/g, '""')}"`;
  }

  function downloadCsvFile(filename, lines) {
    const csvText = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('CSV 파일을 다운로드했습니다.');
  }

  function exportAllWorkersCsv() {
    const range = getReportRange();
    const periodEntries = getPeriodEntries(range);
    const rows = buildAllWorkersSummary(periodEntries);
    if (rows.length === 0) {
      showToast('내보낼 근태 내역이 없습니다.');
      return;
    }

    let sumEarly = 0;
    let sumAnnual = 0;
    let sumAbsent = 0;
    let sumTotal = 0;

    const lines = [
      ['[근태관리대장 (전체근로자)]', range.label].map(csvCell).join(','),
      ['No.', '근로자', '조퇴', '연차', '결근', '합계', '상세 내역'].map(csvCell).join(',')
    ];

    rows.forEach((row, idx) => {
      sumEarly += row.earlyCount;
      sumAnnual += row.annualCount;
      sumAbsent += row.absentCount;
      sumTotal += row.totalCount;
      lines.push([
        idx + 1,
        row.name,
        row.earlyCount,
        row.annualCount,
        row.absentCount,
        row.totalCount,
        row.detailText || ''
      ].map(csvCell).join(','));
    });

    lines.push([
      '',
      `합계 (${rows.length}명)`,
      sumEarly,
      sumAnnual,
      sumAbsent,
      sumTotal,
      ''
    ].map(csvCell).join(','));

    downloadCsvFile(`attendance-all-${range.start}-to-${range.end}.csv`, lines);
  }

  function exportSingleWorkerCsv() {
    const selectedKey = state.selectedReportWorkerKey;
    if (!selectedKey) {
      showToast('먼저 근로자를 선택해 주세요.');
      return;
    }

    const range = getReportRange();
    const periodEntries = getPeriodEntries(range);
    const workers = getSelectableReportWorkers();
    const selectedWorker = workers.find((w) => w.key === selectedKey);
    const workerName = selectedWorker ? selectedWorker.name : resolveWorkerName(selectedKey, '');
    const safeName = String(workerName || 'worker').replace(/[\\/:*?"<>|\s]+/g, '_');

    const workerEntries = periodEntries
      .filter((e) => getEntryWorkerKey(e) === selectedKey)
      .sort((a, b) => a.attendance_date.localeCompare(b.attendance_date) || (Number(a.id) - Number(b.id)));

    let earlyCount = 0;
    let annualCount = 0;
    let absentCount = 0;
    workerEntries.forEach((e) => {
      if (e.attendance_type === 'early_leave') earlyCount += 1;
      else if (e.attendance_type === 'annual_leave') annualCount += 1;
      else if (e.attendance_type === 'absent') absentCount += 1;
    });

    const lines = [
      ['[근로자별 근태현황]', range.label].map(csvCell).join(','),
      ['근로자', workerName, '조퇴', `${earlyCount}회`, '연차', `${annualCount}회`, '결근', `${absentCount}회`].map(csvCell).join(','),
      '',
      ['날짜', '요일', '구분', '메모'].map(csvCell).join(',')
    ];

    workerEntries.forEach((e) => {
      lines.push([
        e.attendance_date,
        getWeekdayLabel(e.attendance_date),
        getTypeMeta(e.attendance_type).label,
        e.memo || ''
      ].map(csvCell).join(','));
    });

    lines.push([
      `합계 (${workerEntries.length}건)`,
      '',
      `조퇴 ${earlyCount} / 연차 ${annualCount} / 결근 ${absentCount}`,
      ''
    ].map(csvCell).join(','));

    downloadCsvFile(`attendance-${safeName}-${range.start}-to-${range.end}.csv`, lines);
  }

  function setupReportEvents() {
    document.querySelectorAll('[data-att-report]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.attReport;
        state.activeReport = state.activeReport === target ? null : target;
        renderReportControls();
        renderActiveReport();
      });
    });

    document.querySelectorAll('[data-att-period-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.reportPeriodMode = btn.dataset.attPeriodMode;
        renderReportControls();
        renderActiveReport();
      });
    });

    const btnPrevYear = document.getElementById('attBtnPrevYear');
    const btnNextYear = document.getElementById('attBtnNextYear');
    const yearSelect = document.getElementById('attReportYearSelect');
    const startInput = document.getElementById('attReportStartDate');
    const endInput = document.getElementById('attReportEndDate');
    const workerSelect = document.getElementById('attReportWorkerSelect');

    if (btnPrevYear) {
      btnPrevYear.addEventListener('click', () => {
        state.reportYear -= 1;
        renderReportControls();
        renderActiveReport();
      });
    }
    if (btnNextYear) {
      btnNextYear.addEventListener('click', () => {
        state.reportYear += 1;
        renderReportControls();
        renderActiveReport();
      });
    }
    if (yearSelect) {
      yearSelect.addEventListener('change', (e) => {
        state.reportYear = Number(e.target.value) || state.reportYear;
        renderActiveReport();
      });
    }
    if (startInput) {
      startInput.addEventListener('change', (e) => {
        if (e.target.value) {
          state.reportStartDate = e.target.value;
          renderActiveReport();
        }
      });
    }
    if (endInput) {
      endInput.addEventListener('change', (e) => {
        if (e.target.value) {
          state.reportEndDate = e.target.value;
          renderActiveReport();
        }
      });
    }
    if (workerSelect) {
      workerSelect.addEventListener('change', (e) => {
        state.selectedReportWorkerKey = e.target.value || '';
        renderWorkerReport();
      });
    }

    document.getElementById('attBtnPrintAll')?.addEventListener('click', printAllWorkersAttendance);
    document.getElementById('attBtnCsvAll')?.addEventListener('click', exportAllWorkersCsv);
    document.getElementById('attBtnPrintWorker')?.addEventListener('click', printSingleWorkerAttendance);
    document.getElementById('attBtnCsvWorker')?.addEventListener('click', exportSingleWorkerCsv);
  }

  // ── 외부(meals.js / overtime.js) 연동 훅 ──
  async function onAuthChanged(authState) {
    if (!authState || !authState.hasAccess || !authState.user?.id) {
      clearData();
      state.workers = [];
      renderAll();
      return;
    }

    syncWorkersFromOvertime();

    if (state.loadedUserId !== authState.user.id) {
      clearData();
      state.loadedUserId = authState.user.id;
      await loadAttendanceData(authState.user.id);
    } else {
      renderAll();
    }
  }

  function onLogout() {
    clearAllUserCaches();
    clearData();
    state.workers = [];
    renderAll();
  }

  function onTabActivated(tabName) {
    if (tabName === 'overtime-attendance') {
      syncWorkersFromOvertime();
      renderAll();
    }
  }

  function onWorkersChanged(workers) {
    state.workers = Array.isArray(workers) ? workers : [];
    renderAll();
  }

  window.AttendanceApp = {
    onAuthChanged,
    onLogout,
    onTabActivated,
    onWorkersChanged
  };

  window.addEventListener('DOMContentLoaded', () => {
    setupCalendarEvents();
    setupAttendanceModal();
    setupReportEvents();

    syncWorkersFromOvertime();
    const currentAuth = getAuth();
    if (currentAuth.hasAccess && currentAuth.user?.id && state.loadedUserId !== currentAuth.user.id) {
      onAuthChanged(currentAuth);
    } else {
      renderAll();
    }
  });
})();
