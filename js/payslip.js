/* ══════════════════════════════════════════════════════
   payslip.js — 근로자별 월별/기간별 급여명세서 모듈
   - 정규직(내국인/외국인): 기본급 + 해당 월 연장근로수당 + 급여설정 지급/공제 항목
   - 일용직: 지정 기간 내 '일용' 출근일수 × 일당 + 연장근로수당 + 급여설정 지급 항목
   - 근로자별 항목/금액 개별 수정, 전월 항목 불러오기, 미리보기 및 A4 명세서 출력
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const CACHE_KEY_PREFIX = 'overtime_payslips_cache_v1_';

  const ctx = () => window.WorkAppContext;
  const otApp = () => window.OvertimeApp;
  const attApp = () => window.AttendanceApp;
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
    return ctx()?.formatWon ? ctx().formatWon(amount) : `${Math.round(Number(amount) || 0).toLocaleString('ko-KR')}원`;
  }

  function formatWonNum(amount) {
    return Math.round(Number(amount) || 0).toLocaleString('ko-KR');
  }

  function parseCurrencyInput(value) {
    if (ctx()?.parseCurrencyInput) return ctx().parseCurrencyInput(value);
    const digits = String(value ?? '').replace(/[^\d]/g, '');
    if (!digits) return 0;
    const n = parseInt(digits, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  function formatCurrencyInput(value, opts = {}) {
    if (ctx()?.formatCurrencyInput) return ctx().formatCurrencyInput(value, opts);
    if (opts.allowEmpty && (value === '' || value === null || value === undefined)) return '';
    const digits = String(value ?? '').replace(/[^\d]/g, '');
    if (!digits) return opts.allowEmpty ? '' : '0';
    const n = parseInt(digits, 10);
    return Number.isFinite(n) ? Math.max(0, n).toLocaleString('ko-KR') : (opts.allowEmpty ? '' : '0');
  }

  function getLocalMonthString() {
    return ctx()?.getLocalMonthString ? ctx().getLocalMonthString() : new Date().toISOString().slice(0, 7);
  }

  function getMonthBounds(monthStr) {
    if (ctx()?.getMonthBounds) return ctx().getMonthBounds(monthStr);
    const [y, m] = String(monthStr || '').split('-').map(Number);
    const lastDay = new Date(y || 2026, m || 1, 0).getDate();
    return {
      start: `${y}-${String(m).padStart(2, '0')}-01`,
      end: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
    };
  }

  function shiftMonthString(monthStr, delta) {
    if (ctx()?.shiftMonthString) return ctx().shiftMonthString(monthStr, delta);
    const [y, m] = String(monthStr || '').split('-').map(Number);
    const dt = new Date(y, (m - 1) + delta, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  }

  function showToast(msg) {
    ctx()?.showToast?.(msg);
  }

  function setDbWarning(msg) {
    ctx()?.setDbWarning?.(msg);
  }

  const initialMonth = getLocalMonthString();
  const initialBounds = getMonthBounds(initialMonth);

  const state = {
    selectedMonth: initialMonth,
    dailyStartDate: initialBounds.start,
    dailyEndDate: initialBounds.end,
    workerTypeFilter: 'all', // 'all' | 'regular' | 'daily'
    selectedWorkerId: null,
    payslips: [],
    loadedUserId: null,
    dataLoadSeq: 0,
    dbMissingTable: false,
    editDraft: null
  };

  function getCacheKey(userId) {
    return userId ? `${CACHE_KEY_PREFIX}${userId}` : '';
  }

  function saveLocalCache(userId = getAuth().user?.id) {
    const auth = getAuth();
    if (!userId || !auth.hasAccess) return;
    try {
      localStorage.setItem(
        getCacheKey(userId),
        JSON.stringify({
          ownerId: userId,
          payslips: state.payslips
        })
      );
    } catch (_) {}
  }

  function loadLocalCache(userId) {
    const auth = getAuth();
    if (!userId || !auth.hasAccess) return false;
    try {
      const raw = localStorage.getItem(getCacheKey(userId));
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed.ownerId !== userId) return false;
      if (Array.isArray(parsed.payslips)) {
        state.payslips = parsed.payslips;
      }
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
    state.payslips = [];
    state.selectedWorkerId = null;
    state.editDraft = null;
  }

  function isMissingPayslipTableError(err) {
    const msg = String(err?.message || '').toLowerCase();
    const code = String(err?.code || '');
    return msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205';
  }

  function isMissingWorkerMetaColumnError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return (code === '42703' || code === 'PGRST204') &&
      (msg.includes('employee_code') || msg.includes('hire_date'));
  }

  async function fetchAllPayslips(userId) {
    const supabaseClient = getSupabase();
    if (!supabaseClient || !userId) return [];
    let all = [];
    let page = 0;
    const pageSize = 1000;
    let keepGoing = true;

    while (keepGoing) {
      const { data, error } = await supabaseClient
        .from('worker_payslips')
        .select('*')
        .eq('user_id', userId)
        .order('pay_month', { ascending: false })
        .order('id', { ascending: true })
        .range(page * pageSize, (page + 1) * pageSize - 1);

      if (error) throw error;
      if (Array.isArray(data) && data.length > 0) {
        all = all.concat(data);
        if (data.length < pageSize) {
          keepGoing = false;
        } else {
          page += 1;
        }
      } else {
        keepGoing = false;
      }
    }
    return all;
  }

  async function loadPayslips(expectedUserId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !expectedUserId || !auth.hasAccess) {
      clearData();
      renderAll();
      return;
    }

    const seq = ++state.dataLoadSeq;
    loadLocalCache(expectedUserId);

    try {
      const rows = await fetchAllPayslips(expectedUserId);
      if (seq !== state.dataLoadSeq || getAuth().user?.id !== expectedUserId) return;
      state.payslips = rows;
      state.dbMissingTable = false;
      saveLocalCache(expectedUserId);
    } catch (err) {
      if (seq !== state.dataLoadSeq || getAuth().user?.id !== expectedUserId) return;
      if (isMissingPayslipTableError(err)) {
        state.dbMissingTable = true;
        setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 급여명세서가 DB에 저장됩니다.');
      } else {
        console.warn('[Payslip] Load warning:', err);
      }
    }

    renderAll();
  }

  // ── 급여 설정 · 기간 계산 헬퍼 ──
  function getPayslipMeta() {
    const settings = otApp()?.getSalarySettings?.();
    const meta = settings?.payslip_meta || {};
    const dayNum = parseInt(meta.default_pay_day, 10);
    return {
      issuer_name: typeof meta.issuer_name === 'string' && meta.issuer_name.trim()
        ? meta.issuer_name.trim()
        : '한성인더스 도광호',
      footer_note: typeof meta.footer_note === 'string'
        ? meta.footer_note.trim()
        : '※ 귀하의노고에감사드립니다',
      default_pay_day: Number.isFinite(dayNum) ? Math.min(31, Math.max(1, dayNum)) : 10
    };
  }

  function getDefaultPayDate(monthStr, payDay = 10) {
    const nextMonth = shiftMonthString(monthStr, 1);
    const [y, m] = nextMonth.split('-').map(Number);
    const maxDay = new Date(y, m, 0).getDate();
    const clampedDay = Math.min(maxDay, Math.max(1, Number(payDay) || 10));
    return `${y}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }

  function formatShortKoreanPayDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
    const [y, m, d] = dateStr.split('-');
    return `${y.slice(2)}년 ${Number(m)}월 ${Number(d)}일`;
  }

  function formatKoreanMonthTitle(monthStr) {
    if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr || '';
    const [y, m] = monthStr.split('-');
    return `${y}년 ${Number(m)}월 급여 명세서`;
  }

  function getProfileSettings(empType, natType) {
    const settings = otApp()?.getSalarySettings?.() || {};
    const key = empType === 'daily'
      ? 'daily'
      : natType === 'foreign'
        ? 'regular_foreign'
        : 'regular_domestic';
    return settings[key] || {};
  }

  function matchesWorkerEntry(entry, worker) {
    if (!entry || !worker) return false;
    if (entry.worker_id !== undefined && entry.worker_id !== null && entry.worker_id !== '') {
      return Number(entry.worker_id) === Number(worker.id);
    }
    return String(entry.worker_name || '').trim() === String(worker.name || '').trim();
  }

  function calcPeriodOvertimePay(worker, startDate, endDate) {
    const ot = otApp();
    if (!ot) return 0;
    const entries = ot.getEntries?.() || [];
    return entries.reduce((sum, entry) => {
      if (!entry.work_date || entry.work_date < startDate || entry.work_date > endDate) return sum;
      if (!matchesWorkerEntry(entry, worker)) return sum;
      return sum + (Number(ot.getEntryAllowance?.(entry)) || 0);
    }, 0);
  }

  function calcDailyWorkDays(worker, startDate, endDate) {
    const attEntries = attApp()?.getEntries?.() || [];
    const uniqueDates = new Set();
    attEntries.forEach((entry) => {
      if (entry.attendance_type !== 'daily_work') return;
      if (!entry.attendance_date || entry.attendance_date < startDate || entry.attendance_date > endDate) return;
      if (!matchesWorkerEntry(entry, worker)) return;
      uniqueDates.add(entry.attendance_date);
    });
    return uniqueDates.size;
  }

  function normalizeSlipItems(items, { fallbackName = '항목' } = {}) {
    if (!Array.isArray(items)) return [];
    return items
      .filter((item) => item && typeof item === 'object')
      .map((item, idx) => ({
        id: String(item.id || `item_${idx}`),
        name: String(item.name ?? '').trim() || `${fallbackName} ${idx + 1}`,
        amount: Math.max(0, Math.round(Number(item.amount) || 0))
      }));
  }

  function getSavedPayslip(workerId, monthStr) {
    return state.payslips.find(
      (p) => Number(p.worker_id) === Number(workerId) && p.pay_month === monthStr
    ) || null;
  }

  function buildDefaultItemsForWorker(worker, periodStart, periodEnd) {
    const ot = otApp();
    const empType = ot?.getWorkerEmploymentType?.(worker) || 'regular';
    const natType = ot?.getWorkerNationalityType?.(worker) || 'domestic';
    const profile = getProfileSettings(empType, natType);
    const workerUnitBase = ot?.getWorkerBaseSalary?.(worker) || 0;
    const overtimePay = calcPeriodOvertimePay(worker, periodStart, periodEnd);

    let dailyDays = 0;
    let baseAmount = workerUnitBase;
    if (empType === 'daily') {
      dailyDays = calcDailyWorkDays(worker, periodStart, periodEnd);
      baseAmount = dailyDays * workerUnitBase;
    }

    const extraAllowances = Array.isArray(profile.extra_allowances) ? profile.extra_allowances : [];
    const earnings = [
      { id: 'base', name: '기본급', amount: baseAmount },
      { id: 'overtime', name: '연장근로수당', amount: overtimePay },
      ...extraAllowances
        .filter((item) => String(item?.name || '').trim() !== '')
        .map((item, idx) => ({
          id: String(item.id || `extra_${idx}`),
          name: String(item.name).trim(),
          amount: Math.max(0, Math.round(Number(item.amount) || 0))
        }))
    ];

    const deductions = empType === 'daily'
      ? []
      : (Array.isArray(profile.deductions) ? profile.deductions : [])
          .filter((item) => String(item?.name || '').trim() !== '')
          .map((item, idx) => ({
            id: String(item.id || `ded_${idx}`),
            name: String(item.name).trim(),
            amount: Math.max(0, Math.round(Number(item.amount) || 0))
          }));

    return {
      dailyDays,
      dailyWage: workerUnitBase,
      overtimePay,
      baseAmount,
      earnings,
      deductions
    };
  }

  function computePayslipTotals(earnings, deductions) {
    const totalEarnings = (earnings || []).reduce((s, item) => s + Math.max(0, Number(item.amount) || 0), 0);
    const totalDeductions = (deductions || []).reduce((s, item) => s + Math.max(0, Number(item.amount) || 0), 0);
    return {
      totalEarnings,
      totalDeductions,
      netPay: totalEarnings - totalDeductions
    };
  }

  function findEarningAmount(earnings, targetId, targetName) {
    const list = Array.isArray(earnings) ? earnings : [];
    const match = list.find((i) => i.id === targetId || i.name === targetName);
    return match ? Math.max(0, Number(match.amount) || 0) : 0;
  }

  function buildComputedPayslip(worker, monthStr = state.selectedMonth) {
    const ot = otApp();
    const meta = getPayslipMeta();
    const empType = ot?.getWorkerEmploymentType?.(worker) || 'regular';
    const natType = ot?.getWorkerNationalityType?.(worker) || 'domestic';
    const saved = getSavedPayslip(worker.id, monthStr);
    const monthBounds = getMonthBounds(monthStr);

    const periodStart = saved?.period_start || (empType === 'daily' ? state.dailyStartDate : monthBounds.start);
    const periodEnd = saved?.period_end || (empType === 'daily' ? state.dailyEndDate : monthBounds.end);
    const payDate = saved?.pay_date || getDefaultPayDate(monthStr, meta.default_pay_day);
    const empCode = saved?.employee_code !== undefined && saved?.employee_code !== null && saved?.employee_code !== ''
      ? String(saved.employee_code)
      : String(worker.employee_code || '');
    const hireDate = saved?.hire_date || worker.hire_date || '';

    const defaults = buildDefaultItemsForWorker(worker, periodStart, periodEnd);
    const earnings = saved
      ? normalizeSlipItems(saved.earnings, { fallbackName: '지급항목' })
      : defaults.earnings;
    const deductions = saved
      ? normalizeSlipItems(saved.deductions, { fallbackName: '공제항목' })
      : defaults.deductions;

    const totals = computePayslipTotals(earnings, deductions);
    const basePay = findEarningAmount(earnings, 'base', '기본급');
    const overtimePay = findEarningAmount(earnings, 'overtime', '연장근로수당');
    const otherPay = Math.max(0, totals.totalEarnings - basePay - overtimePay);

    return {
      workerId: Number(worker.id),
      workerName: worker.name || '',
      empType,
      natType,
      payMonth: monthStr,
      periodStart,
      periodEnd,
      payDate,
      employeeCode: empCode,
      hireDate,
      earnings,
      deductions,
      basePay,
      overtimePay,
      otherPay,
      dailyDays: defaults.dailyDays,
      dailyWage: defaults.dailyWage,
      isSaved: Boolean(saved),
      savedId: saved?.id || null,
      ...totals
    };
  }

  function getRelevantWorkersForMonth(monthStr) {
    const ot = otApp();
    if (!ot) return [];
    const allWorkers = ot.getWorkers?.() || [];
    const bounds = getMonthBounds(monthStr);
    const savedWorkerIds = new Set(
      state.payslips
        .filter((p) => p.pay_month === monthStr)
        .map((p) => Number(p.worker_id))
    );
    const otEntries = ot.getEntries?.() || [];
    const attEntries = attApp()?.getEntries?.() || [];

    return allWorkers.filter((w) => {
      if (state.workerTypeFilter !== 'all') {
        const wType = ot.getWorkerEmploymentType?.(w) || 'regular';
        if (wType !== state.workerTypeFilter) return false;
      }
      if (ot.getWorkerStatus?.(w) === 'active') return true;
      if (savedWorkerIds.has(Number(w.id))) return true;
      const hasOt = otEntries.some(
        (e) => e.work_date >= bounds.start && e.work_date <= bounds.end && matchesWorkerEntry(e, w)
      );
      if (hasOt) return true;
      return attEntries.some(
        (e) => e.attendance_date >= bounds.start && e.attendance_date <= bounds.end && matchesWorkerEntry(e, w)
      );
    });
  }

  // ── 급여명세서 양식 HTML 렌더링 (미리보기 & A4 인쇄 공용) ──
  function renderPayslipDocumentHtml(slip, meta = getPayslipMeta()) {
    const visibleEarnings = (slip.earnings || []).filter((item) => {
      const name = String(item?.name || '').trim();
      if (!name) return false;
      return item.id === 'base' || name === '기본급' || (Number(item.amount) || 0) > 0;
    });
    const visibleDeductions = (slip.deductions || []).filter((item) => {
      const name = String(item?.name || '').trim();
      return Boolean(name) && (Number(item.amount) || 0) > 0;
    });

    const rowCount = Math.max(7, visibleEarnings.length, visibleDeductions.length);
    const bodyRowsHtml = Array.from({ length: rowCount }, (_, idx) => {
      const earn = visibleEarnings[idx];
      const ded = visibleDeductions[idx];
      return `
        <tr>
          <td class="ps-col-label">${earn ? escapeHtml(earn.name) : ''}</td>
          <td class="ps-col-amount">${earn ? formatWonNum(earn.amount) : ''}</td>
          <td class="ps-col-label">${ded ? escapeHtml(ded.name) : ''}</td>
          <td class="ps-col-amount">${ded ? formatWonNum(ded.amount) : ''}</td>
        </tr>
      `;
    }).join('');

    const monthBounds = getMonthBounds(slip.payMonth);
    const showPeriodNote = slip.empType === 'daily' &&
      (slip.periodStart !== monthBounds.start || slip.periodEnd !== monthBounds.end);

    return `
      <div class="payslip-sheet">
        <div class="payslip-sheet-box">
          <div class="payslip-title-box">
            <h3 class="payslip-doc-title">${escapeHtml(formatKoreanMonthTitle(slip.payMonth))}</h3>
            ${showPeriodNote ? `<p class="payslip-period-sub">정산기간: ${escapeHtml(slip.periodStart)} ~ ${escapeHtml(slip.periodEnd)}</p>` : ''}
          </div>

          <div class="payslip-info-grid">
            <div class="payslip-info-pair">
              <span class="payslip-info-k">사원코드:</span>
              <span class="payslip-info-v">${escapeHtml(slip.employeeCode || '')}</span>
            </div>
            <div class="payslip-info-pair">
              <span class="payslip-info-k">사원명:</span>
              <span class="payslip-info-v">${escapeHtml(slip.workerName)}</span>
            </div>
            <div class="payslip-info-pair">
              <span class="payslip-info-k">입사일:</span>
              <span class="payslip-info-v">${escapeHtml(slip.hireDate || '')}</span>
            </div>
            <div class="payslip-info-pair">
              <span class="payslip-info-k">부 서:</span>
              <span class="payslip-info-v"></span>
            </div>
            <div class="payslip-info-pair">
              <span class="payslip-info-k">직 급:</span>
              <span class="payslip-info-v"></span>
            </div>
            <div class="payslip-info-pair">
              <span class="payslip-info-k">호 봉:</span>
              <span class="payslip-info-v"></span>
            </div>
          </div>

          <table class="payslip-main-table">
            <colgroup>
              <col style="width: 24%;">
              <col style="width: 26%;">
              <col style="width: 24%;">
              <col style="width: 26%;">
            </colgroup>
            <thead>
              <tr>
                <th scope="col">지 급 내 역</th>
                <th scope="col">지 급 액</th>
                <th scope="col">공 제 내 역</th>
                <th scope="col">공 제 액</th>
              </tr>
            </thead>
            <tbody>${bodyRowsHtml}</tbody>
            <tfoot>
              <tr class="payslip-row-ded-total">
                <td></td>
                <td></td>
                <th scope="row" class="ps-col-label ps-shaded">공 제 액 계</th>
                <td class="ps-col-amount">${formatWonNum(slip.totalDeductions)}</td>
              </tr>
              <tr class="payslip-row-grand-total">
                <th scope="row" class="ps-col-label ps-shaded">지 급 액 계</th>
                <td class="ps-col-amount ps-shaded">${formatWonNum(slip.totalEarnings)}</td>
                <th scope="row" class="ps-col-label ps-shaded">차 인 지 급 액</th>
                <td class="ps-col-amount ps-shaded">${formatWonNum(slip.netPay)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div class="payslip-footer-bar">
          <span>${escapeHtml(meta.footer_note || '')}</span>
          <span>지급일 : ${escapeHtml(formatShortKoreanPayDate(slip.payDate))}</span>
        </div>

        <div class="payslip-sign-block">
          <div class="payslip-sign-line">${escapeHtml(meta.issuer_name || '한성인더스 도광호')}</div>
          <div class="payslip-sign-line">${escapeHtml(slip.workerName)}</div>
        </div>
      </div>
    `;
  }

  // ── 화면 렌더링 ──
  function renderControls() {
    const monthInput = document.getElementById('payslipMonthInput');
    const dailyStart = document.getElementById('payslipDailyStartDate');
    const dailyEnd = document.getElementById('payslipDailyEndDate');
    const metaIssuer = document.getElementById('payslipMetaIssuerInput');
    const metaPayDay = document.getElementById('payslipMetaPayDayInput');
    const metaFooter = document.getElementById('payslipMetaFooterInput');

    if (monthInput) monthInput.value = state.selectedMonth;
    if (dailyStart) dailyStart.value = state.dailyStartDate;
    if (dailyEnd) dailyEnd.value = state.dailyEndDate;

    const meta = getPayslipMeta();
    if (metaIssuer && document.activeElement !== metaIssuer) metaIssuer.value = meta.issuer_name;
    if (metaPayDay && document.activeElement !== metaPayDay) metaPayDay.value = String(meta.default_pay_day);
    if (metaFooter && document.activeElement !== metaFooter) metaFooter.value = meta.footer_note;

    document.querySelectorAll('[data-payslip-type-filter]').forEach((btn) => {
      const active = btn.dataset.payslipTypeFilter === state.workerTypeFilter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function renderSummaryTable() {
    const workers = getRelevantWorkersForMonth(state.selectedMonth);
    const slips = workers.map((w) => buildComputedPayslip(w, state.selectedMonth));

    const periodPill = document.getElementById('payslipPeriodPill');
    const emptyEl = document.getElementById('payslipEmpty');
    const tableWrap = document.getElementById('payslipTableWrap');
    const tbody = document.getElementById('payslipSummaryBody');
    const tfoot = document.getElementById('payslipSummaryFoot');
    const btnPrintAll = document.getElementById('payslipBtnPrintAll');

    if (periodPill) {
      const [y, m] = state.selectedMonth.split('-');
      periodPill.textContent = `${y}년 ${Number(m)}월 · ${slips.length}명`;
    }
    if (btnPrintAll) btnPrintAll.disabled = slips.length === 0;

    if (slips.length === 0) {
      if (emptyEl) emptyEl.hidden = false;
      if (tableWrap) tableWrap.hidden = true;
      state.selectedWorkerId = null;
      renderPreview([]);
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    if (tableWrap) tableWrap.hidden = false;

    if (!state.selectedWorkerId || !slips.some((s) => s.workerId === Number(state.selectedWorkerId))) {
      state.selectedWorkerId = slips[0].workerId;
    }

    let sumBase = 0;
    let sumOt = 0;
    let sumOther = 0;
    let sumEarn = 0;
    let sumDed = 0;
    let sumNet = 0;

    if (tbody) {
      tbody.innerHTML = slips
        .map((slip) => {
          sumBase += slip.basePay;
          sumOt += slip.overtimePay;
          sumOther += slip.otherPay;
          sumEarn += slip.totalEarnings;
          sumDed += slip.totalDeductions;
          sumNet += slip.netPay;

          const isSelected = Number(state.selectedWorkerId) === slip.workerId;
          const empBadge = slip.empType === 'daily'
            ? '<span class="ot-emp-badge is-daily">일용직</span>'
            : '<span class="ot-emp-badge is-regular">정규직</span>';
          const natBadge = `<span class="ot-nat-tag">${slip.natType === 'foreign' ? '외국인' : '내국인'}</span>`;
          const statusHtml = slip.isSaved
            ? '<span class="ot-status-badge is-active">저장됨</span>'
            : '<span class="ot-status-badge is-retired">자동계산</span>';
          const dailySub = slip.empType === 'daily'
            ? `<span class="ot-rate-sub">${slip.dailyDays}일 출근 (${slip.periodStart.slice(5)}~${slip.periodEnd.slice(5)})</span>`
            : '';

          return `
            <tr class="payslip-summary-row${isSelected ? ' is-selected' : ''}" data-payslip-row="${slip.workerId}">
              <td>${slip.employeeCode ? escapeHtml(slip.employeeCode) : '-'}</td>
              <th scope="row">
                <div class="ot-worker-name-cell">
                  <span>${escapeHtml(slip.workerName)}</span>
                  <span class="ot-worker-type-tags">${empBadge}${natBadge}</span>
                </div>
                ${dailySub}
              </th>
              <td class="num-col">${formatWon(slip.basePay)}</td>
              <td class="num-col">${formatWon(slip.overtimePay)}</td>
              <td class="num-col">${formatWon(slip.otherPay)}</td>
              <td class="num-col total-cell">${formatWon(slip.totalEarnings)}</td>
              <td class="num-col">${formatWon(slip.totalDeductions)}</td>
              <td class="num-col total-cell">${formatWon(slip.netPay)}</td>
              <td>${statusHtml}</td>
              <td class="action-col no-print">
                <button type="button" class="btn btn-secondary btn-xs" data-payslip-edit="${slip.workerId}">수정</button>
                <button type="button" class="btn btn-ghost btn-xs" data-payslip-preview="${slip.workerId}">보기</button>
                <button type="button" class="btn btn-primary btn-xs" data-payslip-print="${slip.workerId}">인쇄</button>
              </td>
            </tr>
          `;
        })
        .join('');

      tbody.querySelectorAll('[data-payslip-row]').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          state.selectedWorkerId = Number(row.dataset.payslipRow);
          renderSummaryTable();
        });
      });
      tbody.querySelectorAll('[data-payslip-edit]').forEach((btn) => {
        btn.addEventListener('click', () => openEditModal(Number(btn.dataset.payslipEdit)));
      });
      tbody.querySelectorAll('[data-payslip-preview]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.selectedWorkerId = Number(btn.dataset.payslipPreview);
          renderSummaryTable();
          document.getElementById('payslipPreviewCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      });
      tbody.querySelectorAll('[data-payslip-print]').forEach((btn) => {
        btn.addEventListener('click', () => printWorkersPayslips([Number(btn.dataset.payslipPrint)]));
      });
    }

    if (tfoot) {
      tfoot.innerHTML = `
        <tr>
          <th scope="row" colspan="2">합계 (${slips.length}명)</th>
          <td class="num-col">${formatWon(sumBase)}</td>
          <td class="num-col">${formatWon(sumOt)}</td>
          <td class="num-col">${formatWon(sumOther)}</td>
          <td class="num-col total-cell">${formatWon(sumEarn)}</td>
          <td class="num-col">${formatWon(sumDed)}</td>
          <td class="num-col total-cell">${formatWon(sumNet)}</td>
          <td colspan="2"></td>
        </tr>
      `;
    }

    renderPreview(slips);
  }

  function renderPreview(slips) {
    const card = document.getElementById('payslipPreviewCard');
    const heading = document.getElementById('payslipPreviewHeading');
    const mount = document.getElementById('payslipPreviewMount');
    if (!card || !mount) return;

    const selected = slips.find((s) => s.workerId === Number(state.selectedWorkerId));
    if (!selected) {
      card.hidden = true;
      mount.innerHTML = '';
      return;
    }

    card.hidden = false;
    if (heading) {
      heading.textContent = `급여명세서 미리보기 — ${selected.workerName}`;
    }
    mount.innerHTML = renderPayslipDocumentHtml(selected, getPayslipMeta());
  }

  function renderAll() {
    if (!getAuth().hasAccess) {
      const section = document.getElementById('reportsPayslipSection');
      if (section && !section.hidden) {
        const emptyEl = document.getElementById('payslipEmpty');
        const wrap = document.getElementById('payslipTableWrap');
        const preview = document.getElementById('payslipPreviewCard');
        if (emptyEl) emptyEl.hidden = false;
        if (wrap) wrap.hidden = true;
        if (preview) preview.hidden = true;
      }
      return;
    }
    renderControls();
    renderSummaryTable();
  }

  // ── 근로자별 급여명세서 수정 모달 ──
  function syncEditDraftItemsFromDom() {
    if (!state.editDraft) return;
    const readList = (containerId, fallbackName) => {
      const container = document.getElementById(containerId);
      if (!container) return [];
      return Array.from(container.querySelectorAll('.sal-item-row')).map((row, idx) => ({
        id: row.dataset.payslipItemId || `item_${idx}`,
        name: String(row.querySelector('[data-payslip-item-name]')?.value ?? ''),
        amount: parseCurrencyInput(row.querySelector('[data-payslip-item-amount]')?.value),
        fallbackName
      })).map(({ id, name, amount }) => ({ id, name, amount }));
    };

    state.editDraft.earnings = readList('payslipEditEarningsList', '지급항목');
    state.editDraft.deductions = readList('payslipEditDeductionsList', '공제항목');
    state.editDraft.employeeCode = document.getElementById('payslipEditEmpCode')?.value.trim() || '';
    state.editDraft.hireDate = document.getElementById('payslipEditHireDate')?.value || '';
    state.editDraft.payDate = document.getElementById('payslipEditPayDate')?.value || '';
    if (state.editDraft.empType === 'daily') {
      state.editDraft.periodStart = document.getElementById('payslipEditPeriodStart')?.value || state.dailyStartDate;
      state.editDraft.periodEnd = document.getElementById('payslipEditPeriodEnd')?.value || state.dailyEndDate;
    }
  }

  function renderEditModalDynamicRows(containerId, items, kind) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) {
      const msg = kind === 'earning'
        ? '지급 항목이 없습니다. 상단 "+ 지급 항목 추가"를 눌러 추가하세요.'
        : '공제 항목이 없습니다. 필요 시 상단 "+ 공제 항목 추가"를 눌러 추가하세요.';
      container.innerHTML = `<p class="sal-dynamic-empty">${msg}</p>`;
      return;
    }

    const namePlaceholder = kind === 'earning' ? '지급 항목명 (예: 기본급)' : '공제 항목명 (예: 건강보험)';
    container.innerHTML = list
      .map((item, idx) => `
        <div class="sal-item-row" data-payslip-item-id="${escapeHtml(item.id || `${kind}_${idx}`)}" data-payslip-item-kind="${kind}">
          <input
            type="text"
            class="form-control"
            data-payslip-item-name
            value="${escapeHtml(item.name || '')}"
            placeholder="${namePlaceholder}"
            maxlength="30"
            aria-label="${kind === 'earning' ? '지급 항목명' : '공제 항목명'}"
          >
          <input
            type="text"
            class="form-control"
            inputmode="numeric"
            autocomplete="off"
            data-currency-input
            data-payslip-item-amount
            value="${formatCurrencyInput(item.amount || 0)}"
            placeholder="0"
            aria-label="${kind === 'earning' ? '지급 금액' : '공제 금액'}"
          >
          <button type="button" class="btn btn-danger btn-xs" data-payslip-item-remove="${idx}">삭제</button>
        </div>
      `)
      .join('');
  }

  function updateEditModalTotals() {
    if (!state.editDraft) return;
    const { totalEarnings, totalDeductions, netPay } = computePayslipTotals(
      state.editDraft.earnings,
      state.editDraft.deductions
    );
    const totalsEl = document.getElementById('payslipEditTotals');
    if (totalsEl) {
      totalsEl.innerHTML = `
        <div class="sal-summary-item">
          <span class="kpi-label">지급액계</span>
          <strong>${formatWon(totalEarnings)}</strong>
        </div>
        <div class="sal-summary-item">
          <span class="kpi-label">공제액계</span>
          <strong class="is-deduct">-${formatWon(totalDeductions)}</strong>
        </div>
        <div class="sal-summary-item is-highlight">
          <span class="kpi-label">차인지급액</span>
          <strong>${formatWon(netPay)}</strong>
        </div>
      `;
    }
  }

  function updateEditDailyPeriodHint() {
    const hintEl = document.getElementById('payslipEditDailyHint');
    if (!hintEl || !state.editDraft || state.editDraft.empType !== 'daily') return;
    const ot = otApp();
    const worker = (ot?.getWorkers?.() || []).find((w) => Number(w.id) === Number(state.editDraft.workerId));
    if (!worker) return;
    const pStart = document.getElementById('payslipEditPeriodStart')?.value || state.editDraft.periodStart;
    const pEnd = document.getElementById('payslipEditPeriodEnd')?.value || state.editDraft.periodEnd;
    const days = calcDailyWorkDays(worker, pStart, pEnd);
    const dailyWage = ot?.getWorkerBaseSalary?.(worker) || 0;
    const otPay = calcPeriodOvertimePay(worker, pStart, pEnd);
    hintEl.textContent = `기간 내 일용 출근 ${days}일 × 일당 ${formatWon(dailyWage)} = ${formatWon(days * dailyWage)} · 연장근로수당 ${formatWon(otPay)}`;
  }

  function recalcDailyItemsInModal() {
    if (!state.editDraft) return;
    syncEditDraftItemsFromDom();
    const ot = otApp();
    const worker = (ot?.getWorkers?.() || []).find((w) => Number(w.id) === Number(state.editDraft.workerId));
    if (!worker) return;

    let pStart = document.getElementById('payslipEditPeriodStart')?.value || state.editDraft.periodStart;
    let pEnd = document.getElementById('payslipEditPeriodEnd')?.value || state.editDraft.periodEnd;
    if (pStart > pEnd) {
      pEnd = pStart;
      const endInput = document.getElementById('payslipEditPeriodEnd');
      if (endInput) endInput.value = pEnd;
    }
    state.editDraft.periodStart = pStart;
    state.editDraft.periodEnd = pEnd;

    const days = calcDailyWorkDays(worker, pStart, pEnd);
    const dailyWage = ot?.getWorkerBaseSalary?.(worker) || 0;
    const baseAmt = days * dailyWage;
    const otAmt = calcPeriodOvertimePay(worker, pStart, pEnd);

    const upsertItem = (id, name, amount, insertIdx) => {
      const idx = state.editDraft.earnings.findIndex((i) => i.id === id || i.name === name);
      if (idx !== -1) {
        state.editDraft.earnings[idx] = { ...state.editDraft.earnings[idx], amount };
      } else {
        state.editDraft.earnings.splice(Math.min(insertIdx, state.editDraft.earnings.length), 0, { id, name, amount });
      }
    };

    upsertItem('base', '기본급', baseAmt, 0);
    upsertItem('overtime', '연장근로수당', otAmt, 1);

    renderEditModalDynamicRows('payslipEditEarningsList', state.editDraft.earnings, 'earning');
    updateEditDailyPeriodHint();
    updateEditModalTotals();
    showToast(`일용 출근 ${days}일 (${formatWon(baseAmt)}) 및 연장수당 (${formatWon(otAmt)})을 반영했습니다.`);
  }

  function openEditModal(workerId) {
    if (!getAuth().hasAccess) return;
    const ot = otApp();
    const worker = (ot?.getWorkers?.() || []).find((w) => Number(w.id) === Number(workerId));
    if (!worker) return;

    const slip = buildComputedPayslip(worker, state.selectedMonth);
    state.editDraft = {
      workerId: slip.workerId,
      workerName: slip.workerName,
      empType: slip.empType,
      natType: slip.natType,
      payMonth: slip.payMonth,
      periodStart: slip.periodStart,
      periodEnd: slip.periodEnd,
      payDate: slip.payDate,
      employeeCode: slip.employeeCode,
      hireDate: slip.hireDate,
      earnings: slip.earnings.map((i) => ({ ...i })),
      deductions: slip.deductions.map((i) => ({ ...i }))
    };

    document.getElementById('payslipEditWorkerId').value = String(slip.workerId);
    document.getElementById('payslipEditMonth').value = slip.payMonth;
    const [y, m] = slip.payMonth.split('-');
    const typeLabel = slip.empType === 'daily' ? '일용직' : '정규직';
    const natLabel = slip.natType === 'foreign' ? '외국인' : '내국인';
    document.getElementById('payslipEditWorkerBanner').innerHTML =
      `대상 근로자: <strong>${escapeHtml(slip.workerName)}</strong> (${typeLabel} · ${natLabel}) · 귀속 <strong>${y}년 ${Number(m)}월</strong>`;

    const dailyWrap = document.getElementById('payslipEditDailyPeriodWrap');
    if (dailyWrap) dailyWrap.hidden = slip.empType !== 'daily';
    const pStartInput = document.getElementById('payslipEditPeriodStart');
    const pEndInput = document.getElementById('payslipEditPeriodEnd');
    if (pStartInput) pStartInput.value = slip.periodStart;
    if (pEndInput) pEndInput.value = slip.periodEnd;
    updateEditDailyPeriodHint();

    document.getElementById('payslipEditEmpCode').value = slip.employeeCode || '';
    document.getElementById('payslipEditHireDate').value = slip.hireDate || '';
    document.getElementById('payslipEditPayDate').value = slip.payDate || getDefaultPayDate(slip.payMonth, getPayslipMeta().default_pay_day);

    renderEditModalDynamicRows('payslipEditEarningsList', state.editDraft.earnings, 'earning');
    renderEditModalDynamicRows('payslipEditDeductionsList', state.editDraft.deductions, 'deduction');
    updateEditModalTotals();

    const dialog = document.getElementById('payslipEditDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  async function upsertPayslipRow(record) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !auth.user?.id) throw new Error('로그인이 필요합니다.');

    const payload = {
      user_id: auth.user.id,
      worker_id: Number(record.worker_id),
      pay_month: record.pay_month,
      period_start: record.period_start || null,
      period_end: record.period_end || null,
      pay_date: record.pay_date || null,
      employee_code: String(record.employee_code || '').trim(),
      hire_date: record.hire_date || null,
      earnings: record.earnings || [],
      deductions: record.deductions || [],
      memo: record.memo || '',
      updated_at: new Date().toISOString()
    };

    let savedRow = { ...payload };
    if (supabaseClient && !state.dbMissingTable) {
      const { data, error } = await supabaseClient
        .from('worker_payslips')
        .upsert(payload, { onConflict: 'user_id,worker_id,pay_month' })
        .select();
      if (error) {
        if (isMissingPayslipTableError(error)) {
          state.dbMissingTable = true;
          setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행하면 급여명세서가 DB에 저장됩니다.');
        } else {
          throw error;
        }
      } else if (Array.isArray(data) && data[0]) {
        savedRow = data[0];
      }
    }

    const idx = state.payslips.findIndex(
      (p) => Number(p.worker_id) === Number(savedRow.worker_id) && p.pay_month === savedRow.pay_month
    );
    if (idx !== -1) {
      state.payslips[idx] = savedRow;
    } else {
      state.payslips.push(savedRow);
    }
    saveLocalCache(auth.user.id);
    return savedRow;
  }

  async function syncWorkerEmployeeMeta(workerId, employeeCode, hireDate) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!auth.hasAccess || !auth.user?.id) return;

    const cleanCode = String(employeeCode || '').trim();
    const cleanHireDate = hireDate || null;
    otApp()?.updateWorkerMetaLocal?.(workerId, {
      employee_code: cleanCode,
      hire_date: cleanHireDate
    });

    if (!supabaseClient) return;
    const { error } = await supabaseClient
      .from('overtime_workers')
      .update({
        employee_code: cleanCode,
        hire_date: cleanHireDate,
        updated_at: new Date().toISOString()
      })
      .eq('id', Number(workerId))
      .eq('user_id', auth.user.id);

    if (error && !isMissingWorkerMetaColumnError(error)) {
      console.warn('[Payslip] Sync worker meta warning:', error);
    }
  }

  async function saveEditModal({ andPrint = false } = {}) {
    if (!state.editDraft) return;
    syncEditDraftItemsFromDom();

    const draft = state.editDraft;
    const cleanItems = (list, fallback) => list
      .map((item, idx) => ({
        id: String(item.id || `item_${idx}`),
        name: String(item.name || '').trim(),
        amount: Math.max(0, Math.round(Number(item.amount) || 0))
      }))
      .filter((item) => item.name !== '' || item.amount > 0)
      .map((item, idx) => ({ ...item, name: item.name || `${fallback} ${idx + 1}` }));

    const earnings = cleanItems(draft.earnings, '지급항목');
    const deductions = cleanItems(draft.deductions, '공제항목');
    const btnSave = document.getElementById('payslipBtnSave');
    const btnSaveAndPrint = document.getElementById('payslipBtnSaveAndPrint');

    if (btnSave) {
      btnSave.disabled = true;
      btnSave.textContent = '저장 중...';
    }
    if (btnSaveAndPrint) btnSaveAndPrint.disabled = true;

    try {
      await upsertPayslipRow({
        worker_id: draft.workerId,
        pay_month: draft.payMonth,
        period_start: draft.periodStart,
        period_end: draft.periodEnd,
        pay_date: draft.payDate,
        employee_code: draft.employeeCode,
        hire_date: draft.hireDate,
        earnings,
        deductions,
        memo: ''
      });
      await syncWorkerEmployeeMeta(draft.workerId, draft.employeeCode, draft.hireDate);

      state.selectedWorkerId = Number(draft.workerId);
      if (draft.empType === 'daily') {
        state.dailyStartDate = draft.periodStart;
        state.dailyEndDate = draft.periodEnd;
      }

      document.getElementById('payslipEditDialog')?.close();
      renderAll();
      showToast(`'${draft.workerName}' 급여명세서를 저장했습니다.`);

      if (andPrint) {
        printWorkersPayslips([draft.workerId]);
      }
    } catch (err) {
      console.error('[Payslip] Save failed:', err);
      alert('급여명세서 저장 실패: ' + err.message);
    } finally {
      if (btnSave) {
        btnSave.disabled = false;
        btnSave.textContent = '저장';
      }
      if (btnSaveAndPrint) btnSaveAndPrint.disabled = false;
    }
  }

  async function copyFromPreviousMonth() {
    if (!getAuth().hasAccess) return;
    const prevMonth = shiftMonthString(state.selectedMonth, -1);
    const prevRows = state.payslips.filter((p) => p.pay_month === prevMonth);
    if (prevRows.length === 0) {
      showToast(`${prevMonth}에 저장된 급여명세서가 없습니다.`);
      return;
    }

    const prevByWorkerId = new Map(prevRows.map((r) => [Number(r.worker_id), r]));
    const workers = getRelevantWorkersForMonth(state.selectedMonth).filter((w) => prevByWorkerId.has(Number(w.id)));
    if (workers.length === 0) {
      showToast(`${prevMonth}에서 불러올 일치 근로자가 없습니다.`);
      return;
    }

    const existingCurrent = workers.filter((w) => getSavedPayslip(w.id, state.selectedMonth));
    let includeSaved = true;
    if (existingCurrent.length > 0 && existingCurrent.length < workers.length) {
      includeSaved = confirm(
        `${state.selectedMonth}에 이미 저장된 근로자 ${existingCurrent.length}명이 있습니다.\n확인: 전체 덮어쓰기 / 취소: 미저장 근로자만 불러오기`
      );
    } else if (existingCurrent.length === workers.length) {
      const ok = confirm(
        `${prevMonth}의 지급·공제 항목을 ${state.selectedMonth}의 ${workers.length}명에게 덮어쓰시겠습니까?\n(기본급과 연장근로수당은 ${state.selectedMonth} 기준으로 자동 계산됩니다.)`
      );
      if (!ok) return;
    }

    const meta = getPayslipMeta();
    const defaultPayDate = getDefaultPayDate(state.selectedMonth, meta.default_pay_day);
    const monthBounds = getMonthBounds(state.selectedMonth);
    const ot = otApp();
    let copiedCount = 0;

    try {
      for (const worker of workers) {
        if (!includeSaved && getSavedPayslip(worker.id, state.selectedMonth)) continue;
        const prevSlip = prevByWorkerId.get(Number(worker.id));
        const empType = ot?.getWorkerEmploymentType?.(worker) || 'regular';
        const pStart = empType === 'daily' ? state.dailyStartDate : monthBounds.start;
        const pEnd = empType === 'daily' ? state.dailyEndDate : monthBounds.end;
        const defaults = buildDefaultItemsForWorker(worker, pStart, pEnd);

        const prevExtra = normalizeSlipItems(prevSlip.earnings).filter(
          (item) => item.id !== 'base' && item.id !== 'overtime' && item.name !== '기본급' && item.name !== '연장근로수당'
        );
        const prevDed = normalizeSlipItems(prevSlip.deductions);

        const earnings = [
          { id: 'base', name: '기본급', amount: defaults.baseAmount },
          { id: 'overtime', name: '연장근로수당', amount: defaults.overtimePay },
          ...prevExtra
        ];

        await upsertPayslipRow({
          worker_id: worker.id,
          pay_month: state.selectedMonth,
          period_start: pStart,
          period_end: pEnd,
          pay_date: defaultPayDate,
          employee_code: prevSlip.employee_code || worker.employee_code || '',
          hire_date: prevSlip.hire_date || worker.hire_date || '',
          earnings,
          deductions: prevDed,
          memo: ''
        });
        copiedCount += 1;
      }
      renderAll();
      showToast(`${prevMonth} 기준으로 ${copiedCount}명의 급여 항목을 불러왔습니다.`);
    } catch (err) {
      console.error('[Payslip] Copy previous month failed:', err);
      alert('전월 항목 불러오기 실패: ' + err.message);
    }
  }

  function printWorkersPayslips(targetWorkerIds = null) {
    const ot = otApp();
    if (!ot?.triggerOvertimePrint) return;
    const workers = getRelevantWorkersForMonth(state.selectedMonth);
    const filterSet = Array.isArray(targetWorkerIds) ? new Set(targetWorkerIds.map(Number)) : null;
    const targetWorkers = filterSet
      ? workers.filter((w) => filterSet.has(Number(w.id)))
      : workers;

    if (targetWorkers.length === 0) {
      showToast('출력할 급여명세서가 없습니다.');
      return;
    }

    const meta = getPayslipMeta();
    const pagesHtml = targetWorkers
      .map((worker) => {
        const slip = buildComputedPayslip(worker, state.selectedMonth);
        return `<div class="payslip-print-page">${renderPayslipDocumentHtml(slip, meta)}</div>`;
      })
      .join('');

    ot.triggerOvertimePrint('overtime-payslip', `<div class="payslip-print-doc">${pagesHtml}</div>`);
  }

  // ── 이벤트 바인딩 ──
  function setupPayslipEvents() {
    const moveMonth = (nextMonth) => {
      if (!nextMonth || !/^\d{4}-\d{2}$/.test(nextMonth)) return;
      state.selectedMonth = nextMonth;
      const bounds = getMonthBounds(nextMonth);
      state.dailyStartDate = bounds.start;
      state.dailyEndDate = bounds.end;
      renderAll();
    };

    document.getElementById('payslipBtnPrevMonth')?.addEventListener('click', () => {
      moveMonth(shiftMonthString(state.selectedMonth, -1));
    });
    document.getElementById('payslipBtnNextMonth')?.addEventListener('click', () => {
      moveMonth(shiftMonthString(state.selectedMonth, 1));
    });
    document.getElementById('payslipBtnThisMonth')?.addEventListener('click', () => {
      moveMonth(getLocalMonthString());
    });
    document.getElementById('payslipMonthInput')?.addEventListener('change', (e) => {
      if (e.target.value) moveMonth(e.target.value);
    });

    const onDailyPeriodChange = () => {
      let s = document.getElementById('payslipDailyStartDate')?.value || state.dailyStartDate;
      let end = document.getElementById('payslipDailyEndDate')?.value || state.dailyEndDate;
      if (s > end) end = s;
      state.dailyStartDate = s;
      state.dailyEndDate = end;
      renderAll();
    };

    document.getElementById('payslipDailyStartDate')?.addEventListener('change', onDailyPeriodChange);
    document.getElementById('payslipDailyEndDate')?.addEventListener('change', onDailyPeriodChange);
    document.getElementById('payslipBtnResetDailyPeriod')?.addEventListener('click', () => {
      const bounds = getMonthBounds(state.selectedMonth);
      state.dailyStartDate = bounds.start;
      state.dailyEndDate = bounds.end;
      renderAll();
    });

    document.getElementById('payslipBtnSaveMeta')?.addEventListener('click', async () => {
      try {
        const issuer = document.getElementById('payslipMetaIssuerInput')?.value || '';
        const payDay = document.getElementById('payslipMetaPayDayInput')?.value || 10;
        const footer = document.getElementById('payslipMetaFooterInput')?.value || '';
        await otApp()?.savePayslipMeta?.({
          issuer_name: issuer,
          default_pay_day: payDay,
          footer_note: footer
        });
        renderAll();
        showToast('명세서 공통 발행 정보를 저장했습니다.');
      } catch (err) {
        alert('공통 발행 정보 저장 실패: ' + err.message);
      }
    });

    document.querySelectorAll('[data-payslip-type-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.workerTypeFilter = btn.dataset.payslipTypeFilter || 'all';
        renderAll();
      });
    });

    document.getElementById('payslipBtnCopyPrevMonth')?.addEventListener('click', copyFromPreviousMonth);
    document.getElementById('payslipBtnPrintAll')?.addEventListener('click', () => printWorkersPayslips(null));
    document.getElementById('payslipBtnEditSelected')?.addEventListener('click', () => {
      if (state.selectedWorkerId) openEditModal(state.selectedWorkerId);
    });
    document.getElementById('payslipBtnPrintSelected')?.addEventListener('click', () => {
      if (state.selectedWorkerId) printWorkersPayslips([state.selectedWorkerId]);
    });

    // 수정 모달 이벤트
    const addModalItem = (kind) => {
      if (!state.editDraft) return;
      syncEditDraftItemsFromDom();
      const key = kind === 'earning' ? 'earnings' : 'deductions';
      state.editDraft[key].push({
        id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        amount: 0
      });
      const containerId = kind === 'earning' ? 'payslipEditEarningsList' : 'payslipEditDeductionsList';
      renderEditModalDynamicRows(containerId, state.editDraft[key], kind);
      updateEditModalTotals();
      const inputs = document.querySelectorAll(`#${containerId} [data-payslip-item-name]`);
      const last = inputs[inputs.length - 1];
      if (last) last.focus();
    };

    document.getElementById('payslipBtnAddEarning')?.addEventListener('click', () => addModalItem('earning'));
    document.getElementById('payslipBtnAddDeduction')?.addEventListener('click', () => addModalItem('deduction'));

    const bindModalList = (containerId, kind) => {
      const container = document.getElementById(containerId);
      if (!container) return;
      container.addEventListener('input', () => {
        syncEditDraftItemsFromDom();
        updateEditModalTotals();
      });
      container.addEventListener('click', (e) => {
        const removeBtn = e.target.closest('[data-payslip-item-remove]');
        if (!removeBtn || !state.editDraft) return;
        const removeIdx = Number(removeBtn.dataset.payslipItemRemove);
        syncEditDraftItemsFromDom();
        const key = kind === 'earning' ? 'earnings' : 'deductions';
        state.editDraft[key].splice(removeIdx, 1);
        renderEditModalDynamicRows(containerId, state.editDraft[key], kind);
        updateEditModalTotals();
      });
    };

    bindModalList('payslipEditEarningsList', 'earning');
    bindModalList('payslipEditDeductionsList', 'deduction');

    document.getElementById('payslipBtnRecalcDaily')?.addEventListener('click', recalcDailyItemsInModal);
    document.getElementById('payslipEditPeriodStart')?.addEventListener('change', recalcDailyItemsInModal);
    document.getElementById('payslipEditPeriodEnd')?.addEventListener('change', recalcDailyItemsInModal);

    document.getElementById('payslipBtnRecalcOvertime')?.addEventListener('click', () => {
      if (!state.editDraft) return;
      syncEditDraftItemsFromDom();
      const worker = (otApp()?.getWorkers?.() || []).find((w) => Number(w.id) === Number(state.editDraft.workerId));
      if (!worker) return;
      const otPay = calcPeriodOvertimePay(worker, state.editDraft.periodStart, state.editDraft.periodEnd);
      const idx = state.editDraft.earnings.findIndex((i) => i.id === 'overtime' || i.name === '연장근로수당');
      if (idx !== -1) {
        state.editDraft.earnings[idx] = { ...state.editDraft.earnings[idx], amount: otPay };
      } else {
        state.editDraft.earnings.splice(Math.min(1, state.editDraft.earnings.length), 0, {
          id: 'overtime',
          name: '연장근로수당',
          amount: otPay
        });
      }
      renderEditModalDynamicRows('payslipEditEarningsList', state.editDraft.earnings, 'earning');
      updateEditModalTotals();
      showToast(`연장근로수당(${formatWon(otPay)})을 다시 계산했습니다.`);
    });

    document.getElementById('payslipBtnResetToDefaults')?.addEventListener('click', () => {
      if (!state.editDraft) return;
      syncEditDraftItemsFromDom();
      const worker = (otApp()?.getWorkers?.() || []).find((w) => Number(w.id) === Number(state.editDraft.workerId));
      if (!worker) return;
      const defaults = buildDefaultItemsForWorker(worker, state.editDraft.periodStart, state.editDraft.periodEnd);
      state.editDraft.earnings = defaults.earnings;
      state.editDraft.deductions = defaults.deductions;
      renderEditModalDynamicRows('payslipEditEarningsList', state.editDraft.earnings, 'earning');
      renderEditModalDynamicRows('payslipEditDeductionsList', state.editDraft.deductions, 'deduction');
      updateEditModalTotals();
      showToast('현재 급여 설정 기본값과 출근·연장 기록을 적용했습니다.');
    });

    document.getElementById('payslipEditForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      saveEditModal({ andPrint: false });
    });

    document.getElementById('payslipBtnSaveAndPrint')?.addEventListener('click', () => {
      const form = document.getElementById('payslipEditForm');
      if (form && !form.reportValidity()) return;
      saveEditModal({ andPrint: true });
    });
  }

  // ── 외부 연동 훅 ──
  async function onAuthChanged(authState) {
    if (!authState || !authState.hasAccess || !authState.user?.id) {
      clearData();
      renderAll();
      return;
    }

    if (state.loadedUserId !== authState.user.id) {
      clearData();
      state.loadedUserId = authState.user.id;
      await loadPayslips(authState.user.id);
    } else {
      renderAll();
    }
  }

  function onLogout() {
    clearAllUserCaches();
    clearData();
    renderAll();
  }

  function onTabActivated() {
    renderAll();
  }

  function onDataChanged() {
    const section = document.getElementById('reportsPayslipSection');
    if (section && !section.hidden) {
      renderAll();
    }
  }

  window.PayslipApp = {
    onAuthChanged,
    onLogout,
    onTabActivated,
    onDataChanged,
    buildComputedPayslip,
    renderPayslipDocumentHtml
  };

  window.addEventListener('DOMContentLoaded', () => {
    setupPayslipEvents();
    const currentAuth = getAuth();
    if (currentAuth.hasAccess && currentAuth.user?.id && state.loadedUserId !== currentAuth.user.id) {
      onAuthChanged(currentAuth);
    } else {
      renderAll();
    }
  });
})();
