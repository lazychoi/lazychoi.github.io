/* ══════════════════════════════════════════════════════
   overtime.js — 근로자 연장근로관리 모듈
   - 20인 이하 생산직 근로자 등록·시급 관리 (기본 10,320원 × 1.5배 = 15,480원)
   - 일일 연장근로시간 소수점 첫째자리(0.1h) 일괄 입력 및 저장
   - 월간/기간 지정 연장근로수당 계산, 관리자용/근로자별 A4 일람표 출력 (결재란 없음)
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const DEFAULT_HOURLY_WAGE = 10320;
  const DEFAULT_MULTIPLIER = 1.5;
  const MAX_ACTIVE_WORKERS = 20;
  const CACHE_KEY_PREFIX = 'overtime_app_cache_v1_';
  const SALARY_SETTINGS_KEY_PREFIX = 'overtime_salary_settings_v1_';
  const WORKER_STATUS_META = {
    active: { label: '재직', cls: 'is-active' },
    leave: { label: '휴직', cls: 'is-leave' },
    retired: { label: '퇴직', cls: 'is-retired' }
  };
  const EMPLOYMENT_TYPE_META = {
    regular: { label: '정규직', cls: 'is-regular' },
    daily: { label: '일용직', cls: 'is-daily' }
  };
  const NATIONALITY_TYPE_META = {
    domestic: { label: '내국인' },
    foreign: { label: '외국인' }
  };
  const DEFAULT_ATTENDANCE_TYPES = [
    { key: 'daily_work', label: '근무', color: 'emerald', dailyOnly: true, lockedKey: true },
    { key: 'early_leave', label: '조퇴', color: 'amber', dailyOnly: false },
    { key: 'annual_leave', label: '연차', color: 'blue', dailyOnly: false },
    { key: 'absent', label: '결근', color: 'red', dailyOnly: false },
    { key: 'no_overtime', label: '연장X', color: 'slate', dailyOnly: false }
  ];
  const ATTENDANCE_COLOR_KEYS = ['emerald', 'amber', 'blue', 'red', 'slate', 'teal', 'pink', 'indigo'];
  const DEFAULT_SALARY_SETTINGS = {
    regular_domestic: {
      base_salary: 2156880,
      overtime_hours_divisor: 209,
      overtime_multiplier: 1.5,
      extra_allowances: [
        { id: 'meal', name: '식대', amount: 0 },
        { id: 'car', name: '차량보조금', amount: 0 },
        { id: 'bonus', name: '상여금', amount: 0 }
      ],
      deductions: [
        { id: 'health', name: '건강보험', amount: 0 },
        { id: 'income_tax', name: '소득세', amount: 0 },
        { id: 'local_tax', name: '지방소득세', amount: 0 },
        { id: 'pension', name: '국민연금', amount: 0 },
        { id: 'lodging', name: '숙박비', amount: 0 }
      ]
    },
    regular_foreign: {
      base_salary: 2156880,
      overtime_hours_divisor: 209,
      overtime_multiplier: 1.5,
      extra_allowances: [
        { id: 'bonus', name: '상여금', amount: 0 }
      ],
      deductions: [
        { id: 'health', name: '건강보험', amount: 0 },
        { id: 'income_tax', name: '소득세', amount: 0 },
        { id: 'local_tax', name: '지방소득세', amount: 0 },
        { id: 'pension', name: '국민연금', amount: 0 },
        { id: 'lodging', name: '숙박비', amount: 0 }
      ]
    },
    daily: {
      base_salary: 82560,
      overtime_hours_divisor: 8,
      overtime_multiplier: 1.5,
      extra_allowances: [
        { id: 'other', name: '기타', amount: 0 }
      ],
      deductions: []
    },
    payslip_meta: {
      issuer_name: '한성인더스 도광호',
      footer_note: '※ 귀하의노고에감사드립니다',
      default_pay_day: 10
    },
    attendance_types: DEFAULT_ATTENDANCE_TYPES.map((item) => ({ ...item }))
  };

  const ctx = () => window.WorkAppContext;
  const getSupabase = () => ctx()?.getSupabaseClient?.() || null;
  const getAuth = () => ctx()?.getAuthState?.() || { user: null, hasAccess: false };

  function formatWon(amount) {
    return ctx() ? ctx().formatWon(amount) : `${Math.round(Number(amount) || 0).toLocaleString('ko-KR')}원`;
  }

  function parseCurrencyInput(value) {
    if (ctx()?.parseCurrencyInput) return ctx().parseCurrencyInput(value);
    const digits = String(value ?? '').replace(/[^\d]/g, '');
    if (!digits) return 0;
    const num = parseInt(digits, 10);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }

  function formatCurrencyInput(value, opts = {}) {
    if (ctx()?.formatCurrencyInput) return ctx().formatCurrencyInput(value, opts);
    if (opts.allowEmpty && (value === '' || value === null || value === undefined)) return '';
    const digits = String(value ?? '').replace(/[^\d]/g, '');
    if (!digits) return opts.allowEmpty ? '' : '0';
    const num = parseInt(digits, 10);
    return Number.isFinite(num) ? Math.max(0, num).toLocaleString('ko-KR') : (opts.allowEmpty ? '' : '0');
  }

  function setCurrencyInputValue(el, value, opts = {}) {
    if (!el) return;
    if (ctx()?.setCurrencyInputValue) {
      ctx().setCurrencyInputValue(el, value, opts);
      return;
    }
    el.value = formatCurrencyInput(value, opts);
  }

  function formatSignedWon(diff) {
    if (ctx()?.formatSignedWon) return ctx().formatSignedWon(diff);
    const num = Math.round(Number(diff) || 0);
    if (num > 0) return `+${formatWon(num)}`;
    if (num < 0) return `-${formatWon(Math.abs(num))}`;
    return '변동 없음';
  }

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
    return ctx() ? ctx().getLocalDateString(d) : d.toISOString().slice(0, 10);
  }

  function getLocalMonthString(d = new Date()) {
    return ctx() ? ctx().getLocalMonthString(d) : d.toISOString().slice(0, 7);
  }

  function getMonthBounds(monthStr) {
    return ctx().getMonthBounds(monthStr);
  }

  function shiftDateString(dateStr, delta) {
    return ctx().shiftDateString(dateStr, delta);
  }

  function shiftMonthString(monthStr, delta) {
    return ctx().shiftMonthString(monthStr, delta);
  }

  function getWeekdayLabel(dateStr) {
    return ctx().getWeekdayLabel(dateStr);
  }

  function formatKoreanFullDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
    const [y, m, d] = dateStr.split('-');
    const weekday = getWeekdayLabel(dateStr);
    return weekday ? `${y}. ${Number(m)}. ${Number(d)}. ${weekday}요일` : `${y}. ${Number(m)}. ${Number(d)}.`;
  }

  function showToast(msg) {
    ctx()?.showToast?.(msg);
  }

  function setDbWarning(msg) {
    ctx()?.setDbWarning?.(msg);
  }

  // ── 소수점 첫째자리(0.1h) 오차 없는 정수 연산 유틸리티 ──
  function toTenths(hours) {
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

  function normalizeMultiplier(val, fallback = DEFAULT_MULTIPLIER) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return fallback;
    const clamped = Math.min(10, Math.max(0.1, num));
    return Math.round(clamped * 100) / 100;
  }

  function formatMultiplier(mult) {
    const m = normalizeMultiplier(mult);
    return Number.isInteger(m) ? m.toFixed(1) : String(m);
  }

  function getWorkerStatus(worker) {
    if (getWorkerEmploymentType(worker) === 'daily') return 'active';
    const s = worker?.employment_status;
    if (s === 'active' || s === 'leave' || s === 'retired') return s;
    return worker?.is_active === false ? 'retired' : 'active';
  }

  function getWorkerStatusMeta(status) {
    return WORKER_STATUS_META[status] || WORKER_STATUS_META.active;
  }

  function getWorkerEmploymentType(worker) {
    return worker?.employment_type === 'daily' ? 'daily' : 'regular';
  }

  function getWorkerNationalityType(worker) {
    return worker?.nationality_type === 'foreign' ? 'foreign' : 'domestic';
  }

  function getWorkerProfileKey(empType, natType) {
    if (empType === 'daily') return 'daily';
    return natType === 'foreign' ? 'regular_foreign' : 'regular_domestic';
  }

  function normalizeHoursDivisor(val, fallback = 209) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return fallback;
    const clamped = Math.min(744, Math.max(0.1, num));
    return Math.round(clamped * 100) / 100;
  }

  function cloneDefaultSalarySettings() {
    return JSON.parse(JSON.stringify(DEFAULT_SALARY_SETTINGS));
  }

  const SALARY_PROFILE_KEYS = ['regular_domestic', 'regular_foreign', 'daily'];

  function normalizeSalaryItemList(list, fallbackList = [], { keepEmptyNames = false } = {}) {
    if (!Array.isArray(list)) {
      return fallbackList.map((item, idx) => ({
        id: String(item.id || `item_${idx}`),
        name: String(item.name || '').trim(),
        amount: Math.max(0, Math.round(Number(item.amount) || 0))
      }));
    }
    const result = [];
    list.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const name = String(item.name ?? '').trim();
      const amount = Math.max(0, Math.round(Number(item.amount) || 0));
      if (!keepEmptyNames && !name && amount === 0) return;
      result.push({
        id: String(item.id || `custom_${idx}`),
        name: keepEmptyNames ? String(item.name ?? '') : (name || `항목 ${idx + 1}`),
        amount
      });
    });
    return result;
  }

  function normalizePayslipMeta(rawMeta) {
    const def = DEFAULT_SALARY_SETTINGS.payslip_meta;
    const src = rawMeta && typeof rawMeta === 'object' ? rawMeta : {};
    const dayNum = parseInt(src.default_pay_day, 10);
    return {
      issuer_name: typeof src.issuer_name === 'string' && src.issuer_name.trim()
        ? src.issuer_name.trim()
        : def.issuer_name,
      footer_note: typeof src.footer_note === 'string'
        ? src.footer_note.trim()
        : def.footer_note,
      default_pay_day: Number.isFinite(dayNum) ? Math.min(31, Math.max(1, dayNum)) : def.default_pay_day
    };
  }

  function normalizeAttendanceTypes(rawList) {
    if (!Array.isArray(rawList) || rawList.length === 0) {
      return DEFAULT_ATTENDANCE_TYPES.map((item) => ({ ...item }));
    }
    const seenKeys = new Set();
    const result = [];
    rawList.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const key = String(item.key || '').trim() || `custom_${idx}`;
      if (!key || seenKeys.has(key)) return;
      seenKeys.add(key);
      const isDailyWork = key === 'daily_work';
      const defaultMeta = DEFAULT_ATTENDANCE_TYPES.find((d) => d.key === key);
      const rawLabel = String(item.label ?? '').trim();
      const label = rawLabel || defaultMeta?.label || `구분 ${idx + 1}`;
      const rawColor = String(item.color || '');
      const color = ATTENDANCE_COLOR_KEYS.includes(rawColor)
        ? rawColor
        : (defaultMeta?.color || 'teal');
      result.push({
        key,
        label,
        color,
        dailyOnly: isDailyWork ? true : Boolean(item.dailyOnly),
        lockedKey: isDailyWork || Boolean(item.lockedKey)
      });
    });

    if (!seenKeys.has('daily_work')) {
      result.unshift({ ...DEFAULT_ATTENDANCE_TYPES[0] });
    }
    return result;
  }

  function normalizeSalarySettings(raw, { keepEmptyNames = false } = {}) {
    const next = cloneDefaultSalarySettings();
    if (!raw || typeof raw !== 'object') return next;

    SALARY_PROFILE_KEYS.forEach((profileKey) => {
      const src = raw[profileKey];
      const def = next[profileKey];
      if (!src || typeof src !== 'object') return;

      const baseNum = Number(src.base_salary);
      if (Number.isFinite(baseNum) && baseNum >= 0) {
        def.base_salary = Math.round(baseNum);
      }
      def.overtime_hours_divisor = normalizeHoursDivisor(
        src.overtime_hours_divisor,
        def.overtime_hours_divisor
      );
      def.overtime_multiplier = normalizeMultiplier(
        src.overtime_multiplier,
        def.overtime_multiplier
      );

      if (Array.isArray(src.extra_allowances)) {
        def.extra_allowances = normalizeSalaryItemList(src.extra_allowances, def.extra_allowances, { keepEmptyNames });
      } else {
        const cleanInt = (v) => {
          const n = Number(v);
          return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
        };
        if (profileKey === 'regular_domestic') {
          def.extra_allowances = [
            { id: 'meal', name: '식대', amount: cleanInt(src.meal_allowance) },
            { id: 'car', name: '차량보조금', amount: cleanInt(src.car_allowance) },
            { id: 'bonus', name: '상여금', amount: cleanInt(src.bonus_amount) }
          ];
          const otherAmt = cleanInt(src.other_allowance);
          if (otherAmt > 0) {
            def.extra_allowances.push({ id: 'other', name: '기타', amount: otherAmt });
          }
        } else if (profileKey === 'regular_foreign') {
          def.extra_allowances = [
            { id: 'bonus', name: '상여금', amount: cleanInt(src.bonus_amount) }
          ];
          const otherAmt = cleanInt(src.other_allowance);
          if (otherAmt > 0) {
            def.extra_allowances.push({ id: 'other', name: '기타', amount: otherAmt });
          }
        } else {
          def.extra_allowances = [
            { id: 'other', name: '기타', amount: cleanInt(src.other_allowance) }
          ];
        }
      }

      if (profileKey === 'daily') {
        def.deductions = [];
      } else if (Array.isArray(src.deductions)) {
        def.deductions = normalizeSalaryItemList(src.deductions, def.deductions, { keepEmptyNames });
      } else {
        const cleanInt = (v) => {
          const n = Number(v);
          return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
        };
        def.deductions = [
          { id: 'health', name: '건강보험', amount: cleanInt(src.deduction_health) },
          { id: 'income_tax', name: '소득세', amount: cleanInt(src.deduction_income_tax) },
          { id: 'local_tax', name: '지방소득세', amount: cleanInt(src.deduction_local_tax) },
          { id: 'pension', name: '국민연금', amount: cleanInt(src.deduction_pension) },
          { id: 'lodging', name: '숙박비', amount: cleanInt(src.deduction_lodging) }
        ];
      }
    });

    next.payslip_meta = normalizePayslipMeta(raw.payslip_meta);
    next.attendance_types = normalizeAttendanceTypes(raw.attendance_types);
    return next;
  }

  function getProfileSalaryData(profileKey) {
    return state.salarySettings[profileKey] || DEFAULT_SALARY_SETTINGS[profileKey] || DEFAULT_SALARY_SETTINGS.regular_domestic;
  }

  function getProfileHoursDivisor(profileKey, dataObj = null) {
    const src = dataObj || getProfileSalaryData(profileKey);
    const fallback = profileKey === 'daily' ? 8 : 209;
    return normalizeHoursDivisor(src?.overtime_hours_divisor, fallback);
  }

  function getProfileMultiplier(profileKey, dataObj = null) {
    const src = dataObj || getProfileSalaryData(profileKey);
    return normalizeMultiplier(src?.overtime_multiplier, DEFAULT_MULTIPLIER);
  }

  function calcProfileHourlyWage(profileKey, baseSalary, hoursDivisor = null) {
    const base = Math.max(0, Number(baseSalary) || 0);
    const divisor = normalizeHoursDivisor(
      hoursDivisor ?? getProfileHoursDivisor(profileKey),
      profileKey === 'daily' ? 8 : 209
    );
    return Math.round(base / divisor);
  }

  function calcProfileOvertimeRate(profileKey, baseSalary, hoursDivisor = null, multiplier = null) {
    const base = Math.max(0, Number(baseSalary) || 0);
    const divisor = normalizeHoursDivisor(
      hoursDivisor ?? getProfileHoursDivisor(profileKey),
      profileKey === 'daily' ? 8 : 209
    );
    const mult = normalizeMultiplier(multiplier ?? getProfileMultiplier(profileKey), DEFAULT_MULTIPLIER);
    return Math.round((base / divisor) * mult);
  }

  function getDefaultBaseSalaryForProfile(profileKey) {
    const data = getProfileSalaryData(profileKey);
    return Math.max(0, Math.round(Number(data.base_salary) || 0));
  }

  function getDefaultWageForProfile(profileKey) {
    const data = getProfileSalaryData(profileKey);
    return calcProfileHourlyWage(profileKey, data.base_salary, data.overtime_hours_divisor);
  }

  function getDefaultBaseSalaryForWorker(workerOrEmpType, natType = 'domestic') {
    if (workerOrEmpType && typeof workerOrEmpType === 'object') {
      const emp = getWorkerEmploymentType(workerOrEmpType);
      const nat = getWorkerNationalityType(workerOrEmpType);
      return getDefaultBaseSalaryForProfile(getWorkerProfileKey(emp, nat));
    }
    return getDefaultBaseSalaryForProfile(getWorkerProfileKey(workerOrEmpType || 'regular', natType));
  }

  function getDefaultWageForWorker(workerOrEmpType, natType = 'domestic') {
    if (workerOrEmpType && typeof workerOrEmpType === 'object') {
      const emp = getWorkerEmploymentType(workerOrEmpType);
      const nat = getWorkerNationalityType(workerOrEmpType);
      return getDefaultWageForProfile(getWorkerProfileKey(emp, nat));
    }
    return getDefaultWageForProfile(getWorkerProfileKey(workerOrEmpType || 'regular', natType));
  }

  function getDefaultMultiplierForWorker(workerOrEmpType, natType = 'domestic') {
    if (workerOrEmpType && typeof workerOrEmpType === 'object') {
      const emp = getWorkerEmploymentType(workerOrEmpType);
      const nat = getWorkerNationalityType(workerOrEmpType);
      return getProfileMultiplier(getWorkerProfileKey(emp, nat));
    }
    return getProfileMultiplier(getWorkerProfileKey(workerOrEmpType || 'regular', natType));
  }

  function getWorkerHoursDivisor(worker) {
    const emp = getWorkerEmploymentType(worker);
    const nat = getWorkerNationalityType(worker);
    const profileKey = getWorkerProfileKey(emp, nat);
    const fallbackDivisor = getProfileHoursDivisor(profileKey);
    if (worker && worker.overtime_hours_divisor !== undefined && worker.overtime_hours_divisor !== null && worker.overtime_hours_divisor !== '') {
      const parsed = Number(worker.overtime_hours_divisor);
      if (Number.isFinite(parsed) && parsed > 0) {
        return normalizeHoursDivisor(parsed, fallbackDivisor);
      }
    }
    return fallbackDivisor;
  }

  function getWorkerBaseSalary(worker) {
    if (worker && worker.base_salary !== undefined && worker.base_salary !== null && worker.base_salary !== '') {
      return Math.max(0, Math.round(Number(worker.base_salary) || 0));
    }
    const emp = getWorkerEmploymentType(worker);
    const nat = getWorkerNationalityType(worker);
    const profileKey = getWorkerProfileKey(emp, nat);
    const defaultWage = getDefaultWageForProfile(profileKey);
    const currentWage = Number(worker?.hourly_wage);
    if (!Number.isFinite(currentWage) || currentWage === defaultWage) {
      return getDefaultBaseSalaryForProfile(profileKey);
    }
    return Math.round(Math.max(0, currentWage) * getWorkerHoursDivisor(worker));
  }

  function calcOvertimeRate(hourlyWage, multiplier = DEFAULT_MULTIPLIER) {
    const wage = Math.max(0, Number(hourlyWage) || 0);
    const mult = normalizeMultiplier(multiplier);
    return Math.round(wage * mult);
  }

  function calcAllowance(hours, hourlyWage = DEFAULT_HOURLY_WAGE, multiplier = DEFAULT_MULTIPLIER) {
    const tenths = toTenths(hours);
    if (tenths <= 0) return 0;
    const wage = Math.max(0, Number(hourlyWage) || 0);
    const mult = normalizeMultiplier(multiplier);
    return Math.round((tenths * wage * mult) / 10);
  }

  function getEntryAllowance(entry) {
    if (entry.allowance_amount !== undefined && entry.allowance_amount !== null) {
      return Math.round(Number(entry.allowance_amount) || 0);
    }
    return calcAllowance(entry.overtime_hours, entry.hourly_wage, entry.overtime_multiplier);
  }

  // ── 상태 ──
  const state = {
    workers: [],
    entries: [],
    loadedUserId: null,
    dataLoadSeq: 0,
    dbMissingTables: false,

    // 유형별 급여 설정 (내국인 정규직 / 외국인 정규직 / 일용직)
    salarySettings: cloneDefaultSalarySettings(),
    salaryModalDraft: cloneDefaultSalarySettings(),
    salaryModalProfile: 'regular_domestic',

    // 기간 정산 / 대장 출력 상태
    rangeMode: 'month', // 'month' | 'range'
    summaryMonth: getLocalMonthString(),
    summaryStartDate: getMonthBounds(getLocalMonthString()).start,
    summaryEndDate: getMonthBounds(getLocalMonthString()).end,
    summaryReportView: null, // null | 'admin-all' | 'admin-daily' | 'worker'
    selectedReportWorkerKey: '',

    // 근로자 관리 상태
    workerTypeFilter: 'all', // 'all' | 'regular' | 'daily'
    selectedWorkerIds: new Set(),
    editingWorkerOriginalWage: null,
    editingWorkerOriginalMultiplier: null
  };

  function getSalarySettingsKey(userId) {
    return userId ? `${SALARY_SETTINGS_KEY_PREFIX}${userId}` : '';
  }

  function loadLocalSalarySettings(userId) {
    state.salarySettings = cloneDefaultSalarySettings();
    if (!userId) return;
    try {
      const raw = localStorage.getItem(getSalarySettingsKey(userId));
      if (raw) {
        state.salarySettings = normalizeSalarySettings(JSON.parse(raw));
      }
    } catch (_) {}
  }

  function saveLocalSalarySettings(userId, settingsObj = state.salarySettings) {
    if (!userId) return;
    try {
      localStorage.setItem(getSalarySettingsKey(userId), JSON.stringify(settingsObj));
    } catch (_) {}
  }

  async function loadSalarySettingsFromDb(expectedUserId) {
    loadLocalSalarySettings(expectedUserId);
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !expectedUserId || !auth.hasAccess) return;

    try {
      const { data, error } = await supabaseClient
        .from('worker_salary_settings')
        .select('settings')
        .eq('user_id', expectedUserId)
        .maybeSingle();

      if (error) throw error;
      if (getAuth().user?.id !== expectedUserId) return;

      if (data && data.settings && typeof data.settings === 'object') {
        state.salarySettings = normalizeSalarySettings(data.settings);
        saveLocalSalarySettings(expectedUserId, state.salarySettings);
      }
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase();
      const code = String(err?.code || '');
      if (msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205') {
        // DB 테이블 생성 전에는 localStorage 값으로 동작
        return;
      }
      console.warn('[Overtime] Failed to load salary settings:', err);
    }
  }

  // ── 사용자별 로컬 캐시 & 메모리 초기화 ──
  function getCacheKey(userId) {
    return userId ? `${CACHE_KEY_PREFIX}${userId}` : '';
  }

  function saveLocalCache(userId = getAuth().user?.id) {
    const auth = getAuth();
    if (!userId || !auth.hasAccess || state.dbMissingTables) return;
    try {
      localStorage.setItem(
        getCacheKey(userId),
        JSON.stringify({
          ownerId: userId,
          workers: state.workers,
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
      if (Array.isArray(parsed.workers)) state.workers = parsed.workers;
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
        if (key && (key.startsWith(CACHE_KEY_PREFIX) || key.startsWith(SALARY_SETTINGS_KEY_PREFIX))) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch (_) {}
  }

  function clearData() {
    state.dataLoadSeq += 1;
    state.loadedUserId = null;
    state.workers = [];
    state.entries = [];
    state.summaryReportView = null;
    state.selectedReportWorkerKey = '';
    state.workerTypeFilter = 'all';
    state.selectedWorkerIds.clear();
    state.editingWorkerOriginalWage = null;
    state.editingWorkerOriginalMultiplier = null;
  }

  // ── Supabase 데이터 로딩 ──
  async function fetchAllRows(tableName, orderSpecs, userId) {
    const supabaseClient = getSupabase();
    if (!supabaseClient || !userId) return [];
    let all = [];
    let page = 0;
    const pageSize = 1000;
    let keepGoing = true;

    while (keepGoing) {
      let query = supabaseClient
        .from(tableName)
        .select('*')
        .eq('user_id', userId)
        .range(page * pageSize, (page + 1) * pageSize - 1);

      for (const ord of orderSpecs) {
        query = query.order(ord.column, { ascending: ord.ascending });
      }

      const { data, error } = await query;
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

  async function loadAllOvertimeData(expectedUserId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !expectedUserId || !auth.hasAccess) {
      clearData();
      renderAll();
      return;
    }

    const loadSeq = ++state.dataLoadSeq;

    try {
      const [workers, entries] = await Promise.all([
        fetchAllRows(
          'overtime_workers',
          [
            { column: 'sort_order', ascending: true },
            { column: 'id', ascending: true }
          ],
          expectedUserId
        ),
        fetchAllRows(
          'overtime_entries',
          [
            { column: 'work_date', ascending: false },
            { column: 'id', ascending: false }
          ],
          expectedUserId
        ),
        loadSalarySettingsFromDb(expectedUserId)
      ]);

      if (loadSeq !== state.dataLoadSeq || getAuth().user?.id !== expectedUserId) {
        return;
      }

      state.workers = workers || [];
      state.entries = entries || [];
      state.dbMissingTables = false;
      saveLocalCache(expectedUserId);
    } catch (err) {
      if (loadSeq !== state.dataLoadSeq || getAuth().user?.id !== expectedUserId) {
        return;
      }
      console.error('[Overtime] Failed to load data:', err);
      const msg = String(err.message || '').toLowerCase();
      const code = String(err.code || '');
      if (msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205') {
        state.dbMissingTables = true;
        setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 연장 근로 관리 DB 저장이 활성화됩니다.');
      } else {
        setDbWarning('연장 근로 데이터 조회 중 오류가 발생했습니다: ' + err.message);
        loadLocalCache(expectedUserId);
      }
    }

    renderAll();
  }

  function getActiveWorkers() {
    return state.workers.filter((w) => getWorkerStatus(w) === 'active');
  }

  function notifyAttendanceOvertimeData() {
    if (window.AttendanceApp?.onOvertimeDataChanged) {
      window.AttendanceApp.onOvertimeDataChanged(state.workers, state.entries);
    } else {
      window.AttendanceApp?.onWorkersChanged?.(state.workers);
    }
  }

  function renderAll() {
    renderSummaryView();
    renderWorkersTab();
    notifyAttendanceOvertimeData();
    window.PayslipApp?.onDataChanged?.();
  }

  function getOvertimeEntrySaveErrorMsg(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    if (code === '23514' || msg.toLowerCase().includes('overtime_hours')) {
      setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 0시간 저장이 활성화됩니다.');
      return 'DB 제약조건이 아직 0시간을 허용하지 않습니다.\nSupabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행해 주세요.';
    }
    if (code === '23505') {
      return '해당 날짜에 같은 근로자의 기록이 이미 존재합니다.';
    }
    return msg;
  }

  // ── 달력 통합 모달용 일일 연장근로 일괄 저장 ──
  async function saveDailyOvertimeForDate(dateStr, workerIds, hours, memo = '') {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !supabaseClient || !auth.user?.id) {
      throw new Error('로그인이 필요합니다.');
    }

    const idSet = new Set((workerIds || []).map(Number).filter(Boolean));
    const selectedWorkers = getActiveWorkers().filter((w) => idSet.has(Number(w.id)));
    if (selectedWorkers.length === 0) {
      throw new Error('근로자를 선택해 주세요.');
    }

    const parsedHours = Number(hours);
    if (!Number.isFinite(parsedHours) || parsedHours < 0 || parsedHours > 24) {
      throw new Error('연장 시간은 0.0 ~ 24.0시간 범위로 입력해 주세요.');
    }
    const tenths = toTenths(parsedHours);
    const cleanMemo = String(memo || '').trim();
    const nowIso = new Date().toISOString();

    const upsertRows = selectedWorkers.map((w) => ({
      user_id: auth.user.id,
      work_date: dateStr,
      worker_id: Number(w.id),
      worker_name: w.name,
      department: '',
      overtime_hours: Number((tenths / 10).toFixed(1)),
      hourly_wage: Number(w.hourly_wage) || getDefaultWageForWorker(w),
      overtime_multiplier: normalizeMultiplier(w.overtime_multiplier, DEFAULT_MULTIPLIER),
      memo: cleanMemo,
      updated_at: nowIso
    }));

    try {
      const { data, error } = await supabaseClient
        .from('overtime_entries')
        .upsert(upsertRows, { onConflict: 'user_id,worker_id,work_date' })
        .select();
      if (error) throw error;

      if (Array.isArray(data)) {
        const upsertedById = new Map(data.map((row) => [Number(row.id), row]));
        state.entries = state.entries.filter((e) => !upsertedById.has(Number(e.id)));
        state.entries = state.entries.concat(data);
      }

      state.entries.sort((a, b) => (b.work_date.localeCompare(a.work_date)) || (b.id - a.id));
      saveLocalCache(auth.user.id);
      renderAll();

      return { count: selectedWorkers.length, tenths };
    } catch (err) {
      throw new Error(getOvertimeEntrySaveErrorMsg(err));
    }
  }

  // ══════════════════════════════════════════════════════
  // 탭 2: 기간 정산 · 관리자용/근로자별 일람표 출력
  // ══════════════════════════════════════════════════════
  function setupSummaryEvents() {
    const btnModeMonth = document.getElementById('otBtnModeMonth');
    const btnModeRange = document.getElementById('otBtnModeRange');
    const monthWrap = document.getElementById('otMonthControlWrap');
    const rangeWrap = document.getElementById('otRangeControlWrap');
    const monthInput = document.getElementById('otSummaryMonthInput');
    const btnPrevMonth = document.getElementById('otBtnPrevMonth');
    const btnNextMonth = document.getElementById('otBtnNextMonth');
    const btnThisMonth = document.getElementById('otBtnThisMonth');
    const startInput = document.getElementById('otSummaryStartDate');
    const endInput = document.getElementById('otSummaryEndDate');
    const reportBtns = document.querySelectorAll('[data-ot-report]');
    const btnPrintAdminAll = document.getElementById('otBtnPrintAdminAll');
    const btnCsvAdminAll = document.getElementById('otBtnCsvAdminAll');
    const btnPrintAdminDaily = document.getElementById('otBtnPrintAdminDaily');
    const btnCsvAdminDaily = document.getElementById('otBtnCsvAdminDaily');
    const reportWorkerSelect = document.getElementById('otReportWorkerSelect');
    const btnPrintSingleWorker = document.getElementById('otBtnPrintSingleWorker');
    const btnCsvSingleWorker = document.getElementById('otBtnCsvSingleWorker');

    const setRangeMode = (mode) => {
      state.rangeMode = mode;
      if (btnModeMonth) {
        btnModeMonth.classList.toggle('active', mode === 'month');
        btnModeMonth.setAttribute('aria-pressed', String(mode === 'month'));
      }
      if (btnModeRange) {
        btnModeRange.classList.toggle('active', mode === 'range');
        btnModeRange.setAttribute('aria-pressed', String(mode === 'range'));
      }
      if (monthWrap) monthWrap.hidden = mode !== 'month';
      if (rangeWrap) rangeWrap.hidden = mode !== 'range';
      renderSummaryView();
    };

    if (btnModeMonth) btnModeMonth.addEventListener('click', () => setRangeMode('month'));
    if (btnModeRange) btnModeRange.addEventListener('click', () => setRangeMode('range'));

    if (monthInput) {
      monthInput.value = state.summaryMonth;
      monthInput.addEventListener('change', () => {
        if (monthInput.value) {
          state.summaryMonth = monthInput.value;
          renderSummaryView();
        }
      });
    }
    if (btnPrevMonth) {
      btnPrevMonth.addEventListener('click', () => {
        state.summaryMonth = shiftMonthString(state.summaryMonth, -1);
        if (monthInput) monthInput.value = state.summaryMonth;
        renderSummaryView();
      });
    }
    if (btnNextMonth) {
      btnNextMonth.addEventListener('click', () => {
        state.summaryMonth = shiftMonthString(state.summaryMonth, 1);
        if (monthInput) monthInput.value = state.summaryMonth;
        renderSummaryView();
      });
    }
    if (btnThisMonth) {
      btnThisMonth.addEventListener('click', () => {
        state.summaryMonth = getLocalMonthString();
        if (monthInput) monthInput.value = state.summaryMonth;
        renderSummaryView();
      });
    }

    if (startInput) {
      startInput.value = state.summaryStartDate;
      startInput.addEventListener('change', () => {
        state.summaryStartDate = startInput.value || state.summaryStartDate;
        if (state.summaryEndDate && state.summaryStartDate > state.summaryEndDate) {
          state.summaryEndDate = state.summaryStartDate;
          if (endInput) endInput.value = state.summaryEndDate;
        }
        renderSummaryView();
      });
    }
    if (endInput) {
      endInput.value = state.summaryEndDate;
      endInput.addEventListener('change', () => {
        state.summaryEndDate = endInput.value || state.summaryEndDate;
        if (state.summaryStartDate && state.summaryEndDate < state.summaryStartDate) {
          state.summaryStartDate = state.summaryEndDate;
          if (startInput) startInput.value = state.summaryStartDate;
        }
        renderSummaryView();
      });
    }

    document.querySelectorAll('[data-ot-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.otPreset;
        const today = new Date();
        if (preset === 'this_month') {
          const b = getMonthBounds(getLocalMonthString(today));
          state.summaryStartDate = b.start;
          state.summaryEndDate = b.end;
        } else if (preset === 'last_month') {
          const b = getMonthBounds(shiftMonthString(getLocalMonthString(today), -1));
          state.summaryStartDate = b.start;
          state.summaryEndDate = b.end;
        } else if (preset === 'last_7') {
          const end = getLocalDateString(today);
          state.summaryStartDate = shiftDateString(end, -6);
          state.summaryEndDate = end;
        } else if (preset === 'last_30') {
          const end = getLocalDateString(today);
          state.summaryStartDate = shiftDateString(end, -29);
          state.summaryEndDate = end;
        }
        if (startInput) startInput.value = state.summaryStartDate;
        if (endInput) endInput.value = state.summaryEndDate;
        renderSummaryView();
      });
    });

    reportBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const reportType = btn.dataset.otReport;
        if (!reportType) return;
        state.summaryReportView = reportType;
        renderSummaryView();
      });
    });

    if (btnPrintAdminAll) btnPrintAdminAll.addEventListener('click', printAdminSummarySheet);
    if (btnCsvAdminAll) btnCsvAdminAll.addEventListener('click', exportAdminAllCsv);
    if (btnPrintAdminDaily) btnPrintAdminDaily.addEventListener('click', printAdminDailySheet);
    if (btnCsvAdminDaily) btnCsvAdminDaily.addEventListener('click', exportAdminDailyCsv);

    if (reportWorkerSelect) {
      reportWorkerSelect.addEventListener('change', () => {
        state.selectedReportWorkerKey = reportWorkerSelect.value;
        renderSingleWorkerReport(getSummaryDatasets().periodEntries);
      });
    }
    if (btnPrintSingleWorker) {
      btnPrintSingleWorker.addEventListener('click', () => {
        if (state.selectedReportWorkerKey) printWorkerStatements(state.selectedReportWorkerKey);
      });
    }
    if (btnCsvSingleWorker) {
      btnCsvSingleWorker.addEventListener('click', () => {
        if (state.selectedReportWorkerKey) exportSingleWorkerCsv(state.selectedReportWorkerKey);
      });
    }
  }

  function getCurrentDateRange() {
    if (state.rangeMode === 'month') {
      const { start, end } = getMonthBounds(state.summaryMonth);
      const [y, m] = state.summaryMonth.split('-');
      return { start, end, label: `${y}년 ${Number(m)}월 (${start} ~ ${end})` };
    }
    const start = state.summaryStartDate || getLocalDateString();
    const end = state.summaryEndDate || start;
    return { start, end, label: `${start} ~ ${end}` };
  }

  function getEntryWorkerKey(entry) {
    return entry.worker_id ? `id:${entry.worker_id}` : `name:${entry.worker_name}`;
  }

  function getSummaryDatasets() {
    const range = getCurrentDateRange();
    const periodEntries = state.entries.filter((e) => e.work_date >= range.start && e.work_date <= range.end);
    return { range, periodEntries };
  }

  function buildWorkerSummaryGroups(entries) {
    const workerOrderMap = new Map();
    state.workers.forEach((w, idx) => {
      workerOrderMap.set(`id:${w.id}`, idx);
    });

    const groups = new Map();
    for (const entry of entries) {
      const key = getEntryWorkerKey(entry);
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          name: entry.worker_name,
          dates: new Set(),
          totalTenths: 0,
          totalAllowance: 0,
          rates: new Set(),
          baseWages: new Set(),
          entries: []
        });
      }
      const g = groups.get(key);
      if (toTenths(entry.overtime_hours) > 0) {
        g.dates.add(entry.work_date);
      }
      g.totalTenths += toTenths(entry.overtime_hours);
      g.totalAllowance += getEntryAllowance(entry);
      g.baseWages.add(Number(entry.hourly_wage) || DEFAULT_HOURLY_WAGE);
      g.rates.add(calcOvertimeRate(entry.hourly_wage, entry.overtime_multiplier));
      g.entries.push(entry);
    }

    return Array.from(groups.values())
      .map((g) => {
        const sortedRates = Array.from(g.rates).sort((a, b) => a - b);
        const sortedWages = Array.from(g.baseWages).sort((a, b) => a - b);
        const rateLabel = sortedRates.length === 1
          ? formatWon(sortedRates[0])
          : `${formatWon(sortedRates[0])}~${formatWon(sortedRates[sortedRates.length - 1])}`;
        const baseWageLabel = sortedWages.length === 1
          ? formatWon(sortedWages[0])
          : `${formatWon(sortedWages[0])}~${formatWon(sortedWages[sortedWages.length - 1])}`;
        return {
          ...g,
          daysCount: g.dates.size,
          rateLabel,
          baseWageLabel,
          sortIdx: workerOrderMap.has(g.key) ? workerOrderMap.get(g.key) : 99999
        };
      })
      .sort((a, b) => (a.sortIdx - b.sortIdx) || a.name.localeCompare(b.name, 'ko'));
  }

  function renderSummaryView() {
    const { range, periodEntries } = getSummaryDatasets();
    const periodTextEl = document.getElementById('otSummaryPeriodText');
    const totalAllowanceEl = document.getElementById('otSummaryTotalAllowance');
    const workersCountEl = document.getElementById('otSummaryWorkersCount');
    const daysCountEl = document.getElementById('otSummaryDaysCount');
    const adminAllCard = document.getElementById('otReportAdminAllCard');
    const adminDailyCard = document.getElementById('otReportAdminDailyCard');
    const workerCard = document.getElementById('otReportWorkerCard');

    if (periodTextEl) periodTextEl.textContent = range.label;

    const uniqueWorkers = new Set();
    const uniqueDates = new Set();
    let totalAllowance = 0;

    for (const entry of periodEntries) {
      uniqueWorkers.add(getEntryWorkerKey(entry));
      uniqueDates.add(entry.work_date);
      totalAllowance += getEntryAllowance(entry);
    }

    if (totalAllowanceEl) totalAllowanceEl.textContent = formatWon(totalAllowance);
    if (workersCountEl) workersCountEl.textContent = `${uniqueWorkers.size}명`;
    if (daysCountEl) daysCountEl.textContent = `${uniqueDates.size}일 · ${periodEntries.length}건`;

    document.querySelectorAll('[data-ot-report]').forEach((btn) => {
      const active = btn.dataset.otReport === state.summaryReportView;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    if (adminAllCard) adminAllCard.hidden = state.summaryReportView !== 'admin-all';
    if (adminDailyCard) adminDailyCard.hidden = state.summaryReportView !== 'admin-daily';
    if (workerCard) workerCard.hidden = state.summaryReportView !== 'worker';

    if (state.summaryReportView === 'admin-all') {
      renderWorkerSummaryTable(periodEntries);
    } else if (state.summaryReportView === 'admin-daily') {
      renderOvertimeEntriesTable(periodEntries);
    } else if (state.summaryReportView === 'worker') {
      syncReportWorkerSelectOptions(periodEntries);
      renderSingleWorkerReport(periodEntries);
    }
  }

  function renderWorkerSummaryTable(periodEntries) {
    const emptyEl = document.getElementById('otWorkerSummaryEmpty');
    const wrapEl = document.getElementById('otWorkerSummaryTableWrap');
    const tbody = document.getElementById('otWorkerSummaryBody');
    const tfoot = document.getElementById('otWorkerSummaryFoot');
    const btnPrint = document.getElementById('otBtnPrintAdminAll');
    const btnCsv = document.getElementById('otBtnCsvAdminAll');
    if (!tbody || !tfoot || !wrapEl || !emptyEl) return;

    const groups = buildWorkerSummaryGroups(periodEntries);
    if (btnPrint) btnPrint.disabled = groups.length === 0;
    if (btnCsv) btnCsv.disabled = groups.length === 0;

    if (groups.length === 0) {
      emptyEl.hidden = false;
      wrapEl.hidden = true;
      tbody.innerHTML = '';
      tfoot.innerHTML = '';
      return;
    }

    emptyEl.hidden = true;
    wrapEl.hidden = false;

    let sumTenths = 0;
    let sumAllowance = 0;

    tbody.innerHTML = groups
      .map((g, idx) => {
        sumTenths += g.totalTenths;
        sumAllowance += g.totalAllowance;
        return `
          <tr>
            <th scope="row">${idx + 1}</th>
            <td><strong>${escapeHtml(g.name)}</strong></td>
            <td class="num-col">${g.daysCount}일</td>
            <td class="num-col">${formatHours(g.totalTenths)}</td>
            <td class="num-col">${escapeHtml(g.rateLabel)}</td>
            <td class="num-col total-cell">${formatWon(g.totalAllowance)}</td>
          </tr>
        `;
      })
      .join('');

    tfoot.innerHTML = `
      <tr>
        <th scope="row" colspan="3">전체 합계 (${groups.length}명)</th>
        <td class="num-col">${formatHours(sumTenths)}</td>
        <td class="num-col">-</td>
        <td class="num-col total-cell">${formatWon(sumAllowance)}</td>
      </tr>
    `;
  }

  function renderOvertimeEntriesTable(entries) {
    const countEl = document.getElementById('otEntriesCount');
    const emptyEl = document.getElementById('otEntriesEmpty');
    const wrapEl = document.getElementById('otEntriesTableWrap');
    const tbody = document.getElementById('otEntriesTableBody');
    const tfoot = document.getElementById('otEntriesTableFoot');
    const btnPrint = document.getElementById('otBtnPrintAdminDaily');
    const btnCsv = document.getElementById('otBtnCsvAdminDaily');

    if (countEl) countEl.textContent = `${entries.length}건`;
    if (btnPrint) btnPrint.disabled = entries.length === 0;
    if (btnCsv) btnCsv.disabled = entries.length === 0;
    if (!tbody || !tfoot || !wrapEl || !emptyEl) return;

    if (entries.length === 0) {
      emptyEl.hidden = false;
      wrapEl.hidden = true;
      tbody.innerHTML = '';
      tfoot.innerHTML = '';
      return;
    }

    emptyEl.hidden = true;
    wrapEl.hidden = false;

    const sorted = [...entries].sort((a, b) => (a.work_date.localeCompare(b.work_date)) || (a.id - b.id));
    let sumTenths = 0;
    let sumAllowance = 0;
    let dateGroupAlt = false;

    tbody.innerHTML = sorted
      .map((entry, idx) => {
        const weekday = getWeekdayLabel(entry.work_date);
        const tenths = toTenths(entry.overtime_hours);
        const wage = Number(entry.hourly_wage) || DEFAULT_HOURLY_WAGE;
        const otRate = calcOvertimeRate(wage, entry.overtime_multiplier);
        const allowance = getEntryAllowance(entry);

        const isGroupStart = idx === 0 || sorted[idx - 1].work_date !== entry.work_date;
        const isGroupEnd = idx < sorted.length - 1 && sorted[idx + 1].work_date !== entry.work_date;
        if (isGroupStart && idx > 0) {
          dateGroupAlt = !dateGroupAlt;
        }
        const rowClasses = [
          isGroupStart ? 'is-date-group-start' : 'is-date-group-cont',
          isGroupEnd ? 'is-date-group-end' : '',
          dateGroupAlt ? 'is-date-group-alt' : ''
        ]
          .filter(Boolean)
          .join(' ');

        sumTenths += tenths;
        sumAllowance += allowance;

        return `
          <tr class="${rowClasses}">
            <th scope="row">${entry.work_date} (${weekday})</th>
            <td>${escapeHtml(entry.worker_name)}</td>
            <td class="num-col">${formatHours(tenths)}</td>
            <td class="num-col">${formatWon(wage)}</td>
            <td class="num-col">${formatWon(otRate)}</td>
            <td class="num-col total-cell">${formatWon(allowance)}</td>
            <td ${entry.memo ? '' : 'data-empty="true"'}>${entry.memo ? escapeHtml(entry.memo) : '-'}</td>
            <td class="action-col no-print">
              <button type="button" class="btn btn-secondary btn-sm" data-ot-summary-edit="${entry.id}">수정</button>
              <button type="button" class="btn btn-danger btn-sm" data-ot-summary-delete="${entry.id}">삭제</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tfoot.innerHTML = `
      <tr>
        <th scope="row" colspan="2">기간 합계 (${sorted.length}건)</th>
        <td class="num-col">${formatHours(sumTenths)}</td>
        <td class="num-col">-</td>
        <td class="num-col">-</td>
        <td class="num-col total-cell">${formatWon(sumAllowance)}</td>
        <td colspan="2" class="empty-mobile-cell"></td>
      </tr>
    `;

    tbody.querySelectorAll('[data-ot-summary-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openEditOvertimeEntryModal(Number(btn.dataset.otSummaryEdit)));
    });
    tbody.querySelectorAll('[data-ot-summary-delete]').forEach((btn) => {
      btn.addEventListener('click', () => deleteOvertimeEntry(Number(btn.dataset.otSummaryDelete)));
    });
  }

  function syncReportWorkerSelectOptions(periodEntries) {
    const select = document.getElementById('otReportWorkerSelect');
    if (!select) return;

    const options = [];
    const seenKeys = new Set();

    state.workers.forEach((w) => {
      const key = `id:${w.id}`;
      seenKeys.add(key);
      const status = getWorkerStatus(w);
      const suffix = status === 'active' ? '' : ` (${getWorkerStatusMeta(status).label})`;
      options.push({ key, name: w.name, label: `${w.name}${suffix}` });
    });

    const historical = [];
    periodEntries.forEach((e) => {
      const key = getEntryWorkerKey(e);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        historical.push({ key, name: e.worker_name, label: `${e.worker_name} (삭제됨)` });
      }
    });
    historical.sort((a, b) => a.name.localeCompare(b.name, 'ko'));

    const allOptions = options.concat(historical);
    const prev = state.selectedReportWorkerKey;

    select.innerHTML =
      '<option value="">근로자를 선택하세요</option>' +
      allOptions.map((o) => `<option value="${escapeHtml(o.key)}">${escapeHtml(o.label)}</option>`).join('');

    if (prev && allOptions.some((o) => o.key === prev)) {
      select.value = prev;
    } else {
      select.value = '';
      state.selectedReportWorkerKey = '';
    }
  }

  function renderSingleWorkerReport(periodEntries) {
    const emptyPrompt = document.getElementById('otSingleWorkerEmpty');
    const contentEl = document.getElementById('otSingleWorkerContent');
    const summaryBox = document.getElementById('otSingleWorkerSummaryBox');
    const noEntriesEl = document.getElementById('otSingleWorkerNoEntries');
    const wrapEl = document.getElementById('otSingleWorkerTableWrap');
    const tbody = document.getElementById('otSingleWorkerTableBody');
    const tfoot = document.getElementById('otSingleWorkerTableFoot');
    const btnPrint = document.getElementById('otBtnPrintSingleWorker');
    const btnCsv = document.getElementById('otBtnCsvSingleWorker');

    const selectedKey = state.selectedReportWorkerKey;
    if (!selectedKey) {
      if (emptyPrompt) emptyPrompt.hidden = false;
      if (contentEl) contentEl.hidden = true;
      if (btnPrint) btnPrint.disabled = true;
      if (btnCsv) btnCsv.disabled = true;
      return;
    }

    if (emptyPrompt) emptyPrompt.hidden = true;
    if (contentEl) contentEl.hidden = false;

    const workerEntries = periodEntries
      .filter((e) => getEntryWorkerKey(e) === selectedKey)
      .sort((a, b) => (a.work_date.localeCompare(b.work_date)) || (a.id - b.id));

    const matchedWorker = selectedKey.startsWith('id:')
      ? state.workers.find((w) => `id:${w.id}` === selectedKey)
      : null;

    if (btnPrint) btnPrint.disabled = workerEntries.length === 0;
    if (btnCsv) btnCsv.disabled = workerEntries.length === 0;

    if (workerEntries.length === 0) {
      const defWage = matchedWorker ? (Number(matchedWorker.hourly_wage) || getDefaultWageForWorker(matchedWorker)) : DEFAULT_HOURLY_WAGE;
      const defMult = matchedWorker ? normalizeMultiplier(matchedWorker.overtime_multiplier, DEFAULT_MULTIPLIER) : DEFAULT_MULTIPLIER;
      const defRate = calcOvertimeRate(defWage, defMult);

      if (summaryBox) {
        summaryBox.innerHTML = `
          <div class="ot-single-worker-kpi">
            <span class="kpi-label">연장 일수</span>
            <strong>0일</strong>
          </div>
          <div class="ot-single-worker-kpi">
            <span class="kpi-label">총 연장시간</span>
            <strong>0.0시간</strong>
          </div>
          <div class="ot-single-worker-kpi">
            <span class="kpi-label">적용 연장시급</span>
            <strong>${formatWon(defRate)}</strong>
          </div>
          <div class="ot-single-worker-kpi is-highlight">
            <span class="kpi-label">총 연장근로수당</span>
            <strong>0원</strong>
          </div>
        `;
      }
      if (noEntriesEl) noEntriesEl.hidden = false;
      if (wrapEl) wrapEl.hidden = true;
      if (tbody) tbody.innerHTML = '';
      if (tfoot) tfoot.innerHTML = '';
      return;
    }

    const group = buildWorkerSummaryGroups(workerEntries)[0];
    if (summaryBox && group) {
      summaryBox.innerHTML = `
        <div class="ot-single-worker-kpi">
          <span class="kpi-label">연장 일수</span>
          <strong>${group.daysCount}일 · ${workerEntries.length}건</strong>
        </div>
        <div class="ot-single-worker-kpi">
          <span class="kpi-label">총 연장시간</span>
          <strong>${formatHours(group.totalTenths)}</strong>
        </div>
        <div class="ot-single-worker-kpi">
          <span class="kpi-label">적용 연장시급</span>
          <strong>${escapeHtml(group.rateLabel)}</strong>
        </div>
        <div class="ot-single-worker-kpi is-highlight">
          <span class="kpi-label">총 연장근로수당</span>
          <strong>${formatWon(group.totalAllowance)}</strong>
        </div>
      `;
    }

    if (noEntriesEl) noEntriesEl.hidden = true;
    if (wrapEl) wrapEl.hidden = false;

    if (tbody && tfoot) {
      let sumTenths = 0;
      let sumAllowance = 0;

      tbody.innerHTML = workerEntries
        .map((entry) => {
          const weekday = getWeekdayLabel(entry.work_date);
          const tenths = toTenths(entry.overtime_hours);
          const wage = Number(entry.hourly_wage) || DEFAULT_HOURLY_WAGE;
          const otRate = calcOvertimeRate(wage, entry.overtime_multiplier);
          const allowance = getEntryAllowance(entry);

          sumTenths += tenths;
          sumAllowance += allowance;

          return `
            <tr>
              <th scope="row">${entry.work_date} (${weekday})</th>
              <td class="num-col">${formatHours(tenths)}</td>
              <td class="num-col">${formatWon(wage)}</td>
              <td class="num-col">${formatWon(otRate)}</td>
              <td class="num-col total-cell">${formatWon(allowance)}</td>
              <td ${entry.memo ? '' : 'data-empty="true"'}>${entry.memo ? escapeHtml(entry.memo) : '-'}</td>
              <td class="action-col no-print">
                <button type="button" class="btn btn-secondary btn-sm" data-ot-single-edit="${entry.id}">수정</button>
                <button type="button" class="btn btn-danger btn-sm" data-ot-single-delete="${entry.id}">삭제</button>
              </td>
            </tr>
          `;
        })
        .join('');

      tfoot.innerHTML = `
        <tr>
          <th scope="row">총 연장근로 내역 (${group ? group.daysCount : workerEntries.length}일)</th>
          <td class="num-col">${formatHours(sumTenths)}</td>
          <td class="num-col">-</td>
          <td class="num-col">-</td>
          <td class="num-col total-cell">${formatWon(sumAllowance)}</td>
          <td colspan="2" class="empty-mobile-cell"></td>
        </tr>
      `;

      tbody.querySelectorAll('[data-ot-single-edit]').forEach((btn) => {
        btn.addEventListener('click', () => openEditOvertimeEntryModal(Number(btn.dataset.otSingleEdit)));
      });
      tbody.querySelectorAll('[data-ot-single-delete]').forEach((btn) => {
        btn.addEventListener('click', () => deleteOvertimeEntry(Number(btn.dataset.otSingleDelete)));
      });
    }
  }

  // ── 전용 A4 일람표 출력 (결재란 없음) ──
  function triggerOvertimePrint(mode, sheetHtml) {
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

  function printAdminSummarySheet() {
    const { range, periodEntries } = getSummaryDatasets();
    const groups = buildWorkerSummaryGroups(periodEntries);
    if (groups.length === 0) {
      showToast('출력할 연장근로 내역이 없습니다.');
      return;
    }

    const todayStr = getLocalDateString();
    const accountId = ctx()?.formatAccountIdentifier?.(getAuth().user?.email || '') || '';
    let sumDays = 0;
    let sumTenths = 0;
    let sumAllowance = 0;

    const rowsHtml = groups
      .map((g, idx) => {
        sumDays += g.daysCount;
        sumTenths += g.totalTenths;
        sumAllowance += g.totalAllowance;
        return `
          <tr>
            <td class="center-col">${idx + 1}</td>
            <td>${escapeHtml(g.name)}</td>
            <td class="num-col">${g.daysCount}일</td>
            <td class="num-col">${formatHours(g.totalTenths)}</td>
            <td class="num-col">${escapeHtml(g.baseWageLabel)}</td>
            <td class="num-col">${escapeHtml(g.rateLabel)}</td>
            <td class="num-col"><strong>${formatWon(g.totalAllowance)}</strong></td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">연장근로수당 일람표 (관리자용)</h1>
          <div class="ot-print-meta">
            <span><strong>정산 기간:</strong> ${escapeHtml(range.label)}</span>
            <span><strong>대상 인원:</strong> ${groups.length}명</span>
            <span><strong>작성일:</strong> ${todayStr}</span>
            ${accountId ? `<span><strong>담당 계정:</strong> ${escapeHtml(accountId)}</span>` : ''}
          </div>
        </div>

        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>성명</th>
              <th>연장 일수</th>
              <th>총 연장시간</th>
              <th>기본 시급</th>
              <th>연장 시급</th>
              <th>연장근로수당</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <th colspan="2">합계 (${groups.length}명)</th>
              <td class="num-col">${sumDays}일</td>
              <td class="num-col">${formatHours(sumTenths)}</td>
              <td class="center-col">-</td>
              <td class="center-col">-</td>
              <td class="num-col">${formatWon(sumAllowance)}</td>
            </tr>
          </tfoot>
        </table>
        <p class="ot-print-note">※ 연장근로수당 산정 기준: 일일 연장근로시간(0.1시간 단위) × 기본시급 × 연장시급배수</p>
      </div>
    `;

    triggerOvertimePrint('overtime-admin', html);
  }

  function printAdminDailySheet() {
    const { range, periodEntries } = getSummaryDatasets();
    if (periodEntries.length === 0) {
      showToast('출력할 연장근로 상세 내역이 없습니다.');
      return;
    }

    const sorted = [...periodEntries].sort((a, b) => (a.work_date.localeCompare(b.work_date)) || (a.id - b.id));
    const todayStr = getLocalDateString();
    const accountId = ctx()?.formatAccountIdentifier?.(getAuth().user?.email || '') || '';
    let sumTenths = 0;
    let sumAllowance = 0;
    let dateGroupAlt = false;

    const rowsHtml = sorted
      .map((entry, idx) => {
        const weekday = getWeekdayLabel(entry.work_date);
        const tenths = toTenths(entry.overtime_hours);
        const wage = Number(entry.hourly_wage) || DEFAULT_HOURLY_WAGE;
        const otRate = calcOvertimeRate(wage, entry.overtime_multiplier);
        const allowance = getEntryAllowance(entry);

        const isGroupStart = idx === 0 || sorted[idx - 1].work_date !== entry.work_date;
        const isGroupEnd = idx < sorted.length - 1 && sorted[idx + 1].work_date !== entry.work_date;
        if (isGroupStart && idx > 0) {
          dateGroupAlt = !dateGroupAlt;
        }
        const rowClasses = [
          isGroupEnd ? 'is-date-group-end' : '',
          dateGroupAlt ? 'is-date-group-alt' : ''
        ]
          .filter(Boolean)
          .join(' ');

        sumTenths += tenths;
        sumAllowance += allowance;

        return `
          <tr class="${rowClasses}">
            <td class="center-col">${idx + 1}</td>
            <td class="center-col">${entry.work_date} (${weekday})</td>
            <td>${escapeHtml(entry.worker_name)}</td>
            <td class="num-col">${formatHours(tenths)}</td>
            <td class="num-col">${formatWon(wage)}</td>
            <td class="num-col">${formatWon(otRate)}</td>
            <td class="num-col"><strong>${formatWon(allowance)}</strong></td>
            <td>${escapeHtml(entry.memo || '')}</td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">연장근로 상세 내역 일람표 (관리자용)</h1>
          <div class="ot-print-meta">
            <span><strong>정산 기간:</strong> ${escapeHtml(range.label)}</span>
            <span><strong>총 건수:</strong> ${sorted.length}건</span>
            <span><strong>작성일:</strong> ${todayStr}</span>
            ${accountId ? `<span><strong>담당 계정:</strong> ${escapeHtml(accountId)}</span>` : ''}
          </div>
        </div>

        <table class="ot-print-table ot-print-daily-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>근무 일자</th>
              <th>성명</th>
              <th>연장시간</th>
              <th>기본 시급</th>
              <th>연장 시급</th>
              <th>연장근로수당</th>
              <th>비고</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <th colspan="3">합계 (${sorted.length}건)</th>
              <td class="num-col">${formatHours(sumTenths)}</td>
              <td class="center-col">-</td>
              <td class="center-col">-</td>
              <td class="num-col">${formatWon(sumAllowance)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        <p class="ot-print-note">※ 연장근로수당 산정 기준: 일일 연장근로시간(0.1시간 단위) × 기본시급 × 연장시급배수</p>
      </div>
    `;

    triggerOvertimePrint('overtime-daily', html);
  }

  function printWorkerStatements(specificWorkerKey = null) {
    const { range, periodEntries } = getSummaryDatasets();
    const targetKey = specificWorkerKey || state.selectedReportWorkerKey || null;
    const targetEntries = targetKey
      ? periodEntries.filter((e) => getEntryWorkerKey(e) === targetKey)
      : periodEntries;

    const groups = buildWorkerSummaryGroups(targetEntries);
    if (groups.length === 0) {
      showToast('출력할 근로자 연장근로 내역이 없습니다.');
      return;
    }

    const todayStr = getLocalDateString();

    const pagesHtml = groups
      .map((g) => {
        const sortedEntries = [...g.entries].sort((a, b) => (a.work_date.localeCompare(b.work_date)) || (a.id - b.id));
        const detailRows = sortedEntries
          .map((e, idx) => {
            const weekday = getWeekdayLabel(e.work_date);
            const tenths = toTenths(e.overtime_hours);
            const otRate = calcOvertimeRate(e.hourly_wage, e.overtime_multiplier);
            const amt = getEntryAllowance(e);
            return `
              <tr>
                <td class="center-col">${idx + 1}</td>
                <td class="center-col">${e.work_date} (${weekday})</td>
                <td class="num-col">${formatHours(tenths)}</td>
                <td class="num-col">${formatWon(e.hourly_wage)}</td>
                <td class="num-col">${formatWon(otRate)}</td>
                <td class="num-col"><strong>${formatWon(amt)}</strong></td>
                <td>${escapeHtml(e.memo || '')}</td>
              </tr>
            `;
          })
          .join('');

        const multSet = new Set(sortedEntries.map((e) => formatMultiplier(e.overtime_multiplier)));
        const multLabel = multSet.size === 1
          ? `×${Array.from(multSet)[0]}배`
          : `×${Array.from(multSet).join('/')}배`;

        return `
          <div class="ot-print-worker-page">
            <div class="ot-print-head">
              <h1 class="ot-print-title">근로자별 연장근로수당 일람표</h1>
              <div class="ot-print-meta">
                <span><strong>정산 기간:</strong> ${escapeHtml(range.label)}</span>
                <span><strong>작성일:</strong> ${todayStr}</span>
              </div>
            </div>

            <div class="ot-print-worker-info">
              <div><strong>성명:</strong> ${escapeHtml(g.name)}</div>
              <div><strong>적용 시급(${escapeHtml(multLabel)}):</strong> ${escapeHtml(g.baseWageLabel)} → ${escapeHtml(g.rateLabel)}</div>
              <div><strong>연장 일수:</strong> ${g.daysCount}일 (${sortedEntries.length}건)</div>
              <div><strong>총 연장시간 · 수당:</strong> ${formatHours(g.totalTenths)} · <strong>${formatWon(g.totalAllowance)}</strong></div>
            </div>

            <table class="ot-print-table">
              <thead>
                <tr>
                  <th>No.</th>
                  <th>근무 일자</th>
                  <th>연장시간</th>
                  <th>기본 시급</th>
                  <th>연장 시급</th>
                  <th>연장근로수당</th>
                  <th>비고</th>
                </tr>
              </thead>
              <tbody>${detailRows}</tbody>
              <tfoot>
                <tr>
                  <th colspan="2">합계 (${g.daysCount}일)</th>
                  <td class="num-col">${formatHours(g.totalTenths)}</td>
                  <td class="center-col">-</td>
                  <td class="center-col">-</td>
                  <td class="num-col">${formatWon(g.totalAllowance)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
            <p class="ot-print-note">※ 연장근로수당 = 연장근로시간 × 기본시급 × 연장시급배수 (${escapeHtml(multLabel)})</p>
          </div>
        `;
      })
      .join('');

    triggerOvertimePrint('overtime-worker', `<div class="ot-print-doc">${pagesHtml}</div>`);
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

  function exportAdminAllCsv() {
    const { range, periodEntries } = getSummaryDatasets();
    const groups = buildWorkerSummaryGroups(periodEntries);
    if (groups.length === 0) {
      showToast('내보낼 연장근로 내역이 없습니다.');
      return;
    }

    let sumDays = 0;
    let sumTenths = 0;
    let sumAllowance = 0;

    const lines = [
      ['[근로자별 연장근로수당 일람표]', range.label].map(csvCell).join(','),
      ['No.', '근로자', '연장일수', '총연장시간', '적용시급', '연장근로수당'].map(csvCell).join(',')
    ];

    groups.forEach((g, idx) => {
      sumDays += g.daysCount;
      sumTenths += g.totalTenths;
      sumAllowance += g.totalAllowance;
      lines.push([
        idx + 1,
        g.name,
        g.daysCount,
        formatHoursNum(g.totalTenths),
        g.rateLabel,
        g.totalAllowance
      ].map(csvCell).join(','));
    });

    lines.push([
      '',
      `합계 (${groups.length}명)`,
      sumDays,
      formatHoursNum(sumTenths),
      '',
      sumAllowance
    ].map(csvCell).join(','));

    downloadCsvFile(`overtime-workers-${range.start}-to-${range.end}.csv`, lines);
  }

  function exportAdminDailyCsv() {
    const { range, periodEntries } = getSummaryDatasets();
    if (periodEntries.length === 0) {
      showToast('내보낼 연장근로 상세 내역이 없습니다.');
      return;
    }

    const sorted = [...periodEntries].sort((a, b) => (a.work_date.localeCompare(b.work_date)) || (a.id - b.id));
    let sumTenths = 0;
    let sumAllowance = 0;

    const lines = [
      ['[기간 연장근로 상세 내역]', range.label].map(csvCell).join(','),
      ['날짜', '요일', '근로자', '연장시간', '기본시급', '연장시급', '수당', '메모'].map(csvCell).join(',')
    ];

    sorted.forEach((e) => {
      const tenths = toTenths(e.overtime_hours);
      const allowance = getEntryAllowance(e);
      sumTenths += tenths;
      sumAllowance += allowance;
      lines.push([
        e.work_date,
        getWeekdayLabel(e.work_date),
        e.worker_name,
        formatHoursNum(tenths),
        e.hourly_wage,
        calcOvertimeRate(e.hourly_wage, e.overtime_multiplier),
        allowance,
        e.memo || ''
      ].map(csvCell).join(','));
    });

    lines.push([
      `합계 (${sorted.length}건)`,
      '',
      '',
      formatHoursNum(sumTenths),
      '',
      '',
      sumAllowance,
      ''
    ].map(csvCell).join(','));

    downloadCsvFile(`overtime-daily-${range.start}-to-${range.end}.csv`, lines);
  }

  function exportSingleWorkerCsv(workerKey) {
    const { range, periodEntries } = getSummaryDatasets();
    const targetEntries = periodEntries
      .filter((e) => getEntryWorkerKey(e) === workerKey)
      .sort((a, b) => (a.work_date.localeCompare(b.work_date)) || (a.id - b.id));

    if (targetEntries.length === 0) {
      showToast('내보낼 근로자 연장근로 내역이 없습니다.');
      return;
    }

    const group = buildWorkerSummaryGroups(targetEntries)[0];
    const workerName = group ? group.name : targetEntries[0].worker_name;
    const safeName = String(workerName || 'worker').replace(/[\\/:*?"<>|\s]+/g, '_');

    const lines = [
      ['[근로자별 연장근로수당 일람표]', range.label].map(csvCell).join(','),
      ['근로자', workerName, '연장일수', `${group.daysCount}일`, '총연장시간', formatHoursNum(group.totalTenths), '총연장근로수당', group.totalAllowance].map(csvCell).join(','),
      '',
      ['날짜', '요일', '연장시간', '기본시급', '연장시급', '수당', '메모'].map(csvCell).join(',')
    ];

    targetEntries.forEach((e) => {
      lines.push([
        e.work_date,
        getWeekdayLabel(e.work_date),
        formatHoursNum(toTenths(e.overtime_hours)),
        e.hourly_wage,
        calcOvertimeRate(e.hourly_wage, e.overtime_multiplier),
        getEntryAllowance(e),
        e.memo || ''
      ].map(csvCell).join(','));
    });

    lines.push([
      `총 연장근로 내역 (${group.daysCount}일)`,
      '',
      formatHoursNum(group.totalTenths),
      '',
      '',
      group.totalAllowance,
      ''
    ].map(csvCell).join(','));

    downloadCsvFile(`overtime-${safeName}-${range.start}-to-${range.end}.csv`, lines);
  }

  // ══════════════════════════════════════════════════════
  // 개별 연장근로 내역 수정 / 삭제 모달
  // ══════════════════════════════════════════════════════
  function setupEditOvertimeEntryModal() {
    const form = document.getElementById('editOvertimeEntryForm');
    const hoursInput = document.getElementById('editOtEntryHours');
    const wageInput = document.getElementById('editOtEntryWage');
    const multInput = document.getElementById('editOtEntryMultiplier');
    const btnDelete = document.getElementById('btnDeleteOtEntry');

    if (hoursInput) hoursInput.addEventListener('input', updateEditOtCalc);
    if (wageInput) wageInput.addEventListener('input', updateEditOtCalc);
    if (multInput) multInput.addEventListener('input', updateEditOtCalc);

    if (btnDelete) {
      btnDelete.addEventListener('click', async () => {
        const id = Number(document.getElementById('editOtEntryId').value);
        if (!id) return;
        const ok = await deleteOvertimeEntry(id);
        if (ok) document.getElementById('editOvertimeEntryDialog')?.close();
      });
    }

    if (form) {
      form.addEventListener('submit', handleEditOvertimeEntrySubmit);
    }
  }

  function updateEditOtCalc() {
    const hours = Number(document.getElementById('editOtEntryHours')?.value) || 0;
    const wage = parseCurrencyInput(document.getElementById('editOtEntryWage')?.value);
    const mult = normalizeMultiplier(document.getElementById('editOtEntryMultiplier')?.value, DEFAULT_MULTIPLIER);
    const tenths = toTenths(hours);
    const otRate = calcOvertimeRate(wage, mult);
    const total = calcAllowance(tenths / 10, wage, mult);

    const formulaEl = document.getElementById('editOtCalcFormula');
    const totalEl = document.getElementById('editOtCalcTotal');
    if (formulaEl) formulaEl.textContent = `${formatHours(tenths)} × ${formatWon(otRate)} (×${formatMultiplier(mult)}배)`;
    if (totalEl) totalEl.textContent = formatWon(total);
  }

  function openEditOvertimeEntryModal(entryId) {
    if (!getAuth().hasAccess) return;
    const entry = state.entries.find((e) => Number(e.id) === Number(entryId));
    if (!entry) return;

    document.getElementById('editOtEntryId').value = String(entry.id);
    document.getElementById('editOtEntryWorkerLabel').innerHTML =
      `근로자: <strong>${escapeHtml(entry.worker_name)}</strong>`;
    document.getElementById('editOtEntryDate').value = entry.work_date;
    document.getElementById('editOtEntryHours').value = formatHoursNum(toTenths(entry.overtime_hours));
    setCurrencyInputValue(document.getElementById('editOtEntryWage'), entry.hourly_wage ?? DEFAULT_HOURLY_WAGE);
    document.getElementById('editOtEntryMultiplier').value = formatMultiplier(entry.overtime_multiplier ?? DEFAULT_MULTIPLIER);
    document.getElementById('editOtEntryMemo').value = entry.memo || '';

    updateEditOtCalc();
    const dialog = document.getElementById('editOvertimeEntryDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  async function handleEditOvertimeEntrySubmit(e) {
    e.preventDefault();
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !supabaseClient || !auth.user?.id) return;

    const id = Number(document.getElementById('editOtEntryId').value);
    const workDate = document.getElementById('editOtEntryDate').value;
    const rawHours = (document.getElementById('editOtEntryHours').value || '').trim();
    const parsedHours = Number(rawHours);
    if (rawHours === '' || !Number.isFinite(parsedHours) || parsedHours < 0 || parsedHours > 24) {
      alert('연장 시간은 0.0 ~ 24.0시간 범위로 입력해 주세요.');
      return;
    }
    const tenths = toTenths(rawHours);
    const wage = parseCurrencyInput(document.getElementById('editOtEntryWage')?.value);
    const mult = normalizeMultiplier(document.getElementById('editOtEntryMultiplier').value, DEFAULT_MULTIPLIER);
    const memo = document.getElementById('editOtEntryMemo').value.trim();

    const submitBtn = document.getElementById('btnSubmitEditOtEntry');
    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    try {
      const { data, error } = await supabaseClient
        .from('overtime_entries')
        .update({
          work_date: workDate,
          overtime_hours: Number((tenths / 10).toFixed(1)),
          hourly_wage: wage,
          overtime_multiplier: mult,
          memo,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)
        .eq('user_id', auth.user.id)
        .select();
      if (error) throw error;
      if (!Array.isArray(data) || !data[0]) {
        throw new Error('본인이 작성한 연장근로 내역만 수정할 수 있습니다.');
      }

      const idx = state.entries.findIndex((item) => Number(item.id) === id);
      if (idx !== -1) {
        state.entries[idx] = data[0];
        state.entries.sort((a, b) => (b.work_date.localeCompare(a.work_date)) || (b.id - a.id));
        saveLocalCache(auth.user.id);
      }

      saveLocalCache(auth.user.id);
      document.getElementById('editOvertimeEntryDialog').close();
      renderAll();
      showToast('연장근로 내역을 수정했습니다.');
    } catch (err) {
      console.error('[Overtime] Update entry failed:', err);
      alert('수정 실패: ' + getOvertimeEntrySaveErrorMsg(err));
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '수정 저장';
    }
  }

  async function deleteOvertimeEntry(entryId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !supabaseClient || !auth.user?.id) return false;

    const entry = state.entries.find((e) => Number(e.id) === Number(entryId));
    if (!entry) return false;

    const ok = confirm(`'${entry.work_date} ${entry.worker_name} (${formatHours(toTenths(entry.overtime_hours))})' 기록을 삭제하시겠습니까?`);
    if (!ok) return false;

    try {
      const { data, error } = await supabaseClient
        .from('overtime_entries')
        .delete()
        .eq('id', entryId)
        .eq('user_id', auth.user.id)
        .select('id');
      if (error) throw error;
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('본인이 작성한 연장근로 내역만 삭제할 수 있습니다.');
      }

      state.entries = state.entries.filter((e) => Number(e.id) !== Number(entryId));
      saveLocalCache(auth.user.id);
      renderAll();
      showToast('연장근로 내역을 삭제했습니다.');
      return true;
    } catch (err) {
      console.error('[Overtime] Delete entry failed:', err);
      alert('삭제 실패: ' + err.message);
      return false;
    }
  }

  // ══════════════════════════════════════════════════════
  // 탭 2: 근로자 명단 관리 & 유형별 급여 설정 모달
  // ══════════════════════════════════════════════════════
  function readIntInput(id) {
    const el = document.getElementById(id);
    if (!el) return 0;
    return parseCurrencyInput(el.value);
  }

  function readDynamicSalaryRows(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return null;
    const rows = Array.from(container.querySelectorAll('.sal-item-row'));
    return rows.map((row, idx) => {
      const id = row.dataset.salItemId || `custom_${Date.now()}_${idx}`;
      const nameInput = row.querySelector('[data-sal-item-name]');
      const amountInput = row.querySelector('[data-sal-item-amount]');
      return {
        id,
        name: String(nameInput?.value ?? ''),
        amount: parseCurrencyInput(amountInput?.value)
      };
    });
  }

  function syncSalaryDraftFromForm() {
    const profileKey = state.salaryModalProfile;
    const target = state.salaryModalDraft[profileKey];
    if (!target) return;

    target.base_salary = readIntInput('salBaseSalaryInput');
    target.overtime_hours_divisor = normalizeHoursDivisor(
      document.getElementById('salOvertimeHoursInput')?.value,
      profileKey === 'daily' ? 8 : 209
    );
    target.overtime_multiplier = normalizeMultiplier(
      document.getElementById('salOvertimeMultiplierInput')?.value,
      DEFAULT_MULTIPLIER
    );

    const extraRows = readDynamicSalaryRows('salAllowancesList');
    if (extraRows !== null) {
      target.extra_allowances = extraRows;
    }

    if (profileKey === 'daily') {
      target.deductions = [];
    } else {
      const dedRows = readDynamicSalaryRows('salDeductionsList');
      if (dedRows !== null) {
        target.deductions = dedRows;
      }
    }
  }

  function renderSalaryDynamicList(containerId, items, kind) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) {
      const emptyLabel = kind === 'allowance'
        ? '추가 지급 항목이 없습니다. 상단 "+ 지급 항목 추가" 버튼으로 추가하세요.'
        : '공제 항목이 없습니다. 상단 "+ 공제 항목 추가" 버튼으로 추가하세요.';
      container.innerHTML = `<p class="sal-dynamic-empty">${emptyLabel}</p>`;
      return;
    }

    const namePlaceholder = kind === 'allowance' ? '항목명 (예: 식대)' : '항목명 (예: 건강보험)';
    container.innerHTML = list
      .map((item, idx) => `
        <div class="sal-item-row" data-sal-item-id="${escapeHtml(item.id || `${kind}_${idx}`)}" data-sal-item-kind="${kind}">
          <input
            type="text"
            class="form-control"
            data-sal-item-name
            value="${escapeHtml(item.name || '')}"
            placeholder="${namePlaceholder}"
            maxlength="30"
            aria-label="${kind === 'allowance' ? '지급 항목명' : '공제 항목명'}"
          >
          <input
            type="text"
            class="form-control"
            inputmode="numeric"
            autocomplete="off"
            data-currency-input
            data-sal-item-amount
            value="${formatCurrencyInput(item.amount || 0)}"
            placeholder="0"
            aria-label="${kind === 'allowance' ? '지급 금액' : '공제 금액'}"
          >
          <button type="button" class="btn btn-danger btn-xs" data-sal-item-remove="${idx}">삭제</button>
        </div>
      `)
      .join('');
  }

  function updateSalarySummaryPreview() {
    const profileKey = state.salaryModalProfile;
    const data = state.salaryModalDraft[profileKey] || DEFAULT_SALARY_SETTINGS.regular_domestic;
    const baseSalary = Math.max(0, Number(data.base_salary) || 0);
    const divisor = getProfileHoursDivisor(profileKey, data);
    const mult = getProfileMultiplier(profileKey, data);
    const overtimeRate = calcProfileOvertimeRate(profileKey, baseSalary, divisor, mult);

    const rateTextEl = document.getElementById('salOvertimeRateText');
    const summaryEl = document.getElementById('salSummaryPreview');

    if (rateTextEl) rateTextEl.textContent = `${formatWon(overtimeRate)}/시간`;

    const extraSum = (Array.isArray(data.extra_allowances) ? data.extra_allowances : [])
      .reduce((sum, item) => sum + Math.max(0, Number(item?.amount) || 0), 0);
    const allowanceTotal = baseSalary + extraSum;

    if (profileKey === 'daily') {
      if (summaryEl) {
        summaryEl.innerHTML = `
          <div class="sal-summary-item">
            <span class="kpi-label">지급 항목 합계 (일당 + 추가지급)</span>
            <strong>${formatWon(allowanceTotal)}</strong>
          </div>
          <div class="sal-summary-item is-highlight">
            <span class="kpi-label">적용 연장시급 (시간당)</span>
            <strong>${formatWon(overtimeRate)}/h</strong>
          </div>
        `;
      }
      return;
    }

    const deductionTotal = (Array.isArray(data.deductions) ? data.deductions : [])
      .reduce((sum, item) => sum + Math.max(0, Number(item?.amount) || 0), 0);
    const netBase = allowanceTotal - deductionTotal;

    if (summaryEl) {
      summaryEl.innerHTML = `
        <div class="sal-summary-item">
          <span class="kpi-label">지급 항목 합계 (연장 제외)</span>
          <strong>${formatWon(allowanceTotal)}</strong>
        </div>
        <div class="sal-summary-item">
          <span class="kpi-label">공제 항목 합계</span>
          <strong class="is-deduct">-${formatWon(deductionTotal)}</strong>
        </div>
        <div class="sal-summary-item is-highlight">
          <span class="kpi-label">예상 차감 기준액</span>
          <strong>${formatWon(netBase)}</strong>
        </div>
      `;
    }
  }

  function renderSalaryProfileForm() {
    const profileKey = state.salaryModalProfile;
    const data = state.salaryModalDraft[profileKey] || DEFAULT_SALARY_SETTINGS.regular_domestic;

    document.querySelectorAll('[data-salary-profile]').forEach((btn) => {
      const active = btn.dataset.salaryProfile === profileKey;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const baseLabel = document.getElementById('salBaseSalaryLabel');
    const hoursLabel = document.getElementById('salOvertimeHoursLabel');
    const hoursInput = document.getElementById('salOvertimeHoursInput');
    const multInput = document.getElementById('salOvertimeMultiplierInput');
    const deductionSection = document.getElementById('salDeductionSection');

    if (baseLabel) {
      baseLabel.textContent = profileKey === 'daily' ? '기본급 (일당, 원)' : '기본급 (월, 원)';
    }
    if (hoursLabel) {
      hoursLabel.textContent = '연장 기준 시간';
    }
    if (deductionSection) deductionSection.hidden = profileKey === 'daily';

    setCurrencyInputValue(document.getElementById('salBaseSalaryInput'), data.base_salary);
    if (hoursInput) hoursInput.value = String(getProfileHoursDivisor(profileKey, data));
    if (multInput) multInput.value = formatMultiplier(getProfileMultiplier(profileKey, data));

    renderSalaryDynamicList('salAllowancesList', data.extra_allowances, 'allowance');
    if (profileKey !== 'daily') {
      renderSalaryDynamicList('salDeductionsList', data.deductions, 'deduction');
    }

    updateSalarySummaryPreview();
  }

  function openSalarySettingsModal(initialProfile = 'regular_domestic') {
    if (!getAuth().hasAccess) return;
    state.salaryModalDraft = normalizeSalarySettings(state.salarySettings, { keepEmptyNames: true });
    state.salaryModalProfile = SALARY_PROFILE_KEYS.includes(initialProfile) ? initialProfile : 'regular_domestic';
    const applyCb = document.getElementById('salApplyToExistingWorkers');
    if (applyCb) applyCb.checked = true;
    renderSalaryProfileForm();

    const dialog = document.getElementById('salarySettingsDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function setupSalarySettingsModal() {
    const btnOpen = document.getElementById('otBtnOpenSalarySettings');
    const form = document.getElementById('salarySettingsForm');
    const btnAddAllowance = document.getElementById('btnSalAddAllowance');
    const btnAddDeduction = document.getElementById('btnSalAddDeduction');
    const allowancesList = document.getElementById('salAllowancesList');
    const deductionsList = document.getElementById('salDeductionsList');

    if (btnOpen) {
      btnOpen.addEventListener('click', () => openSalarySettingsModal('regular_domestic'));
    }

    document.querySelectorAll('[data-salary-profile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncSalaryDraftFromForm();
        state.salaryModalProfile = btn.dataset.salaryProfile;
        renderSalaryProfileForm();
      });
    });

    ['salBaseSalaryInput', 'salOvertimeHoursInput', 'salOvertimeMultiplierInput'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', () => {
          syncSalaryDraftFromForm();
          updateSalarySummaryPreview();
        });
      }
    });

    const addDynamicItem = (kind) => {
      syncSalaryDraftFromForm();
      const target = state.salaryModalDraft[state.salaryModalProfile];
      if (!target) return;
      const listKey = kind === 'allowance' ? 'extra_allowances' : 'deductions';
      if (!Array.isArray(target[listKey])) target[listKey] = [];
      target[listKey].push({
        id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        amount: 0
      });
      const containerId = kind === 'allowance' ? 'salAllowancesList' : 'salDeductionsList';
      renderSalaryDynamicList(containerId, target[listKey], kind);
      updateSalarySummaryPreview();
      const inputs = document.querySelectorAll(`#${containerId} [data-sal-item-name]`);
      const lastInput = inputs[inputs.length - 1];
      if (lastInput) lastInput.focus();
    };

    if (btnAddAllowance) {
      btnAddAllowance.addEventListener('click', () => addDynamicItem('allowance'));
    }
    if (btnAddDeduction) {
      btnAddDeduction.addEventListener('click', () => addDynamicItem('deduction'));
    }

    const bindDynamicListEvents = (listEl, kind) => {
      if (!listEl) return;
      listEl.addEventListener('input', () => {
        syncSalaryDraftFromForm();
        updateSalarySummaryPreview();
      });
      listEl.addEventListener('click', (e) => {
        const removeBtn = e.target.closest('[data-sal-item-remove]');
        if (!removeBtn) return;
        const removeIdx = Number(removeBtn.dataset.salItemRemove);
        syncSalaryDraftFromForm();
        const target = state.salaryModalDraft[state.salaryModalProfile];
        const listKey = kind === 'allowance' ? 'extra_allowances' : 'deductions';
        if (target && Array.isArray(target[listKey])) {
          target[listKey].splice(removeIdx, 1);
          renderSalaryDynamicList(listEl.id, target[listKey], kind);
          updateSalarySummaryPreview();
        }
      });
    };

    bindDynamicListEvents(allowancesList, 'allowance');
    bindDynamicListEvents(deductionsList, 'deduction');

    if (form) {
      form.addEventListener('submit', handleSalarySettingsSubmit);
    }
  }

  async function handleSalarySettingsSubmit(e) {
    e.preventDefault();
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !auth.user?.id) return;

    syncSalaryDraftFromForm();
    const nextSettings = normalizeSalarySettings(state.salaryModalDraft, { keepEmptyNames: false });
    nextSettings.payslip_meta = normalizePayslipMeta(state.salarySettings?.payslip_meta);
    nextSettings.attendance_types = normalizeAttendanceTypes(state.salarySettings?.attendance_types);
    const applyExisting = Boolean(document.getElementById('salApplyToExistingWorkers')?.checked);
    const activeProfile = state.salaryModalProfile;

    const btnSave = document.getElementById('btnSaveSalarySettings');
    if (btnSave) {
      btnSave.disabled = true;
      btnSave.textContent = '저장 중...';
    }

    try {
      state.salarySettings = nextSettings;
      saveLocalSalarySettings(auth.user.id, nextSettings);

      if (supabaseClient) {
        const { error } = await supabaseClient
          .from('worker_salary_settings')
          .upsert(
            {
              user_id: auth.user.id,
              settings: nextSettings,
              updated_at: new Date().toISOString()
            },
            { onConflict: 'user_id' }
          );
        if (error) {
          const msg = String(error.message || '').toLowerCase();
          const code = String(error.code || '');
          if (msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205') {
            setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 급여 설정이 DB에도 동기화됩니다.');
          } else {
            throw error;
          }
        }
      }

      let updatedWorkersCount = 0;
      if (applyExisting && supabaseClient) {
        const profileData = nextSettings[activeProfile];
        const newBaseSalary = Math.max(0, Math.round(Number(profileData.base_salary) || 0));
        const newDivisor = getProfileHoursDivisor(activeProfile, profileData);
        const newWage = calcProfileHourlyWage(activeProfile, newBaseSalary, newDivisor);
        const newMult = getProfileMultiplier(activeProfile, profileData);

        const targetWorkers = state.workers.filter((w) => {
          const wProfile = getWorkerProfileKey(getWorkerEmploymentType(w), getWorkerNationalityType(w));
          if (wProfile !== activeProfile) return false;
          const curBase = w.base_salary !== undefined && w.base_salary !== null ? Number(w.base_salary) : null;
          const curDivisor = getWorkerHoursDivisor(w);
          return (
            curBase !== newBaseSalary ||
            curDivisor !== newDivisor ||
            Number(w.hourly_wage) !== newWage ||
            normalizeMultiplier(w.overtime_multiplier) !== newMult
          );
        });

        if (targetWorkers.length > 0) {
          const targetIds = targetWorkers.map((w) => Number(w.id));
          const workerPatch = {
            base_salary: newBaseSalary,
            overtime_hours_divisor: newDivisor,
            hourly_wage: newWage,
            overtime_multiplier: newMult,
            updated_at: new Date().toISOString()
          };
          let { data: updatedRows, error: wErr } = await supabaseClient
            .from('overtime_workers')
            .update(workerPatch)
            .in('id', targetIds)
            .eq('user_id', auth.user.id)
            .select();
          if (wErr && isMissingHoursDivisorColumnError(wErr)) {
            setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 연장 기준 시간이 DB에도 저장됩니다.');
            const { overtime_hours_divisor: _omit, ...fallbackPatch } = workerPatch;
            const retryRes = await supabaseClient
              .from('overtime_workers')
              .update(fallbackPatch)
              .in('id', targetIds)
              .eq('user_id', auth.user.id)
              .select();
            updatedRows = retryRes.data;
            wErr = retryRes.error;
          }
          if (wErr) throw wErr;

          const updatedById = new Map((updatedRows || []).map((r) => [Number(r.id), r]));
          state.workers = state.workers.map((w) => updatedById.get(Number(w.id)) || w);
          updatedWorkersCount = updatedById.size;
          saveLocalCache(auth.user.id);
        }
      }

      document.getElementById('salarySettingsDialog')?.close();
      renderAll();

      const profileLabel = activeProfile === 'daily'
        ? '일용직'
        : activeProfile === 'regular_foreign'
          ? '외국인(정규직)'
          : '내국인(정규직)';
      showToast(
        updatedWorkersCount > 0
          ? `급여 설정 저장 완료 (${profileLabel} 근로자 ${updatedWorkersCount}명 급여 반영)`
          : '급여 설정을 저장했습니다.'
      );
    } catch (err) {
      console.error('[Overtime] Save salary settings failed:', err);
      alert('급여 설정 저장 실패: ' + err.message);
    } finally {
      if (btnSave) {
        btnSave.disabled = false;
        btnSave.textContent = '급여 설정 저장';
      }
    }
  }

  function isMissingHoursDivisorColumnError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return (code === '42703' || code === 'PGRST204') && msg.includes('overtime_hours_divisor');
  }

  function isMissingOptionalWorkerColumnError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return (code === '42703' || code === 'PGRST204') &&
      (msg.includes('overtime_hours_divisor') || msg.includes('hire_date'));
  }

  function stripOptionalWorkerColumns(rowObj, err) {
    const msg = String(err?.message || '').toLowerCase();
    const copy = { ...rowObj };
    const matchedDivisor = msg.includes('overtime_hours_divisor');
    const matchedHireDate = msg.includes('hire_date');
    if (matchedDivisor || !matchedHireDate) delete copy.overtime_hours_divisor;
    if (matchedHireDate || !matchedDivisor) delete copy.hire_date;
    return copy;
  }

  function handleWorkerDbError(err, fallbackPrefix) {
    console.error('[Overtime] Worker DB error:', err);
    const msg = String(err?.message || '');
    const code = String(err?.code || '');
    if (
      code === '42703' ||
      code === 'PGRST204' ||
      msg.toLowerCase().includes('employment_status') ||
      msg.toLowerCase().includes('employment_type') ||
      msg.toLowerCase().includes('nationality_type') ||
      msg.toLowerCase().includes('base_salary') ||
      msg.toLowerCase().includes('overtime_hours_divisor') ||
      msg.toLowerCase().includes('hire_date')
    ) {
      setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하여 근로자 컬럼을 추가해 주세요.');
      alert(`${fallbackPrefix}: DB에 최신 근로자 컬럼이 없습니다.\nSupabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행해 주세요.`);
      return;
    }
    alert(`${fallbackPrefix}: ${msg}`);
  }

  function getFilteredWorkers() {
    if (state.workerTypeFilter === 'all') return state.workers;
    return state.workers.filter((w) => getWorkerEmploymentType(w) === state.workerTypeFilter);
  }

  // ── 테이블 선택 & 필터 & 일괄 수정 바 ──
  function setupWorkerTableSelection() {
    const selectAll = document.getElementById('otWorkersSelectAll');
    const btnToggleAll = document.getElementById('otBtnToggleSelectAllWorkers');
    const btnOpenBulk = document.getElementById('otBtnOpenBulkWorkerModal');

    document.querySelectorAll('[data-worker-type-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.workerTypeFilter = btn.dataset.workerTypeFilter || 'all';
        renderWorkersTab();
      });
    });

    const toggleAll = (forceSelect) => {
      const visibleWorkers = getFilteredWorkers();
      const visibleIds = visibleWorkers.map((w) => Number(w.id));
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.selectedWorkerIds.has(id));
      const shouldSelect = typeof forceSelect === 'boolean' ? forceSelect : !allSelected;

      visibleIds.forEach((id) => {
        if (shouldSelect) state.selectedWorkerIds.add(id);
        else state.selectedWorkerIds.delete(id);
      });

      const tbody = document.getElementById('otWorkersTableBody');
      if (tbody) {
        tbody.querySelectorAll('[data-select-worker]').forEach((cb) => {
          const checked = state.selectedWorkerIds.has(Number(cb.dataset.selectWorker));
          cb.checked = checked;
          const row = cb.closest('tr');
          if (row) row.classList.toggle('selected-entry-row', checked);
        });
      }
      syncWorkerSelectionUI();
    };

    if (selectAll) selectAll.addEventListener('change', () => toggleAll(selectAll.checked));
    if (btnToggleAll) btnToggleAll.addEventListener('click', () => toggleAll());
    if (btnOpenBulk) btnOpenBulk.addEventListener('click', openBulkWorkerModal);
  }

  function syncWorkerSelectionUI() {
    const bulkBar = document.getElementById('otWorkersBulkBar');
    const selectAll = document.getElementById('otWorkersSelectAll');
    const btnToggleAll = document.getElementById('otBtnToggleSelectAllWorkers');
    const statusEl = document.getElementById('otWorkersSelectedStatus');
    const btnOpenBulk = document.getElementById('otBtnOpenBulkWorkerModal');

    const visibleWorkers = getFilteredWorkers();
    const totalCount = state.workers.length;
    if (bulkBar) bulkBar.hidden = totalCount === 0;

    const visibleSelectedCount = visibleWorkers.filter((w) => state.selectedWorkerIds.has(Number(w.id))).length;
    const totalSelectedCount = state.workers.filter((w) => state.selectedWorkerIds.has(Number(w.id))).length;
    const allVisibleSelected = visibleWorkers.length > 0 && visibleSelectedCount === visibleWorkers.length;

    if (selectAll) {
      selectAll.checked = allVisibleSelected;
      selectAll.indeterminate = visibleSelectedCount > 0 && !allVisibleSelected;
    }
    if (btnToggleAll) {
      btnToggleAll.textContent = allVisibleSelected ? '선택 해제' : '전체 선택';
      btnToggleAll.disabled = visibleWorkers.length === 0;
    }
    if (statusEl) {
      statusEl.textContent = totalSelectedCount > 0
        ? `${totalSelectedCount}명 선택됨`
        : '일괄 수정할 근로자를 선택하세요';
    }
    if (btnOpenBulk) {
      btnOpenBulk.disabled = totalSelectedCount === 0;
    }
  }

  function renderWorkersTab() {
    const countPill = document.getElementById('otActiveWorkerCountPill');
    const summaryEl = document.getElementById('otWorkerStatusSummary');
    const emptyEl = document.getElementById('otWorkersEmpty');
    const wrapEl = document.getElementById('otWorkersTableWrap');
    const tbody = document.getElementById('otWorkersTableBody');

    const validIds = new Set(state.workers.map((w) => Number(w.id)));
    for (const id of Array.from(state.selectedWorkerIds)) {
      if (!validIds.has(id)) state.selectedWorkerIds.delete(id);
    }

    document.querySelectorAll('[data-worker-type-filter]').forEach((btn) => {
      const active = btn.dataset.workerTypeFilter === state.workerTypeFilter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    let activeCount = 0;
    let leaveCount = 0;
    let retiredCount = 0;
    let regularCount = 0;
    let dailyCount = 0;
    state.workers.forEach((w) => {
      const s = getWorkerStatus(w);
      if (s === 'active') activeCount += 1;
      else if (s === 'leave') leaveCount += 1;
      else retiredCount += 1;

      if (getWorkerEmploymentType(w) === 'daily') dailyCount += 1;
      else regularCount += 1;
    });

    if (countPill) countPill.textContent = `재직 ${activeCount} / ${MAX_ACTIVE_WORKERS}명`;
    if (summaryEl) {
      summaryEl.textContent = state.workers.length > 0
        ? `전체 ${state.workers.length}명 (정규직 ${regularCount} · 일용직 ${dailyCount} / 재직 ${activeCount} · 휴직 ${leaveCount} · 퇴직 ${retiredCount})`
        : `재직 근로자는 최대 ${MAX_ACTIVE_WORKERS}명까지 등록 가능하며, 근태 관리 달력 화면에 표시됩니다`;
    }

    if (!tbody || !wrapEl || !emptyEl) return;

    const filteredWorkers = getFilteredWorkers();

    if (state.workers.length === 0) {
      emptyEl.innerHTML = '등록된 생산직 근로자가 없습니다. 상단의 <strong>+ 근로자 추가</strong> 버튼을 눌러 여러 명을 한꺼번에 등록하세요.';
      emptyEl.hidden = false;
      wrapEl.hidden = true;
      tbody.innerHTML = '';
      syncWorkerSelectionUI();
      return;
    }

    if (filteredWorkers.length === 0) {
      emptyEl.innerHTML = '선택한 고용 형태에 해당하는 근로자가 없습니다.';
      emptyEl.hidden = false;
      wrapEl.hidden = true;
      tbody.innerHTML = '';
      syncWorkerSelectionUI();
      return;
    }

    emptyEl.hidden = true;
    wrapEl.hidden = false;

    tbody.innerHTML = filteredWorkers
      .map((w) => {
        const id = Number(w.id);
        const empType = getWorkerEmploymentType(w);
        const natType = getWorkerNationalityType(w);
        const empMeta = EMPLOYMENT_TYPE_META[empType];
        const natMeta = NATIONALITY_TYPE_META[natType];
        const baseSalary = getWorkerBaseSalary(w);
        const wage = Number(w.hourly_wage) || getDefaultWageForWorker(w);
        const mult = normalizeMultiplier(w.overtime_multiplier, getDefaultMultiplierForWorker(w));
        const otRate = calcOvertimeRate(wage, mult);
        const status = getWorkerStatus(w);
        const meta = getWorkerStatusMeta(status);
        const isSelected = state.selectedWorkerIds.has(id);
        const natBadge = `<span class="ot-nat-tag">${escapeHtml(natMeta.label)}</span>`;
        const statusCellHtml = empType === 'daily'
          ? '<td data-empty="true"></td>'
          : `<td><span class="ot-status-badge ${meta.cls}">${meta.label}</span></td>`;

        return `
          <tr class="${isSelected ? 'selected-entry-row' : ''}">
            <th scope="row">
              <label class="entry-select-label">
                <input type="checkbox" class="entry-select-checkbox" data-select-worker="${id}" ${isSelected ? 'checked' : ''} aria-label="${escapeHtml(w.name)} 선택">
                <span class="ot-worker-name-cell">
                  <strong>${escapeHtml(w.name)}</strong>
                  <span class="ot-worker-type-tags">
                    <span class="ot-emp-badge ${empMeta.cls}">${empMeta.label}</span>
                    ${natBadge}
                  </span>
                </span>
              </label>
            </th>
            <td class="num-col">${formatWon(baseSalary)}</td>
            <td class="num-col">${formatWon(wage)}</td>
            <td class="num-col">
              ×${formatMultiplier(mult)}
              <span class="ot-rate-sub">${formatWon(otRate)}/h</span>
            </td>
            <td ${w.memo ? '' : 'data-empty="true"'}>${w.memo ? escapeHtml(w.memo) : '-'}</td>
            ${statusCellHtml}
            <td class="action-col">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-worker="${id}">수정</button>
              <button type="button" class="btn btn-danger btn-sm" data-delete-worker="${id}">삭제</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-select-worker]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.selectWorker);
        if (cb.checked) state.selectedWorkerIds.add(id);
        else state.selectedWorkerIds.delete(id);
        const row = cb.closest('tr');
        if (row) row.classList.toggle('selected-entry-row', cb.checked);
        syncWorkerSelectionUI();
      });
    });

    tbody.querySelectorAll('[data-edit-worker]').forEach((btn) => {
      btn.addEventListener('click', () => openWorkerModal(Number(btn.dataset.editWorker)));
    });
    tbody.querySelectorAll('[data-delete-worker]').forEach((btn) => {
      btn.addEventListener('click', () => deleteWorker(Number(btn.dataset.deleteWorker)));
    });

    syncWorkerSelectionUI();
  }

  // ── 근로자 여러 명 일괄 추가 모달 ──
  function createBatchWorkerRowHtml(rowData = {}) {
    const name = rowData.name || '';
    const memo = rowData.memo || '';
    const empType = rowData.employment_type === 'daily' ? 'daily' : 'regular';
    const natType = rowData.nationality_type === 'foreign' ? 'foreign' : 'domestic';
    const hireDate = rowData.hire_date || '';

    return `
      <div class="batch-add-row">
        <input type="text" class="form-control" data-batch-name placeholder="근로자 성명 *" value="${escapeHtml(name)}" maxlength="40" aria-label="근로자 성명">
        <select class="form-control" data-batch-emp-type aria-label="고용 형태">
          <option value="regular" ${empType === 'regular' ? 'selected' : ''}>정규직</option>
          <option value="daily" ${empType === 'daily' ? 'selected' : ''}>일용직</option>
        </select>
        <select class="form-control" data-batch-nat-type aria-label="국적 구분">
          <option value="domestic" ${natType === 'domestic' ? 'selected' : ''}>내국인</option>
          <option value="foreign" ${natType === 'foreign' ? 'selected' : ''}>외국인</option>
        </select>
        <input type="date" class="form-control" data-batch-hire-date value="${escapeHtml(hireDate)}" title="입사일 (선택)" aria-label="입사일">
        <input type="text" class="form-control" data-batch-memo placeholder="메모 (선택)" value="${escapeHtml(memo)}" maxlength="120" aria-label="메모">
        <button type="button" class="btn btn-danger btn-sm batch-add-row-remove" data-batch-remove aria-label="행 삭제">✕</button>
      </div>
    `;
  }

  function appendBatchWorkerRows(rowsDataList) {
    const container = document.getElementById('batchAddRowsContainer');
    if (!container) return;
    container.insertAdjacentHTML('beforeend', rowsDataList.map((r) => createBatchWorkerRowHtml(r)).join(''));

    container.querySelectorAll('[data-batch-remove]').forEach((btn) => {
      if (btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', () => {
        const row = btn.closest('.batch-add-row');
        if (container.querySelectorAll('.batch-add-row').length <= 1) {
          row.querySelector('[data-batch-name]').value = '';
          const hireEl = row.querySelector('[data-batch-hire-date]');
          if (hireEl) hireEl.value = '';
          row.querySelector('[data-batch-memo]').value = '';
          return;
        }
        row.remove();
      });
    });
  }

  function openBatchAddWorkersModal() {
    if (!getAuth().hasAccess) return;

    const dialog = document.getElementById('batchAddWorkersDialog');
    const hintEl = document.getElementById('batchAddCapacityHint');
    const pasteEl = document.getElementById('batchWorkersPasteInput');
    const container = document.getElementById('batchAddRowsContainer');

    const activeCount = getActiveWorkers().length;
    const remaining = Math.max(0, MAX_ACTIVE_WORKERS - activeCount);
    const domRate = calcProfileOvertimeRate('regular_domestic', getProfileSalaryData('regular_domestic').base_salary);
    const forRate = calcProfileOvertimeRate('regular_foreign', getProfileSalaryData('regular_foreign').base_salary);
    const dayRate = calcProfileOvertimeRate('daily', getProfileSalaryData('daily').base_salary);
    if (hintEl) {
      hintEl.innerHTML =
        `현재 재직 <strong>${activeCount} / ${MAX_ACTIVE_WORKERS}명</strong> (재직 추가 가능 <strong>${remaining}명</strong>)<br>` +
        `연장시급 기준: 내국인 <strong>${formatWon(domRate)}/h</strong> · 외국인 <strong>${formatWon(forRate)}/h</strong> · 일용직 <strong>${formatWon(dayRate)}/h</strong>`;
    }
    if (pasteEl) pasteEl.value = '';
    if (container) {
      container.innerHTML = '';
      appendBatchWorkerRows([{}, {}, {}]);
    }

    if (dialog && !dialog.open) dialog.showModal();
    container?.querySelector('[data-batch-name]')?.focus();
  }

  function setupBatchAddWorkersModal() {
    const btnAdd = document.getElementById('otBtnAddWorker');
    const btnAddRow = document.getElementById('btnBatchAddRow');
    const btnAdd5Rows = document.getElementById('btnBatchAdd5Rows');
    const btnApplyPaste = document.getElementById('btnApplyPasteWorkers');
    const form = document.getElementById('batchAddWorkersForm');

    if (btnAdd) btnAdd.addEventListener('click', openBatchAddWorkersModal);
    if (btnAddRow) btnAddRow.addEventListener('click', () => appendBatchWorkerRows([{}]));
    if (btnAdd5Rows) btnAdd5Rows.addEventListener('click', () => appendBatchWorkerRows([{}, {}, {}, {}, {}]));

    if (btnApplyPaste) {
      btnApplyPaste.addEventListener('click', () => {
        const pasteEl = document.getElementById('batchWorkersPasteInput');
        const container = document.getElementById('batchAddRowsContainer');
        const lines = String(pasteEl?.value || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        if (lines.length === 0) {
          showToast('붙여넣을 이름 목록을 입력해 주세요.');
          return;
        }

        const parsedRows = lines.map((line) => {
          const parts = line.split(/[,\t]/).map((p) => p.trim()).filter(Boolean);
          if (parts.length >= 2) {
            return { name: parts[0], memo: parts.slice(1).join(', ') };
          }
          return { name: parts[0], memo: '' };
        });

        const existingNonEmpty = [];
        container?.querySelectorAll('.batch-add-row').forEach((row) => {
          const nameVal = row.querySelector('[data-batch-name]')?.value.trim();
          if (nameVal) {
            existingNonEmpty.push({
              name: nameVal,
              employment_type: row.querySelector('[data-batch-emp-type]')?.value || 'regular',
              nationality_type: row.querySelector('[data-batch-nat-type]')?.value || 'domestic',
              hire_date: row.querySelector('[data-batch-hire-date]')?.value || '',
              memo: row.querySelector('[data-batch-memo]')?.value.trim() || ''
            });
          }
        });

        if (container) container.innerHTML = '';
        appendBatchWorkerRows([...existingNonEmpty, ...parsedRows]);
        showToast(`${parsedRows.length}명의 입력 행을 채웠습니다.`);
      });
    }

    if (form) form.addEventListener('submit', handleBatchAddWorkersSubmit);
  }

  async function handleBatchAddWorkersSubmit(e) {
    e.preventDefault();
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !supabaseClient || !auth.user?.id) return;

    const container = document.getElementById('batchAddRowsContainer');
    const rowEls = Array.from(container?.querySelectorAll('.batch-add-row') || []);
    const candidates = [];

    rowEls.forEach((row) => {
      const name = row.querySelector('[data-batch-name]')?.value.trim() || '';
      if (!name) return;
      const empType = row.querySelector('[data-batch-emp-type]')?.value === 'daily' ? 'daily' : 'regular';
      const natType = row.querySelector('[data-batch-nat-type]')?.value === 'foreign' ? 'foreign' : 'domestic';
      const hireDate = row.querySelector('[data-batch-hire-date]')?.value || '';
      const memo = row.querySelector('[data-batch-memo]')?.value.trim() || '';

      candidates.push({ name, empType, natType, hireDate, memo });
    });

    if (candidates.length === 0) {
      alert('추가할 근로자 성명을 1명 이상 입력해 주세요.');
      return;
    }

    const existingNames = new Set(state.workers.map((w) => String(w.name || '').trim().toLowerCase()));
    const seenBatchNames = new Set();
    for (const item of candidates) {
      const key = item.name.toLowerCase();
      if (seenBatchNames.has(key)) {
        alert(`입력 목록에 중복된 성명이 있습니다: '${item.name}'`);
        return;
      }
      if (existingNames.has(key)) {
        alert(`이미 등록된 근로자입니다: '${item.name}'`);
        return;
      }
      seenBatchNames.add(key);
    }

    const newActiveCount = candidates.length;
    const currentActive = getActiveWorkers().length;
    if (currentActive + newActiveCount > MAX_ACTIVE_WORKERS) {
      alert(
        `재직 근로자는 최대 ${MAX_ACTIVE_WORKERS}명까지 등록할 수 있습니다.\n` +
        `(현재 재직 ${currentActive}명 + 추가 재직 ${newActiveCount}명 = ${currentActive + newActiveCount}명)`
      );
      return;
    }

    let nextOrder = state.workers.reduce((max, w) => Math.max(max, Number(w.sort_order) || 0), 0);
    let payload = candidates.map((c) => {
      nextOrder += 1;
      const profileKey = getWorkerProfileKey(c.empType, c.natType);
      return {
        user_id: auth.user.id,
        name: c.name,
        department: '',
        employment_type: c.empType,
        nationality_type: c.natType,
        hire_date: c.hireDate || null,
        base_salary: getDefaultBaseSalaryForWorker(c.empType, c.natType),
        overtime_hours_divisor: getProfileHoursDivisor(profileKey),
        hourly_wage: getDefaultWageForWorker(c.empType, c.natType),
        overtime_multiplier: getDefaultMultiplierForWorker(c.empType, c.natType),
        employment_status: 'active',
        is_active: true,
        sort_order: nextOrder,
        memo: c.memo
      };
    });

    const submitBtn = document.getElementById('btnSubmitBatchWorkers');
    submitBtn.disabled = true;
    submitBtn.textContent = '등록 중...';

    try {
      let { data, error } = await supabaseClient
        .from('overtime_workers')
        .insert(payload)
        .select();
      let retryCount = 0;
      while (error && isMissingOptionalWorkerColumnError(error) && retryCount < 2) {
        retryCount += 1;
        setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 입사일·연장 기준 시간이 DB에도 저장됩니다.');
        const errSnapshot = error;
        payload = payload.map((row) => stripOptionalWorkerColumns(row, errSnapshot));
        const retryRes = await supabaseClient
          .from('overtime_workers')
          .insert(payload)
          .select();
        data = retryRes.data;
        error = retryRes.error;
      }
      if (error) throw error;

      if (Array.isArray(data)) {
        state.workers = state.workers.concat(data);
      }
      saveLocalCache(auth.user.id);
      document.getElementById('batchAddWorkersDialog').close();
      renderAll();
      showToast(`${payload.length}명의 근로자를 일괄 등록했습니다.`);
    } catch (err) {
      handleWorkerDbError(err, '근로자 일괄 등록 실패');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '일괄 등록';
    }
  }

  // ── 근로자 개별 수정 모달 ──
  function recalcWorkerWageFromBase() {
    const empType = document.getElementById('workerEmploymentTypeSelect')?.value === 'daily' ? 'daily' : 'regular';
    const natType = document.getElementById('workerNationalityTypeSelect')?.value === 'foreign' ? 'foreign' : 'domestic';
    const profileKey = getWorkerProfileKey(empType, natType);
    const baseSalaryInput = document.getElementById('workerBaseSalaryInput');
    const hoursDivisorInput = document.getElementById('workerHoursDivisorInput');
    const wageInput = document.getElementById('workerWageInput');
    const baseVal = parseCurrencyInput(baseSalaryInput?.value);
    const fallbackDivisor = empType === 'daily' ? 8 : 209;
    const rawHours = hoursDivisorInput?.value;
    const hoursDivisor = normalizeHoursDivisor(
      rawHours !== undefined && rawHours !== '' ? rawHours : getProfileHoursDivisor(profileKey),
      fallbackDivisor
    );
    if (wageInput) {
      setCurrencyInputValue(wageInput, calcProfileHourlyWage(profileKey, baseVal, hoursDivisor));
    }
    updateWorkerBulkWageUI();
  }

  function syncWorkerModalTypeUI(shouldResetHours = false) {
    const empSelect = document.getElementById('workerEmploymentTypeSelect');
    const natGroup = document.getElementById('workerNationalityGroup');
    const natSelect = document.getElementById('workerNationalityTypeSelect');
    const statusGroup = document.getElementById('workerStatusGroup');
    const statusSelect = document.getElementById('workerStatusSelect');
    const baseSalaryLabel = document.getElementById('workerBaseSalaryLabel');
    const hoursDivisorLabel = document.getElementById('workerHoursDivisorLabel');
    const hoursDivisorInput = document.getElementById('workerHoursDivisorInput');
    const isDaily = empSelect?.value === 'daily';
    const natType = natSelect?.value === 'foreign' ? 'foreign' : 'domestic';
    const profileKey = getWorkerProfileKey(isDaily ? 'daily' : 'regular', natType);
    const defaultHours = isDaily ? 8 : 209;

    if (natGroup) natGroup.hidden = false;
    if (natSelect) natSelect.disabled = false;
    if (statusGroup) statusGroup.hidden = isDaily;
    if (statusSelect) statusSelect.disabled = isDaily;
    if (baseSalaryLabel) {
      baseSalaryLabel.textContent = isDaily ? '기본급 (일당, 원)' : '기본급 (월, 원)';
    }
    if (hoursDivisorLabel) {
      hoursDivisorLabel.textContent = `연장 기준 시간 (기본 ${defaultHours})`;
    }
    if (shouldResetHours === true && hoursDivisorInput) {
      hoursDivisorInput.value = String(getProfileHoursDivisor(profileKey));
      recalcWorkerWageFromBase();
    }
  }

  function setupWorkerModal() {
    const form = document.getElementById('workerForm');
    if (form) form.addEventListener('submit', handleWorkerSubmit);

    const empSelect = document.getElementById('workerEmploymentTypeSelect');
    const baseSalaryInput = document.getElementById('workerBaseSalaryInput');
    const hoursDivisorInput = document.getElementById('workerHoursDivisorInput');
    const btnApplyRate = document.getElementById('btnApplySalaryRateToWorker');

    if (empSelect) {
      empSelect.addEventListener('change', () => syncWorkerModalTypeUI(true));
    }

    if (baseSalaryInput) {
      baseSalaryInput.addEventListener('input', recalcWorkerWageFromBase);
    }

    if (hoursDivisorInput) {
      hoursDivisorInput.addEventListener('input', recalcWorkerWageFromBase);
    }

    if (btnApplyRate) {
      btnApplyRate.addEventListener('click', () => {
        const empType = document.getElementById('workerEmploymentTypeSelect')?.value === 'daily' ? 'daily' : 'regular';
        const natType = document.getElementById('workerNationalityTypeSelect')?.value === 'foreign' ? 'foreign' : 'domestic';
        const profileKey = getWorkerProfileKey(empType, natType);
        const baseInput = document.getElementById('workerBaseSalaryInput');
        const applyHoursInput = document.getElementById('workerHoursDivisorInput');
        const wageInput = document.getElementById('workerWageInput');
        const multInput = document.getElementById('workerMultiplierInput');
        setCurrencyInputValue(baseInput, getDefaultBaseSalaryForWorker(empType, natType));
        if (applyHoursInput) applyHoursInput.value = String(getProfileHoursDivisor(profileKey));
        setCurrencyInputValue(wageInput, getDefaultWageForWorker(empType, natType));
        if (multInput) multInput.value = formatMultiplier(getDefaultMultiplierForWorker(empType, natType));
        updateWorkerBulkWageUI();
      });
    }

    const syncIds = [
      { id: 'workerWageInput', evt: 'input' },
      { id: 'workerMultiplierInput', evt: 'input' },
      { id: 'workerSyncWageCheckbox', evt: 'change' },
      { id: 'workerSyncScopeSelect', evt: 'change' },
      { id: 'workerSyncStartDate', evt: 'change' },
      { id: 'workerSyncEndDate', evt: 'change' }
    ];
    syncIds.forEach(({ id, evt }) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(evt, updateWorkerBulkWageUI);
    });
  }

  function filterEntriesByScope(entries, scope, startDate, endDate) {
    const monthBounds = getMonthBounds(getLocalMonthString());
    return entries.filter((entry) => {
      if (scope === 'this_month') {
        if (entry.work_date < monthBounds.start || entry.work_date > monthBounds.end) return false;
      } else if (scope === 'from_date') {
        if (startDate && entry.work_date < startDate) return false;
      } else if (scope === 'range') {
        if (startDate && entry.work_date < startDate) return false;
        if (endDate && entry.work_date > endDate) return false;
      }
      return true;
    });
  }

  function getWorkerBulkSyncTargets(workerId, newWage, newMultiplier) {
    const targetId = Number(workerId);
    if (!targetId) return [];

    const scope = document.getElementById('workerSyncScopeSelect')?.value || 'all';
    const startDate = document.getElementById('workerSyncStartDate')?.value || '';
    const endDate = document.getElementById('workerSyncEndDate')?.value || '';
    const cleanWage = Math.max(0, Math.round(Number(newWage) || 0));
    const cleanMult = normalizeMultiplier(newMultiplier, DEFAULT_MULTIPLIER);

    const workerEntries = state.entries.filter((entry) => {
      if (Number(entry.worker_id) !== targetId) return false;
      const sameWage = Number(entry.hourly_wage) === cleanWage;
      const sameMult = normalizeMultiplier(entry.overtime_multiplier) === cleanMult;
      return !sameWage || !sameMult;
    });

    return filterEntriesByScope(workerEntries, scope, startDate, endDate);
  }

  function updateWorkerBulkWageUI() {
    const wageInput = document.getElementById('workerWageInput');
    const multInput = document.getElementById('workerMultiplierInput');
    const rateHint = document.getElementById('workerOvertimeRateHint');
    const wageDigits = String(wageInput?.value || '').replace(/[^\d]/g, '');
    const newWage = wageDigits === ''
      ? DEFAULT_HOURLY_WAGE
      : parseCurrencyInput(wageDigits);
    const newMult = normalizeMultiplier(multInput?.value, DEFAULT_MULTIPLIER);

    if (rateHint) {
      rateHint.innerHTML = `연장 시급 (×${formatMultiplier(newMult)}배): <strong>${formatWon(calcOvertimeRate(newWage, newMult))}</strong>`;
    }

    const editId = Number(document.getElementById('workerEditId')?.value);
    const bulkSection = document.getElementById('workerBulkWageSection');
    if (!bulkSection || !editId) {
      if (bulkSection) bulkSection.hidden = true;
      return;
    }

    const workerEntries = state.entries.filter((e) => Number(e.worker_id) === editId);
    if (workerEntries.length === 0) {
      bulkSection.hidden = true;
      return;
    }
    bulkSection.hidden = false;

    const hintEl = document.getElementById('workerSyncHint');
    const syncCheckbox = document.getElementById('workerSyncWageCheckbox');
    const optionsEl = document.getElementById('workerSyncOptions');
    const scope = document.getElementById('workerSyncScopeSelect')?.value || 'all';
    const dateWrap = document.getElementById('workerSyncDateWrap');
    const endDateWrap = document.getElementById('workerSyncEndDateWrap');
    const previewEl = document.getElementById('workerSyncPreview');

    const mismatchAll = workerEntries.filter(
      (e) => Number(e.hourly_wage) !== newWage || normalizeMultiplier(e.overtime_multiplier) !== newMult
    ).length;
    if (hintEl) {
      hintEl.textContent = mismatchAll > 0
        ? `이 근로자의 기존 기록 ${workerEntries.length}건 중 ${mismatchAll}건의 급여 기준이 ${formatWon(newWage)}(×${formatMultiplier(newMult)})과 다릅니다.`
        : `이 근로자의 모든 기존 기록(${workerEntries.length}건)이 이미 ${formatWon(newWage)}(×${formatMultiplier(newMult)})입니다.`;
    }

    const syncEnabled = Boolean(syncCheckbox?.checked);
    if (optionsEl) optionsEl.hidden = !syncEnabled;
    if (!syncEnabled) return;

    if (dateWrap) dateWrap.hidden = scope !== 'from_date' && scope !== 'range';
    if (endDateWrap) endDateWrap.hidden = scope !== 'range';

    const targets = getWorkerBulkSyncTargets(editId, newWage, newMult);
    if (!previewEl) return;

    if (targets.length === 0) {
      previewEl.innerHTML = '<span class="bulk-preview-empty">선택한 기간에서 변경할 기존 기록이 없습니다.</span>';
      return;
    }

    let totalTenths = 0;
    let beforeTotal = 0;
    let afterTotal = 0;
    targets.forEach((e) => {
      totalTenths += toTenths(e.overtime_hours);
      beforeTotal += getEntryAllowance(e);
      afterTotal += calcAllowance(e.overtime_hours, newWage, newMult);
    });
    const diff = afterTotal - beforeTotal;
    const diffClass = diff > 0 ? ' is-plus' : diff < 0 ? ' is-minus' : '';

    previewEl.innerHTML = `
      <div><strong>변경 대상:</strong> ${targets.length}건 (${formatHours(totalTenths)}) → <strong>${formatWon(newWage)} × ${formatMultiplier(newMult)}배</strong></div>
      <div>
        <strong>수당 변화:</strong> ${formatWon(beforeTotal)} → <strong>${formatWon(afterTotal)}</strong>
        <span class="bulk-preview-diff${diffClass}">(${formatSignedWon(diff)})</span>
      </div>
    `;
  }

  function openWorkerModal(workerId = null) {
    if (!getAuth().hasAccess) return;
    if (!workerId) {
      openBatchAddWorkersModal();
      return;
    }

    const worker = state.workers.find((w) => Number(w.id) === Number(workerId));
    if (!worker) return;

    const dialog = document.getElementById('workerDialog');
    const titleEl = document.getElementById('workerDialogTitle');
    const idInput = document.getElementById('workerEditId');
    const nameInput = document.getElementById('workerNameInput');
    const hireDateInput = document.getElementById('workerHireDateInput');
    const empSelect = document.getElementById('workerEmploymentTypeSelect');
    const natSelect = document.getElementById('workerNationalityTypeSelect');
    const baseSalaryInput = document.getElementById('workerBaseSalaryInput');
    const hoursDivisorInput = document.getElementById('workerHoursDivisorInput');
    const wageInput = document.getElementById('workerWageInput');
    const multInput = document.getElementById('workerMultiplierInput');
    const statusSelect = document.getElementById('workerStatusSelect');
    const memoInput = document.getElementById('workerMemoInput');
    const syncCheckbox = document.getElementById('workerSyncWageCheckbox');
    const syncScope = document.getElementById('workerSyncScopeSelect');
    const syncStart = document.getElementById('workerSyncStartDate');
    const syncEnd = document.getElementById('workerSyncEndDate');

    if (syncCheckbox) syncCheckbox.checked = false;
    if (syncScope) syncScope.value = 'all';
    if (syncStart) syncStart.value = getMonthBounds(getLocalMonthString()).start;
    if (syncEnd) syncEnd.value = getLocalDateString();

    const empType = getWorkerEmploymentType(worker);
    const natType = getWorkerNationalityType(worker);
    const fallbackWage = getDefaultWageForWorker(empType, natType);
    const fallbackMult = getDefaultMultiplierForWorker(empType, natType);

    state.editingWorkerOriginalWage = Number(worker.hourly_wage) || fallbackWage;
    state.editingWorkerOriginalMultiplier = normalizeMultiplier(worker.overtime_multiplier, fallbackMult);

    titleEl.textContent = '✏️ 근로자 정보 수정';
    idInput.value = String(worker.id);
    nameInput.value = worker.name || '';
    if (hireDateInput) hireDateInput.value = worker.hire_date || '';
    if (empSelect) empSelect.value = empType;
    if (natSelect) natSelect.value = natType;
    if (baseSalaryInput) setCurrencyInputValue(baseSalaryInput, getWorkerBaseSalary(worker));
    if (hoursDivisorInput) hoursDivisorInput.value = String(getWorkerHoursDivisor(worker));
    setCurrencyInputValue(wageInput, worker.hourly_wage ?? fallbackWage);
    multInput.value = formatMultiplier(worker.overtime_multiplier ?? fallbackMult);
    statusSelect.value = getWorkerStatus(worker);
    memoInput.value = worker.memo || '';

    syncWorkerModalTypeUI(false);
    updateWorkerBulkWageUI();
    if (dialog && !dialog.open) dialog.showModal();
    nameInput.focus();
  }

  async function bulkUpdateEntryRates(entryIds, { wage = null, multiplier = null } = {}) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !supabaseClient || !auth.user?.id) {
      throw new Error('권한이 없습니다.');
    }

    const patch = { updated_at: new Date().toISOString() };
    if (wage !== null && wage !== undefined) {
      patch.hourly_wage = Math.max(0, Math.round(Number(wage) || 0));
    }
    if (multiplier !== null && multiplier !== undefined) {
      patch.overtime_multiplier = normalizeMultiplier(multiplier, DEFAULT_MULTIPLIER);
    }

    const chunkSize = 200;
    const updatedById = new Map();

    for (let i = 0; i < entryIds.length; i += chunkSize) {
      const chunk = entryIds.slice(i, i + chunkSize);
      const { data, error } = await supabaseClient
        .from('overtime_entries')
        .update(patch)
        .in('id', chunk)
        .eq('user_id', auth.user.id)
        .select();
      if (error) throw error;
      if (Array.isArray(data)) {
        data.forEach((row) => updatedById.set(Number(row.id), row));
      }
    }

    state.entries = state.entries.map((e) => updatedById.get(Number(e.id)) || e);
    state.entries.sort((a, b) => (b.work_date.localeCompare(a.work_date)) || (b.id - a.id));
    saveLocalCache(auth.user.id);
    return updatedById.size;
  }

  async function handleWorkerSubmit(e) {
    e.preventDefault();
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !supabaseClient || !auth.user?.id) return;

    const editId = document.getElementById('workerEditId').value;
    if (!editId) return;

    const name = document.getElementById('workerNameInput').value.trim();
    const hireDate = document.getElementById('workerHireDateInput')?.value || '';
    const empType = document.getElementById('workerEmploymentTypeSelect')?.value === 'daily' ? 'daily' : 'regular';
    const natType = document.getElementById('workerNationalityTypeSelect')?.value === 'foreign' ? 'foreign' : 'domestic';
    const profileKey = getWorkerProfileKey(empType, natType);
    const baseSalary = parseCurrencyInput(document.getElementById('workerBaseSalaryInput')?.value);
    const hoursDivisor = normalizeHoursDivisor(
      document.getElementById('workerHoursDivisorInput')?.value,
      getProfileHoursDivisor(profileKey)
    );
    const hourlyWage = parseCurrencyInput(document.getElementById('workerWageInput')?.value);
    const mult = normalizeMultiplier(document.getElementById('workerMultiplierInput').value, DEFAULT_MULTIPLIER);
    const status = empType === 'daily' ? 'active' : (document.getElementById('workerStatusSelect').value || 'active');
    const memo = document.getElementById('workerMemoInput').value.trim();
    const syncEnabled = Boolean(document.getElementById('workerSyncWageCheckbox')?.checked);
    const submitBtn = document.getElementById('btnSubmitWorker');

    if (!name) return;

    const currentActiveOthers = getActiveWorkers().filter((w) => String(w.id) !== String(editId));
    if (status === 'active' && currentActiveOthers.length >= MAX_ACTIVE_WORKERS) {
      alert(`재직 중인 생산직 근로자는 최대 ${MAX_ACTIVE_WORKERS}명까지 등록할 수 있습니다.`);
      return;
    }

    let syncTargets = [];
    if (syncEnabled) {
      syncTargets = getWorkerBulkSyncTargets(Number(editId), hourlyWage, mult);
      if (syncTargets.length > 0) {
        const ok = confirm(
          `'${name}' 근로자 정보를 저장하고 기존 연장근로 기록 ${syncTargets.length}건도 ${formatWon(hourlyWage)} × ${formatMultiplier(mult)}배 (${formatWon(calcOvertimeRate(hourlyWage, mult))}/h)로 일괄 수정하시겠습니까?`
        );
        if (!ok) return;
      }
    }

    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    try {
      let workerPatch = {
        name,
        employment_type: empType,
        nationality_type: natType,
        hire_date: hireDate || null,
        base_salary: baseSalary,
        overtime_hours_divisor: hoursDivisor,
        hourly_wage: hourlyWage,
        overtime_multiplier: mult,
        employment_status: status,
        is_active: status === 'active',
        memo,
        updated_at: new Date().toISOString()
      };
      let usedOptionalFallback = false;
      let { data, error } = await supabaseClient
        .from('overtime_workers')
        .update(workerPatch)
        .eq('id', Number(editId))
        .eq('user_id', auth.user.id)
        .select();
      let retryCount = 0;
      while (error && isMissingOptionalWorkerColumnError(error) && retryCount < 2) {
        retryCount += 1;
        usedOptionalFallback = true;
        setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 입사일·연장 기준 시간이 DB에도 저장됩니다.');
        workerPatch = stripOptionalWorkerColumns(workerPatch, error);
        const retryRes = await supabaseClient
          .from('overtime_workers')
          .update(workerPatch)
          .eq('id', Number(editId))
          .eq('user_id', auth.user.id)
          .select();
        data = retryRes.data;
        error = retryRes.error;
      }
      if (error) throw error;
      if (!Array.isArray(data) || !data[0]) {
        throw new Error('본인이 등록한 근로자만 수정할 수 있습니다.');
      }

      const savedWorker = usedOptionalFallback
        ? { ...data[0], overtime_hours_divisor: hoursDivisor, hire_date: hireDate || null }
        : data[0];
      const idx = state.workers.findIndex((w) => Number(w.id) === Number(editId));
      if (idx !== -1) state.workers[idx] = savedWorker;

      if (syncTargets.length > 0) {
        try {
          const updatedCount = await bulkUpdateEntryRates(
            syncTargets.map((item) => Number(item.id)),
            { wage: hourlyWage, multiplier: mult }
          );
          showToast(`'${name}' 근로자 수정 및 기존 기록 ${updatedCount}건 급여 기준 일괄 반영 완료`);
        } catch (bulkErr) {
          console.error('[Overtime] Bulk rate sync failed:', bulkErr);
          saveLocalCache(auth.user.id);
          document.getElementById('workerDialog').close();
          renderAll();
          alert(`근로자 정보는 저장되었으나 기존 기록 일괄 반영에 실패했습니다: ${bulkErr.message}`);
          return;
        }
      } else {
        showToast(`'${name}' 근로자 정보를 수정했습니다.`);
      }

      saveLocalCache(auth.user.id);
      document.getElementById('workerDialog').close();
      renderAll();
    } catch (err) {
      if (err?.code === '23505') {
        alert(`근로자 저장 실패: '${name}' 근로자는 이미 등록되어 있습니다.`);
      } else {
        handleWorkerDbError(err, '근로자 저장 실패');
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '저장';
    }
  }

  async function deleteWorker(workerId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !supabaseClient || !auth.user?.id) return;

    const worker = state.workers.find((w) => Number(w.id) === Number(workerId));
    if (!worker) return;

    const ok = confirm(`'${worker.name}' 근로자를 삭제하시겠습니까?\n(기존 연장근로 기록과 수당 금액은 그대로 보존됩니다.)`);
    if (!ok) return;

    try {
      const { data, error } = await supabaseClient
        .from('overtime_workers')
        .delete()
        .eq('id', workerId)
        .eq('user_id', auth.user.id)
        .select('id');
      if (error) throw error;
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('본인이 등록한 근로자만 삭제할 수 있습니다.');
      }

      state.workers = state.workers.filter((w) => Number(w.id) !== Number(workerId));
      state.entries = state.entries.map((e) =>
        Number(e.worker_id) === Number(workerId) ? { ...e, worker_id: null } : e
      );
      state.selectedWorkerIds.delete(Number(workerId));
      saveLocalCache(auth.user.id);
      renderAll();
      showToast(`'${worker.name}' 근로자를 삭제했습니다.`);
    } catch (err) {
      console.error('[Overtime] Delete worker failed:', err);
      alert('근로자 삭제 실패: ' + err.message);
    }
  }

  // ── 선택 근로자 일괄 수정 모달 ──
  function getSelectedWorkers() {
    return state.workers.filter((w) => state.selectedWorkerIds.has(Number(w.id)));
  }

  function setupBulkWorkerModal() {
    const form = document.getElementById('bulkWorkerForm');
    const applyEmpType = document.getElementById('bulkWorkerApplyEmpType');
    const applyNatType = document.getElementById('bulkWorkerApplyNatType');
    const applyWage = document.getElementById('bulkWorkerApplyWage');
    const applyMult = document.getElementById('bulkWorkerApplyMultiplier');
    const applyStatus = document.getElementById('bulkWorkerApplyStatus');
    const empSelect = document.getElementById('bulkWorkerEmpTypeSelect');
    const natSelect = document.getElementById('bulkWorkerNatTypeSelect');
    const wageInput = document.getElementById('bulkWorkerWageInput');
    const multInput = document.getElementById('bulkWorkerMultiplierInput');
    const statusSelect = document.getElementById('bulkWorkerStatusSelect');
    const syncEntriesCb = document.getElementById('bulkWorkerSyncEntriesCheckbox');
    const syncScope = document.getElementById('bulkWorkerSyncScopeSelect');
    const syncStart = document.getElementById('bulkWorkerSyncStartDate');
    const syncEnd = document.getElementById('bulkWorkerSyncEndDate');

    const syncEnabledInputs = () => {
      if (empSelect) empSelect.disabled = !applyEmpType?.checked;
      if (natSelect) natSelect.disabled = !applyNatType?.checked;
      if (wageInput) wageInput.disabled = !applyWage?.checked;
      if (multInput) multInput.disabled = !applyMult?.checked;
      if (statusSelect) statusSelect.disabled = !applyStatus?.checked;
      updateBulkWorkerPreview();
    };

    [applyEmpType, applyNatType, applyWage, applyMult, applyStatus].forEach((el) => {
      if (el) el.addEventListener('change', syncEnabledInputs);
    });
    [empSelect, natSelect, wageInput, multInput, statusSelect, syncEntriesCb, syncScope, syncStart, syncEnd].forEach((el) => {
      if (el) el.addEventListener('input', updateBulkWorkerPreview);
      if (el) el.addEventListener('change', updateBulkWorkerPreview);
    });

    if (form) form.addEventListener('submit', handleBulkWorkerSubmit);
  }

  function openBulkWorkerModal() {
    if (!getAuth().hasAccess) return;
    const selected = getSelectedWorkers();
    if (selected.length === 0) {
      showToast('먼저 수정할 근로자를 선택해 주세요.');
      return;
    }

    const dialog = document.getElementById('bulkWorkerDialog');
    const summaryEl = document.getElementById('bulkWorkerTargetSummary');
    const applyEmpType = document.getElementById('bulkWorkerApplyEmpType');
    const applyNatType = document.getElementById('bulkWorkerApplyNatType');
    const applyWage = document.getElementById('bulkWorkerApplyWage');
    const applyMult = document.getElementById('bulkWorkerApplyMultiplier');
    const applyStatus = document.getElementById('bulkWorkerApplyStatus');
    const empSelect = document.getElementById('bulkWorkerEmpTypeSelect');
    const natSelect = document.getElementById('bulkWorkerNatTypeSelect');
    const wageInput = document.getElementById('bulkWorkerWageInput');
    const multInput = document.getElementById('bulkWorkerMultiplierInput');
    const statusSelect = document.getElementById('bulkWorkerStatusSelect');
    const syncEntriesCb = document.getElementById('bulkWorkerSyncEntriesCheckbox');
    const syncScope = document.getElementById('bulkWorkerSyncScopeSelect');
    const syncStart = document.getElementById('bulkWorkerSyncStartDate');
    const syncEnd = document.getElementById('bulkWorkerSyncEndDate');

    if (summaryEl) {
      const namesPreview = selected.slice(0, 5).map((w) => escapeHtml(w.name)).join(', ');
      const extra = selected.length > 5 ? ` 외 ${selected.length - 5}명` : '';
      summaryEl.innerHTML = `선택 근로자 <strong>${selected.length}명</strong>: ${namesPreview}${extra}`;
    }

    if (applyEmpType) applyEmpType.checked = false;
    if (applyNatType) applyNatType.checked = false;
    if (applyWage) applyWage.checked = false;
    if (applyMult) applyMult.checked = false;
    if (applyStatus) applyStatus.checked = false;
    if (empSelect) {
      empSelect.value = 'regular';
      empSelect.disabled = true;
    }
    if (natSelect) {
      natSelect.value = 'domestic';
      natSelect.disabled = true;
    }
    if (wageInput) {
      setCurrencyInputValue(wageInput, getDefaultWageForProfile('regular_domestic'));
      wageInput.disabled = true;
    }
    if (multInput) {
      multInput.value = formatMultiplier(DEFAULT_MULTIPLIER);
      multInput.disabled = true;
    }
    if (statusSelect) {
      statusSelect.value = 'active';
      statusSelect.disabled = true;
    }
    if (syncEntriesCb) syncEntriesCb.checked = false;
    if (syncScope) syncScope.value = 'all';
    if (syncStart) syncStart.value = getMonthBounds(getLocalMonthString()).start;
    if (syncEnd) syncEnd.value = getLocalDateString();

    updateBulkWorkerPreview();
    if (dialog && !dialog.open) dialog.showModal();
  }

  function getBulkWorkerEntrySyncTargets(selectedWorkers, { applyWage, newWage, applyMult, newMult }) {
    if (!applyWage && !applyMult) return [];
    const selectedIds = new Set(selectedWorkers.map((w) => Number(w.id)));
    const scope = document.getElementById('bulkWorkerSyncScopeSelect')?.value || 'all';
    const startDate = document.getElementById('bulkWorkerSyncStartDate')?.value || '';
    const endDate = document.getElementById('bulkWorkerSyncEndDate')?.value || '';

    const matching = state.entries.filter((entry) => {
      if (!entry.worker_id || !selectedIds.has(Number(entry.worker_id))) return false;
      const wageDiff = applyWage && Number(entry.hourly_wage) !== newWage;
      const multDiff = applyMult && normalizeMultiplier(entry.overtime_multiplier) !== newMult;
      return wageDiff || multDiff;
    });

    return filterEntriesByScope(matching, scope, startDate, endDate);
  }

  function updateBulkWorkerPreview() {
    const selected = getSelectedWorkers();
    const applyEmpType = Boolean(document.getElementById('bulkWorkerApplyEmpType')?.checked);
    const applyNatType = Boolean(document.getElementById('bulkWorkerApplyNatType')?.checked);
    const applyWage = Boolean(document.getElementById('bulkWorkerApplyWage')?.checked);
    const applyMult = Boolean(document.getElementById('bulkWorkerApplyMultiplier')?.checked);
    const applyStatus = Boolean(document.getElementById('bulkWorkerApplyStatus')?.checked);
    const newEmpType = document.getElementById('bulkWorkerEmpTypeSelect')?.value || 'regular';
    const newNatType = document.getElementById('bulkWorkerNatTypeSelect')?.value || 'domestic';
    const newWage = parseCurrencyInput(document.getElementById('bulkWorkerWageInput')?.value);
    const newMult = normalizeMultiplier(document.getElementById('bulkWorkerMultiplierInput')?.value, DEFAULT_MULTIPLIER);
    const newStatus = document.getElementById('bulkWorkerStatusSelect')?.value || 'active';

    const previewEl = document.getElementById('bulkWorkerPreview');
    const syncBox = document.getElementById('bulkWorkerSyncEntriesBox');
    const syncCb = document.getElementById('bulkWorkerSyncEntriesCheckbox');
    const syncOptions = document.getElementById('bulkWorkerSyncOptions');
    const syncScope = document.getElementById('bulkWorkerSyncScopeSelect')?.value || 'all';
    const syncDateWrap = document.getElementById('bulkWorkerSyncDateWrap');
    const syncEndWrap = document.getElementById('bulkWorkerSyncEndDateWrap');
    const syncPreviewEl = document.getElementById('bulkWorkerSyncPreview');

    if (previewEl) {
      const parts = [];
      if (applyEmpType) parts.push(`고용형태 → <strong>${EMPLOYMENT_TYPE_META[newEmpType]?.label || '정규직'}</strong>`);
      if (applyNatType) parts.push(`국적 → <strong>${NATIONALITY_TYPE_META[newNatType]?.label || '내국인'}</strong>`);
      if (applyWage) parts.push(`기본시급 → <strong>${formatWon(newWage)}</strong>`);
      if (applyMult) parts.push(`연장배수 → <strong>×${formatMultiplier(newMult)}배</strong>`);
      if (applyStatus) parts.push(`상태 → <strong>${getWorkerStatusMeta(newStatus).label}</strong>`);
      if (applyWage && applyMult) {
        parts.push(`적용 연장시급 <strong>${formatWon(calcOvertimeRate(newWage, newMult))}/h</strong>`);
      }

      previewEl.innerHTML = parts.length > 0
        ? `<div>${selected.length}명에 적용: ${parts.join(' · ')}</div>`
        : '<span class="bulk-preview-empty">변경할 항목을 하나 이상 체크하세요.</span>';
    }

    const canSyncEntries = applyWage || applyMult;
    if (syncBox) syncBox.hidden = !canSyncEntries;
    if (!canSyncEntries) {
      if (syncCb) syncCb.checked = false;
      return;
    }

    const syncEnabled = Boolean(syncCb?.checked);
    if (syncOptions) syncOptions.hidden = !syncEnabled;
    if (!syncEnabled) return;

    if (syncDateWrap) syncDateWrap.hidden = syncScope !== 'from_date' && syncScope !== 'range';
    if (syncEndWrap) syncEndWrap.hidden = syncScope !== 'range';

    const targets = getBulkWorkerEntrySyncTargets(selected, { applyWage, newWage, applyMult, newMult });
    if (!syncPreviewEl) return;

    if (targets.length === 0) {
      syncPreviewEl.innerHTML = '<span class="bulk-preview-empty">선택한 기간에서 변경할 기존 연장근로 기록이 없습니다.</span>';
      return;
    }

    let totalTenths = 0;
    let beforeTotal = 0;
    let afterTotal = 0;
    targets.forEach((e) => {
      totalTenths += toTenths(e.overtime_hours);
      beforeTotal += getEntryAllowance(e);
      const effWage = applyWage ? newWage : (Number(e.hourly_wage) || DEFAULT_HOURLY_WAGE);
      const effMult = applyMult ? newMult : normalizeMultiplier(e.overtime_multiplier, DEFAULT_MULTIPLIER);
      afterTotal += calcAllowance(e.overtime_hours, effWage, effMult);
    });
    const diff = afterTotal - beforeTotal;
    const diffClass = diff > 0 ? ' is-plus' : diff < 0 ? ' is-minus' : '';

    syncPreviewEl.innerHTML = `
      <div><strong>기존 기록 반영:</strong> ${targets.length}건 (${formatHours(totalTenths)})</div>
      <div>
        <strong>수당 변화:</strong> ${formatWon(beforeTotal)} → <strong>${formatWon(afterTotal)}</strong>
        <span class="bulk-preview-diff${diffClass}">(${formatSignedWon(diff)})</span>
      </div>
    `;
  }

  async function handleBulkWorkerSubmit(e) {
    e.preventDefault();
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !supabaseClient || !auth.user?.id) return;

    const selected = getSelectedWorkers();
    if (selected.length === 0) {
      showToast('선택된 근로자가 없습니다.');
      return;
    }

    const applyEmpType = Boolean(document.getElementById('bulkWorkerApplyEmpType')?.checked);
    const applyNatType = Boolean(document.getElementById('bulkWorkerApplyNatType')?.checked);
    const applyWage = Boolean(document.getElementById('bulkWorkerApplyWage')?.checked);
    const applyMult = Boolean(document.getElementById('bulkWorkerApplyMultiplier')?.checked);
    const applyStatus = Boolean(document.getElementById('bulkWorkerApplyStatus')?.checked);

    if (!applyEmpType && !applyNatType && !applyWage && !applyMult && !applyStatus) {
      alert('일괄 변경할 항목을 하나 이상 체크해 주세요.');
      return;
    }

    const newEmpType = document.getElementById('bulkWorkerEmpTypeSelect')?.value === 'daily' ? 'daily' : 'regular';
    const newNatType = document.getElementById('bulkWorkerNatTypeSelect')?.value === 'foreign' ? 'foreign' : 'domestic';
    const newWage = parseCurrencyInput(document.getElementById('bulkWorkerWageInput')?.value);
    const newMult = normalizeMultiplier(document.getElementById('bulkWorkerMultiplierInput')?.value, DEFAULT_MULTIPLIER);
    const newStatus = document.getElementById('bulkWorkerStatusSelect')?.value || 'active';

    const selectedIds = selected.map((w) => Number(w.id));
    const selectedSet = new Set(selectedIds);

    if (applyStatus && newStatus === 'active') {
      const remainingActiveOthers = getActiveWorkers().filter((w) => !selectedSet.has(Number(w.id))).length;
      if (remainingActiveOthers + selected.length > MAX_ACTIVE_WORKERS) {
        alert(
          `재직 중인 생산직 근로자는 최대 ${MAX_ACTIVE_WORKERS}명까지 유지할 수 있습니다.\n` +
          `(기존 다른 재직 ${remainingActiveOthers}명 + 선택 ${selected.length}명 = ${remainingActiveOthers + selected.length}명)`
        );
        return;
      }
    }

    const syncEntriesEnabled = Boolean(document.getElementById('bulkWorkerSyncEntriesCheckbox')?.checked) && (applyWage || applyMult);
    const syncTargets = syncEntriesEnabled
      ? getBulkWorkerEntrySyncTargets(selected, { applyWage, newWage, applyMult, newMult })
      : [];

    if (syncTargets.length > 0) {
      const ok = confirm(
        `선택한 근로자 ${selected.length}명의 정보를 일괄 수정하고, 기존 연장근로 기록 ${syncTargets.length}건도 함께 반영하시겠습니까?`
      );
      if (!ok) return;
    }

    const patch = { updated_at: new Date().toISOString() };
    if (applyEmpType) patch.employment_type = newEmpType;
    if (applyNatType) patch.nationality_type = newNatType;
    if (applyWage) patch.hourly_wage = newWage;
    if (applyMult) patch.overtime_multiplier = newMult;
    if (applyStatus) {
      patch.employment_status = newStatus;
      patch.is_active = newStatus === 'active';
    }

    const submitBtn = document.getElementById('btnSubmitBulkWorker');
    submitBtn.disabled = true;
    submitBtn.textContent = '적용 중...';

    try {
      const { data, error } = await supabaseClient
        .from('overtime_workers')
        .update(patch)
        .in('id', selectedIds)
        .eq('user_id', auth.user.id)
        .select();
      if (error) throw error;

      const updatedById = new Map((data || []).map((row) => [Number(row.id), row]));
      if (updatedById.size === 0) {
        throw new Error('본인이 등록한 근로자만 일괄 수정할 수 있습니다.');
      }

      state.workers = state.workers.map((w) => updatedById.get(Number(w.id)) || w);

      if (syncTargets.length > 0) {
        try {
          const updatedEntriesCount = await bulkUpdateEntryRates(
            syncTargets.map((item) => Number(item.id)),
            {
              wage: applyWage ? newWage : null,
              multiplier: applyMult ? newMult : null
            }
          );
          showToast(`근로자 ${updatedById.size}명 및 기존 기록 ${updatedEntriesCount}건 일괄 수정 완료`);
        } catch (bulkErr) {
          console.error('[Overtime] Bulk worker entries sync failed:', bulkErr);
          state.selectedWorkerIds.clear();
          saveLocalCache(auth.user.id);
          document.getElementById('bulkWorkerDialog').close();
          renderAll();
          alert(`근로자 정보는 일괄 수정되었으나 기존 기록 반영에 실패했습니다: ${bulkErr.message}`);
          return;
        }
      } else {
        showToast(`근로자 ${updatedById.size}명의 정보를 일괄 수정했습니다.`);
      }

      state.selectedWorkerIds.clear();
      saveLocalCache(auth.user.id);
      document.getElementById('bulkWorkerDialog').close();
      renderAll();
    } catch (err) {
      handleWorkerDbError(err, '근로자 일괄 수정 실패');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '선택 근로자 일괄 적용';
    }
  }

  // ── 외부(meals.js / attendance.js) 연동 훅 ──
  async function onAuthChanged(authState) {
    if (!authState || !authState.hasAccess || !authState.user?.id) {
      clearData();
      loadLocalSalarySettings(null);
      renderAll();
      return;
    }

    loadLocalSalarySettings(authState.user.id);

    if (state.loadedUserId !== authState.user.id) {
      clearData();
      state.loadedUserId = authState.user.id;
      await loadAllOvertimeData(authState.user.id);
    } else {
      renderAll();
    }
  }

  function onLogout() {
    clearAllUserCaches();
    clearData();
    loadLocalSalarySettings(null);
    renderAll();
  }

  function onTabActivated(tabName) {
    if (tabName === 'overtime-summary' || tabName === 'overtime-reports') {
      renderSummaryView();
    } else if (tabName === 'overtime-workers') {
      renderWorkersTab();
    }
  }

  async function savePayslipMeta(nextMeta) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !auth.user?.id) {
      throw new Error('로그인이 필요합니다.');
    }

    const nextSettings = normalizeSalarySettings(state.salarySettings);
    nextSettings.payslip_meta = normalizePayslipMeta(nextMeta);
    state.salarySettings = nextSettings;
    saveLocalSalarySettings(auth.user.id, nextSettings);

    if (supabaseClient) {
      const { error } = await supabaseClient
        .from('worker_salary_settings')
        .upsert(
          {
            user_id: auth.user.id,
            settings: nextSettings,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'user_id' }
        );
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        const code = String(error.code || '');
        if (msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205') {
          setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 급여 설정이 DB에도 동기화됩니다.');
        } else {
          throw error;
        }
      }
    }

    return nextSettings.payslip_meta;
  }

  async function saveAttendanceTypes(nextTypes) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !auth.user?.id) {
      throw new Error('로그인이 필요합니다.');
    }

    const nextSettings = normalizeSalarySettings(state.salarySettings);
    nextSettings.attendance_types = normalizeAttendanceTypes(nextTypes);
    state.salarySettings = nextSettings;
    saveLocalSalarySettings(auth.user.id, nextSettings);

    if (supabaseClient) {
      const { error } = await supabaseClient
        .from('worker_salary_settings')
        .upsert(
          {
            user_id: auth.user.id,
            settings: nextSettings,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'user_id' }
        );
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        const code = String(error.code || '');
        if (msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205') {
          setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 근태 구분 설정이 DB에도 동기화됩니다.');
        } else {
          throw error;
        }
      }
    }

    window.AttendanceApp?.onAttendanceTypesChanged?.();
    return nextSettings.attendance_types;
  }

  function updateWorkerMetaLocal(workerId, patch = {}) {
    const targetId = Number(workerId);
    if (!targetId) return;
    const idx = state.workers.findIndex((w) => Number(w.id) === targetId);
    if (idx === -1) return;
    state.workers[idx] = { ...state.workers[idx], ...patch };
    const userId = getAuth().user?.id;
    if (userId) saveLocalCache(userId);
  }

  window.OvertimeApp = {
    onAuthChanged,
    onLogout,
    onTabActivated,
    getWorkers: () => state.workers,
    getEntries: () => state.entries,
    getSalarySettings: () => state.salarySettings,
    savePayslipMeta,
    getAttendanceTypes: () => state.salarySettings.attendance_types,
    saveAttendanceTypes,
    updateWorkerMetaLocal,
    triggerOvertimePrint,
    getActiveWorkers,
    getWorkerStatus,
    getWorkerEmploymentType,
    getWorkerNationalityType,
    getWorkerHoursDivisor,
    getWorkerBaseSalary,
    getDefaultWageForWorker,
    calcOvertimeRate,
    calcAllowance,
    getEntryAllowance,
    toTenths,
    formatHours,
    formatHoursNum,
    saveDailyOvertimeForDate,
    openEditOvertimeEntryModal,
    deleteOvertimeEntry,
    openAddWorkerModal: () => openBatchAddWorkersModal(),
    openSalarySettingsModal
  };

  window.addEventListener('DOMContentLoaded', () => {
    setupSalarySettingsModal();
    setupSummaryEvents();
    setupWorkerTableSelection();
    setupBatchAddWorkersModal();
    setupWorkerModal();
    setupBulkWorkerModal();
    setupEditOvertimeEntryModal();

    const currentAuth = getAuth();
    if (currentAuth.hasAccess && currentAuth.user?.id && state.loadedUserId !== currentAuth.user.id) {
      onAuthChanged(currentAuth);
    } else {
      renderAll();
    }
  });
})();
