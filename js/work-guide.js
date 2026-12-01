/* ══════════════════════════════════════════════════════
   work-guide.js — 연장근로관리 · 식비관리 모바일 사용 설명서 모달
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  function renderOvertimeGuideHtml() {
    return `
      <div class="guide-article">
        <div class="guide-intro-box">
          <h3 class="guide-intro-title">⏱️ 근태/연장근로 앱 사용 설명서</h3>
          <p>
            생산직 근로자(재직 20인 이하)의 <strong>달력 기반 근태(조퇴·연차·결근) 관리</strong>부터
            <strong>일일 연장근로 시간 입력</strong>, <strong>월말 수당 정산</strong>, <strong>일람표·근태현황 인쇄·CSV 저장</strong>까지 처음 사용하는 분도 순서대로 따라 하실 수 있습니다.
          </p>
        </div>

        <nav id="ot-toc" class="guide-toc" aria-label="근태/연장근로 설명서 목차">
          <h4 class="guide-toc-title">📑 목차 (누르면 해당 단계로 이동합니다)</h4>
          <ul class="guide-toc-list">
            <li><a href="#ot-overview" data-guide-anchor="ot-overview">앱 한눈에 보기 (4개 메뉴 역할)</a></li>
            <li><a href="#ot-attendance" data-guide-anchor="ot-attendance">근태 관리 (달력 입력 · 대장 · 근로자별 현황)</a></li>
            <li><a href="#ot-step-1" data-guide-anchor="ot-step-1">1단계: 로그인 및 권한 확인하기</a></li>
            <li><a href="#ot-step-2" data-guide-anchor="ot-step-2">2단계: 기본 시급·연장 배수 설정 (최초)</a></li>
            <li><a href="#ot-step-3" data-guide-anchor="ot-step-3">3단계: 근로자 추가 및 등록 목록 확인</a></li>
            <li><a href="#ot-step-4" data-guide-anchor="ot-step-4">4단계: 근로자 수정 및 일괄 변경</a></li>
            <li><a href="#ot-step-5" data-guide-anchor="ot-step-5">5단계: 일일 연장근로 시간 입력·저장</a></li>
            <li><a href="#ot-step-6" data-guide-anchor="ot-step-6">6단계: 입력 내역 확인·수정·삭제</a></li>
            <li><a href="#ot-step-7" data-guide-anchor="ot-step-7">7단계: 월말/기간 연장수당 정산</a></li>
            <li><a href="#ot-step-8" data-guide-anchor="ot-step-8">8단계: 3가지 일람표·인쇄·CSV 저장</a></li>
            <li><a href="#ot-faq" data-guide-anchor="ot-faq">자주 묻는 질문 (FAQ)</a></li>
          </ul>
        </nav>

        <section id="ot-overview" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">앱 한눈에 보기</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <p>로그인 후 상단 전환 바에서 <strong>⏱️ 근태/연장근로</strong>를 선택하면 4개의 메뉴 탭이 나타납니다.</p>
          <div class="guide-overview-table-wrap">
            <table class="guide-overview-table">
              <thead>
                <tr>
                  <th>메뉴 탭</th>
                  <th>주요 역할</th>
                  <th>사용 시점</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>📅 근태 관리</td>
                  <td>달력에서 날짜 클릭 → 조퇴·연차·결근 입력, 대장·근로자별 현황(인쇄/CSV)</td>
                  <td>조퇴·연차·결근 발생 시</td>
                </tr>
                <tr>
                  <td>⏱️ 일일 연장</td>
                  <td>날짜별 연장근로 시간(0.1h) 선택 입력·수정</td>
                  <td>매일 연장근무 발생 시</td>
                </tr>
                <tr>
                  <td>📊 수당 정산</td>
                  <td>월간/기간 수당 집계, 일람표 조회·인쇄·CSV</td>
                  <td>월말 정산·급여 지급 시</td>
                </tr>
                <tr>
                  <td>👷 근로자 관리</td>
                  <td>기본 시급·배수, 근로자 추가(최대 20명), 상태 관리</td>
                  <td>최초 1회 및 입·퇴사 시</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="guide-callout is-tip">
            <strong>💡 팁:</strong> 스마트폰 브라우저 메뉴에서 <strong>'홈 화면에 추가'</strong>를 누르면 일반 앱처럼 아이콘으로 바로 실행할 수 있습니다.
          </div>
        </section>

        <section id="ot-attendance" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">근태 관리 (달력 입력 · 대장 · 근로자별 현황)</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <ol class="guide-steps-ol">
            <li><strong>날짜 클릭 입력:</strong> <strong>📅 근태 관리</strong> 탭의 월간 달력에서 원하는 날짜를 클릭하면 근태 입력 창이 열립니다.</li>
            <li><strong>근로자·구분·메모 입력:</strong> 근로자를 선택하고 <strong>조퇴 / 연차 / 결근</strong> 중 하나를 선택한 뒤 메모(선택)를 입력해 저장합니다. 같은 날짜에 여러 근로자를 이어서 등록할 수 있으며, 등록된 내역을 눌러 바로 수정·삭제할 수 있습니다.</li>
            <li><strong>근태관리대장(전체근로자):</strong> 달력 아래 버튼을 누르면 기간 내 전체 근로자의 조퇴·연차·결근 횟수와 상세 내역이 표로 표시되며, 우측 상단에서 <strong>인쇄</strong> 또는 <strong>CSV</strong>로 저장할 수 있습니다.</li>
            <li><strong>근로자별 근태현황:</strong> 근로자를 선택하면 해당 근로자의 조퇴·연차·결근 요약과 날짜별 내역이 나타나며, 우측 상단에서 <strong>인쇄</strong> 또는 <strong>CSV</strong>로 내보낼 수 있습니다.</li>
          </ol>
        </section>

        <section id="ot-step-1" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">1단계: 로그인 및 권한 확인하기</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/01_login.webp" alt="로그인 화면" loading="lazy" decoding="async">
            <figcaption>로그인 및 회원가입 신청 화면</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li>앱에 처음 접속하면 <strong>로그인이 필요합니다</strong> 화면이 나타납니다.</li>
            <li>이미 계정이 있다면 <strong>로그인</strong>을 눌러 아이디(또는 이메일)와 비밀번호로 로그인합니다.</li>
            <li>계정이 없다면 <strong>회원가입 신청</strong>을 진행한 뒤 관리자에게 사용 승인을 요청하세요.</li>
          </ol>
          <div class="guide-callout is-important">
            <strong>🔒 안내:</strong> 모든 근로자 명단과 연장근로 기록은 <strong>로그인한 계정별로 완전히 분리</strong>되어 저장됩니다.
          </div>
        </section>

        <section id="ot-step-2" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">2단계: 기본 시급과 연장 시급 배수 설정하기 (최초 시작)</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <p>처음 시작할 때는 하단의 <strong>👷 근로자 관리</strong> 탭으로 이동합니다. 아직 등록된 근로자가 없으므로 <strong>재직 0 / 20명</strong>으로 표시됩니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/02_workers_empty.webp" alt="근로자 관리 초기 화면 (재직 0명)" loading="lazy" decoding="async">
            <figcaption>최초 진입 시 근로자 관리 화면 (재직 0 / 20명)</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li>상단 <strong>기본 급여 기준 설정</strong>에서 <strong>기본 시급(원)</strong>(기본값 <code>10320</code>)과 <strong>연장 시급 배수</strong>(기본값 <code>1.5</code>)를 확인합니다.</li>
            <li>숫자를 수정하면 아래에 <strong>적용 연장 시급(예: 15,480원/시간)</strong>이 자동 계산됩니다.</li>
            <li><strong>기본값 저장</strong>을 누르면 이후 근로자 추가 시 이 기준값이 자동 적용됩니다.</li>
          </ol>
        </section>

        <section id="ot-step-3" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">3단계: 생산직 근로자 등록하기 (여러 명 한꺼번에 추가)</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <p><strong>생산직 근로자 목록</strong> 카드(또는 일일 연장 상단)의 <strong>+ 근로자 추가</strong> 버튼을 누릅니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/03_workers_add_modal.webp" alt="근로자 여러 명 일괄 추가 창" loading="lazy" decoding="async">
            <figcaption>근로자 여러 명 일괄 추가 입력 창 (기본 3행)</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li>기본 <strong>3개 행</strong>에 <strong>근로자 성명</strong>과 <strong>메모(선택)</strong>만 입력합니다. (시급·배수는 기본 설정값, 상태는 <code>재직</code>으로 자동 등록)</li>
            <li>인원이 더 많으면 <strong>+ 1행 추가</strong> / <strong>+ 5행 추가</strong>를 누르거나, 상단 <strong>여러 명 이름/메모 붙여넣기로 빠른 채우기</strong>로 한꺼번에 채울 수 있습니다.</li>
            <li>입력을 마치면 오른쪽 아래 <strong>일괄 등록</strong>을 누릅니다.</li>
          </ol>
          <h5 class="guide-subhead">일괄 등록 완료 후 목록 확인</h5>
          <p>등록을 완료하면 아래처럼 <strong>생산직 근로자 목록</strong>(<code>재직 3 / 20명</code>)에 등록된 근로자들이 표시됩니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/04_workers_registered.webp" alt="근로자 일괄 등록 후 목록" loading="lazy" decoding="async">
            <figcaption>근로자 일괄 등록 완료 후 목록 화면</figcaption>
          </figure>
          <div class="guide-callout">
            <strong>참고:</strong> <strong>재직</strong> 근로자는 최대 <strong>20명</strong>까지 등록할 수 있습니다. (휴직·퇴직 인원은 20명 한도에 포함되지 않습니다.)
          </div>
        </section>

        <section id="ot-step-4" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">4단계: 근로자별 시급 수정 및 여러 명 일괄 수정</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/05_workers_bulk_edit.webp" alt="선택 근로자 일괄 수정 화면" loading="lazy" decoding="async">
            <figcaption>여러 명 선택 후 일괄 수정 화면</figcaption>
          </figure>
          <ul class="guide-bullets">
            <li><strong>1명만 수정할 때:</strong> 근로자 카드 아래 <strong>수정</strong> 버튼을 눌러 성명, 기본 시급, 배수, 상태(<code>재직/휴직/퇴직</code>), 메모를 바꿉니다.</li>
            <li><strong>여러 명 일괄 수정할 때:</strong> 체크박스(또는 <strong>전체 선택</strong>)로 대상을 고른 뒤 <strong>선택 근로자 일괄 수정</strong>을 누르고 바꿀 항목만 체크해 적용합니다.</li>
          </ul>
          <div class="guide-callout is-tip">
            <strong>💡 과거 기록 소급 반영:</strong> 시급이나 배수를 수정할 때 <strong>기존 연장근로 기록 시급·배수도 함께 반영</strong>을 체크하면 이미 입력한 기간의 수당도 한 번에 재계산할 수 있습니다.
          </div>
        </section>

        <section id="ot-step-5" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">5단계: 매일 일일 연장근로 시간 입력 및 저장하기</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <p><strong>⏱️ 일일 연장</strong> 탭으로 이동하면 자동으로 오늘 날짜가 선택됩니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/06_daily_input.webp" alt="일일 연장근로 입력 화면" loading="lazy" decoding="async">
            <figcaption>연장 시간 입력 및 근로자 선택 후 저장 화면</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li><strong>연장 시간 (0.1 단위)</strong> 칸에 시간을 입력합니다. (양옆 <strong>−0.5 / +0.5</strong> 버튼 또는 숫자 직접 입력)</li>
            <li>필요 시 <strong>메모 (선택)</strong>에 작업 내용(예: <code>야간 출하 작업</code>)을 입력합니다.</li>
            <li>아래 <strong>재직 근로자 선택</strong>에서 해당 시간만큼 근무한 근로자를 체크합니다. (예: <code>홍길동</code>, <code>김철수</code> 2명 선택)</li>
            <li>하단에 표시된 <strong>예상 수당</strong>을 확인하고 <strong>저장</strong>을 누릅니다.</li>
          </ol>
          <div class="guide-callout">
            <strong>참고:</strong> 근로자마다 연장 시간이 다르면 시간별로 나누어 저장하세요. 이미 입력된 근로자는 선택 목록에서 자동으로 제외되어 중복 입력을 방지합니다.
          </div>
        </section>

        <section id="ot-step-6" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">6단계: 입력된 당일 연장 내역 확인 · 수정 · 삭제하기</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <p>5단계에서 2명을 저장하면 상단 요약(<code>연장 근로 인원 2명</code>, <code>수당 합계 61,920원</code>)과 하단 <strong>연장근로 입력 내역 (2명)</strong>에 바로 표시됩니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/07_daily_recorded.webp" alt="연장근로 입력 내역 2명 예시" loading="lazy" decoding="async">
            <figcaption>저장 완료 후 연장근로 입력 내역(2명) 확인 화면</figcaption>
          </figure>
          <ul class="guide-bullets">
            <li><strong>날짜 이동:</strong> 날짜 박스(<code>2026. 11. 30. 월요일</code>)를 눌러 달력에서 고르거나 <strong>◀ / ▶ / 오늘</strong> 버튼으로 이동합니다.</li>
            <li><strong>수정·삭제:</strong> 내역의 <strong>수정</strong> 버튼으로 시간·시급·메모를 고치거나, <strong>삭제</strong>를 눌러 취소할 수 있습니다. (삭제된 근로자는 다시 선택 목록으로 복귀)</li>
          </ul>
        </section>

        <section id="ot-step-7" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">7단계: 월말 / 지정 기간 연장근로수당 정산하기</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/08_summary_home.webp" alt="수당 정산 기간 요약 화면" loading="lazy" decoding="async">
            <figcaption>월간/기간 정산 요약 및 일람표 선택 버튼</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li><strong>📊 수당 정산</strong> 탭에서 <strong>월간 조회</strong> 또는 <strong>기간 지정</strong>(이번 달, 지난 달, 최근 7일, 최근 30일)으로 정산 기간을 선택합니다.</li>
            <li>가운데 요약 카드에서 해당 기간의 <strong>총 연장근로수당 합계</strong>, <strong>대상 근로자 수</strong>, <strong>연장 일수·건수</strong>를 확인합니다.</li>
            <li>아래 3개의 일람표 버튼 중 원하는 보기를 선택하세요.</li>
          </ol>
        </section>

        <section id="ot-step-8" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">8단계: 3가지 일람표 조회 · 인쇄 · CSV 저장하기</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <p>버튼을 누르면 해당 일람표와 상단 <strong>🖨️ 인쇄</strong>, <strong>⬇️ CSV</strong> 버튼이 표시됩니다. 모든 인쇄 일람표는 <strong>결재란 없는 깔끔한 A4 서식</strong>으로 출력됩니다.</p>

          <h5 class="guide-subhead">① 관리자용 일람표 (전체 근로자)</h5>
          <p>근로자별 총 연장 일수, 총 연장시간, 적용 시급, 총 연장근로수당 합계를 한눈에 비교·제출할 때 사용합니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/09_summary_admin_all.webp" alt="관리자용 전체 근로자 일람표" loading="lazy" decoding="async">
            <figcaption>관리자용 일람표(전체 근로자)</figcaption>
          </figure>

          <h5 class="guide-subhead">② 관리자용 일람표 (날짜별)</h5>
          <p>기간 내 발생한 모든 연장근로 기록을 날짜 순서대로 1건씩 확인·수정하거나 상세 내역을 출력할 때 사용합니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/10_summary_admin_daily.webp" alt="관리자용 날짜별 일람표" loading="lazy" decoding="async">
            <figcaption>관리자용 일람표(날짜별)</figcaption>
          </figure>

          <h5 class="guide-subhead">③ 근로자별 일람표</h5>
          <p>근로자 선택 드롭다운에서 1명을 골라 개인별 요약과 날짜별 세부 내역을 확인하고 명세서를 출력·전달할 때 사용합니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/overtime/11_summary_worker.webp" alt="근로자별 일람표" loading="lazy" decoding="async">
            <figcaption>근로자별 일람표 선택 조회 화면</figcaption>
          </figure>
        </section>

        <section id="ot-faq" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">자주 묻는 질문 (FAQ)</h4>
            <a href="#ot-toc" class="guide-top-link" data-guide-anchor="ot-toc">↑ 목차로</a>
          </div>
          <div class="guide-faq-list">
            <div class="guide-faq-item">
              <div class="guide-faq-q">Q. 퇴사한 근로자는 삭제해야 하나요, '퇴직' 상태로 바꿔야 하나요?</div>
              <div class="guide-faq-a"><strong>근로자 수정 → 근로 상태를 '퇴직'으로 변경</strong>하는 것을 권장합니다. 선택 목록에서는 숨겨지면서 이력이 깔끔히 유지됩니다. 만약 삭제하더라도 기존 연장근로 기록과 수당 금액은 지워지지 않고 정산표에 계속 합산됩니다(<code>삭제됨</code>으로 표시).</div>
            </div>
            <div class="guide-faq-item">
              <div class="guide-faq-q">Q. 시급이 올랐는데 이미 입력된 이번 달 기록도 바뀐 시급으로 계산할 수 있나요?</div>
              <div class="guide-faq-a">네. 근로자 수정 또는 일괄 수정 시 <strong>기존 연장근로 기록 시급·배수도 함께 반영</strong>을 체크하고 적용 기간을 고르면 기존 기록도 일괄 재계산됩니다.</div>
            </div>
            <div class="guide-faq-item">
              <div class="guide-faq-q">Q. 모바일 화면이 바로 갱신되지 않고 예전 화면이 보입니다.</div>
              <div class="guide-faq-a">브라우저 새로고침을 1~2회 하시거나, 홈 화면 앱을 완전히 종료한 뒤 다시 열어 주세요.</div>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  function renderMealsGuideHtml() {
    return `
      <div class="guide-article">
        <div class="guide-intro-box">
          <h3 class="guide-intro-title">🍽️ 식비 계산 앱 사용 설명서</h3>
          <p>
            거래 식당·메뉴 등록부터 매일 <strong>중식/석식 식비 입력</strong>, <strong>월말 식당별 지급 금액 정산·CSV 저장·인쇄</strong>,
            그리고 <strong>잘못 입력한 가격 일괄 수정</strong>까지 순서대로 따라 하실 수 있습니다.
          </p>
        </div>

        <nav id="meals-toc" class="guide-toc" aria-label="식비 관리 설명서 목차">
          <h4 class="guide-toc-title">📑 목차 (누르면 해당 단계로 이동합니다)</h4>
          <ul class="guide-toc-list">
            <li><a href="#meals-overview" data-guide-anchor="meals-overview">앱 한눈에 보기 (3개 메뉴 역할)</a></li>
            <li><a href="#meals-step-1" data-guide-anchor="meals-step-1">1단계: 식비 계산 전환·식당 메뉴 시작</a></li>
            <li><a href="#meals-step-2" data-guide-anchor="meals-step-2">2단계: 자주 이용하는 식당 등록하기</a></li>
            <li><a href="#meals-step-3" data-guide-anchor="meals-step-3">3단계: 메뉴·가격 등록 및 목록 확인</a></li>
            <li><a href="#meals-step-4" data-guide-anchor="meals-step-4">4단계: 일일 식비 기록 — ☀️ 중식 입력</a></li>
            <li><a href="#meals-step-5" data-guide-anchor="meals-step-5">5단계: 🌙 석식 입력 (색상 구분)</a></li>
            <li><a href="#meals-step-6" data-guide-anchor="meals-step-6">6단계: 하루 식비 요약 및 내역 수정·삭제</a></li>
            <li><a href="#meals-step-7" data-guide-anchor="meals-step-7">7단계: 월간/기간 지정 식비 정산 조회</a></li>
            <li><a href="#meals-step-8" data-guide-anchor="meals-step-8">8단계: 식당별 지급액·복사·CSV·인쇄</a></li>
            <li><a href="#meals-step-9" data-guide-anchor="meals-step-9">9단계: 잘못 입력한 가격 일괄 수정</a></li>
            <li><a href="#meals-faq" data-guide-anchor="meals-faq">자주 묻는 질문 (FAQ)</a></li>
          </ul>
        </nav>

        <section id="meals-overview" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">앱 한눈에 보기</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <p>로그인 후 상단 전환 바에서 <strong>🍽️ 식비 계산</strong>을 선택하면 3개의 메뉴 탭이 나타납니다.</p>
          <div class="guide-overview-table-wrap">
            <table class="guide-overview-table">
              <thead>
                <tr>
                  <th>메뉴 탭</th>
                  <th>주요 역할</th>
                  <th>사용 시점</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>✏️ 일일 기록</td>
                  <td>날짜별 중식/석식 인분 입력·수정, 하루 요약</td>
                  <td>매일 식사 주문·정산 시</td>
                </tr>
                <tr>
                  <td>📊 기간 정산</td>
                  <td>기간 총 식비·식당별 지급액, 복사·CSV·인쇄</td>
                  <td>월말 식당 대금 지급 시</td>
                </tr>
                <tr>
                  <td>🏪 식당·메뉴</td>
                  <td>식당 등록, 메뉴·가격 관리, 일괄 단가 반영</td>
                  <td>최초 1회 및 단가 변동 시</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="guide-callout is-tip">
            <strong>💡 팁:</strong> 상단 전환 바에서 <strong>⏱️ 근태/연장근로 ↔ 🍽️ 식비 계산 ↔ 💼 매입매출</strong>을 언제든 바로 오갈 수 있습니다.
          </div>
        </section>

        <section id="meals-step-1" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">1단계: 식비 계산으로 전환해 식당·메뉴 시작하기</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <p>처음 시작할 때는 상단의 <strong>🍽️ 식비 계산</strong>을 누른 뒤, 하단 <strong>🏪 식당·메뉴</strong> 탭으로 이동합니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/01_restaurants_empty.webp" alt="식당 및 메뉴 관리 초기 화면" loading="lazy" decoding="async">
            <figcaption>최초 진입 시 식당·메뉴 관리 화면</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li>처음에는 등록된 식당이 없으므로 안내 문구가 표시됩니다.</li>
            <li>오른쪽 위의 <strong>+ 식당 추가</strong> 버튼을 눌러 첫 번째 식당을 등록합니다.</li>
          </ol>
        </section>

        <section id="meals-step-2" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">2단계: 자주 이용하는 식당 등록하기</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/02_add_restaurant_modal.webp" alt="식당 추가 모달" loading="lazy" decoding="async">
            <figcaption>식당 추가 입력 창</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li><strong>식당 이름 (필수)</strong> 칸에 거래하는 식당 이름(예: <code>한솥도시락</code>)을 입력합니다.</li>
            <li>필요하면 <strong>메모 (선택)</strong> 칸에 위치나 연락처(예: <code>공장 정문 앞</code>)를 적습니다.</li>
            <li><strong>일일 식비 입력 목록에 표시 (활성)</strong> 체크를 유지한 채 <strong>저장</strong>을 누릅니다.</li>
          </ol>
        </section>

        <section id="meals-step-3" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">3단계: 메뉴·가격 등록 및 식당 목록 확인하기</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <p>등록된 식당 카드의 <strong>+ 메뉴 추가</strong> 버튼을 눌러 주문 메뉴와 가격을 등록합니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/03_add_menu_modal.webp" alt="메뉴 추가 모달" loading="lazy" decoding="async">
            <figcaption>메뉴 이름 및 가격 입력 창</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li><strong>식당 선택</strong>을 확인하고 <strong>메뉴 이름</strong>(예: <code>제육볶음 정식</code>)과 <strong>가격(원)</strong>(예: <code>9000</code>)을 입력한 뒤 <strong>저장</strong>을 누릅니다.</li>
            <li>같은 방식으로 식당과 메뉴를 추가하면 아래처럼 한눈에 정리됩니다.</li>
          </ol>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/04_restaurants_registered.webp" alt="식당 및 메뉴 등록 완료 화면" loading="lazy" decoding="async">
            <figcaption>식당·메뉴 등록 완료 목록 화면</figcaption>
          </figure>
          <div class="guide-callout is-tip">
            <strong>💡 팁:</strong> <strong>일일 기록</strong> 입력 중에도 <strong>+ 식당 추가</strong> / <strong>+ 메뉴 추가</strong> 버튼으로 바로 새 식당이나 메뉴를 추가할 수 있습니다.
          </div>
        </section>

        <section id="meals-step-4" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">4단계: 매일 식비 기록하기 — ☀️ 중식 입력</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <p><strong>✏️ 일일 기록</strong> 탭을 선택하면 오늘 날짜가 자동으로 열립니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/05_daily_lunch_input.webp" alt="일일 식비 중식 입력 화면" loading="lazy" decoding="async">
            <figcaption>중식 선택 및 인분·금액 자동 계산 화면</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li><strong>식사 구분</strong>에서 <strong>☀️ 중식</strong>을 선택합니다. (중식은 주황빛 배경과 상단 라인으로 표시됩니다.)</li>
            <li><strong>식당</strong>과 <strong>메뉴</strong>를 고르면 등록된 단가(<code>9,000원</code>)가 자동으로 불러와집니다.</li>
            <li><strong>인분 수</strong>(<strong>− / +</strong>, 빠른 버튼 <code>1인분~5인분</code> 또는 직접 입력)와 <strong>메모</strong>를 적고, 예상 금액(<code>45,000원</code>) 확인 후 <strong>식비 기록 추가</strong>를 누릅니다.</li>
          </ol>
        </section>

        <section id="meals-step-5" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">5단계: 🌙 석식 입력하기 (중식·석식 색상 구분)</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/06_daily_dinner_input.webp" alt="일일 식비 석식 입력 화면" loading="lazy" decoding="async">
            <figcaption>석식 선택 시 진한 남색(인디고) 테마 구분 화면</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li><strong>식사 구분</strong>에서 <strong>🌙 석식</strong>을 누르면 버튼과 입력 카드가 <strong>진한 남색(인디고)</strong>으로 바뀌어 중식과 한눈에 구분됩니다.</li>
            <li>식당·메뉴·인분 수·메모를 입력한 뒤 <strong>식비 기록 추가</strong>를 누릅니다.</li>
          </ol>
        </section>

        <section id="meals-step-6" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">6단계: 하루 식비 요약 및 기록 내역 확인 · 수정 · 삭제</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/07_daily_recorded_list.webp" alt="하루 식비 요약 및 내역 목록 화면" loading="lazy" decoding="async">
            <figcaption>중식·석식 저장 완료 후 하루 요약 및 내역 목록</figcaption>
          </figure>
          <ul class="guide-bullets">
            <li><strong>날짜 이동:</strong> 날짜 박스(<code>2026. 11. 30. 월요일</code>)를 눌러 달력에서 고르거나 <strong>◀ / ▶ / 오늘</strong> 버튼으로 이동합니다.</li>
            <li><strong>색상 구분:</strong> 상단 요약과 하단 카드 모두 중식(주황)·석식(남색) 테두리·배지로 구분됩니다.</li>
            <li><strong>수정·삭제:</strong> 카드 오른쪽 아래 <strong>수정</strong> 또는 <strong>삭제</strong> 버튼을 눌러 바로 고칠 수 있습니다.</li>
          </ul>
        </section>

        <section id="meals-step-7" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">7단계: 월간 / 지정 기간 식비 정산 조회하기</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/08_summary_kpi.webp" alt="기간 정산 필터 및 요약 KPI 화면" loading="lazy" decoding="async">
            <figcaption>월간/기간 지정 조회 및 총 지급 식비 요약 화면</figcaption>
          </figure>
          <ol class="guide-steps-ol">
            <li><strong>📊 기간 정산</strong> 탭에서 <strong>월간 조회</strong> 또는 <strong>기간 지정</strong>으로 정산할 날짜 범위를 고릅니다.</li>
            <li>필요하면 <strong>식당 필터</strong> 또는 <strong>구분 필터</strong>(전체 / 중식만 / 석식만)로 원하는 조건만 추려 봅니다.</li>
            <li>요약 카드에서 <strong>총 지급 식비 합계</strong>, <strong>식사 일수</strong>, <strong>총 건수·인분</strong>, <strong>중식·석식 합계</strong>를 확인합니다.</li>
          </ol>
        </section>

        <section id="meals-step-8" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">8단계: 식당별 지급 금액 확인 · 복사 · CSV · 인쇄</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/09_summary_tables.webp" alt="식당별 지급 금액 및 기간 식비 내역 화면" loading="lazy" decoding="async">
            <figcaption>식당별 지급 금액 및 기간 식비 내역(복사·CSV·인쇄)</figcaption>
          </figure>
          <ul class="guide-bullets">
            <li><strong>식당별 지급 금액:</strong> 각 식당의 중식·석식 합계와 지급할 금액이 표시됩니다. 특정 식당 행을 누르면 아래 상세 내역이 해당 식당만 필터링됩니다.</li>
            <li><strong>📋 정산 복사:</strong> 메신저에 붙여넣기 좋은 텍스트로 복사합니다.</li>
            <li><strong>⬇️ CSV / 🖨️ 인쇄:</strong> 엑셀(CSV) 다운로드 또는 정산서 인쇄(PDF 저장)를 실행합니다.</li>
          </ul>
        </section>

        <section id="meals-step-9" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">9단계: 메뉴 가격을 잘못 입력했을 때 한 번에 고치기</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <p>단가를 잘못 등록한 채 여러 날 기록을 입력했더라도 아래 두 가지 방법으로 한 번에 바로잡을 수 있습니다.</p>

          <h5 class="guide-subhead">방법 1) 식당·메뉴 관리에서 메뉴 수정하며 기존 내역 일괄 반영</h5>
          <p><strong>🏪 식당·메뉴</strong> 탭에서 메뉴의 <strong>수정</strong>을 눌러 올바른 가격으로 고친 뒤, 아래 <strong>기존 식비 내역 단가도 일괄 수정</strong>을 체크해 적용 기간과 차액 미리보기를 확인하고 <strong>저장</strong>합니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/10_menu_price_sync_modal.webp" alt="메뉴 수정 시 기존 내역 단가 일괄 반영 모달" loading="lazy" decoding="async">
            <figcaption>메뉴 수정 창에서 기존 내역 단가 일괄 반영</figcaption>
          </figure>

          <h5 class="guide-subhead">방법 2) 기간 정산 화면에서 원하는 내역만 골라 단가 일괄 수정</h5>
          <p><strong>📊 기간 정산 → 기간 식비 내역</strong>에서 수정할 항목을 체크(또는 <strong>전체 선택</strong>)한 뒤 <strong>선택 단가 일괄 수정</strong>을 눌러 새 단가를 한 번에 적용합니다.</p>
          <figure class="guide-shot-figure">
            <img src="img/work-guide/meals/11_bulk_price_modal.webp" alt="기간 정산 선택 내역 단가 일괄 수정 모달" loading="lazy" decoding="async">
            <figcaption>기간 정산에서 선택한 내역만 단가 일괄 수정</figcaption>
          </figure>
        </section>

        <section id="meals-faq" class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">자주 묻는 질문 (FAQ)</h4>
            <a href="#meals-toc" class="guide-top-link" data-guide-anchor="meals-toc">↑ 목차로</a>
          </div>
          <div class="guide-faq-list">
            <div class="guide-faq-item">
              <div class="guide-faq-q">Q. 메뉴 가격을 바꾸거나 식당/메뉴를 삭제하면 지난 달 정산 금액도 바뀌나요?</div>
              <div class="guide-faq-a"><strong>바뀌지 않습니다.</strong> 일일 기록은 입력 당시의 식당명·메뉴명·단가를 별도로 저장(스냅샷)하므로, 이후 메뉴 가격을 수정하거나 식당·메뉴를 삭제하더라도 과거 내역과 정산 금액은 그대로 보존됩니다. (9단계 방법으로 직접 일괄 수정을 실행할 때만 변경됩니다.)</div>
            </div>
            <div class="guide-faq-item">
              <div class="guide-faq-q">Q. 더 이상 거래하지 않는 식당이나 메뉴는 어떻게 정리하나요?</div>
              <div class="guide-faq-a">식당 수정 또는 메뉴 수정에서 <strong>일일 식비 입력 목록에 표시(활성)</strong> 체크만 해제하면 과거 기록과 정산은 그대로 유지되면서 입력 드롭다운에서만 숨겨집니다.</div>
            </div>
            <div class="guide-faq-item">
              <div class="guide-faq-q">Q. 모바일 화면이 바로 갱신되지 않고 예전 화면이 보입니다.</div>
              <div class="guide-faq-a">브라우저 새로고침을 1~2회 하시거나, 홈 화면 앱을 완전히 종료한 뒤 다시 열어 주세요.</div>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  function renderSalesGuideHtml() {
    return `
      <div class="guide-article">
        <div class="guide-intro-box">
          <h3 class="guide-intro-title">💼 매입매출 관리 앱 사용 설명서</h3>
          <p>
            10인 미만 소규모 제조업 실무에 맞춰 <strong>매입·매출 전표</strong>, <strong>거래처(정상·휴업·폐업) 관리</strong>,
            <strong>홈택스 엑셀 가져오기/일괄발급 양식</strong>, <strong>원자재·완제품 재고 수불</strong>, <strong>입출금·외상 정산</strong>, <strong>부가세 신고 집계</strong>까지 한 곳에서 처리할 수 있습니다.
          </p>
        </div>

        <section class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">앱 한눈에 보기 (4개 메뉴 역할)</h4>
          </div>
          <div class="guide-overview-table-wrap">
            <table class="guide-overview-table">
              <thead>
                <tr>
                  <th>메뉴 탭</th>
                  <th>주요 역할</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>🧾 매입·매출</td>
                  <td>일일 매출·매입 입력, 거래처(정상/휴업/폐업) 관리, 거래명세서 인쇄, 홈택스 엑셀 가져오기 및 일괄발급 양식 내보내기</td>
                </tr>
                <tr>
                  <td>📦 재고·품목</td>
                  <td>원자재·부자재·완제품 등록, 안전재고 부족 알림, 입고·출고·생산완성·생산투입·실사조정 수불 관리</td>
                </tr>
                <tr>
                  <td>💰 입출금</td>
                  <td>통장·현금·카드 잔액 관리, 일반 경비(급여·임차료 등) 입출금, 미수금·미지급금 원클릭 정산</td>
                </tr>
                <tr>
                  <td>📊 부가세·결산</td>
                  <td>1기/2기 예정·확정 부가세 예상 세액 계산, 매출·매입처별 세금계산서 합계표, 월별 간이 손익표</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="guide-section">
          <div class="guide-section-head">
            <h4 class="guide-section-title">홈택스 연동(엑셀/CSV) 및 거래처 휴·폐업 활용법</h4>
          </div>
          <ol class="guide-steps-ol">
            <li><strong>홈택스 가져오기:</strong> 홈택스 [전자세금계산서 → 목록조회 → 엑셀내려받기]로 받은 <code>.xlsx</code>/<code>.xls</code>/<code>.csv</code> 파일을 <strong>📥 홈택스 가져오기</strong>에 올리면 중복을 건너뛰고 거래처·전표를 일괄 등록합니다.</li>
            <li><strong>홈택스 일괄발급 양식:</strong> 앱에 입력한 매출 세금계산서를 <strong>📤 홈택스 일괄발급</strong>으로 내보낸 뒤 홈택스 일괄발급 화면에 업로드할 수 있습니다.</li>
            <li><strong>인터넷뱅킹 엑셀 업로드:</strong> <strong>💰 입출금 → 🏦 계좌 관리 → 📥 엑셀</strong>에서 은행 거래내역 파일(<code>.xlsx</code>/<code>.xls</code>/<code>.csv</code>)을 올리면 중복 제외, 거래처·항목 자동 분류 후 일괄 등록됩니다.</li>
            <li><strong>휴·폐업 거래처 주의:</strong> <strong>🏢 거래처 관리</strong>에서 거래처 상태를 <code>정상 / 휴업 / 폐업</code>으로 구분할 수 있으며, 휴·폐업 거래처로 전표를 입력하면 경고 안내가 표시됩니다.</li>
          </ol>
        </section>
      </div>
    `;
  }

  function setupGuideModal() {
    const btnOpen = document.getElementById('btnOpenGuide');
    const dialog = document.getElementById('guideDialog');
    const btnOvertime = document.getElementById('btnGuideOvertime');
    const btnMeals = document.getElementById('btnGuideMeals');
    const btnSales = document.getElementById('btnGuideSales');
    const modalBody = document.getElementById('guideModalBody');
    const emptyPrompt = document.getElementById('guideEmptyPrompt');
    const articleMount = document.getElementById('guideArticleMount');

    if (!btnOpen || !dialog) return;

    let activeGuide = null;

    const syncChooserState = () => {
      if (btnOvertime) {
        const isOt = activeGuide === 'overtime';
        btnOvertime.classList.toggle('active', isOt);
        btnOvertime.setAttribute('aria-pressed', String(isOt));
      }
      if (btnMeals) {
        const isMeals = activeGuide === 'meals';
        btnMeals.classList.toggle('active', isMeals);
        btnMeals.setAttribute('aria-pressed', String(isMeals));
      }
      if (btnSales) {
        const isSales = activeGuide === 'sales';
        btnSales.classList.toggle('active', isSales);
        btnSales.setAttribute('aria-pressed', String(isSales));
      }
    };

    const showChooserOnly = () => {
      activeGuide = null;
      syncChooserState();
      if (emptyPrompt) emptyPrompt.hidden = false;
      if (articleMount) {
        articleMount.hidden = true;
        articleMount.innerHTML = '';
      }
      if (modalBody) modalBody.scrollTop = 0;
    };

    const selectGuide = (kind) => {
      activeGuide = kind;
      syncChooserState();
      if (emptyPrompt) emptyPrompt.hidden = true;
      if (articleMount) {
        articleMount.innerHTML = kind === 'overtime'
          ? renderOvertimeGuideHtml()
          : kind === 'sales'
            ? renderSalesGuideHtml()
            : renderMealsGuideHtml();
        articleMount.hidden = false;
      }
      if (modalBody) modalBody.scrollTop = 0;
    };

    btnOpen.addEventListener('click', () => {
      showChooserOnly();
      if (!dialog.open) dialog.showModal();
    });

    if (btnOvertime) btnOvertime.addEventListener('click', () => selectGuide('overtime'));
    if (btnMeals) btnMeals.addEventListener('click', () => selectGuide('meals'));
    if (btnSales) btnSales.addEventListener('click', () => selectGuide('sales'));

    if (articleMount && modalBody) {
      articleMount.addEventListener('click', (e) => {
        const anchor = e.target.closest('[data-guide-anchor]');
        if (!anchor) return;
        e.preventDefault();
        const targetId = anchor.dataset.guideAnchor;
        const targetEl = articleMount.querySelector(`#${CSS.escape(targetId)}`);
        if (!targetEl) return;
        const bodyRect = modalBody.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const nextTop = modalBody.scrollTop + (targetRect.top - bodyRect.top) - 10;
        modalBody.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
      });
    }
  }

  window.addEventListener('DOMContentLoaded', setupGuideModal);
})();
