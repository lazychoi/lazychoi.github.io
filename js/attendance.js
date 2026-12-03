/* ══════════════════════════════════════════════════════
   attendance.js — 근로자 근태 · 연장근로 통합 달력 & 대장 출력 모듈
   - 월간 달력: 근태구분별(연장 · 일용 · 조퇴 · 연차 · 결근) 요약 표시
   - 날짜 클릭 시 달력 아래 상세 내역 표시 및 모달을 통한 근태·연장근로 등록/수정/삭제
   - 대장 출력 탭: 근태관리대장(전체근로자) 및 근로자별 근태현황 (인쇄 · CSV)
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const CACHE_KEY_PREFIX = 'attendance_app_cache_v1_';
  const ATTENDANCE_TYPES = {
    daily_work: { label: '일용', short: '일용', cls: 'is-daily' },
    early_leave: { label: '조퇴', short: '조퇴', cls: 'is-early' },
    annual_leave: { label: '연차', short: '연차', cls: 'is-annual' },
    absent: { label: '결근', short: '결근', cls: 'is-absent' }
  };
  const ATTENDANCE_TYPE_ORDER = ['daily_work', 'early_leave', 'annual_leave', 'absent'];

  const ctx = () => window.WorkAppContext;
  const otApp = () => window.OvertimeApp;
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

  function formatWon(amount) {
    if (ctx()?.formatWon) return ctx().formatWon(amount);
    return `${Math.round(Number(amount) || 0).toLocaleString('ko-KR')}원`;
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
    if (otApp()?.getWorkerStatus) {
      return otApp().getWorkerStatus(worker);
    }
    const s = worker?.employment_status;
    if (s === 'active' || s === 'leave' || s === 'retired') return s;
    return worker?.is_active === false ? 'retired' : 'active';
  }

  function getWorkerEmploymentType(worker) {
    if (otApp()?.getWorkerEmploymentType) {
      return otApp().getWorkerEmploymentType(worker);
    }
    return worker?.employment_type === 'daily' ? 'daily' : 'regular';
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

  function toTenths(hours) {
    if (otApp()?.toTenths) return otApp().toTenths(hours);
    const num = Number(hours);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.min(240, Math.max(0, Math.round(num * 10)));
  }

  function formatHoursNum(tenths) {
    return (Math.max(0, Math.round(Number(tenths) || 0)) / 10).toFixed(1);
  }

  function formatHours(tenths) {
    return `${formatHoursNum(tenths)}시간`;
  }

  function getOtAllowance(entry) {
    if (otApp()?.getEntryAllowance) return otApp().getEntryAllowance(entry);
    if (entry.allowance_amount !== undefined && entry.allowance_amount !== null) {
      return Math.round(Number(entry.allowance_amount) || 0);
    }
    const tenths = toTenths(entry.overtime_hours);
    const wage = Math.max(0, Number(entry.hourly_wage) || 10320);
    const mult = Number(entry.overtime_multiplier) || 1.5;
    return Math.round((tenths * wage * mult) / 10);
  }

  // ── 상태 ──
  const todayDate = getLocalDateString();
  const todayMonth = getLocalMonthString();
  const initialBounds = getMonthBounds(todayMonth);

  const state = {
    entries: [],
    workers: [],
    overtimeEntries: [],
    loadedUserId: null,
    dataLoadSeq: 0,
    dbMissingTable: false,

    // 달력 & 선택 날짜 상태
    currentMonth: todayMonth,
    selectedDate: todayDate,

    // 대장 출력 탭 상태
    activeReportSection: 'attendance', // 'attendance' | 'overtime'
    activeReport: 'all', // 'all' | 'worker'
    reportPeriodMode: 'month', // 'month' | 'year' | 'range'
    reportMonth: todayMonth,
    reportYear: Number(todayMonth.slice(0, 4)),
    reportStartDate: initialBounds.start,
    reportEndDate: initialBounds.end,
    selectedReportWorkerKey: '',

    // 통합 모달 상태
    modalDate: todayDate,
    modalMode: 'attendance', // 'attendance' | 'overtime'
    modalType: 'early_leave',
    editingEntryId: null,
    selectedDailyAttWorkerIds: new Set(),
    showRegularInDailyAtt: false,
    selectedModalOtWorkerIds: new Set()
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
    state.overtimeEntries = [];
    state.dbMissingTable = false;
    state.selectedReportWorkerKey = '';
    state.editingEntryId = null;
    state.selectedDailyAttWorkerIds.clear();
    state.selectedModalOtWorkerIds.clear();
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

  function syncOvertimeDataFromApp() {
    if (otApp()?.getWorkers) {
      const wList = otApp().getWorkers();
      if (Array.isArray(wList)) state.workers = wList;
    }
    if (otApp()?.getEntries) {
      const eList = otApp().getEntries();
      if (Array.isArray(eList)) state.overtimeEntries = eList;
    }
  }

  function renderAll() {
    renderCalendar();
    renderSelectedDayPanel();
    renderReportControls();
    renderActiveReport();
    window.PayslipApp?.onDataChanged?.();
  }

  // ══════════════════════════════════════════════════════
  // 월간 달력 렌더링 (근태구분별 요약 표시)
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

  function getOvertimeByDateForMonth(monthStr) {
    const map = new Map();
    const prefix = `${monthStr}-`;
    state.overtimeEntries.forEach((e) => {
      if (!e.work_date || !e.work_date.startsWith(prefix)) return;
      if (!map.has(e.work_date)) map.set(e.work_date, []);
      map.get(e.work_date).push(e);
    });
    return map;
  }

  function renderCalendar() {
    const monthInput = document.getElementById('attMonthInput');
    const monthDisplay = document.getElementById('attMonthDisplay');
    const grid = document.getElementById('attCalendarGrid');
    const overtimeCountEl = document.getElementById('attMonthOvertimeCount');
    const dailyCountEl = document.getElementById('attMonthDailyCount');
    const earlyCountEl = document.getElementById('attMonthEarlyCount');
    const annualCountEl = document.getElementById('attMonthAnnualCount');
    const absentCountEl = document.getElementById('attMonthAbsentCount');

    if (monthInput) monthInput.value = state.currentMonth;
    if (monthDisplay) monthDisplay.textContent = formatKoreanMonth(state.currentMonth);
    if (!grid) return;

    const [year, month] = state.currentMonth.split('-').map(Number);
    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const todayStr = getLocalDateString();

    const entriesByDate = getEntriesByDateForMonth(state.currentMonth);
    const overtimeByDate = getOvertimeByDateForMonth(state.currentMonth);

    let overtimeTotal = 0;
    let dailyTotal = 0;
    let earlyTotal = 0;
    let annualTotal = 0;
    let absentTotal = 0;

    entriesByDate.forEach((list) => {
      list.forEach((e) => {
        if (e.attendance_type === 'daily_work') dailyTotal += 1;
        else if (e.attendance_type === 'early_leave') earlyTotal += 1;
        else if (e.attendance_type === 'annual_leave') annualTotal += 1;
        else if (e.attendance_type === 'absent') absentTotal += 1;
      });
    });

    overtimeByDate.forEach((list) => {
      overtimeTotal += list.length;
    });

    if (overtimeCountEl) overtimeCountEl.textContent = String(overtimeTotal);
    if (dailyCountEl) dailyCountEl.textContent = String(dailyTotal);
    if (earlyCountEl) earlyCountEl.textContent = String(earlyTotal);
    if (annualCountEl) annualCountEl.textContent = String(annualTotal);
    if (absentCountEl) absentCountEl.textContent = String(absentTotal);

    const cells = [];

    for (let i = 0; i < firstWeekday; i++) {
      cells.push('<div class="att-cal-empty" aria-hidden="true"></div>');
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const weekday = (firstWeekday + day - 1) % 7;
      const dayAtt = entriesByDate.get(dateStr) || [];
      const dayOt = overtimeByDate.get(dateStr) || [];

      const counts = {
        overtime: dayOt.length,
        daily_work: 0,
        early_leave: 0,
        annual_leave: 0,
        absent: 0
      };
      dayAtt.forEach((e) => {
        if (Object.prototype.hasOwnProperty.call(counts, e.attendance_type)) {
          counts[e.attendance_type] += 1;
        }
      });

      const totalCount = counts.overtime + dayAtt.length;
      const isSelected = state.selectedDate === dateStr;

      const cls = ['att-cal-day'];
      if (weekday === 0) cls.push('is-sun');
      if (weekday === 6) cls.push('is-sat');
      if (dateStr === todayStr) cls.push('is-today');
      if (totalCount > 0) cls.push('has-entries');
      if (isSelected) cls.push('is-selected');

      const summaryBadges = [];
      if (counts.overtime > 0) {
        const otTenths = dayOt.reduce((sum, item) => sum + toTenths(item.overtime_hours), 0);
        summaryBadges.push(`
          <span class="att-cal-summary-pill is-overtime" title="연장근로 ${counts.overtime}건 (${formatHours(otTenths)})">
            <span class="att-cal-sum-label">연장</span>
            <strong class="att-cal-sum-count">${counts.overtime}</strong>
          </span>
        `);
      }
      ATTENDANCE_TYPE_ORDER.forEach((typeKey) => {
        if (counts[typeKey] > 0) {
          const meta = getTypeMeta(typeKey);
          summaryBadges.push(`
            <span class="att-cal-summary-pill ${meta.cls}" title="${meta.label} ${counts[typeKey]}건">
              <span class="att-cal-sum-label">${escapeHtml(meta.short)}</span>
              <strong class="att-cal-sum-count">${counts[typeKey]}</strong>
            </span>
          `);
        }
      });

      const ariaSummaryParts = [];
      if (counts.overtime > 0) ariaSummaryParts.push(`연장 ${counts.overtime}건`);
      if (counts.daily_work > 0) ariaSummaryParts.push(`일용 ${counts.daily_work}건`);
      if (counts.early_leave > 0) ariaSummaryParts.push(`조퇴 ${counts.early_leave}건`);
      if (counts.annual_leave > 0) ariaSummaryParts.push(`연차 ${counts.annual_leave}건`);
      if (counts.absent > 0) ariaSummaryParts.push(`결근 ${counts.absent}건`);

      const ariaLabel = ariaSummaryParts.length > 0
        ? `${formatKoreanFullDate(dateStr)} ${ariaSummaryParts.join(', ')}`
        : `${formatKoreanFullDate(dateStr)} 상세 보기`;

      cells.push(`
        <button
          type="button"
          class="${cls.join(' ')}"
          data-att-date="${dateStr}"
          role="gridcell"
          aria-selected="${String(isSelected)}"
          aria-label="${escapeHtml(ariaLabel)}"
        >
          <span class="att-cal-day-num">${day}</span>
          <div class="att-cal-day-items">${summaryBadges.join('')}</div>
        </button>
      `);
    }

    const totalRendered = firstWeekday + daysInMonth;
    const trailingEmpty = (7 - (totalRendered % 7)) % 7;
    for (let i = 0; i < trailingEmpty; i++) {
      cells.push('<div class="att-cal-empty" aria-hidden="true"></div>');
    }

    grid.innerHTML = cells.join('');

    grid.querySelectorAll('[data-att-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextDate = btn.dataset.attDate;
        if (!nextDate) return;
        state.selectedDate = nextDate;
        renderCalendar();
        renderSelectedDayPanel();
      });
    });
  }

  function setupCalendarEvents() {
    const btnPrev = document.getElementById('attBtnPrevMonth');
    const btnNext = document.getElementById('attBtnNextMonth');
    const btnThis = document.getElementById('attBtnThisMonth');
    const monthInput = document.getElementById('attMonthInput');
    const btnAddAtt = document.getElementById('attBtnOpenAddAttendance');
    const btnAddOt = document.getElementById('attBtnOpenAddOvertime');

    const moveToMonth = (nextMonth) => {
      if (!nextMonth || !/^\d{4}-\d{2}$/.test(nextMonth)) return;
      state.currentMonth = nextMonth;
      if (!state.selectedDate || !state.selectedDate.startsWith(`${nextMonth}-`)) {
        const today = getLocalDateString();
        state.selectedDate = today.startsWith(`${nextMonth}-`) ? today : `${nextMonth}-01`;
      }
      renderCalendar();
      renderSelectedDayPanel();
    };

    if (btnPrev) btnPrev.addEventListener('click', () => moveToMonth(shiftMonthString(state.currentMonth, -1)));
    if (btnNext) btnNext.addEventListener('click', () => moveToMonth(shiftMonthString(state.currentMonth, 1)));
    if (btnThis) {
      btnThis.addEventListener('click', () => {
        const today = getLocalDateString();
        state.currentMonth = getLocalMonthString();
        state.selectedDate = today;
        renderCalendar();
        renderSelectedDayPanel();
      });
    }
    if (monthInput) {
      monthInput.addEventListener('change', (e) => {
        if (e.target.value) moveToMonth(e.target.value);
      });
    }

    if (btnAddAtt) {
      btnAddAtt.addEventListener('click', () => {
        openAttendanceModal(state.selectedDate || getLocalDateString(), null, 'attendance');
      });
    }
    if (btnAddOt) {
      btnAddOt.addEventListener('click', () => {
        openAttendanceModal(state.selectedDate || getLocalDateString(), null, 'overtime');
      });
    }
  }

  // ══════════════════════════════════════════════════════
  // 달력 아래: 선택 날짜 상세 내역 패널
  // ══════════════════════════════════════════════════════
  function getDayEntries(dateStr) {
    const workerOrder = new Map(state.workers.map((w, idx) => [Number(w.id), idx]));
    return state.entries
      .filter((e) => e.attendance_date === dateStr)
      .sort((a, b) => {
        const typeA = ATTENDANCE_TYPE_ORDER.indexOf(a.attendance_type);
        const typeB = ATTENDANCE_TYPE_ORDER.indexOf(b.attendance_type);
        if (typeA !== typeB) return typeA - typeB;
        const ordA = a.worker_id ? (workerOrder.get(Number(a.worker_id)) ?? 9999) : 9999;
        const ordB = b.worker_id ? (workerOrder.get(Number(b.worker_id)) ?? 9999) : 9999;
        if (ordA !== ordB) return ordA - ordB;
        return Number(a.id) - Number(b.id);
      });
  }

  function getDayOvertimeEntries(dateStr) {
    const workerOrder = new Map(state.workers.map((w, idx) => [Number(w.id), idx]));
    return state.overtimeEntries
      .filter((e) => e.work_date === dateStr)
      .sort((a, b) => {
        const ordA = a.worker_id ? (workerOrder.get(Number(a.worker_id)) ?? 9999) : 9999;
        const ordB = b.worker_id ? (workerOrder.get(Number(b.worker_id)) ?? 9999) : 9999;
        if (ordA !== ordB) return ordA - ordB;
        return Number(a.id) - Number(b.id);
      });
  }

  function renderSelectedDayPanel() {
    const headingEl = document.getElementById('attSelectedDayHeading');
    const summaryEl = document.getElementById('attSelectedDaySummary');
    const listEl = document.getElementById('attSelectedDayList');
    if (!listEl) return;

    const dateStr = state.selectedDate || getLocalDateString();
    const dayAtt = getDayEntries(dateStr);
    const dayOt = getDayOvertimeEntries(dateStr);

    if (headingEl) {
      headingEl.textContent = `📅 ${formatKoreanFullDate(dateStr)} 상세 내역`;
    }

    if (summaryEl) {
      const summaryParts = [];
      const typeCounts = { daily_work: 0, early_leave: 0, annual_leave: 0, absent: 0 };
      dayAtt.forEach((e) => {
        if (Object.prototype.hasOwnProperty.call(typeCounts, e.attendance_type)) {
          typeCounts[e.attendance_type] += 1;
        }
      });
      if (dayOt.length > 0) {
        const otTenths = dayOt.reduce((s, e) => s + toTenths(e.overtime_hours), 0);
        const otPay = dayOt.reduce((s, e) => s + getOtAllowance(e), 0);
        summaryParts.push(`연장 ${dayOt.length}명 (${formatHours(otTenths)} · ${formatWon(otPay)})`);
      }
      ATTENDANCE_TYPE_ORDER.forEach((typeKey) => {
        if (typeCounts[typeKey] > 0) {
          summaryParts.push(`${getTypeMeta(typeKey).label} ${typeCounts[typeKey]}명`);
        }
      });
      summaryEl.textContent = summaryParts.length > 0
        ? summaryParts.join(' · ')
        : '등록된 근태 및 연장근로 내역이 없습니다';
    }

    if (dayAtt.length === 0 && dayOt.length === 0) {
      listEl.innerHTML = `
        <div class="empty-inline">
          ${formatKoreanFullDate(dateStr)}에 등록된 근태·연장근로 내역이 없습니다. 상단의 <strong>+ 근태 등록</strong> 또는 <strong>+ 연장 등록</strong> 버튼을 눌러 추가하세요.
        </div>
      `;
      return;
    }

    const sectionsHtml = [];

    if (dayAtt.length > 0) {
      const attRowsHtml = dayAtt
        .map((entry) => {
          const meta = getTypeMeta(entry.attendance_type);
          const workerName = resolveWorkerName(getEntryWorkerKey(entry), entry.worker_name);
          const linkedWorker = entry.worker_id
            ? state.workers.find((w) => Number(w.id) === Number(entry.worker_id))
            : null;
          const empTag = linkedWorker && getWorkerEmploymentType(linkedWorker) === 'daily'
            ? '<span class="att-worker-type-mini is-daily">일용직</span>'
            : '';

          return `
            <div class="att-day-detail-item">
              <div class="att-day-detail-main">
                <span class="att-type-badge ${meta.cls}">${escapeHtml(meta.label)}</span>
                <strong class="att-day-detail-worker">${escapeHtml(workerName)}</strong>
                ${empTag}
                ${entry.memo ? `<span class="att-day-detail-memo">${escapeHtml(entry.memo)}</span>` : ''}
              </div>
              <div class="att-modal-day-actions">
                <button type="button" class="btn btn-secondary btn-xs" data-day-att-edit="${entry.id}">수정</button>
                <button type="button" class="btn btn-danger btn-xs" data-day-att-del="${entry.id}">삭제</button>
              </div>
            </div>
          `;
        })
        .join('');

      sectionsHtml.push(`
        <div class="att-day-group">
          <h3 class="att-day-group-title">근태 내역 <span class="count-pill">${dayAtt.length}건</span></h3>
          <div class="att-day-detail-list">${attRowsHtml}</div>
        </div>
      `);
    }

    if (dayOt.length > 0) {
      const otRowsHtml = dayOt
        .map((entry) => {
          const workerName = resolveWorkerName(getEntryWorkerKey(entry), entry.worker_name);
          const tenths = toTenths(entry.overtime_hours);
          const allowance = getOtAllowance(entry);

          return `
            <div class="att-day-detail-item">
              <div class="att-day-detail-main">
                <span class="att-type-badge is-overtime">연장</span>
                <strong class="att-day-detail-worker">${escapeHtml(workerName)}</strong>
                <span class="att-day-ot-hours">${formatHours(tenths)}</span>
                <span class="att-day-ot-amount">${formatWon(allowance)}</span>
                ${entry.memo ? `<span class="att-day-detail-memo">${escapeHtml(entry.memo)}</span>` : ''}
              </div>
              <div class="att-modal-day-actions">
                <button type="button" class="btn btn-secondary btn-xs" data-day-ot-edit="${entry.id}">수정</button>
                <button type="button" class="btn btn-danger btn-xs" data-day-ot-del="${entry.id}">삭제</button>
              </div>
            </div>
          `;
        })
        .join('');

      sectionsHtml.push(`
        <div class="att-day-group">
          <h3 class="att-day-group-title">연장근로 내역 <span class="count-pill">${dayOt.length}건</span></h3>
          <div class="att-day-detail-list">${otRowsHtml}</div>
        </div>
      `);
    }

    listEl.innerHTML = sectionsHtml.join('');

    listEl.querySelectorAll('[data-day-att-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openAttendanceModal(dateStr, Number(btn.dataset.dayAttEdit), 'attendance');
      });
    });
    listEl.querySelectorAll('[data-day-att-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteAttendanceEntry(Number(btn.dataset.dayAttDel));
      });
    });
    listEl.querySelectorAll('[data-day-ot-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        otApp()?.openEditOvertimeEntryModal?.(Number(btn.dataset.dayOtEdit));
      });
    });
    listEl.querySelectorAll('[data-day-ot-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        otApp()?.deleteOvertimeEntry?.(Number(btn.dataset.dayOtDel));
      });
    });
  }

  // ══════════════════════════════════════════════════════
  // 통합 등록 모달 (근태 등록 [일용·조퇴·연차·결근] + 연장근로 등록)
  // ══════════════════════════════════════════════════════
  function syncModalModeUI() {
    const modeBar = document.getElementById('attModalModeBar');
    const attForm = document.getElementById('attendanceForm');
    const otForm = document.getElementById('attOvertimeForm');
    const titleEl = document.getElementById('attendanceDialogTitle');
    const dateLabel = formatKoreanFullDate(state.modalDate);

    const isEditingAtt = state.modalMode === 'attendance' && Boolean(state.editingEntryId);
    if (modeBar) modeBar.hidden = isEditingAtt;

    document.querySelectorAll('[data-att-modal-mode]').forEach((btn) => {
      const active = btn.dataset.attModalMode === state.modalMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    if (attForm) attForm.hidden = state.modalMode !== 'attendance';
    if (otForm) otForm.hidden = state.modalMode !== 'overtime';

    if (titleEl) {
      if (isEditingAtt) {
        titleEl.textContent = `✏️ ${dateLabel} 근태 수정`;
      } else if (state.modalMode === 'overtime') {
        titleEl.textContent = `⏱️ ${dateLabel} 연장근로 등록`;
      } else {
        titleEl.textContent = `📅 ${dateLabel} 근태 등록`;
      }
    }

    if (state.modalMode === 'overtime') {
      renderModalOvertimeWorkers(state.modalDate);
    }
  }

  function syncModalTypeButtons() {
    document.querySelectorAll('#attendanceForm [data-att-type]').forEach((btn) => {
      const active = btn.dataset.attType === state.modalType;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const isDailyBatch = !state.editingEntryId && state.modalType === 'daily_work';
    const singleGroup = document.getElementById('attSingleWorkerGroup');
    const batchGroup = document.getElementById('attDailyBatchGroup');

    if (singleGroup) singleGroup.hidden = isDailyBatch;
    if (batchGroup) batchGroup.hidden = !isDailyBatch;

    if (isDailyBatch) {
      renderModalDailyAttendanceWorkers(state.modalDate);
    }
  }

  function getDailyAttCandidates(dateStr) {
    const dayEntryByKey = new Map(getDayEntries(dateStr).map((e) => [getEntryWorkerKey(e), e]));
    return getActiveWorkers().filter((w) => {
      if (dayEntryByKey.has(getWorkerKey(w))) return false;
      if (state.showRegularInDailyAtt) return true;
      return getWorkerEmploymentType(w) === 'daily';
    });
  }

  function syncDailyAttSelectionUI(candidates) {
    const hintEl = document.getElementById('attDailySelectedHint');
    const btnToggleAll = document.getElementById('attBtnToggleAllDaily');
    const selectedCount = candidates.filter((w) => state.selectedDailyAttWorkerIds.has(Number(w.id))).length;

    if (hintEl) hintEl.textContent = `${selectedCount}명 선택`;
    if (btnToggleAll) {
      const allSelected = candidates.length > 0 && selectedCount === candidates.length;
      btnToggleAll.textContent = allSelected ? '선택 해제' : '전체 선택';
      btnToggleAll.disabled = candidates.length === 0;
    }
  }

  function renderModalDailyAttendanceWorkers(dateStr) {
    const listEl = document.getElementById('attDailyWorkersList');
    if (!listEl) return;

    const candidates = getDailyAttCandidates(dateStr);
    const candidateIds = new Set(candidates.map((w) => Number(w.id)));
    for (const id of Array.from(state.selectedDailyAttWorkerIds)) {
      if (!candidateIds.has(id)) state.selectedDailyAttWorkerIds.delete(id);
    }

    if (candidates.length === 0) {
      const hasAnyDaily = getActiveWorkers().some((w) => getWorkerEmploymentType(w) === 'daily');
      const emptyMsg = !hasAnyDaily && !state.showRegularInDailyAtt
        ? '등록된 재직 일용직 근로자가 없습니다. 상단의 <strong>정규직 포함</strong>을 체크하거나 근로자 관리에서 일용직 근로자를 추가해 주세요.'
        : '선택 가능한 미등록 근로자가 없습니다.';
      listEl.innerHTML = `<div class="empty-inline" style="grid-column: 1 / -1;">${emptyMsg}</div>`;
      syncDailyAttSelectionUI([]);
      return;
    }

    listEl.innerHTML = candidates
      .map((w) => {
        const id = Number(w.id);
        const isChecked = state.selectedDailyAttWorkerIds.has(id);
        const empType = getWorkerEmploymentType(w);
        const badgeHtml = empType === 'daily'
          ? '<span class="ot-worker-dept">일용직</span>'
          : '<span class="ot-worker-dept">정규직</span>';
        return `
          <div class="ot-worker-check-card ${isChecked ? 'is-checked' : ''}">
            <label class="ot-worker-check-label">
              <input type="checkbox" class="entry-select-checkbox" data-att-daily-worker="${id}" ${isChecked ? 'checked' : ''}>
              <span class="ot-worker-check-meta">
                <span class="ot-worker-check-name">${escapeHtml(w.name)}</span>
                ${badgeHtml}
              </span>
            </label>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-att-daily-worker]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.attDailyWorker);
        if (cb.checked) state.selectedDailyAttWorkerIds.add(id);
        else state.selectedDailyAttWorkerIds.delete(id);
        cb.closest('.ot-worker-check-card')?.classList.toggle('is-checked', cb.checked);
        syncDailyAttSelectionUI(candidates);
      });
    });

    syncDailyAttSelectionUI(candidates);
  }

  function populateModalWorkerSelect(dateStr, selectedWorkerKey = '') {
    const select = document.getElementById('attWorkerSelect');
    const noWorkersHint = document.getElementById('attNoWorkersHint');
    if (!select) return;

    const activeWorkers = getActiveWorkers();
    const dayEntries = getDayEntries(dateStr);
    const dayEntryByKey = new Map(dayEntries.map((e) => [getEntryWorkerKey(e), e]));

    const candidateWorkers = [...activeWorkers];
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
      const empSuffix = getWorkerEmploymentType(w) === 'daily' ? ' [일용직]' : '';
      const statusSuffix = status === 'leave' ? ' [휴직]' : status === 'retired' ? ' [퇴직]' : '';
      const existingSuffix = existing ? ` (${getTypeMeta(existing.attendance_type).label} 등록됨)` : '';
      options.push(
        `<option value="${escapeHtml(key)}">${escapeHtml(w.name)}${escapeHtml(empSuffix)}${escapeHtml(statusSuffix)}${escapeHtml(existingSuffix)}</option>`
      );
    });

    if (selectedWorkerKey && selectedWorkerKey.startsWith('name:')) {
      const nameOnly = selectedWorkerKey.slice(5);
      options.push(
        `<option value="${escapeHtml(selectedWorkerKey)}">${escapeHtml(nameOnly)} [삭제된 근로자]</option>`
      );
    }

    select.innerHTML = options.join('');
    select.value = selectedWorkerKey || '';
  }

  function applyEntryToModalForm(entry, defaultType = 'early_leave') {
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
      state.modalType = defaultType;
      if (editIdEl) editIdEl.value = '';
      if (memoEl) memoEl.value = '';
      if (btnDelete) btnDelete.hidden = true;
      if (btnSubmit) btnSubmit.textContent = '저장';
    }
    syncModalTypeButtons();
  }

  // ── 모달 내부: 연장근로 등록 폼 ──
  function getUnrecordedOvertimeWorkers(dateStr) {
    const recordedIds = new Set(
      state.overtimeEntries
        .filter((e) => e.work_date === dateStr && e.worker_id)
        .map((e) => Number(e.worker_id))
    );
    return getActiveWorkers().filter((w) => !recordedIds.has(Number(w.id)));
  }

  function syncModalOvertimeSaveUI() {
    const unrecorded = getUnrecordedOvertimeWorkers(state.modalDate);
    const selectedWorkers = unrecorded.filter((w) => state.selectedModalOtWorkerIds.has(Number(w.id)));
    const selectedCount = selectedWorkers.length;

    const hintEl = document.getElementById('attOtSelectedHint');
    const btnToggleAll = document.getElementById('attOtBtnToggleSelectAll');
    const hoursInput = document.getElementById('attOtHoursInput');
    const previewEl = document.getElementById('attOtSavePreview');
    const btnSubmit = document.getElementById('attOtBtnSubmit');

    if (hintEl) hintEl.textContent = `${selectedCount}명 선택`;
    if (btnToggleAll) {
      const allSelected = unrecorded.length > 0 && selectedCount === unrecorded.length;
      btnToggleAll.textContent = allSelected ? '선택 해제' : '전체 선택';
      btnToggleAll.disabled = unrecorded.length === 0;
    }

    const rawHours = (hoursInput?.value || '').trim();
    const hasHoursVal = rawHours !== '';
    const parsedHours = Number(rawHours);
    const isValidHours = hasHoursVal && Number.isFinite(parsedHours) && parsedHours >= 0 && parsedHours <= 24;
    const tenths = isValidHours ? toTenths(rawHours) : 0;

    if (selectedCount === 0) {
      if (previewEl) {
        previewEl.textContent = '시간을 입력하고 해당 근로자를 체크한 뒤 저장하세요.';
        previewEl.classList.remove('is-ready');
      }
      if (btnSubmit) btnSubmit.disabled = true;
      return;
    }

    if (!isValidHours) {
      if (previewEl) {
        previewEl.textContent = `${selectedCount}명 선택됨 — 연장 시간(0.0 ~ 24.0)을 입력해 주세요.`;
        previewEl.classList.remove('is-ready');
      }
      if (btnSubmit) btnSubmit.disabled = true;
      return;
    }

    let estTotal = 0;
    selectedWorkers.forEach((w) => {
      const wage = Number(w.hourly_wage) || (otApp()?.getDefaultWageForWorker?.(w) ?? 10320);
      const mult = Number(w.overtime_multiplier) || 1.5;
      estTotal += Math.round((tenths * wage * mult) / 10);
    });

    if (previewEl) {
      previewEl.textContent = `선택 ${selectedCount}명 × ${formatHours(tenths)} → 예상 수당 ${formatWon(estTotal)}`;
      previewEl.classList.add('is-ready');
    }
    if (btnSubmit) btnSubmit.disabled = false;
  }

  function renderModalOvertimeWorkers(dateStr) {
    const listEl = document.getElementById('attOtWorkersList');
    if (!listEl) return;

    const activeWorkers = getActiveWorkers();
    const unrecorded = getUnrecordedOvertimeWorkers(dateStr);
    const unrecordedIds = new Set(unrecorded.map((w) => Number(w.id)));

    for (const id of Array.from(state.selectedModalOtWorkerIds)) {
      if (!unrecordedIds.has(id)) state.selectedModalOtWorkerIds.delete(id);
    }

    if (activeWorkers.length === 0) {
      listEl.innerHTML = '<div class="empty-inline" style="grid-column: 1 / -1;">등록된 재직 근로자가 없습니다. 근로자 관리에서 먼저 추가해 주세요.</div>';
      syncModalOvertimeSaveUI();
      return;
    }

    if (unrecorded.length === 0) {
      listEl.innerHTML = '<div class="empty-inline" style="grid-column: 1 / -1;">모든 재직 근로자의 당일 연장시간이 이미 등록되었습니다.</div>';
      syncModalOvertimeSaveUI();
      return;
    }

    listEl.innerHTML = unrecorded
      .map((w) => {
        const id = Number(w.id);
        const isChecked = state.selectedModalOtWorkerIds.has(id);
        const empType = getWorkerEmploymentType(w);
        const badgeHtml = empType === 'daily'
          ? '<span class="ot-worker-dept">일용직</span>'
          : '';
        return `
          <div class="ot-worker-check-card ${isChecked ? 'is-checked' : ''}">
            <label class="ot-worker-check-label">
              <input type="checkbox" class="entry-select-checkbox" data-att-ot-worker="${id}" ${isChecked ? 'checked' : ''}>
              <span class="ot-worker-check-meta">
                <span class="ot-worker-check-name">${escapeHtml(w.name)}</span>
                ${badgeHtml}
              </span>
            </label>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-att-ot-worker]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.attOtWorker);
        if (cb.checked) state.selectedModalOtWorkerIds.add(id);
        else state.selectedModalOtWorkerIds.delete(id);
        cb.closest('.ot-worker-check-card')?.classList.toggle('is-checked', cb.checked);
        syncModalOvertimeSaveUI();
      });
    });

    syncModalOvertimeSaveUI();
  }

  function openAttendanceModal(dateStr, editEntryId = null, initialMode = 'attendance') {
    if (!getAuth().hasAccess || !dateStr) return;

    state.modalDate = dateStr;
    state.selectedDailyAttWorkerIds.clear();
    state.selectedModalOtWorkerIds.clear();
    state.modalMode = editEntryId ? 'attendance' : (initialMode === 'overtime' ? 'overtime' : 'attendance');

    const dateInput = document.getElementById('attFormDate');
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
      applyEntryToModalForm(null, 'early_leave');
    }

    const otMemoInput = document.getElementById('attOtMemoInput');
    if (otMemoInput) otMemoInput.value = '';

    syncModalModeUI();

    const dialog = document.getElementById('attendanceDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function getAttendanceSaveErrorMsg(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    if (code === '23514' || msg.toLowerCase().includes('attendance_type')) {
      setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 일용 근태 저장이 활성화됩니다.');
      return 'DB 제약조건이 아직 "일용" 구분을 허용하지 않습니다.\nSupabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행해 주세요.';
    }
    return msg;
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
    const memo = (document.getElementById('attMemoInput')?.value || '').trim();
    const isDailyBatch = !state.editingEntryId && state.modalType === 'daily_work';

    const submitBtn = document.getElementById('attBtnSubmit');

    // 1) 일용 다중 체크 일괄 등록
    if (isDailyBatch) {
      const candidates = getDailyAttCandidates(dateStr);
      const selectedWorkers = candidates.filter((w) => state.selectedDailyAttWorkerIds.has(Number(w.id)));
      if (selectedWorkers.length === 0) {
        alert('근무한 근로자를 1명 이상 선택해 주세요.');
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '저장 중...';
      }

      try {
        const nowIso = new Date().toISOString();
        const rows = selectedWorkers.map((w) => ({
          user_id: auth.user.id,
          attendance_date: dateStr,
          worker_id: Number(w.id),
          worker_name: w.name,
          attendance_type: 'daily_work',
          memo,
          updated_at: nowIso
        }));

        const { data, error } = await supabaseClient
          .from('attendance_entries')
          .upsert(rows, { onConflict: 'user_id,worker_id,attendance_date' })
          .select();
        if (error) throw error;

        if (Array.isArray(data)) {
          const upsertedIds = new Set(data.map((r) => Number(r.id)));
          state.entries = data.concat(state.entries.filter((e) => !upsertedIds.has(Number(e.id))));
        }

        state.selectedDailyAttWorkerIds.clear();
        saveLocalCache(auth.user.id);
        renderAll();
        showToast(`${selectedWorkers.length}명 일용 근태를 저장했습니다.`);

        const dialog = document.getElementById('attendanceDialog');
        if (dialog && dialog.open) dialog.close();
      } catch (err) {
        console.error('[Attendance] Batch daily_work save failed:', err);
        alert('일용 근태 저장 실패: ' + getAttendanceSaveErrorMsg(err));
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = '저장';
        }
      }
      return;
    }

    // 2) 단건 등록/수정 (조퇴·연차·결근 또는 기존 기록 수정)
    const workerKey = document.getElementById('attWorkerSelect')?.value || '';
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

    let existingId = state.editingEntryId;
    if (!existingId && workerId !== null) {
      const dup = state.entries.find(
        (e) => e.attendance_date === dateStr && Number(e.worker_id) === Number(workerId)
      );
      if (dup) existingId = Number(dup.id);
    }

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
      alert('근태 저장 실패: ' + getAttendanceSaveErrorMsg(err));
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = state.editingEntryId ? '수정 저장' : '저장';
      }
    }
  }

  async function handleModalOvertimeSubmit(event) {
    event.preventDefault();
    const saveFn = otApp()?.saveDailyOvertimeForDate;
    if (!saveFn) {
      alert('연장근로 저장 모듈이 준비되지 않았습니다.');
      return;
    }

    const unrecorded = getUnrecordedOvertimeWorkers(state.modalDate);
    const workerIds = unrecorded
      .filter((w) => state.selectedModalOtWorkerIds.has(Number(w.id)))
      .map((w) => Number(w.id));

    if (workerIds.length === 0) {
      alert('연장근로를 등록할 근로자를 선택해 주세요.');
      return;
    }

    const hoursInput = document.getElementById('attOtHoursInput');
    const memoInput = document.getElementById('attOtMemoInput');
    const rawHours = (hoursInput?.value || '').trim();
    const parsedHours = Number(rawHours);
    if (rawHours === '' || !Number.isFinite(parsedHours) || parsedHours < 0 || parsedHours > 24) {
      alert('연장 시간은 0.0 ~ 24.0시간 범위로 입력해 주세요.');
      hoursInput?.focus();
      return;
    }

    const btnSubmit = document.getElementById('attOtBtnSubmit');
    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.textContent = '저장 중...';
    }

    try {
      const res = await saveFn(state.modalDate, workerIds, parsedHours, memoInput?.value || '');
      state.selectedModalOtWorkerIds.clear();
      if (memoInput) memoInput.value = '';
      showToast(`${formatKoreanFullDate(state.modalDate)} · ${res.count}명 (${formatHours(res.tenths)}) 연장근로 저장 완료`);
      document.getElementById('attendanceDialog')?.close();
    } catch (err) {
      console.error('[Attendance] Overtime save failed:', err);
      alert('연장근로 저장 실패: ' + err.message);
    } finally {
      if (btnSubmit) {
        btnSubmit.textContent = '연장근로 저장';
      }
      syncModalOvertimeSaveUI();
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
    const otForm = document.getElementById('attOvertimeForm');
    const workerSelect = document.getElementById('attWorkerSelect');
    const btnDelete = document.getElementById('attBtnDeleteEntry');
    const btnGoAddWorker = document.getElementById('attBtnGoAddWorker');
    const includeRegularCb = document.getElementById('attDailyIncludeRegular');
    const btnToggleAllDaily = document.getElementById('attBtnToggleAllDaily');
    const otHoursInput = document.getElementById('attOtHoursInput');
    const otBtnMinus = document.getElementById('attOtBtnHoursMinus');
    const otBtnPlus = document.getElementById('attOtBtnHoursPlus');
    const otBtnToggleAll = document.getElementById('attOtBtnToggleSelectAll');

    document.querySelectorAll('[data-att-modal-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.editingEntryId) return;
        state.modalMode = btn.dataset.attModalMode === 'overtime' ? 'overtime' : 'attendance';
        syncModalModeUI();
      });
    });

    document.querySelectorAll('#attendanceForm [data-att-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.modalType = btn.dataset.attType;
        syncModalTypeButtons();
      });
    });

    if (includeRegularCb) {
      includeRegularCb.addEventListener('change', () => {
        state.showRegularInDailyAtt = includeRegularCb.checked;
        renderModalDailyAttendanceWorkers(state.modalDate);
      });
    }

    if (btnToggleAllDaily) {
      btnToggleAllDaily.addEventListener('click', () => {
        const candidates = getDailyAttCandidates(state.modalDate);
        const allSelected = candidates.length > 0 && candidates.every((w) => state.selectedDailyAttWorkerIds.has(Number(w.id)));
        state.selectedDailyAttWorkerIds.clear();
        if (!allSelected) {
          candidates.forEach((w) => state.selectedDailyAttWorkerIds.add(Number(w.id)));
        }
        renderModalDailyAttendanceWorkers(state.modalDate);
      });
    }

    if (workerSelect) {
      workerSelect.addEventListener('change', () => {
        const key = workerSelect.value;
        const dateStr = document.getElementById('attFormDate')?.value || state.modalDate;
        if (!key) {
          applyEntryToModalForm(null, state.modalType);
          return;
        }
        const existing = getDayEntries(dateStr).find((e) => getEntryWorkerKey(e) === key);
        if (existing) {
          applyEntryToModalForm(existing);
        } else {
          applyEntryToModalForm(null, state.modalType);
        }
      });
    }

    if (btnDelete) {
      btnDelete.addEventListener('click', async () => {
        if (!state.editingEntryId) return;
        const deletedId = state.editingEntryId;
        const ok = await deleteAttendanceEntry(deletedId);
        if (ok) {
          document.getElementById('attendanceDialog')?.close();
        }
      });
    }

    if (btnGoAddWorker) {
      btnGoAddWorker.addEventListener('click', () => {
        document.getElementById('attendanceDialog')?.close();
        otApp()?.openAddWorkerModal?.();
      });
    }

    const stepOtHours = (deltaTenths) => {
      if (!otHoursInput) return;
      const current = toTenths(otHoursInput.value);
      const next = Math.min(240, Math.max(0, current + deltaTenths));
      otHoursInput.value = formatHoursNum(next);
      syncModalOvertimeSaveUI();
    };

    if (otBtnMinus) otBtnMinus.addEventListener('click', () => stepOtHours(-5));
    if (otBtnPlus) otBtnPlus.addEventListener('click', () => stepOtHours(5));
    if (otHoursInput) {
      otHoursInput.addEventListener('input', syncModalOvertimeSaveUI);
      otHoursInput.addEventListener('blur', () => {
        const raw = otHoursInput.value.trim();
        if (raw === '') return;
        otHoursInput.value = formatHoursNum(toTenths(raw));
        syncModalOvertimeSaveUI();
      });
    }

    if (otBtnToggleAll) {
      otBtnToggleAll.addEventListener('click', () => {
        const unrecorded = getUnrecordedOvertimeWorkers(state.modalDate);
        const allSelected = unrecorded.length > 0 && unrecorded.every((w) => state.selectedModalOtWorkerIds.has(Number(w.id)));
        state.selectedModalOtWorkerIds.clear();
        if (!allSelected) {
          unrecorded.forEach((w) => state.selectedModalOtWorkerIds.add(Number(w.id)));
        }
        renderModalOvertimeWorkers(state.modalDate);
      });
    }

    if (form) form.addEventListener('submit', handleAttendanceSubmit);
    if (otForm) otForm.addEventListener('submit', handleModalOvertimeSubmit);
  }

  // ══════════════════════════════════════════════════════
  // 대장 출력 탭: 근태관리대장(전체근로자) / 근로자별 근태현황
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

    const month = state.reportMonth || getLocalMonthString();
    const bounds = getMonthBounds(month);
    return {
      start: bounds.start,
      end: bounds.end,
      label: formatKoreanMonth(month)
    };
  }

  function getPeriodEntries(range) {
    return state.entries.filter(
      (e) => e.attendance_date >= range.start && e.attendance_date <= range.end
    );
  }

  function buildAllWorkersSummary(periodEntries) {
    const map = new Map();

    getActiveWorkers().forEach((w) => {
      const key = getWorkerKey(w);
      map.set(key, {
        key,
        name: w.name,
        status: getWorkerStatus(w),
        employmentType: getWorkerEmploymentType(w),
        dailyCount: 0,
        earlyCount: 0,
        annualCount: 0,
        absentCount: 0,
        totalCount: 0,
        entries: []
      });
    });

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
          employmentType: linked ? getWorkerEmploymentType(linked) : 'regular',
          dailyCount: 0,
          earlyCount: 0,
          annualCount: 0,
          absentCount: 0,
          totalCount: 0,
          entries: []
        });
      }

      const row = map.get(key);
      if (e.attendance_type === 'daily_work') row.dailyCount += 1;
      else if (e.attendance_type === 'early_leave') row.earlyCount += 1;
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
        status: getWorkerStatus(w),
        employmentType: getWorkerEmploymentType(w)
      });
    });
    state.entries.forEach((e) => {
      const key = getEntryWorkerKey(e);
      if (!map.has(key)) {
        map.set(key, {
          key,
          name: e.worker_name || '이름 없음',
          status: 'retired',
          employmentType: 'regular'
        });
      }
    });
    return Array.from(map.values());
  }

  function renderReportControls() {
    const attSection = document.getElementById('reportsAttendanceSection');
    const otSection = document.getElementById('reportsOvertimeSection');
    const payslipSection = document.getElementById('reportsPayslipSection');
    const btnAll = document.getElementById('attBtnViewAll');
    const btnWorker = document.getElementById('attBtnViewWorker');
    const periodBar = document.getElementById('attReportPeriodBar');
    const monthWrap = document.getElementById('attPeriodMonthWrap');
    const monthInput = document.getElementById('attReportMonthInput');
    const yearWrap = document.getElementById('attPeriodYearWrap');
    const rangeWrap = document.getElementById('attPeriodRangeWrap');
    const yearSelect = document.getElementById('attReportYearSelect');
    const startInput = document.getElementById('attReportStartDate');
    const endInput = document.getElementById('attReportEndDate');

    document.querySelectorAll('[data-report-section]').forEach((btn) => {
      const active = btn.dataset.reportSection === state.activeReportSection;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    if (attSection) attSection.hidden = state.activeReportSection !== 'attendance';
    if (otSection) otSection.hidden = state.activeReportSection !== 'overtime';
    if (payslipSection) payslipSection.hidden = state.activeReportSection !== 'payslip';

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

    if (monthWrap) monthWrap.hidden = state.reportPeriodMode !== 'month';
    if (yearWrap) yearWrap.hidden = state.reportPeriodMode !== 'year';
    if (rangeWrap) rangeWrap.hidden = state.reportPeriodMode !== 'range';
    if (monthInput) monthInput.value = state.reportMonth;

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
    if (state.activeReportSection !== 'attendance') return;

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

    let sumDaily = 0;
    let sumEarly = 0;
    let sumAnnual = 0;
    let sumAbsent = 0;
    let sumTotal = 0;

    tbody.innerHTML = rows
      .map((row, idx) => {
        sumDaily += row.dailyCount;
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

        const empTag = row.employmentType === 'daily'
          ? ' <span class="att-worker-status-note">[일용직]</span>'
          : '';
        const statusTag = row.status === 'leave'
          ? ' <span class="att-worker-status-note">(휴직)</span>'
          : row.status === 'retired'
            ? ' <span class="att-worker-status-note">(퇴직)</span>'
            : '';

        return `
          <tr>
            <td>${idx + 1}</td>
            <th scope="row">${escapeHtml(row.name)}${empTag}${statusTag}</th>
            <td class="num-col">${row.dailyCount > 0 ? `${row.dailyCount}회` : '-'}</td>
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
        <td class="num-col">${sumDaily}회</td>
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
        const empSuffix = w.employmentType === 'daily' ? ' [일용직]' : '';
        const statusSuffix = w.status === 'leave' ? ' [휴직]' : w.status === 'retired' ? ' [퇴직]' : '';
        options.push(`<option value="${escapeHtml(w.key)}">${escapeHtml(w.name)}${escapeHtml(empSuffix)}${escapeHtml(statusSuffix)}</option>`);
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

    let dailyCount = 0;
    let earlyCount = 0;
    let annualCount = 0;
    let absentCount = 0;
    workerEntries.forEach((e) => {
      if (e.attendance_type === 'daily_work') dailyCount += 1;
      else if (e.attendance_type === 'early_leave') earlyCount += 1;
      else if (e.attendance_type === 'annual_leave') annualCount += 1;
      else if (e.attendance_type === 'absent') absentCount += 1;
    });

    if (summaryBox) {
      summaryBox.innerHTML = `
        <div class="ot-single-worker-kpi">
          <span class="kpi-label">근로자</span>
          <strong>${escapeHtml(workerName)}</strong>
        </div>
        <div class="ot-single-worker-kpi att-kpi-daily">
          <span class="kpi-label">일용</span>
          <strong>${dailyCount}회</strong>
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
        <td colspan="3">일용 ${dailyCount}회 · 조퇴 ${earlyCount}회 · 연차 ${annualCount}회 · 결근 ${absentCount}회</td>
      </tr>
    `;

    tbody.querySelectorAll('[data-att-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = state.entries.find((e) => Number(e.id) === Number(btn.dataset.attEdit));
        if (entry) openAttendanceModal(entry.attendance_date, entry.id, 'attendance');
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
    let sumDaily = 0;
    let sumEarly = 0;
    let sumAnnual = 0;
    let sumAbsent = 0;
    let sumTotal = 0;

    const rowsHtml = rows
      .map((row, idx) => {
        sumDaily += row.dailyCount;
        sumEarly += row.earlyCount;
        sumAnnual += row.annualCount;
        sumAbsent += row.absentCount;
        sumTotal += row.totalCount;
        return `
          <tr>
            <td class="center-col">${idx + 1}</td>
            <td>${escapeHtml(row.name)}</td>
            <td class="num-col">${row.dailyCount > 0 ? `${row.dailyCount}회` : '-'}</td>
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
              <th>일용</th>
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
              <td class="num-col">${sumDaily}회</td>
              <td class="num-col">${sumEarly}회</td>
              <td class="num-col">${sumAnnual}회</td>
              <td class="num-col">${sumAbsent}회</td>
              <td class="num-col">${sumTotal}회</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        <p class="ot-print-note">※ 구분 기준: 일용 / 조퇴 / 연차 / 결근</p>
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

    let dailyCount = 0;
    let earlyCount = 0;
    let annualCount = 0;
    let absentCount = 0;
    workerEntries.forEach((e) => {
      if (e.attendance_type === 'daily_work') dailyCount += 1;
      else if (e.attendance_type === 'early_leave') earlyCount += 1;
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
          <div><strong>일용 / 조퇴:</strong> 일용 ${dailyCount}회 · 조퇴 ${earlyCount}회</div>
          <div><strong>연차 / 결근:</strong> 연차 ${annualCount}회 · 결근 ${absentCount}회</div>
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
              <td class="center-col">일용 ${dailyCount} · 조퇴 ${earlyCount} · 연차 ${annualCount} · 결근 ${absentCount}</td>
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

    let sumDaily = 0;
    let sumEarly = 0;
    let sumAnnual = 0;
    let sumAbsent = 0;
    let sumTotal = 0;

    const lines = [
      ['[근태관리대장 (전체근로자)]', range.label].map(csvCell).join(','),
      ['No.', '근로자', '일용', '조퇴', '연차', '결근', '합계', '상세 내역'].map(csvCell).join(',')
    ];

    rows.forEach((row, idx) => {
      sumDaily += row.dailyCount;
      sumEarly += row.earlyCount;
      sumAnnual += row.annualCount;
      sumAbsent += row.absentCount;
      sumTotal += row.totalCount;
      lines.push([
        idx + 1,
        row.name,
        row.dailyCount,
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
      sumDaily,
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

    let dailyCount = 0;
    let earlyCount = 0;
    let annualCount = 0;
    let absentCount = 0;
    workerEntries.forEach((e) => {
      if (e.attendance_type === 'daily_work') dailyCount += 1;
      else if (e.attendance_type === 'early_leave') earlyCount += 1;
      else if (e.attendance_type === 'annual_leave') annualCount += 1;
      else if (e.attendance_type === 'absent') absentCount += 1;
    });

    const lines = [
      ['[근로자별 근태현황]', range.label].map(csvCell).join(','),
      ['근로자', workerName, '일용', `${dailyCount}회`, '조퇴', `${earlyCount}회`, '연차', `${annualCount}회`, '결근', `${absentCount}회`].map(csvCell).join(','),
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
      `일용 ${dailyCount} / 조퇴 ${earlyCount} / 연차 ${annualCount} / 결근 ${absentCount}`,
      ''
    ].map(csvCell).join(','));

    downloadCsvFile(`attendance-${safeName}-${range.start}-to-${range.end}.csv`, lines);
  }

  function setupReportEvents() {
    document.querySelectorAll('[data-report-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetSection = btn.dataset.reportSection;
        state.activeReportSection =
          targetSection === 'overtime' || targetSection === 'payslip' ? targetSection : 'attendance';
        renderReportControls();
        if (state.activeReportSection === 'attendance') {
          renderActiveReport();
        } else if (state.activeReportSection === 'overtime') {
          otApp()?.onTabActivated?.('overtime-summary');
        } else if (state.activeReportSection === 'payslip') {
          window.PayslipApp?.onTabActivated?.();
        }
      });
    });

    document.querySelectorAll('[data-att-report]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.attReport;
        if (target !== 'all' && target !== 'worker') return;
        state.activeReport = target;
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

    const btnRepPrevMonth = document.getElementById('attReportBtnPrevMonth');
    const btnRepNextMonth = document.getElementById('attReportBtnNextMonth');
    const btnRepThisMonth = document.getElementById('attReportBtnThisMonth');
    const repMonthInput = document.getElementById('attReportMonthInput');
    const btnPrevYear = document.getElementById('attBtnPrevYear');
    const btnNextYear = document.getElementById('attBtnNextYear');
    const yearSelect = document.getElementById('attReportYearSelect');
    const startInput = document.getElementById('attReportStartDate');
    const endInput = document.getElementById('attReportEndDate');
    const workerSelect = document.getElementById('attReportWorkerSelect');

    if (btnRepPrevMonth) {
      btnRepPrevMonth.addEventListener('click', () => {
        state.reportMonth = shiftMonthString(state.reportMonth, -1);
        renderReportControls();
        renderActiveReport();
      });
    }
    if (btnRepNextMonth) {
      btnRepNextMonth.addEventListener('click', () => {
        state.reportMonth = shiftMonthString(state.reportMonth, 1);
        renderReportControls();
        renderActiveReport();
      });
    }
    if (btnRepThisMonth) {
      btnRepThisMonth.addEventListener('click', () => {
        state.reportMonth = getLocalMonthString();
        renderReportControls();
        renderActiveReport();
      });
    }
    if (repMonthInput) {
      repMonthInput.addEventListener('change', (e) => {
        if (e.target.value) {
          state.reportMonth = e.target.value;
          renderActiveReport();
        }
      });
    }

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
      state.overtimeEntries = [];
      renderAll();
      return;
    }

    syncOvertimeDataFromApp();

    if (state.loadedUserId !== authState.user.id) {
      clearData();
      state.loadedUserId = authState.user.id;
      syncOvertimeDataFromApp();
      await loadAttendanceData(authState.user.id);
    } else {
      renderAll();
    }
  }

  function onLogout() {
    clearAllUserCaches();
    clearData();
    state.workers = [];
    state.overtimeEntries = [];
    renderAll();
  }

  function onTabActivated(tabName) {
    if (tabName === 'overtime-attendance' || tabName === 'overtime-reports') {
      syncOvertimeDataFromApp();
      renderAll();
    }
  }

  function onWorkersChanged(workers) {
    state.workers = Array.isArray(workers) ? workers : [];
    renderAll();
  }

  function onOvertimeDataChanged(workers, overtimeEntries) {
    state.workers = Array.isArray(workers) ? workers : [];
    state.overtimeEntries = Array.isArray(overtimeEntries) ? overtimeEntries : [];
    renderAll();
  }

  window.AttendanceApp = {
    onAuthChanged,
    onLogout,
    onTabActivated,
    onWorkersChanged,
    onOvertimeDataChanged,
    getEntries: () => state.entries
  };

  window.addEventListener('DOMContentLoaded', () => {
    setupCalendarEvents();
    setupAttendanceModal();
    setupReportEvents();

    syncOvertimeDataFromApp();
    const currentAuth = getAuth();
    if (currentAuth.hasAccess && currentAuth.user?.id && state.loadedUserId !== currentAuth.user.id) {
      onAuthChanged(currentAuth);
    } else {
      renderAll();
    }
  });
})();
