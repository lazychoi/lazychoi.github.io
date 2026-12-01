/* ══════════════════════════════════════════════════════
   sales-vat.js — 부가세 신고 집계 · 세금계산서 합계표 · 월별 손익표
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const app = () => window.SalesApp;
  const st = () => app().state;

  const PRESET_MAP = {
    q1: { label: '1기 예정 (1~3월)', start: '01-01', end: '03-31' },
    q2: { label: '1기 확정 (4~6월)', start: '04-01', end: '06-30' },
    h1: { label: '1기 전체 (1~6월)', start: '01-01', end: '06-30' },
    q3: { label: '2기 예정 (7~9월)', start: '07-01', end: '09-30' },
    q4: { label: '2기 확정 (10~12월)', start: '10-01', end: '12-31' },
    h2: { label: '2기 전체 (7~12월)', start: '07-01', end: '12-31' },
    year: { label: '연간 (1~12월)', start: '01-01', end: '12-31' }
  };

  function getVatRange() {
    const s = st();
    const y = Number(s.vatYear) || new Date().getFullYear();

    if (s.vatPreset === 'custom') {
      let start = s.vatStartDate || `${y}-01-01`;
      let end = s.vatEndDate || `${y}-12-31`;
      if (start > end) {
        const tmp = start;
        start = end;
        end = tmp;
      }
      return { start, end, label: `${start} ~ ${end}` };
    }

    const p = PRESET_MAP[s.vatPreset] || PRESET_MAP.q1;
    return {
      start: `${y}-${p.start}`,
      end: `${y}-${p.end}`,
      label: `${y}년 ${p.label}`
    };
  }

  function syncVatControls() {
    const s = st();
    const yearSelect = document.getElementById('salesVatYearSelect');
    if (yearSelect) {
      const curYear = new Date().getFullYear();
      const yearsSet = new Set([curYear - 1, curYear, curYear + 1, s.vatYear]);
      s.transactions.forEach((tx) => {
        if (tx.tx_date && /^\d{4}-/.test(tx.tx_date)) {
          yearsSet.add(Number(tx.tx_date.slice(0, 4)));
        }
      });
      const years = Array.from(yearsSet).filter(Number.isFinite).sort((a, b) => b - a);
      yearSelect.innerHTML = years.map((y) => `<option value="${y}">${y}년</option>`).join('');
      yearSelect.value = String(s.vatYear);
    }

    document.querySelectorAll('[data-vat-preset]').forEach((btn) => {
      const act = btn.dataset.vatPreset === s.vatPreset;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });

    const customWrap = document.getElementById('salesVatCustomRangeWrap');
    if (customWrap) customWrap.hidden = s.vatPreset !== 'custom';
    const startEl = document.getElementById('salesVatStartDate');
    const endEl = document.getElementById('salesVatEndDate');
    if (startEl) startEl.value = s.vatStartDate;
    if (endEl) endEl.value = s.vatEndDate;
  }

  function buildVatDatasets(range) {
    const s = st();
    const periodTx = s.transactions.filter(
      (tx) => tx.tx_date >= range.start && tx.tx_date <= range.end
    );
    const partnerById = new Map(s.partners.map((p) => [Number(p.id), p]));

    const buckets = {
      sale_tax_invoice: { group: '매출', label: '과세 세금계산서', count: 0, supply: 0, vat: 0, total: 0 },
      sale_card_cash: { group: '매출', label: '신용카드 · 현금영수증', count: 0, supply: 0, vat: 0, total: 0 },
      sale_other: { group: '매출', label: '기타 과세 매출(현금 등)', count: 0, supply: 0, vat: 0, total: 0 },
      sale_zero: { group: '매출', label: '영세율 매출 (0%)', count: 0, supply: 0, vat: 0, total: 0 },
      sale_exempt: { group: '매출', label: '면세 매출 (계산서 등)', count: 0, supply: 0, vat: 0, total: 0 },
      pur_tax_invoice: { group: '매입', label: '과세 세금계산서 (공제)', count: 0, supply: 0, vat: 0, total: 0 },
      pur_card_cash: { group: '매입', label: '신용카드 · 현금영수증 (공제)', count: 0, supply: 0, vat: 0, total: 0 },
      pur_exempt: { group: '매입', label: '면세 계산서 매입', count: 0, supply: 0, vat: 0, total: 0 },
      pur_other: { group: '매입', label: '기타 · 무증빙 매입 (불공제 참고)', count: 0, supply: 0, vat: 0, total: 0 }
    };

    let outputVat = 0;
    let deductibleInputVat = 0;
    let nonDeductibleVat = 0;
    let inactivePartnerPurCount = 0;

    periodTx.forEach((tx) => {
      const sup = Number(tx.supply_amount) || 0;
      const vat = Number(tx.vat_amount) || 0;
      const tot = Number(tx.total_amount) || 0;
      const ev = tx.evidence_type || 'other';
      const tt = tx.tax_type || 'taxable';

      if (tx.tx_type === 'sale') {
        if (tt === 'zero_rated') {
          const b = buckets.sale_zero;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
        } else if (tt === 'exempt' || ev === 'invoice') {
          const b = buckets.sale_exempt;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
        } else if (ev === 'tax_invoice') {
          const b = buckets.sale_tax_invoice;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
          outputVat += vat;
        } else if (ev === 'card' || ev === 'cash_receipt') {
          const b = buckets.sale_card_cash;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
          outputVat += vat;
        } else {
          const b = buckets.sale_other;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
          outputVat += vat;
        }
      } else {
        const partner = tx.partner_id ? partnerById.get(Number(tx.partner_id)) : null;
        if (partner && partner.business_status !== 'active') {
          inactivePartnerPurCount += 1;
        }

        if (tt === 'exempt' || ev === 'invoice') {
          const b = buckets.pur_exempt;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
        } else if (ev === 'tax_invoice') {
          const b = buckets.pur_tax_invoice;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
          deductibleInputVat += vat;
        } else if (ev === 'card' || ev === 'cash_receipt') {
          const b = buckets.pur_card_cash;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
          deductibleInputVat += vat;
        } else {
          const b = buckets.pur_other;
          b.count += 1; b.supply += sup; b.vat += vat; b.total += tot;
          nonDeductibleVat += vat;
        }
      }
    });

    return {
      periodTx,
      buckets: Object.values(buckets),
      outputVat,
      deductibleInputVat,
      nonDeductibleVat,
      netVat: outputVat - deductibleInputVat,
      inactivePartnerPurCount
    };
  }

  function buildInvoiceSummary(periodTx, txType) {
    const partnerById = new Map(st().partners.map((p) => [Number(p.id), p]));
    const map = new Map();

    periodTx
      .filter((tx) => tx.tx_type === txType && tx.evidence_type === 'tax_invoice')
      .forEach((tx) => {
        const partner = tx.partner_id ? partnerById.get(Number(tx.partner_id)) : null;
        const bizNo = app().formatBizNo(tx.partner_biz_no || partner?.biz_no || '');
        const key = bizNo ? `biz:${app().normalizeBizNo(bizNo)}` : `name:${tx.partner_name}`;
        if (!map.has(key)) {
          map.set(key, {
            bizNo: bizNo || '-',
            name: partner?.name || tx.partner_name || '-',
            count: 0,
            supply: 0,
            vat: 0,
            total: 0
          });
        }
        const g = map.get(key);
        g.count += 1;
        g.supply += Number(tx.supply_amount) || 0;
        g.vat += Number(tx.vat_amount) || 0;
        g.total += Number(tx.total_amount) || 0;
      });

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }

  function buildMonthlyPnl(range) {
    const s = st();
    const map = new Map();

    const ensureMonth = (ym) => {
      if (!map.has(ym)) {
        map.set(ym, { month: ym, saleSupply: 0, purchaseSupply: 0, expenseOut: 0 });
      }
      return map.get(ym);
    };

    s.transactions.forEach((tx) => {
      if (tx.tx_date < range.start || tx.tx_date > range.end) return;
      const m = ensureMonth(tx.tx_date.slice(0, 7));
      if (tx.tx_type === 'sale') m.saleSupply += Number(tx.supply_amount) || 0;
      else m.purchaseSupply += Number(tx.supply_amount) || 0;
    });

    s.cashEntries.forEach((ce) => {
      if (ce.entry_date < range.start || ce.entry_date > range.end) return;
      if (ce.flow_type !== 'out') return;
      // 매입 대금 외상 지급은 매입(공급가)과 중복 계상을 피하기 위해 기타 경비에서 제외
      if (ce.tx_id || ce.category === '매입 대금(외상 지급)') return;
      const m = ensureMonth(ce.entry_date.slice(0, 7));
      m.expenseOut += Number(ce.amount) || 0;
    });

    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
  }

  function render() {
    if (!app()) return;
    syncVatControls();

    const range = getVatRange();
    document.getElementById('salesVatPeriodBadge').textContent = range.label;

    const ds = buildVatDatasets(range);
    const netLabelEl = document.getElementById('salesVatNetLabel');
    const netEl = document.getElementById('salesVatNetTax');
    if (netLabelEl) {
      netLabelEl.textContent = ds.netVat >= 0
        ? '예상 납부 부가세 (매출세액 − 공제 매입세액)'
        : '예상 환급 부가세 (공제 매입세액 초과)';
    }
    if (netEl) {
      netEl.textContent = app().formatWon(Math.abs(ds.netVat));
    }
    document.getElementById('salesVatSaleTax').textContent = app().formatWon(ds.outputVat);
    document.getElementById('salesVatPurchaseTax').textContent = app().formatWon(ds.deductibleInputVat);

    const extraNotes = [];
    if (ds.nonDeductibleVat > 0) {
      extraNotes.push(`기타·무증빙 매입 세액 ${app().formatWon(ds.nonDeductibleVat)}은 공제 매입세액에서 제외되었습니다.`);
    }
    if (ds.inactivePartnerPurCount > 0) {
      extraNotes.push(`⚠️ 휴업·폐업 상태 거래처의 매입 전표가 ${ds.inactivePartnerPurCount}건 포함되어 있습니다. 신고 전 불공제 여부를 확인하세요.`);
    }
    document.getElementById('salesVatExtraNote').textContent = extraNotes.join(' ');

    // 신고 항목별 집계표
    const evBody = document.getElementById('salesVatEvidenceBody');
    if (evBody) {
      evBody.innerHTML = ds.buckets
        .map((b) => `
          <tr>
            <td><span class="sales-badge ${b.group === '매출' ? 'is-sale' : 'is-purchase'}">${b.group}</span></td>
            <th scope="row">${app().escapeHtml(b.label)}</th>
            <td class="num-col">${b.count}건</td>
            <td class="num-col">${app().formatWon(b.supply)}</td>
            <td class="num-col">${app().formatWon(b.vat)}</td>
            <td class="num-col total-cell">${app().formatWon(b.total)}</td>
          </tr>
        `)
        .join('');
    }

    // 세금계산서 합계표
    const invType = st().vatInvoiceType;
    document.querySelectorAll('[data-vat-invoice-type]').forEach((btn) => {
      const act = btn.dataset.vatInvoiceType === invType;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    });

    const invRows = buildInvoiceSummary(ds.periodTx, invType);
    const invEmpty = document.getElementById('salesVatInvoiceEmpty');
    const invWrap = document.getElementById('salesVatInvoiceTableWrap');
    const invBody = document.getElementById('salesVatInvoiceBody');
    const invFoot = document.getElementById('salesVatInvoiceFoot');

    const hasInv = invRows.length > 0;
    if (invEmpty) invEmpty.hidden = hasInv;
    if (invWrap) invWrap.hidden = !hasInv;

    if (hasInv && invBody && invFoot) {
      let cSum = 0;
      let sSum = 0;
      let vSum = 0;
      let tSum = 0;

      invBody.innerHTML = invRows
        .map((r, idx) => {
          cSum += r.count;
          sSum += r.supply;
          vSum += r.vat;
          tSum += r.total;
          return `
            <tr>
              <td>${idx + 1}</td>
              <td>${app().escapeHtml(r.bizNo)}</td>
              <th scope="row">${app().escapeHtml(r.name)}</th>
              <td class="num-col">${r.count}매</td>
              <td class="num-col">${app().formatWon(r.supply)}</td>
              <td class="num-col">${app().formatWon(r.vat)}</td>
              <td class="num-col total-cell">${app().formatWon(r.total)}</td>
            </tr>
          `;
        })
        .join('');

      invFoot.innerHTML = `
        <tr>
          <th scope="row" colspan="3">합계 (${invRows.length}개사)</th>
          <td class="num-col">${cSum}매</td>
          <td class="num-col">${app().formatWon(sSum)}</td>
          <td class="num-col">${app().formatWon(vSum)}</td>
          <td class="num-col total-cell">${app().formatWon(tSum)}</td>
        </tr>
      `;
    }

    // 월별 손익표
    const pnlRows = buildMonthlyPnl(range);
    const pnlEmpty = document.getElementById('salesVatPnlEmpty');
    const pnlWrap = document.getElementById('salesVatPnlTableWrap');
    const pnlBody = document.getElementById('salesVatPnlBody');
    const pnlFoot = document.getElementById('salesVatPnlFoot');

    const hasPnl = pnlRows.length > 0;
    if (pnlEmpty) pnlEmpty.hidden = hasPnl;
    if (pnlWrap) pnlWrap.hidden = !hasPnl;

    if (hasPnl && pnlBody && pnlFoot) {
      let totSale = 0;
      let totPur = 0;
      let totExp = 0;
      pnlBody.innerHTML = pnlRows
        .map((r) => {
          totSale += r.saleSupply;
          totPur += r.purchaseSupply;
          totExp += r.expenseOut;
          const profit = r.saleSupply - r.purchaseSupply - r.expenseOut;
          return `
            <tr>
              <th scope="row">${r.month}</th>
              <td class="num-col">${app().formatWon(r.saleSupply)}</td>
              <td class="num-col">${app().formatWon(r.purchaseSupply)}</td>
              <td class="num-col">${app().formatWon(r.expenseOut)}</td>
              <td class="num-col total-cell">${app().formatWon(profit)}</td>
            </tr>
          `;
        })
        .join('');

      pnlFoot.innerHTML = `
        <tr>
          <th scope="row">합계</th>
          <td class="num-col">${app().formatWon(totSale)}</td>
          <td class="num-col">${app().formatWon(totPur)}</td>
          <td class="num-col">${app().formatWon(totExp)}</td>
          <td class="num-col total-cell">${app().formatWon(totSale - totPur - totExp)}</td>
        </tr>
      `;
    }
  }

  // ── 인쇄 / CSV ──
  function printVatSummary() {
    const range = getVatRange();
    const ds = buildVatDatasets(range);
    const bodyHtml = ds.buckets
      .map((b) => `
        <tr>
          <td class="center-col">${b.group}</td>
          <td>${app().escapeHtml(b.label)}</td>
          <td class="num-col">${b.count}건</td>
          <td class="num-col">${app().formatWon(b.supply)}</td>
          <td class="num-col">${app().formatWon(b.vat)}</td>
          <td class="num-col"><strong>${app().formatWon(b.total)}</strong></td>
        </tr>
      `)
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">부가가치세 신고 집계 요약서</h1>
          <div class="ot-print-meta">
            <span><strong>신고 기간:</strong> ${app().escapeHtml(range.label)}</span>
            <span><strong>작성일:</strong> ${app().getLocalDateString()}</span>
          </div>
        </div>
        <div class="ot-print-worker-info">
          <div><strong>매출세액:</strong> ${app().formatWon(ds.outputVat)}</div>
          <div><strong>공제 매입세액:</strong> ${app().formatWon(ds.deductibleInputVat)}</div>
          <div><strong>${ds.netVat >= 0 ? '예상 납부세액' : '예상 환급세액'}:</strong> <strong>${app().formatWon(Math.abs(ds.netVat))}</strong></div>
          <div><strong>불공제 참고 세액:</strong> ${app().formatWon(ds.nonDeductibleVat)}</div>
        </div>
        <table class="ot-print-table">
          <thead>
            <tr>
              <th>구분</th>
              <th>신고 항목</th>
              <th>건수</th>
              <th>공급가액</th>
              <th>세액</th>
              <th>합계금액</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
    `;
    app().triggerSalesPrint('vat-summary', html);
  }

  function exportVatSummaryCsv() {
    const range = getVatRange();
    const ds = buildVatDatasets(range);
    const lines = [
      ['[부가세 신고 집계]', range.label].map(app().csvCell).join(','),
      ['매출세액', ds.outputVat, '공제 매입세액', ds.deductibleInputVat, ds.netVat >= 0 ? '예상 납부세액' : '예상 환급세액', Math.abs(ds.netVat)].map(app().csvCell).join(','),
      '',
      ['구분', '신고 항목', '건수', '공급가액', '세액', '합계금액'].map(app().csvCell).join(',')
    ];
    ds.buckets.forEach((b) => {
      lines.push([b.group, b.label, b.count, b.supply, b.vat, b.total].map(app().csvCell).join(','));
    });
    app().downloadCsvFile(`vat-summary-${range.start}-to-${range.end}.csv`, lines);
  }

  function printVatInvoices() {
    const range = getVatRange();
    const ds = buildVatDatasets(range);
    const invType = st().vatInvoiceType;
    const rows = buildInvoiceSummary(ds.periodTx, invType);
    if (rows.length === 0) {
      app().showToast('인쇄할 세금계산서 합계표 내역이 없습니다.');
      return;
    }

    let cSum = 0;
    let sSum = 0;
    let vSum = 0;
    let tSum = 0;
    const bodyHtml = rows
      .map((r, idx) => {
        cSum += r.count;
        sSum += r.supply;
        vSum += r.vat;
        tSum += r.total;
        return `
          <tr>
            <td class="center-col">${idx + 1}</td>
            <td class="center-col">${app().escapeHtml(r.bizNo)}</td>
            <td>${app().escapeHtml(r.name)}</td>
            <td class="num-col">${r.count}매</td>
            <td class="num-col">${app().formatWon(r.supply)}</td>
            <td class="num-col">${app().formatWon(r.vat)}</td>
            <td class="num-col"><strong>${app().formatWon(r.total)}</strong></td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <div class="ot-print-doc">
        <div class="ot-print-head">
          <h1 class="ot-print-title">${invType === 'sale' ? '매출처별' : '매입처별'} 세금계산서 합계표</h1>
          <div class="ot-print-meta">
            <span><strong>기간:</strong> ${app().escapeHtml(range.label)}</span>
            <span><strong>거래처 수:</strong> ${rows.length}개사</span>
            <span><strong>작성일:</strong> ${app().getLocalDateString()}</span>
          </div>
        </div>
        <table class="ot-print-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>사업자등록번호</th>
              <th>거래처명</th>
              <th>매수</th>
              <th>공급가액</th>
              <th>세액</th>
              <th>합계</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
          <tfoot>
            <tr>
              <th colspan="3">합계 (${rows.length}개사)</th>
              <td class="num-col">${cSum}매</td>
              <td class="num-col">${app().formatWon(sSum)}</td>
              <td class="num-col">${app().formatWon(vSum)}</td>
              <td class="num-col">${app().formatWon(tSum)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;
    app().triggerSalesPrint('vat-invoices', html);
  }

  function exportVatInvoicesCsv() {
    const range = getVatRange();
    const ds = buildVatDatasets(range);
    const invType = st().vatInvoiceType;
    const rows = buildInvoiceSummary(ds.periodTx, invType);
    if (rows.length === 0) {
      app().showToast('내보낼 세금계산서 합계표 내역이 없습니다.');
      return;
    }

    const title = invType === 'sale' ? '매출처별 세금계산서 합계표' : '매입처별 세금계산서 합계표';
    const lines = [
      [`[${title}]`, range.label].map(app().csvCell).join(','),
      ['No.', '사업자등록번호', '거래처명', '매수', '공급가액', '세액', '합계'].map(app().csvCell).join(',')
    ];
    rows.forEach((r, idx) => {
      lines.push([idx + 1, r.bizNo, r.name, r.count, r.supply, r.vat, r.total].map(app().csvCell).join(','));
    });
    app().downloadCsvFile(`vat-invoices-${invType}-${range.start}-to-${range.end}.csv`, lines);
  }

  function init() {
    document.getElementById('salesVatYearSelect')?.addEventListener('change', (e) => {
      st().vatYear = Number(e.target.value) || st().vatYear;
      render();
    });
    document.querySelectorAll('[data-vat-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st().vatPreset = btn.dataset.vatPreset;
        render();
      });
    });
    document.getElementById('salesVatStartDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().vatStartDate = e.target.value;
        render();
      }
    });
    document.getElementById('salesVatEndDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        st().vatEndDate = e.target.value;
        render();
      }
    });
    document.querySelectorAll('[data-vat-invoice-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st().vatInvoiceType = btn.dataset.vatInvoiceType;
        render();
      });
    });

    document.getElementById('salesBtnPrintVatSummary')?.addEventListener('click', printVatSummary);
    document.getElementById('salesBtnCsvVatSummary')?.addEventListener('click', exportVatSummaryCsv);
    document.getElementById('salesBtnPrintVatInvoices')?.addEventListener('click', printVatInvoices);
    document.getElementById('salesBtnCsvVatInvoices')?.addEventListener('click', exportVatInvoicesCsv);
  }

  window.SalesApp?.registerModule('vat', { init, render });
})();
