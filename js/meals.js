/* ══════════════════════════════════════════════════════
   meals.js — 식비 계산 앱 (모바일 우선 독립 앱)
   - 일일 중식/석식 기록 및 하루 식비 자동 계산
   - 월간 / 사용자 지정 기간 전체 식비 및 식당별 지급 금액 정산
   - 식당/메뉴 관리 (과거 내역 단가 스냅샷 보존)
   - 관리자(admin) / 하위 계정(meal_editor) 권한 분리 및 계정 관리
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const SUPABASE_URL = 'https://mhmfxecxkhzyviuukawk.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_nrkCtAfVhoaiyaeIvBZeIw_chuz7eOi';
  const supabaseClient = window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
    : null;

  const DEFAULT_AUTH_DOMAIN = 'hrm.app';
  const LEGACY_CACHE_KEY = 'meals_app_cache_v1';
  const CACHE_KEY_PREFIX = 'meals_app_cache_v2_';
  const WORK_MODULE_KEY = 'work_app_active_module';
  const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
  const CURRENCY_FORMATTER = new Intl.NumberFormat('ko-KR');

  function getInitialModule() {
    try {
      const saved = localStorage.getItem(WORK_MODULE_KEY);
      if (saved === 'overtime' || saved === 'meals' || saved === 'sales') return saved;
    } catch (_) {}
    return 'overtime';
  }

  const initialModule = getInitialModule();

  // ── 애플리케이션 상태 ──
  const state = {
    activeModule: initialModule, // 'overtime' | 'meals' | 'sales'
    activeTab: initialModule === 'overtime'
      ? 'overtime-attendance'
      : initialModule === 'sales'
        ? 'sales-tx'
        : 'daily',
    user: null,
    role: null, // 'admin' | 'meal_editor' | null
    isAdmin: false,
    canEditMeals: false,
    authResolved: false,
    roleFallback: false,
    authSyncSeq: 0,
    loadedUserId: null,
    dataLoadSeq: 0,
    dbMissingTables: false,
    dbMigrationRequired: false,

    restaurants: [],
    menus: [],
    entries: [],

    // 일일 기록 탭 상태
    dailyDate: getLocalDateString(),
    dailyMealType: new Date().getHours() < 15 ? 'lunch' : 'dinner',
    selectedRestaurantId: '',
    selectedMenuId: '',
    quantity: 1,

    // 기간 정산 탭 상태
    rangeMode: 'month', // 'month' | 'range'
    summaryMonth: getLocalMonthString(),
    summaryStartDate: getMonthBounds(getLocalMonthString()).start,
    summaryEndDate: getMonthBounds(getLocalMonthString()).end,
    summaryRestaurantFilter: 'all', // 'all' | 'name:<restaurant_name>'
    summaryMealTypeFilter: 'all', // 'all' | 'lunch' | 'dinner'
    selectedSummaryEntryIds: new Set(),

    // 메뉴 수정 모달 일괄 동기화용 원본 단가
    editingMenuOriginalPrice: null,

    // 관리자 계정 목록
    authUsers: [],
    accountsLoaded: false
  };

  let toastTimer = null;

  // ── 날짜 / 포맷 유틸리티 (UTC 오차 없는 로컬 기준) ──
  function getLocalDateString(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getLocalMonthString(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  function parseLocalDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function shiftDateString(dateStr, deltaDays) {
    const dt = parseLocalDate(dateStr) || new Date();
    dt.setDate(dt.getDate() + deltaDays);
    return getLocalDateString(dt);
  }

  function shiftMonthString(monthStr, deltaMonths) {
    const [y, m] = (monthStr || getLocalMonthString()).split('-').map(Number);
    const dt = new Date(y, (m - 1) + deltaMonths, 1);
    return getLocalMonthString(dt);
  }

  function getMonthBounds(monthStr) {
    const [y, m] = (monthStr || getLocalMonthString()).split('-').map(Number);
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const lastDay = new Date(y, m, 0).getDate();
    const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { start, end };
  }

  function getWeekdayLabel(dateStr) {
    const dt = parseLocalDate(dateStr);
    if (!dt) return '';
    return WEEKDAYS_KO[dt.getDay()];
  }

  function formatKoreanFullDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
    const [y, m, d] = dateStr.split('-');
    const weekday = getWeekdayLabel(dateStr);
    return weekday ? `${y}. ${Number(m)}. ${Number(d)}. ${weekday}요일` : `${y}. ${Number(m)}. ${Number(d)}.`;
  }

  function formatWon(amount) {
    const num = Math.round(Number(amount) || 0);
    return `${CURRENCY_FORMATTER.format(num)}원`;
  }

  function parseCurrencyInput(value) {
    const digits = String(value ?? '').replace(/[^\d]/g, '');
    if (!digits) return 0;
    const num = parseInt(digits, 10);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }

  function formatCurrencyInput(value, { allowEmpty = false } = {}) {
    if (allowEmpty && (value === '' || value === null || value === undefined)) {
      return '';
    }
    const digits = String(value ?? '').replace(/[^\d]/g, '');
    if (!digits) {
      return allowEmpty ? '' : '0';
    }
    const num = parseInt(digits, 10);
    return Number.isFinite(num) ? CURRENCY_FORMATTER.format(Math.max(0, num)) : (allowEmpty ? '' : '0');
  }

  function setCurrencyInputValue(el, value, opts = {}) {
    if (!el) return;
    el.value = formatCurrencyInput(value, opts);
  }

  function setupCurrencyInputs() {
    document.addEventListener('input', (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (!target.hasAttribute('data-currency-input')) return;

      const raw = target.value;
      const selStart = typeof target.selectionStart === 'number' ? target.selectionStart : raw.length;
      const digitsBeforeCaret = raw.slice(0, selStart).replace(/[^\d]/g, '').length;
      const digits = raw.replace(/[^\d]/g, '');
      const formatted = digits ? formatCurrencyInput(digits) : '';

      if (raw !== formatted) {
        target.value = formatted;
        if (typeof target.setSelectionRange === 'function') {
          let seenDigits = 0;
          let nextCaret = 0;
          while (nextCaret < formatted.length && seenDigits < digitsBeforeCaret) {
            if (/\d/.test(formatted[nextCaret])) {
              seenDigits += 1;
            }
            nextCaret += 1;
          }
          try {
            target.setSelectionRange(nextCaret, nextCaret);
          } catch (_) {}
        }
      }
    }, true);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeAuthEmail(rawInput) {
    const clean = String(rawInput || '').trim().toLowerCase();
    if (!clean) {
      return { email: '', error: '아이디 또는 이메일을 입력해 주세요.' };
    }
    if (/\s/.test(clean)) {
      return { email: '', error: '아이디 또는 이메일에는 공백을 넣을 수 없습니다.' };
    }
    if (!clean.includes('@')) {
      if (!/^[a-z0-9._-]+$/i.test(clean)) {
        return { email: '', error: '아이디는 영문, 숫자, 점(.), 하이픈(-), 밑줄(_)만 사용할 수 있습니다.' };
      }
      return { email: `${clean}@${DEFAULT_AUTH_DOMAIN}`, error: '' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      return { email: '', error: '올바른 이메일 형식이 아닙니다.' };
    }
    return { email: clean, error: '' };
  }

  function formatAccountIdentifier(email) {
    const str = String(email || '');
    const suffix = `@${DEFAULT_AUTH_DOMAIN}`;
    if (str.toLowerCase().endsWith(suffix)) {
      return str.slice(0, -suffix.length);
    }
    return str;
  }

  function showToast(message) {
    const toast = document.getElementById('mealsToast');
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 2600);
  }

  function setDbWarning(message) {
    const banner = document.getElementById('dbWarningBanner');
    const textEl = document.getElementById('dbWarningText');
    if (!banner || !textEl) return;
    if (message) {
      textEl.textContent = message;
      banner.hidden = false;
    } else {
      textEl.textContent = '';
      banner.hidden = true;
    }
  }

  // ── 사용자별 로컬 캐시 및 메모리 격리 ──
  function getLocalCacheKey(userId) {
    return userId ? `${CACHE_KEY_PREFIX}${userId}` : '';
  }

  function hasMealAccess() {
    return Boolean(
      state.authResolved &&
      state.user?.id &&
      state.canEditMeals &&
      !state.roleFallback
    );
  }

  function saveLocalCache(userId = state.user?.id) {
    if (!userId || !state.canEditMeals || state.roleFallback || state.dbMigrationRequired) return;
    try {
      localStorage.setItem(
        getLocalCacheKey(userId),
        JSON.stringify({
          ownerId: userId,
          restaurants: state.restaurants,
          menus: state.menus,
          entries: state.entries
        })
      );
    } catch (_) {}
  }

  function loadLocalCache(userId = state.user?.id) {
    if (!userId || !state.canEditMeals || state.roleFallback) return false;
    try {
      const raw = localStorage.getItem(getLocalCacheKey(userId));
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed.ownerId !== userId) return false;
      if (Array.isArray(parsed.restaurants)) state.restaurants = parsed.restaurants;
      if (Array.isArray(parsed.menus)) state.menus = parsed.menus;
      if (Array.isArray(parsed.entries)) state.entries = parsed.entries;
      return true;
    } catch (_) {
      return false;
    }
  }

  function clearAllUserCaches() {
    try {
      localStorage.removeItem(LEGACY_CACHE_KEY);
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(CACHE_KEY_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => localStorage.removeItem(key));
    } catch (_) {}
  }

  function clearUserMealData() {
    state.dataLoadSeq += 1;
    state.loadedUserId = null;
    state.restaurants = [];
    state.menus = [];
    state.entries = [];
    state.selectedRestaurantId = '';
    state.selectedMenuId = '';
    state.summaryRestaurantFilter = 'all';
    state.summaryMealTypeFilter = 'all';
    state.selectedSummaryEntryIds.clear();
    state.editingMenuOriginalPrice = null;
    state.authUsers = [];
    state.accountsLoaded = false;
  }

  // ── 모달 light-dismiss 폴백 (modern-web-guidance: light-dismiss-a-dialog) ──
  function setupDialogs() {
    const dialogs = document.querySelectorAll('dialog[closedby="any"]');
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialogs.forEach((dialog) => {
        dialog.addEventListener('click', (event) => {
          if (event.target !== dialog) return;
          const rect = dialog.getBoundingClientRect();
          const isDialogContent =
            rect.top <= event.clientY &&
            event.clientY <= rect.top + rect.height &&
            rect.left <= event.clientX &&
            event.clientX <= rect.left + rect.width;
          if (isDialogContent) return;
          dialog.close();
        });
      });
    }

    document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-close-dialog');
        const dlg = document.getElementById(targetId);
        if (dlg && dlg.open) dlg.close();
      });
    });
  }

  // ── 모듈 및 탭 전환 ──
  function getDefaultTabForModule(moduleName) {
    if (moduleName === 'overtime') return 'overtime-attendance';
    if (moduleName === 'sales') return 'sales-tx';
    return 'daily';
  }

  function syncModuleBarUI() {
    const btnOvertime = document.getElementById('btnModuleOvertime');
    const btnMeals = document.getElementById('btnModuleMeals');
    const btnSales = document.getElementById('btnModuleSales');
    const overtimeTablist = document.getElementById('overtimeTablist');
    const mealsTablist = document.getElementById('mealsTablist');
    const salesTablist = document.getElementById('salesTablist');
    const isOvertime = state.activeModule === 'overtime';
    const isMeals = state.activeModule === 'meals';
    const isSales = state.activeModule === 'sales';
    const mealsTabbar = document.getElementById('mealsTabbar');
    const canAccess = hasMealAccess();
    const hideTabbarForSingleSales = canAccess && isSales && !state.isAdmin;

    if (btnOvertime) {
      btnOvertime.classList.toggle('active', isOvertime);
      btnOvertime.setAttribute('aria-pressed', String(isOvertime));
    }
    if (btnMeals) {
      btnMeals.classList.toggle('active', isMeals);
      btnMeals.setAttribute('aria-pressed', String(isMeals));
    }
    if (btnSales) {
      btnSales.classList.toggle('active', isSales);
      btnSales.setAttribute('aria-pressed', String(isSales));
    }
    if (overtimeTablist) overtimeTablist.hidden = !isOvertime;
    if (mealsTablist) mealsTablist.hidden = !isMeals;
    if (salesTablist) salesTablist.hidden = !isSales;
    if (mealsTabbar) mealsTabbar.hidden = !canAccess || hideTabbarForSingleSales;
    document.body.classList.toggle('sales-single-view', hideTabbarForSingleSales);
  }

  function switchModule(moduleName) {
    if (moduleName !== 'overtime' && moduleName !== 'meals' && moduleName !== 'sales') return;
    state.activeModule = moduleName;
    try {
      localStorage.setItem(WORK_MODULE_KEY, moduleName);
    } catch (_) {}

    syncModuleBarUI();

    if (state.activeTab === 'accounts' && state.isAdmin) {
      switchTab('accounts');
    } else {
      switchTab(getDefaultTabForModule(moduleName));
    }
  }

  function setupModuleSwitcher() {
    document.querySelectorAll('[data-app-module]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchModule(btn.dataset.appModule);
      });
    });
    syncModuleBarUI();
  }

  function switchTab(tabName) {
    if (tabName === 'accounts' && !state.isAdmin) {
      tabName = getDefaultTabForModule(state.activeModule);
    }

    const tabMap = {
      'overtime-attendance': { tab: 'tabOvertimeAttendance', panel: 'panelOvertimeAttendance' },
      'overtime-reports': { tab: 'tabOvertimeReports', panel: 'panelOvertimeReports' },
      'overtime-workers': { tab: 'tabOvertimeWorkers', panel: 'panelOvertimeWorkers' },
      'sales-tx': { tab: 'tabSalesTx', panel: 'panelSalesTx' },
      daily: { tab: 'tabDaily', panel: 'panelDaily' },
      summary: { tab: 'tabSummary', panel: 'panelSummary' },
      restaurants: { tab: 'tabRestaurants', panel: 'panelRestaurants' },
      accounts: { tab: 'tabAccounts', panel: 'panelAccounts' }
    };

    if (!tabMap[tabName]) {
      tabName = getDefaultTabForModule(state.activeModule);
    }
    state.activeTab = tabName;

    const canShowPanels = hasMealAccess();

    Object.entries(tabMap).forEach(([key, ids]) => {
      const tabEl = document.getElementById(ids.tab);
      const panelEl = document.getElementById(ids.panel);
      const isSelected = key === tabName;
      if (tabEl) {
        tabEl.setAttribute('aria-selected', String(isSelected));
      }
      if (panelEl) {
        panelEl.hidden = !canShowPanels || !isSelected;
      }
    });

    const tabOvertimeAccounts = document.getElementById('tabOvertimeAccounts');
    if (tabOvertimeAccounts) {
      tabOvertimeAccounts.setAttribute('aria-selected', String(tabName === 'accounts'));
    }
    const tabSalesAccounts = document.getElementById('tabSalesAccounts');
    if (tabSalesAccounts) {
      tabSalesAccounts.setAttribute('aria-selected', String(tabName === 'accounts'));
    }

    if (!canShowPanels) return;

    if (tabName === 'overtime-attendance') {
      window.AttendanceApp?.onTabActivated?.(tabName);
    } else if (tabName === 'overtime-reports') {
      window.AttendanceApp?.onTabActivated?.(tabName);
      window.OvertimeApp?.onTabActivated?.('overtime-summary');
      window.PayslipApp?.onTabActivated?.();
    } else if (tabName.startsWith('overtime-')) {
      window.OvertimeApp?.onTabActivated?.(tabName);
    } else if (tabName.startsWith('sales-')) {
      window.SalesApp?.onTabActivated?.(tabName);
    } else if (tabName === 'summary') {
      renderSummaryView();
    } else if (tabName === 'restaurants') {
      renderRestaurantsTab();
    } else if (tabName === 'accounts' && state.isAdmin && !state.accountsLoaded) {
      loadAuthUsers();
    }
  }

  function setupTabs() {
    document.querySelectorAll('#mealsTabbar [role="tab"]').forEach((tabEl) => {
      tabEl.addEventListener('click', () => {
        switchTab(tabEl.dataset.tab);
      });
    });
  }

  function getSharedAuthState() {
    return {
      user: state.user,
      role: state.role,
      isAdmin: state.isAdmin,
      canEditMeals: state.canEditMeals,
      hasAccess: hasMealAccess(),
      roleFallback: state.roleFallback,
      authResolved: state.authResolved
    };
  }

  function notifyOvertimeAuth() {
    const sharedAuth = getSharedAuthState();
    window.OvertimeApp?.onAuthChanged?.(sharedAuth);
    window.AttendanceApp?.onAuthChanged?.(sharedAuth);
    window.PayslipApp?.onAuthChanged?.(sharedAuth);
    window.SalesApp?.onAuthChanged?.(sharedAuth);
  }

  // ── 인증 & 역할 UI 동기화 ──
  async function syncAuthSession(session) {
    const user = session?.user || null;
    const seq = ++state.authSyncSeq;

    if (!user) {
      clearUserMealData();
      state.user = null;
      state.role = null;
      state.isAdmin = false;
      state.canEditMeals = false;
      state.roleFallback = false;
      state.authResolved = true;
      state.dbMigrationRequired = false;
      setDbWarning('');
      updateAuthUI();
      notifyOvertimeAuth();
      return;
    }

    const roleInfo = window.AppAuthRole
      ? await window.AppAuthRole.fetchUserRole(supabaseClient, user)
      : { role: null, isAdmin: false, canEditMeals: false };
    if (seq !== state.authSyncSeq) return;

    const isFallback = Boolean(roleInfo.fallback);
    const prevUserId = state.user?.id || null;

    state.user = user;
    state.roleFallback = isFallback;
    state.role = isFallback ? null : roleInfo.role;
    state.isAdmin = !isFallback && roleInfo.isAdmin;
    state.canEditMeals = !isFallback && roleInfo.canEditMeals;
    state.authResolved = true;

    if (isFallback) {
      clearUserMealData();
      state.dbMigrationRequired = true;
      setDbWarning('Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행해야 다중 사용자 근로 관리 앱을 사용할 수 있습니다.');
      updateAuthUI();
      notifyOvertimeAuth();
      return;
    }

    if (!state.canEditMeals) {
      clearUserMealData();
      setDbWarning('');
      updateAuthUI();
      notifyOvertimeAuth();
      return;
    }

    if (prevUserId && prevUserId !== user.id) {
      clearUserMealData();
    }

    updateAuthUI();
    notifyOvertimeAuth();

    if (state.loadedUserId !== user.id) {
      clearUserMealData();
      state.loadedUserId = user.id;
      await loadAllMealData(user.id);
    }
  }

  function bindAuth() {
    const btnSignup = document.getElementById('btnSignup');
    const btnLogin = document.getElementById('btnLogin');
    const btnGateLogin = document.getElementById('btnGateLogin');
    const btnGateSignup = document.getElementById('btnGateSignup');
    const btnGateRecheck = document.getElementById('btnGateRecheck');
    const btnGateLogout = document.getElementById('btnGateLogout');
    const btnLogout = document.getElementById('btnLogout');
    const loginDialog = document.getElementById('loginDialog');
    const loginForm = document.getElementById('loginForm');
    const signupDialog = document.getElementById('signupDialog');
    const signupForm = document.getElementById('signupForm');

    const openLogin = () => {
      if (loginDialog && !loginDialog.open) loginDialog.showModal();
    };

    const openSignup = () => {
      if (signupDialog && !signupDialog.open) signupDialog.showModal();
    };

    const handleLogout = async () => {
      if (!supabaseClient) return;
      clearAllUserCaches();
      clearUserMealData();
      window.OvertimeApp?.onLogout?.();
      window.AttendanceApp?.onLogout?.();
      window.PayslipApp?.onLogout?.();
      window.SalesApp?.onLogout?.();
      const { error } = await supabaseClient.auth.signOut();
      if (error) {
        alert('로그아웃 실패: ' + error.message);
      } else {
        showToast('로그아웃되었습니다.');
      }
    };

    if (btnSignup) btnSignup.addEventListener('click', openSignup);
    if (btnLogin) btnLogin.addEventListener('click', openLogin);
    if (btnGateLogin) btnGateLogin.addEventListener('click', openLogin);
    if (btnGateSignup) btnGateSignup.addEventListener('click', openSignup);
    if (btnLogout) btnLogout.addEventListener('click', handleLogout);
    if (btnGateLogout) btnGateLogout.addEventListener('click', handleLogout);

    if (btnGateRecheck) {
      btnGateRecheck.addEventListener('click', async () => {
        if (!supabaseClient) return;
        btnGateRecheck.disabled = true;
        btnGateRecheck.textContent = '확인 중...';
        try {
          const { data, error } = await supabaseClient.auth.getSession();
          if (error) throw error;
          await syncAuthSession(data?.session || null);
          if (!state.canEditMeals && !state.roleFallback) {
            showToast('아직 승인 대기 상태입니다. 관리자에게 승인을 요청해 주세요.');
          }
        } catch (err) {
          alert('권한 확인 실패: ' + err.message);
        } finally {
          btnGateRecheck.disabled = false;
          btnGateRecheck.textContent = '권한 다시 확인';
        }
      });
    }

    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!supabaseClient) return;
        const rawIdentifier = document.getElementById('loginEmail').value;
        const { email, error: normErr } = normalizeAuthEmail(rawIdentifier);
        if (normErr) {
          alert(normErr);
          return;
        }
        const password = document.getElementById('loginPassword').value;
        const submitBtn = document.getElementById('btnSubmitLogin');

        submitBtn.disabled = true;
        submitBtn.textContent = '로그인 중...';

        const { error } = await supabaseClient.auth.signInWithPassword({ email, password });

        submitBtn.disabled = false;
        submitBtn.textContent = '로그인';

        if (error) {
          alert('로그인 실패: ' + error.message);
        } else {
          loginForm.reset();
          loginDialog.close();
          showToast('로그인되었습니다.');
        }
      });
    }

    if (signupForm) {
      signupForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!supabaseClient) return;

        const rawIdentifier = document.getElementById('signupIdentifier').value;
        const { email, error: normErr } = normalizeAuthEmail(rawIdentifier);
        if (normErr) {
          alert(normErr);
          return;
        }

        const displayName = document.getElementById('signupDisplayName').value.trim();
        const password = document.getElementById('signupPassword').value;
        const passwordConfirm = document.getElementById('signupPasswordConfirm').value;

        if (password.length < 6) {
          alert('비밀번호는 6자 이상으로 입력해 주세요.');
          return;
        }
        if (password !== passwordConfirm) {
          alert('비밀번호와 비밀번호 확인이 일치하지 않습니다.');
          return;
        }

        const submitBtn = document.getElementById('btnSubmitSignup');
        submitBtn.disabled = true;
        submitBtn.textContent = '신청 중...';

        try {
          const { data, error } = await supabaseClient.auth.signUp({
            email,
            password,
            options: {
              data: {
                display_name: displayName || formatAccountIdentifier(email)
              }
            }
          });
          if (error) throw error;

          // 이미 존재하는 이메일로 signUp 호출 시 identities가 빈 배열로 반환됨
          if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            alert('이미 등록된 아이디(이메일)입니다. 로그인해 주세요.');
            return;
          }

          signupForm.reset();
          signupDialog.close();

          if (data?.session) {
            alert('회원가입 신청이 완료되었습니다.\n관리자가 [계정 관리]에서 승인하면 본인만의 식비를 기록할 수 있습니다.');
          } else {
            alert('회원가입 신청이 완료되었습니다.\n관리자 승인 후 아이디와 비밀번호로 로그인할 수 있습니다.');
          }
        } catch (err) {
          alert('회원가입 신청 실패: ' + err.message);
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = '가입 신청';
        }
      });
    }

    if (supabaseClient) {
      supabaseClient.auth.onAuthStateChange((event, session) => {
        setTimeout(() => {
          syncAuthSession(session);
        }, 0);
      });
    }
  }

  function updateAuthUI() {
    const userEmailLabel = document.getElementById('userEmailLabel');
    const btnSignup = document.getElementById('btnSignup');
    const btnLogin = document.getElementById('btnLogin');
    const btnLogout = document.getElementById('btnLogout');
    const appModuleBar = document.getElementById('appModuleBar');
    const mealsTabbar = document.getElementById('mealsTabbar');
    const tabAccounts = document.getElementById('tabAccounts');
    const tabOvertimeAccounts = document.getElementById('tabOvertimeAccounts');
    const tabSalesAccounts = document.getElementById('tabSalesAccounts');
    const dailyEntryCard = document.getElementById('dailyEntryCard');
    const btnAddRestaurant = document.getElementById('btnAddRestaurant');

    const authGateCard = document.getElementById('authGateCard');
    const authGateTitle = document.getElementById('authGateTitle');
    const authGateDesc = document.getElementById('authGateDesc');
    const authGateAccount = document.getElementById('authGateAccount');
    const btnGateLogin = document.getElementById('btnGateLogin');
    const btnGateSignup = document.getElementById('btnGateSignup');
    const btnGateRecheck = document.getElementById('btnGateRecheck');
    const btnGateLogout = document.getElementById('btnGateLogout');

    if (state.user) {
      if (btnSignup) btnSignup.hidden = true;
      if (btnLogin) btnLogin.hidden = true;
      if (btnLogout) btnLogout.hidden = false;
      if (userEmailLabel) userEmailLabel.textContent = formatAccountIdentifier(state.user.email || '');
    } else {
      if (btnSignup) btnSignup.hidden = false;
      if (btnLogin) btnLogin.hidden = false;
      if (btnLogout) btnLogout.hidden = true;
      if (userEmailLabel) userEmailLabel.textContent = '';
    }

    if (tabAccounts) {
      tabAccounts.hidden = !state.isAdmin;
    }
    if (tabOvertimeAccounts) {
      tabOvertimeAccounts.hidden = !state.isAdmin;
    }
    if (tabSalesAccounts) {
      tabSalesAccounts.hidden = !state.isAdmin;
    }
    if (!state.isAdmin && state.activeTab === 'accounts') {
      state.activeTab = getDefaultTabForModule(state.activeModule);
    }

    const canAccess = hasMealAccess();
    document.body.classList.toggle('meals-locked', !canAccess);

    if (appModuleBar) appModuleBar.hidden = !canAccess;
    if (mealsTabbar) mealsTabbar.hidden = !canAccess;
    if (dailyEntryCard) dailyEntryCard.hidden = !canAccess;
    if (btnAddRestaurant) btnAddRestaurant.hidden = !canAccess;

    syncModuleBarUI();

    if (authGateCard) {
      authGateCard.hidden = canAccess;
      if (!canAccess) {
        if (!state.authResolved) {
          if (authGateTitle) authGateTitle.textContent = '인증 상태를 확인하는 중...';
          if (authGateDesc) authGateDesc.textContent = '잠시만 기다려 주세요.';
          if (authGateAccount) authGateAccount.hidden = true;
          if (btnGateLogin) btnGateLogin.hidden = true;
          if (btnGateSignup) btnGateSignup.hidden = true;
          if (btnGateRecheck) btnGateRecheck.hidden = true;
          if (btnGateLogout) btnGateLogout.hidden = true;
        } else if (!state.user) {
          if (authGateTitle) authGateTitle.textContent = '로그인이 필요합니다';
          if (authGateDesc) {
            authGateDesc.textContent = '근태/연장근로 · 식비 계산 · 매입매출 데이터는 계정별로 완전히 분리되어 관리됩니다. 본인 계정으로 로그인하거나 회원가입을 신청해 주세요.';
          }
          if (authGateAccount) authGateAccount.hidden = true;
          if (btnGateLogin) btnGateLogin.hidden = false;
          if (btnGateSignup) btnGateSignup.hidden = false;
          if (btnGateRecheck) btnGateRecheck.hidden = true;
          if (btnGateLogout) btnGateLogout.hidden = true;
        } else if (state.roleFallback) {
          if (authGateTitle) authGateTitle.textContent = '데이터베이스 마이그레이션 필요';
          if (authGateDesc) {
            authGateDesc.textContent = '다중 사용자 격리 기능을 사용하려면 Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 먼저 실행해야 합니다.';
          }
          if (authGateAccount) {
            authGateAccount.textContent = `계정: ${formatAccountIdentifier(state.user.email || '')}`;
            authGateAccount.hidden = false;
          }
          if (btnGateLogin) btnGateLogin.hidden = true;
          if (btnGateSignup) btnGateSignup.hidden = true;
          if (btnGateRecheck) btnGateRecheck.hidden = false;
          if (btnGateLogout) btnGateLogout.hidden = false;
        } else {
          if (authGateTitle) authGateTitle.textContent = '관리자 승인 대기 중';
          if (authGateDesc) {
            authGateDesc.textContent = '관리자가 [계정 관리]에서 사용 권한을 승인하면 본인만의 근태/연장근로 · 식비 계산 · 매입매출을 이용할 수 있습니다. 다른 사용자의 데이터에는 접근할 수 없습니다.';
          }
          if (authGateAccount) {
            authGateAccount.textContent = `신청 계정: ${formatAccountIdentifier(state.user.email || '')}`;
            authGateAccount.hidden = false;
          }
          if (btnGateLogin) btnGateLogin.hidden = true;
          if (btnGateSignup) btnGateSignup.hidden = true;
          if (btnGateRecheck) btnGateRecheck.hidden = false;
          if (btnGateLogout) btnGateLogout.hidden = false;
        }
      }
    }

    switchTab(state.activeTab);
    if (canAccess) {
      renderAllViews();
    }
  }

  // ── Supabase 데이터 로딩 (사용자별 필터 + 페이지네이션으로 1,000건 제한 우회) ──
  async function fetchAllRows(tableName, orderSpecs, userId) {
    if (!userId) return [];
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

  async function loadAllMealData(expectedUserId = state.user?.id) {
    if (!supabaseClient || !expectedUserId || !state.canEditMeals || state.roleFallback) {
      clearUserMealData();
      updateAuthUI();
      return;
    }

    const loadSeq = ++state.dataLoadSeq;

    try {
      const [restaurants, menus, entries] = await Promise.all([
        fetchAllRows('meal_restaurants', [
          { column: 'sort_order', ascending: true },
          { column: 'id', ascending: true }
        ], expectedUserId),
        fetchAllRows('meal_menus', [
          { column: 'sort_order', ascending: true },
          { column: 'id', ascending: true }
        ], expectedUserId),
        fetchAllRows('meal_entries', [
          { column: 'meal_date', ascending: false },
          { column: 'id', ascending: false }
        ], expectedUserId)
      ]);

      if (loadSeq !== state.dataLoadSeq || state.user?.id !== expectedUserId) {
        return;
      }

      state.restaurants = restaurants || [];
      state.menus = menus || [];
      state.entries = entries || [];
      state.dbMissingTables = false;
      state.dbMigrationRequired = false;
      setDbWarning('');
      saveLocalCache(expectedUserId);
    } catch (err) {
      if (loadSeq !== state.dataLoadSeq || state.user?.id !== expectedUserId) {
        return;
      }
      console.error('[Meals] Failed to load data:', err);
      const msg = String(err.message || '').toLowerCase();
      const code = String(err.code || '');

      if (code === '42703' || (msg.includes('user_id') && msg.includes('does not exist'))) {
        state.dbMigrationRequired = true;
        clearUserMealData();
        setDbWarning('다중 사용자 DB 마이그레이션이 필요합니다. Supabase SQL Editor에서 최신 scripts/create_meal_tables.sql 을 실행해 주세요.');
      } else if (msg.includes('does not exist') || msg.includes('404') || code === '42P01' || code === 'PGRST205') {
        state.dbMissingTables = true;
        clearUserMealData();
        setDbWarning('Supabase SQL Editor에서 scripts/create_meal_tables.sql 을 실행하면 DB 저장이 활성화됩니다.');
      } else {
        setDbWarning('데이터 조회 중 오류가 발생했습니다: ' + err.message);
        loadLocalCache(expectedUserId);
      }
    }

    renderAllViews();
  }

  // ── 도우미: 식당/메뉴 조회 ──
  function getActiveRestaurants() {
    return state.restaurants.filter((r) => r.is_active !== false);
  }

  function getMenusForRestaurant(restaurantId, { activeOnly = true } = {}) {
    const targetId = Number(restaurantId);
    if (!targetId) return [];
    return state.menus.filter(
      (m) => Number(m.restaurant_id) === targetId && (!activeOnly || m.is_active !== false)
    );
  }

  function getEntryTotalPrice(entry) {
    if (entry.total_price !== undefined && entry.total_price !== null) {
      return Number(entry.total_price) || 0;
    }
    return (Number(entry.unit_price) || 0) * (Number(entry.quantity) || 1);
  }

  function renderAllViews() {
    syncEntrySelects();
    renderDailyView();
    renderSummaryView();
    renderRestaurantsTab();
  }

  // ══════════════════════════════════════════════════════
  // 탭 1: 일일 식비 기록
  // ══════════════════════════════════════════════════════
  function setupDailyEvents() {
    const dailyDateInput = document.getElementById('dailyDateInput');
    const btnPrevDay = document.getElementById('btnPrevDay');
    const btnNextDay = document.getElementById('btnNextDay');
    const btnToday = document.getElementById('btnToday');
    const btnMealLunch = document.getElementById('btnMealLunch');
    const btnMealDinner = document.getElementById('btnMealDinner');
    const restaurantSelect = document.getElementById('entryRestaurantSelect');
    const menuSelect = document.getElementById('entryMenuSelect');
    const qtyInput = document.getElementById('entryQuantityInput');
    const btnQtyMinus = document.getElementById('btnQtyMinus');
    const btnQtyPlus = document.getElementById('btnQtyPlus');
    const dailyEntryForm = document.getElementById('dailyEntryForm');

    if (dailyDateInput) {
      dailyDateInput.value = state.dailyDate;
      dailyDateInput.addEventListener('change', () => {
        if (dailyDateInput.value) {
          state.dailyDate = dailyDateInput.value;
          renderDailyView();
        }
      });
    }

    if (btnPrevDay) {
      btnPrevDay.addEventListener('click', () => {
        state.dailyDate = shiftDateString(state.dailyDate, -1);
        if (dailyDateInput) dailyDateInput.value = state.dailyDate;
        renderDailyView();
      });
    }

    if (btnNextDay) {
      btnNextDay.addEventListener('click', () => {
        state.dailyDate = shiftDateString(state.dailyDate, 1);
        if (dailyDateInput) dailyDateInput.value = state.dailyDate;
        renderDailyView();
      });
    }

    if (btnToday) {
      btnToday.addEventListener('click', () => {
        state.dailyDate = getLocalDateString();
        if (dailyDateInput) dailyDateInput.value = state.dailyDate;
        renderDailyView();
      });
    }

    const setMealType = (type) => {
      state.dailyMealType = type;
      const dailyEntryCard = document.getElementById('dailyEntryCard');
      if (dailyEntryCard) {
        dailyEntryCard.dataset.mealType = type;
      }
      if (btnMealLunch) {
        btnMealLunch.classList.toggle('active', type === 'lunch');
        btnMealLunch.setAttribute('aria-pressed', String(type === 'lunch'));
      }
      if (btnMealDinner) {
        btnMealDinner.classList.toggle('active', type === 'dinner');
        btnMealDinner.setAttribute('aria-pressed', String(type === 'dinner'));
      }
    };

    setMealType(state.dailyMealType);
    if (btnMealLunch) btnMealLunch.addEventListener('click', () => setMealType('lunch'));
    if (btnMealDinner) btnMealDinner.addEventListener('click', () => setMealType('dinner'));

    if (restaurantSelect) {
      restaurantSelect.addEventListener('change', () => {
        state.selectedRestaurantId = restaurantSelect.value;
        state.selectedMenuId = '';
        syncMenuSelect();
        updateLiveCalc();
      });
    }

    if (menuSelect) {
      menuSelect.addEventListener('change', () => {
        state.selectedMenuId = menuSelect.value;
        updateLiveCalc();
      });
    }

    const updateQuantity = (nextQty) => {
      const parsed = Math.max(1, Math.min(999, parseInt(nextQty, 10) || 1));
      state.quantity = parsed;
      if (qtyInput) qtyInput.value = String(parsed);
      document.querySelectorAll('.qty-quick-chips .chip-btn').forEach((chip) => {
        chip.classList.toggle('active', Number(chip.dataset.qty) === parsed);
      });
      updateLiveCalc();
    };

    if (btnQtyMinus) btnQtyMinus.addEventListener('click', () => updateQuantity(state.quantity - 1));
    if (btnQtyPlus) btnQtyPlus.addEventListener('click', () => updateQuantity(state.quantity + 1));
    if (qtyInput) {
      qtyInput.addEventListener('input', () => {
        const raw = parseInt(qtyInput.value, 10);
        if (!Number.isNaN(raw) && raw >= 1) {
          state.quantity = Math.min(999, raw);
          document.querySelectorAll('.qty-quick-chips .chip-btn').forEach((chip) => {
            chip.classList.toggle('active', Number(chip.dataset.qty) === state.quantity);
          });
          updateLiveCalc();
        }
      });
      qtyInput.addEventListener('blur', () => updateQuantity(qtyInput.value));
    }

    document.querySelectorAll('.qty-quick-chips .chip-btn').forEach((chip) => {
      chip.addEventListener('click', () => updateQuantity(chip.dataset.qty));
    });

    // 빠른 식당/메뉴 추가 버튼
    const btnQuickAddRestaurant = document.getElementById('btnQuickAddRestaurant');
    const btnQuickAddMenu = document.getElementById('btnQuickAddMenu');
    if (btnQuickAddRestaurant) {
      btnQuickAddRestaurant.addEventListener('click', () => openRestaurantModal(null));
    }
    if (btnQuickAddMenu) {
      btnQuickAddMenu.addEventListener('click', () => {
        if (state.restaurants.length === 0) {
          showToast('먼저 식당을 추가해 주세요.');
          openRestaurantModal(null);
          return;
        }
        openMenuModal(null, state.selectedRestaurantId || String(state.restaurants[0].id));
      });
    }

    if (dailyEntryForm) {
      dailyEntryForm.addEventListener('submit', handleDailyEntrySubmit);
    }
  }

  function syncEntrySelects() {
    const restaurantSelect = document.getElementById('entryRestaurantSelect');
    if (!restaurantSelect) return;

    const activeRestaurants = getActiveRestaurants();
    const prevValue = state.selectedRestaurantId;

    if (activeRestaurants.length === 0) {
      restaurantSelect.innerHTML = '<option value="">등록된 식당이 없습니다 (+ 식당 추가)</option>';
      state.selectedRestaurantId = '';
    } else {
      restaurantSelect.innerHTML =
        '<option value="">식당을 선택하세요</option>' +
        activeRestaurants
          .map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`)
          .join('');

      const exists = activeRestaurants.some((r) => String(r.id) === String(prevValue));
      if (exists) {
        restaurantSelect.value = String(prevValue);
        state.selectedRestaurantId = String(prevValue);
      } else {
        restaurantSelect.value = '';
        state.selectedRestaurantId = '';
      }
    }

    syncMenuSelect();
    updateLiveCalc();
  }

  function syncMenuSelect() {
    const menuSelect = document.getElementById('entryMenuSelect');
    if (!menuSelect) return;

    if (!state.selectedRestaurantId) {
      menuSelect.innerHTML = '<option value="">먼저 식당을 선택하세요</option>';
      menuSelect.disabled = true;
      state.selectedMenuId = '';
      return;
    }

    const menus = getMenusForRestaurant(state.selectedRestaurantId, { activeOnly: true });
    if (menus.length === 0) {
      menuSelect.innerHTML = '<option value="">등록된 메뉴가 없습니다 (+ 메뉴 추가)</option>';
      menuSelect.disabled = true;
      state.selectedMenuId = '';
      return;
    }

    menuSelect.disabled = false;
    menuSelect.innerHTML =
      '<option value="">메뉴를 선택하세요</option>' +
      menus
        .map((m) => `<option value="${m.id}">${escapeHtml(m.name)} · ${formatWon(m.price)}</option>`)
        .join('');

    const exists = menus.some((m) => String(m.id) === String(state.selectedMenuId));
    if (exists) {
      menuSelect.value = String(state.selectedMenuId);
    } else if (menus.length === 1) {
      menuSelect.value = String(menus[0].id);
      state.selectedMenuId = String(menus[0].id);
    } else {
      menuSelect.value = '';
      state.selectedMenuId = '';
    }
  }

  function updateLiveCalc() {
    const formulaEl = document.getElementById('calcFormulaText');
    const totalEl = document.getElementById('calcTotalText');
    const submitBtn = document.getElementById('btnSubmitEntry');

    const menu = state.menus.find((m) => String(m.id) === String(state.selectedMenuId));
    if (!menu) {
      if (formulaEl) formulaEl.textContent = '식당과 메뉴를 선택하세요';
      if (totalEl) totalEl.textContent = '0원';
      if (submitBtn) submitBtn.disabled = true;
      return;
    }

    const unitPrice = Number(menu.price) || 0;
    const qty = Math.max(1, Number(state.quantity) || 1);
    const total = unitPrice * qty;

    if (formulaEl) formulaEl.textContent = `${menu.name} ${formatWon(unitPrice)} × ${qty}인분`;
    if (totalEl) totalEl.textContent = formatWon(total);
    if (submitBtn) submitBtn.disabled = !state.canEditMeals;
  }

  async function handleDailyEntrySubmit(e) {
    e.preventDefault();
    if (!hasMealAccess() || !supabaseClient) return;

    const restaurant = state.restaurants.find((r) => String(r.id) === String(state.selectedRestaurantId));
    const menu = state.menus.find((m) => String(m.id) === String(state.selectedMenuId));
    if (!restaurant || !menu) {
      showToast('식당과 메뉴를 선택해 주세요.');
      return;
    }

    const memoInput = document.getElementById('entryMemoInput');
    const submitBtn = document.getElementById('btnSubmitEntry');

    const payload = {
      user_id: state.user.id,
      meal_date: state.dailyDate,
      meal_type: state.dailyMealType,
      restaurant_id: restaurant.id,
      menu_id: menu.id,
      restaurant_name: restaurant.name,
      menu_name: menu.name,
      unit_price: Number(menu.price) || 0,
      quantity: Math.max(1, Number(state.quantity) || 1),
      memo: (memoInput?.value || '').trim(),
      recorded_by: state.user.id,
      recorded_by_email: state.user.email || ''
    };

    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    try {
      const { data, error } = await supabaseClient
        .from('meal_entries')
        .insert([payload])
        .select();
      if (error) throw error;

      if (Array.isArray(data) && data[0]) {
        state.entries.unshift(data[0]);
        state.entries.sort((a, b) => (b.meal_date.localeCompare(a.meal_date)) || (b.id - a.id));
        saveLocalCache();
      }

      if (memoInput) memoInput.value = '';
      renderDailyView();
      renderSummaryView();
      showToast(`${payload.restaurant_name} ${payload.menu_name} (${formatWon(payload.unit_price * payload.quantity)}) 기록 완료`);
    } catch (err) {
      console.error('[Meals] Failed to insert entry:', err);
      alert('식비 저장 실패: ' + err.message);
    } finally {
      submitBtn.textContent = '식비 기록 추가';
      updateLiveCalc();
    }
  }

  function renderDailyView() {
    const dateInput = document.getElementById('dailyDateInput');
    const dateDisplay = document.getElementById('dailyDateDisplay');
    const listTitleEl = document.getElementById('dailyListDateTitle');
    const lunchTotalEl = document.getElementById('dailyLunchTotal');
    const dinnerTotalEl = document.getElementById('dailyDinnerTotal');
    const grandTotalEl = document.getElementById('dailyGrandTotal');
    const countEl = document.getElementById('dailyEntriesCount');
    const listEl = document.getElementById('dailyEntriesList');

    if (dateInput && dateInput.value !== state.dailyDate) {
      dateInput.value = state.dailyDate;
    }

    const weekday = getWeekdayLabel(state.dailyDate);
    if (dateDisplay) dateDisplay.textContent = formatKoreanFullDate(state.dailyDate);

    const todayStr = getLocalDateString();
    if (listTitleEl) {
      listTitleEl.textContent = state.dailyDate === todayStr
        ? '오늘'
        : `${state.dailyDate} (${weekday})`;
    }

    const dayEntries = state.entries.filter((item) => item.meal_date === state.dailyDate);
    let lunchTotal = 0;
    let dinnerTotal = 0;

    for (const entry of dayEntries) {
      const amt = getEntryTotalPrice(entry);
      if (entry.meal_type === 'lunch') lunchTotal += amt;
      else dinnerTotal += amt;
    }

    if (lunchTotalEl) lunchTotalEl.textContent = formatWon(lunchTotal);
    if (dinnerTotalEl) dinnerTotalEl.textContent = formatWon(dinnerTotal);
    if (grandTotalEl) grandTotalEl.textContent = formatWon(lunchTotal + dinnerTotal);
    if (countEl) countEl.textContent = `${dayEntries.length}건`;

    if (!listEl) return;

    if (dayEntries.length === 0) {
      listEl.innerHTML = '<div class="empty-inline">이 날짜에 등록된 식비 내역이 없습니다.</div>';
      return;
    }

    // 중식 먼저, 같은 끼니 내에서는 최근 등록/ID 순
    const sorted = [...dayEntries].sort((a, b) => {
      if (a.meal_type !== b.meal_type) return a.meal_type === 'lunch' ? -1 : 1;
      return b.id - a.id;
    });

    listEl.innerHTML = sorted
      .map((entry) => {
        const mealLabel = entry.meal_type === 'lunch' ? '☀️ 중식' : '🌙 석식';
        const mealClass = entry.meal_type === 'lunch' ? 'lunch' : 'dinner';
        const total = getEntryTotalPrice(entry);
        const actionsHtml = state.canEditMeals
          ? `
            <div class="entry-item-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-entry="${entry.id}">수정</button>
              <button type="button" class="btn btn-danger btn-sm" data-delete-entry="${entry.id}">삭제</button>
            </div>
          `
          : '';

        return `
          <article class="entry-item entry-item-${mealClass}">
            <div class="entry-item-top">
              <div class="entry-item-title-wrap">
                <div class="entry-item-headline">
                  <span class="meal-type-badge ${mealClass}">${mealLabel}</span>
                  <span class="entry-restaurant-name">${escapeHtml(entry.restaurant_name)}</span>
                </div>
                <div class="entry-menu-detail">
                  ${escapeHtml(entry.menu_name)} · ${formatWon(entry.unit_price)} × ${entry.quantity}인분
                </div>
                ${entry.memo ? `<div class="entry-memo-text">메모: ${escapeHtml(entry.memo)}</div>` : ''}
              </div>
              <strong class="entry-item-amount">${formatWon(total)}</strong>
            </div>
            ${actionsHtml}
          </article>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-edit-entry]').forEach((btn) => {
      btn.addEventListener('click', () => openEditEntryModal(Number(btn.dataset.editEntry)));
    });
    listEl.querySelectorAll('[data-delete-entry]').forEach((btn) => {
      btn.addEventListener('click', () => deleteEntry(Number(btn.dataset.deleteEntry)));
    });
  }

  // ══════════════════════════════════════════════════════
  // 탭 2: 기간 정산 · 내역 조회
  // ══════════════════════════════════════════════════════
  function setupSummaryEvents() {
    const btnModeMonth = document.getElementById('btnModeMonth');
    const btnModeRange = document.getElementById('btnModeRange');
    const monthControlWrap = document.getElementById('monthControlWrap');
    const rangeControlWrap = document.getElementById('rangeControlWrap');
    const summaryMonthInput = document.getElementById('summaryMonthInput');
    const btnPrevMonth = document.getElementById('btnPrevMonth');
    const btnNextMonth = document.getElementById('btnNextMonth');
    const btnThisMonth = document.getElementById('btnThisMonth');
    const startInput = document.getElementById('summaryStartDate');
    const endInput = document.getElementById('summaryEndDate');
    const restaurantFilter = document.getElementById('summaryRestaurantFilter');
    const mealTypeFilter = document.getElementById('summaryMealTypeFilter');
    const btnResetRestaurantFilter = document.getElementById('btnResetRestaurantFilter');
    const btnCopySettlement = document.getElementById('btnCopySettlement');
    const btnExportCsv = document.getElementById('btnExportCsv');
    const btnPrintSummary = document.getElementById('btnPrintSummary');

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
      if (monthControlWrap) monthControlWrap.hidden = mode !== 'month';
      if (rangeControlWrap) rangeControlWrap.hidden = mode !== 'range';
      renderSummaryView();
    };

    if (btnModeMonth) btnModeMonth.addEventListener('click', () => setRangeMode('month'));
    if (btnModeRange) btnModeRange.addEventListener('click', () => setRangeMode('range'));

    if (summaryMonthInput) {
      summaryMonthInput.value = state.summaryMonth;
      summaryMonthInput.addEventListener('change', () => {
        if (summaryMonthInput.value) {
          state.summaryMonth = summaryMonthInput.value;
          renderSummaryView();
        }
      });
    }

    if (btnPrevMonth) {
      btnPrevMonth.addEventListener('click', () => {
        state.summaryMonth = shiftMonthString(state.summaryMonth, -1);
        if (summaryMonthInput) summaryMonthInput.value = state.summaryMonth;
        renderSummaryView();
      });
    }

    if (btnNextMonth) {
      btnNextMonth.addEventListener('click', () => {
        state.summaryMonth = shiftMonthString(state.summaryMonth, 1);
        if (summaryMonthInput) summaryMonthInput.value = state.summaryMonth;
        renderSummaryView();
      });
    }

    if (btnThisMonth) {
      btnThisMonth.addEventListener('click', () => {
        state.summaryMonth = getLocalMonthString();
        if (summaryMonthInput) summaryMonthInput.value = state.summaryMonth;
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

    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset;
        const today = new Date();
        if (preset === 'this_month') {
          const bounds = getMonthBounds(getLocalMonthString(today));
          state.summaryStartDate = bounds.start;
          state.summaryEndDate = bounds.end;
        } else if (preset === 'last_month') {
          const bounds = getMonthBounds(shiftMonthString(getLocalMonthString(today), -1));
          state.summaryStartDate = bounds.start;
          state.summaryEndDate = bounds.end;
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

    if (restaurantFilter) {
      restaurantFilter.addEventListener('change', () => {
        state.summaryRestaurantFilter = restaurantFilter.value;
        renderSummaryView();
      });
    }

    if (mealTypeFilter) {
      mealTypeFilter.addEventListener('change', () => {
        state.summaryMealTypeFilter = mealTypeFilter.value;
        renderSummaryView();
      });
    }

    if (btnResetRestaurantFilter) {
      btnResetRestaurantFilter.addEventListener('click', () => {
        state.summaryRestaurantFilter = 'all';
        if (restaurantFilter) restaurantFilter.value = 'all';
        renderSummaryView();
      });
    }

    if (btnCopySettlement) btnCopySettlement.addEventListener('click', copySettlementText);
    if (btnExportCsv) btnExportCsv.addEventListener('click', exportSummaryCsv);
    if (btnPrintSummary) btnPrintSummary.addEventListener('click', () => window.print());

    const selectAllCheckbox = document.getElementById('summarySelectAllCheckbox');
    const btnToggleSelectAll = document.getElementById('btnToggleSelectAllEntries');
    const btnOpenBulkPrice = document.getElementById('btnOpenBulkPriceModal');

    const toggleSelectAllVisible = (forceSelect) => {
      const { filteredEntries } = getSummaryDatasets();
      const allSelected =
        filteredEntries.length > 0 &&
        filteredEntries.every((item) => state.selectedSummaryEntryIds.has(Number(item.id)));
      const shouldSelect = typeof forceSelect === 'boolean' ? forceSelect : !allSelected;

      state.selectedSummaryEntryIds.clear();
      if (shouldSelect) {
        filteredEntries.forEach((item) => state.selectedSummaryEntryIds.add(Number(item.id)));
      }

      const tbody = document.getElementById('summaryEntriesTableBody');
      if (tbody) {
        tbody.querySelectorAll('[data-select-entry]').forEach((cb) => {
          const checked = shouldSelect && state.selectedSummaryEntryIds.has(Number(cb.dataset.selectEntry));
          cb.checked = checked;
          const row = cb.closest('tr');
          if (row) row.classList.toggle('selected-entry-row', checked);
        });
      }
      syncSummarySelectionUI(filteredEntries);
    };

    if (selectAllCheckbox) {
      selectAllCheckbox.addEventListener('change', () => {
        toggleSelectAllVisible(selectAllCheckbox.checked);
      });
    }
    if (btnToggleSelectAll) {
      btnToggleSelectAll.addEventListener('click', () => {
        toggleSelectAllVisible();
      });
    }
    if (btnOpenBulkPrice) {
      btnOpenBulkPrice.addEventListener('click', openBulkPriceModal);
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

  function getSummaryDatasets() {
    const range = getCurrentDateRange();

    // 1. 기간 내 전체 항목 (구분 필터만 적용 — 식당별 정산 테이블은 전체 식당 비교를 위해 유지)
    const periodEntries = state.entries.filter((e) => {
      if (e.meal_date < range.start || e.meal_date > range.end) return false;
      if (state.summaryMealTypeFilter !== 'all' && e.meal_type !== state.summaryMealTypeFilter) return false;
      return true;
    });

    // 2. 식당 필터까지 반영된 최종 표시 항목
    const filteredEntries = periodEntries.filter((e) => {
      if (state.summaryRestaurantFilter === 'all') return true;
      return `name:${e.restaurant_name}` === state.summaryRestaurantFilter;
    });

    return { range, periodEntries, filteredEntries };
  }

  function syncSummaryRestaurantFilterOptions(periodEntries) {
    const select = document.getElementById('summaryRestaurantFilter');
    if (!select) return;

    const names = new Set();
    state.restaurants.forEach((r) => names.add(r.name));
    periodEntries.forEach((e) => {
      if (e.restaurant_name) names.add(e.restaurant_name);
    });

    const sortedNames = Array.from(names).sort((a, b) => a.localeCompare(b, 'ko'));
    const prev = state.summaryRestaurantFilter;

    select.innerHTML =
      '<option value="all">전체 식당</option>' +
      sortedNames
        .map((name) => `<option value="name:${escapeHtml(name)}">${escapeHtml(name)}</option>`)
        .join('');

    if (prev !== 'all' && sortedNames.some((n) => `name:${n}` === prev)) {
      select.value = prev;
    } else {
      select.value = 'all';
      state.summaryRestaurantFilter = 'all';
    }
  }

  function renderSummaryView() {
    const { range, periodEntries } = getSummaryDatasets();
    syncSummaryRestaurantFilterOptions(periodEntries);

    // sync 후 재계산
    const { filteredEntries } = getSummaryDatasets();

    const periodTextEl = document.getElementById('summaryPeriodText');
    const printPeriodLabel = document.getElementById('printPeriodLabel');
    const totalAmountEl = document.getElementById('summaryTotalAmount');
    const daysCountEl = document.getElementById('summaryDaysCount');
    const countServingsEl = document.getElementById('summaryCountServings');
    const lunchAmountEl = document.getElementById('summaryLunchAmount');
    const dinnerAmountEl = document.getElementById('summaryDinnerAmount');
    const btnResetFilter = document.getElementById('btnResetRestaurantFilter');

    const filterSuffix = state.summaryRestaurantFilter !== 'all'
      ? ` · ${state.summaryRestaurantFilter.replace(/^name:/, '')}`
      : '';
    const accountLabel = state.user?.email ? formatAccountIdentifier(state.user.email) : '';
    const accountSuffix = accountLabel ? ` · 계정: ${accountLabel}` : '';
    if (periodTextEl) periodTextEl.textContent = `${range.label}${filterSuffix}`;
    if (printPeriodLabel) printPeriodLabel.textContent = `정산 기간: ${range.label}${filterSuffix}${accountSuffix}`;
    if (btnResetFilter) btnResetFilter.hidden = state.summaryRestaurantFilter === 'all';

    // KPI 집계 (현재 필터 기준)
    const uniqueDays = new Set();
    let totalAmount = 0;
    let lunchAmount = 0;
    let dinnerAmount = 0;
    let totalServings = 0;

    for (const entry of filteredEntries) {
      const amt = getEntryTotalPrice(entry);
      uniqueDays.add(entry.meal_date);
      totalAmount += amt;
      totalServings += Number(entry.quantity) || 1;
      if (entry.meal_type === 'lunch') lunchAmount += amt;
      else dinnerAmount += amt;
    }

    if (totalAmountEl) totalAmountEl.textContent = formatWon(totalAmount);
    if (daysCountEl) daysCountEl.textContent = `${uniqueDays.size}일`;
    if (countServingsEl) countServingsEl.textContent = `${filteredEntries.length}건 · ${totalServings}인분`;
    if (lunchAmountEl) lunchAmountEl.textContent = formatWon(lunchAmount);
    if (dinnerAmountEl) dinnerAmountEl.textContent = formatWon(dinnerAmount);

    renderSettlementTable(periodEntries);
    renderSummaryEntriesTable(filteredEntries);
  }

  function buildSettlementGroups(entries) {
    const noteByName = new Map();
    state.restaurants.forEach((r) => {
      if (r.note) noteByName.set(r.name, r.note);
    });

    const groups = new Map();
    for (const entry of entries) {
      const name = entry.restaurant_name || '미지정 식당';
      if (!groups.has(name)) {
        groups.set(name, {
          name,
          note: noteByName.get(name) || '',
          lunchAmount: 0,
          dinnerAmount: 0,
          count: 0,
          servings: 0,
          total: 0
        });
      }
      const g = groups.get(name);
      const amt = getEntryTotalPrice(entry);
      if (entry.meal_type === 'lunch') g.lunchAmount += amt;
      else g.dinnerAmount += amt;
      g.count += 1;
      g.servings += Number(entry.quantity) || 1;
      g.total += amt;
    }

    return Array.from(groups.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ko'));
  }

  function renderSettlementTable(periodEntries) {
    const emptyEl = document.getElementById('settlementEmptyState');
    const wrapEl = document.getElementById('settlementTableWrap');
    const tbody = document.getElementById('settlementTableBody');
    const tfoot = document.getElementById('settlementTableFoot');
    if (!tbody || !tfoot || !wrapEl || !emptyEl) return;

    const groups = buildSettlementGroups(periodEntries);
    if (groups.length === 0) {
      emptyEl.hidden = false;
      wrapEl.hidden = true;
      tbody.innerHTML = '';
      tfoot.innerHTML = '';
      return;
    }

    emptyEl.hidden = true;
    wrapEl.hidden = false;

    let sumLunch = 0;
    let sumDinner = 0;
    let sumCount = 0;
    let sumServings = 0;
    let sumTotal = 0;

    tbody.innerHTML = groups
      .map((g) => {
        sumLunch += g.lunchAmount;
        sumDinner += g.dinnerAmount;
        sumCount += g.count;
        sumServings += g.servings;
        sumTotal += g.total;

        const isSelected = state.summaryRestaurantFilter === `name:${g.name}`;
        return `
          <tr class="settlement-row${isSelected ? ' selected-filter' : ''}" data-settlement-name="${escapeHtml(g.name)}">
            <th scope="row">
              ${escapeHtml(g.name)}
              ${g.note ? `<span class="restaurant-note-sub">${escapeHtml(g.note)}</span>` : ''}
            </th>
            <td class="num-col">${formatWon(g.lunchAmount)}</td>
            <td class="num-col">${formatWon(g.dinnerAmount)}</td>
            <td class="num-col">${g.count}건 · ${g.servings}인분</td>
            <td class="num-col total-cell">${formatWon(g.total)}</td>
          </tr>
        `;
      })
      .join('');

    tfoot.innerHTML = `
      <tr>
        <th scope="row">전체 합계 (${groups.length}곳)</th>
        <td class="num-col">${formatWon(sumLunch)}</td>
        <td class="num-col">${formatWon(sumDinner)}</td>
        <td class="num-col">${sumCount}건 · ${sumServings}인분</td>
        <td class="num-col total-cell">${formatWon(sumTotal)}</td>
      </tr>
    `;

    tbody.querySelectorAll('[data-settlement-name]').forEach((row) => {
      row.addEventListener('click', () => {
        const key = `name:${row.dataset.settlementName}`;
        state.summaryRestaurantFilter = state.summaryRestaurantFilter === key ? 'all' : key;
        const filterSelect = document.getElementById('summaryRestaurantFilter');
        if (filterSelect) filterSelect.value = state.summaryRestaurantFilter;
        renderSummaryView();
      });
    });
  }

  function formatSignedWon(diff) {
    const num = Math.round(Number(diff) || 0);
    if (num > 0) return `+${formatWon(num)}`;
    if (num < 0) return `-${formatWon(Math.abs(num))}`;
    return '변동 없음';
  }

  function summarizePriceChange(entries, newUnitPrice) {
    const targetPrice = Math.max(0, Math.round(Number(newUnitPrice) || 0));
    let servings = 0;
    let beforeTotal = 0;
    let afterTotal = 0;
    let changedCount = 0;

    for (const entry of entries) {
      const qty = Math.max(1, Number(entry.quantity) || 1);
      const currentTotal = getEntryTotalPrice(entry);
      servings += qty;
      beforeTotal += currentTotal;
      afterTotal += targetPrice * qty;
      if (Number(entry.unit_price) !== targetPrice) {
        changedCount += 1;
      }
    }

    return {
      count: entries.length,
      changedCount,
      servings,
      beforeTotal,
      afterTotal,
      diff: afterTotal - beforeTotal
    };
  }

  function renderBulkPreviewHtml(summary, { emptyText = '변경할 내역이 없습니다.', newUnitPrice = 0 } = {}) {
    if (!summary || summary.changedCount === 0) {
      return `<span class="bulk-preview-empty">${escapeHtml(emptyText)}</span>`;
    }

    const diffClass = summary.diff > 0 ? ' is-plus' : summary.diff < 0 ? ' is-minus' : '';
    return `
      <div><strong>변경 대상:</strong> ${summary.changedCount}건 (${summary.servings}인분) → 단가 <strong>${formatWon(newUnitPrice)}</strong></div>
      <div>
        <strong>합계 변화:</strong> ${formatWon(summary.beforeTotal)} → <strong>${formatWon(summary.afterTotal)}</strong>
        <span class="bulk-preview-diff${diffClass}">(${formatSignedWon(summary.diff)})</span>
      </div>
    `;
  }

  async function bulkUpdateEntryUnitPrices(entryIds, newUnitPrice) {
    if (!hasMealAccess() || !supabaseClient) {
      throw new Error('식비 기록 권한이 없습니다.');
    }

    const uniqueIds = Array.from(
      new Set(entryIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
    );
    if (uniqueIds.length === 0) {
      return { updatedCount: 0 };
    }

    const cleanPrice = Math.max(0, Math.round(Number(newUnitPrice) || 0));
    const nowIso = new Date().toISOString();
    const chunkSize = 200;
    const updatedById = new Map();

    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const { data, error } = await supabaseClient
        .from('meal_entries')
        .update({ unit_price: cleanPrice, updated_at: nowIso })
        .in('id', chunk)
        .eq('user_id', state.user.id)
        .select();
      if (error) throw error;

      if (Array.isArray(data)) {
        data.forEach((row) => updatedById.set(Number(row.id), row));
      }
    }

    if (updatedById.size === 0) {
      throw new Error('본인이 작성한 식비 내역만 일괄 수정할 수 있습니다.');
    }

    state.entries = state.entries.map((item) => updatedById.get(Number(item.id)) || item);
    state.entries.sort((a, b) => (b.meal_date.localeCompare(a.meal_date)) || (b.id - a.id));
    saveLocalCache();

    return { updatedCount: updatedById.size };
  }

  function syncSummarySelectionUI(visibleEntries) {
    const bulkBar = document.getElementById('summaryBulkBar');
    const selectAllCheckbox = document.getElementById('summarySelectAllCheckbox');
    const btnToggleSelectAll = document.getElementById('btnToggleSelectAllEntries');
    const statusEl = document.getElementById('summarySelectedStatus');
    const btnOpenBulkPrice = document.getElementById('btnOpenBulkPriceModal');

    const visibleList = Array.isArray(visibleEntries) ? visibleEntries : [];
    const canBulkEdit = hasMealAccess() && visibleList.length > 0;

    if (bulkBar) bulkBar.hidden = !canBulkEdit;
    if (selectAllCheckbox) selectAllCheckbox.hidden = !hasMealAccess();

    const selectedItems = visibleList.filter((e) => state.selectedSummaryEntryIds.has(Number(e.id)));
    const selectedCount = selectedItems.length;
    const allSelected = visibleList.length > 0 && selectedCount === visibleList.length;

    if (selectAllCheckbox) {
      selectAllCheckbox.checked = allSelected;
      selectAllCheckbox.indeterminate = selectedCount > 0 && !allSelected;
    }

    if (btnToggleSelectAll) {
      btnToggleSelectAll.textContent = allSelected ? '선택 해제' : '전체 선택';
    }

    if (statusEl) {
      if (selectedCount > 0) {
        const selectedTotal = selectedItems.reduce((sum, item) => sum + getEntryTotalPrice(item), 0);
        statusEl.textContent = `${selectedCount}건 선택됨 (합계 ${formatWon(selectedTotal)})`;
      } else {
        statusEl.textContent = '수정할 내역을 체크하여 선택하세요';
      }
    }

    if (btnOpenBulkPrice) {
      btnOpenBulkPrice.disabled = selectedCount === 0;
    }
  }

  function getSelectedSummaryEntries() {
    const { filteredEntries } = getSummaryDatasets();
    return filteredEntries.filter((e) => state.selectedSummaryEntryIds.has(Number(e.id)));
  }

  function setupBulkPriceModal() {
    const form = document.getElementById('bulkPriceForm');
    const priceInput = document.getElementById('bulkPriceNewUnitPrice');
    const btnUseMenuPrice = document.getElementById('btnBulkUseMenuPrice');

    if (priceInput) {
      priceInput.addEventListener('input', updateBulkPricePreview);
    }
    if (btnUseMenuPrice) {
      btnUseMenuPrice.addEventListener('click', () => {
        if (priceInput && btnUseMenuPrice.dataset.menuPrice !== undefined) {
          setCurrencyInputValue(priceInput, btnUseMenuPrice.dataset.menuPrice);
          updateBulkPricePreview();
        }
      });
    }
    if (form) {
      form.addEventListener('submit', handleBulkPriceSubmit);
    }
  }

  function openBulkPriceModal() {
    if (!hasMealAccess()) return;
    const selectedEntries = getSelectedSummaryEntries();
    if (selectedEntries.length === 0) {
      showToast('먼저 수정할 식비 내역을 선택해 주세요.');
      return;
    }

    const summaryEl = document.getElementById('bulkPriceTargetSummary');
    const multiWarnEl = document.getElementById('bulkPriceMultiMenuWarn');
    const btnUseMenuPrice = document.getElementById('btnBulkUseMenuPrice');
    const priceInput = document.getElementById('bulkPriceNewUnitPrice');
    const dialog = document.getElementById('bulkPriceDialog');

    const totalServings = selectedEntries.reduce((acc, e) => acc + (Number(e.quantity) || 1), 0);
    const currentTotal = selectedEntries.reduce((acc, e) => acc + getEntryTotalPrice(e), 0);
    const uniqueMenuKeys = new Set(selectedEntries.map((e) => `${e.restaurant_name}::${e.menu_name}`));
    const uniqueMenuIds = new Set(
      selectedEntries.map((e) => (e.menu_id ? Number(e.menu_id) : null)).filter(Boolean)
    );

    const matchedMenu =
      uniqueMenuIds.size === 1 && selectedEntries.every((e) => Number(e.menu_id) === Number(selectedEntries[0].menu_id))
        ? state.menus.find((m) => Number(m.id) === Number(selectedEntries[0].menu_id))
        : null;

    if (summaryEl) {
      const labelSuffix = uniqueMenuKeys.size === 1
        ? ` · <strong>${escapeHtml(selectedEntries[0].restaurant_name)} - ${escapeHtml(selectedEntries[0].menu_name)}</strong>`
        : ` · ${uniqueMenuKeys.size}종 메뉴`;
      summaryEl.innerHTML =
        `선택 내역 <strong>${selectedEntries.length}건</strong> (${totalServings}인분)${labelSuffix}<br>` +
        `현재 합계: <strong>${formatWon(currentTotal)}</strong>`;
    }

    if (multiWarnEl) {
      multiWarnEl.hidden = uniqueMenuKeys.size <= 1;
    }

    if (btnUseMenuPrice) {
      if (matchedMenu) {
        btnUseMenuPrice.hidden = false;
        btnUseMenuPrice.dataset.menuPrice = String(matchedMenu.price);
        btnUseMenuPrice.textContent = `현재 메뉴 가격 (${formatWon(matchedMenu.price)}) 적용`;
      } else {
        btnUseMenuPrice.hidden = true;
        delete btnUseMenuPrice.dataset.menuPrice;
      }
    }

    if (priceInput) {
      setCurrencyInputValue(
        priceInput,
        matchedMenu ? matchedMenu.price : (Number(selectedEntries[0].unit_price) || 0)
      );
    }

    updateBulkPricePreview();
    if (dialog && !dialog.open) dialog.showModal();
    if (priceInput) {
      priceInput.focus();
      priceInput.select();
    }
  }

  function updateBulkPricePreview() {
    const priceInput = document.getElementById('bulkPriceNewUnitPrice');
    const previewEl = document.getElementById('bulkPriceCalcPreview');
    if (!priceInput || !previewEl) return;

    const rawDigits = String(priceInput.value || '').replace(/[^\d]/g, '');
    if (rawDigits === '') {
      previewEl.innerHTML = '<span class="bulk-preview-empty">새 단가를 입력하면 변경 결과를 미리 확인할 수 있습니다.</span>';
      return;
    }

    const newUnitPrice = parseCurrencyInput(priceInput.value);
    const selectedEntries = getSelectedSummaryEntries();
    const summary = summarizePriceChange(selectedEntries, newUnitPrice);

    previewEl.innerHTML = renderBulkPreviewHtml(summary, {
      emptyText: '선택한 내역이 모두 이미 입력한 단가와 동일합니다.',
      newUnitPrice
    });
  }

  async function handleBulkPriceSubmit(e) {
    e.preventDefault();
    if (!hasMealAccess() || !supabaseClient) return;

    const selectedEntries = getSelectedSummaryEntries();
    if (selectedEntries.length === 0) {
      showToast('선택된 식비 내역이 없습니다.');
      return;
    }

    const priceInput = document.getElementById('bulkPriceNewUnitPrice');
    const newUnitPrice = parseCurrencyInput(priceInput?.value);
    const changedEntries = selectedEntries.filter((item) => Number(item.unit_price) !== newUnitPrice);

    if (changedEntries.length === 0) {
      showToast('이미 모든 선택 내역이 해당 단가입니다.');
      return;
    }

    const submitBtn = document.getElementById('btnSubmitBulkPrice');
    submitBtn.disabled = true;
    submitBtn.textContent = '적용 중...';

    try {
      const { updatedCount } = await bulkUpdateEntryUnitPrices(
        changedEntries.map((item) => item.id),
        newUnitPrice
      );

      state.selectedSummaryEntryIds.clear();
      const dialog = document.getElementById('bulkPriceDialog');
      if (dialog?.open) dialog.close();

      renderAllViews();
      showToast(`${updatedCount}건의 식비 단가를 ${formatWon(newUnitPrice)}으로 일괄 수정했습니다.`);
    } catch (err) {
      console.error('[Meals] Bulk price update failed:', err);
      alert('일괄 단가 수정 실패: ' + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '단가 일괄 적용';
    }
  }

  function renderSummaryEntriesTable(entries) {
    const countEl = document.getElementById('summaryEntriesCount');
    const emptyEl = document.getElementById('summaryEntriesEmpty');
    const wrapEl = document.getElementById('entriesTableWrap');
    const tbody = document.getElementById('summaryEntriesTableBody');
    const tfoot = document.getElementById('summaryEntriesTableFoot');

    const visibleIds = new Set(entries.map((e) => Number(e.id)));
    for (const id of Array.from(state.selectedSummaryEntryIds)) {
      if (!visibleIds.has(id)) state.selectedSummaryEntryIds.delete(id);
    }

    if (countEl) countEl.textContent = `${entries.length}건`;
    if (!tbody || !tfoot || !wrapEl || !emptyEl) return;

    if (entries.length === 0) {
      emptyEl.hidden = false;
      wrapEl.hidden = true;
      tbody.innerHTML = '';
      tfoot.innerHTML = '';
      syncSummarySelectionUI([]);
      return;
    }

    emptyEl.hidden = true;
    wrapEl.hidden = false;

    // 날짜 오름차순(정산서 가독성), 같은 날은 중식 -> 석식 -> id 순
    const sorted = [...entries].sort((a, b) => {
      if (a.meal_date !== b.meal_date) return a.meal_date.localeCompare(b.meal_date);
      if (a.meal_type !== b.meal_type) return a.meal_type === 'lunch' ? -1 : 1;
      return a.id - b.id;
    });

    // 날짜별 그룹화하여 일일 소계 표시
    const byDate = new Map();
    let grandServings = 0;
    let grandTotal = 0;

    for (const item of sorted) {
      if (!byDate.has(item.meal_date)) byDate.set(item.meal_date, []);
      byDate.get(item.meal_date).push(item);
      grandServings += Number(item.quantity) || 1;
      grandTotal += getEntryTotalPrice(item);
    }

    const canEdit = hasMealAccess();
    const rowsHtml = [];
    for (const [dateStr, dayList] of byDate.entries()) {
      const weekday = getWeekdayLabel(dateStr);
      let dayTotal = 0;
      let dayServings = 0;

      for (const entry of dayList) {
        const amt = getEntryTotalPrice(entry);
        dayTotal += amt;
        dayServings += Number(entry.quantity) || 1;

        const isSelected = canEdit && state.selectedSummaryEntryIds.has(Number(entry.id));
        const mealLabel = entry.meal_type === 'lunch' ? '☀️ 중식' : '🌙 석식';
        const mealClass = entry.meal_type === 'lunch' ? 'lunch' : 'dinner';
        const manageCell = state.canEditMeals
          ? `
            <td class="action-col no-print">
              <button type="button" class="btn btn-secondary btn-sm" data-summary-edit="${entry.id}">수정</button>
              <button type="button" class="btn btn-danger btn-sm" data-summary-delete="${entry.id}">삭제</button>
            </td>
          `
          : '<td class="action-col no-print" data-empty="true">-</td>';

        const dateCell = canEdit
          ? `
            <label class="entry-select-label">
              <input type="checkbox" class="entry-select-checkbox no-print" data-select-entry="${entry.id}" ${isSelected ? 'checked' : ''} aria-label="${dateStr} ${escapeHtml(entry.restaurant_name)} ${escapeHtml(entry.menu_name)} 선택">
              <span>${dateStr} (${weekday})</span>
            </label>
          `
          : `${dateStr} (${weekday})`;

        rowsHtml.push(`
          <tr class="${isSelected ? 'selected-entry-row' : ''}">
            <th scope="row">${dateCell}</th>
            <td><span class="meal-type-badge ${mealClass}">${mealLabel}</span></td>
            <td>${escapeHtml(entry.restaurant_name)}</td>
            <td>${escapeHtml(entry.menu_name)}</td>
            <td class="num-col">${formatWon(entry.unit_price)}</td>
            <td class="num-col">${entry.quantity}인분</td>
            <td class="num-col total-cell">${formatWon(amt)}</td>
            <td ${entry.memo ? '' : 'data-empty="true"'}>${entry.memo ? escapeHtml(entry.memo) : '-'}</td>
            ${manageCell}
          </tr>
        `);
      }

      if (dayList.length > 1) {
        rowsHtml.push(`
          <tr class="day-subtotal-row">
            <td colspan="5">${dateStr} (${weekday}) 일일 소계</td>
            <td class="num-col">${dayServings}인분</td>
            <td class="num-col">${formatWon(dayTotal)}</td>
            <td colspan="2" class="empty-mobile-cell"></td>
          </tr>
        `);
      }
    }

    tbody.innerHTML = rowsHtml.join('');
    tfoot.innerHTML = `
      <tr>
        <th scope="row" colspan="5">기간 총 합계 (${sorted.length}건)</th>
        <td class="num-col">${grandServings}인분</td>
        <td class="num-col total-cell">${formatWon(grandTotal)}</td>
        <td colspan="2" class="empty-mobile-cell"></td>
      </tr>
    `;

    tbody.querySelectorAll('[data-select-entry]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.selectEntry);
        if (cb.checked) {
          state.selectedSummaryEntryIds.add(id);
        } else {
          state.selectedSummaryEntryIds.delete(id);
        }
        const row = cb.closest('tr');
        if (row) row.classList.toggle('selected-entry-row', cb.checked);
        syncSummarySelectionUI(sorted);
      });
    });

    tbody.querySelectorAll('[data-summary-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openEditEntryModal(Number(btn.dataset.summaryEdit)));
    });
    tbody.querySelectorAll('[data-summary-delete]').forEach((btn) => {
      btn.addEventListener('click', () => deleteEntry(Number(btn.dataset.summaryDelete)));
    });

    syncSummarySelectionUI(sorted);
  }

  async function copySettlementText() {
    const { range, periodEntries, filteredEntries } = getSummaryDatasets();
    if (filteredEntries.length === 0) {
      showToast('복사할 식비 내역이 없습니다.');
      return;
    }

    const groups = buildSettlementGroups(
      state.summaryRestaurantFilter === 'all' ? periodEntries : filteredEntries
    );
    const total = filteredEntries.reduce((acc, e) => acc + getEntryTotalPrice(e), 0);
    const accountLabel = state.user?.email ? formatAccountIdentifier(state.user.email) : '';
    const accountTag = accountLabel ? ` (${accountLabel})` : '';

    const lines = [
      `[식비 정산 내역${accountTag}] ${range.label}`,
      `총 합계: ${formatWon(total)} (${filteredEntries.length}건)`,
      '',
      '■ 식당별 지급 금액'
    ];
    groups.forEach((g) => {
      const note = g.note ? ` (${g.note})` : '';
      lines.push(`- ${g.name}${note}: ${formatWon(g.total)} (${g.count}건, ${g.servings}인분)`);
    });

    lines.push('', '■ 상세 내역');
    const sorted = [...filteredEntries].sort((a, b) => a.meal_date.localeCompare(b.meal_date) || a.id - b.id);
    sorted.forEach((e) => {
      const meal = e.meal_type === 'lunch' ? '중식' : '석식';
      const memo = e.memo ? ` [${e.memo}]` : '';
      lines.push(`${e.meal_date} ${meal} | ${e.restaurant_name} · ${e.menu_name} (${formatWon(e.unit_price)}×${e.quantity}) = ${formatWon(getEntryTotalPrice(e))}${memo}`);
    });

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('정산 내역을 클립보드에 복사했습니다.');
    } catch (_) {
      alert(lines.join('\n'));
    }
  }

  function exportSummaryCsv() {
    const { range, filteredEntries } = getSummaryDatasets();
    if (filteredEntries.length === 0) {
      showToast('내보낼 식비 내역이 없습니다.');
      return;
    }

    const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const header = ['날짜', '요일', '구분', '식당', '메뉴', '단가', '인분', '금액', '메모'];
    const sorted = [...filteredEntries].sort((a, b) => a.meal_date.localeCompare(b.meal_date) || a.id - b.id);
    const rows = sorted.map((e) => [
      e.meal_date,
      getWeekdayLabel(e.meal_date),
      e.meal_type === 'lunch' ? '중식' : '석식',
      e.restaurant_name,
      e.menu_name,
      e.unit_price,
      e.quantity,
      getEntryTotalPrice(e),
      e.memo || ''
    ]);

    const csvText = '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `meal-settlement-${range.start}-to-${range.end}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('CSV 파일을 다운로드했습니다.');
  }

  // ══════════════════════════════════════════════════════
  // 식비 내역 수정 / 삭제
  // ══════════════════════════════════════════════════════
  function setupEditEntryModal() {
    const dialog = document.getElementById('editEntryDialog');
    const form = document.getElementById('editEntryForm');
    const restaurantSelect = document.getElementById('editEntryRestaurantSelect');
    const menuSelect = document.getElementById('editEntryMenuSelect');
    const priceInput = document.getElementById('editEntryUnitPrice');
    const qtyInput = document.getElementById('editEntryQuantity');
    const btnDelete = document.getElementById('btnDeleteFromEditModal');

    if (restaurantSelect) {
      restaurantSelect.addEventListener('change', () => {
        populateEditEntryMenus(restaurantSelect.value, '');
        updateEditModalCalc();
      });
    }

    if (menuSelect) {
      menuSelect.addEventListener('change', () => {
        const menu = state.menus.find((m) => String(m.id) === String(menuSelect.value));
        if (menu && priceInput) {
          setCurrencyInputValue(priceInput, menu.price);
        }
        updateEditModalCalc();
      });
    }

    if (priceInput) priceInput.addEventListener('input', updateEditModalCalc);
    if (qtyInput) qtyInput.addEventListener('input', updateEditModalCalc);

    if (btnDelete) {
      btnDelete.addEventListener('click', async () => {
        const id = Number(document.getElementById('editEntryId').value);
        if (!id) return;
        const ok = await deleteEntry(id);
        if (ok && dialog?.open) dialog.close();
      });
    }

    if (form) {
      form.addEventListener('submit', handleEditEntrySubmit);
    }
  }

  function populateEditEntryMenus(restaurantValue, selectedMenuValue, fallbackMenuName = '') {
    const menuSelect = document.getElementById('editEntryMenuSelect');
    if (!menuSelect) return;

    if (String(restaurantValue).startsWith('snapshot:')) {
      menuSelect.innerHTML = `<option value="snapshot:${escapeHtml(fallbackMenuName)}">${escapeHtml(fallbackMenuName)} (기존 기록)</option>`;
      menuSelect.value = `snapshot:${fallbackMenuName}`;
      return;
    }

    const menus = getMenusForRestaurant(restaurantValue, { activeOnly: false });
    let optionsHtml = menus
      .map((m) => `<option value="${m.id}">${escapeHtml(m.name)} (${formatWon(m.price)})</option>`)
      .join('');

    const hasMatch = selectedMenuValue && menus.some((m) => String(m.id) === String(selectedMenuValue));
    if (!hasMatch && fallbackMenuName) {
      optionsHtml = `<option value="snapshot:${escapeHtml(fallbackMenuName)}">${escapeHtml(fallbackMenuName)} (기존 기록)</option>` + optionsHtml;
    }

    if (!optionsHtml) {
      optionsHtml = '<option value="">등록된 메뉴 없음</option>';
    }

    menuSelect.innerHTML = optionsHtml;
    if (hasMatch) {
      menuSelect.value = String(selectedMenuValue);
    } else if (fallbackMenuName) {
      menuSelect.value = `snapshot:${fallbackMenuName}`;
    }
  }

  function openEditEntryModal(entryId) {
    if (!state.canEditMeals) return;
    const entry = state.entries.find((e) => Number(e.id) === Number(entryId));
    if (!entry) return;

    document.getElementById('editEntryId').value = String(entry.id);
    document.getElementById('editEntryDate').value = entry.meal_date;
    document.getElementById('editEntryMealType').value = entry.meal_type;
    setCurrencyInputValue(document.getElementById('editEntryUnitPrice'), entry.unit_price);
    document.getElementById('editEntryQuantity').value = String(entry.quantity);
    document.getElementById('editEntryMemo').value = entry.memo || '';

    const restSelect = document.getElementById('editEntryRestaurantSelect');
    let restOptions = state.restaurants
      .map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`)
      .join('');

    const matchedRest = state.restaurants.find(
      (r) => String(r.id) === String(entry.restaurant_id) || r.name === entry.restaurant_name
    );

    if (!matchedRest) {
      restOptions = `<option value="snapshot:${escapeHtml(entry.restaurant_name)}">${escapeHtml(entry.restaurant_name)} (기존 기록)</option>` + restOptions;
      restSelect.innerHTML = restOptions;
      restSelect.value = `snapshot:${entry.restaurant_name}`;
    } else {
      restSelect.innerHTML = restOptions;
      restSelect.value = String(matchedRest.id);
    }

    populateEditEntryMenus(restSelect.value, entry.menu_id || '', entry.menu_name);
    updateEditModalCalc();

    const dialog = document.getElementById('editEntryDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function updateEditModalCalc() {
    const unitPrice = parseCurrencyInput(document.getElementById('editEntryUnitPrice')?.value);
    const quantity = Math.max(1, parseInt(document.getElementById('editEntryQuantity').value, 10) || 1);
    document.getElementById('editCalcFormula').textContent = `${formatWon(unitPrice)} × ${quantity}인분`;
    document.getElementById('editCalcTotal').textContent = formatWon(unitPrice * quantity);
  }

  async function handleEditEntrySubmit(e) {
    e.preventDefault();
    if (!hasMealAccess() || !supabaseClient) return;

    const id = Number(document.getElementById('editEntryId').value);
    const restVal = document.getElementById('editEntryRestaurantSelect').value;
    const menuVal = document.getElementById('editEntryMenuSelect').value;

    let restaurantId = null;
    let restaurantName = '';
    if (restVal.startsWith('snapshot:')) {
      restaurantName = restVal.slice('snapshot:'.length);
    } else {
      const rest = state.restaurants.find((r) => String(r.id) === restVal);
      if (rest) {
        restaurantId = rest.id;
        restaurantName = rest.name;
      }
    }

    let menuId = null;
    let menuName = '';
    if (menuVal.startsWith('snapshot:')) {
      menuName = menuVal.slice('snapshot:'.length);
    } else {
      const menu = state.menus.find((m) => String(m.id) === menuVal);
      if (menu) {
        menuId = menu.id;
        menuName = menu.name;
      }
    }

    const payload = {
      meal_date: document.getElementById('editEntryDate').value,
      meal_type: document.getElementById('editEntryMealType').value,
      restaurant_id: restaurantId,
      menu_id: menuId,
      restaurant_name: restaurantName,
      menu_name: menuName,
      unit_price: parseCurrencyInput(document.getElementById('editEntryUnitPrice')?.value),
      quantity: Math.max(1, parseInt(document.getElementById('editEntryQuantity').value, 10) || 1),
      memo: document.getElementById('editEntryMemo').value.trim(),
      updated_at: new Date().toISOString()
    };

    const submitBtn = document.getElementById('btnSubmitEditEntry');
    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    try {
      const { data, error } = await supabaseClient
        .from('meal_entries')
        .update(payload)
        .eq('id', id)
        .eq('user_id', state.user.id)
        .select();
      if (error) throw error;
      if (!Array.isArray(data) || !data[0]) {
        throw new Error('본인이 작성한 식비 내역만 수정할 수 있습니다.');
      }

      const idx = state.entries.findIndex((item) => Number(item.id) === id);
      if (idx !== -1) {
        state.entries[idx] = data[0];
        state.entries.sort((a, b) => (b.meal_date.localeCompare(a.meal_date)) || (b.id - a.id));
        saveLocalCache();
      }

      document.getElementById('editEntryDialog').close();
      renderDailyView();
      renderSummaryView();
      showToast('식비 내역을 수정했습니다.');
    } catch (err) {
      console.error('[Meals] Update entry failed:', err);
      alert('수정 실패: ' + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '수정 저장';
    }
  }

  async function deleteEntry(entryId) {
    if (!hasMealAccess() || !supabaseClient) return false;
    const entry = state.entries.find((e) => Number(e.id) === Number(entryId));
    if (!entry) return false;

    const ok = confirm(`'${entry.meal_date} ${entry.restaurant_name} - ${entry.menu_name}' 내역을 삭제하시겠습니까?`);
    if (!ok) return false;

    try {
      const { data, error } = await supabaseClient
        .from('meal_entries')
        .delete()
        .eq('id', entryId)
        .eq('user_id', state.user.id)
        .select('id');
      if (error) throw error;
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('본인이 작성한 식비 내역만 삭제할 수 있습니다.');
      }

      state.entries = state.entries.filter((e) => Number(e.id) !== Number(entryId));
      saveLocalCache();
      renderDailyView();
      renderSummaryView();
      showToast('식비 내역을 삭제했습니다.');
      return true;
    } catch (err) {
      console.error('[Meals] Delete entry failed:', err);
      alert('삭제 실패: ' + err.message);
      return false;
    }
  }

  // ══════════════════════════════════════════════════════
  // 탭 3: 식당 · 메뉴 관리
  // ══════════════════════════════════════════════════════
  function setupRestaurantAndMenuModals() {
    const btnAddRestaurant = document.getElementById('btnAddRestaurant');
    const restaurantForm = document.getElementById('restaurantForm');
    const menuForm = document.getElementById('menuForm');

    if (btnAddRestaurant) {
      btnAddRestaurant.addEventListener('click', () => openRestaurantModal(null));
    }
    if (restaurantForm) {
      restaurantForm.addEventListener('submit', handleRestaurantSubmit);
    }
    if (menuForm) {
      menuForm.addEventListener('submit', handleMenuSubmit);
    }

    const syncInputs = [
      { id: 'menuPriceInput', evt: 'input' },
      { id: 'menuSyncEntriesCheckbox', evt: 'change' },
      { id: 'menuSyncScopeSelect', evt: 'change' },
      { id: 'menuSyncStartDate', evt: 'change' },
      { id: 'menuSyncEndDate', evt: 'change' },
      { id: 'menuSyncOnlyOldPrice', evt: 'change' }
    ];
    syncInputs.forEach(({ id, evt }) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(evt, updateMenuBulkSyncUI);
    });
  }

  function openRestaurantModal(restaurantId = null) {
    if (!state.canEditMeals) return;
    const dialog = document.getElementById('restaurantDialog');
    const titleEl = document.getElementById('restaurantDialogTitle');
    const idInput = document.getElementById('restaurantEditId');
    const nameInput = document.getElementById('restaurantNameInput');
    const noteInput = document.getElementById('restaurantNoteInput');
    const activeInput = document.getElementById('restaurantActiveInput');

    if (restaurantId) {
      const rest = state.restaurants.find((r) => Number(r.id) === Number(restaurantId));
      if (!rest) return;
      titleEl.textContent = '✏️ 식당 수정';
      idInput.value = String(rest.id);
      nameInput.value = rest.name || '';
      noteInput.value = rest.note || '';
      activeInput.checked = rest.is_active !== false;
    } else {
      titleEl.textContent = '🏪 식당 추가';
      idInput.value = '';
      nameInput.value = '';
      noteInput.value = '';
      activeInput.checked = true;
    }

    if (dialog && !dialog.open) dialog.showModal();
    nameInput.focus();
  }

  async function handleRestaurantSubmit(e) {
    e.preventDefault();
    if (!hasMealAccess() || !supabaseClient) return;

    const editId = document.getElementById('restaurantEditId').value;
    const name = document.getElementById('restaurantNameInput').value.trim();
    const note = document.getElementById('restaurantNoteInput').value.trim();
    const isActive = document.getElementById('restaurantActiveInput').checked;
    const submitBtn = document.getElementById('btnSubmitRestaurant');

    if (!name) return;

    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    try {
      if (editId) {
        const { data, error } = await supabaseClient
          .from('meal_restaurants')
          .update({ name, note, is_active: isActive, updated_at: new Date().toISOString() })
          .eq('id', Number(editId))
          .eq('user_id', state.user.id)
          .select();
        if (error) throw error;
        if (!Array.isArray(data) || !data[0]) {
          throw new Error('본인이 등록한 식당만 수정할 수 있습니다.');
        }
        const idx = state.restaurants.findIndex((r) => Number(r.id) === Number(editId));
        if (idx !== -1) state.restaurants[idx] = data[0];
        showToast(`'${name}' 식당 정보를 수정했습니다.`);
      } else {
        const nextOrder = state.restaurants.reduce((max, r) => Math.max(max, Number(r.sort_order) || 0), 0) + 1;
        const { data, error } = await supabaseClient
          .from('meal_restaurants')
          .insert([{ user_id: state.user.id, name, note, is_active: isActive, sort_order: nextOrder }])
          .select();
        if (error) throw error;
        if (Array.isArray(data) && data[0]) {
          state.restaurants.push(data[0]);
          if (data[0].is_active !== false) {
            state.selectedRestaurantId = String(data[0].id);
          }
        }
        showToast(`'${name}' 식당을 추가했습니다.`);
      }

      saveLocalCache();
      document.getElementById('restaurantDialog').close();
      renderAllViews();
    } catch (err) {
      console.error('[Meals] Save restaurant failed:', err);
      const msg = err?.code === '23505'
        ? `'${name}' 식당은 이미 등록되어 있습니다.`
        : err.message;
      alert('식당 저장 실패: ' + msg);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '저장';
    }
  }

  async function deleteRestaurant(restaurantId) {
    if (!hasMealAccess() || !supabaseClient) return;
    const rest = state.restaurants.find((r) => Number(r.id) === Number(restaurantId));
    if (!rest) return;

    const menuCount = getMenusForRestaurant(restaurantId, { activeOnly: false }).length;
    const msg = menuCount > 0
      ? `'${rest.name}' 식당과 등록된 메뉴 ${menuCount}개를 모두 삭제하시겠습니까?\n(기존 식비 내역 금액은 보존됩니다.)`
      : `'${rest.name}' 식당을 삭제하시겠습니까?`;
    if (!confirm(msg)) return;

    try {
      const { data, error } = await supabaseClient
        .from('meal_restaurants')
        .delete()
        .eq('id', restaurantId)
        .eq('user_id', state.user.id)
        .select('id');
      if (error) throw error;
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('본인이 등록한 식당만 삭제할 수 있습니다.');
      }

      state.restaurants = state.restaurants.filter((r) => Number(r.id) !== Number(restaurantId));
      state.menus = state.menus.filter((m) => Number(m.restaurant_id) !== Number(restaurantId));
      if (String(state.selectedRestaurantId) === String(restaurantId)) {
        state.selectedRestaurantId = '';
        state.selectedMenuId = '';
      }
      saveLocalCache();
      renderAllViews();
      showToast(`'${rest.name}' 식당을 삭제했습니다.`);
    } catch (err) {
      console.error('[Meals] Delete restaurant failed:', err);
      alert('식당 삭제 실패: ' + err.message);
    }
  }

  function getMenuBulkSyncTargets(menuId, originalPrice, newPrice) {
    const targetMenuId = Number(menuId);
    if (!targetMenuId) return [];

    const scope = document.getElementById('menuSyncScopeSelect')?.value || 'all';
    const startDate = document.getElementById('menuSyncStartDate')?.value || '';
    const endDate = document.getElementById('menuSyncEndDate')?.value || '';
    const onlyOldPrice = document.getElementById('menuSyncOnlyOldPrice')?.checked !== false;
    const monthBounds = getMonthBounds(getLocalMonthString());
    const cleanNewPrice = Math.max(0, Math.round(Number(newPrice) || 0));
    const cleanOldPrice = Math.max(0, Math.round(Number(originalPrice) || 0));

    return state.entries.filter((entry) => {
      if (Number(entry.menu_id) !== targetMenuId) return false;
      if (Number(entry.unit_price) === cleanNewPrice) return false;

      if (scope === 'this_month') {
        if (entry.meal_date < monthBounds.start || entry.meal_date > monthBounds.end) return false;
      } else if (scope === 'from_date') {
        if (startDate && entry.meal_date < startDate) return false;
      } else if (scope === 'range') {
        if (startDate && entry.meal_date < startDate) return false;
        if (endDate && entry.meal_date > endDate) return false;
      }

      if (cleanNewPrice !== cleanOldPrice && onlyOldPrice) {
        if (Number(entry.unit_price) !== cleanOldPrice) return false;
      }

      return true;
    });
  }

  function updateMenuBulkSyncUI() {
    const editId = Number(document.getElementById('menuEditId')?.value);
    const bulkSection = document.getElementById('menuBulkSyncSection');
    if (!bulkSection || !editId) {
      if (bulkSection) bulkSection.hidden = true;
      return;
    }

    const menuEntries = state.entries.filter((e) => Number(e.menu_id) === editId);
    if (menuEntries.length === 0) {
      bulkSection.hidden = true;
      return;
    }
    bulkSection.hidden = false;

    const rawDigits = String(document.getElementById('menuPriceInput')?.value ?? '').replace(/[^\d]/g, '');
    const newPrice = rawDigits === ''
      ? (Number(state.editingMenuOriginalPrice) || 0)
      : parseCurrencyInput(rawDigits);
    const originalPrice = Number(state.editingMenuOriginalPrice) || 0;

    const hintEl = document.getElementById('menuSyncHint');
    const syncCheckbox = document.getElementById('menuSyncEntriesCheckbox');
    const optionsEl = document.getElementById('menuSyncOptions');
    const scope = document.getElementById('menuSyncScopeSelect')?.value || 'all';
    const dateWrap = document.getElementById('menuSyncDateWrap');
    const endDateWrap = document.getElementById('menuSyncEndDateWrap');
    const subcheckRow = bulkSection.querySelector('.bulk-sync-subcheck');
    const onlyOldLabel = document.getElementById('menuSyncOnlyOldPriceLabel');
    const previewEl = document.getElementById('menuSyncPreview');

    const mismatchAllCount = menuEntries.filter((e) => Number(e.unit_price) !== newPrice).length;
    if (hintEl) {
      hintEl.textContent = mismatchAllCount > 0
        ? `이 메뉴의 기존 기록 ${menuEntries.length}건 중 ${mismatchAllCount}건의 단가가 ${formatWon(newPrice)}과 다릅니다.`
        : `이 메뉴의 모든 기존 기록(${menuEntries.length}건)이 이미 ${formatWon(newPrice)}입니다.`;
    }

    const syncEnabled = Boolean(syncCheckbox?.checked);
    if (optionsEl) optionsEl.hidden = !syncEnabled;
    if (!syncEnabled) return;

    if (dateWrap) dateWrap.hidden = scope !== 'from_date' && scope !== 'range';
    if (endDateWrap) endDateWrap.hidden = scope !== 'range';

    const priceChanged = newPrice !== originalPrice;
    if (subcheckRow) subcheckRow.hidden = !priceChanged;
    if (onlyOldLabel && priceChanged) {
      onlyOldLabel.textContent = `기존 단가(${formatWon(originalPrice)})와 일치하는 내역만 변경`;
    }

    const targets = getMenuBulkSyncTargets(editId, originalPrice, newPrice);
    const summary = summarizePriceChange(targets, newPrice);
    if (previewEl) {
      previewEl.innerHTML = renderBulkPreviewHtml(summary, {
        emptyText: '선택한 조건에서 변경할 기존 식비 내역이 없습니다.',
        newUnitPrice: newPrice
      });
    }
  }

  function openMenuModal(menuId = null, defaultRestaurantId = '') {
    if (!state.canEditMeals) return;
    const dialog = document.getElementById('menuDialog');
    const titleEl = document.getElementById('menuDialogTitle');
    const idInput = document.getElementById('menuEditId');
    const restSelect = document.getElementById('menuRestaurantSelect');
    const nameInput = document.getElementById('menuNameInput');
    const priceInput = document.getElementById('menuPriceInput');
    const activeInput = document.getElementById('menuActiveInput');
    const syncCheckbox = document.getElementById('menuSyncEntriesCheckbox');
    const syncScopeSelect = document.getElementById('menuSyncScopeSelect');
    const syncStartInput = document.getElementById('menuSyncStartDate');
    const syncEndInput = document.getElementById('menuSyncEndDate');
    const syncOnlyOldInput = document.getElementById('menuSyncOnlyOldPrice');

    restSelect.innerHTML = state.restaurants
      .map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`)
      .join('');

    if (syncCheckbox) syncCheckbox.checked = false;
    if (syncScopeSelect) syncScopeSelect.value = 'all';
    if (syncStartInput) syncStartInput.value = getMonthBounds(getLocalMonthString()).start;
    if (syncEndInput) syncEndInput.value = getLocalDateString();
    if (syncOnlyOldInput) syncOnlyOldInput.checked = true;

    if (menuId) {
      const menu = state.menus.find((m) => Number(m.id) === Number(menuId));
      if (!menu) return;
      state.editingMenuOriginalPrice = Number(menu.price) || 0;
      titleEl.textContent = '✏️ 메뉴 수정';
      idInput.value = String(menu.id);
      restSelect.value = String(menu.restaurant_id);
      nameInput.value = menu.name || '';
      setCurrencyInputValue(priceInput, menu.price ?? 0);
      activeInput.checked = menu.is_active !== false;
    } else {
      state.editingMenuOriginalPrice = null;
      titleEl.textContent = '🍲 메뉴 추가';
      idInput.value = '';
      if (defaultRestaurantId) restSelect.value = String(defaultRestaurantId);
      nameInput.value = '';
      setCurrencyInputValue(priceInput, '', { allowEmpty: true });
      activeInput.checked = true;
    }

    updateMenuBulkSyncUI();
    if (dialog && !dialog.open) dialog.showModal();
    nameInput.focus();
  }

  async function handleMenuSubmit(e) {
    e.preventDefault();
    if (!hasMealAccess() || !supabaseClient) return;

    const editId = document.getElementById('menuEditId').value;
    const restaurantId = Number(document.getElementById('menuRestaurantSelect').value);
    const name = document.getElementById('menuNameInput').value.trim();
    const price = parseCurrencyInput(document.getElementById('menuPriceInput')?.value);
    const isActive = document.getElementById('menuActiveInput').checked;
    const syncEnabled = Boolean(document.getElementById('menuSyncEntriesCheckbox')?.checked);
    const submitBtn = document.getElementById('btnSubmitMenu');

    if (!restaurantId || !name) return;

    let syncTargets = [];
    if (editId && syncEnabled) {
      syncTargets = getMenuBulkSyncTargets(Number(editId), state.editingMenuOriginalPrice, price);
      if (syncTargets.length > 0) {
        const summary = summarizePriceChange(syncTargets, price);
        const ok = confirm(
          `메뉴 가격을 저장하고 기존 식비 내역 ${summary.changedCount}건(${summary.servings}인분)의 단가를 ${formatWon(price)}으로 일괄 수정하시겠습니까?\n` +
          `합계: ${formatWon(summary.beforeTotal)} → ${formatWon(summary.afterTotal)} (${formatSignedWon(summary.diff)})`
        );
        if (!ok) return;
      }
    }

    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    try {
      if (editId) {
        const { data, error } = await supabaseClient
          .from('meal_menus')
          .update({
            restaurant_id: restaurantId,
            name,
            price,
            is_active: isActive,
            updated_at: new Date().toISOString()
          })
          .eq('id', Number(editId))
          .eq('user_id', state.user.id)
          .select();
        if (error) throw error;
        if (!Array.isArray(data) || !data[0]) {
          throw new Error('본인이 등록한 메뉴만 수정할 수 있습니다.');
        }
        const idx = state.menus.findIndex((m) => Number(m.id) === Number(editId));
        if (idx !== -1) state.menus[idx] = data[0];

        if (syncTargets.length > 0) {
          try {
            const { updatedCount } = await bulkUpdateEntryUnitPrices(
              syncTargets.map((item) => item.id),
              price
            );
            showToast(`'${name}' 메뉴 수정 및 기존 내역 ${updatedCount}건 단가 일괄 반영 완료`);
          } catch (bulkErr) {
            console.error('[Meals] Bulk sync entries failed after menu save:', bulkErr);
            saveLocalCache();
            document.getElementById('menuDialog').close();
            renderAllViews();
            alert(
              `메뉴 가격은 저장되었으나 기존 식비 내역 일괄 수정에 실패했습니다: ${bulkErr.message}\n` +
              '메뉴 수정 또는 기간 정산에서 다시 일괄 수정해 주세요.'
            );
            return;
          }
        } else {
          showToast(`'${name}' 메뉴를 수정했습니다.`);
        }
      } else {
        const nextOrder = state.menus.reduce((max, m) => Math.max(max, Number(m.sort_order) || 0), 0) + 1;
        const { data, error } = await supabaseClient
          .from('meal_menus')
          .insert([{ user_id: state.user.id, restaurant_id: restaurantId, name, price, is_active: isActive, sort_order: nextOrder }])
          .select();
        if (error) throw error;
        if (Array.isArray(data) && data[0]) {
          state.menus.push(data[0]);
          if (String(state.selectedRestaurantId) === String(restaurantId) && data[0].is_active !== false) {
            state.selectedMenuId = String(data[0].id);
          }
        }
        showToast(`'${name}' (${formatWon(price)}) 메뉴를 추가했습니다.`);
      }

      saveLocalCache();
      document.getElementById('menuDialog').close();
      renderAllViews();
    } catch (err) {
      console.error('[Meals] Save menu failed:', err);
      const msg = err?.code === '23505'
        ? `해당 식당에 '${name}' 메뉴가 이미 있습니다.`
        : err.message;
      alert('메뉴 저장 실패: ' + msg);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '저장';
    }
  }

  async function deleteMenu(menuId) {
    if (!hasMealAccess() || !supabaseClient) return;
    const menu = state.menus.find((m) => Number(m.id) === Number(menuId));
    if (!menu) return;

    if (!confirm(`'${menu.name}' 메뉴를 삭제하시겠습니까?\n(기존 식비 내역 금액은 보존됩니다.)`)) return;

    try {
      const { data, error } = await supabaseClient
        .from('meal_menus')
        .delete()
        .eq('id', menuId)
        .eq('user_id', state.user.id)
        .select('id');
      if (error) throw error;
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('본인이 등록한 메뉴만 삭제할 수 있습니다.');
      }

      state.menus = state.menus.filter((m) => Number(m.id) !== Number(menuId));
      if (String(state.selectedMenuId) === String(menuId)) {
        state.selectedMenuId = '';
      }
      saveLocalCache();
      renderAllViews();
      showToast(`'${menu.name}' 메뉴를 삭제했습니다.`);
    } catch (err) {
      console.error('[Meals] Delete menu failed:', err);
      alert('메뉴 삭제 실패: ' + err.message);
    }
  }

  function renderRestaurantsTab() {
    const container = document.getElementById('restaurantsList');
    if (!container) return;

    if (state.restaurants.length === 0) {
      container.innerHTML = `
        <div class="meals-card empty-inline">
          등록된 식당이 없습니다.${state.canEditMeals ? ' 상단의 <strong>+ 식당 추가</strong> 버튼을 눌러 식당과 메뉴를 등록하세요.' : ''}
        </div>
      `;
      return;
    }

    container.innerHTML = state.restaurants
      .map((rest) => {
        const menus = getMenusForRestaurant(rest.id, { activeOnly: false });
        const menuListHtml = menus.length === 0
          ? '<div class="empty-inline" style="padding: 14px 8px;">등록된 메뉴가 없습니다.</div>'
          : menus
              .map((m) => {
                const inactiveBadge = m.is_active === false ? ' <span class="status-tag">숨김</span>' : '';
                const mismatchCount = state.entries.filter(
                  (e) => Number(e.menu_id) === Number(m.id) && Number(e.unit_price) !== Number(m.price)
                ).length;
                const mismatchBadge = mismatchCount > 0
                  ? `<span class="status-tag status-tag-warn">단가 다른 내역 ${mismatchCount}건</span>`
                  : '';
                const menuActions = state.canEditMeals
                  ? `
                    <div class="menu-row-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-menu="${m.id}">수정</button>
                      <button type="button" class="btn btn-danger btn-sm" data-delete-menu="${m.id}">삭제</button>
                    </div>
                  `
                  : '';
                return `
                  <div class="menu-row">
                    <div class="menu-row-info">
                      <span class="menu-row-name">${escapeHtml(m.name)}${inactiveBadge}</span>
                      <div class="menu-row-meta">
                        <span class="menu-row-price">${formatWon(m.price)}</span>
                        ${mismatchBadge}
                      </div>
                    </div>
                    ${menuActions}
                  </div>
                `;
              })
              .join('');

        const restInactiveBadge = rest.is_active === false ? '<span class="status-tag">숨김</span>' : '';
        const restActions = state.canEditMeals
          ? `
            <div class="restaurant-card-actions">
              <button type="button" class="btn btn-primary btn-sm" data-add-menu="${rest.id}">+ 메뉴 추가</button>
              <button type="button" class="btn btn-secondary btn-sm" data-edit-rest="${rest.id}">식당 수정</button>
              <button type="button" class="btn btn-danger btn-sm" data-delete-rest="${rest.id}">삭제</button>
            </div>
          `
          : '';

        return `
          <article class="restaurant-card">
            <div class="restaurant-card-head">
              <div>
                <div class="restaurant-card-title">
                  <h3>${escapeHtml(rest.name)}</h3>
                  ${restInactiveBadge}
                </div>
                ${rest.note ? `<p class="card-subtitle">${escapeHtml(rest.note)}</p>` : ''}
              </div>
              ${restActions}
            </div>
            <div class="menu-list">${menuListHtml}</div>
          </article>
        `;
      })
      .join('');

    container.querySelectorAll('[data-add-menu]').forEach((btn) => {
      btn.addEventListener('click', () => openMenuModal(null, btn.dataset.addMenu));
    });
    container.querySelectorAll('[data-edit-rest]').forEach((btn) => {
      btn.addEventListener('click', () => openRestaurantModal(Number(btn.dataset.editRest)));
    });
    container.querySelectorAll('[data-delete-rest]').forEach((btn) => {
      btn.addEventListener('click', () => deleteRestaurant(Number(btn.dataset.deleteRest)));
    });
    container.querySelectorAll('[data-edit-menu]').forEach((btn) => {
      btn.addEventListener('click', () => openMenuModal(Number(btn.dataset.editMenu)));
    });
    container.querySelectorAll('[data-delete-menu]').forEach((btn) => {
      btn.addEventListener('click', () => deleteMenu(Number(btn.dataset.deleteMenu)));
    });
  }

  // ══════════════════════════════════════════════════════
  // 탭 4: 하위 계정 관리 (관리자 전용)
  // ══════════════════════════════════════════════════════
  function setupAccountEvents() {
    const btnRefresh = document.getElementById('btnRefreshAccounts');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', loadAuthUsers);
    }
  }

  async function loadAuthUsers() {
    if (!state.isAdmin || !supabaseClient) return;
    const listWrap = document.getElementById('accountsListWrap');
    if (listWrap) listWrap.innerHTML = '<div class="empty-inline">계정 목록을 불러오는 중...</div>';

    try {
      const { data, error } = await supabaseClient.rpc('admin_list_auth_users');
      if (error) throw error;

      state.authUsers = Array.isArray(data) ? data : [];
      state.accountsLoaded = true;
      renderAccountsList();
    } catch (err) {
      console.error('[Meals] Failed to load auth users:', err);
      if (listWrap) {
        listWrap.innerHTML = `<div class="empty-inline">계정 목록 조회 실패: ${escapeHtml(err.message)}</div>`;
      }
    }
  }

  function renderAccountsList() {
    const listWrap = document.getElementById('accountsListWrap');
    if (!listWrap) return;

    if (state.authUsers.length === 0) {
      listWrap.innerHTML = '<div class="empty-inline">등록된 계정이 없습니다.</div>';
      return;
    }

    listWrap.innerHTML = state.authUsers
      .map((u) => {
        const isSelf = state.user && u.user_id === state.user.id;
        const shortId = formatAccountIdentifier(u.email);
        const emailLabel = shortId !== u.email
          ? `${escapeHtml(shortId)} <span class="card-subtitle">(${escapeHtml(u.email)})</span>`
          : escapeHtml(u.email);

        let roleBadge = '<span class="role-badge role-pending">승인 대기</span>';
        if (u.role === 'admin') {
          roleBadge = '<span class="role-badge role-admin">관리자</span>';
        } else if (u.role === 'meal_editor') {
          roleBadge = '<span class="role-badge role-editor">근로 관리</span>';
        }

        const controlsHtml = u.role === 'admin'
          ? `<span class="card-subtitle">${isSelf ? '현재 로그인한 관리자 계정' : '전체 앱 관리자 계정'}</span>`
          : `
            <div class="account-controls">
              <input type="text" class="form-control" data-account-name="${escapeHtml(u.email)}" value="${escapeHtml(u.display_name || '')}" placeholder="표시 이름 (예: 직원1)">
              ${
                u.role === 'meal_editor'
                  ? `<button type="button" class="btn btn-primary btn-sm" data-grant-email="${escapeHtml(u.email)}">이름 저장</button>
                     <button type="button" class="btn btn-danger btn-sm" data-revoke-email="${escapeHtml(u.email)}">권한 해제</button>`
                  : `<button type="button" class="btn btn-primary btn-sm" data-grant-email="${escapeHtml(u.email)}">승인 (근로 관리 부여)</button>`
              }
            </div>
          `;

        return `
          <div class="account-row">
            <div class="account-row-top">
              <span class="account-email">${emailLabel}</span>
              ${roleBadge}
            </div>
            ${controlsHtml}
          </div>
        `;
      })
      .join('');

    listWrap.querySelectorAll('[data-grant-email]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const email = btn.dataset.grantEmail;
        const nameInput = listWrap.querySelector(`[data-account-name="${CSS.escape(email)}"]`);
        setAccountRole(email, 'meal_editor', nameInput ? nameInput.value.trim() : '');
      });
    });

    listWrap.querySelectorAll('[data-revoke-email]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const email = btn.dataset.revokeEmail;
        if (confirm(`'${email}' 계정의 식비 기록 권한을 해제하시겠습니까?`)) {
          setAccountRole(email, 'none', '');
        }
      });
    });
  }

  async function setAccountRole(email, role, displayName) {
    if (!state.isAdmin || !supabaseClient) return;
    try {
      const { error } = await supabaseClient.rpc('admin_set_user_role', {
        p_email: email,
        p_role: role,
        p_display_name: displayName
      });
      if (error) throw error;

      showToast(role === 'meal_editor' ? `'${email}'에 식비 권한을 부여했습니다.` : `'${email}' 권한을 해제했습니다.`);
      await loadAuthUsers();
    } catch (err) {
      console.error('[Meals] Set role failed:', err);
      alert('권한 변경 실패: ' + err.message);
    }
  }

  // ── 외부 모듈(overtime.js) 공유 컨텍스트 ──
  window.WorkAppContext = {
    getSupabaseClient: () => supabaseClient,
    getAuthState: getSharedAuthState,
    showToast,
    setDbWarning,
    formatWon,
    formatSignedWon,
    parseCurrencyInput,
    formatCurrencyInput,
    setCurrencyInputValue,
    escapeHtml,
    formatAccountIdentifier,
    getLocalDateString,
    getLocalMonthString,
    getMonthBounds,
    shiftDateString,
    shiftMonthString,
    getWeekdayLabel
  };

  // ── 초기화 ──
  window.addEventListener('DOMContentLoaded', () => {
    try {
      localStorage.removeItem(LEGACY_CACHE_KEY);
    } catch (_) {}

    setupCurrencyInputs();
    setupDialogs();
    setupModuleSwitcher();
    setupTabs();
    bindAuth();
    setupDailyEvents();
    setupSummaryEvents();
    setupBulkPriceModal();
    setupEditEntryModal();
    setupRestaurantAndMenuModals();
    setupAccountEvents();

    if (!supabaseClient) {
      state.authResolved = true;
      setDbWarning('Supabase 클라이언트를 불러오지 못했습니다. 네트워크 연결을 확인한 뒤 새로고침하세요.');
    }
    updateAuthUI();
  });
})();
