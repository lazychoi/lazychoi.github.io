/* ══════════════════════════════════════════════════════
   sales-tx.js — 간편 매입·매출 내역 관리, 원클릭 정산, 거래명세서/CSV
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const app = () => window.SalesApp;
  const st = () => app().state;

  let formTxType = 'sale';
  let formVatMode = 'included'; // 'included' | 'excluded' | 'exempt'
  let formPayStatus = 'paid';   // 'paid' | 'unpaid'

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
      if (s.txQuickFilter === 'sale' && tx.tx_type !== 'sale') return false;
      if (s.txQuickFilter === 'purchase' && tx.tx_type !== 'purchase') return false;
      if (s.txQuickFilter === 'unpaid' && tx.payment_status === 'paid') return false;

      if (s.txPartnerFilter !== 'all') {
        const key = tx.partner_id ? `id:${Number(tx.partner_id)}` : `name:${tx.partner_name}`;
        if (key !== s.txPartnerFilter) return false;
      }
      if (q) {
        const hay = `${tx.partner_name} ${tx.item_name} ${tx.spec} ${tx.memo} ${tx.partner_biz_no}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function updateItemSuggestions() {
    const datalist = document.getElementById('salesItemSuggestions');
    if (!datalist) return;
    const seen = new Set();
    const options = [];
    for (const tx of st().transactions) {
      const name = String(tx.item_name || '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      options.push(`<option value="${app().escapeHtml(name)}"></option>`);
      if (seen.size >= 40) break;
    }
    datalist.innerHTML = options.join('');
  }

  function syncTxFilterControls() {
    const s = st();
    document.querySelectorAll('[data-sales-tx-mode]').forEach((btn) => {
      const active = btn.dataset.salesTxMode === s.txMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    document.querySelectorAll('[data-sales-quick-filter]').forEach((btn) => {
      const active = btn.dataset.salesQuickFilter === s.txQuickFilter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const unpaidCard = document.getElementById('salesKpiUnpaidCard');
    if (unpaidCard) {
      unpaidCard.classList.toggle('is-filter-active', s.txQuickFilter === 'unpaid');
      unpaidCard.setAttribute('aria-pressed', String(s.txQuickFilter === 'unpaid'));
    }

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

  function getEasyPayLabel(tx) {
    if (tx.payment_status === 'paid') return '✓ 완료';
    if (tx.payment_status === 'partial') {
      return tx.tx_type === 'sale' ? '일부 받음' : '일부 보냄';
    }
    return tx.tx_type === 'sale' ? '미수 (클릭)' : '미지급 (클릭)';
  }

  function render() {
    if (!app()) return;
    syncTxFilterControls();
    updateItemSuggestions();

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
    document.getElementById('salesKpiSaleSub').textContent = `${saleCount}건 · 부가세 제외 ${app().formatWon(saleSupply)}`;
    document.getElementById('salesKpiPurchaseTotal').textContent = app().formatWon(purchaseTotal);
    document.getElementById('salesKpiPurchaseSub').textContent = `${purchaseCount}건 · 부가세 제외 ${app().formatWon(purchaseSupply)}`;
    document.getElementById('salesKpiNetMargin').textContent = app().formatWon(netTotal);
    document.getElementById('salesKpiMarginSub').textContent = `부가세 제외 차액 ${app().formatWon(netSupply)}`;
    document.getElementById('salesKpiReceivablePayable').textContent = `${app().formatWon(receivable)} / ${app().formatWon(payable)}`;

    const netCard = document.getElementById('salesKpiNetCard');
    if (netCard) {
      netCard.classList.toggle('is-positive', netTotal > 0);
      netCard.classList.toggle('is-negative', netTotal < 0);
    }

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
        const payLabel = getEasyPayLabel(tx);
        const qtyNum = Number(tx.quantity) || 1;
        const qtyStr = `${app().formatQty(qtyNum)}${tx.unit ? ' ' + app().escapeHtml(tx.unit) : ''}`;
        const specStr = tx.spec ? ` (${app().escapeHtml(tx.spec)})` : '';
        const showQtySub = qtyNum !== 1 || Boolean(tx.spec);
        const vatSubText = vat > 0
          ? `공급가 ${app().formatWon(sup)} · 부가세 ${app().formatWon(vat)}`
          : '부가세 없음';

        return `
          <tr>
            <th scope="row">${tx.tx_date} <span class="sales-wday">(${app().getWeekdayLabel(tx.tx_date)})</span></th>
            <td><span class="sales-badge ${isSale ? 'is-sale' : 'is-purchase'}">${isSale ? '매출' : '매입'}</span></td>
            <td>${app().escapeHtml(tx.partner_name)}${pStatusBadge}</td>
            <td>
              <div class="sales-cell-main">${app().escapeHtml(tx.item_name)}${specStr}</div>
              ${showQtySub ? `<div class="sales-cell-sub">${qtyStr} × ${app().formatWon(tx.unit_price)}</div>` : ''}
              ${tx.memo ? `<div class="sales-cell-memo">${app().escapeHtml(tx.memo)}</div>` : ''}
            </td>
            <td class="num-col">
              <div class="total-cell">${app().formatWon(tot)}</div>
              <div class="sales-cell-sub">${vatSubText}</div>
            </td>
            <td>
              <button type="button" class="sales-pay-toggle-btn ${payMeta.cls}" data-sales-toggle-pay="${tx.id}" title="클릭해서 정산 완료/미정산 상태를 바꿉니다">${payLabel}</button>
              <div class="sales-cell-sub">${app().escapeHtml(evLabel)}</div>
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
        <td class="num-col">
          <div class="total-cell">${app().formatWon(sumTotal)}</div>
          <div class="sales-cell-sub">공급가 ${app().formatWon(sumSupply)} · 부가세 ${app().formatWon(sumVat)}</div>
        </td>
        <td colspan="2" class="empty-mobile-cell"></td>
      </tr>
    `;

    tbody.querySelectorAll('[data-sales-toggle-pay]').forEach((btn) => {
      btn.addEventListener('click', () => toggleTransactionPayment(Number(btn.dataset.salesTogglePay), btn));
    });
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
  // 원클릭 정산 상태 전환
  // ══════════════════════════════════════════════════════
  async function toggleTransactionPayment(txId, btnEl) {
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const tx = st().transactions.find((t) => Number(t.id) === Number(txId));
    if (!tx) return;

    const willBePaid = tx.payment_status !== 'paid';
    const nextStatus = willBePaid ? 'paid' : 'unpaid';
    const nextPaidAmount = willBePaid ? (Number(tx.total_amount) || 0) : 0;

    if (btnEl) btnEl.disabled = true;

    try {
      const { data, error } = await supabaseClient
        .from('erp_transactions')
        .update({
          payment_status: nextStatus,
          paid_amount: nextPaidAmount,
          updated_at: new Date().toISOString()
        })
        .eq('id', txId)
        .eq('user_id', auth.user.id)
        .select();
      if (error) throw error;

      if (data?.[0]) {
        st().transactions = st().transactions.map((t) => (Number(t.id) === Number(txId) ? data[0] : t));
      }
      app().saveLocalCache(auth.user.id);
      app().renderAll();
      app().showToast(willBePaid ? '정산 완료로 변경했습니다.' : '미정산 상태로 변경했습니다.');
    } catch (err) {
      console.error('[SalesTx] Toggle payment failed:', err);
      alert('정산 상태 변경 실패: ' + err.message);
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  // ══════════════════════════════════════════════════════
  // 간편 매입·매출 입력 / 수정 모달
  // ══════════════════════════════════════════════════════
  function syncTxTypeButtons() {
    document.querySelectorAll('[data-tx-form-type]').forEach((btn) => {
      const act = btn.dataset.txFormType === formTxType;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });

    const paidBtn = document.getElementById('salesTxBtnPayPaid');
    const unpaidBtn = document.getElementById('salesTxBtnPayUnpaid');
    if (paidBtn) {
      paidBtn.textContent = formTxType === 'sale' ? '받음 (정산 완료)' : '보냄 (정산 완료)';
    }
    if (unpaidBtn) {
      unpaidBtn.textContent = formTxType === 'sale' ? '아직 못 받음 (미수)' : '아직 안 보냄 (미지급)';
    }

    const editId = Number(document.getElementById('salesTxEditId')?.value) || 0;
    const titleEl = document.getElementById('salesTxDialogTitle');
    if (!editId && titleEl) {
      titleEl.textContent = formTxType === 'sale' ? '🧾 매출 기록하기' : '🧾 매입 기록하기';
    }
  }

  function syncVatModeButtons() {
    document.querySelectorAll('[data-tx-vat-mode]').forEach((btn) => {
      const act = btn.dataset.txVatMode === formVatMode;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });
  }

  function syncPayStatusButtons() {
    document.querySelectorAll('[data-tx-pay-status]').forEach((btn) => {
      const act = btn.dataset.txPayStatus === formPayStatus;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });
  }

  function populateTxPartnerSelect(selectedId = '') {
    const sel = document.getElementById('salesTxPartnerSelect');
    if (!sel) return;
    const opts = ['<option value="">직접 입력 (아래에 거래처 이름 적기)</option>'];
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

  function syncPartnerManualVisibility() {
    const selVal = document.getElementById('salesTxPartnerSelect')?.value || '';
    const manualWrap = document.getElementById('salesTxPartnerManualWrap');
    const nameInput = document.getElementById('salesTxPartnerNameInput');
    const isManual = !selVal;
    if (manualWrap) manualWrap.hidden = !isManual;
    if (nameInput) nameInput.required = isManual;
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
      warnEl.textContent = `⚠️ 폐업 상태인 거래처입니다${partner.closed_date ? ` (${partner.closed_date})` : ''}. 거래 전 확인이 필요합니다.`;
    } else {
      warnEl.textContent = `⚠️ 휴업 상태인 거래처입니다${partner.closed_date ? ` (${partner.closed_date})` : ''}. 거래 전 영업 상태를 확인해 주세요.`;
    }
  }

  function updateCalcPreview() {
    const previewEl = document.getElementById('salesTxCalcPreview');
    if (!previewEl) return;
    const supply = Math.max(0, Math.round(Number(document.getElementById('salesTxSupplyInput')?.value) || 0));
    const vat = Math.max(0, Math.round(Number(document.getElementById('salesTxVatInput')?.value) || 0));
    const total = Math.max(0, Math.round(Number(document.getElementById('salesTxTotalInput')?.value) || 0));

    if (document.getElementById('salesTxZeroRatedCheck')?.checked) {
      previewEl.textContent = `공급가 ${app().formatWon(supply)} + 부가세 0원 (영세율) = 합계 ${app().formatWon(total)}`;
    } else if (vat === 0 && formVatMode === 'exempt') {
      previewEl.textContent = `공급가 ${app().formatWon(supply)} + 부가세 없음 (면세) = 합계 ${app().formatWon(total)}`;
    } else {
      previewEl.textContent = `공급가 ${app().formatWon(supply)} + 부가세 ${app().formatWon(vat)} = 합계 ${app().formatWon(total)}`;
    }
  }

  function recalculateFromMainAmount() {
    const rawAmt = Math.max(0, Math.round(Number(document.getElementById('salesTxAmountInput')?.value) || 0));
    const zeroRated = Boolean(document.getElementById('salesTxZeroRatedCheck')?.checked);

    let taxType = 'taxable';
    let vatIncluded = formVatMode === 'included';
    if (zeroRated) {
      taxType = 'zero_rated';
      vatIncluded = false;
    } else if (formVatMode === 'exempt') {
      taxType = 'exempt';
      vatIncluded = false;
    }

    const { supply, vat, total } = app().calcTaxBreakdown(1, rawAmt, taxType, vatIncluded);
    document.getElementById('salesTxSupplyInput').value = String(supply);
    document.getElementById('salesTxVatInput').value = String(vat);
    document.getElementById('salesTxTotalInput').value = String(total);

    const qtyInput = document.getElementById('salesTxQtyInput');
    const unitPriceInput = document.getElementById('salesTxUnitPriceInput');
    if (qtyInput && unitPriceInput && Number(qtyInput.value) === 1 && document.activeElement !== unitPriceInput) {
      unitPriceInput.value = String(rawAmt);
    }

    updateCalcPreview();
  }

  function recalculateFromQtyPrice() {
    const qty = Math.max(0, Number(document.getElementById('salesTxQtyInput')?.value) || 0);
    const unitPrice = Math.max(0, Number(document.getElementById('salesTxUnitPriceInput')?.value) || 0);
    const amountInput = document.getElementById('salesTxAmountInput');
    if (amountInput) {
      amountInput.value = String(Math.round(qty * unitPrice));
    }
    recalculateFromMainAmount();
  }

  function syncTxTotalFromSupplyVat() {
    const supply = Math.max(0, Math.round(Number(document.getElementById('salesTxSupplyInput')?.value) || 0));
    const vat = Math.max(0, Math.round(Number(document.getElementById('salesTxVatInput')?.value) || 0));
    const total = supply + vat;
    document.getElementById('salesTxTotalInput').value = String(total);
    const amountInput = document.getElementById('salesTxAmountInput');
    if (amountInput) {
      amountInput.value = String(formVatMode === 'excluded' ? supply : total);
    }
    updateCalcPreview();
  }

  function openTxModal(editTxId = null, defaultType = 'sale') {
    if (!app().getAuth().hasAccess) return;

    const form = document.getElementById('salesTxForm');
    if (form) form.reset();

    const tx = editTxId ? st().transactions.find((t) => Number(t.id) === Number(editTxId)) : null;
    const titleEl = document.getElementById('salesTxDialogTitle');
    const delBtn = document.getElementById('salesBtnDeleteTx');
    const submitBtn = document.getElementById('salesBtnSubmitTx');
    const detailsWrap = document.getElementById('salesTxDetailsWrap');

    const matchedPartner = tx?.partner_id
      ? st().partners.find((p) => Number(p.id) === Number(tx.partner_id))
      : null;
    populateTxPartnerSelect(matchedPartner ? matchedPartner.id : '');

    if (tx) {
      if (titleEl) titleEl.textContent = '✏️ 내역 수정하기';
      formTxType = tx.tx_type || 'sale';
      formPayStatus = tx.payment_status === 'paid' ? 'paid' : 'unpaid';

      const zeroRatedEl = document.getElementById('salesTxZeroRatedCheck');
      if (tx.tax_type === 'exempt') {
        formVatMode = 'exempt';
        if (zeroRatedEl) zeroRatedEl.checked = false;
      } else if (tx.tax_type === 'zero_rated') {
        formVatMode = 'exempt';
        if (zeroRatedEl) zeroRatedEl.checked = true;
      } else {
        formVatMode = 'included';
        if (zeroRatedEl) zeroRatedEl.checked = false;
      }

      document.getElementById('salesTxEditId').value = String(tx.id);
      document.getElementById('salesTxDateInput').value = tx.tx_date || app().getLocalDateString();
      document.getElementById('salesTxPartnerNameInput').value = tx.partner_name || '';
      document.getElementById('salesTxPartnerBizNoInput').value = app().formatBizNo(tx.partner_biz_no || '');
      document.getElementById('salesTxItemNameInput').value = tx.item_name || '';
      document.getElementById('salesTxSpecInput').value = tx.spec || '';
      document.getElementById('salesTxUnitInput').value = tx.unit || 'EA';
      document.getElementById('salesTxQtyInput').value = String(tx.quantity ?? 1);
      document.getElementById('salesTxUnitPriceInput').value = String(tx.unit_price ?? 0);
      document.getElementById('salesTxEvidenceSelect').value = tx.evidence_type || 'tax_invoice';
      document.getElementById('salesTxAmountInput').value = String(tx.total_amount ?? 0);
      document.getElementById('salesTxSupplyInput').value = String(tx.supply_amount ?? 0);
      document.getElementById('salesTxVatInput').value = String(tx.vat_amount ?? 0);
      document.getElementById('salesTxTotalInput').value = String(tx.total_amount ?? 0);
      document.getElementById('salesTxMemoInput').value = tx.memo || '';

      if (detailsWrap) {
        detailsWrap.open = (Number(tx.quantity) !== 1) || Boolean(tx.spec) || (tx.tax_type === 'zero_rated');
      }
      if (delBtn) delBtn.hidden = false;
      if (submitBtn) submitBtn.textContent = '수정 저장';
      updateCalcPreview();
    } else {
      formTxType = defaultType === 'purchase' ? 'purchase' : 'sale';
      formVatMode = 'included';
      formPayStatus = 'paid';

      document.getElementById('salesTxEditId').value = '';
      document.getElementById('salesTxDateInput').value = app().getLocalDateString();
      document.getElementById('salesTxPartnerNameInput').value = '';
      document.getElementById('salesTxPartnerBizNoInput').value = '';
      document.getElementById('salesTxUnitInput').value = 'EA';
      document.getElementById('salesTxQtyInput').value = '1';
      document.getElementById('salesTxUnitPriceInput').value = '0';
      document.getElementById('salesTxEvidenceSelect').value = 'tax_invoice';
      document.getElementById('salesTxZeroRatedCheck').checked = false;
      document.getElementById('salesTxAmountInput').value = '';
      recalculateFromMainAmount();

      if (detailsWrap) detailsWrap.open = false;
      if (delBtn) delBtn.hidden = true;
      if (submitBtn) submitBtn.textContent = '저장';
    }

    syncTxTypeButtons();
    syncVatModeButtons();
    syncPayStatusButtons();
    syncPartnerManualVisibility();
    updateTxPartnerWarning();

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
    const prevTx = editId ? st().transactions.find((t) => Number(t.id) === editId) : null;

    const txDate = document.getElementById('salesTxDateInput')?.value || '';
    const partnerIdRaw = document.getElementById('salesTxPartnerSelect')?.value || '';
    const partnerId = partnerIdRaw ? Number(partnerIdRaw) : null;
    const selectedPartner = partnerId ? st().partners.find((p) => Number(p.id) === partnerId) : null;

    const partnerName = selectedPartner
      ? String(selectedPartner.name || '').trim()
      : (document.getElementById('salesTxPartnerNameInput')?.value || '').trim();
    const partnerBizNo = app().formatBizNo(
      document.getElementById('salesTxPartnerBizNoInput')?.value || selectedPartner?.biz_no || ''
    );

    const itemName = (document.getElementById('salesTxItemNameInput')?.value || '').trim();
    const spec = (document.getElementById('salesTxSpecInput')?.value || '').trim();
    const unit = (document.getElementById('salesTxUnitInput')?.value || 'EA').trim() || 'EA';
    const quantity = Math.max(0, Number(document.getElementById('salesTxQtyInput')?.value) || 0) || 1;

    const zeroRated = Boolean(document.getElementById('salesTxZeroRatedCheck')?.checked);
    const taxType = zeroRated ? 'zero_rated' : (formVatMode === 'exempt' ? 'exempt' : 'taxable');
    const evidenceType = document.getElementById('salesTxEvidenceSelect')?.value || 'tax_invoice';

    const supplyAmount = Math.max(0, Math.round(Number(document.getElementById('salesTxSupplyInput')?.value) || 0));
    const vatAmount = Math.max(0, Math.round(Number(document.getElementById('salesTxVatInput')?.value) || 0));
    const totalAmount = supplyAmount + vatAmount;

    let unitPrice = Math.max(0, Math.round(Number(document.getElementById('salesTxUnitPriceInput')?.value) || 0));
    if (unitPrice === 0 && supplyAmount > 0) {
      unitPrice = Math.round(supplyAmount / quantity);
    }

    const memo = (document.getElementById('salesTxMemoInput')?.value || '').trim();

    if (!txDate || !partnerName || !itemName || quantity <= 0) {
      alert('거래 날짜, 거래처 이름, 내용, 수량을 확인해 주세요.');
      return;
    }

    const submitBtn = document.getElementById('salesBtnSubmitTx');
    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    try {
      if (editId) {
        const nextPayStatus = formPayStatus;
        const nextPaidAmount = nextPayStatus === 'paid' ? totalAmount : 0;

        const { data, error } = await supabaseClient
          .from('erp_transactions')
          .update({
            tx_date: txDate,
            tx_type: formTxType,
            partner_id: partnerId,
            partner_name: partnerName,
            partner_biz_no: partnerBizNo,
            item_id: prevTx?.item_id ?? null,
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
        showToast('매입·매출 내역을 수정했습니다.');
      } else {
        const paidAmount = formPayStatus === 'paid' ? totalAmount : 0;
        const { data, error } = await supabaseClient
          .from('erp_transactions')
          .insert({
            user_id: auth.user.id,
            tx_date: txDate,
            tx_type: formTxType,
            partner_id: partnerId,
            partner_name: partnerName,
            partner_biz_no: partnerBizNo,
            item_id: null,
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
            payment_status: formPayStatus,
            paid_amount: paidAmount,
            stock_applied: false,
            memo
          })
          .select();
        if (error) throw error;
        if (data?.[0]) {
          st().transactions = [data[0], ...st().transactions];
        }
        app().showToast(`${formTxType === 'sale' ? '매출' : '매입'} 내역을 저장했습니다.`);
      }

      app().saveLocalCache(auth.user.id);
      document.getElementById('salesTxDialog')?.close();
      app().renderAll();
    } catch (err) {
      console.error('[SalesTx] Save failed:', err);
      alert('저장 실패: ' + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = editId ? '수정 저장' : '저장';
    }
  }

  function showToast(msg) {
    app().showToast(msg);
  }

  async function deleteTransaction(txId) {
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const tx = st().transactions.find((t) => Number(t.id) === Number(txId));
    if (!tx) return;

    if (!confirm(`${tx.tx_date} ${tx.partner_name} (${tx.item_name}) 내역을 삭제하시겠습니까?`)) {
      return;
    }

    try {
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
      app().showToast('매입·매출 내역을 삭제했습니다.');
    } catch (err) {
      console.error('[SalesTx] Delete failed:', err);
      alert('삭제 실패: ' + err.message);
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
              <th>내용</th>
              <th>수량</th>
              <th>공급가액</th>
              <th>부가세</th>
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
      ['날짜', '구분', '거래처', '사업자번호', '내용', '규격', '단위', '수량', '단가', '공급가액', '부가세', '합계', '과세구분', '증빙', '정산상태', '메모'].map(app().csvCell).join(',')
    ];

    rows.forEach((tx) => {
      const payText = tx.payment_status === 'paid'
        ? '정산 완료'
        : tx.tx_type === 'sale'
          ? '미수'
          : '미지급';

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
        payText,
        tx.memo || ''
      ].map(app().csvCell).join(','));
    });

    app().downloadCsvFile(`sales-ledger-${range.start}-to-${range.end}.csv`, lines);
  }

  function init() {
    document.getElementById('salesBtnNewSale')?.addEventListener('click', () => openTxModal(null, 'sale'));
    document.getElementById('salesBtnNewPurchase')?.addEventListener('click', () => openTxModal(null, 'purchase'));
    document.getElementById('salesBtnManagePartners')?.addEventListener('click', () => app().openPartnersModal());
    document.getElementById('salesBtnPrintTxList')?.addEventListener('click', printTxList);
    document.getElementById('salesBtnCsvTxList')?.addEventListener('click', exportTxCsv);

    document.getElementById('salesKpiUnpaidCard')?.addEventListener('click', () => {
      st().txQuickFilter = st().txQuickFilter === 'unpaid' ? 'all' : 'unpaid';
      render();
    });

    // 기간 & 필터
    document.querySelectorAll('[data-sales-tx-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st().txMode = btn.dataset.salesTxMode;
        render();
      });
    });

    document.querySelectorAll('[data-sales-quick-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st().txQuickFilter = btn.dataset.salesQuickFilter || 'all';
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
    document.getElementById('salesTxPartnerFilter')?.addEventListener('change', (e) => {
      st().txPartnerFilter = e.target.value;
      render();
    });
    document.getElementById('salesTxSearchInput')?.addEventListener('input', (e) => {
      st().txSearch = e.target.value || '';
      render();
    });

    // 입력 모달 이벤트
    document.querySelectorAll('[data-tx-form-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formTxType = btn.dataset.txFormType === 'purchase' ? 'purchase' : 'sale';
        syncTxTypeButtons();
      });
    });

    document.querySelectorAll('[data-tx-vat-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formVatMode = btn.dataset.txVatMode || 'included';
        const zeroEl = document.getElementById('salesTxZeroRatedCheck');
        if (zeroEl && formVatMode !== 'exempt') {
          zeroEl.checked = false;
        }
        syncVatModeButtons();
        recalculateFromMainAmount();
      });
    });

    document.querySelectorAll('[data-tx-pay-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formPayStatus = btn.dataset.txPayStatus === 'unpaid' ? 'unpaid' : 'paid';
        syncPayStatusButtons();
      });
    });

    document.getElementById('salesTxPartnerSelect')?.addEventListener('change', (e) => {
      const id = Number(e.target.value);
      syncPartnerManualVisibility();
      if (id) {
        const partner = st().partners.find((p) => Number(p.id) === id);
        if (partner) {
          document.getElementById('salesTxPartnerNameInput').value = partner.name || '';
          document.getElementById('salesTxPartnerBizNoInput').value = app().formatBizNo(partner.biz_no || '');
        }
      } else {
        document.getElementById('salesTxPartnerNameInput').value = '';
        document.getElementById('salesTxPartnerBizNoInput').value = '';
        document.getElementById('salesTxPartnerNameInput')?.focus();
      }
      updateTxPartnerWarning();
    });

    document.getElementById('salesTxBtnQuickPartner')?.addEventListener('click', () => {
      app().openPartnerFormModal(null, (created) => {
        populateTxPartnerSelect(created.id);
        syncPartnerManualVisibility();
        document.getElementById('salesTxPartnerNameInput').value = created.name || '';
        document.getElementById('salesTxPartnerBizNoInput').value = app().formatBizNo(created.biz_no || '');
        updateTxPartnerWarning();
      });
    });

    document.getElementById('salesTxAmountInput')?.addEventListener('input', recalculateFromMainAmount);
    document.getElementById('salesTxZeroRatedCheck')?.addEventListener('change', recalculateFromMainAmount);
    document.getElementById('salesTxQtyInput')?.addEventListener('input', recalculateFromQtyPrice);
    document.getElementById('salesTxUnitPriceInput')?.addEventListener('input', recalculateFromQtyPrice);
    document.getElementById('salesTxSupplyInput')?.addEventListener('input', syncTxTotalFromSupplyVat);
    document.getElementById('salesTxVatInput')?.addEventListener('input', syncTxTotalFromSupplyVat);

    document.getElementById('salesTxForm')?.addEventListener('submit', handleTxSubmit);
    document.getElementById('salesBtnDeleteTx')?.addEventListener('click', () => {
      const id = Number(document.getElementById('salesTxEditId')?.value);
      if (id) deleteTransaction(id);
    });
  }

  window.SalesApp?.registerModule('tx', { init, render });
})();
