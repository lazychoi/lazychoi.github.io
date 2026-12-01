/* ══════════════════════════════════════════════════════
   sales-core.js — 매입매출관리 공통 코어, DB 연동, 거래처(정상/휴업/폐업)·계좌 관리
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const CACHE_KEY_PREFIX = 'sales_app_cache_v1_';

  const PARTNER_TYPES = {
    both: { label: '매출·매입' },
    customer: { label: '매출처' },
    supplier: { label: '매입처' }
  };

  const PARTNER_STATUS = {
    active: { label: '정상', cls: 'is-status-active' },
    suspended: { label: '휴업', cls: 'is-status-suspended' },
    closed: { label: '폐업', cls: 'is-status-closed' }
  };

  const ITEM_CATEGORIES = {
    raw: { label: '원자재', cls: 'is-cat-raw' },
    sub: { label: '부자재', cls: 'is-cat-sub' },
    finished: { label: '완제품', cls: 'is-cat-finished' },
    goods: { label: '상품', cls: 'is-cat-goods' }
  };

  const TAX_TYPES = {
    taxable: { label: '과세(10%)', short: '과세' },
    zero_rated: { label: '영세(0%)', short: '영세' },
    exempt: { label: '면세', short: '면세' }
  };

  const EVIDENCE_TYPES = {
    tax_invoice: { label: '세금계산서' },
    card: { label: '신용·체크카드' },
    cash_receipt: { label: '현금영수증' },
    invoice: { label: '계산서(면세)' },
    other: { label: '기타(무증빙)' }
  };

  const PAYMENT_STATUS = {
    paid: { label: '완납', cls: 'is-paid' },
    partial: { label: '부분결제', cls: 'is-partial' },
    unpaid: { label: '미결제', cls: 'is-unpaid' }
  };

  const MOVE_TYPES = {
    in: { label: '입고(+)', sign: 1, cls: 'is-move-in' },
    out: { label: '출고(−)', sign: -1, cls: 'is-move-out' },
    prod_in: { label: '생산완성(+)', sign: 1, cls: 'is-move-in' },
    prod_out: { label: '생산투입(−)', sign: -1, cls: 'is-move-out' },
    adjust: { label: '실사조정', sign: 0, cls: 'is-move-adj' }
  };

  const ACCOUNT_TYPES = {
    bank: { label: '사업자 통장' },
    cash: { label: '현금 시재' },
    card: { label: '법인/사업용 카드' },
    other: { label: '기타' }
  };

  const CASH_CATEGORIES = {
    in: ['매출 입금(외상 회수)', '현금 매출', '정부지원금/환급', '기타 입금'],
    out: ['매입 대금(외상 지급)', '급여/인건비', '임차료/공과금', '운반/물류비', '소모품/수선비', '세금/4대보험', '식대/복리후생', '기타 경비']
  };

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

  function formatWon(amount) {
    return ctx() ? ctx().formatWon(amount) : `${Math.round(Number(amount) || 0).toLocaleString('ko-KR')}원`;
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

  function shiftMonthString(monthStr, delta) {
    return ctx().shiftMonthString(monthStr, delta);
  }

  function getWeekdayLabel(dateStr) {
    return ctx().getWeekdayLabel(dateStr);
  }

  function showToast(msg) {
    ctx()?.showToast?.(msg);
  }

  function setDbWarning(msg) {
    ctx()?.setDbWarning?.(msg);
  }

  function normalizeBizNo(raw) {
    return String(raw ?? '').replace(/\D/g, '').slice(0, 10);
  }

  function formatBizNo(raw) {
    const digits = normalizeBizNo(raw);
    if (digits.length === 10) {
      return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
    }
    return String(raw ?? '').trim();
  }

  function formatQty(num) {
    const n = Number(num) || 0;
    const rounded = Math.round(n * 100) / 100;
    return Number.isInteger(rounded) ? rounded.toLocaleString('ko-KR') : rounded.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }

  function calcTaxBreakdown(qty, unitPrice, taxType = 'taxable', vatIncluded = false) {
    const q = Math.max(0, Number(qty) || 0);
    const p = Math.max(0, Number(unitPrice) || 0);
    const rawAmount = Math.round(q * p);

    if (taxType === 'zero_rated' || taxType === 'exempt') {
      return { supply: rawAmount, vat: 0, total: rawAmount };
    }

    if (vatIncluded) {
      const supply = Math.round(rawAmount / 1.1);
      const vat = rawAmount - supply;
      return { supply, vat, total: rawAmount };
    }

    const supply = rawAmount;
    const vat = Math.round(supply * 0.1);
    return { supply, vat, total: supply + vat };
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

  function downloadXlsxOrCsv(filenameBase, sheetName, aoaRows) {
    if (window.XLSX && Array.isArray(aoaRows) && aoaRows.length > 0) {
      try {
        const ws = window.XLSX.utils.aoa_to_sheet(aoaRows);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, sheetName || 'Sheet1');
        window.XLSX.writeFile(wb, `${filenameBase}.xlsx`);
        showToast('엑셀(.xlsx) 파일을 다운로드했습니다.');
        return;
      } catch (err) {
        console.warn('[Sales] XLSX export failed, falling back to CSV:', err);
      }
    }
    const csvLines = aoaRows.map((row) => row.map(csvCell).join(','));
    downloadCsvFile(`${filenameBase}.csv`, csvLines);
  }

  function triggerSalesPrint(modeSuffix, sheetHtml) {
    const printSheet = document.getElementById('overtimePrintSheet');
    if (!printSheet) return;
    printSheet.innerHTML = sheetHtml;
    document.body.dataset.printMode = `overtime-sales-${modeSuffix}`;
    const cleanup = () => {
      delete document.body.dataset.printMode;
      printSheet.innerHTML = '';
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
  }

  // ── 공통 상태 ──
  const nowMonth = getLocalMonthString();
  const nowBounds = getMonthBounds(nowMonth);
  const nowYear = Number(nowMonth.slice(0, 4));
  const nowMonthNum = Number(nowMonth.slice(5, 7));

  function getDefaultVatPreset() {
    if (nowMonthNum <= 3) return 'q1';
    if (nowMonthNum <= 6) return 'q2';
    if (nowMonthNum <= 9) return 'q3';
    return 'q4';
  }

  const state = {
    partners: [],
    items: [],
    accounts: [],
    transactions: [],
    movements: [],
    cashEntries: [],
    loadedUserId: null,
    dataLoadSeq: 0,
    dbMissingTables: false,
    activeTab: 'sales-tx',

    // 거래처 모달 필터
    partnerStatusFilter: 'all',
    partnerSearch: '',

    // 매입·매출 필터
    txMode: 'month',
    txMonth: nowMonth,
    txStartDate: nowBounds.start,
    txEndDate: nowBounds.end,
    txTypeFilter: 'all',
    txPartnerFilter: 'all',
    txPaymentFilter: 'all',
    txSearch: '',

    // 재고·품목 필터
    invCategoryFilter: 'all',
    invLowOnly: false,
    invSearch: '',
    movesStartDate: nowBounds.start,
    movesEndDate: nowBounds.end,

    // 입출금 필터
    cashStartDate: nowBounds.start,
    cashEndDate: nowBounds.end,
    cashFlowFilter: 'all',
    cashAccountFilter: 'all',
    unpaidFilter: 'all',

    // 부가세 신고 필터
    vatYear: nowYear,
    vatPreset: getDefaultVatPreset(),
    vatStartDate: nowBounds.start,
    vatEndDate: nowBounds.end,
    vatInvoiceType: 'sale'
  };

  const modules = {};
  let partnerReturnCallback = null;

  function registerModule(name, hooks) {
    modules[name] = hooks;
  }

  // ── 로컬 캐시 ──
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
          partners: state.partners,
          items: state.items,
          accounts: state.accounts,
          transactions: state.transactions,
          movements: state.movements,
          cashEntries: state.cashEntries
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
      if (Array.isArray(parsed.partners)) state.partners = parsed.partners;
      if (Array.isArray(parsed.items)) state.items = parsed.items;
      if (Array.isArray(parsed.accounts)) state.accounts = parsed.accounts;
      if (Array.isArray(parsed.transactions)) state.transactions = parsed.transactions;
      if (Array.isArray(parsed.movements)) state.movements = parsed.movements;
      if (Array.isArray(parsed.cashEntries)) state.cashEntries = parsed.cashEntries;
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
    state.partners = [];
    state.items = [];
    state.accounts = [];
    state.transactions = [];
    state.movements = [];
    state.cashEntries = [];
    state.dbMissingTables = false;
  }

  // ── Supabase 페이지네이션 로딩 ──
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

  async function loadAllSalesData(expectedUserId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !expectedUserId || !auth.hasAccess) {
      clearData();
      renderAll();
      return;
    }

    const loadSeq = ++state.dataLoadSeq;

    try {
      const [partners, items, accounts, transactions, movements, cashEntries] = await Promise.all([
        fetchAllRows('erp_partners', [{ column: 'name', ascending: true }], expectedUserId),
        fetchAllRows('erp_items', [{ column: 'category', ascending: true }, { column: 'name', ascending: true }], expectedUserId),
        fetchAllRows('erp_accounts', [{ column: 'id', ascending: true }], expectedUserId),
        fetchAllRows('erp_transactions', [{ column: 'tx_date', ascending: false }, { column: 'id', ascending: false }], expectedUserId),
        fetchAllRows('erp_inventory_movements', [{ column: 'move_date', ascending: false }, { column: 'id', ascending: false }], expectedUserId),
        fetchAllRows('erp_cash_entries', [{ column: 'entry_date', ascending: false }, { column: 'id', ascending: false }], expectedUserId)
      ]);

      if (loadSeq !== state.dataLoadSeq || getAuth().user?.id !== expectedUserId) {
        return;
      }

      state.partners = partners || [];
      state.items = items || [];
      state.accounts = accounts || [];
      state.transactions = transactions || [];
      state.movements = movements || [];
      state.cashEntries = cashEntries || [];
      state.dbMissingTables = false;
      saveLocalCache(expectedUserId);
    } catch (err) {
      if (loadSeq !== state.dataLoadSeq || getAuth().user?.id !== expectedUserId) {
        return;
      }
      console.error('[Sales] Failed to load data:', err);
      const msg = String(err.message || '').toLowerCase();
      const code = String(err.code || '');
      if (msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205') {
        state.dbMissingTables = true;
        setDbWarning('Supabase SQL Editor에서 scripts/create_sales_tables.sql 을 실행하면 매입매출 DB 저장이 활성화됩니다.');
      } else {
        setDbWarning('매입매출 데이터 조회 중 오류가 발생했습니다: ' + err.message);
        loadLocalCache(expectedUserId);
      }
    }

    renderAll();
  }

  function getPartnerBalanceMap() {
    const map = new Map();
    state.transactions.forEach((tx) => {
      const remaining = Math.max(0, (Number(tx.total_amount) || 0) - (Number(tx.paid_amount) || 0));
      if (remaining <= 0) return;
      const key = tx.partner_id ? `id:${Number(tx.partner_id)}` : `name:${tx.partner_name}`;
      if (!map.has(key)) map.set(key, { receivable: 0, payable: 0 });
      const entry = map.get(key);
      if (tx.tx_type === 'sale') entry.receivable += remaining;
      else entry.payable += remaining;
    });
    return map;
  }

  function getAccountBalanceMap() {
    const map = new Map();
    state.accounts.forEach((acc) => {
      map.set(Number(acc.id), Number(acc.opening_balance) || 0);
    });
    state.cashEntries.forEach((ce) => {
      const accId = Number(ce.account_id);
      if (!accId || !map.has(accId)) return;
      const amt = Number(ce.amount) || 0;
      map.set(accId, map.get(accId) + (ce.flow_type === 'in' ? amt : -amt));
    });
    return map;
  }

  async function ensureDefaultAccounts() {
    if (state.accounts.length > 0 || state.dbMissingTables) return state.accounts;
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return [];

    try {
      const { data, error } = await supabaseClient
        .from('erp_accounts')
        .insert([
          { user_id: auth.user.id, name: '사업자통장', account_type: 'bank', opening_balance: 0, memo: '기본 통장' },
          { user_id: auth.user.id, name: '현금', account_type: 'cash', opening_balance: 0, memo: '소액 현금 시재' }
        ])
        .select();
      if (error) throw error;
      if (Array.isArray(data)) {
        state.accounts = data;
        saveLocalCache(auth.user.id);
      }
    } catch (err) {
      console.warn('[Sales] Default account seed skipped:', err);
    }
    return state.accounts;
  }

  function renderAll() {
    Object.values(modules).forEach((mod) => {
      mod?.render?.();
    });
    if (document.getElementById('salesPartnersDialog')?.open) {
      renderPartnersList();
    }
    if (document.getElementById('salesAccountsDialog')?.open) {
      renderAccountsList();
    }
  }

  // ══════════════════════════════════════════════════════
  // 거래처 관리 모달 (정상 / 휴업 / 폐업 포함)
  // ══════════════════════════════════════════════════════
  function getPartnerStatusMeta(status) {
    return PARTNER_STATUS[status] || PARTNER_STATUS.active;
  }

  function renderPartnersList() {
    const wrap = document.getElementById('salesPartnersListWrap');
    if (!wrap) return;

    document.querySelectorAll('[data-partner-status-filter]').forEach((btn) => {
      const isAct = btn.dataset.partnerStatusFilter === state.partnerStatusFilter;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-pressed', String(isAct));
    });

    const query = state.partnerSearch.trim().toLowerCase();
    const qDigits = normalizeBizNo(query);
    const balMap = getPartnerBalanceMap();

    const filtered = state.partners.filter((p) => {
      const st = p.business_status || 'active';
      if (state.partnerStatusFilter !== 'all' && st !== state.partnerStatusFilter) return false;
      if (!query) return true;
      const inName = String(p.name || '').toLowerCase().includes(query);
      const inBiz = qDigits && normalizeBizNo(p.biz_no).includes(qDigits);
      const inCeo = String(p.ceo_name || '').toLowerCase().includes(query);
      return inName || inBiz || inCeo;
    });

    if (filtered.length === 0) {
      wrap.innerHTML = `<div class="empty-inline">${state.partners.length === 0 ? '등록된 거래처가 없습니다. <strong>+ 거래처 추가</strong>로 등록해 보세요.' : '조건에 맞는 거래처가 없습니다.'}</div>`;
      return;
    }

    wrap.innerHTML = filtered
      .map((p) => {
        const stMeta = getPartnerStatusMeta(p.business_status);
        const typeLabel = (PARTNER_TYPES[p.partner_type] || PARTNER_TYPES.both).label;
        const bal = balMap.get(`id:${Number(p.id)}`) || { receivable: 0, payable: 0 };
        const bizLabel = formatBizNo(p.biz_no);
        const closedNote = (p.business_status !== 'active' && p.closed_date)
          ? ` (${p.closed_date})`
          : '';

        return `
          <article class="sales-partner-card ${p.business_status !== 'active' ? 'is-inactive-partner' : ''}">
            <div class="sales-partner-top">
              <div class="sales-partner-title-row">
                <strong class="sales-partner-name">${escapeHtml(p.name)}</strong>
                <span class="sales-badge ${stMeta.cls}">${escapeHtml(stMeta.label)}${escapeHtml(closedNote)}</span>
                <span class="sales-badge is-neutral">${escapeHtml(typeLabel)}</span>
              </div>
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-xs" data-sales-edit-partner="${p.id}">수정</button>
              </div>
            </div>
            <div class="sales-partner-meta">
              ${bizLabel ? `<span>사업자: ${escapeHtml(bizLabel)}</span>` : ''}
              ${p.ceo_name ? `<span>대표: ${escapeHtml(p.ceo_name)}</span>` : ''}
              ${p.phone ? `<span>연락처: ${escapeHtml(p.phone)}</span>` : ''}
              ${p.email ? `<span>이메일: ${escapeHtml(p.email)}</span>` : ''}
            </div>
            ${(bal.receivable > 0 || bal.payable > 0) ? `
              <div class="sales-partner-bal">
                ${bal.receivable > 0 ? `<span class="sales-bal-rec">미수금: <strong>${formatWon(bal.receivable)}</strong></span>` : ''}
                ${bal.payable > 0 ? `<span class="sales-bal-pay">미지급금: <strong>${formatWon(bal.payable)}</strong></span>` : ''}
              </div>
            ` : ''}
            ${p.memo ? `<div class="entry-memo-text">${escapeHtml(p.memo)}</div>` : ''}
          </article>
        `;
      })
      .join('');

    wrap.querySelectorAll('[data-sales-edit-partner]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openPartnerFormModal(Number(btn.dataset.salesEditPartner));
      });
    });
  }

  function openPartnersModal() {
    if (!getAuth().hasAccess) return;
    renderPartnersList();
    const dlg = document.getElementById('salesPartnersDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  function syncPartnerClosedDateVisibility() {
    const st = document.getElementById('salesPartnerStatusSelect')?.value || 'active';
    const wrap = document.getElementById('salesPartnerClosedDateWrap');
    if (wrap) wrap.hidden = st === 'active';
  }

  function openPartnerFormModal(partnerId = null, onCreatedCallback = null) {
    if (!getAuth().hasAccess) return;
    partnerReturnCallback = typeof onCreatedCallback === 'function' ? onCreatedCallback : null;

    const form = document.getElementById('salesPartnerForm');
    if (form) form.reset();

    const partner = partnerId ? state.partners.find((p) => Number(p.id) === Number(partnerId)) : null;
    const titleEl = document.getElementById('salesPartnerFormTitle');
    const delBtn = document.getElementById('salesBtnDeletePartner');

    if (partner) {
      if (titleEl) titleEl.textContent = '🏢 거래처 수정';
      document.getElementById('salesPartnerEditId').value = String(partner.id);
      document.getElementById('salesPartnerNameInput').value = partner.name || '';
      document.getElementById('salesPartnerTypeSelect').value = partner.partner_type || 'both';
      document.getElementById('salesPartnerStatusSelect').value = partner.business_status || 'active';
      document.getElementById('salesPartnerClosedDateInput').value = partner.closed_date || '';
      document.getElementById('salesPartnerBizNoInput').value = formatBizNo(partner.biz_no || '');
      document.getElementById('salesPartnerCeoInput').value = partner.ceo_name || '';
      document.getElementById('salesPartnerPhoneInput').value = partner.phone || '';
      document.getElementById('salesPartnerEmailInput').value = partner.email || '';
      document.getElementById('salesPartnerAddressInput').value = partner.address || '';
      document.getElementById('salesPartnerMemoInput').value = partner.memo || '';
      if (delBtn) delBtn.hidden = false;
    } else {
      if (titleEl) titleEl.textContent = '🏢 거래처 등록';
      document.getElementById('salesPartnerEditId').value = '';
      document.getElementById('salesPartnerTypeSelect').value = 'both';
      document.getElementById('salesPartnerStatusSelect').value = 'active';
      document.getElementById('salesPartnerClosedDateInput').value = '';
      if (delBtn) delBtn.hidden = true;
    }

    syncPartnerClosedDateVisibility();
    const dlg = document.getElementById('salesPartnerFormDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  async function handlePartnerSubmit(event) {
    event.preventDefault();
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    if (state.dbMissingTables) {
      alert('Supabase SQL Editor에서 scripts/create_sales_tables.sql 을 먼저 실행해 주세요.');
      return;
    }

    const editId = Number(document.getElementById('salesPartnerEditId')?.value) || 0;
    const name = (document.getElementById('salesPartnerNameInput')?.value || '').trim();
    const partnerType = document.getElementById('salesPartnerTypeSelect')?.value || 'both';
    const businessStatus = document.getElementById('salesPartnerStatusSelect')?.value || 'active';
    const closedDateRaw = document.getElementById('salesPartnerClosedDateInput')?.value || '';
    const closedDate = businessStatus === 'active' ? null : (closedDateRaw || null);
    const bizNo = formatBizNo(document.getElementById('salesPartnerBizNoInput')?.value || '');
    const ceoName = (document.getElementById('salesPartnerCeoInput')?.value || '').trim();
    const phone = (document.getElementById('salesPartnerPhoneInput')?.value || '').trim();
    const email = (document.getElementById('salesPartnerEmailInput')?.value || '').trim();
    const address = (document.getElementById('salesPartnerAddressInput')?.value || '').trim();
    const memo = (document.getElementById('salesPartnerMemoInput')?.value || '').trim();

    if (!name) {
      alert('거래처 상호를 입력해 주세요.');
      return;
    }

    const btn = document.getElementById('salesBtnSubmitPartner');
    btn.disabled = true;
    btn.textContent = '저장 중...';

    try {
      let savedPartner = null;
      if (editId) {
        const { data, error } = await supabaseClient
          .from('erp_partners')
          .update({
            name,
            partner_type: partnerType,
            business_status: businessStatus,
            closed_date: closedDate,
            biz_no: bizNo,
            ceo_name: ceoName,
            phone,
            email,
            address,
            memo,
            updated_at: new Date().toISOString()
          })
          .eq('id', editId)
          .eq('user_id', auth.user.id)
          .select();
        if (error) throw error;
        savedPartner = data?.[0];
        if (savedPartner) {
          state.partners = state.partners.map((p) => (Number(p.id) === editId ? savedPartner : p));
        }
        showToast(`거래처 '${name}' 정보를 수정했습니다.`);
      } else {
        const { data, error } = await supabaseClient
          .from('erp_partners')
          .insert({
            user_id: auth.user.id,
            name,
            partner_type: partnerType,
            business_status: businessStatus,
            closed_date: closedDate,
            biz_no: bizNo,
            ceo_name: ceoName,
            phone,
            email,
            address,
            memo
          })
          .select();
        if (error) throw error;
        savedPartner = data?.[0];
        if (savedPartner) {
          state.partners.push(savedPartner);
          state.partners.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
        }
        showToast(`거래처 '${name}'을(를) 등록했습니다.`);
      }

      saveLocalCache(auth.user.id);
      document.getElementById('salesPartnerFormDialog')?.close();
      renderAll();

      if (savedPartner && partnerReturnCallback) {
        const cb = partnerReturnCallback;
        partnerReturnCallback = null;
        cb(savedPartner);
      }
    } catch (err) {
      console.error('[Sales] Partner save failed:', err);
      const msg = String(err.message || '').toLowerCase();
      if (msg.includes('unique') || err.code === '23505') {
        alert(`이미 같은 이름의 거래처('${name}')가 등록되어 있습니다.`);
      } else {
        alert('거래처 저장 실패: ' + err.message);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '저장';
    }
  }

  async function deletePartner(partnerId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const partner = state.partners.find((p) => Number(p.id) === Number(partnerId));
    if (!partner) return;

    if (!confirm(`'${partner.name}' 거래처를 삭제하시겠습니까?\n(기존 매입·매출 전표의 거래처명 기록은 그대로 보존됩니다.)`)) {
      return;
    }

    try {
      const { error } = await supabaseClient
        .from('erp_partners')
        .delete()
        .eq('id', partnerId)
        .eq('user_id', auth.user.id);
      if (error) throw error;

      state.partners = state.partners.filter((p) => Number(p.id) !== Number(partnerId));
      saveLocalCache(auth.user.id);
      document.getElementById('salesPartnerFormDialog')?.close();
      renderAll();
      showToast('거래처를 삭제했습니다.');
    } catch (err) {
      console.error('[Sales] Partner delete failed:', err);
      alert('거래처 삭제 실패: ' + err.message);
    }
  }

  function setupPartnerModals() {
    document.querySelectorAll('[data-partner-status-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.partnerStatusFilter = btn.dataset.partnerStatusFilter;
        renderPartnersList();
      });
    });

    document.getElementById('salesPartnerSearchInput')?.addEventListener('input', (e) => {
      state.partnerSearch = e.target.value || '';
      renderPartnersList();
    });

    document.getElementById('salesBtnAddPartner')?.addEventListener('click', () => openPartnerFormModal(null));
    document.getElementById('salesPartnerStatusSelect')?.addEventListener('change', syncPartnerClosedDateVisibility);
    document.getElementById('salesPartnerForm')?.addEventListener('submit', handlePartnerSubmit);
    document.getElementById('salesBtnDeletePartner')?.addEventListener('click', () => {
      const id = Number(document.getElementById('salesPartnerEditId')?.value);
      if (id) deletePartner(id);
    });
  }

  // ══════════════════════════════════════════════════════
  // 계좌 관리 모달
  // ══════════════════════════════════════════════════════
  function resetAccountForm() {
    document.getElementById('salesAccountForm')?.reset();
    const editIdEl = document.getElementById('salesAccountEditId');
    const cancelBtn = document.getElementById('salesBtnCancelAccountEdit');
    const submitBtn = document.getElementById('salesBtnSubmitAccount');
    if (editIdEl) editIdEl.value = '';
    if (cancelBtn) cancelBtn.hidden = true;
    if (submitBtn) submitBtn.textContent = '계좌 추가';
  }

  function renderAccountsList() {
    const wrap = document.getElementById('salesAccountsListWrap');
    if (!wrap) return;

    if (state.accounts.length === 0) {
      wrap.innerHTML = '<div class="empty-inline">등록된 계좌가 없습니다. 위 폼에서 통장이나 현금 계좌를 추가하세요.</div>';
      return;
    }

    const balMap = getAccountBalanceMap();
    wrap.innerHTML = state.accounts
      .map((acc) => {
        const typeLabel = (ACCOUNT_TYPES[acc.account_type] || ACCOUNT_TYPES.bank).label;
        const currentBal = balMap.get(Number(acc.id)) ?? Number(acc.opening_balance || 0);
        return `
          <div class="sales-account-row">
            <div>
              <strong>${escapeHtml(acc.name)}</strong>
              <span class="sales-badge is-neutral">${escapeHtml(typeLabel)}</span>
              <div class="sales-account-sub">기초 ${formatWon(acc.opening_balance)} · 현재 잔액 <strong>${formatWon(currentBal)}</strong></div>
            </div>
            <div class="table-actions">
              <button type="button" class="btn btn-primary btn-xs" data-sales-import-acc="${acc.id}">📥 엑셀</button>
              <button type="button" class="btn btn-secondary btn-xs" data-sales-edit-acc="${acc.id}">수정</button>
              <button type="button" class="btn btn-danger btn-xs" data-sales-del-acc="${acc.id}">삭제</button>
            </div>
          </div>
        `;
      })
      .join('');

    wrap.querySelectorAll('[data-sales-import-acc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.SalesCashModule?.openBankImportModal?.(Number(btn.dataset.salesImportAcc));
      });
    });

    wrap.querySelectorAll('[data-sales-edit-acc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const acc = state.accounts.find((a) => Number(a.id) === Number(btn.dataset.salesEditAcc));
        if (!acc) return;
        document.getElementById('salesAccountEditId').value = String(acc.id);
        document.getElementById('salesAccountNameInput').value = acc.name || '';
        document.getElementById('salesAccountTypeSelect').value = acc.account_type || 'bank';
        document.getElementById('salesAccountOpeningInput').value = String(acc.opening_balance || 0);
        document.getElementById('salesAccountMemoInput').value = acc.memo || '';
        document.getElementById('salesBtnCancelAccountEdit').hidden = false;
        document.getElementById('salesBtnSubmitAccount').textContent = '수정 저장';
      });
    });

    wrap.querySelectorAll('[data-sales-del-acc]').forEach((btn) => {
      btn.addEventListener('click', () => deleteAccount(Number(btn.dataset.salesDelAcc)));
    });
  }

  async function openAccountsModal() {
    if (!getAuth().hasAccess) return;
    await ensureDefaultAccounts();
    resetAccountForm();
    renderAccountsList();
    const dlg = document.getElementById('salesAccountsDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  async function handleAccountSubmit(event) {
    event.preventDefault();
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    if (state.dbMissingTables) {
      alert('Supabase SQL Editor에서 scripts/create_sales_tables.sql 을 먼저 실행해 주세요.');
      return;
    }

    const editId = Number(document.getElementById('salesAccountEditId')?.value) || 0;
    const name = (document.getElementById('salesAccountNameInput')?.value || '').trim();
    const accountType = document.getElementById('salesAccountTypeSelect')?.value || 'bank';
    const openingBalance = Math.round(Number(document.getElementById('salesAccountOpeningInput')?.value) || 0);
    const memo = (document.getElementById('salesAccountMemoInput')?.value || '').trim();

    if (!name) {
      alert('계좌/수단명을 입력해 주세요.');
      return;
    }

    try {
      if (editId) {
        const { data, error } = await supabaseClient
          .from('erp_accounts')
          .update({
            name,
            account_type: accountType,
            opening_balance: openingBalance,
            memo,
            updated_at: new Date().toISOString()
          })
          .eq('id', editId)
          .eq('user_id', auth.user.id)
          .select();
        if (error) throw error;
        if (data?.[0]) {
          state.accounts = state.accounts.map((a) => (Number(a.id) === editId ? data[0] : a));
        }
        showToast('계좌 정보를 수정했습니다.');
      } else {
        const { data, error } = await supabaseClient
          .from('erp_accounts')
          .insert({
            user_id: auth.user.id,
            name,
            account_type: accountType,
            opening_balance: openingBalance,
            memo
          })
          .select();
        if (error) throw error;
        if (data?.[0]) state.accounts.push(data[0]);
        showToast(`'${name}' 계좌를 추가했습니다.`);
      }

      saveLocalCache(auth.user.id);
      resetAccountForm();
      renderAll();
    } catch (err) {
      console.error('[Sales] Account save failed:', err);
      alert('계좌 저장 실패: ' + err.message);
    }
  }

  async function deleteAccount(accountId) {
    const supabaseClient = getSupabase();
    const auth = getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const acc = state.accounts.find((a) => Number(a.id) === Number(accountId));
    if (!acc) return;
    if (!confirm(`'${acc.name}' 계좌를 삭제하시겠습니까?\n(기존 입출금 장부 내역은 보존됩니다.)`)) return;

    try {
      const { error } = await supabaseClient
        .from('erp_accounts')
        .delete()
        .eq('id', accountId)
        .eq('user_id', auth.user.id);
      if (error) throw error;

      state.accounts = state.accounts.filter((a) => Number(a.id) !== Number(accountId));
      saveLocalCache(auth.user.id);
      resetAccountForm();
      renderAll();
      showToast('계좌를 삭제했습니다.');
    } catch (err) {
      console.error('[Sales] Account delete failed:', err);
      alert('계좌 삭제 실패: ' + err.message);
    }
  }

  function setupAccountModal() {
    document.getElementById('salesAccountForm')?.addEventListener('submit', handleAccountSubmit);
    document.getElementById('salesBtnCancelAccountEdit')?.addEventListener('click', resetAccountForm);
    document.getElementById('salesAccountsBtnBankImport')?.addEventListener('click', () => {
      window.SalesCashModule?.openBankImportModal?.(null);
    });
  }

  // ── 외부(meals.js) 연동 훅 ──
  async function onAuthChanged(authState) {
    if (!authState || !authState.hasAccess || !authState.user?.id) {
      clearData();
      renderAll();
      return;
    }

    if (state.loadedUserId !== authState.user.id) {
      clearData();
      state.loadedUserId = authState.user.id;
      await loadAllSalesData(authState.user.id);
    } else {
      renderAll();
    }
  }

  function onLogout() {
    clearAllUserCaches();
    clearData();
    renderAll();
  }

  function onTabActivated(tabName) {
    state.activeTab = tabName;
    if (tabName === 'sales-tx') modules.tx?.render?.();
    else if (tabName === 'sales-inventory') modules.inventory?.render?.();
    else if (tabName === 'sales-cash') modules.cash?.render?.();
    else if (tabName === 'sales-vat') modules.vat?.render?.();
  }

  window.SalesApp = {
    PARTNER_TYPES,
    PARTNER_STATUS,
    ITEM_CATEGORIES,
    TAX_TYPES,
    EVIDENCE_TYPES,
    PAYMENT_STATUS,
    MOVE_TYPES,
    ACCOUNT_TYPES,
    CASH_CATEGORIES,
    state,
    getSupabase,
    getAuth,
    escapeHtml,
    formatWon,
    getLocalDateString,
    getLocalMonthString,
    getMonthBounds,
    shiftMonthString,
    getWeekdayLabel,
    showToast,
    setDbWarning,
    normalizeBizNo,
    formatBizNo,
    formatQty,
    calcTaxBreakdown,
    csvCell,
    downloadCsvFile,
    downloadXlsxOrCsv,
    triggerSalesPrint,
    saveLocalCache,
    getPartnerBalanceMap,
    getAccountBalanceMap,
    ensureDefaultAccounts,
    openPartnersModal,
    openPartnerFormModal,
    openAccountsModal,
    registerModule,
    renderAll,
    onAuthChanged,
    onLogout,
    onTabActivated
  };

  window.addEventListener('DOMContentLoaded', () => {
    setupPartnerModals();
    setupAccountModal();

    Object.values(modules).forEach((mod) => {
      mod?.init?.();
    });

    const currentAuth = getAuth();
    if (currentAuth.hasAccess && currentAuth.user?.id && state.loadedUserId !== currentAuth.user.id) {
      onAuthChanged(currentAuth);
    } else {
      renderAll();
    }
  });
})();
