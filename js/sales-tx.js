/* ══════════════════════════════════════════════════════
   sales-tx.js — 매입·매출 전표 관리, 거래명세서, 홈택스 엑셀/CSV 연동(레벨 1)
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const app = () => window.SalesApp;
  const st = () => app().state;

  let formTxType = 'sale';
  let hometaxImportType = 'sale';
  let hometaxParsedRows = [];

  function getTxRange() {
    const s = st();
    if (s.txMode === 'range') {
      let start = s.txStartDate || app().getMonthBounds(s.txMonth).start;
      let end = s.txEndDate || app().getMonthBounds(s.txMonth).end;
      if (start > end) {
        const tmp = start;
        start = end;
        end = tmp;
      }
      return { start, end, label: `${start} ~ ${end}` };
    }
    const bounds = app().getMonthBounds(s.txMonth);
    const [y, m] = s.txMonth.split('-');
    return { start: bounds.start, end: bounds.end, label: `${y}년 ${Number(m)}월` };
  }

  function getFilteredTransactions() {
    const s = st();
    const range = getTxRange();
    const q = (s.txSearch || '').trim().toLowerCase();

    return s.transactions.filter((tx) => {
      if (tx.tx_date < range.start || tx.tx_date > range.end) return false;
      if (s.txTypeFilter !== 'all' && tx.tx_type !== s.txTypeFilter) return false;
      if (s.txPartnerFilter !== 'all') {
        const key = tx.partner_id ? `id:${Number(tx.partner_id)}` : `name:${tx.partner_name}`;
        if (key !== s.txPartnerFilter) return false;
      }
      if (s.txPaymentFilter === 'unpaid_only' && tx.payment_status === 'paid') return false;
      if (s.txPaymentFilter === 'paid' && tx.payment_status !== 'paid') return false;
      if (q) {
        const hay = `${tx.partner_name} ${tx.item_name} ${tx.spec} ${tx.memo} ${tx.partner_biz_no}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function syncTxFilterControls() {
    const s = st();
    document.querySelectorAll('[data-sales-tx-mode]').forEach((btn) => {
      const active = btn.dataset.salesTxMode === s.txMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const monthWrap = document.getElementById('salesTxMonthWrap');
    const rangeWrap = document.getElementById('salesTxRangeWrap');
    if (monthWrap) monthWrap.hidden = s.txMode !== 'month';
    if (rangeWrap) rangeWrap.hidden = s.txMode !== 'range';

    const monthInput = document.getElementById('salesTxMonthInput');
    const startInput = document.getElementById('salesTxStartDate');
    const endInput = document.getElementById('salesTxEndDate');
    if (monthInput) monthInput.value = s.txMonth;
    if (startInput) startInput.value = s.txStartDate;
    if (endInput) endInput.value = s.txEndDate;

    const partnerFilter = document.getElementById('salesTxPartnerFilter');
    if (partnerFilter) {
      const opts = ['<option value="all">전체 거래처</option>'];
      const seen = new Set();
      s.partners.forEach((p) => {
        const key = `id:${Number(p.id)}`;
        seen.add(key);
        opts.push(`<option value="${app().escapeHtml(key)}">${app().escapeHtml(p.name)}</option>`);
      });
      s.transactions.forEach((tx) => {
        const key = tx.partner_id ? `id:${Number(tx.partner_id)}` : `name:${tx.partner_name}`;
        if (!seen.has(key)) {
          seen.add(key);
          opts.push(`<option value="${app().escapeHtml(key)}">${app().escapeHtml(tx.partner_name)}</option>`);
        }
      });
      partnerFilter.innerHTML = opts.join('');
      partnerFilter.value = seen.has(s.txPartnerFilter) ? s.txPartnerFilter : 'all';
    }
  }

  function render() {
    if (!app()) return;
    syncTxFilterControls();

    const rows = getFilteredTransactions();
    const s = st();
    const partnerById = new Map(s.partners.map((p) => [Number(p.id), p]));

    let saleTotal = 0;
    let saleSupply = 0;
    let saleCount = 0;
    let purchaseTotal = 0;
    let purchaseSupply = 0;
    let purchaseCount = 0;
    let receivable = 0;
    let payable = 0;

    rows.forEach((tx) => {
      const sup = Number(tx.supply_amount) || 0;
      const tot = Number(tx.total_amount) || 0;
      const paid = Number(tx.paid_amount) || 0;
      const rem = Math.max(0, tot - paid);

      if (tx.tx_type === 'sale') {
        saleTotal += tot;
        saleSupply += sup;
        saleCount += 1;
        receivable += rem;
      } else {
        purchaseTotal += tot;
        purchaseSupply += sup;
        purchaseCount += 1;
        payable += rem;
      }
    });

    const netSupply = saleSupply - purchaseSupply;
    const netTotal = saleTotal - purchaseTotal;

    document.getElementById('salesKpiSaleTotal').textContent = app().formatWon(saleTotal);
    document.getElementById('salesKpiSaleSub').textContent = `공급가 ${app().formatWon(saleSupply)} · ${saleCount}건`;
    document.getElementById('salesKpiPurchaseTotal').textContent = app().formatWon(purchaseTotal);
    document.getElementById('salesKpiPurchaseSub').textContent = `공급가 ${app().formatWon(purchaseSupply)} · ${purchaseCount}건`;
    document.getElementById('salesKpiNetMargin').textContent = app().formatWon(netSupply);
    document.getElementById('salesKpiMarginSub').textContent = `부가세 포함 차액 ${app().formatWon(netTotal)}`;
    document.getElementById('salesKpiReceivablePayable').textContent = `${app().formatWon(receivable)} / ${app().formatWon(payable)}`;

    const countPill = document.getElementById('salesTxCountPill');
    const emptyEl = document.getElementById('salesTxEmpty');
    const wrapEl = document.getElementById('salesTxTableWrap');
    const tbody = document.getElementById('salesTxTableBody');
    const tfoot = document.getElementById('salesTxTableFoot');

    if (countPill) countPill.textContent = `${rows.length}건`;
    const hasRows = rows.length > 0;
    if (emptyEl) emptyEl.hidden = hasRows;
    if (wrapEl) wrapEl.hidden = !hasRows;

    if (!hasRows || !tbody || !tfoot) return;

    let sumSupply = 0;
    let sumVat = 0;
    let sumTotal = 0;

    tbody.innerHTML = rows
      .map((tx) => {
        const sup = Number(tx.supply_amount) || 0;
        const vat = Number(tx.vat_amount) || 0;
        const tot = Number(tx.total_amount) || 0;
        sumSupply += sup;
        sumVat += vat;
        sumTotal += tot;

        const isSale = tx.tx_type === 'sale';
        const partner = tx.partner_id ? partnerById.get(Number(tx.partner_id)) : null;
        const pStatus = partner?.business_status || 'active';
        const pStatusBadge = pStatus !== 'active'
          ? ` <span class="sales-badge ${app().PARTNER_STATUS[pStatus].cls}">${app().PARTNER_STATUS[pStatus].label}</span>`
          : '';

        const evLabel = (app().EVIDENCE_TYPES[tx.evidence_type] || app().EVIDENCE_TYPES.other).label;
        const payMeta = app().PAYMENT_STATUS[tx.payment_status] || app().PAYMENT_STATUS.unpaid;
        const qtyStr = `${app().formatQty(tx.quantity)}${tx.unit ? ' ' + app().escapeHtml(tx.unit) : ''}`;
        const specStr = tx.spec ? ` (${app().escapeHtml(tx.spec)})` : '';

        return `
          <tr>
            <th scope="row">${tx.tx_date} <span class="sales-wday">(${app().getWeekdayLabel(tx.tx_date)})</span></th>
            <td><span class="sales-badge ${isSale ? 'is-sale' : 'is-purchase'}">${isSale ? '매출' : '매입'}</span></td>
            <td>${app().escapeHtml(tx.partner_name)}${pStatusBadge}</td>
            <td>
              <div class="sales-cell-main">${app().escapeHtml(tx.item_name)}${specStr}</div>
              <div class="sales-cell-sub">${qtyStr} × ${app().formatWon(tx.unit_price)}</div>
            </td>
            <td class="num-col">
              <div>${app().formatWon(sup)}</div>
              <div class="sales-cell-sub">세액 ${app().formatWon(vat)}</div>
            </td>
            <td class="num-col total-cell">${app().formatWon(tot)}</td>
            <td>
              <div class="sales-cell-main">${app().escapeHtml(evLabel)}</div>
              <span class="sales-badge ${payMeta.cls}">${payMeta.label}</span>
            </td>
            <td class="action-col no-print">
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-xs" data-sales-stmt="${tx.id}" title="거래명세서 인쇄">명세서</button>
                <button type="button" class="btn btn-secondary btn-xs" data-sales-tx-edit="${tx.id}">수정</button>
                <button type="button" class="btn btn-danger btn-xs" data-sales-tx-del="${tx.id}">삭제</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tfoot.innerHTML = `
      <tr>
        <th scope="row" colspan="4">표시 내역 합계 (${rows.length}건)</th>
        <td class="num-col">${app().formatWon(sumSupply)} / 세액 ${app().formatWon(sumVat)}</td>
        <td class="num-col total-cell">${app().formatWon(sumTotal)}</td>
        <td colspan="2" class="empty-mobile-cell"></td>
      </tr>
    `;

    tbody.querySelectorAll('[data-sales-stmt]').forEach((btn) => {
      btn.addEventListener('click', () => printTransactionStatement(Number(btn.dataset.salesStmt)));
    });
    tbody.querySelectorAll('[data-sales-tx-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openTxModal(Number(btn.dataset.salesTxEdit)));
    });
    tbody.querySelectorAll('[data-sales-tx-del]').forEach((btn) => {
      btn.addEventListener('click', () => deleteTransaction(Number(btn.dataset.salesTxDel)));
    });
  }

  // ══════════════════════════════════════════════════════
  // 매입·매출 전표 입력 / 수정 모달
  // ══════════════════════════════════════════════════════
  function syncTxTypeButtons() {
    document.querySelectorAll('[data-tx-form-type]').forEach((btn) => {
      const act = btn.dataset.txFormType === formTxType;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });
  }

  function populateTxPartnerSelect(selectedId = '') {
    const sel = document.getElementById('salesTxPartnerSelect');
    if (!sel) return;
    const opts = ['<option value="">직접 입력 (아래 상호명 기입)</option>'];
    st().partners.forEach((p) => {
      const statusSuffix = p.business_status === 'suspended'
        ? ' [휴업]'
        : p.business_status === 'closed'
          ? ' [폐업]'
          : '';
      opts.push(`<option value="${p.id}">${app().escapeHtml(p.name)}${statusSuffix}</option>`);
    });
    sel.innerHTML = opts.join('');
    sel.value = selectedId ? String(selectedId) : '';
  }

  function populateTxItemSelect(selectedId = '') {
    const sel = document.getElementById('salesTxItemSelect');
    if (!sel) return;
    const opts = ['<option value="">직접 입력 (재고 미연동)</option>'];
    st().items.forEach((item) => {
      const cat = (app().ITEM_CATEGORIES[item.category] || app().ITEM_CATEGORIES.finished).label;
      const specPart = item.spec ? ` · ${item.spec}` : '';
      opts.push(`<option value="${item.id}">[${cat}] ${app().escapeHtml(item.name)}${app().escapeHtml(specPart)} (재고 ${app().formatQty(item.current_stock)}${app().escapeHtml(item.unit)})</option>`);
    });
    sel.innerHTML = opts.join('');
    sel.value = selectedId ? String(selectedId) : '';
  }

  function populateTxAccountSelect(selectedId = '') {
    const sel = document.getElementById('salesTxAccountSelect');
    if (!sel) return;
    const opts = st().accounts.map((acc) => `<option value="${acc.id}">${app().escapeHtml(acc.name)}</option>`);
    if (opts.length === 0) {
      opts.push('<option value="">기본 계좌 자동 생성</option>');
    }
    sel.innerHTML = opts.join('');
    if (selectedId) sel.value = String(selectedId);
  }

  function updateTxPartnerWarning() {
    const warnEl = document.getElementById('salesTxPartnerWarn');
    const selVal = document.getElementById('salesTxPartnerSelect')?.value || '';
    if (!warnEl) return;
    if (!selVal) {
      warnEl.hidden = true;
      warnEl.textContent = '';
      return;
    }
    const partner = st().partners.find((p) => Number(p.id) === Number(selVal));
    if (!partner || partner.business_status === 'active') {
      warnEl.hidden = true;
      warnEl.textContent = '';
      return;
    }
    warnEl.hidden = false;
    if (partner.business_status === 'closed') {
      warnEl.textContent = `⚠️ 폐업 상태인 거래처입니다${partner.closed_date ? ` (${partner.closed_date})` : ''}. 매입 세금계산서 수취 시 부가세 매입세액 불공제에 유의하세요.`;
    } else {
      warnEl.textContent = `⚠️ 휴업 상태인 거래처입니다${partner.closed_date ? ` (${partner.closed_date})` : ''}. 거래 전 사업자 영업 상태를 확인해 주세요.`;
    }
  }

  function recalculateTxAmounts() {
    const qty = Number(document.getElementById('salesTxQtyInput')?.value) || 0;
    const unitPrice = Number(document.getElementById('salesTxUnitPriceInput')?.value) || 0;
    const taxType = document.getElementById('salesTxTaxTypeSelect')?.value || 'taxable';
    const vatIncluded = Boolean(document.getElementById('salesTxVatIncludedCheck')?.checked);

    const { supply, vat, total } = app().calcTaxBreakdown(qty, unitPrice, taxType, vatIncluded);
    document.getElementById('salesTxSupplyInput').value = String(supply);
    document.getElementById('salesTxVatInput').value = String(vat);
    document.getElementById('salesTxTotalInput').value = String(total);
  }

  function syncTxTotalFromSupplyVat() {
    const supply = Math.max(0, Math.round(Number(document.getElementById('salesTxSupplyInput')?.value) || 0));
    const vat = Math.max(0, Math.round(Number(document.getElementById('salesTxVatInput')?.value) || 0));
    document.getElementById('salesTxTotalInput').value = String(supply + vat);
  }

  function syncTxPaymentOptionsVisibility() {
    const editId = Number(document.getElementById('salesTxEditId')?.value) || 0;
    const payStatus = document.getElementById('salesTxPaymentStatusSelect')?.value || 'unpaid';
    const accountWrap = document.getElementById('salesTxAccountWrap');
    const cashOptWrap = document.getElementById('salesTxCashOptionWrap');
    const stockOptWrap = document.getElementById('salesTxStockOptionWrap');

    const showAutoCash = !editId && payStatus === 'paid';
    if (accountWrap) accountWrap.hidden = !showAutoCash;
    if (cashOptWrap) cashOptWrap.hidden = !showAutoCash;
    if (stockOptWrap) stockOptWrap.hidden = Boolean(editId);
  }

  async function openTxModal(editTxId = null) {
    if (!app().getAuth().hasAccess) return;
    await app().ensureDefaultAccounts();

    const form = document.getElementById('salesTxForm');
    if (form) form.reset();

    const tx = editTxId ? st().transactions.find((t) => Number(t.id) === Number(editTxId)) : null;
    const titleEl = document.getElementById('salesTxDialogTitle');
    const delBtn = document.getElementById('salesBtnDeleteTx');
    const submitBtn = document.getElementById('salesBtnSubmitTx');

    populateTxPartnerSelect(tx?.partner_id || '');
    populateTxItemSelect(tx?.item_id || '');
    populateTxAccountSelect();

    if (tx) {
      if (titleEl) titleEl.textContent = '✏️ 매입·매출 전표 수정';
      formTxType = tx.tx_type || 'sale';
      document.getElementById('salesTxEditId').value = String(tx.id);
      document.getElementById('salesTxDateInput').value = tx.tx_date || app().getLocalDateString();
      document.getElementById('salesTxPartnerNameInput').value = tx.partner_name || '';
      document.getElementById('salesTxPartnerBizNoInput').value = app().formatBizNo(tx.partner_biz_no || '');
      document.getElementById('salesTxItemNameInput').value = tx.item_name || '';
      document.getElementById('salesTxSpecInput').value = tx.spec || '';
      document.getElementById('salesTxUnitInput').value = tx.unit || 'EA';
      document.getElementById('salesTxQtyInput').value = String(tx.quantity ?? 1);
      document.getElementById('salesTxUnitPriceInput').value = String(tx.unit_price ?? 0);
      document.getElementById('salesTxTaxTypeSelect').value = tx.tax_type || 'taxable';
      document.getElementById('salesTxEvidenceSelect').value = tx.evidence_type || 'tax_invoice';
      document.getElementById('salesTxSupplyInput').value = String(tx.supply_amount ?? 0);
      document.getElementById('salesTxVatInput').value = String(tx.vat_amount ?? 0);
      document.getElementById('salesTxTotalInput').value = String(tx.total_amount ?? 0);
      document.getElementById('salesTxPaymentStatusSelect').value = tx.payment_status === 'paid' ? 'paid' : 'unpaid';
      document.getElementById('salesTxMemoInput').value = tx.memo || '';
      if (delBtn) delBtn.hidden = false;
      if (submitBtn) submitBtn.textContent = '수정 저장';
    } else {
      if (titleEl) titleEl.textContent = '🧾 매입·매출 입력';
      formTxType = 'sale';
      document.getElementById('salesTxEditId').value = '';
      document.getElementById('salesTxDateInput').value = app().getLocalDateString();
      document.getElementById('salesTxUnitInput').value = 'EA';
      document.getElementById('salesTxQtyInput').value = '1';
      document.getElementById('salesTxUnitPriceInput').value = '0';
      document.getElementById('salesTxTaxTypeSelect').value = 'taxable';
      document.getElementById('salesTxEvidenceSelect').value = 'tax_invoice';
      document.getElementById('salesTxPaymentStatusSelect').value = 'unpaid';
      document.getElementById('salesTxApplyStockCheck').checked = true;
      document.getElementById('salesTxAutoCashCheck').checked = true;
      recalculateTxAmounts();
      if (delBtn) delBtn.hidden = true;
      if (submitBtn) submitBtn.textContent = '저장';
    }

    syncTxTypeButtons();
    updateTxPartnerWarning();
    syncTxPaymentOptionsVisibility();

    const dlg = document.getElementById('salesTxDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  async function handleTxSubmit(event) {
    event.preventDefault();
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    if (st().dbMissingTables) {
      alert('Supabase SQL Editor에서 scripts/create_sales_tables.sql 을 먼저 실행해 주세요.');
      return;
    }

    const editId = Number(document.getElementById('salesTxEditId')?.value) || 0;
    const txDate = document.getElementById('salesTxDateInput')?.value || '';
    const partnerIdRaw = document.getElementById('salesTxPartnerSelect')?.value || '';
    const partnerId = partnerIdRaw ? Number(partnerIdRaw) : null;
    const partnerName = (document.getElementById('salesTxPartnerNameInput')?.value || '').trim();
    const partnerBizNo = app().formatBizNo(document.getElementById('salesTxPartnerBizNoInput')?.value || '');
    const itemIdRaw = document.getElementById('salesTxItemSelect')?.value || '';
    const itemId = itemIdRaw ? Number(itemIdRaw) : null;
    const itemName = (document.getElementById('salesTxItemNameInput')?.value || '').trim();
    const spec = (document.getElementById('salesTxSpecInput')?.value || '').trim();
    const unit = (document.getElementById('salesTxUnitInput')?.value || 'EA').trim() || 'EA';
    const quantity = Number(document.getElementById('salesTxQtyInput')?.value) || 0;
    const unitPrice = Math.max(0, Math.round(Number(document.getElementById('salesTxUnitPriceInput')?.value) || 0));
    const taxType = document.getElementById('salesTxTaxTypeSelect')?.value || 'taxable';
    const evidenceType = document.getElementById('salesTxEvidenceSelect')?.value || 'tax_invoice';
    const supplyAmount = Math.max(0, Math.round(Number(document.getElementById('salesTxSupplyInput')?.value) || 0));
    const vatAmount = Math.max(0, Math.round(Number(document.getElementById('salesTxVatInput')?.value) || 0));
    const totalAmount = supplyAmount + vatAmount;
    const payStatusSelect = document.getElementById('salesTxPaymentStatusSelect')?.value || 'unpaid';
    const applyStock = !editId && Boolean(itemId) && Boolean(document.getElementById('salesTxApplyStockCheck')?.checked);
    const autoCash = !editId && payStatusSelect === 'paid' && Boolean(document.getElementById('salesTxAutoCashCheck')?.checked);
    const memo = (document.getElementById('salesTxMemoInput')?.value || '').trim();

    if (!txDate || !partnerName || !itemName || quantity <= 0) {
      alert('거래일자, 거래처명, 품목명, 수량을 확인해 주세요.');
      return;
    }

    const submitBtn = document.getElementById('salesBtnSubmitTx');
    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    try {
      if (editId) {
        const prevTx = st().transactions.find((t) => Number(t.id) === editId);
        let nextPaidAmount = Number(prevTx?.paid_amount) || 0;
        let nextPayStatus = payStatusSelect;
        if (payStatusSelect === 'paid') {
          nextPaidAmount = totalAmount;
        } else if (nextPaidAmount > 0 && nextPaidAmount < totalAmount) {
          nextPayStatus = 'partial';
        } else if (payStatusSelect === 'unpaid') {
          nextPaidAmount = 0;
        }

        const { data, error } = await supabaseClient
          .from('erp_transactions')
          .update({
            tx_date: txDate,
            tx_type: formTxType,
            partner_id: partnerId,
            partner_name: partnerName,
            partner_biz_no: partnerBizNo,
            item_id: itemId,
            item_name: itemName,
            spec,
            unit,
            quantity,
            unit_price: unitPrice,
            tax_type: taxType,
            supply_amount: supplyAmount,
            vat_amount: vatAmount,
            total_amount: totalAmount,
            evidence_type: evidenceType,
            payment_status: nextPayStatus,
            paid_amount: nextPaidAmount,
            memo,
            updated_at: new Date().toISOString()
          })
          .eq('id', editId)
          .eq('user_id', auth.user.id)
          .select();
        if (error) throw error;
        if (data?.[0]) {
          st().transactions = st().transactions.map((t) => (Number(t.id) === editId ? data[0] : t));
        }
        showToast('매입·매출 전표를 수정했습니다.');
      } else {
        const paidAmount = payStatusSelect === 'paid' ? totalAmount : 0;
        const { data, error } = await supabaseClient
          .from('erp_transactions')
          .insert({
            user_id: auth.user.id,
            tx_date: txDate,
            tx_type: formTxType,
            partner_id: partnerId,
            partner_name: partnerName,
            partner_biz_no: partnerBizNo,
            item_id: itemId,
            item_name: itemName,
            spec,
            unit,
            quantity,
            unit_price: unitPrice,
            tax_type: taxType,
            supply_amount: supplyAmount,
            vat_amount: vatAmount,
            total_amount: totalAmount,
            evidence_type: evidenceType,
            payment_status: payStatusSelect,
            paid_amount: paidAmount,
            stock_applied: applyStock,
            memo
          })
          .select();
        if (error) throw error;
        const createdTx = data?.[0];
        if (createdTx) {
          st().transactions = [createdTx, ...st().transactions];

          // 1) 재고 자동 반영
          if (applyStock) {
            const item = st().items.find((i) => Number(i.id) === itemId);
            if (item) {
              const delta = formTxType === 'sale' ? -quantity : quantity;
              const nextStock = Math.round(((Number(item.current_stock) || 0) + delta) * 100) / 100;
              const { data: updatedItem, error: itemErr } = await supabaseClient
                .from('erp_items')
                .update({ current_stock: nextStock, updated_at: new Date().toISOString() })
                .eq('id', itemId)
                .eq('user_id', auth.user.id)
                .select();
              if (!itemErr && updatedItem?.[0]) {
                st().items = st().items.map((i) => (Number(i.id) === itemId ? updatedItem[0] : i));
              }

              const { data: mvData } = await supabaseClient
                .from('erp_inventory_movements')
                .insert({
                  user_id: auth.user.id,
                  move_date: txDate,
                  item_id: itemId,
                  item_name: itemName,
                  move_type: formTxType === 'sale' ? 'out' : 'in',
                  quantity_delta: delta,
                  stock_after: nextStock,
                  unit_cost: unitPrice,
                  tx_id: createdTx.id,
                  memo: `${formTxType === 'sale' ? '매출 출고' : '매입 입고'}: ${partnerName}`
                })
                .select();
              if (mvData?.[0]) st().movements = [mvData[0], ...st().movements];
            }
          }

          // 2) 입출금 장부 자동 기록
          if (autoCash && totalAmount > 0) {
            await app().ensureDefaultAccounts();
            const accSelect = document.getElementById('salesTxAccountSelect');
            const accId = Number(accSelect?.value) || Number(st().accounts[0]?.id) || null;
            const accObj = st().accounts.find((a) => Number(a.id) === accId);
            const accName = accObj?.name || '사업자통장';

            const { data: cashData } = await supabaseClient
              .from('erp_cash_entries')
              .insert({
                user_id: auth.user.id,
                entry_date: txDate,
                flow_type: formTxType === 'sale' ? 'in' : 'out',
                account_id: accId,
                account_name: accName,
                category: formTxType === 'sale' ? '매출 입금(외상 회수)' : '매입 대금(외상 지급)',
                partner_id: partnerId,
                partner_name: partnerName,
                tx_id: createdTx.id,
                amount: totalAmount,
                memo: `${itemName}${memo ? ' - ' + memo : ''}`
              })
              .select();
            if (cashData?.[0]) st().cashEntries = [cashData[0], ...st().cashEntries];
          }
        }
        showToast(`${formTxType === 'sale' ? '매출' : '매입'} 전표를 저장했습니다.`);
      }

      app().saveLocalCache(auth.user.id);
      document.getElementById('salesTxDialog')?.close();
      app().renderAll();
    } catch (err) {
      console.error('[SalesTx] Save failed:', err);
      alert('전표 저장 실패: ' + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = editId ? '수정 저장' : '저장';
    }
  }

  async function deleteTransaction(txId) {
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const tx = st().transactions.find((t) => Number(t.id) === Number(txId));
    if (!tx) return;

    const stockNote = tx.stock_applied && tx.item_id ? '\n(자동 반영된 재고 수량도 함께 원복됩니다.)' : '';
    if (!confirm(`${tx.tx_date} ${tx.partner_name} (${tx.item_name}) 전표를 삭제하시겠습니까?${stockNote}`)) {
      return;
    }

    try {
      // 재고 자동 반영분 원복
      if (tx.stock_applied && tx.item_id) {
        const item = st().items.find((i) => Number(i.id) === Number(tx.item_id));
        if (item) {
          const reverseDelta = tx.tx_type === 'sale' ? Number(tx.quantity) : -Number(tx.quantity);
          const nextStock = Math.round(((Number(item.current_stock) || 0) + reverseDelta) * 100) / 100;
          const { data: updatedItem } = await supabaseClient
            .from('erp_items')
            .update({ current_stock: nextStock, updated_at: new Date().toISOString() })
            .eq('id', item.id)
            .eq('user_id', auth.user.id)
            .select();
          if (updatedItem?.[0]) {
            st().items = st().items.map((i) => (Number(i.id) === Number(item.id) ? updatedItem[0] : i));
          }
        }
        await supabaseClient
          .from('erp_inventory_movements')
          .delete()
          .eq('tx_id', tx.id)
          .eq('user_id', auth.user.id);
        st().movements = st().movements.filter((m) => Number(m.tx_id) !== Number(tx.id));
      }

      const { error } = await supabaseClient
        .from('erp_transactions')
        .delete()
        .eq('id', txId)
        .eq('user_id', auth.user.id);
      if (error) throw error;

      st().transactions = st().transactions.filter((t) => Number(t.id) !== Number(txId));
      app().saveLocalCache(auth.user.id);
      document.getElementById('salesTxDialog')?.close();
      app().renderAll();
      showToast('매입·매출 전표를 삭제했습니다.');
    } catch (err) {
      console.error('[SalesTx] Delete failed:', err);
      alert('전표 삭제 실패: ' + err.message);
    }
  }

  // ══════════════════════════════════════════════════════
  // 거래명세서 & 매입·매출장 인쇄 / CSV
  // ══════════════════════════════════════════════════════
  function printTransactionStatement(txId) {
    const tx = st().transactions.find((t) => Number(t.id) === Number(txId));
    if (!tx) return;

    const partner = tx.partner_id ? st().partners.find((p) => Number(p.id) === Number(tx.partner_id)) : null;
    const isSale = tx.tx_type === 'sale';
    const taxLabel = (app().TAX_TYPES[tx.tax_type] || app().TAX_TYPES.taxable).short;
    const evLabel = (app().EVIDENCE_TYPES[tx.evidence_type] || app().EVIDENCE_TYPES.other).label;

    const html = `
      <div class="ot-print-doc sales-print-statement">
        <div class="ot-print-head">
          <h1 class="ot-print-title">거 래 명 세 서 (${isSale ? '매출' : '매입'})</h1>
          <div class="ot-print-meta">
            <span><strong>거래일자:</strong> ${tx.tx_date} (${app().getWeekdayLabel(tx.tx_date)})</span>
            <span><strong>증빙:</strong> ${app().escapeHtml(evLabel)} (${taxLabel})</span>
            <span><strong>발행일:</strong> ${app().getLocalDateString()}</span>
          </div>
        </div>

        <div class="ot-print-worker-info">
          <div><strong>거래처 상호:</strong> ${app().escapeHtml(tx.partner_name)}</div>
          <div><strong>사업자번호:</strong> ${app().escapeHtml(tx.partner_biz_no || partner?.biz_no || '-')}</div>
          <div><strong>대표자:</strong> ${app().escapeHtml(partner?.ceo_name || '-')}</div>
          <div><strong>연락처:</strong> ${app().escapeHtml(partner?.phone || '-')}</div>
        </div>

        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>품목명</th>
              <th>규격</th>
              <th>단위</th>
              <th>수량</th>
              <th>단가</th>
              <th>공급가액</th>
              <th>세액</th>
              <th>합계</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="center-col">1</td>
              <td>${app().escapeHtml(tx.item_name)}</td>
              <td class="center-col">${app().escapeHtml(tx.spec || '-')}</td>
              <td class="center-col">${app().escapeHtml(tx.unit || 'EA')}</td>
              <td class="num-col">${app().formatQty(tx.quantity)}</td>
              <td class="num-col">${app().formatWon(tx.unit_price)}</td>
              <td class="num-col">${app().formatWon(tx.supply_amount)}</td>
              <td class="num-col">${app().formatWon(tx.vat_amount)}</td>
              <td class="num-col"><strong>${app().formatWon(tx.total_amount)}</strong></td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <th colspan="6">합계 금액</th>
              <td class="num-col">${app().formatWon(tx.supply_amount)}</td>
              <td class="num-col">${app().formatWon(tx.vat_amount)}</td>
              <td class="num-col">${app().formatWon(tx.total_amount)}</td>
            </tr>
          </tfoot>
        </table>
        ${tx.memo ? `<p class="ot-print-note"><strong>비고:</strong> ${app().escapeHtml(tx.memo)}</p>` : ''}
      </div>
    `;

    app().triggerSalesPrint('statement', html);
  }

  function printTxList() {
    const rows = getFilteredTransactions();
    if (rows.length === 0) {
      app().showToast('인쇄할 매입·매출 내역이 없습니다.');
      return;
    }
    const range = getTxRange();
    let sumSup = 0;
    let sumVat = 0;
    let sumTot = 0;

    const bodyHtml = rows
      .map((tx, idx) => {
        sumSup += Number(tx.supply_amount) || 0;
        sumVat += Number(tx.vat_amount) || 0;
        sumTot += Number(tx.total_amount) || 0;
        return `
          <tr>
            <td class="center-col">${idx + 1}</td>
            <td class="center-col">${tx.tx_date}</td>
            <td class="center-col">${tx.tx_type === 'sale' ? '매출' : '매입'}</td>
            <td>${app().escapeHtml(tx.partner_name)}</td>
            <td>${app().escapeHtml(tx.item_name)}</td>
            <td class="num-col">${app().formatQty(tx.quantity)} ${app().escapeHtml(tx.unit)}</td>
            <td class="num-col">${app().formatWon(tx.supply_amount)}</td>
            <td class="num-col">${app().formatWon(tx.vat_amount)}</td>
            <td class="num-col"><strong>${app().formatWon(tx.total_amount)}</strong></td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">매입·매출장</h1>
          <div class="ot-print-meta">
            <span><strong>조회 기간:</strong> ${app().escapeHtml(range.label)}</span>
            <span><strong>건수:</strong> ${rows.length}건</span>
            <span><strong>작성일:</strong> ${app().getLocalDateString()}</span>
          </div>
        </div>
        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>일자</th>
              <th>구분</th>
              <th>거래처</th>
              <th>품목</th>
              <th>수량</th>
              <th>공급가액</th>
              <th>세액</th>
              <th>합계</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
          <tfoot>
            <tr>
              <th colspan="6">합계 (${rows.length}건)</th>
              <td class="num-col">${app().formatWon(sumSup)}</td>
              <td class="num-col">${app().formatWon(sumVat)}</td>
              <td class="num-col">${app().formatWon(sumTot)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;
    app().triggerSalesPrint('tx-list', html);
  }

  function exportTxCsv() {
    const rows = getFilteredTransactions();
    if (rows.length === 0) {
      app().showToast('내보낼 매입·매출 내역이 없습니다.');
      return;
    }
    const range = getTxRange();
    const lines = [
      ['[매입·매출장]', range.label].map(app().csvCell).join(','),
      ['날짜', '구분', '거래처', '사업자번호', '품목', '규격', '단위', '수량', '단가', '공급가액', '부가세', '합계', '과세구분', '증빙', '결제상태', '메모'].map(app().csvCell).join(',')
    ];

    rows.forEach((tx) => {
      lines.push([
        tx.tx_date,
        tx.tx_type === 'sale' ? '매출' : '매입',
        tx.partner_name,
        tx.partner_biz_no || '',
        tx.item_name,
        tx.spec || '',
        tx.unit || 'EA',
        tx.quantity,
        tx.unit_price,
        tx.supply_amount,
        tx.vat_amount,
        tx.total_amount,
        (app().TAX_TYPES[tx.tax_type] || app().TAX_TYPES.taxable).short,
        (app().EVIDENCE_TYPES[tx.evidence_type] || app().EVIDENCE_TYPES.other).label,
        (app().PAYMENT_STATUS[tx.payment_status] || app().PAYMENT_STATUS.unpaid).label,
        tx.memo || ''
      ].map(app().csvCell).join(','));
    });

    app().downloadCsvFile(`sales-ledger-${range.start}-to-${range.end}.csv`, lines);
  }

  // ══════════════════════════════════════════════════════
  // 레벨 1 홈택스 전자세금계산서 엑셀/CSV 가져오기 & 일괄발급 양식 내보내기
  // ══════════════════════════════════════════════════════
  function parseCsvRows(text) {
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

  function normalizeHeader(h) {
    return String(h ?? '').replace(/[\s\r\n()]+/g, '').toLowerCase();
  }

  function parseHometaxDate(val) {
    const digits = String(val ?? '').replace(/\D/g, '');
    if (digits.length >= 8) {
      return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
    }
    return '';
  }

  function parseHometaxNum(val) {
    const num = Number(String(val ?? '').replace(/[,\s원]/g, ''));
    return Number.isFinite(num) ? Math.round(num) : 0;
  }

  function mapHometaxRows(rawRows) {
    let headerIdx = -1;
    let headers = [];

    for (let i = 0; i < Math.min(rawRows.length, 20); i++) {
      const norm = rawRows[i].map(normalizeHeader);
      const hasDate = norm.some((c) => c.includes('작성일자') || c.includes('발급일자') || c === '날짜');
      const hasAmount = norm.some((c) => c.includes('공급가액') || c.includes('합계금액'));
      if (hasDate && hasAmount) {
        headerIdx = i;
        headers = norm;
        break;
      }
    }

    if (headerIdx === -1) return [];

    const findCol = (preds) => {
      for (const pred of preds) {
        const idx = headers.findIndex(pred);
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const colDate = findCol([(c) => c.includes('작성일자'), (c) => c.includes('발급일자'), (c) => c === '날짜']);
    const colApproval = findCol([(c) => c.includes('승인번호')]);
    const colBuyerBiz = findCol([(c) => c.includes('공급받는자등록번호') || c.includes('공급받는자사업자번호')]);
    const colSellerBiz = findCol([(c) => c.includes('공급자등록번호') || c.includes('공급자사업자번호')]);
    const colAnyBiz = findCol([(c) => c.includes('사업자등록번호') || c.includes('등록번호')]);
    const colBuyerName = findCol([(c) => c.includes('공급받는자상호')]);
    const colSellerName = findCol([(c) => c.includes('공급자상호')]);
    const colAnyName = findCol([(c) => c === '상호' || c.includes('거래처명') || c.includes('상호')]);
    const colItem = findCol([(c) => c.includes('품목명'), (c) => c === '품목', (c) => c.includes('품명')]);
    const colSupply = findCol([(c) => c.includes('공급가액')]);
    const colVat = findCol([(c) => c === '세액' || c.includes('부가세')]);
    const colTotal = findCol([(c) => c.includes('합계금액'), (c) => c === '합계']);
    const colMemo = findCol([(c) => c === '비고' || c.includes('메모')]);
    const colKind = findCol([(c) => c.includes('전자세금계산서종류') || c.includes('종류') || c.includes('과세구분')]);

    const existingApprovals = new Set(
      st().transactions.map((t) => String(t.approval_no || '').trim()).filter(Boolean)
    );
    const existingKeys = new Set(
      st().transactions.map((t) => `${t.tx_date}|${t.tx_type}|${app().normalizeBizNo(t.partner_biz_no)}|${t.total_amount}`)
    );

    const parsed = [];
    for (let r = headerIdx + 1; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!row || row.every((v) => String(v ?? '').trim() === '')) continue;

      const txDate = parseHometaxDate(row[colDate]);
      if (!txDate) continue;

      const approvalNo = colApproval !== -1 ? String(row[colApproval] ?? '').trim() : '';
      const rawBiz = hometaxImportType === 'sale'
        ? (colBuyerBiz !== -1 ? row[colBuyerBiz] : row[colAnyBiz])
        : (colSellerBiz !== -1 ? row[colSellerBiz] : row[colAnyBiz]);
      const bizDigits = app().normalizeBizNo(rawBiz);
      const bizFormatted = app().formatBizNo(bizDigits);

      const rawName = hometaxImportType === 'sale'
        ? (colBuyerName !== -1 ? row[colBuyerName] : row[colAnyName])
        : (colSellerName !== -1 ? row[colSellerName] : row[colAnyName]);
      const partnerName = String(rawName ?? '').trim() || (bizFormatted || '미상 거래처');

      const supply = colSupply !== -1 ? Math.max(0, parseHometaxNum(row[colSupply])) : 0;
      const vat = colVat !== -1 ? Math.max(0, parseHometaxNum(row[colVat])) : 0;
      const total = colTotal !== -1 ? Math.max(0, parseHometaxNum(row[colTotal])) : (supply + vat);
      if (total === 0 && supply === 0) continue;

      const itemName = (colItem !== -1 ? String(row[colItem] ?? '').trim() : '') || '전자세금계산서';
      const memo = colMemo !== -1 ? String(row[colMemo] ?? '').trim() : '';
      const kindText = colKind !== -1 ? String(row[colKind] ?? '').trim() : '';

      let taxType = 'taxable';
      let evidenceType = 'tax_invoice';
      if (kindText.includes('영세')) taxType = 'zero_rated';
      else if (kindText.includes('면세') || kindText.includes('계산서') && !kindText.includes('세금계산서')) {
        taxType = 'exempt';
        evidenceType = 'invoice';
      } else if (vat === 0 && supply > 0) {
        taxType = 'exempt';
      }

      const dupKey = `${txDate}|${hometaxImportType}|${bizDigits}|${total}`;
      const isDuplicate = (approvalNo && existingApprovals.has(approvalNo)) || existingKeys.has(dupKey);

      parsed.push({
        tx_date: txDate,
        tx_type: hometaxImportType,
        approval_no: approvalNo,
        partner_name: partnerName,
        partner_biz_no: bizFormatted,
        biz_digits: bizDigits,
        item_name: itemName,
        supply_amount: supply || (total - vat),
        vat_amount: vat,
        total_amount: total || (supply + vat),
        tax_type: taxType,
        evidence_type: evidenceType,
        memo,
        isDuplicate
      });
    }

    return parsed;
  }

  function renderHometaxPreview() {
    const banner = document.getElementById('salesHometaxStatusBanner');
    const wrap = document.getElementById('salesHometaxPreviewWrap');
    const tbody = document.getElementById('salesHometaxPreviewBody');
    const confirmBtn = document.getElementById('salesBtnConfirmHometaxImport');
    const skipDup = Boolean(document.getElementById('salesHometaxSkipDupCheck')?.checked);

    if (!banner || !wrap || !tbody || !confirmBtn) return;

    if (hometaxParsedRows.length === 0) {
      banner.hidden = true;
      wrap.hidden = true;
      confirmBtn.disabled = true;
      return;
    }

    const validRows = skipDup ? hometaxParsedRows.filter((r) => !r.isDuplicate) : hometaxParsedRows;
    const dupCount = hometaxParsedRows.filter((r) => r.isDuplicate).length;

    banner.hidden = false;
    banner.innerHTML = `총 <strong>${hometaxParsedRows.length}건</strong> 인식됨 (중복 ${dupCount}건 · 등록 대상 <strong>${validRows.length}건</strong>)`;
    wrap.hidden = false;
    confirmBtn.disabled = validRows.length === 0;

    tbody.innerHTML = hometaxParsedRows
      .slice(0, 100)
      .map((r) => `
        <tr class="${r.isDuplicate && skipDup ? 'sales-row-muted' : ''}">
          <td>${r.isDuplicate ? '<span class="sales-badge is-partial">중복</span>' : '<span class="sales-badge is-paid">신규</span>'}</td>
          <td>${r.tx_date}</td>
          <td>${app().escapeHtml(r.partner_name)}</td>
          <td>${app().escapeHtml(r.item_name)}</td>
          <td class="num-col">${app().formatWon(r.supply_amount)}</td>
          <td class="num-col">${app().formatWon(r.vat_amount)}</td>
          <td class="num-col"><strong>${app().formatWon(r.total_amount)}</strong></td>
        </tr>
      `)
      .join('');
  }

  async function handleHometaxFileSelect(event) {
    const file = event.target.files?.[0];
    hometaxParsedRows = [];
    if (!file) {
      renderHometaxPreview();
      return;
    }

    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      let rawRows = [];

      if (ext === 'csv') {
        const buf = await file.arrayBuffer();
        let text = new TextDecoder('utf-8').decode(buf);
        if (!text.includes('일자') && !text.includes('상호')) {
          try {
            const euc = new TextDecoder('euc-kr').decode(buf);
            if (euc.includes('일자') || euc.includes('상호')) text = euc;
          } catch (_) {}
        }
        rawRows = parseCsvRows(text);
      } else {
        if (!window.XLSX) {
          alert('엑셀 파서(SheetJS)를 불러오지 못했습니다. CSV 형식으로 저장해 업로드해 주세요.');
          return;
        }
        const buf = await file.arrayBuffer();
        const wb = window.XLSX.read(buf, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (sheetName) {
          rawRows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false });
        }
      }

      hometaxParsedRows = mapHometaxRows(rawRows);
      if (hometaxParsedRows.length === 0) {
        alert('홈택스 전자세금계산서 목록 양식을 인식하지 못했습니다.\n(작성일자, 상호, 공급가액 열이 포함된 파일인지 확인해 주세요.)');
      }
      renderHometaxPreview();
    } catch (err) {
      console.error('[SalesTx] Hometax parse failed:', err);
      alert('파일 읽기 실패: ' + err.message);
    }
  }

  async function confirmHometaxImport() {
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    if (st().dbMissingTables) {
      alert('Supabase SQL Editor에서 scripts/create_sales_tables.sql 을 먼저 실행해 주세요.');
      return;
    }

    const skipDup = Boolean(document.getElementById('salesHometaxSkipDupCheck')?.checked);
    const autoPartner = Boolean(document.getElementById('salesHometaxAutoPartnerCheck')?.checked);
    const targets = skipDup ? hometaxParsedRows.filter((r) => !r.isDuplicate) : hometaxParsedRows;
    if (targets.length === 0) return;

    const btn = document.getElementById('salesBtnConfirmHometaxImport');
    btn.disabled = true;
    btn.textContent = '등록 중...';

    try {
      const partnerByBiz = new Map();
      const partnerByName = new Map();
      st().partners.forEach((p) => {
        const d = app().normalizeBizNo(p.biz_no);
        if (d) partnerByBiz.set(d, p);
        partnerByName.set(String(p.name || '').trim().toLowerCase(), p);
      });

      if (autoPartner) {
        const toCreate = [];
        const pendingKeys = new Set();
        targets.forEach((r) => {
          const matched = (r.biz_digits && partnerByBiz.get(r.biz_digits))
            || partnerByName.get(r.partner_name.toLowerCase());
          const dedupKey = r.biz_digits || r.partner_name.toLowerCase();
          if (!matched && !pendingKeys.has(dedupKey)) {
            pendingKeys.add(dedupKey);
            toCreate.push({
              user_id: auth.user.id,
              name: r.partner_name,
              partner_type: hometaxImportType === 'sale' ? 'customer' : 'supplier',
              business_status: 'active',
              biz_no: r.partner_biz_no,
              memo: '홈택스 가져오기 자동등록'
            });
          }
        });

        if (toCreate.length > 0) {
          const { data: newPartners, error: pErr } = await supabaseClient
            .from('erp_partners')
            .upsert(toCreate, { onConflict: 'user_id,name', ignoreDuplicates: true })
            .select();
          if (!pErr && Array.isArray(newPartners)) {
            newPartners.forEach((p) => {
              st().partners.push(p);
              const d = app().normalizeBizNo(p.biz_no);
              if (d) partnerByBiz.set(d, p);
              partnerByName.set(String(p.name || '').trim().toLowerCase(), p);
            });
          }
        }
      }

      const payload = targets.map((r) => {
        const matched = (r.biz_digits && partnerByBiz.get(r.biz_digits))
          || partnerByName.get(r.partner_name.toLowerCase());
        return {
          user_id: auth.user.id,
          tx_date: r.tx_date,
          tx_type: r.tx_type,
          partner_id: matched ? Number(matched.id) : null,
          partner_name: matched ? matched.name : r.partner_name,
          partner_biz_no: r.partner_biz_no || (matched?.biz_no || ''),
          item_id: null,
          item_name: r.item_name,
          spec: '',
          unit: 'EA',
          quantity: 1,
          unit_price: r.supply_amount,
          tax_type: r.tax_type,
          supply_amount: r.supply_amount,
          vat_amount: r.vat_amount,
          total_amount: r.total_amount,
          evidence_type: r.evidence_type,
          payment_status: 'unpaid',
          paid_amount: 0,
          stock_applied: false,
          approval_no: r.approval_no,
          memo: r.memo
        };
      });

      const { data: inserted, error: txErr } = await supabaseClient
        .from('erp_transactions')
        .insert(payload)
        .select();
      if (txErr) throw txErr;

      if (Array.isArray(inserted)) {
        st().transactions = [...inserted, ...st().transactions];
      }

      app().saveLocalCache(auth.user.id);
      document.getElementById('salesHometaxImportDialog')?.close();
      app().renderAll();
      app().showToast(`홈택스 내역 ${inserted?.length || payload.length}건을 등록했습니다.`);
    } catch (err) {
      console.error('[SalesTx] Hometax import failed:', err);
      alert('홈택스 일괄 등록 실패: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '가져오기 실행';
    }
  }

  function exportHometaxBulkForm() {
    const rows = getFilteredTransactions().filter(
      (tx) => tx.tx_type === 'sale' && (tx.evidence_type === 'tax_invoice' || tx.evidence_type === 'invoice')
    );

    if (rows.length === 0) {
      app().showToast('내보낼 매출 (세금)계산서 전표가 없습니다.');
      return;
    }

    const partnerById = new Map(st().partners.map((p) => [Number(p.id), p]));
    const range = getTxRange();

    const aoa = [
      [
        '전자(세금)계산서 종류',
        '작성일자',
        '공급받는자 등록번호',
        '공급받는자 상호',
        '공급받는자 성명',
        '공급받는자 사업장주소',
        '공급받는자 이메일',
        '품목',
        '규격',
        '수량',
        '단가',
        '공급가액',
        '세액',
        '비고'
      ]
    ];

    rows.forEach((tx) => {
      const partner = tx.partner_id ? partnerById.get(Number(tx.partner_id)) : null;
      const bizDigits = app().normalizeBizNo(tx.partner_biz_no || partner?.biz_no || '');
      const kindCode = tx.tax_type === 'zero_rated'
        ? '02(영세율)'
        : tx.tax_type === 'exempt'
          ? '01(일반계산서)'
          : '01(일반)';

      aoa.push([
        kindCode,
        tx.tx_date.replace(/-/g, ''),
        bizDigits,
        tx.partner_name,
        partner?.ceo_name || '',
        partner?.address || '',
        partner?.email || '',
        tx.item_name,
        tx.spec || '',
        Number(tx.quantity) || 1,
        Number(tx.unit_price) || 0,
        Number(tx.supply_amount) || 0,
        Number(tx.vat_amount) || 0,
        tx.memo || ''
      ]);
    });

    app().downloadXlsxOrCsv(`hometax-bulk-issue-${range.start}-to-${range.end}`, '일괄발급양식', aoa);
  }

  function openHometaxImportModal() {
    if (!app().getAuth().hasAccess) return;
    hometaxParsedRows = [];
    const fileInput = document.getElementById('salesHometaxFileInput');
    if (fileInput) fileInput.value = '';
    document.querySelectorAll('[data-hometax-type]').forEach((btn) => {
      const act = btn.dataset.hometaxType === hometaxImportType;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });
    renderHometaxPreview();
    const dlg = document.getElementById('salesHometaxImportDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  function init() {
    document.getElementById('salesBtnNewTx')?.addEventListener('click', () => openTxModal(null));
    document.getElementById('salesBtnManagePartners')?.addEventListener('click', () => app().openPartnersModal());
    document.getElementById('salesBtnHometaxImport')?.addEventListener('click', openHometaxImportModal);
    document.getElementById('salesBtnHometaxExport')?.addEventListener('click', exportHometaxBulkForm);
    document.getElementById('salesBtnPrintTxList')?.addEventListener('click', printTxList);
    document.getElementById('salesBtnCsvTxList')?.addEventListener('click', exportTxCsv);

    // 기간 & 필터
    document.querySelectorAll('[data-sales-tx-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st().txMode = btn.dataset.salesTxMode;
        render();
      });
    });

    document.getElementById('salesTxBtnPrevMonth')?.addEventListener('click', () => {
      st().txMonth = app().shiftMonthString(st().txMonth, -1);
      render();
    });
    document.getElementById('salesTxBtnNextMonth')?.addEventListener('click', () => {
      st().txMonth = app().shiftMonthString(st().txMonth, 1);
      render();
    });
    document.getElementById('salesTxBtnThisMonth')?.addEventListener('click', () => {
      st().txMonth = app().getLocalMonthString();
      render();
    });
    document.getElementById('salesTxMonthInput')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().txMonth = e.target.value;
        render();
      }
    });
    document.getElementById('salesTxStartDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().txStartDate = e.target.value;
        render();
      }
    });
    document.getElementById('salesTxEndDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().txEndDate = e.target.value;
        render();
      }
    });
    document.getElementById('salesTxTypeFilter')?.addEventListener('change', (e) => {
      st().txTypeFilter = e.target.value;
      render();
    });
    document.getElementById('salesTxPartnerFilter')?.addEventListener('change', (e) => {
      st().txPartnerFilter = e.target.value;
      render();
    });
    document.getElementById('salesTxPaymentFilter')?.addEventListener('change', (e) => {
      st().txPaymentFilter = e.target.value;
      render();
    });
    document.getElementById('salesTxSearchInput')?.addEventListener('input', (e) => {
      st().txSearch = e.target.value || '';
      render();
    });

    // 전표 모달 이벤트
    document.querySelectorAll('[data-tx-form-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formTxType = btn.dataset.txFormType;
        syncTxTypeButtons();
        // 품목이 선택되어 있으면 매입/매출 단가 자동 전환
        const itemId = Number(document.getElementById('salesTxItemSelect')?.value);
        if (itemId) {
          const item = st().items.find((i) => Number(i.id) === itemId);
          if (item) {
            document.getElementById('salesTxUnitPriceInput').value = String(
              formTxType === 'sale' ? (item.sale_price || 0) : (item.purchase_price || 0)
            );
            recalculateTxAmounts();
          }
        }
      });
    });

    document.getElementById('salesTxPartnerSelect')?.addEventListener('change', (e) => {
      const id = Number(e.target.value);
      if (id) {
        const partner = st().partners.find((p) => Number(p.id) === id);
        if (partner) {
          document.getElementById('salesTxPartnerNameInput').value = partner.name || '';
          document.getElementById('salesTxPartnerBizNoInput').value = app().formatBizNo(partner.biz_no || '');
        }
      }
      updateTxPartnerWarning();
    });

    document.getElementById('salesTxItemSelect')?.addEventListener('change', (e) => {
      const id = Number(e.target.value);
      if (id) {
        const item = st().items.find((i) => Number(i.id) === id);
        if (item) {
          document.getElementById('salesTxItemNameInput').value = item.name || '';
          document.getElementById('salesTxSpecInput').value = item.spec || '';
          document.getElementById('salesTxUnitInput').value = item.unit || 'EA';
          document.getElementById('salesTxUnitPriceInput').value = String(
            formTxType === 'sale' ? (item.sale_price || 0) : (item.purchase_price || 0)
          );
          recalculateTxAmounts();
        }
      }
    });

    document.getElementById('salesTxBtnQuickPartner')?.addEventListener('click', () => {
      app().openPartnerFormModal(null, (created) => {
        populateTxPartnerSelect(created.id);
        document.getElementById('salesTxPartnerNameInput').value = created.name || '';
        document.getElementById('salesTxPartnerBizNoInput').value = app().formatBizNo(created.biz_no || '');
        updateTxPartnerWarning();
      });
    });

    document.getElementById('salesTxBtnQuickItem')?.addEventListener('click', () => {
      window.SalesInventoryModule?.openItemModal?.(null, (created) => {
        populateTxItemSelect(created.id);
        document.getElementById('salesTxItemNameInput').value = created.name || '';
        document.getElementById('salesTxSpecInput').value = created.spec || '';
        document.getElementById('salesTxUnitInput').value = created.unit || 'EA';
        document.getElementById('salesTxUnitPriceInput').value = String(
          formTxType === 'sale' ? (created.sale_price || 0) : (created.purchase_price || 0)
        );
        recalculateTxAmounts();
      });
    });

    ['salesTxQtyInput', 'salesTxUnitPriceInput', 'salesTxTaxTypeSelect', 'salesTxVatIncludedCheck'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', recalculateTxAmounts);
      }
    });
    document.getElementById('salesTxSupplyInput')?.addEventListener('input', syncTxTotalFromSupplyVat);
    document.getElementById('salesTxVatInput')?.addEventListener('input', syncTxTotalFromSupplyVat);
    document.getElementById('salesTxPaymentStatusSelect')?.addEventListener('change', syncTxPaymentOptionsVisibility);
    document.getElementById('salesTxForm')?.addEventListener('submit', handleTxSubmit);
    document.getElementById('salesBtnDeleteTx')?.addEventListener('click', () => {
      const id = Number(document.getElementById('salesTxEditId')?.value);
      if (id) deleteTransaction(id);
    });

    // 홈택스 모달 이벤트
    document.querySelectorAll('[data-hometax-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hometaxImportType = btn.dataset.hometaxType;
        document.querySelectorAll('[data-hometax-type]').forEach((b) => {
          const act = b.dataset.hometaxType === hometaxImportType;
          b.classList.toggle('active', act);
          b.setAttribute('aria-pressed', String(act));
        });
        const fileInput = document.getElementById('salesHometaxFileInput');
        if (fileInput?.files?.[0]) {
          handleHometaxFileSelect({ target: fileInput });
        }
      });
    });
    document.getElementById('salesHometaxFileInput')?.addEventListener('change', handleHometaxFileSelect);
    document.getElementById('salesHometaxSkipDupCheck')?.addEventListener('change', renderHometaxPreview);
    document.getElementById('salesBtnConfirmHometaxImport')?.addEventListener('click', confirmHometaxImport);
  }

  window.SalesApp?.registerModule('tx', { init, render });
})();
