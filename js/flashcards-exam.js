/* ══════════════════════════════════════════════════════
   flashcards-exam.js — 시험 대비 암기 모드 코어 엔진
   - 7필드 데이터 파싱/직렬화 (#@ 메타데이터 포함)
   - FNV-1a 카드 해시, 목표도달률, 난이도(1~5) 산출
   - 단계별 80% 도달 게이트 + 10~14장 무작위 오답 간격 스케줄러
   - 시험 직전 모드(D-3~D-0 집중), D-day/진행 속도 분석
   - 객관식(MCQ) 감지 및 정답 보기 강조 HTML 생성
   ══════════════════════════════════════════════════════ */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.FlashcardsExam = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
    const DEFAULT_SETTINGS = {
        deckName: '',
        targetDate: '',
        targetReps: 10,
        dailyQuota: 100,
        currentStage: 1,
        cramMode: 'auto' // 'auto' | 'on' | 'off'
    };

    const SAMPLE_EXAM_DATA = [
        '#@ deck=정보처리기사 샘플; exam=2027-03-07; reps=10; daily=100; stage=1; cram=auto',
        '문제|정답|해설|과목명|출제횟수|맞춘횟수|목표도달률',
        'OSI 7계층 중 종단 간 신뢰성 있는 전송을 담당하는 전송 계층 프로토콜은?\\n① IP\\n② TCP\\n③ HTTP\\n④ ARP|②|TCP(전송 제어 프로토콜)는 연결 지향형으로 흐름 제어·오류 제어·혼잡 제어를 수행합니다. IP는 네트워크 계층, HTTP는 응용 계층, ARP는 데이터링크/네트워크 보조 프로토콜입니다.|네트워크|0|0|0%',
        '데이터베이스 정규화 과정 중 이행적 함수 종속을 제거하는 단계는?\\n① 제1정규형(1NF)\\n② 제2정규형(2NF)\\n③ 제3정규형(3NF)\\n④ 보이스-코드 정규형(BCNF)|③|3NF는 비키 속성이 기본키에 이행적으로 종속되는 관계(A→B, B→C)를 제거합니다. 1NF=원자값, 2NF=부분 함수 종속 제거, BCNF=모든 결정자가 후보키.|데이터베이스|0|0|0%',
        '운영체제 CPU 스케줄링 중 선점형(Preemptive) 알고리즘에 해당하는 것은?\\n1) FCFS\\n2) SJF (비선점)\\n3) Round Robin\\n4) HRN|3|Round Robin(RR)은 각 프로세스에 동일한 시간 할당량(Time Quantum)을 부여하고 초과 시 선점하여 다음 프로세스로 전환합니다.|운영체제|0|0|0%',
        '소프트웨어 테스트 기법 중 내부 구조나 코드를 보지 않고 요구사항 명세만으로 테스트하는 기법은?\\nA. 화이트박스 테스트\\nB. 블랙박스 테스트\\nC. 단위 테스트\\nD. 정적 분석|B|블랙박스 테스트(Black-box Testing)는 입출력 값과 명세에 기반해 동등 분할, 경계값 분석, 원인-효과 그래프 등으로 검증합니다.|소프트웨어공학|0|0|0%',
        'HTTP 상태 코드 중 요청한 리소스를 서버에서 찾을 수 없음을 의미하는 코드는?|404|404 Not Found. (참고: 200 OK, 301 영구 이동, 401 인증 필요, 403 권한 없음, 500 서버 내부 오류)|네트워크|0|0|0%',
        'SQL에서 그룹화된 결과(GROUP BY)에 조건을 적용할 때 사용하는 절은?|HAVING|WHERE 절은 그룹화 이전 개별 행을 필터링하고, HAVING 절은 GROUP BY로 집계된 그룹에 조건을 겁니다.|데이터베이스|0|0|0%',
        '시간 복잡도 O(n log n)을 항상 보장하는 안정 정렬(Stable Sort) 알고리즘은?\\n① 퀵 정렬(Quick Sort)\\n② 병합 정렬(Merge Sort)\\n③ 힙 정렬(Heap Sort)\\n④ 선택 정렬(Selection Sort)|②|병합 정렬은 최선·평균·최악 모두 O(n log n)이며 안정 정렬입니다. 퀵 정렬은 최악 O(n²), 힙 정렬은 불안정 정렬입니다.|알고리즘|0|0|0%',
        'IPv4 주소 체계에서 C클래스 네트워크의 기본 서브넷 마스크는?|255.255.255.0|/24 프리픽스로, 앞 24비트가 네트워크 ID이고 뒤 8비트가 호스트 ID입니다(호스트 최대 254개).|네트워크|0|0|0%',
        '네트워크에서 도메인 이름을 IP 주소로 변환해 주는 프로토콜/서비스는?\\n① DHCP ② DNS ③ SNMP ④ ICMP|②|DNS(Domain Name System)는 사람이 읽기 쉬운 도메인 이름을 IP 주소로 변환합니다. DHCP는 IP 자동 할당, SNMP는 망 관리, ICMP는 오류 보고/ping.|네트워크|0|0|0%',
        '트랜잭션의 4가지 특성(ACID) 중 트랜잭션이 모두 반영되거나 전혀 반영되지 않아야 하는 특성은?|원자성 (Atomicity)|ACID = Atomicity(원자성), Consistency(일관성), Isolation(격리성), Durability(영구성).|데이터베이스|0|0|0%'
    ].join('\n');

    // ── 1. Local Date & D-Day Utilities ──
    function pad2(n) {
        return String(n).padStart(2, '0');
    }

    function getLocalDateString(date) {
        const d = date instanceof Date ? date : new Date();
        return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    }

    function computeDaysLeft(targetDateStr, now) {
        const raw = String(targetDateStr || '').trim();
        const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) return null;

        const y = parseInt(match[1], 10);
        const m = parseInt(match[2], 10);
        const d = parseInt(match[3], 10);
        const target = new Date(y, m - 1, d);
        if (target.getFullYear() !== y || target.getMonth() !== m - 1 || target.getDate() !== d) {
            return null;
        }

        const base = now instanceof Date ? now : new Date();
        const todayMidnight = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        const diffMs = target.getTime() - todayMidnight.getTime();
        return Math.round(diffMs / 86400000);
    }

    function formatDDay(daysLeft) {
        if (daysLeft === null || daysLeft === undefined || Number.isNaN(daysLeft)) {
            return '목표일 미설정';
        }
        if (daysLeft > 0) return `D-${daysLeft}`;
        if (daysLeft === 0) return 'D-Day';
        return `D+${Math.abs(daysLeft)}`;
    }

    // ── 2. Card Hashing, Difficulty & Goal Rate ──
    function hashCardId(question, answer) {
        const normQ = String(question || '').replace(/\s+/g, ' ').trim();
        const normA = String(answer || '').replace(/\s+/g, ' ').trim();
        const str = `${normQ}\u0000${normA}`;
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        const hex = (h >>> 0).toString(16).padStart(8, '0');
        return `c_${hex}`;
    }

    function computeDeckSignature(cards) {
        if (!Array.isArray(cards) || cards.length === 0) return '';
        const ids = cards.map(c => c.id).sort().join(',');
        return `${cards.length}_${hashCardId(ids, '')}`;
    }

    function computeGoalRate(correctCount, targetReps) {
        const reps = Math.max(1, parseInt(targetReps, 10) || 10);
        const correct = Math.max(0, parseInt(correctCount, 10) || 0);
        return Math.min(100, Math.round((correct / reps) * 100));
    }

    function computeSmoothedAccuracy(shownCount, correctCount) {
        const shown = Math.max(0, parseInt(shownCount, 10) || 0);
        const correct = Math.max(0, Math.min(shown, parseInt(correctCount, 10) || 0));
        return (correct + 1) / (shown + 2);
    }

    function clampInt(val, min, max, fallback) {
        const n = parseInt(val, 10);
        if (!Number.isFinite(n)) return fallback;
        return Math.max(min, Math.min(max, n));
    }

    function normalizeSettings(input, fallback) {
        const base = Object.assign({}, DEFAULT_SETTINGS, fallback || {});
        const src = input || {};
        const cram = ['auto', 'on', 'off'].includes(src.cramMode) ? src.cramMode : base.cramMode;
        const targetReps = clampInt(src.targetReps, 1, 99, clampInt(base.targetReps, 1, 99, 10));
        const dailyQuota = clampInt(src.dailyQuota, 1, 9999, clampInt(base.dailyQuota, 1, 9999, 100));
        const currentStage = clampInt(src.currentStage, 1, targetReps, clampInt(base.currentStage, 1, targetReps, 1));
        return {
            deckName: typeof src.deckName === 'string' ? src.deckName.trim() : (base.deckName || ''),
            targetDate: typeof src.targetDate === 'string' ? src.targetDate.trim() : (base.targetDate || ''),
            targetReps,
            dailyQuota,
            currentStage,
            cramMode: cram
        };
    }

    // ── 3. 7-Field Parser & Serializer ──
    function unescapeField(str) {
        return String(str || '')
            .replace(/^[\r\n]+|\s+$/g, '')
            .replace(/\\n/g, '\n');
    }

    function escapeField(str, delimiter, replaceDelim) {
        let out = String(str || '')
            .replace(/\r\n?/g, '\n')
            .replace(/\n/g, '\\n');
        if (replaceDelim && delimiter) {
            out = out.split(delimiter).join(' ');
        }
        return out;
    }

    function isNumericOrEmptyToken(tok) {
        return /^(?:\d+(?:\.\d+)?%?)?$/.test(String(tok || '').trim());
    }

    function isPercentToken(tok) {
        return /^\d+(?:\.\d+)?%$/.test(String(tok || '').trim());
    }

    function isNonNegIntOrEmpty(tok) {
        return /^\d*$/.test(String(tok || '').trim());
    }

    function isLegacyDiffToken(tok) {
        return /^[1-5]$/.test(String(tok || '').trim());
    }

    function parseOptionalInt(tok) {
        const s = String(tok || '').trim().replace(/%$/, '');
        if (!s) return null;
        const n = parseInt(s, 10);
        return Number.isFinite(n) && n >= 0 ? n : null;
    }

    function parseMetaLine(line) {
        const body = line.trim().slice(2).trim();
        const meta = {};
        body.split(';').forEach((pair) => {
            const eqIdx = pair.indexOf('=');
            if (eqIdx === -1) return;
            const key = pair.slice(0, eqIdx).trim().toLowerCase();
            const val = pair.slice(eqIdx + 1).trim();
            if (key === 'deck') meta.deckName = val;
            else if (key === 'exam') meta.targetDate = val;
            else if (key === 'reps') meta.targetReps = clampInt(val, 1, 99, 10);
            else if (key === 'daily') meta.dailyQuota = clampInt(val, 1, 9999, 100);
            else if (key === 'stage') meta.currentStage = clampInt(val, 1, 99, 1);
            else if (key === 'cram' && ['auto', 'on', 'off'].includes(val.toLowerCase())) {
                meta.cramMode = val.toLowerCase();
            }
        });
        return meta;
    }

    function parseExamData(rawText, delimiter, fallbackSettings) {
        const delim = (delimiter !== undefined && delimiter !== null && String(delimiter).length > 0)
            ? String(delimiter)
            : '|';
        const cleaned = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        const lines = cleaned.split('\n');

        let hasMetaLine = false;
        let parsedMeta = {};
        let firstNonEmptyHandled = false;
        const cards = [];
        const idCounts = Object.create(null);

        const baseSettings = normalizeSettings({}, fallbackSettings);

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (!line.trim()) continue;

            if (!firstNonEmptyHandled) {
                firstNonEmptyHandled = true;
                if (line.trim().startsWith('#@')) {
                    hasMetaLine = true;
                    parsedMeta = parseMetaLine(line);
                    continue;
                }
            }

            const parts = line.split(delim);
            if (parts.length < 2) continue;

            const col0Trim = parts[0].trim();
            const col1Trim = parts[1].trim();
            if (col0Trim === '문제' && col1Trim === '정답') {
                continue;
            }

            const question = unescapeField(parts[0]);
            const answer = unescapeField(parts[1]);
            if (!question.trim() && !answer.trim()) continue;

            let explanation = '';
            let subject = '';
            let shownCount = 0;
            let correctCount = 0;

            const tail4 = parts.length >= 7 ? parts.slice(-4) : null;
            const isLegacyWithDiff = Boolean(
                tail4 &&
                isNonNegIntOrEmpty(tail4[0]) &&
                isNonNegIntOrEmpty(tail4[1]) &&
                (isPercentToken(tail4[2]) || String(tail4[2] || '').trim() === '') &&
                isLegacyDiffToken(tail4[3])
            );

            if (isLegacyWithDiff) {
                if (parts.length >= 8 && isPercentToken(tail4[2])) {
                    explanation = unescapeField(parts.slice(2, -5).join(delim));
                    subject = parts[parts.length - 5].trim();
                } else if (parts.length === 7 && isPercentToken(tail4[2])) {
                    explanation = unescapeField(parts[2]);
                    subject = '';
                } else if (parts.length >= 8) {
                    explanation = unescapeField(parts.slice(2, -5).join(delim));
                    subject = parts[parts.length - 5].trim();
                } else {
                    explanation = unescapeField(parts[2]);
                    subject = '';
                }
                shownCount = parseOptionalInt(tail4[0]) || 0;
                correctCount = parseOptionalInt(tail4[1]) || 0;
            } else if (parts.length >= 7 && parts.slice(-3).every(isNumericOrEmptyToken)) {
                // New 7-field format: 문제|정답|해설|과목명|출제횟수|맞춘횟수|목표도달률 (pipe-safe explanation)
                const tail3 = parts.slice(-3);
                explanation = unescapeField(parts.slice(2, -4).join(delim));
                subject = parts[parts.length - 4].trim();
                shownCount = parseOptionalInt(tail3[0]) || 0;
                correctCount = parseOptionalInt(tail3[1]) || 0;
            } else if (parts.length === 4 && !isNumericOrEmptyToken(parts[3])) {
                explanation = unescapeField(parts[2]);
                subject = parts[3].trim();
            } else if (parts.length >= 4 && parts.length <= 6 && parts.slice(3).every(isNumericOrEmptyToken)) {
                const tail = parts.slice(3);
                explanation = unescapeField(parts[2]);
                shownCount = parseOptionalInt(tail[0]) || 0;
                correctCount = parseOptionalInt(tail[1]) || 0;
            } else if (parts.length >= 3) {
                explanation = unescapeField(parts.slice(2).join(delim));
            }

            shownCount = Math.max(shownCount, correctCount);

            const baseId = hashCardId(question, answer);
            const seenCount = (idCounts[baseId] || 0) + 1;
            idCounts[baseId] = seenCount;
            const id = seenCount === 1 ? baseId : `${baseId}_${seenCount}`;

            cards.push({
                id,
                question,
                answer,
                explanation,
                subject,
                shownCount,
                correctCount,
                goalRate: 0,
                lastSeenAt: 0
            });
        }

        const mergedMeta = normalizeSettings(parsedMeta, baseSettings);
        const hasExplicitStage = Object.prototype.hasOwnProperty.call(parsedMeta, 'currentStage');

        cards.forEach((c) => {
            c.goalRate = computeGoalRate(c.correctCount, mergedMeta.targetReps);
        });

        if (cards.length > 0 && !hasExplicitStage) {
            mergedMeta.currentStage = inferMinStage(cards, mergedMeta.targetReps);
        } else {
            mergedMeta.currentStage = clampInt(mergedMeta.currentStage, 1, mergedMeta.targetReps, 1);
        }

        return {
            meta: mergedMeta,
            cards,
            hasMetaLine,
            hasExplicitStage
        };
    }

    function serializeExamData(cards, meta, delimiter) {
        const delim = (delimiter !== undefined && delimiter !== null && String(delimiter).length > 0)
            ? String(delimiter)
            : '|';
        const m = normalizeSettings(meta, DEFAULT_SETTINGS);

        const cleanMetaVal = (v) => String(v || '').replace(/[;\r\n]+/g, ' ').trim();
        const metaParts = [
            `deck=${cleanMetaVal(m.deckName)}`,
            `exam=${cleanMetaVal(m.targetDate)}`,
            `reps=${m.targetReps}`,
            `daily=${m.dailyQuota}`,
            `stage=${m.currentStage}`,
            `cram=${m.cramMode}`
        ];

        const lines = [
            `#@ ${metaParts.join('; ')}`,
            ['문제', '정답', '해설', '과목명', '출제횟수', '맞춘횟수', '목표도달률'].join(delim)
        ];

        (cards || []).forEach((c) => {
            const shown = Math.max(0, parseInt(c.shownCount, 10) || 0);
            const correct = Math.max(0, Math.min(shown, parseInt(c.correctCount, 10) || 0));
            const goalRate = computeGoalRate(correct, m.targetReps);

            const q = escapeField(c.question, delim, true);
            const a = escapeField(c.answer, delim, true);
            // Explanation is pipe-safe on parse because tail 4 columns (subject + 3 stats) are right-anchored
            const exp = escapeField(c.explanation, delim, false);
            const subj = escapeField(c.subject, delim, true).replace(/\\n/g, ' ').trim();

            lines.push([q, a, exp, subj, shown, correct, `${goalRate}%`].join(delim));
        });

        return lines.join('\n');
    }

    // ── 4. Stage, Pace & Final-Days Analytics ──
    function inferMinStage(cards, targetReps) {
        const reps = Math.max(1, parseInt(targetReps, 10) || 10);
        if (!Array.isArray(cards) || cards.length === 0) return 1;
        const threshold = Math.ceil(cards.length * 0.8);
        for (let s = 1; s <= reps; s++) {
            const reached = cards.filter(c => (c.correctCount || 0) >= s).length;
            if (reached < threshold) {
                return s;
            }
        }
        return reps;
    }

    function isFinalDaysActive(settings, now) {
        const s = normalizeSettings(settings, DEFAULT_SETTINGS);
        if (s.cramMode === 'on') return true;
        if (s.cramMode === 'off') return false;
        const daysLeft = computeDaysLeft(s.targetDate, now);
        return daysLeft !== null && daysLeft >= 0 && daysLeft <= 3;
    }

    function getFinalModePool(cards, settings) {
        if (!Array.isArray(cards) || cards.length === 0) return [];
        const s = normalizeSettings(settings, DEFAULT_SETTINGS);
        const minTargetSize = Math.min(cards.length, Math.max(20, Math.ceil(cards.length * 0.3)));

        const weak = cards.filter((c) => {
            const shown = c.shownCount || 0;
            const correct = c.correctCount || 0;
            const acc = shown > 0 ? correct / shown : 0;
            return (shown > 0 && acc < 0.7) || correct < s.currentStage;
        });

        if (weak.length >= minTargetSize) {
            return weak;
        }

        const sorted = cards.slice().sort((a, b) => {
            const accA = computeSmoothedAccuracy(a.shownCount, a.correctCount);
            const accB = computeSmoothedAccuracy(b.shownCount, b.correctCount);
            if (accA !== accB) return accA - accB;
            return (a.correctCount || 0) - (b.correctCount || 0);
        });
        return sorted.slice(0, minTargetSize);
    }

    function computeDeckAnalytics(cards, settings, now) {
        const list = Array.isArray(cards) ? cards : [];
        const s = normalizeSettings(settings, DEFAULT_SETTINGS);
        const totalCards = list.length;
        const targetReps = s.targetReps;
        const dailyQuota = s.dailyQuota;
        const currentStage = clampInt(s.currentStage, 1, targetReps, 1);
        const daysLeft = computeDaysLeft(s.targetDate, now);
        const dDayLabel = formatDDay(daysLeft);
        const isFinalMode = isFinalDaysActive(s, now);

        const stageThresholdCount = totalCards > 0 ? Math.ceil(totalCards * 0.8) : 0;
        let reachedCurrentStageCount = 0;
        let masteredCount = 0;
        let goalRateSum = 0;
        let remainingSlots = 0;
        let totalShown = 0;
        let totalCorrect = 0;

        const levelCounts = new Array(targetReps + 1).fill(0);
        list.forEach((c) => {
            const correct = Math.max(0, c.correctCount || 0);
            const shown = Math.max(correct, c.shownCount || 0);
            const clampedLevel = Math.min(targetReps, correct);
            levelCounts[clampedLevel]++;
            if (correct >= currentStage) reachedCurrentStageCount++;
            if (correct >= targetReps) masteredCount++;
            goalRateSum += computeGoalRate(correct, targetReps);
            remainingSlots += Math.max(0, targetReps - correct);
            totalShown += shown;
            totalCorrect += correct;
        });

        const reachedCurrentStagePct = totalCards > 0
            ? Math.round((reachedCurrentStageCount / totalCards) * 100)
            : 0;
        const overallGoalPct = totalCards > 0 ? Math.round(goalRateSum / totalCards) : 0;
        const recentErrorRate = totalShown >= 5
            ? Math.max(0, Math.min(0.6, 1 - totalCorrect / totalShown))
            : 0;
        const estimatedRemainingDraws = Math.ceil(remainingSlots * (1 + recentErrorRate));
        const recommendedDaily = daysLeft !== null && daysLeft > 0
            ? Math.ceil(estimatedRemainingDraws / daysLeft)
            : estimatedRemainingDraws;
        const daysNeededAtCurrentQ = dailyQuota > 0
            ? Math.ceil(estimatedRemainingDraws / dailyQuota)
            : 0;

        let paceSummary = '';
        let paceStatus = 'neutral'; // 'good' | 'warn' | 'done' | 'neutral'
        if (totalCards === 0) {
            paceSummary = '문제를 입력하거나 iCloud에서 파일을 불러오세요.';
        } else if (remainingSlots === 0) {
            paceSummary = `모든 카드(${totalCards}장)가 목표 ${targetReps}회 정답에 도달했습니다!`;
            paceStatus = 'done';
        } else if (daysLeft === null) {
            paceSummary = `남은 예상 출제 ${estimatedRemainingDraws.toLocaleString()}장 · 현재 설정(${dailyQuota}장/일)이면 약 ${daysNeededAtCurrentQ}일 소요 (목표일을 설정하면 권장량을 계산해 드립니다)`;
        } else if (daysLeft < 0) {
            paceSummary = `목표일이 ${Math.abs(daysLeft)}일 지났습니다 · 남은 예상 출제 ${estimatedRemainingDraws.toLocaleString()}장`;
            paceStatus = 'warn';
        } else if (daysLeft === 0) {
            paceSummary = `오늘이 시험일입니다! 남은 예상 출제 ${estimatedRemainingDraws.toLocaleString()}장 · 시험 직전 모드로 핵심 약점을 점검하세요.`;
            paceStatus = 'warn';
        } else {
            const diffDays = daysLeft - daysNeededAtCurrentQ;
            if (diffDays >= 0) {
                paceSummary = `남은 예상 출제 ${estimatedRemainingDraws.toLocaleString()}장 · 권장 하루 ${recommendedDaily.toLocaleString()}장 · 현재 설정(${dailyQuota}장/일)이면 목표일 ${diffDays === 0 ? '당일' : diffDays + '일 전'} 완료 예상`;
                paceStatus = 'good';
            } else {
                paceSummary = `남은 예상 출제 ${estimatedRemainingDraws.toLocaleString()}장 · 권장 하루 ${recommendedDaily.toLocaleString()}장 · 현재 설정(${dailyQuota}장/일)이면 ${Math.abs(diffDays)}일 부족`;
                paceStatus = 'warn';
            }
        }

        const focusPoolCount = isFinalMode ? getFinalModePool(list, s).length : 0;

        return {
            totalCards,
            targetReps,
            dailyQuota,
            currentStage,
            daysLeft,
            dDayLabel,
            isFinalMode,
            reachedCurrentStageCount,
            reachedCurrentStagePct,
            stageThresholdCount,
            masteredCount,
            overallGoalPct,
            levelDistribution: levelCounts,
            remainingSlots,
            estimatedRemainingDraws,
            recommendedDaily,
            daysNeededAtCurrentQ,
            paceSummary,
            paceStatus,
            focusPoolCount
        };
    }

    // ── 5. Exam Scheduler Engine ──
    function seedTieBreaks(cards, rng) {
        const rand = typeof rng === 'function' ? rng : Math.random;
        const map = {};
        (cards || []).forEach((c) => {
            map[c.id] = rand();
        });
        return map;
    }

    function createSession(cards, settings, now, rng) {
        const s = normalizeSettings(settings, DEFAULT_SETTINGS);
        const session = {
            date: getLocalDateString(now),
            deckSignature: computeDeckSignature(cards),
            stepCounter: 0,
            primaryCompleted: 0,
            retryCompleted: 0,
            todayKnown: 0,
            todayUnknown: 0,
            dailyQuota: s.dailyQuota,
            cramActive: isFinalDaysActive(s, now),
            stageSeenIds: [],
            retryQueue: [],
            lastStepByCard: {},
            tieBreakByCard: seedTieBreaks(cards, rng),
            currentItem: null,
            stageJustAdvancedTo: null,
            extraSessionsCompleted: 0
        };
        session.currentItem = pickNextItem(cards, s, session, rng);
        return session;
    }

    function checkAndAdvanceStage(cards, settings, session, rng) {
        if (!Array.isArray(cards) || cards.length === 0) return false;
        const targetReps = Math.max(1, parseInt(settings.targetReps, 10) || 10);
        if (settings.currentStage >= targetReps) return false;

        const seenSet = new Set(session.stageSeenIds || []);
        const allSeen = cards.every(c => (c.correctCount || 0) >= settings.currentStage || seenSet.has(c.id));
        if (!allSeen) return false;

        const reachedCount = cards.filter(c => (c.correctCount || 0) >= settings.currentStage).length;
        const threshold = Math.ceil(cards.length * 0.8);
        if (reachedCount >= threshold) {
            settings.currentStage += 1;
            session.stageSeenIds = [];
            session.tieBreakByCard = seedTieBreaks(cards, rng);
            session.stageJustAdvancedTo = settings.currentStage;
            return true;
        }
        return false;
    }

    function pickNextItem(cards, settings, session, rng) {
        if (!Array.isArray(cards) || cards.length === 0) return null;
        checkAndAdvanceStage(cards, settings, session, rng);

        const cardMap = new Map();
        cards.forEach(c => cardMap.set(c.id, c));

        // Clean up any retry entries for cards no longer in deck
        session.retryQueue = (session.retryQueue || []).filter(item => cardMap.has(item.cardId));

        // 1. Due retries first (10~14 card spacing satisfied)
        const dueRetries = session.retryQueue
            .filter(item => item.dueStep <= session.stepCounter)
            .sort((a, b) => a.dueStep - b.dueStep);
        if (dueRetries.length > 0) {
            const chosen = dueRetries[0];
            const idx = session.retryQueue.indexOf(chosen);
            if (idx !== -1) session.retryQueue.splice(idx, 1);
            return { cardId: chosen.cardId, isRetry: true };
        }

        // 2. Primary draw if today's quota is not yet reached (retries do NOT count toward dailyQuota)
        if (session.primaryCompleted < session.dailyQuota) {
            const retryingIds = new Set(session.retryQueue.map(item => item.cardId));
            let basePool = [];

            if (session.cramActive) {
                basePool = getFinalModePool(cards, settings).filter(c => !retryingIds.has(c.id));
            } else {
                basePool = cards.filter(c => (c.correctCount || 0) < settings.currentStage && !retryingIds.has(c.id));
                if (basePool.length === 0 && settings.currentStage >= settings.targetReps && session.retryQueue.length === 0) {
                    return null; // 100% mastered
                }
            }

            if (basePool.length > 0) {
                const lastMap = session.lastStepByCard || {};
                const cooledDown = basePool.filter((c) => {
                    const last = lastMap[c.id];
                    return last === undefined || (session.stepCounter - last) > 10;
                });
                const candidates = cooledDown.length > 0 ? cooledDown : basePool;

                const seenSet = new Set(session.stageSeenIds || []);
                const tieMap = session.tieBreakByCard || {};

                candidates.sort((a, b) => {
                    if (session.cramActive) {
                        const la = lastMap[a.id];
                        const lb = lastMap[b.id];
                        const unA = la === undefined ? 0 : 1;
                        const unB = lb === undefined ? 0 : 1;
                        if (unA !== unB) return unA - unB;
                        if (la !== undefined && lb !== undefined && la !== lb) return la - lb;
                        const accDelta = computeSmoothedAccuracy(a.shownCount, a.correctCount) - computeSmoothedAccuracy(b.shownCount, b.correctCount);
                        if (accDelta !== 0) return accDelta;
                        const corrDelta = (a.correctCount || 0) - (b.correctCount || 0);
                        if (corrDelta !== 0) return corrDelta;
                        return (tieMap[a.id] || 0) - (tieMap[b.id] || 0);
                    } else {
                        // Normal exam mode: unseen in current stage first, then lagging cards first, then lower accuracy
                        const sA = seenSet.has(a.id) ? 1 : 0;
                        const sB = seenSet.has(b.id) ? 1 : 0;
                        if (sA !== sB) return sA - sB;
                        const corrDelta = (a.correctCount || 0) - (b.correctCount || 0);
                        if (corrDelta !== 0) return corrDelta;
                        const accDelta = computeSmoothedAccuracy(a.shownCount, a.correctCount) - computeSmoothedAccuracy(b.shownCount, b.correctCount);
                        if (accDelta !== 0) return accDelta;
                        const seenAtDelta = (a.lastSeenAt || 0) - (b.lastSeenAt || 0);
                        if (seenAtDelta !== 0) return seenAtDelta;
                        return (tieMap[a.id] || 0) - (tieMap[b.id] || 0);
                    }
                });

                return { cardId: candidates[0].id, isRetry: false };
            }
        }

        // 3. Quota met or all remaining cards are in retry queue: drain remaining retries
        if (session.retryQueue.length > 0) {
            session.retryQueue.sort((a, b) => a.dueStep - b.dueStep);
            const nextRetry = session.retryQueue.shift();
            return { cardId: nextRetry.cardId, isRetry: true };
        }

        return null;
    }

    function gradeCurrentItem(cards, settings, session, result, rng) {
        if (!session || !session.currentItem) {
            return { undoSnapshot: null, nextItem: null, stageAdvancedTo: null };
        }
        const item = session.currentItem;
        const card = cards.find(c => c.id === item.cardId);
        if (!card) {
            session.currentItem = pickNextItem(cards, settings, session, rng);
            return { undoSnapshot: null, nextItem: session.currentItem, stageAdvancedTo: null };
        }

        const rand = typeof rng === 'function' ? rng : Math.random;

        // Exact snapshot for 1-click Undo
        const undoSnapshot = {
            cardId: card.id,
            cardStats: {
                shownCount: card.shownCount,
                correctCount: card.correctCount,
                goalRate: card.goalRate,
                lastSeenAt: card.lastSeenAt
            },
            currentStage: settings.currentStage,
            session: JSON.parse(JSON.stringify(session))
        };

        session.stageJustAdvancedTo = null;

        card.shownCount = (card.shownCount || 0) + 1;
        card.lastSeenAt = Date.now();
        session.lastStepByCard[card.id] = session.stepCounter;

        if (!session.stageSeenIds.includes(card.id)) {
            session.stageSeenIds.push(card.id);
        }

        if (item.isRetry) {
            session.retryCompleted += 1;
        } else {
            session.primaryCompleted += 1;
        }

        session.stepCounter += 1;

        if (result === 'known') {
            card.correctCount = (card.correctCount || 0) + 1; // retry correct counts too (Decision #3)
            session.todayKnown += 1;
        } else {
            session.todayUnknown += 1;
            const gap = 10 + Math.floor(rand() * 5); // 10..14 cards in between
            const alreadyQueued = session.retryQueue.some(r => r.cardId === card.id);
            if (!alreadyQueued) {
                session.retryQueue.push({
                    cardId: card.id,
                    dueStep: session.stepCounter + gap
                });
            }
        }

        card.goalRate = computeGoalRate(card.correctCount, settings.targetReps);

        const advanced = checkAndAdvanceStage(cards, settings, session, rand);
        const stageAdvTo = advanced ? settings.currentStage : null;
        session.currentItem = pickNextItem(cards, settings, session, rand);

        return {
            undoSnapshot,
            nextItem: session.currentItem,
            stageAdvancedTo: stageAdvTo || session.stageJustAdvancedTo || null
        };
    }

    function applyUndoSnapshot(cards, settings, snapshot) {
        if (!snapshot) return null;
        const card = cards.find(c => c.id === snapshot.cardId);
        if (card && snapshot.cardStats) {
            card.shownCount = snapshot.cardStats.shownCount;
            card.correctCount = snapshot.cardStats.correctCount;
            card.goalRate = snapshot.cardStats.goalRate;
            card.lastSeenAt = snapshot.cardStats.lastSeenAt;
        }
        settings.currentStage = snapshot.currentStage;
        return JSON.parse(JSON.stringify(snapshot.session));
    }

    // ── 6. MCQ Detection & Rendering Helpers ──
    function markerToIndex(marker) {
        const clean = String(marker || '').trim();
        if (!clean) return null;

        const circledIdx = CIRCLED_NUMS.indexOf(clean);
        if (circledIdx !== -1) return circledIdx + 1;

        const numMatch = clean.match(/^[(\[]?(\d{1,2})[).\]번]?$/);
        if (numMatch) {
            const n = parseInt(numMatch[1], 10);
            if (n >= 1 && n <= 10) return n;
        }

        const letterMatch = clean.match(/^[(\[]?([A-Ja-j])[).\]]?$/);
        if (letterMatch) {
            return letterMatch[1].toUpperCase().charCodeAt(0) - 64;
        }
        return null;
    }

    function extractAnswerIndices(answerText) {
        const raw = String(answerText || '').trim();
        if (!raw) return new Set();
        const indices = new Set();

        // 1. Circled numbers anywhere in a short answer
        const circledMatches = raw.match(/[①②③④⑤⑥⑦⑧⑨⑩]/g);
        if (circledMatches && raw.length <= 60) {
            circledMatches.forEach((ch) => {
                const idx = CIRCLED_NUMS.indexOf(ch);
                if (idx !== -1) indices.add(idx + 1);
            });
            if (indices.size > 0) return indices;
        }

        // 2. Comma/space-separated numeric or letter choices (e.g. "2", "2번", "2, 4", "B", "A, C")
        const pureListMatch = raw.match(/^\s*(?:[1-9]|10|[A-Ja-j])(?:번|\)|\.)?(?:\s*[,/·및]\s*(?:[1-9]|10|[A-Ja-j])(?:번|\)|\.)?)*\s*$/);
        if (pureListMatch) {
            const tokens = raw.split(/[,/·및\s]+/).filter(Boolean);
            tokens.forEach((tok) => {
                const idx = markerToIndex(tok);
                if (idx !== null) indices.add(idx);
            });
            if (indices.size > 0) return indices;
        }

        // 3. Leading marker with text (e.g. "② TCP", "2) TCP", "B. 블랙박스")
        const leadingMatch = raw.match(/^\s*([①②③④⑤⑥⑦⑧⑨⑩]|[(\[]?(?:10|[1-9])[).\]번]|[(\[]?[A-Ja-j][).\]])(?:\s+|$)/);
        if (leadingMatch) {
            const idx = markerToIndex(leadingMatch[1]);
            if (idx !== null) indices.add(idx);
        }

        return indices;
    }

    function splitInlineCircledOptions(line) {
        const circledRegex = /[①②③④⑤⑥⑦⑧⑨⑩]/g;
        const matches = [];
        let m;
        while ((m = circledRegex.exec(line)) !== null) {
            matches.push({ ch: m[0], pos: m.index });
        }
        if (matches.length < 2) return null;

        const prefix = line.slice(0, matches[0].pos).trim();
        const items = [];
        for (let i = 0; i < matches.length; i++) {
            const start = matches[i].pos + 1;
            const end = i + 1 < matches.length ? matches[i + 1].pos : line.length;
            items.push({
                marker: matches[i].ch,
                text: line.slice(start, end).trim(),
                index: CIRCLED_NUMS.indexOf(matches[i].ch) + 1,
                isCorrect: false
            });
        }
        return { prefix, items };
    }

    function matchOptionLine(line) {
        const circled = line.match(/^\s*([①②③④⑤⑥⑦⑧⑨⑩])\s*(.*)$/);
        if (circled) {
            return { marker: circled[1], text: circled[2].trim(), index: CIRCLED_NUMS.indexOf(circled[1]) + 1 };
        }
        const numbered = line.match(/^\s*([(\[]?(?:10|[1-9])[).\]])\s+(.*)$/);
        if (numbered) {
            return { marker: numbered[1], text: numbered[2].trim(), index: markerToIndex(numbered[1]) };
        }
        const lettered = line.match(/^\s*([(\[]?[A-Ja-j][).\]])\s+(.*)$/);
        if (lettered) {
            return { marker: lettered[1], text: lettered[2].trim(), index: markerToIndex(lettered[1]) };
        }
        return null;
    }

    function parseMcqQuestion(questionText, answerText) {
        const rawQ = String(questionText || '').replace(/\r\n?/g, '\n').replace(/\\n/g, '\n');
        const lines = rawQ.split('\n');

        const stemLines = [];
        const options = [];
        let seenOption = false;

        lines.forEach((line) => {
            if (!line.trim()) {
                if (!seenOption && stemLines.length > 0) stemLines.push('');
                return;
            }

            const inlineCircled = splitInlineCircledOptions(line);
            if (inlineCircled) {
                if (inlineCircled.prefix) stemLines.push(inlineCircled.prefix);
                inlineCircled.items.forEach(opt => options.push(opt));
                seenOption = true;
                return;
            }

            const opt = matchOptionLine(line);
            if (opt && opt.index !== null) {
                options.push({
                    marker: opt.marker,
                    text: opt.text,
                    index: opt.index,
                    isCorrect: false
                });
                seenOption = true;
                return;
            }

            if (seenOption && options.length > 0) {
                options[options.length - 1].text += '\n' + line.trim();
            } else {
                stemLines.push(line);
            }
        });

        if (options.length < 2) {
            return { isMcq: false, stem: rawQ, options: [] };
        }

        const ansIndices = extractAnswerIndices(answerText);
        if (ansIndices.size > 0) {
            options.forEach((opt) => {
                if (ansIndices.has(opt.index)) opt.isCorrect = true;
            });
        } else {
            const normAns = String(answerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
            if (normAns) {
                options.forEach((opt) => {
                    const normOpt = opt.text.replace(/\s+/g, ' ').trim().toLowerCase();
                    if (normOpt === normAns) opt.isCorrect = true;
                });
            }
        }

        return {
            isMcq: true,
            stem: stemLines.join('\n').trim(),
            options
        };
    }

    function escapeHtmlFallback(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function renderExamQuestionHtml(questionText, answerText, highlightCorrect, renderRichFn, renderInlineFn) {
        const rich = typeof renderRichFn === 'function' ? renderRichFn : (s) => escapeHtmlFallback(s).replace(/\n/g, '<br>');
        const inline = typeof renderInlineFn === 'function' ? renderInlineFn : (s) => escapeHtmlFallback(s);
        const parsed = parseMcqQuestion(questionText, answerText);

        if (!parsed.isMcq) {
            return `<div class="exam-question-text">${rich(questionText)}</div>`;
        }

        const stemHtml = parsed.stem
            ? `<div class="exam-mcq-stem">${rich(parsed.stem)}</div>`
            : '';

        const optionsHtml = parsed.options.map((opt) => {
            const isCorrect = Boolean(highlightCorrect && opt.isCorrect);
            const cls = isCorrect ? 'exam-mcq-option is-correct' : 'exam-mcq-option';
            const check = isCorrect
                ? '<span class="exam-mcq-check" aria-label="정답">✔</span>'
                : '';
            return `<li class="${cls}"><span class="exam-mcq-marker">${escapeHtmlFallback(opt.marker)}</span><span class="exam-mcq-body">${inline(opt.text)}</span>${check}</li>`;
        }).join('');

        return `${stemHtml}<ul class="exam-mcq-list">${optionsHtml}</ul>`;
    }

    return {
        DEFAULT_SETTINGS,
        SAMPLE_EXAM_DATA,
        getLocalDateString,
        computeDaysLeft,
        formatDDay,
        hashCardId,
        computeDeckSignature,
        computeGoalRate,
        computeSmoothedAccuracy,
        normalizeSettings,
        parseExamData,
        serializeExamData,
        inferMinStage,
        isFinalDaysActive,
        getFinalModePool,
        computeDeckAnalytics,
        createSession,
        checkAndAdvanceStage,
        pickNextItem,
        gradeCurrentItem,
        applyUndoSnapshot,
        parseMcqQuestion,
        renderExamQuestionHtml
    };
}));
