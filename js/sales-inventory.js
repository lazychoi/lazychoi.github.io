/* ══════════════════════════════════════════════════════
   sales-inventory.js — 재고·품목 관리 (원자재 · 부자재 · 완제품 · 수불 이력)
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const app = () => window.SalesApp;
  const st = () => app().state;

  let itemReturnCallback = null;

  function isLowStock(item) {
    return (Number(item.safety_stock) || 0) > 0 && (Number(item.current_stock) || 0) <= (Number(item.safety_stock) || 0);
  }

  function getFilteredItems() {
    const s = st();
    const q = (s.invSearch || '').trim().toLowerCase();
    return s.items.filter((item) => {
      if (s.invCategoryFilter !== 'all' && item.category !== s.invCategoryFilter) return false;
      if (s.invLowOnly && !isLowStock(item)) return false;
      if (q) {
        const hay = `${item.name} ${item.spec} ${item.item_code} ${item.memo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getFilteredMovements() {
    const s = st();
    let start = s.movesStartDate || app().getMonthBounds(app().getLocalMonthString()).start;
    let end = s.movesEndDate || app().getMonthBounds(app().getLocalMonthString()).end;
    if (start > end) {
      const tmp = start;
      start = end;
      end = tmp;
    }
    return s.movements.filter((m) => m.move_date >= start && m.move_date <= end);
  }

  function render() {
    if (!app()) return;
    const s = st();

    const lowCount = s.items.filter(isLowStock).length;
    const finishedCount = s.items.filter((i) => i.category === 'finished').length;
    const materialCount = s.items.filter((i) => i.category === 'raw' || i.category === 'sub').length;
    const totalValuation = s.items.reduce(
      (sum, i) => sum + Math.round((Number(i.current_stock) || 0) * (Number(i.purchase_price) || 0)),
      0
    );

    document.getElementById('salesInvKpiCount').textContent = `${s.items.length}종`;
    document.getElementById('salesInvKpiLowCount').textContent = `${lowCount}종`;
    document.getElementById('salesInvKpiBreakdown').textContent = `${finishedCount} / ${materialCount}종`;
    document.getElementById('salesInvKpiValue').textContent = app().formatWon(totalValuation);

    const rows = getFilteredItems();
    document.getElementById('salesInvCountPill').textContent = `${rows.length}종`;
    const emptyEl = document.getElementById('salesInvEmpty');
    const wrapEl = document.getElementById('salesInvTableWrap');
    const tbody = document.getElementById('salesInvTableBody');
    const tfoot = document.getElementById('salesInvTableFoot');

    const hasRows = rows.length > 0;
    if (emptyEl) emptyEl.hidden = hasRows;
    if (wrapEl) wrapEl.hidden = !hasRows;

    if (hasRows && tbody && tfoot) {
      let filteredVal = 0;
      tbody.innerHTML = rows
        .map((item) => {
          const catMeta = app().ITEM_CATEGORIES[item.category] || app().ITEM_CATEGORIES.finished;
          const low = isLowStock(item);
          const stockVal = Math.round((Number(item.current_stock) || 0) * (Number(item.purchase_price) || 0));
          filteredVal += stockVal;

          return `
            <tr class="${low ? 'sales-row-low-stock' : ''}">
              <th scope="row">
                <div class="sales-cell-main">
                  <span class="sales-badge ${catMeta.cls}">${catMeta.label}</span>
                  <span>${app().escapeHtml(item.name)}</span>
                  ${low ? '<span class="sales-badge is-unpaid">안전재고 부족</span>' : ''}
                </div>
                ${item.item_code ? `<div class="sales-cell-sub">코드: ${app().escapeHtml(item.item_code)}</div>` : ''}
              </th>
              <td>${app().escapeHtml(item.spec || '-')} · ${app().escapeHtml(item.unit || 'EA')}</td>
              <td class="num-col">
                <strong class="${low ? 'sales-text-danger' : ''}">${app().formatQty(item.current_stock)} ${app().escapeHtml(item.unit)}</strong>
                <div class="sales-cell-sub">안전 ${app().formatQty(item.safety_stock)}</div>
              </td>
              <td class="num-col">
                <div>매입 ${app().formatWon(item.purchase_price)}</div>
                <div class="sales-cell-sub">매출 ${app().formatWon(item.sale_price)}</div>
              </td>
              <td class="num-col total-cell">${app().formatWon(stockVal)}</td>
              <td class="action-col no-print">
                <div class="table-actions">
                  <button type="button" class="btn btn-secondary btn-xs" data-sales-move-item="${item.id}">입출고</button>
                  <button type="button" class="btn btn-secondary btn-xs" data-sales-edit-item="${item.id}">수정</button>
                  <button type="button" class="btn btn-danger btn-xs" data-sales-del-item="${item.id}">삭제</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');

      tfoot.innerHTML = `
        <tr>
          <th scope="row" colspan="4">표시 품목 재고 평가액 합계 (${rows.length}종)</th>
          <td class="num-col total-cell">${app().formatWon(filteredVal)}</td>
          <td class="empty-mobile-cell"></td>
        </tr>
      `;

      tbody.querySelectorAll('[data-sales-move-item]').forEach((btn) => {
        btn.addEventListener('click', () => openStockMoveModal(Number(btn.dataset.salesMoveItem)));
      });
      tbody.querySelectorAll('[data-sales-edit-item]').forEach((btn) => {
        btn.addEventListener('click', () => openItemModal(Number(btn.dataset.salesEditItem)));
      });
      tbody.querySelectorAll('[data-sales-del-item]').forEach((btn) => {
        btn.addEventListener('click', () => deleteItem(Number(btn.dataset.salesDelItem)));
      });
    }

    // 수불 이력 렌더링
    const startInput = document.getElementById('salesMovesStartDate');
    const endInput = document.getElementById('salesMovesEndDate');
    if (startInput) startInput.value = s.movesStartDate;
    if (endInput) endInput.value = s.movesEndDate;

    const moves = getFilteredMovements();
    document.getElementById('salesMovesCountPill').textContent = `${moves.length}건`;
    const mEmpty = document.getElementById('salesMovesEmpty');
    const mWrap = document.getElementById('salesMovesTableWrap');
    const mBody = document.getElementById('salesMovesTableBody');

    const hasMoves = moves.length > 0;
    if (mEmpty) mEmpty.hidden = hasMoves;
    if (mWrap) mWrap.hidden = !hasMoves;

    if (hasMoves && mBody) {
      mBody.innerHTML = moves
        .map((m) => {
          const meta = app().MOVE_TYPES[m.move_type] || app().MOVE_TYPES.in;
          const delta = Number(m.quantity_delta) || 0;
          const deltaStr = `${delta > 0 ? '+' : ''}${app().formatQty(delta)}`;
          return `
            <tr>
              <th scope="row">${m.move_date}</th>
              <td><span class="sales-badge ${meta.cls}">${meta.label}</span></td>
              <td>${app().escapeHtml(m.item_name)}</td>
              <td class="num-col"><strong>${deltaStr}</strong></td>
              <td class="num-col">${app().formatQty(m.stock_after)}</td>
              <td data-empty="${m.memo ? 'false' : 'true'}">${app().escapeHtml(m.memo || '')}</td>
              <td class="action-col no-print">
                <div class="table-actions">
                  <button type="button" class="btn btn-danger btn-xs" data-sales-del-move="${m.id}">삭제</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');

      mBody.querySelectorAll('[data-sales-del-move]').forEach((btn) => {
        btn.addEventListener('click', () => deleteMovement(Number(btn.dataset.salesDelMove)));
      });
    }
  }

  // ── 품목 CRUD ──
  function openItemModal(itemId = null, onCreatedCallback = null) {
    if (!app().getAuth().hasAccess) return;
    itemReturnCallback = typeof onCreatedCallback === 'function' ? onCreatedCallback : null;

    document.getElementById('salesItemForm')?.reset();
    const item = itemId ? st().items.find((i) => Number(i.id) === Number(itemId)) : null;
    const titleEl = document.getElementById('salesItemDialogTitle');
    const delBtn = document.getElementById('salesBtnDeleteItem');

    if (item) {
      if (titleEl) titleEl.textContent = '✏️ 품목 수정';
      document.getElementById('salesItemEditId').value = String(item.id);
      document.getElementById('salesItemCategorySelect').value = item.category || 'finished';
      document.getElementById('salesItemCodeInput').value = item.item_code || '';
      document.getElementById('salesItemNameInput').value = item.name || '';
      document.getElementById('salesItemSpecInput').value = item.spec || '';
      document.getElementById('salesItemUnitInput').value = item.unit || 'EA';
      document.getElementById('salesItemPurchasePriceInput').value = String(item.purchase_price ?? 0);
      document.getElementById('salesItemSalePriceInput').value = String(item.sale_price ?? 0);
      document.getElementById('salesItemStockInput').value = String(item.current_stock ?? 0);
      document.getElementById('salesItemSafetyInput').value = String(item.safety_stock ?? 0);
      document.getElementById('salesItemMemoInput').value = item.memo || '';
      if (delBtn) delBtn.hidden = false;
    } else {
      if (titleEl) titleEl.textContent = '📦 품목 등록';
      document.getElementById('salesItemEditId').value = '';
      document.getElementById('salesItemCategorySelect').value = 'finished';
      document.getElementById('salesItemUnitInput').value = 'EA';
      document.getElementById('salesItemPurchasePriceInput').value = '0';
      document.getElementById('salesItemSalePriceInput').value = '0';
      document.getElementById('salesItemStockInput').value = '0';
      document.getElementById('salesItemSafetyInput').value = '0';
      if (delBtn) delBtn.hidden = true;
    }

    const dlg = document.getElementById('salesItemDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  async function handleItemSubmit(event) {
    event.preventDefault();
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    if (st().dbMissingTables) {
      alert('Supabase SQL Editor에서 scripts/create_sales_tables.sql 을 먼저 실행해 주세요.');
      return;
    }

    const editId = Number(document.getElementById('salesItemEditId')?.value) || 0;
    const category = document.getElementById('salesItemCategorySelect')?.value || 'finished';
    const itemCode = (document.getElementById('salesItemCodeInput')?.value || '').trim();
    const name = (document.getElementById('salesItemNameInput')?.value || '').trim();
    const spec = (document.getElementById('salesItemSpecInput')?.value || '').trim();
    const unit = (document.getElementById('salesItemUnitInput')?.value || 'EA').trim() || 'EA';
    const purchasePrice = Math.max(0, Math.round(Number(document.getElementById('salesItemPurchasePriceInput')?.value) || 0));
    const salePrice = Math.max(0, Math.round(Number(document.getElementById('salesItemSalePriceInput')?.value) || 0));
    const currentStock = Math.round((Number(document.getElementById('salesItemStockInput')?.value) || 0) * 100) / 100;
    const safetyStock = Math.max(0, Math.round((Number(document.getElementById('salesItemSafetyInput')?.value) || 0) * 100) / 100);
    const memo = (document.getElementById('salesItemMemoInput')?.value || '').trim();

    if (!name) {
      alert('품목명을 입력해 주세요.');
      return;
    }

    const btn = document.getElementById('salesBtnSubmitItem');
    btn.disabled = true;
    btn.textContent = '저장 중...';

    try {
      let savedItem = null;
      if (editId) {
        const { data, error } = await supabaseClient
          .from('erp_items')
          .update({
            category,
            item_code: itemCode,
            name,
            spec,
            unit,
            purchase_price: purchasePrice,
            sale_price: salePrice,
            current_stock: currentStock,
            safety_stock: safetyStock,
            memo,
            updated_at: new Date().toISOString()
          })
          .eq('id', editId)
          .eq('user_id', auth.user.id)
          .select();
        if (error) throw error;
        savedItem = data?.[0];
        if (savedItem) {
          st().items = st().items.map((i) => (Number(i.id) === editId ? savedItem : i));
        }
        showToast(`품목 '${name}' 정보를 수정했습니다.`);
      } else {
        const { data, error } = await supabaseClient
          .from('erp_items')
          .insert({
            user_id: auth.user.id,
            category,
            item_code: itemCode,
            name,
            spec,
            unit,
            purchase_price: purchasePrice,
            sale_price: salePrice,
            current_stock: currentStock,
            safety_stock: safetyStock,
            memo
          })
          .select();
        if (error) throw error;
        savedItem = data?.[0];
        if (savedItem) {
          st().items.push(savedItem);
        }
        showToast(`품목 '${name}'을(를) 등록했습니다.`);
      }

      app().saveLocalCache(auth.user.id);
      document.getElementById('salesItemDialog')?.close();
      app().renderAll();

      if (savedItem && itemReturnCallback) {
        const cb = itemReturnCallback;
        itemReturnCallback = null;
        cb(savedItem);
      }
    } catch (err) {
      console.error('[SalesInventory] Item save failed:', err);
      const msg = String(err.message || '').toLowerCase();
      if (msg.includes('unique') || err.code === '23505') {
        alert(`이미 같은 이름·규격의 품목('${name}')이 등록되어 있습니다.`);
      } else {
        alert('품목 저장 실패: ' + err.message);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '저장';
    }
  }

  async function deleteItem(itemId) {
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const item = st().items.find((i) => Number(i.id) === Number(itemId));
    if (!item) return;

    if (!confirm(`'${item.name}' 품목을 삭제하시겠습니까?\n(해당 품목의 수불 이력도 함께 삭제되며, 매입·매출 전표의 품목명 기록은 보존됩니다.)`)) {
      return;
    }

    try {
      const { error } = await supabaseClient
        .from('erp_items')
        .delete()
        .eq('id', itemId)
        .eq('user_id', auth.user.id);
      if (error) throw error;

      st().items = st().items.filter((i) => Number(i.id) !== Number(itemId));
      st().movements = st().movements.filter((m) => Number(m.item_id) !== Number(itemId));
      app().saveLocalCache(auth.user.id);
      document.getElementById('salesItemDialog')?.close();
      app().renderAll();
      showToast('품목을 삭제했습니다.');
    } catch (err) {
      console.error('[SalesInventory] Item delete failed:', err);
      alert('품목 삭제 실패: ' + err.message);
    }
  }

  // ── 재고 입출고 · 생산 · 실사 등록 ──
  function syncMoveModalUI() {
    const moveType = document.getElementById('salesMoveTypeSelect')?.value || 'in';
    const itemId = Number(document.getElementById('salesMoveItemSelect')?.value) || 0;
    const item = st().items.find((i) => Number(i.id) === itemId);
    const banner = document.getElementById('salesMoveCurrentStockBanner');
    const qtyLabel = document.getElementById('salesMoveQtyLabel');

    if (qtyLabel) {
      qtyLabel.textContent = moveType === 'adjust' ? '실사 후 최종 재고 수량' : '수량 (필수)';
    }

    if (banner) {
      if (item) {
        banner.hidden = false;
        banner.innerHTML = `현재고: <strong>${app().formatQty(item.current_stock)} ${app().escapeHtml(item.unit)}</strong> (안전재고 ${app().formatQty(item.safety_stock)})`;
      } else {
        banner.hidden = true;
      }
    }
  }

  function openStockMoveModal(preselectedItemId = null) {
    if (!app().getAuth().hasAccess) return;
    if (st().items.length === 0) {
      alert('먼저 품목을 등록해 주세요.');
      openItemModal(null);
      return;
    }

    document.getElementById('salesStockMoveForm')?.reset();
    document.getElementById('salesMoveDateInput').value = app().getLocalDateString();
    document.getElementById('salesMoveTypeSelect').value = 'in';

    const sel = document.getElementById('salesMoveItemSelect');
    if (sel) {
      sel.innerHTML = st().items
        .map((item) => {
          const cat = (app().ITEM_CATEGORIES[item.category] || app().ITEM_CATEGORIES.finished).label;
          return `<option value="${item.id}">[${cat}] ${app().escapeHtml(item.name)} (현재고 ${app().formatQty(item.current_stock)}${app().escapeHtml(item.unit)})</option>`;
        })
        .join('');
      if (preselectedItemId) sel.value = String(preselectedItemId);
    }

    syncMoveModalUI();
    const dlg = document.getElementById('salesStockMoveDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  async function handleStockMoveSubmit(event) {
    event.preventDefault();
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const moveDate = document.getElementById('salesMoveDateInput')?.value || '';
    const moveType = document.getElementById('salesMoveTypeSelect')?.value || 'in';
    const itemId = Number(document.getElementById('salesMoveItemSelect')?.value) || 0;
    const rawQty = Number(document.getElementById('salesMoveQtyInput')?.value);
    const unitCost = Math.max(0, Math.round(Number(document.getElementById('salesMoveCostInput')?.value) || 0));
    const memo = (document.getElementById('salesMoveMemoInput')?.value || '').trim();

    const item = st().items.find((i) => Number(i.id) === itemId);
    if (!moveDate || !item || !Number.isFinite(rawQty)) {
      alert('일자, 품목, 수량을 확인해 주세요.');
      return;
    }

    if (moveType !== 'adjust' && rawQty <= 0) {
      alert('수량은 0보다 크게 입력해 주세요.');
      return;
    }

    const prevStock = Number(item.current_stock) || 0;
    let delta = 0;
    let nextStock = prevStock;
    if (moveType === 'adjust') {
      nextStock = Math.round(rawQty * 100) / 100;
      delta = Math.round((nextStock - prevStock) * 100) / 100;
    } else if (moveType === 'in' || moveType === 'prod_in') {
      delta = Math.round(rawQty * 100) / 100;
      nextStock = Math.round((prevStock + delta) * 100) / 100;
    } else {
      delta = -Math.round(rawQty * 100) / 100;
      nextStock = Math.round((prevStock + delta) * 100) / 100;
    }

    const btn = document.getElementById('salesBtnSubmitMove');
    btn.disabled = true;
    btn.textContent = '저장 중...';

    try {
      const { data: updatedItem, error: itemErr } = await supabaseClient
        .from('erp_items')
        .update({ current_stock: nextStock, updated_at: new Date().toISOString() })
        .eq('id', itemId)
        .eq('user_id', auth.user.id)
        .select();
      if (itemErr) throw itemErr;
      if (updatedItem?.[0]) {
        st().items = st().items.map((i) => (Number(i.id) === itemId ? updatedItem[0] : i));
      }

      const { data: mvData, error: mvErr } = await supabaseClient
        .from('erp_inventory_movements')
        .insert({
          user_id: auth.user.id,
          move_date: moveDate,
          item_id: itemId,
          item_name: item.name,
          move_type: moveType,
          quantity_delta: delta,
          stock_after: nextStock,
          unit_cost: unitCost,
          memo
        })
        .select();
      if (mvErr) throw mvErr;
      if (mvData?.[0]) st().movements = [mvData[0], ...st().movements];

      app().saveLocalCache(auth.user.id);
      document.getElementById('salesStockMoveDialog')?.close();
      app().renderAll();
      app().showToast(`'${item.name}' 재고를 반영했습니다.`);
    } catch (err) {
      console.error('[SalesInventory] Stock move failed:', err);
      alert('재고 반영 실패: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '반영 저장';
    }
  }

  async function deleteMovement(moveId) {
    const supabaseClient = app().getSupabase();
    const auth = app().getAuth();
    if (!supabaseClient || !auth.hasAccess || !auth.user?.id) return;

    const mv = st().movements.find((m) => Number(m.id) === Number(moveId));
    if (!mv) return;
    if (!confirm(`${mv.move_date} '${mv.item_name}' 수불 이력을 삭제하고 현재고를 원복하시겠습니까?`)) return;

    try {
      const item = mv.item_id ? st().items.find((i) => Number(i.id) === Number(mv.item_id)) : null;
      if (item) {
        const nextStock = Math.round(((Number(item.current_stock) || 0) - (Number(mv.quantity_delta) || 0)) * 100) / 100;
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

      const { error } = await supabaseClient
        .from('erp_inventory_movements')
        .delete()
        .eq('id', moveId)
        .eq('user_id', auth.user.id);
      if (error) throw error;

      st().movements = st().movements.filter((m) => Number(m.id) !== Number(moveId));
      app().saveLocalCache(auth.user.id);
      app().renderAll();
      app().showToast('수불 이력을 삭제하고 재고를 원복했습니다.');
    } catch (err) {
      console.error('[SalesInventory] Movement delete failed:', err);
      alert('수불 삭제 실패: ' + err.message);
    }
  }

  // ── 인쇄 / CSV ──
  function printInventory() {
    const rows = getFilteredItems();
    if (rows.length === 0) {
      app().showToast('인쇄할 품목이 없습니다.');
      return;
    }
    let sumVal = 0;
    const bodyHtml = rows
      .map((item, idx) => {
        const cat = (app().ITEM_CATEGORIES[item.category] || app().ITEM_CATEGORIES.finished).label;
        const val = Math.round((Number(item.current_stock) || 0) * (Number(item.purchase_price) || 0));
        sumVal += val;
        return `
          <tr>
            <td class="center-col">${idx + 1}</td>
            <td class="center-col">${cat}</td>
            <td>${app().escapeHtml(item.name)}</td>
            <td class="center-col">${app().escapeHtml(item.spec || '-')}</td>
            <td class="num-col">${app().formatQty(item.current_stock)} ${app().escapeHtml(item.unit)}</td>
            <td class="num-col">${app().formatQty(item.safety_stock)}</td>
            <td class="num-col">${app().formatWon(item.purchase_price)}</td>
            <td class="num-col"><strong>${app().formatWon(val)}</strong></td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">품목별 재고 현황표</h1>
          <div class="ot-print-meta">
            <span><strong>품목 수:</strong> ${rows.length}종</span>
            <span><strong>기준일:</strong> ${app().getLocalDateString()}</span>
          </div>
        </div>
        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>분류</th>
              <th>품목명</th>
              <th>규격</th>
              <th>현재고</th>
              <th>안전재고</th>
              <th>기준매입가</th>
              <th>재고평가액</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
          <tfoot>
            <tr>
              <th colspan="7">총 재고 평가액 (${rows.length}종)</th>
              <td class="num-col">${app().formatWon(sumVal)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;
    app().triggerSalesPrint('inv', html);
  }

  function exportInventoryCsv() {
    const rows = getFilteredItems();
    if (rows.length === 0) {
      app().showToast('내보낼 품목이 없습니다.');
      return;
    }
    const lines = [
      ['분류', '품목코드', '품목명', '규격', '단위', '현재고', '안전재고', '기준매입단가', '기준매출단가', '재고평가액', '메모'].map(app().csvCell).join(',')
    ];
    rows.forEach((item) => {
      const cat = (app().ITEM_CATEGORIES[item.category] || app().ITEM_CATEGORIES.finished).label;
      const val = Math.round((Number(item.current_stock) || 0) * (Number(item.purchase_price) || 0));
      lines.push([
        cat,
        item.item_code || '',
        item.name,
        item.spec || '',
        item.unit || 'EA',
        item.current_stock,
        item.safety_stock,
        item.purchase_price,
        item.sale_price,
        val,
        item.memo || ''
      ].map(app().csvCell).join(','));
    });
    app().downloadCsvFile(`inventory-${app().getLocalDateString()}.csv`, lines);
  }

  function printMovements() {
    const moves = getFilteredMovements();
    if (moves.length === 0) {
      app().showToast('인쇄할 수불 이력이 없습니다.');
      return;
    }
    const bodyHtml = moves
      .map((m, idx) => {
        const meta = app().MOVE_TYPES[m.move_type] || app().MOVE_TYPES.in;
        const delta = Number(m.quantity_delta) || 0;
        return `
          <tr>
            <td class="center-col">${idx + 1}</td>
            <td class="center-col">${m.move_date}</td>
            <td class="center-col">${meta.label}</td>
            <td>${app().escapeHtml(m.item_name)}</td>
            <td class="num-col">${delta > 0 ? '+' : ''}${app().formatQty(delta)}</td>
            <td class="num-col">${app().formatQty(m.stock_after)}</td>
            <td>${app().escapeHtml(m.memo || '')}</td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">재고 수불부</h1>
          <div class="ot-print-meta">
            <span><strong>기간:</strong> ${st().movesStartDate} ~ ${st().movesEndDate}</span>
            <span><strong>건수:</strong> ${moves.length}건</span>
          </div>
        </div>
        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>일자</th>
              <th>구분</th>
              <th>품목</th>
              <th>변동수량</th>
              <th>변동후재고</th>
              <th>메모</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
    `;
    app().triggerSalesPrint('moves', html);
  }

  function exportMovementsCsv() {
    const moves = getFilteredMovements();
    if (moves.length === 0) {
      app().showToast('내보낼 수불 이력이 없습니다.');
      return;
    }
    const lines = [
      ['일자', '구분', '품목', '변동수량', '변동후재고', '단가', '메모'].map(app().csvCell).join(',')
    ];
    moves.forEach((m) => {
      const meta = app().MOVE_TYPES[m.move_type] || app().MOVE_TYPES.in;
      lines.push([
        m.move_date,
        meta.label,
        m.item_name,
        m.quantity_delta,
        m.stock_after,
        m.unit_cost,
        m.memo || ''
      ].map(app().csvCell).join(','));
    });
    app().downloadCsvFile(`inventory-movements-${st().movesStartDate}-to-${st().movesEndDate}.csv`, lines);
  }

  function init() {
    document.getElementById('salesBtnNewItem')?.addEventListener('click', () => openItemModal(null));
    document.getElementById('salesBtnNewStockMove')?.addEventListener('click', () => openStockMoveModal(null));
    document.getElementById('salesBtnPrintInv')?.addEventListener('click', printInventory);
    document.getElementById('salesBtnCsvInv')?.addEventListener('click', exportInventoryCsv);
    document.getElementById('salesBtnPrintMoves')?.addEventListener('click', printMovements);
    document.getElementById('salesBtnCsvMoves')?.addEventListener('click', exportMovementsCsv);

    document.getElementById('salesInvCategoryFilter')?.addEventListener('change', (e) => {
      st().invCategoryFilter = e.target.value;
      render();
    });
    document.getElementById('salesInvSearchInput')?.addEventListener('input', (e) => {
      st().invSearch = e.target.value || '';
      render();
    });
    document.getElementById('salesInvLowOnlyCheck')?.addEventListener('change', (e) => {
      st().invLowOnly = Boolean(e.target.checked);
      render();
    });
    document.getElementById('salesMovesStartDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().movesStartDate = e.target.value;
        render();
      }
    });
    document.getElementById('salesMovesEndDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().movesEndDate = e.target.value;
        render();
      }
    });

    document.getElementById('salesItemForm')?.addEventListener('submit', handleItemSubmit);
    document.getElementById('salesBtnDeleteItem')?.addEventListener('click', () => {
      const id = Number(document.getElementById('salesItemEditId')?.value);
      if (id) deleteItem(id);
    });

    document.getElementById('salesMoveTypeSelect')?.addEventListener('change', syncMoveModalUI);
    document.getElementById('salesMoveItemSelect')?.addEventListener('change', syncMoveModalUI);
    document.getElementById('salesStockMoveForm')?.addEventListener('submit', handleStockMoveSubmit);
  }

  window.SalesInventoryModule = { openItemModal, openStockMoveModal };
  window.SalesApp?.registerModule('inventory', { init, render });
})();
