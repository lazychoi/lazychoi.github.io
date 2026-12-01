/* ══════════════════════════════════════════════════════
   sales-cash.js — 입출금 관리 · 계좌 잔액 · 미수금/미지급금 정산
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const app = () => window.SalesApp;
  const st = () => app().state;

  let cashFormFlow = 'in';

  function getFilteredCashEntries() {
    const s = st();
    let start = s.cashStartDate || app().getMonthBounds(app().getLocalMonthString()).start;
    let end = s.cashEndDate || app().getMonthBounds(app().getLocalMonthString()).end;
    if (start > end) {
      const tmp = start;
      start = end;
      end = tmp;
    }
    return s.cashEntries.filter((ce) => {
      if (ce.entry_date < start || ce.entry_date > end) return false;
      if (s.cashFlowFilter !== 'all' && ce.flow_type !== s.cashFlowFilter) return false;
      if (s.cashAccountFilter !== 'all' && String(ce.account_id || '') !== s.cashAccountFilter) return false;
      return true;
    });
  }

  function renderAccountBalances() {
    const grid = document.getElementById('salesAccountBalanceGrid');
    if (!grid) return;

    const s = st();
    if (s.accounts.length === 0) {
      grid.innerHTML = '';
      return;
    }

    const balMap = app().getAccountBalanceMap();
    grid.innerHTML = s.accounts
      .map((acc) => {
        const typeLabel = (app().ACCOUNT_TYPES[acc.account_type] || app().ACCOUNT_TYPES.bank).label;
        const bal = balMap.get(Number(acc.id)) ?? Number(acc.opening_balance || 0);
        return `
          <div class="sales-account-card">
            <div class="sales-account-card-head">
              <strong>${app().escapeHtml(acc.name)}</strong>
              <span class="sales-badge is-neutral">${app().escapeHtml(typeLabel)}</span>
            </div>
            <strong class="sales-account-card-bal">${app().formatWon(bal)}</strong>
          </div>
        `;
      })
      .join('');
  }

  function renderUnpaidList() {
    const s = st();
    const listEl = document.getElementById('salesUnpaidList');
    const emptyEl = document.getElementById('salesUnpaidEmpty');
    const countPill = document.getElementById('salesUnpaidCountPill');

    document.querySelectorAll('[data-sales-unpaid-filter]').forEach((btn) => {
      const act = btn.dataset.salesUnpaidFilter === s.unpaidFilter;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });

    const unpaidRows = s.transactions.filter((tx) => {
      const rem = (Number(tx.total_amount) || 0) - (Number(tx.paid_amount) || 0);
      if (rem <= 0 || tx.payment_status === 'paid') return false;
      if (s.unpaidFilter !== 'all' && tx.tx_type !== s.unpaidFilter) return false;
      return true;
    });

    if (countPill) countPill.textContent = `${unpaidRows.length}건`;
    const hasRows = unpaidRows.length > 0;
    if (emptyEl) emptyEl.hidden = hasRows;
    if (!listEl) return;
    if (!hasRows) {
      listEl.innerHTML = '';
      return;
    }

    listEl.innerHTML = unpaidRows
      .map((tx) => {
        const rem = Math.max(0, (Number(tx.total_amount) || 0) - (Number(tx.paid_amount) || 0));
        const isSale = tx.tx_type === 'sale';
        return `
          <div class="sales-unpaid-item">
            <div class="sales-unpaid-info">
              <div class="sales-cell-main">
                <span class="sales-badge ${isSale ? 'is-sale' : 'is-purchase'}">${isSale ? '미수금' : '미지급금'}</span>
                <strong>${app().escapeHtml(tx.partner_name)}</strong>
                <span class="sales-cell-sub">${tx.tx_date} · ${app().escapeHtml(tx.item_name)}</span>
              </div>
              <div class="sales-cell-sub">
                총액 ${app().formatWon(tx.total_amount)} · 기결제 ${app().formatWon(tx.paid_amount)} · 잔액 <strong class="sales-text-danger">${app().formatWon(rem)}</strong>
              </div>
            </div>
            <button type="button" class="btn btn-primary btn-xs" data-sales-settle="${tx.id}">
              ${isSale ? '수금 처리' : '지급 처리'}
            </button>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-sales-settle]').forEach((btn) => {
      btn.addEventListener('click', () => openSettleModal(Number(btn.dataset.salesSettle)));
    });
  }

  function render() {
    if (!app()) return;
    const s = st();

    const startInput = document.getElementById('salesCashStartDate');
    const endInput = document.getElementById('salesCashEndDate');
    const accFilter = document.getElementById('salesCashAccountFilter');
    if (startInput) startInput.value = s.cashStartDate;
    if (endInput) endInput.value = s.cashEndDate;
    if (accFilter) {
      const opts = ['<option value="all">전체 계좌</option>'];
      s.accounts.forEach((acc) => {
        opts.push(`<option value="${acc.id}">${app().escapeHtml(acc.name)}</option>`);
      });
      accFilter.innerHTML = opts.join('');
      accFilter.value = s.accounts.some((a) => String(a.id) === s.cashAccountFilter) ? s.cashAccountFilter : 'all';
    }

    renderAccountBalances();
    renderUnpaidList();

    const rows = getFilteredCashEntries();
    let sumIn = 0;
    let sumOut = 0;
    rows.forEach((ce) => {
      const amt = Number(ce.amount) || 0;
      if (ce.flow_type === 'in') sumIn += amt;
      else sumOut += amt;
    });

    const balMap = app().getAccountBalanceMap();
    let totalBalance = 0;
    balMap.forEach((b) => {
      totalBalance += b;
    });

    document.getElementById('salesCashKpiIn').textContent = app().formatWon(sumIn);
    document.getElementById('salesCashKpiOut').textContent = app().formatWon(sumOut);
    document.getElementById('salesCashKpiNet').textContent = app().formatWon(sumIn - sumOut);
    document.getElementById('salesCashKpiTotalBalance').textContent = app().formatWon(totalBalance);

    document.getElementById('salesCashCountPill').textContent = `${rows.length}건`;
    const emptyEl = document.getElementById('salesCashEmpty');
    const wrapEl = document.getElementById('salesCashTableWrap');
    const tbody = document.getElementById('salesCashTableBody');
    const tfoot = document.getElementById('salesCashTableFoot');

    const hasRows = rows.length > 0;
    if (emptyEl) emptyEl.hidden = hasRows;
    if (wrapEl) wrapEl.hidden = !hasRows;

    if (!hasRows || !tbody || !tfoot) return;

    tbody.innerHTML = rows
      .map((ce) => {
        const isIn = ce.flow_type === 'in';
        return `
          <tr>
            <th scope="row">${ce.entry_date}</th>
            <td><span class="sales-badge ${isIn ? 'is-paid' : 'is-unpaid'}">${isIn ? '입금' : '출금'}</span></td>
            <td>${app().escapeHtml(ce.account_name || '-')}</td>
            <td>${app().escapeHtml(ce.category || '-')}</td>
            <td data-empty="${ce.partner_name ? 'false' : 'true'}">${app().escapeHtml(ce.partner_name || '')}</td>
            <td class="num-col total-cell">${isIn ? '+' : '−'}${app().formatWon(ce.amount)}</td>
            <td data-empty="${ce.memo ? 'false' : 'true'}">${app().escapeHtml(ce.memo || '')}</td>
            <td class="action-col no-print">
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-xs" data-sales-cash-edit="${ce.id}">수정</button>
                <button type="button" class="btn btn-danger btn-xs" data-sales-cash-del="${ce.id}">삭제</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tfoot.innerHTML = `
      <tr>
        <th scope="row" colspan="5">합계 (${rows.length}건)</th>
        <td class="num-col total-cell">입금 ${app().formatWon(sumIn)} / 출금 ${app().formatWon(sumOut)}</td>
        <td colspan="2" class="empty-mobile-cell"></td>
      </tr>
    `;

    tbody.querySelectorAll('[data-sales-cash-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openCashModal(Number(btn.dataset.salesCashEdit)));
    });
    tbody.querySelectorAll('[data-sales-cash-del]').forEach((btn) => {
      btn.addEventListener('click', () => deleteCashEntry(Number(btn.dataset.salesCashDel)));
    });
  }

  // ── 입출금 기록 모달 ──
  function syncCashCategoryOptions(selectedCategory = '') {
    const sel = document.getElementById('salesCashCategorySelect');
    if (!sel) return;
    const list = app().CASH_CATEGORIES[cashFormFlow] || app().CASH_CATEGORIES.in;
    const opts = list.map((c) => `<option value="${app().escapeHtml(c)}">${app().escapeHtml(c)}</option>`);
    if (selectedCategory && !list.includes(selectedCategory)) {
      opts.push(`<option value="${app().escapeHtml(selectedCategory)}">${app().escapeHtml(selectedCategory)}</option>`);
    }
    sel.innerHTML = opts.join('');
    sel.value = selectedCategory || list[0];
  }

  function syncCashFlowButtons() {
    document.querySelectorAll('[data-cash-form-flow]').forEach((btn) => {
      const act = btn.dataset.cashFormFlow === cashFormFlow;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });
  }

  function populateAccountSelect(selectId, selectedAccId = '') {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const opts = st().accounts.map((acc) => `<option value="${acc.id}">${app().escapeHtml(acc.name)}</option>`);
    sel.innerHTML = opts.join('') || '<option value="">기본 계좌</option>';
    if (selectedAccId) sel.value = String(selectedAccId);
  }

  function populateCashPartnerSelect(selectedPartnerId = '') {
    const sel = document.getElementById('salesCashPartnerSelect');
    if (!sel) return;
    const opts = ['<option value="">선택 안 함</option>'];
    st().partners.forEach((p) => {
      opts.push(`<option value="${p.id}">${app().escapeHtml(p.name)}</option>`);
    });
    sel.innerHTML = opts.join('');
    sel.value = selectedPartnerId ? String(selectedPartnerId) : '';
  }

  async function openCashModal(editId = null) {
    if (!app().getAuth().hasAccess) return;
    await app().ensureDefaultAccounts();

    document.getElementById('salesCashForm')?.reset();
    const ce = editId ? st().cashEntries.find((c) => Number(c.id) === Number(editId)) : null;
    const titleEl = document.getElementById('salesCashDialogTitle');
    const delBtn = document.getElementById('salesBtnDeleteCash');

    if (ce) {
      if (titleEl) titleEl.textContent = '✏️ 입출금 수정';
      cashFormFlow = ce.flow_type || 'in';
      document.getElementById('salesCashEditId').value = String(ce.id);
      document.getElementById('salesCashDateInput').value = ce.entry_date || app().getLocalDateString();
      populateAccountSelect('salesCashAccountSelect', ce.account_id || '');
      syncCashCategoryOptions(ce.category || '');
      populateCashPartnerSelect(ce.partner_id || '');
      document.getElementById('salesCashAmountInput').value = String(ce.amount || 0);
      document.getElementById('salesCashMemoInput').value = ce.memo || '';
      if (delBtn) delBtn.hidden = false;
    } else {
      if (titleEl) titleEl.textContent = '💰 입출금 기록';
      cashFormFlow = 'in';
      document.getElementById('salesCashEditId').value = '';
      document.getElementById('salesCashDateInput').value = app().getLocalDateString();
      populateAccountSelect('salesCashAccountSelect', st().accounts[0]?.id || '');
      syncCashCategoryOptions();
      populateCashPartnerSelect('');
      if (delBtn) delBtn.hidden = true;
    }

    syncCashFlowButtons();
    const dlg = document.getElementById('salesCashDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  async function handleCashSubmit(event) {
    event.preventDefault();
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const editId = Number(document.getElementById('salesCashEditId')?.value) || 0;
    const entryDate = document.getElementById('salesCashDateInput')?.value || '';
    const accountId = Number(document.getElementById('salesCashAccountSelect')?.value) || null;
    const accObj = st().accounts.find((a) => Number(a.id) === accountId);
    const accountName = accObj?.name || '사업자통장';
    const category = document.getElementById('salesCashCategorySelect')?.value || '';
    const partnerIdRaw = document.getElementById('salesCashPartnerSelect')?.value || '';
    const partnerId = partnerIdRaw ? Number(partnerIdRaw) : null;
    const partnerObj = partnerId ? st().partners.find((p) => Number(p.id) === partnerId) : null;
    const partnerName = partnerObj?.name || '';
    const amount = Math.round(Number(document.getElementById('salesCashAmountInput')?.value) || 0);
    const memo = (document.getElementById('salesCashMemoInput')?.value || '').trim();

    if (!entryDate || amount <= 0) {
      alert('일자와 1원 이상의 금액을 입력해 주세요.');
      return;
    }

    const btn = document.getElementById('salesBtnSubmitCash');
    btn.disabled = true;
    btn.textContent = '저장 중...';

    try {
      if (editId) {
        const { data, error } = await supabaseClient
          .from('erp_cash_entries')
          .update({
            entry_date: entryDate,
            flow_type: cashFormFlow,
            account_id: accountId,
            account_name: accountName,
            category,
            partner_id: partnerId,
            partner_name: partnerName,
            amount,
            memo,
            updated_at: new Date().toISOString()
          })
          .eq('id', editId)
          .eq('user_id', auth.user.id)
          .select();
        if (error) throw error;
        if (data?.[0]) {
          st().cashEntries = st().cashEntries.map((c) => (Number(c.id) === editId ? data[0] : c));
        }
        showToast('입출금 내역을 수정했습니다.');
      } else {
        const { data, error } = await supabaseClient
          .from('erp_cash_entries')
          .insert({
            user_id: auth.user.id,
            entry_date: entryDate,
            flow_type: cashFormFlow,
            account_id: accountId,
            account_name: accountName,
            category,
            partner_id: partnerId,
            partner_name: partnerName,
            amount,
            memo
          })
          .select();
        if (error) throw error;
        if (data?.[0]) st().cashEntries = [data[0], ...st().cashEntries];
        showToast(`${cashFormFlow === 'in' ? '입금' : '출금'} 내역을 저장했습니다.`);
      }

      app().saveLocalCache(auth.user.id);
      document.getElementById('salesCashDialog')?.close();
      app().renderAll();
    } catch (err) {
      console.error('[SalesCash] Save failed:', err);
      alert('입출금 저장 실패: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '저장';
    }
  }

  async function deleteCashEntry(entryId) {
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const ce = st().cashEntries.find((c) => Number(c.id) === Number(entryId));
    if (!ce) return;
    if (!confirm(`${ce.entry_date} ${app().formatWon(ce.amount)} 입출금 내역을 삭제하시겠습니까?`)) return;

    try {
      // 원 매입·매출 전표가 연결되어 있으면 기결제 금액도 차감
      if (ce.tx_id) {
        const tx = st().transactions.find((t) => Number(t.id) === Number(ce.tx_id));
        if (tx) {
          const nextPaid = Math.max(0, (Number(tx.paid_amount) || 0) - (Number(ce.amount) || 0));
          const nextStatus = nextPaid <= 0
            ? 'unpaid'
            : nextPaid >= (Number(tx.total_amount) || 0)
              ? 'paid'
              : 'partial';
          const { data: txData } = await supabaseClient
            .from('erp_transactions')
            .update({ paid_amount: nextPaid, payment_status: nextStatus, updated_at: new Date().toISOString() })
            .eq('id', tx.id)
            .eq('user_id', auth.user.id)
            .select();
          if (txData?.[0]) {
            st().transactions = st().transactions.map((t) => (Number(t.id) === Number(tx.id) ? txData[0] : t));
          }
        }
      }

      const { error } = await supabaseClient
        .from('erp_cash_entries')
        .delete()
        .eq('id', entryId)
        .eq('user_id', auth.user.id);
      if (error) throw error;

      st().cashEntries = st().cashEntries.filter((c) => Number(c.id) !== Number(entryId));
      app().saveLocalCache(auth.user.id);
      document.getElementById('salesCashDialog')?.close();
      app().renderAll();
      app().showToast('입출금 내역을 삭제했습니다.');
    } catch (err) {
      console.error('[SalesCash] Delete failed:', err);
      alert('입출금 삭제 실패: ' + err.message);
    }
  }

  // ── 미수금/미지급금 정산 모달 ──
  async function openSettleModal(txId) {
    if (!app().getAuth().hasAccess) return;
    await app().ensureDefaultAccounts();

    const tx = st().transactions.find((t) => Number(t.id) === Number(txId));
    if (!tx) return;

    const rem = Math.max(0, (Number(tx.total_amount) || 0) - (Number(tx.paid_amount) || 0));
    const isSale = tx.tx_type === 'sale';

    document.getElementById('salesSettleTxId').value = String(tx.id);
    document.getElementById('salesSettleDialogTitle').textContent = isSale ? '💳 외상매출 수금 처리' : '💳 외상매입 대금 지급';
    document.getElementById('salesSettleSummaryBanner').innerHTML =
      `<strong>${app().escapeHtml(tx.partner_name)}</strong> (${tx.tx_date} · ${app().escapeHtml(tx.item_name)})<br>잔여 ${isSale ? '미수금' : '미지급금'}: <strong>${app().formatWon(rem)}</strong>`;
    document.getElementById('salesSettleDateInput').value = app().getLocalDateString();
    populateAccountSelect('salesSettleAccountSelect', st().accounts[0]?.id || '');
    document.getElementById('salesSettleAmountInput').value = String(rem);
    document.getElementById('salesSettleMemoInput').value = `${tx.item_name} ${isSale ? '수금' : '지급'}`;

    const dlg = document.getElementById('salesSettleDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  async function handleSettleSubmit(event) {
    event.preventDefault();
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const txId = Number(document.getElementById('salesSettleTxId')?.value) || 0;
    const tx = st().transactions.find((t) => Number(t.id) === txId);
    if (!tx) return;

    const entryDate = document.getElementById('salesSettleDateInput')?.value || '';
    const accountId = Number(document.getElementById('salesSettleAccountSelect')?.value) || null;
    const accObj = st().accounts.find((a) => Number(a.id) === accountId);
    const accountName = accObj?.name || '사업자통장';
    const amount = Math.round(Number(document.getElementById('salesSettleAmountInput')?.value) || 0);
    const memo = (document.getElementById('salesSettleMemoInput')?.value || '').trim();

    if (!entryDate || amount <= 0) {
      alert('정산 일자와 1원 이상의 금액을 입력해 주세요.');
      return;
    }

    const btn = document.getElementById('salesBtnSubmitSettle');
    btn.disabled = true;
    btn.textContent = '처리 중...';

    try {
      const isSale = tx.tx_type === 'sale';
      const { data: cashData, error: cashErr } = await supabaseClient
        .from('erp_cash_entries')
        .insert({
          user_id: auth.user.id,
          entry_date: entryDate,
          flow_type: isSale ? 'in' : 'out',
          account_id: accountId,
          account_name: accountName,
          category: isSale ? '매출 입금(외상 회수)' : '매입 대금(외상 지급)',
          partner_id: tx.partner_id || null,
          partner_name: tx.partner_name || '',
          tx_id: tx.id,
          amount,
          memo
        })
        .select();
      if (cashErr) throw cashErr;
      if (cashData?.[0]) st().cashEntries = [cashData[0], ...st().cashEntries];

      const nextPaid = (Number(tx.paid_amount) || 0) + amount;
      const nextStatus = nextPaid >= (Number(tx.total_amount) || 0) ? 'paid' : 'partial';

      const { data: txData, error: txErr } = await supabaseClient
        .from('erp_transactions')
        .update({ paid_amount: nextPaid, payment_status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', tx.id)
        .eq('user_id', auth.user.id)
        .select();
      if (txErr) throw txErr;
      if (txData?.[0]) {
        st().transactions = st().transactions.map((t) => (Number(t.id) === tx.id ? txData[0] : t));
      }

      app().saveLocalCache(auth.user.id);
      document.getElementById('salesSettleDialog')?.close();
      app().renderAll();
      app().showToast(isSale ? '수금 처리를 완료했습니다.' : '지급 처리를 완료했습니다.');
    } catch (err) {
      console.error('[SalesCash] Settle failed:', err);
      alert('정산 처리 실패: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '정산 완료';
    }
  }

  // ── 인쇄 / CSV ──
  function printCashLedger() {
    const rows = getFilteredCashEntries();
    if (rows.length === 0) {
      app().showToast('인쇄할 입출금 내역이 없습니다.');
      return;
    }
    let sumIn = 0;
    let sumOut = 0;
    const bodyHtml = rows
      .map((ce, idx) => {
        const isIn = ce.flow_type === 'in';
        if (isIn) sumIn += Number(ce.amount) || 0;
        else sumOut += Number(ce.amount) || 0;
        return `
          <tr>
            <td class="center-col">${idx + 1}</td>
            <td class="center-col">${ce.entry_date}</td>
            <td class="center-col">${isIn ? '입금' : '출금'}</td>
            <td>${app().escapeHtml(ce.account_name || '-')}</td>
            <td>${app().escapeHtml(ce.category || '-')}</td>
            <td>${app().escapeHtml(ce.partner_name || '-')}</td>
            <td class="num-col"><strong>${isIn ? '+' : '−'}${app().formatWon(ce.amount)}</strong></td>
            <td>${app().escapeHtml(ce.memo || '')}</td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">입출금 장부 (자금일보)</h1>
          <div class="ot-print-meta">
            <span><strong>기간:</strong> ${st().cashStartDate} ~ ${st().cashEndDate}</span>
            <span><strong>입금:</strong> ${app().formatWon(sumIn)}</span>
            <span><strong>출금:</strong> ${app().formatWon(sumOut)}</span>
          </div>
        </div>
        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>일자</th>
              <th>구분</th>
              <th>계좌</th>
              <th>분류</th>
              <th>거래처</th>
              <th>금액</th>
              <th>메모</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
    `;
    app().triggerSalesPrint('cash', html);
  }

  function exportCashCsv() {
    const rows = getFilteredCashEntries();
    if (rows.length === 0) {
      app().showToast('내보낼 입출금 내역이 없습니다.');
      return;
    }
    const lines = [
      ['일자', '구분', '계좌', '항목분류', '거래처', '금액', '메모'].map(app().csvCell).join(',')
    ];
    rows.forEach((ce) => {
      lines.push([
        ce.entry_date,
        ce.flow_type === 'in' ? '입금' : '출금',
        ce.account_name || '',
        ce.category || '',
        ce.partner_name || '',
        ce.amount,
        ce.memo || ''
      ].map(app().csvCell).join(','));
    });
    app().downloadCsvFile(`cash-ledger-${st().cashStartDate}-to-${st().cashEndDate}.csv`, lines);
  }

  // ══════════════════════════════════════════════════════
  // 인터넷뱅킹 거래내역 엑셀/CSV 업로드
  // ══════════════════════════════════════════════════════
  let rawBankRows = [];
  let bankHeaderIdx = -1;
  let bankColMap = {
    date: -1,
    inAmt: -1,
    outAmt: -1,
    singleAmt: -1,
    flowType: -1,
    desc: -1,
    counterparty: -1
  };
  let bankParsedRows = [];

  function parseBankCsvRows(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    const clean = String(text || '').replace(/^\uFEFF/, '');

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"' && clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && clean[i + 1] === '\n') i += 1;
        row.push(cell.trim());
        if (row.some((v) => v !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    row.push(cell.trim());
    if (row.some((v) => v !== '')) rows.push(row);
    return rows;
  }

  function normBankCol(h) {
    return String(h ?? '').replace(/[\s\r\n()[\]_\-:]+/g, '').toLowerCase();
  }

  function parseBankDate(val) {
    if (val === null || val === undefined || val === '') return '';
    if (typeof val === 'number' && Number.isFinite(val) && val >= 20000 && val <= 80000) {
      const d = new Date(1899, 11, 30 + Math.floor(val));
      return app().getLocalDateString(d);
    }
    const str = String(val).trim();
    if (/^\d{5}(\.\d+)?$/.test(str)) {
      const serial = Number(str);
      if (serial >= 20000 && serial <= 80000) {
        const d = new Date(1899, 11, 30 + Math.floor(serial));
        return app().getLocalDateString(d);
      }
    }
    const sepMatch = str.match(/(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})/);
    if (sepMatch) {
      const y = Number(sepMatch[1]);
      const m = Number(sepMatch[2]);
      const d = Number(sepMatch[3]);
      if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    const compactMatch = str.match(/^(\d{4})(\d{2})(\d{2})/);
    if (compactMatch) {
      const y = Number(compactMatch[1]);
      const m = Number(compactMatch[2]);
      const d = Number(compactMatch[3]);
      if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    return '';
  }

  function parseBankNum(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0;
    const cleaned = String(val ?? '').replace(/[,\s원\\]/g, '');
    if (!cleaned || cleaned === '-') return 0;
    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.round(num) : 0;
  }

  function detectBankHeaderAndCols(rows) {
    let foundIdx = -1;
    let normHeaders = [];

    for (let i = 0; i < Math.min(rows.length, 25); i++) {
      const row = rows[i] || [];
      const norm = row.map(normBankCol);
      const hasDate = norm.some(
        (c) => c.includes('거래일시') || c.includes('거래일자') || c === '거래일' || c === '일자' || c === '날짜' || c === '이용일'
      );
      const hasMoney = norm.some(
        (c) => c === '입금' || c === '출금' || c.includes('입금액') || c.includes('출금액') || c.includes('찾으신') || c.includes('맡기신') || c.includes('받으신') || c.includes('보내신') || c === '거래금액' || c === '금액'
      );
      if (hasDate && hasMoney) {
        foundIdx = i;
        normHeaders = norm;
        break;
      }
    }

    if (foundIdx === -1) {
      return { headerIdx: -1, colMap: { date: -1, inAmt: -1, outAmt: -1, singleAmt: -1, flowType: -1, desc: -1, counterparty: -1 } };
    }

    const findCol = (preds, exclude = new Set()) => {
      for (const pred of preds) {
        const idx = normHeaders.findIndex((c, i) => !exclude.has(i) && pred(c));
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const used = new Set();
    const date = findCol([
      (c) => c.includes('거래일시'),
      (c) => c.includes('거래일자'),
      (c) => c === '거래일' || c === '일자' || c === '날짜' || c === '이용일' || c.includes('일자')
    ], used);
    if (date !== -1) used.add(date);

    const inAmt = findCol([
      (c) => c.includes('입금액') || c.includes('맡기신금액') || c.includes('받으신금액'),
      (c) => c === '입금' || c.includes('맡기신') || c.includes('받으신') || c.includes('입금원')
    ], used);
    if (inAmt !== -1) used.add(inAmt);

    const outAmt = findCol([
      (c) => c.includes('출금액') || c.includes('찾으신금액') || c.includes('보내신금액') || c.includes('지급액'),
      (c) => c === '출금' || c.includes('찾으신') || c.includes('보내신') || c.includes('출금원')
    ], used);
    if (outAmt !== -1) used.add(outAmt);

    const singleAmt = findCol([
      (c) => c === '거래금액' || c === '이용금액' || c === '금액'
    ], used);
    if (singleAmt !== -1) used.add(singleAmt);

    const flowType = findCol([
      (c) => c === '구분' || c.includes('입출구분') || c.includes('거래구분') || c.includes('입출금구분')
    ], used);
    if (flowType !== -1) used.add(flowType);

    const desc = findCol([
      (c) => c.includes('기재내용') || c.includes('거래내용') || c.includes('내통장표시') || c.includes('통장인자'),
      (c) => c === '내용' || c === '적요' || c === '메모' || c.includes('적요') || c.includes('표시')
    ], used);
    if (desc !== -1) used.add(desc);

    const counterparty = findCol([
      (c) => c.includes('의뢰인') || c.includes('수취인') || c.includes('보낸분') || c.includes('받는분') || c.includes('거래처') || c.includes('상대계좌') || c.includes('송금인') || c.includes('예금주')
    ], used);

    return {
      headerIdx: foundIdx,
      colMap: { date, inAmt, outAmt, singleAmt, flowType, desc, counterparty }
    };
  }

  function autoMatchPartner(text) {
    const hay = String(text || '').trim().toLowerCase();
    if (!hay) return null;
    const sortedPartners = [...st().partners]
      .filter((p) => String(p.name || '').trim().length >= 2)
      .sort((a, b) => String(b.name).length - String(a.name).length);

    for (const p of sortedPartners) {
      if (hay.includes(String(p.name).trim().toLowerCase())) {
        return p;
      }
    }
    return null;
  }

  function autoClassifyCategory(flowType, text, matchedPartner) {
    const t = String(text || '').toLowerCase();
    if (flowType === 'in') {
      if (/환급|지원금|보조금|장려금/.test(t)) return '정부지원금/환급';
      if (matchedPartner && (matchedPartner.partner_type === 'customer' || matchedPartner.partner_type === 'both')) {
        return '매출 입금(외상 회수)';
      }
      if (/카드매출|매출|입금결제/.test(t)) return '매출 입금(외상 회수)';
      return '기타 입금';
    }

    if (/급여|월급|상여|임금|일당/.test(t)) return '급여/인건비';
    if (/임대|월세|관리비|전기|한전|수도|가스|통신|kt|skt|lg유플러스/.test(t)) return '임차료/공과금';
    if (/택배|화물|운송|물류|용달|퀵|경동|한진|cj대한/.test(t)) return '운반/물류비';
    if (/국세|지방세|부가세|원천세|세무|건강보험|국민연금|고용보험|산재|4대보험/.test(t)) return '세금/4대보험';
    if (/식당|식대|배달|도시락|커피|스타벅스|편의점|마트|반찬/.test(t)) return '식대/복리후생';
    if (/소모품|철물|공구|수리|수선|문구|다이소|쿠팡/.test(t)) return '소모품/수선비';
    if (matchedPartner && (matchedPartner.partner_type === 'supplier' || matchedPartner.partner_type === 'both')) {
      return '매입 대금(외상 지급)';
    }
    return '기타 경비';
  }

  function normalizeBankMemo(str) {
    return String(str ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function buildBankRowsFromRaw(rows, headerIdx, colMap) {
    if (headerIdx < 0 || colMap.date < 0) return [];

    const autoPartner = Boolean(document.getElementById('salesBankAutoPartnerCheck')?.checked ?? true);
    const autoCategory = Boolean(document.getElementById('salesBankAutoCategoryCheck')?.checked ?? true);
    const parsed = [];

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || row.every((v) => String(v ?? '').trim() === '')) continue;

      const entryDate = parseBankDate(row[colMap.date]);
      if (!entryDate) continue;

      let flowType = '';
      let amount = 0;

      const rawIn = colMap.inAmt >= 0 ? Math.abs(parseBankNum(row[colMap.inAmt])) : 0;
      const rawOut = colMap.outAmt >= 0 ? Math.abs(parseBankNum(row[colMap.outAmt])) : 0;

      if (rawIn > 0 && rawOut === 0) {
        flowType = 'in';
        amount = rawIn;
      } else if (rawOut > 0 && rawIn === 0) {
        flowType = 'out';
        amount = rawOut;
      } else if (colMap.singleAmt >= 0) {
        const rawSingle = parseBankNum(row[colMap.singleAmt]);
        if (rawSingle !== 0) {
          const flowText = colMap.flowType >= 0 ? String(row[colMap.flowType] ?? '').trim() : '';
          if (flowText) {
            if (/입|맡|받|\+/.test(flowText) && !/출/.test(flowText)) flowType = 'in';
            else if (/출|찾|보내|지급|-/.test(flowText)) flowType = 'out';
          }
          if (!flowType) {
            flowType = rawSingle < 0 ? 'out' : 'in';
          }
          amount = Math.abs(rawSingle);
        }
      }

      if (!flowType || amount <= 0) continue;

      const descText = colMap.desc >= 0 ? String(row[colMap.desc] ?? '').trim() : '';
      const cpText = colMap.counterparty >= 0 ? String(row[colMap.counterparty] ?? '').trim() : '';
      let memo = '';
      if (cpText && descText && cpText !== descText && !descText.includes(cpText)) {
        memo = `${cpText} · ${descText}`;
      } else {
        memo = descText || cpText;
      }
      memo = memo.slice(0, 120);

      const matchedPartner = autoPartner ? autoMatchPartner(`${cpText} ${descText}`) : null;
      const category = autoCategory
        ? autoClassifyCategory(flowType, `${cpText} ${descText}`, matchedPartner)
        : (flowType === 'in' ? '기타 입금' : '기타 경비');

      parsed.push({
        entry_date: entryDate,
        flow_type: flowType,
        amount,
        category,
        partner_id: matchedPartner ? Number(matchedPartner.id) : null,
        partner_name: matchedPartner ? matchedPartner.name : '',
        memo,
        isDuplicate: false,
        selected: true
      });
    }

    return parsed;
  }

  function populateBankColMappingUI() {
    const details = document.getElementById('salesBankColMapDetails');
    if (!details) return;
    if (bankHeaderIdx < 0 || !rawBankRows[bankHeaderIdx]) {
      details.hidden = true;
      return;
    }

    details.hidden = false;
    const headerRow = rawBankRows[bankHeaderIdx];
    const colOpts = ['<option value="-1">(미사용)</option>'];
    headerRow.forEach((h, idx) => {
      const label = String(h ?? '').trim() || `열 ${idx + 1}`;
      colOpts.push(`<option value="${idx}">${idx + 1}. ${app().escapeHtml(label)}</option>`);
    });
    const optsHtml = colOpts.join('');

    const bindColSelect = (id, val) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = optsHtml;
      el.value = String(val >= 0 ? val : -1);
    };

    bindColSelect('salesBankColDate', bankColMap.date);
    bindColSelect('salesBankColIn', bankColMap.inAmt);
    bindColSelect('salesBankColOut', bankColMap.outAmt);
    bindColSelect('salesBankColSingle', bankColMap.singleAmt);
    bindColSelect('salesBankColFlow', bankColMap.flowType);
    bindColSelect('salesBankColDesc', bankColMap.desc);
    bindColSelect('salesBankColCounterparty', bankColMap.counterparty);
  }

  function refreshBankDuplicatesAndSelection() {
    const accId = Number(document.getElementById('salesBankImportAccountSelect')?.value) || 0;
    const skipDup = Boolean(document.getElementById('salesBankSkipDupCheck')?.checked ?? true);

    const existingCounts = new Map();
    st().cashEntries.forEach((ce) => {
      if (accId && Number(ce.account_id) !== accId) return;
      const key = `${ce.entry_date}|${ce.flow_type}|${Number(ce.amount) || 0}|${normalizeBankMemo(ce.memo)}`;
      existingCounts.set(key, (existingCounts.get(key) || 0) + 1);
    });

    bankParsedRows.forEach((row) => {
      const key = `${row.entry_date}|${row.flow_type}|${row.amount}|${normalizeBankMemo(row.memo)}`;
      const rem = existingCounts.get(key) || 0;
      if (rem > 0) {
        row.isDuplicate = true;
        existingCounts.set(key, rem - 1);
      } else {
        row.isDuplicate = false;
      }
      row.selected = !(row.isDuplicate && skipDup);
    });
  }

  function updateBankSummaryBanner() {
    const banner = document.getElementById('salesBankStatusBanner');
    const confirmBtn = document.getElementById('salesBtnConfirmBankImport');
    const selectAllEl = document.getElementById('salesBankSelectAllCheck');
    if (!banner || !confirmBtn) return;

    if (bankParsedRows.length === 0) {
      banner.hidden = true;
      confirmBtn.disabled = true;
      return;
    }

    const selectedRows = bankParsedRows.filter((r) => r.selected);
    const dupCount = bankParsedRows.filter((r) => r.isDuplicate).length;
    let sumIn = 0;
    let sumOut = 0;
    selectedRows.forEach((r) => {
      if (r.flow_type === 'in') sumIn += r.amount;
      else sumOut += r.amount;
    });

    banner.hidden = false;
    banner.innerHTML =
      `총 <strong>${bankParsedRows.length}건</strong> 인식 (기존 중복 ${dupCount}건 · 등록 선택 <strong>${selectedRows.length}건</strong>)<br>` +
      `선택 합계: 입금 <strong class="sales-bal-rec">+${app().formatWon(sumIn)}</strong> · 출금 <strong class="sales-bal-pay">−${app().formatWon(sumOut)}</strong>`;

    confirmBtn.disabled = selectedRows.length === 0;
    if (selectAllEl) {
      selectAllEl.checked = bankParsedRows.length > 0 && selectedRows.length === bankParsedRows.length;
    }
  }

  function renderBankPreview() {
    const wrap = document.getElementById('salesBankPreviewWrap');
    const tbody = document.getElementById('salesBankPreviewBody');
    if (!wrap || !tbody) return;

    if (bankParsedRows.length === 0) {
      wrap.hidden = true;
      tbody.innerHTML = '';
      updateBankSummaryBanner();
      return;
    }

    wrap.hidden = false;
    tbody.innerHTML = bankParsedRows
      .map((r, idx) => {
        const isIn = r.flow_type === 'in';
        const cats = app().CASH_CATEGORIES[r.flow_type] || [];
        const catOpts = cats
          .map((c) => `<option value="${app().escapeHtml(c)}"${c === r.category ? ' selected' : ''}>${app().escapeHtml(c)}</option>`)
          .join('');

        return `
          <tr class="${!r.selected ? 'sales-row-muted' : ''}">
            <td><input type="checkbox" class="entry-select-checkbox" data-bank-row-check="${idx}" ${r.selected ? 'checked' : ''} aria-label="행 선택"></td>
            <td>${r.isDuplicate ? '<span class="sales-badge is-partial">중복</span>' : '<span class="sales-badge is-paid">신규</span>'}</td>
            <td>${r.entry_date}</td>
            <td><span class="sales-badge ${isIn ? 'is-paid' : 'is-unpaid'}">${isIn ? '입금' : '출금'}</span></td>
            <td>
              <select class="form-control sales-bank-cat-select" data-bank-row-cat="${idx}" aria-label="항목 분류">
                ${catOpts}
              </select>
            </td>
            <td>${app().escapeHtml(r.partner_name || '-')}</td>
            <td class="num-col"><strong>${isIn ? '+' : '−'}${app().formatWon(r.amount)}</strong></td>
            <td>${app().escapeHtml(r.memo || '')}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-bank-row-check]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const idx = Number(cb.dataset.bankRowCheck);
        if (bankParsedRows[idx]) {
          bankParsedRows[idx].selected = Boolean(e.target.checked);
          cb.closest('tr')?.classList.toggle('sales-row-muted', !bankParsedRows[idx].selected);
          updateBankSummaryBanner();
        }
      });
    });

    tbody.querySelectorAll('[data-bank-row-cat]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(sel.dataset.bankRowCat);
        if (bankParsedRows[idx]) {
          bankParsedRows[idx].category = e.target.value;
        }
      });
    });

    updateBankSummaryBanner();
  }

  async function openBankImportModal(preselectedAccountId = null) {
    if (!app().getAuth().hasAccess) return;
    await app().ensureDefaultAccounts();

    rawBankRows = [];
    bankHeaderIdx = -1;
    bankParsedRows = [];

    const accId = preselectedAccountId || st().accounts[0]?.id || '';
    populateAccountSelect('salesBankImportAccountSelect', accId);

    const fileInput = document.getElementById('salesBankImportFileInput');
    if (fileInput) fileInput.value = '';
    const details = document.getElementById('salesBankColMapDetails');
    if (details) {
      details.hidden = true;
      details.open = false;
    }

    renderBankPreview();
    const dlg = document.getElementById('salesBankImportDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  async function handleBankFileSelect(event) {
    const file = event.target.files?.[0];
    rawBankRows = [];
    bankHeaderIdx = -1;
    bankParsedRows = [];

    if (!file) {
      populateBankColMappingUI();
      renderBankPreview();
      return;
    }

    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (ext === 'csv') {
        const buf = await file.arrayBuffer();
        let text = new TextDecoder('utf-8').decode(buf);
        if (!text.includes('일자') && !text.includes('일시') && !text.includes('금액') && !text.includes('입금')) {
          try {
            const euc = new TextDecoder('euc-kr').decode(buf);
            if (euc.includes('일자') || euc.includes('일시') || euc.includes('금액') || euc.includes('입금')) {
              text = euc;
            }
          } catch (_) {}
        }
        rawBankRows = parseBankCsvRows(text);
      } else {
        if (!window.XLSX) {
          alert('엑셀 파서(SheetJS)를 불러오지 못했습니다. 인터넷뱅킹에서 CSV 형식으로 내려받아 업로드해 주세요.');
          return;
        }
        const buf = await file.arrayBuffer();
        const wb = window.XLSX.read(buf, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (sheetName) {
          rawBankRows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false });
        }
      }

      const detected = detectBankHeaderAndCols(rawBankRows);
      bankHeaderIdx = detected.headerIdx;
      bankColMap = detected.colMap;

      if (bankHeaderIdx === -1) {
        // 헤더를 못 찾은 경우에도 첫 번째 비어있지 않은 행으로 수동 매핑할 수 있게 제공
        const firstNonEmpty = rawBankRows.findIndex((r) => Array.isArray(r) && r.some((v) => String(v ?? '').trim() !== ''));
        if (firstNonEmpty >= 0) {
          bankHeaderIdx = firstNonEmpty;
        }
        populateBankColMappingUI();
        const details = document.getElementById('salesBankColMapDetails');
        if (details && bankHeaderIdx >= 0) details.open = true;
        alert('은행 거래내역 헤더를 자동으로 찾지 못했습니다.\n아래 [열 자동 인식 결과 확인 · 수동 조정]에서 거래일자·입금액·출금액 열을 직접 선택 후 [열 매핑 다시 적용]을 눌러주세요.');
        renderBankPreview();
        return;
      }

      populateBankColMappingUI();
      bankParsedRows = buildBankRowsFromRaw(rawBankRows, bankHeaderIdx, bankColMap);
      refreshBankDuplicatesAndSelection();
      renderBankPreview();

      if (bankParsedRows.length === 0) {
        alert('인식된 입출금 거래 행이 없습니다. 아래 열 매핑 설정을 확인해 주세요.');
      }
    } catch (err) {
      console.error('[SalesCash] Bank Excel parse failed:', err);
      alert('은행 파일 읽기 실패: ' + err.message);
    }
  }

  function reapplyBankColumnMapping() {
    if (bankHeaderIdx < 0 || rawBankRows.length === 0) return;
    bankColMap = {
      date: Number(document.getElementById('salesBankColDate')?.value ?? -1),
      inAmt: Number(document.getElementById('salesBankColIn')?.value ?? -1),
      outAmt: Number(document.getElementById('salesBankColOut')?.value ?? -1),
      singleAmt: Number(document.getElementById('salesBankColSingle')?.value ?? -1),
      flowType: Number(document.getElementById('salesBankColFlow')?.value ?? -1),
      desc: Number(document.getElementById('salesBankColDesc')?.value ?? -1),
      counterparty: Number(document.getElementById('salesBankColCounterparty')?.value ?? -1)
    };
    bankParsedRows = buildBankRowsFromRaw(rawBankRows, bankHeaderIdx, bankColMap);
    refreshBankDuplicatesAndSelection();
    renderBankPreview();
  }

  async function confirmBankImport() {
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    if (st().dbMissingTables) {
      alert('Supabase SQL Editor에서 scripts/create_sales_tables.sql 을 먼저 실행해 주세요.');
      return;
    }

    const accountId = Number(document.getElementById('salesBankImportAccountSelect')?.value) || null;
    const accObj = st().accounts.find((a) => Number(a.id) === accountId);
    const accountName = accObj?.name || '사업자통장';
    const selectedRows = bankParsedRows.filter((r) => r.selected);

    if (!accountId || selectedRows.length === 0) {
      alert('대상 계좌와 등록할 내역을 선택해 주세요.');
      return;
    }

    const btn = document.getElementById('salesBtnConfirmBankImport');
    btn.disabled = true;
    btn.textContent = '등록 중...';

    try {
      const payload = selectedRows.map((r) => ({
        user_id: auth.user.id,
        entry_date: r.entry_date,
        flow_type: r.flow_type,
        account_id: accountId,
        account_name: accountName,
        category: r.category || (r.flow_type === 'in' ? '기타 입금' : '기타 경비'),
        partner_id: r.partner_id || null,
        partner_name: r.partner_name || '',
        amount: r.amount,
        memo: r.memo || ''
      }));

      let insertedAll = [];
      const chunkSize = 200;
      for (let i = 0; i < payload.length; i += chunkSize) {
        const chunk = payload.slice(i, i + chunkSize);
        const { data, error } = await supabaseClient
          .from('erp_cash_entries')
          .insert(chunk)
          .select();
        if (error) throw error;
        if (Array.isArray(data)) insertedAll = insertedAll.concat(data);
      }

      st().cashEntries = [...insertedAll, ...st().cashEntries].sort(
        (a, b) => b.entry_date.localeCompare(a.entry_date) || (Number(b.id) - Number(a.id))
      );
      app().saveLocalCache(auth.user.id);
      document.getElementById('salesBankImportDialog')?.close();
      app().renderAll();
      app().showToast(`은행 거래내역 ${insertedAll.length || payload.length}건을 '${accountName}'에 등록했습니다.`);
    } catch (err) {
      console.error('[SalesCash] Bank import failed:', err);
      alert('은행 거래내역 일괄 등록 실패: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '선택 내역 일괄 등록';
    }
  }

  function init() {
    document.getElementById('salesBtnNewCash')?.addEventListener('click', () => openCashModal(null));
    document.getElementById('salesBtnManageAccounts')?.addEventListener('click', () => app().openAccountsModal());
    document.getElementById('salesBtnBankImport')?.addEventListener('click', () => openBankImportModal(null));
    document.getElementById('salesBtnPrintCash')?.addEventListener('click', printCashLedger);
    document.getElementById('salesBtnCsvCash')?.addEventListener('click', exportCashCsv);

    // 은행 엑셀 업로드 모달 이벤트
    document.getElementById('salesBankImportFileInput')?.addEventListener('change', handleBankFileSelect);
    document.getElementById('salesBankImportAccountSelect')?.addEventListener('change', () => {
      refreshBankDuplicatesAndSelection();
      renderBankPreview();
    });
    document.getElementById('salesBankSkipDupCheck')?.addEventListener('change', () => {
      refreshBankDuplicatesAndSelection();
      renderBankPreview();
    });
    document.getElementById('salesBankAutoPartnerCheck')?.addEventListener('change', () => {
      if (rawBankRows.length > 0 && bankHeaderIdx >= 0) {
        reapplyBankColumnMapping();
      }
    });
    document.getElementById('salesBankAutoCategoryCheck')?.addEventListener('change', () => {
      if (rawBankRows.length > 0 && bankHeaderIdx >= 0) {
        reapplyBankColumnMapping();
      }
    });
    document.getElementById('salesBtnReapplyBankCols')?.addEventListener('click', reapplyBankColumnMapping);
    document.getElementById('salesBankSelectAllCheck')?.addEventListener('change', (e) => {
      const checked = Boolean(e.target.checked);
      bankParsedRows.forEach((r) => {
        r.selected = checked;
      });
      renderBankPreview();
    });
    document.getElementById('salesBtnConfirmBankImport')?.addEventListener('click', confirmBankImport);

    document.getElementById('salesCashStartDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().cashStartDate = e.target.value;
        render();
      }
    });
    document.getElementById('salesCashEndDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().cashEndDate = e.target.value;
        render();
      }
    });
    document.getElementById('salesCashFlowFilter')?.addEventListener('change', (e) => {
      st().cashFlowFilter = e.target.value;
      render();
    });
    document.getElementById('salesCashAccountFilter')?.addEventListener('change', (e) => {
      st().cashAccountFilter = e.target.value;
      render();
    });

    document.querySelectorAll('[data-sales-unpaid-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st().unpaidFilter = btn.dataset.salesUnpaidFilter;
        renderUnpaidList();
      });
    });

    document.querySelectorAll('[data-cash-form-flow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cashFormFlow = btn.dataset.cashFormFlow;
        syncCashFlowButtons();
        syncCashCategoryOptions();
      });
    });
    document.getElementById('salesCashForm')?.addEventListener('submit', handleCashSubmit);
    document.getElementById('salesBtnDeleteCash')?.addEventListener('click', () => {
      const id = Number(document.getElementById('salesCashEditId')?.value);
      if (id) deleteCashEntry(id);
    });
    document.getElementById('salesSettleForm')?.addEventListener('submit', handleSettleSubmit);
  }

  window.SalesCashModule = { openBankImportModal };
  window.SalesApp?.registerModule('cash', { init, render });
})();
