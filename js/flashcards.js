// State Management
let parsedCards = [];     // Parsed { question, answer } objects from textarea or JSON
let studyList = [];       // Array of card objects for current study pass
let studyChunks = [];     // Array of card chunks when studying n cards at a time
let currentChunkIndex = 0; // Active chunk index in studyChunks
let currentChunkCards = []; // Full cards of the active chunk
let studyOrder = 'sequential'; // 'sequential' or 'random'
let chunkSize = 'all';    // 'all', '5', '7', or '10'
let frontSideMode = '1';  // '1' ("front-1면": 1면=질문, 2면=답변) or '2' ("front-2면": 2면=질문, 1면=답변)
let backDisplayMode = 'both'; // 'both' ("back-1면, 2면" / "back-2면, 1면") or 'only2' ("back-2면" / "back-1면")
let currentDeckName = ''; // Deck title to show in study header
let currentImagesMap = {}; // Global or card-level image map (key -> { name, mimeType, data })
let currentIndex = 0;     // Current card index in studyList
let stats = {
    known: 0,
    unknown: 0
};
let cardStates = [];      // 'unseen', 'known', or 'unknown' for each card in studyList
let isAnimating = false;  // Prevent actions during slide animations

const STORAGE_KEYS = {
    DATA: 'flashcards_pasted_data',
    DELIMITER_TYPE: 'flashcards_delimiter_type',
    CUSTOM_DELIMITER: 'flashcards_custom_delimiter',
    DECK_NAME: 'flashcards_deck_name',
    IMAGES_MAP: 'flashcards_images_map',
    FRONT_SIDE_MODE: 'flashcards_front_side_mode',
    BACK_DISPLAY_MODE: 'flashcards_back_display_mode',
    STUDY_MODE: 'flashcards_study_mode',
    EXAM_SETTINGS: 'flashcards_exam_settings',
    EXAM_SESSION: 'flashcards_exam_session',
    EXAM_DECK_META: 'flashcards_exam_deck_meta'
};

// Exam Mode State
let studyMode = 'normal'; // 'normal' or 'exam'
let examCards = [];
let examSettings = {
    deckName: '',
    targetDate: '',
    targetReps: 10,
    dailyQuota: 100,
    currentStage: 1,
    cramMode: 'auto',
    orderMode: 'sequential',
    selectedSubject: '',
    subjectStages: {}
};
let examSession = null;
let examUndoStack = [];
let examStageToastTimer = null;
let examMotivation = null;
let examCheckpointOpenedAt = 0;
let examPendingCheckpointTransition = false;
let examPaceAlternatorTimer = null;
let examPaceDisplayMode = 'pace'; // 'pace' | 'cheer'
let examJustTriggeredCheer = false;
let lastRecommendedQuota = 0;
let wasFlippedBeforeEdit = false;
let editingCardContext = null;
let pendingDeleteCardId = null;
let examSearchDebounceTimer = null;
let examSearchVisibleLimit = 100;

const NORMAL_TEXTAREA_PLACEHOLDER = '여기에 학습할 데이터를 붙여넣으세요. (한 줄에 카드 1개)\n\n예시:\n광합성|식물이 빛에너지를 이용해 양분을 스스로 만드는 과정\n미토콘드리아|세포 호흡을 통해 에너지를 생산하는 세포 소기관\n기회비용|하나를 선택함으로써 포기해야 하는 다른 대안의 최대 가치';
const EXAM_TEXTAREA_PLACEHOLDER = '9필드 형식 데이터를 붙여넣거나 iCloud에서 불러오세요. (기존 7필드나 문제|정답|해설|과목명만 입력해도 됩니다)\n\n예시:\n#@ deck=식물보호기사; exam=2027-03-07; reps=10; daily=100; stage=1; cram=auto; order=sequential\n문제|정답|해설|과목명|출제횟수|맞춘횟수|목표도달률|최근학습일|학습단계\n전송 계층 프로토콜은?\\n① IP\\n② TCP\\n③ HTTP\\n④ ARP|②|TCP/UDP가 전송 계층입니다.|네트워크|0|0|0%||0';

// 1. Initial Setup on Page Load
window.addEventListener('DOMContentLoaded', () => {
    console.log("[Diagnostics] flashcards.js loaded successfully!");

    const delimiterSelect = document.getElementById('delimiterSelect');
    const customDelimiterInput = document.getElementById('customDelimiter');
    const dataInput = document.getElementById('dataInput');
    const btnClearData = document.getElementById('btnClearData');
    const btnLoadHighlights = document.getElementById('btnLoadHighlights');
    const highlightFileInput = document.getElementById('highlightFileInput');
    const btnLoadDeckJson = document.getElementById('btnLoadDeckJson');
    const deckJsonFileInput = document.getElementById('deckJsonFileInput');
    const btnLoadCsv = document.getElementById('btnLoadCsv');
    const csvFileInput = document.getElementById('csvFileInput');
    const btnLoadVocabJson = document.getElementById('btnLoadVocabJson');
    const vocabJsonFileInput = document.getElementById('vocabJsonFileInput');
    const btnGuide = document.getElementById('btnGuide');
    const btnCloseGuide = document.getElementById('btnCloseGuide');
    const guideModal = document.getElementById('guideModal');
    const btnOrderSequential = document.getElementById('btnOrderSequential');
    const btnOrderRandom = document.getElementById('btnOrderRandom');
    const chunkSizeSelect = document.getElementById('chunkSizeSelect');
    const btnFront1 = document.getElementById('btnFront1');
    const btnFront2 = document.getElementById('btnFront2');
    const btnBackBoth = document.getElementById('btnBackBoth');
    const btnBackOnly2 = document.getElementById('btnBackOnly2');

    // Clean up legacy occlusion storage key & always start from initialized (empty) state
    localStorage.removeItem('flashcards_occlusions_map');
    localStorage.removeItem(STORAGE_KEYS.DATA);
    localStorage.removeItem(STORAGE_KEYS.DECK_NAME);
    localStorage.removeItem(STORAGE_KEYS.IMAGES_MAP);
    localStorage.removeItem(STORAGE_KEYS.EXAM_SETTINGS);
    localStorage.removeItem(STORAGE_KEYS.EXAM_SESSION);

    // Restore UI preferences only (never restore card data or session progress)
    const savedDelimiterType = localStorage.getItem(STORAGE_KEYS.DELIMITER_TYPE);
    const savedCustomDelimiter = localStorage.getItem(STORAGE_KEYS.CUSTOM_DELIMITER);
    const savedFrontSideMode = localStorage.getItem(STORAGE_KEYS.FRONT_SIDE_MODE);
    const savedBackDisplayMode = localStorage.getItem(STORAGE_KEYS.BACK_DISPLAY_MODE);
    const savedStudyMode = localStorage.getItem(STORAGE_KEYS.STUDY_MODE);

    examCards = [];
    parsedCards = [];
    currentDeckName = '';
    currentImagesMap = {};
    examSession = null;
    examUndoStack = [];
    if (window.FlashcardsExam) {
        examSettings = window.FlashcardsExam.normalizeSettings({}, window.FlashcardsExam.DEFAULT_SETTINGS);
    }

    if (savedDelimiterType && delimiterSelect) {
        delimiterSelect.value = savedDelimiterType;
    }
    if (savedCustomDelimiter !== null && customDelimiterInput) {
        customDelimiterInput.value = savedCustomDelimiter;
    }
    if (savedFrontSideMode === '2' || savedFrontSideMode === '1') {
        setFrontSideMode(savedFrontSideMode);
    } else {
        updateBackModeButtonLabels();
    }
    if (savedBackDisplayMode === 'only2' || savedBackDisplayMode === 'both') {
        setBackDisplayMode(savedBackDisplayMode);
    }
    if (dataInput) {
        dataInput.value = '';
    }

    updateCustomDelimiterVisibility();
    syncExamSettingInputsFromState();
    setStudyMode(savedStudyMode === 'exam' ? 'exam' : 'normal', true);
    updateStartButtonCount();

    window.addEventListener('beforeunload', (e) => {
        if (
            studyMode === 'exam' &&
            examCards.length > 0 &&
            window.FlashcardsStorage &&
            window.FlashcardsStorage.getStatus().hasUnsavedChanges
        ) {
            e.preventDefault();
            e.returnValue = '';
        }
    });

    // Study Mode Toggle & Exam Setting Listeners
    const btnModeNormal = document.getElementById('btnModeNormal');
    const btnModeExam = document.getElementById('btnModeExam');
    if (btnModeNormal && btnModeExam) {
        btnModeNormal.addEventListener('click', () => setStudyMode('normal'));
        btnModeExam.addEventListener('click', () => setStudyMode('exam'));
    }

    initExamEventListeners();

    // Study Order, Chunk Size, Front Side & Back Display Mode Event Listeners
    if (btnOrderSequential && btnOrderRandom) {
        btnOrderSequential.addEventListener('click', () => setStudyOrder('sequential'));
        btnOrderRandom.addEventListener('click', () => setStudyOrder('random'));
    }

    if (chunkSizeSelect) {
        chunkSizeSelect.value = 'all';
        chunkSize = 'all';
        chunkSizeSelect.addEventListener('change', () => {
            chunkSize = chunkSizeSelect.value || 'all';
        });
    }

    if (btnFront1 && btnFront2) {
        btnFront1.addEventListener('click', () => setFrontSideMode('1'));
        btnFront2.addEventListener('click', () => setFrontSideMode('2'));
    }

    if (btnBackBoth && btnBackOnly2) {
        btnBackBoth.addEventListener('click', () => setBackDisplayMode('both'));
        btnBackOnly2.addEventListener('click', () => setBackDisplayMode('only2'));
    }

    // Delimiter & Textarea Event Listeners
    if (delimiterSelect) {
        delimiterSelect.addEventListener('change', () => {
            localStorage.setItem(STORAGE_KEYS.DELIMITER_TYPE, delimiterSelect.value);
            updateCustomDelimiterVisibility();
            if (delimiterSelect.value === 'custom' && customDelimiterInput) {
                customDelimiterInput.focus();
            }
            parsePastedData();
        });
    }

    if (customDelimiterInput) {
        customDelimiterInput.addEventListener('input', () => {
            localStorage.setItem(STORAGE_KEYS.CUSTOM_DELIMITER, customDelimiterInput.value);
            parsePastedData();
        });
    }

    if (dataInput) {
        dataInput.addEventListener('input', () => {
            safeSaveStorage(STORAGE_KEYS.DATA, dataInput.value);
            parsePastedData();
        });

        // Allow inserting Tab character in textarea when Tab delimiter is selected
        dataInput.addEventListener('keydown', (e) => {
            if (e.key === 'Tab' && delimiterSelect && delimiterSelect.value === 'tab') {
                e.preventDefault();
                const start = dataInput.selectionStart;
                const end = dataInput.selectionEnd;
                dataInput.value = dataInput.value.substring(0, start) + '\t' + dataInput.value.substring(end);
                dataInput.selectionStart = dataInput.selectionEnd = start + 1;
                safeSaveStorage(STORAGE_KEYS.DATA, dataInput.value);
                parsePastedData();
            }
        });
    }

    if (btnLoadHighlights && highlightFileInput) {
        btnLoadHighlights.addEventListener('click', () => {
            highlightFileInput.value = '';
            highlightFileInput.click();
        });

        highlightFileInput.addEventListener('change', handleHighlightJsonFile);
    }

    if (btnLoadDeckJson && deckJsonFileInput) {
        btnLoadDeckJson.addEventListener('click', () => {
            deckJsonFileInput.value = '';
            deckJsonFileInput.click();
        });

        deckJsonFileInput.addEventListener('change', handleDeckJsonFile);
    }

    if (btnLoadCsv && csvFileInput) {
        btnLoadCsv.addEventListener('click', () => {
            csvFileInput.value = '';
            csvFileInput.click();
        });

        csvFileInput.addEventListener('change', handleCsvFile);
    }

    if (btnLoadVocabJson && vocabJsonFileInput) {
        btnLoadVocabJson.addEventListener('click', () => {
            vocabJsonFileInput.value = '';
            vocabJsonFileInput.click();
        });

        vocabJsonFileInput.addEventListener('change', handleVocabJsonFile);
    }

    if (btnGuide && guideModal) {
        btnGuide.addEventListener('click', () => {
            if (typeof guideModal.showModal === 'function') {
                guideModal.showModal();
            } else {
                guideModal.setAttribute('open', '');
            }
        });
    }

    if (btnCloseGuide && guideModal) {
        btnCloseGuide.addEventListener('click', () => {
            if (typeof guideModal.close === 'function') {
                guideModal.close();
            } else {
                guideModal.removeAttribute('open');
            }
        });
    }

    // Fallback for browsers without <dialog closedby="any"> support
    if (guideModal && typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
        guideModal.addEventListener('click', (event) => {
            if (event.target !== guideModal) return;
            const rect = guideModal.getBoundingClientRect();
            const isDialogContent = (
                rect.top <= event.clientY &&
                event.clientY <= rect.top + rect.height &&
                rect.left <= event.clientX &&
                event.clientX <= rect.left + rect.width
            );
            if (!isDialogContent) {
                guideModal.close();
            }
        });
    }

    if (btnClearData) {
        btnClearData.addEventListener('click', () => {
            if (dataInput) {
                dataInput.value = '';
                currentDeckName = '';
                currentImagesMap = {};
                if (studyMode === 'normal') {
                    parsedCards = [];
                }
                localStorage.removeItem(STORAGE_KEYS.DATA);
                localStorage.removeItem(STORAGE_KEYS.DECK_NAME);
                localStorage.removeItem(STORAGE_KEYS.IMAGES_MAP);
                parsePastedData();
                dataInput.focus();
            }
        });
    }

    // Event Listeners for study controls
    document.getElementById('btnStartStudy').addEventListener('click', startStudy);
    const btnStartExamStudy = document.getElementById('btnStartExamStudy');
    if (btnStartExamStudy) {
        btnStartExamStudy.addEventListener('click', startStudy);
    }
    document.getElementById('btnBackToList').addEventListener('click', backToList);
    document.getElementById('btnPrev').addEventListener('click', prevCard);
    document.getElementById('btnNext').addEventListener('click', nextCard);
    document.getElementById('btnFlip').addEventListener('click', flipCard);
    document.getElementById('btnUnknown').addEventListener('click', () => markCard('unknown'));
    document.getElementById('btnKnown').addEventListener('click', () => markCard('known'));
    const btnUndoExam = document.getElementById('btnUndoExam');
    if (btnUndoExam) {
        btnUndoExam.addEventListener('click', undoExamGrade);
    }
    const btnEditCard = document.getElementById('btnEditCard');
    if (btnEditCard) {
        btnEditCard.addEventListener('click', openEditCardModal);
    }
    const btnSearchExamCards = document.getElementById('btnSearchExamCards');
    if (btnSearchExamCards) {
        btnSearchExamCards.addEventListener('click', openSearchCardsModal);
    }
    const btnSearchExamInStudy = document.getElementById('btnSearchExamInStudy');
    if (btnSearchExamInStudy) {
        btnSearchExamInStudy.addEventListener('click', openSearchCardsModal);
    }
    const btnSaveExamInStudy = document.getElementById('btnSaveExamInStudy');
    if (btnSaveExamInStudy) {
        btnSaveExamInStudy.addEventListener('click', handleSaveExamFile);
    }
    initEditCardModalListeners();
    initSearchCardsModalListeners();
    initExamCheckpointListeners();
    
    const btnNextChunk = document.getElementById('btnNextChunk');
    if (btnNextChunk) {
        btnNextChunk.addEventListener('click', startNextChunk);
    }
    document.getElementById('btnRestart').addEventListener('click', restartStudy);
    document.getElementById('btnStudyFailed').addEventListener('click', studyFailedOnly);
    document.getElementById('btnBackFromStats').addEventListener('click', backToList);

    // Click on flashcard to flip
    document.getElementById('flashcard').addEventListener('click', flipCard);

    // Keyboard Shortcuts
    document.addEventListener('keydown', handleKeyboardShortcuts);
});

function safeSaveStorage(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch (e) {
        console.warn('localStorage quota exceeded or unavailable for key:', key);
    }
}

// 2. Delimiter & Data Parsing Helpers
function updateCustomDelimiterVisibility() {
    const delimiterSelect = document.getElementById('delimiterSelect');
    const customDelimiterInput = document.getElementById('customDelimiter');
    if (!delimiterSelect || !customDelimiterInput) return;

    if (delimiterSelect.value === 'custom') {
        customDelimiterInput.style.display = 'inline-block';
    } else {
        customDelimiterInput.style.display = 'none';
    }
}

function getActiveDelimiter() {
    const delimiterSelect = document.getElementById('delimiterSelect');
    const customDelimiterInput = document.getElementById('customDelimiter');
    if (!delimiterSelect) return '|';

    const type = delimiterSelect.value;
    if (type === 'tab') return '\t';
    if (type === 'custom') return customDelimiterInput ? customDelimiterInput.value : '';
    return type; // '|' or ';'
}

// Lenient JSON parser that automatically repairs unescaped double quotes inside string values,
// raw newlines/tabs inside strings, invalid backslash escapes, and trailing commas.
const KNOWN_JSON_KEYS = new Set([
    'text', 'targetSentence', 'targetMeaning', 'syntaxBreakdown', 'sentenceTranslation',
    'front', 'font', 'back', 'question', 'answer', 'id', 'color', 'note', 'pIdx',
    'cfiRange', 'createdAt', 'updatedAt', 'chapter', 'bookTitle', 'deckName',
    'images', 'name', 'mimeType', 'data', 'cards', 'highlights', 'words', 'vocab',
    'vocabulary', 'items', 'book', 'title', 'author'
]);

function skipJsonWhitespace(str, idx) {
    while (idx < str.length && /\s/.test(str[idx])) idx++;
    return idx;
}

function isValidJsonValueStart(str, idx) {
    if (idx >= str.length) return false;
    const ch = str[idx];
    if (ch === '"' || ch === '{' || ch === '[' || ch === '-' || (ch >= '0' && ch <= '9')) return true;
    if (str.startsWith('true', idx) || str.startsWith('false', idx) || str.startsWith('null', idx)) return true;
    return false;
}

function matchNextObjectKey(str, quoteStartIdx) {
    if (str[quoteStartIdx] !== '"') return null;
    let i = quoteStartIdx + 1;
    let key = '';
    while (i < str.length) {
        const ch = str[i];
        if (ch === '\\') {
            key += str.slice(i, i + 2);
            i += 2;
            continue;
        }
        if (ch === '"') {
            const colonIdx = skipJsonWhitespace(str, i + 1);
            if (str[colonIdx] === ':') {
                const valIdx = skipJsonWhitespace(str, colonIdx + 1);
                if (isValidJsonValueStart(str, valIdx)) {
                    return { key, keyEnd: i, colonIdx, valIdx };
                }
            }
            return null;
        }
        if (ch === '\n' || ch === '\r') return null;
        key += ch;
        i++;
    }
    return null;
}

function isClosingValueQuote(str, quoteIdx, stack) {
    const j = skipJsonWhitespace(str, quoteIdx + 1);
    if (j >= str.length) return true;

    const nextCh = str[j];
    const container = stack[stack.length - 1];

    if (nextCh !== ',' && nextCh !== '}' && nextCh !== ']') {
        return false;
    }

    if (nextCh === '}') {
        if (container !== '{') return false;
        const k = skipJsonWhitespace(str, j + 1);
        if (k >= str.length) return true;
        const afterBrace = str[k];
        if (afterBrace === ']' || afterBrace === '}') return true;
        if (afterBrace === ',') {
            const m = skipJsonWhitespace(str, k + 1);
            if (m >= str.length || str[m] === '{' || str[m] === ']' || str[m] === '"') return true;
        }
        return false;
    }

    if (nextCh === ']') {
        if (container !== '[') return false;
        const k = skipJsonWhitespace(str, j + 1);
        if (k >= str.length) return true;
        const afterBracket = str[k];
        return afterBracket === ',' || afterBracket === ']' || afterBracket === '}';
    }

    if (nextCh === ',') {
        const k = skipJsonWhitespace(str, j + 1);
        if (k >= str.length) return true;

        if (container === '{') {
            if (str[k] === '}') return true; // trailing comma before '}'
            const keyMatch = matchNextObjectKey(str, k);
            if (!keyMatch) return false;
            const between = str.slice(quoteIdx + 1, k);
            const hasNewline = /[\r\n]/.test(between);
            if (hasNewline) return true;
            return KNOWN_JSON_KEYS.has(keyMatch.key);
        } else if (container === '[') {
            if (str[k] === ']') return true; // trailing comma before ']'
            return isValidJsonValueStart(str, k);
        }
    }

    return false;
}

function repairMalformedJson(input) {
    let out = '';
    const stack = [];
    let inString = false;
    let stringRole = null;
    let expecting = null;

    for (let i = 0; i < input.length; i++) {
        const ch = input[i];

        if (!inString) {
            if (ch === '{') {
                stack.push('{');
                expecting = 'key_or_end';
                out += ch;
            } else if (ch === '[') {
                stack.push('[');
                expecting = 'value_or_end';
                out += ch;
            } else if (ch === '}' || ch === ']') {
                stack.pop();
                expecting = 'comma_or_end';
                out += ch;
            } else if (ch === ':') {
                expecting = 'value';
                out += ch;
            } else if (ch === ',') {
                const nextIdx = skipJsonWhitespace(input, i + 1);
                if (nextIdx < input.length && (input[nextIdx] === '}' || input[nextIdx] === ']')) {
                    // Omit trailing comma before closing brace/bracket
                    continue;
                }
                const top = stack[stack.length - 1];
                expecting = top === '{' ? 'key_or_end' : 'value_or_end';
                out += ch;
            } else if (ch === '"') {
                inString = true;
                const top = stack[stack.length - 1];
                stringRole = (top === '{' && expecting === 'key_or_end') ? 'key' : 'value';
                out += '"';
            } else {
                out += ch;
            }
        } else {
            if (ch === '\\') {
                const nextCh = input[i + 1];
                if (nextCh === undefined) {
                    out += '\\\\';
                } else if ('"\\/bfnrt'.includes(nextCh)) {
                    out += '\\' + nextCh;
                    i++;
                } else if (nextCh === 'u' && /^[0-9a-fA-F]{4}/.test(input.slice(i + 2, i + 6))) {
                    out += input.slice(i, i + 6);
                    i += 5;
                } else {
                    out += '\\\\';
                }
            } else if (ch === '\n') {
                out += '\\n';
            } else if (ch === '\r') {
                if (input[i + 1] === '\n') i++;
                out += '\\n';
            } else if (ch === '\t') {
                out += '\\t';
            } else if (ch === '"') {
                if (stringRole === 'key') {
                    const colonIdx = skipJsonWhitespace(input, i + 1);
                    if (input[colonIdx] === ':') {
                        inString = false;
                        stringRole = null;
                        expecting = ':';
                        out += '"';
                    } else {
                        out += '\\"';
                    }
                } else {
                    if (isClosingValueQuote(input, i, stack)) {
                        inString = false;
                        stringRole = null;
                        expecting = 'comma_or_end';
                        out += '"';
                    } else {
                        out += '\\"';
                    }
                }
            } else {
                out += ch;
            }
        }
    }

    return out;
}

function parseJsonLenient(rawText) {
    let cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (cleaned.startsWith('```')) {
        cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    }

    try {
        return JSON.parse(cleaned);
    } catch (firstErr) {
        const firstBracket = cleaned.indexOf('[');
        const firstBrace = cleaned.indexOf('{');
        let startIdx = -1;
        let endChar = '';

        if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
            startIdx = firstBracket;
            endChar = ']';
        } else if (firstBrace !== -1) {
            startIdx = firstBrace;
            endChar = '}';
        }

        let candidate = cleaned;
        if (startIdx !== -1) {
            const lastIdx = cleaned.lastIndexOf(endChar);
            if (lastIdx > startIdx) {
                candidate = cleaned.slice(startIdx, lastIdx + 1);
            }
        }

        const repaired = repairMalformedJson(candidate);
        return JSON.parse(repaired);
    }
}

async function handleHighlightJsonFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    try {
        const textContent = await file.text();
        const jsonData = parseJsonLenient(textContent);

        let highlights = null;
        if (Array.isArray(jsonData)) {
            highlights = jsonData;
        } else if (jsonData && Array.isArray(jsonData.highlights)) {
            highlights = jsonData.highlights;
        }

        if (!highlights) {
            alert('형광펜 데이터(highlights)를 찾을 수 없는 JSON 파일입니다.');
            return;
        }

        let delimiter = getActiveDelimiter();
        if (!delimiter) {
            const delimiterSelect = document.getElementById('delimiterSelect');
            if (delimiterSelect) {
                delimiterSelect.value = '|';
                localStorage.setItem(STORAGE_KEYS.DELIMITER_TYPE, '|');
                updateCustomDelimiterVisibility();
            }
            delimiter = '|';
        }

        const safeReplaceDelimiter = (str) => {
            if (!delimiter) return str;
            return str.split(delimiter).join(' ');
        };

        const normalizeField = (val) => String(val || '')
            .replace(/\r\n?/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/^\n+|\s+$/g, '')
            .replace(/\n/g, '\\n');

        const lines = [];
        highlights.forEach((hl) => {
            if (!hl || typeof hl !== 'object') return;

            const rawText = safeReplaceDelimiter(normalizeField(hl.text));
            const rawSentence = safeReplaceDelimiter(normalizeField(hl.targetSentence));
            const rawMeaning = normalizeField(hl.targetMeaning);
            const rawTranslation = normalizeField(hl.sentenceTranslation);

            if (!rawText.trim() && !rawSentence.trim()) return;

            // 1면: text와 targetSentence
            let frontPart = '';
            if (rawText.trim() && rawSentence.trim()) {
                frontPart = `${rawText}\\n${rawSentence}`;
            } else {
                frontPart = rawText.trim() ? rawText : rawSentence;
            }

            // 2면: targetMeaning와 sentenceTranslation
            let backPart = '';
            if (rawMeaning.trim() && rawTranslation.trim()) {
                backPart = `${rawMeaning}\u200B\\n${rawTranslation}`;
            } else if (rawMeaning.trim()) {
                backPart = rawMeaning;
            } else if (rawTranslation.trim()) {
                backPart = `(뜻 미등록)\u200B\\n${rawTranslation}`;
            } else {
                backPart = '(뜻/해석 미등록)';
            }

            lines.push(`${frontPart}${delimiter}${backPart}`);
        });

        if (lines.length === 0) {
            alert('불러올 수 있는 형광펜 항목이 없습니다.');
            return;
        }

        currentDeckName = (jsonData && (jsonData.deckName || jsonData.bookTitle || (jsonData.book && jsonData.book.title))) ? String(jsonData.deckName || jsonData.bookTitle || jsonData.book.title).trim() : '';
        currentImagesMap = {};
        safeSaveStorage(STORAGE_KEYS.DECK_NAME, currentDeckName);
        localStorage.removeItem(STORAGE_KEYS.IMAGES_MAP);

        const dataInput = document.getElementById('dataInput');
        if (dataInput) {
            dataInput.value = lines.join('\n');
            safeSaveStorage(STORAGE_KEYS.DATA, dataInput.value);
            parsePastedData();
        }
    } catch (err) {
        console.error('Failed to parse highlight JSON:', err);
        alert('JSON 파일을 읽는 중 오류가 발생했습니다: ' + err.message);
    }
}

async function handleDeckJsonFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    try {
        const textContent = await file.text();
        const jsonData = parseJsonLenient(textContent);

        let cards = null;
        if (jsonData && Array.isArray(jsonData.cards)) {
            cards = jsonData.cards;
        } else if (Array.isArray(jsonData)) {
            cards = jsonData;
        }

        if (!cards) {
            alert('카드 데이터(cards)를 찾을 수 없는 JSON 파일입니다.');
            return;
        }

        let delimiter = getActiveDelimiter();
        if (!delimiter) {
            const delimiterSelect = document.getElementById('delimiterSelect');
            if (delimiterSelect) {
                delimiterSelect.value = '|';
                localStorage.setItem(STORAGE_KEYS.DELIMITER_TYPE, '|');
                updateCustomDelimiterVisibility();
            }
            delimiter = '|';
        }

        const safeReplaceDelimiter = (str) => {
            if (!delimiter) return str;
            return str.split(delimiter).join(' ');
        };

        const mergedImagesMap = {};
        const lines = [];

        // Support root-level images map if present
        if (jsonData && jsonData.images && typeof jsonData.images === 'object') {
            Object.keys(jsonData.images).forEach((imgKey) => {
                const imgObj = jsonData.images[imgKey];
                if (imgObj && imgObj.data) {
                    mergedImagesMap[imgKey] = imgObj;
                }
            });
        }

        cards.forEach((card, cardIdx) => {
            if (!card || typeof card !== 'object') return;

            let frontStr = String(card.front !== undefined ? card.front : (card.font !== undefined ? card.font : (card.question || ''))).trim();
            let backStr = String(card.back !== undefined ? card.back : (card.answer || '')).trim();

            try {
                frontStr = frontStr.normalize('NFC');
                backStr = backStr.normalize('NFC');
            } catch (e) {}

            // If frontStr is empty but card.images exists, synthesize markdown image reference on front
            if (!frontStr && card.images && typeof card.images === 'object') {
                const firstKey = Object.keys(card.images)[0];
                if (firstKey && card.images[firstKey]) {
                    const imgName = card.images[firstKey].name || firstKey;
                    frontStr = `![${imgName}](${firstKey})`;
                }
            }

            if (!frontStr && !backStr) return;

            // Process card.images if present
            if (card.images && typeof card.images === 'object') {
                Object.keys(card.images).forEach((imgKey) => {
                    const imgObj = card.images[imgKey];
                    if (imgObj && imgObj.data) {
                        // Create a unique key across the deck if needed, or preserve key if unique
                        const uniqueKey = mergedImagesMap[imgKey] && mergedImagesMap[imgKey].data !== imgObj.data
                            ? `card${cardIdx + 1}_${imgKey}`
                            : imgKey;
                        mergedImagesMap[uniqueKey] = imgObj;

                        if (uniqueKey !== imgKey) {
                            // Replace markdown reference ![...](imgKey) with uniqueKey
                            const escapedKey = imgKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                            const imgRegex = new RegExp(`(!\\[[^\\]]*\\]\\(\\s*(?:image:)?)${escapedKey}(\\s*\\))`, 'g');
                            frontStr = frontStr.replace(imgRegex, `$1${uniqueKey}$2`);
                            backStr = backStr.replace(imgRegex, `$1${uniqueKey}$2`);
                        }
                    }
                });
            }

            const serializedFront = safeReplaceDelimiter(frontStr.replace(/\r?\n/g, '\\n'));
            const serializedBack = backStr.replace(/\r?\n/g, '\\n');

            lines.push(`${serializedFront}${delimiter}${serializedBack}`);
        });

        if (lines.length === 0) {
            alert('불러올 수 있는 카드 항목이 없습니다.');
            return;
        }

        let rawDeckName = (jsonData && jsonData.deckName) ? String(jsonData.deckName).trim() : file.name.replace(/\.json$/i, '');
        try {
            rawDeckName = rawDeckName.normalize('NFC');
        } catch (e) {}
        currentDeckName = rawDeckName;
        currentImagesMap = mergedImagesMap;

        safeSaveStorage(STORAGE_KEYS.DECK_NAME, currentDeckName);
        safeSaveStorage(STORAGE_KEYS.IMAGES_MAP, JSON.stringify(currentImagesMap));

        const dataInput = document.getElementById('dataInput');
        if (dataInput) {
            dataInput.value = lines.join('\n');
            safeSaveStorage(STORAGE_KEYS.DATA, dataInput.value);
            parsePastedData();
        }
    } catch (err) {
        console.error('Failed to parse deck JSON:', err);
        alert('JSON 파일을 읽는 중 오류가 발생했습니다: ' + err.message);
    }
}

async function handleCsvFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    try {
        const buffer = await file.arrayBuffer();
        let textContent = '';
        try {
            textContent = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
        } catch (decodeErr) {
            textContent = new TextDecoder('euc-kr').decode(buffer);
        }

        textContent = textContent.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        try {
            textContent = textContent.normalize('NFC');
        } catch (e) {}

        let rawDeckName = file.name.replace(/\.csv$/i, '').trim();
        try {
            rawDeckName = rawDeckName.normalize('NFC');
        } catch (e) {}
        currentDeckName = rawDeckName;
        currentImagesMap = {};

        safeSaveStorage(STORAGE_KEYS.DECK_NAME, currentDeckName);
        localStorage.removeItem(STORAGE_KEYS.IMAGES_MAP);

        const dataInput = document.getElementById('dataInput');
        if (dataInput) {
            dataInput.value = textContent;
            safeSaveStorage(STORAGE_KEYS.DATA, dataInput.value);
            parsePastedData();
        }
    } catch (err) {
        console.error('Failed to read CSV file:', err);
        alert('CSV 파일을 읽는 중 오류가 발생했습니다: ' + err.message);
    }
}

async function handleVocabJsonFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    try {
        const textContent = await file.text();
        const jsonData = parseJsonLenient(textContent);

        let items = null;
        if (Array.isArray(jsonData)) {
            items = jsonData;
        } else if (jsonData && typeof jsonData === 'object') {
            const arrayKey = ['words', 'vocab', 'vocabulary', 'items', 'highlights', 'cards', 'data'].find(
                key => Array.isArray(jsonData[key])
            );
            if (arrayKey) {
                items = jsonData[arrayKey];
            } else if (jsonData.text !== undefined || jsonData.targetSentence !== undefined) {
                items = [jsonData];
            }
        }

        if (!items) {
            alert('영단어 데이터를 찾을 수 없는 JSON 파일입니다.');
            return;
        }

        let delimiter = getActiveDelimiter();
        if (!delimiter) {
            const delimiterSelect = document.getElementById('delimiterSelect');
            if (delimiterSelect) {
                delimiterSelect.value = '|';
                localStorage.setItem(STORAGE_KEYS.DELIMITER_TYPE, '|');
                updateCustomDelimiterVisibility();
            }
            delimiter = '|';
        }

        const safeReplaceDelimiter = (str) => {
            if (!delimiter) return str;
            return str.split(delimiter).join(' ');
        };

        const normalizeField = (val) => String(val || '')
            .replace(/\r\n?/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/^\n+|\s+$/g, '')
            .replace(/\n/g, '\\n');

        const lines = [];
        items.forEach((item) => {
            if (!item || typeof item !== 'object') return;

            const rawText = safeReplaceDelimiter(normalizeField(item.text));
            const rawSentence = safeReplaceDelimiter(normalizeField(item.targetSentence));
            const rawMeaning = normalizeField(item.targetMeaning);
            const rawTranslation = normalizeField(item.sentenceTranslation);

            if (!rawText.trim() && !rawSentence.trim()) return;

            // 1면: text, targetSentence
            let frontPart = '';
            if (rawText.trim() && rawSentence.trim()) {
                frontPart = `${rawText}\\n${rawSentence}`;
            } else {
                frontPart = rawText.trim() ? rawText : rawSentence;
            }

            // 2면: targetMeaning, sentenceTranslation
            let backPart = '';
            if (rawMeaning.trim() && rawTranslation.trim()) {
                backPart = `${rawMeaning}\u200B\\n${rawTranslation}`;
            } else if (rawMeaning.trim()) {
                backPart = rawMeaning;
            } else if (rawTranslation.trim()) {
                backPart = `(뜻 미등록)\u200B\\n${rawTranslation}`;
            } else {
                backPart = '(뜻/해석 미등록)';
            }

            lines.push(`${frontPart}${delimiter}${backPart}`);
        });

        if (lines.length === 0) {
            alert('불러올 수 있는 영단어 항목이 없습니다.');
            return;
        }

        let rawDeckName = (jsonData && (jsonData.deckName || jsonData.bookTitle || (jsonData.book && jsonData.book.title)))
            ? String(jsonData.deckName || jsonData.bookTitle || jsonData.book.title).trim()
            : file.name.replace(/\.json$/i, '').trim();
        try {
            rawDeckName = rawDeckName.normalize('NFC');
        } catch (e) {}
        currentDeckName = rawDeckName;
        currentImagesMap = {};

        safeSaveStorage(STORAGE_KEYS.DECK_NAME, currentDeckName);
        localStorage.removeItem(STORAGE_KEYS.IMAGES_MAP);

        const dataInput = document.getElementById('dataInput');
        if (dataInput) {
            dataInput.value = lines.join('\n');
            safeSaveStorage(STORAGE_KEYS.DATA, dataInput.value);
            parsePastedData();
        }
    } catch (err) {
        console.error('Failed to parse vocab JSON:', err);
        alert('영단어 JSON 파일을 읽는 중 오류가 발생했습니다: ' + err.message);
    }
}

function hasRichContent(text) {
    if (!text) return false;
    return /!\[([^\]]*)\]\(([^)]+)\)|\[\[(.*?)\]\]|<img\b/i.test(text);
}

function parsePastedData() {
    if (studyMode === 'exam') {
        // Exam mode manages cards purely in memory from loaded files (paste area is hidden)
        renderExamDashboard();
        updateStartButtonCount();
        return;
    }

    const dataInput = document.getElementById('dataInput');
    const rawText = dataInput ? dataInput.value : '';
    const delimiter = getActiveDelimiter();

    parsedCards = [];

    if (rawText.trim() && delimiter.length > 0) {
        const lines = rawText.split(/\r?\n/);
        lines.forEach((line) => {
            if (!line.trim()) return;

            const sepIndex = line.indexOf(delimiter);
            if (sepIndex !== -1) {
                const question = line.slice(0, sepIndex).replace(/^[\r\n]+|\s+$/g, '').replace(/\\n/g, '\n');
                const answer = line.slice(sepIndex + delimiter.length).replace(/^[\r\n]+|\s+$/g, '').replace(/\\n/g, '\n');
                if (question.trim() || answer.trim()) {
                    parsedCards.push({
                        question: question,
                        answer: answer
                    });
                }
            }
        });
    }

    updateStartButtonCount();
}

function updateStartButtonCount() {
    const count = studyMode === 'exam' ? examCards.length : parsedCards.length;
    const badge = document.getElementById('parsedCountBadge');
    if (badge) {
        badge.textContent = `${count}개 카드`;
    }

    const btnSearchExamCards = document.getElementById('btnSearchExamCards');
    if (btnSearchExamCards) {
        btnSearchExamCards.disabled = examCards.length === 0;
    }

    const btn = document.getElementById('btnStartStudy');
    const examBtn = document.getElementById('btnStartExamStudy');
    if (studyMode === 'exam' && window.FlashcardsExam) {
        if (examBtn) {
            const resumable = getResumableExamSession();
            const effSubj = window.FlashcardsExam.getEffectiveSubject(examCards, examSettings);
            const subjPrefix = effSubj
                ? `[${effSubj === window.FlashcardsExam.UNCLASSIFIED_SUBJECT ? '미분류' : effSubj}] `
                : '';
            if (count === 0) {
                examBtn.textContent = '학습 시작';
            } else if (resumable && resumable.currentItem) {
                examBtn.textContent = (resumable.primaryCompleted > 0 || resumable.retryCompleted > 0)
                    ? `${subjPrefix}이어서 학습`
                    : `${subjPrefix}학습 시작`;
            } else if (resumable && !resumable.currentItem) {
                examBtn.textContent = `${subjPrefix}추가 학습`;
            } else {
                examBtn.textContent = `${subjPrefix}학습 시작`;
            }
            examBtn.disabled = count === 0;
        }
        if (btn) {
            btn.disabled = count === 0;
        }
    } else if (btn) {
        btn.textContent = `⚡ 학습 시작하기 (${count}개)`;
        btn.disabled = count === 0;
        btn.style.opacity = count === 0 ? '0.5' : '1';
        btn.style.cursor = count === 0 ? 'not-allowed' : 'pointer';
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function highlightTargetInSentence(sentence, target) {
    const rawSentence = String(sentence || '').replace(/\r\n?/g, '\n').replace(/\\n/g, '\n').replace(/\u200B/g, '');
    const rawTarget = String(target || '').replace(/\u200B/g, '').replace(/<[^>]+>/g, '').trim();
    if (!rawTarget) return renderInlineMarkdownAndHtml(rawSentence);

    const escapedRegex = rawTarget
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/['’‘`"]/g, '[\'’‘`"“”]');
    try {
        // Match target outside HTML tags <...>
        const tokenRegex = new RegExp(`(<[^>]+>)|(${escapedRegex})`, 'gi');
        const highlighted = rawSentence.replace(tokenRegex, (match, htmlTag, targetMatch) => {
            if (htmlTag) return htmlTag;
            return `<span class="hl-target">${targetMatch}</span>`;
        });
        return renderInlineMarkdownAndHtml(highlighted);
    } catch (e) {
        return renderInlineMarkdownAndHtml(rawSentence);
    }
}

function splitStructuredFace(faceText) {
    const raw = String(faceText || '').replace(/\r\n?/g, '\n');

    if (raw.includes('\u200B\n')) {
        const parts = raw.split('\u200B\n').map(p => p.replace(/\u200B/g, '').replace(/^[\r\n]+|\s+$/g, ''));
        return {
            header: (parts[0] || '').trim(),
            body: parts.slice(1).join('\n').replace(/^[\r\n]+|\s+$/g, '')
        };
    }

    const clean = raw.replace(/\u200B/g, '');
    const lines = clean.split('\n');

    return {
        header: (lines[0] || '').trim(),
        body: lines.slice(1).join('\n').replace(/^[\r\n]+|\s+$/g, '')
    };
}

// 3. Study Mode Control Flow
function setStudyOrder(order) {
    studyOrder = order === 'random' ? 'random' : 'sequential';
    const btnSeq = document.getElementById('btnOrderSequential');
    const btnRand = document.getElementById('btnOrderRandom');
    if (btnSeq) btnSeq.classList.toggle('active', studyOrder === 'sequential');
    if (btnRand) btnRand.classList.toggle('active', studyOrder === 'random');
}

function setFrontSideMode(side) {
    frontSideMode = side === '2' ? '2' : '1';
    safeSaveStorage(STORAGE_KEYS.FRONT_SIDE_MODE, frontSideMode);
    const btnFront1 = document.getElementById('btnFront1');
    const btnFront2 = document.getElementById('btnFront2');
    if (btnFront1) btnFront1.classList.toggle('active', frontSideMode === '1');
    if (btnFront2) btnFront2.classList.toggle('active', frontSideMode === '2');
    updateBackModeButtonLabels();
}

function updateBackModeButtonLabels() {
    const btnBoth = document.getElementById('btnBackBoth');
    const btnOnly2 = document.getElementById('btnBackOnly2');
    if (frontSideMode === '2') {
        if (btnBoth) btnBoth.textContent = 'back-2면, 1면';
        if (btnOnly2) btnOnly2.textContent = 'back-1면';
    } else {
        if (btnBoth) btnBoth.textContent = 'back-1면, 2면';
        if (btnOnly2) btnOnly2.textContent = 'back-2면';
    }
}

function setBackDisplayMode(mode) {
    backDisplayMode = mode === 'only2' ? 'only2' : 'both';
    safeSaveStorage(STORAGE_KEYS.BACK_DISPLAY_MODE, backDisplayMode);
    const btnBoth = document.getElementById('btnBackBoth');
    const btnOnly2 = document.getElementById('btnBackOnly2');
    if (btnBoth) btnBoth.classList.toggle('active', backDisplayMode === 'both');
    if (btnOnly2) btnOnly2.classList.toggle('active', backDisplayMode === 'only2');
}

function shuffleArray(arr) {
    const copy = arr.map(item => ({ ...item }));
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = copy[i];
        copy[i] = copy[j];
        copy[j] = temp;
    }
    return copy;
}

function isChunkStudyMode() {
    return chunkSize !== 'all' && Number(chunkSize) > 0;
}

function startStudy() {
    if (studyMode === 'exam' && window.FlashcardsExam) {
        if (examCards.length === 0) return;
        startExamStudy(false);
        return;
    }
    parsePastedData();
    if (parsedCards.length === 0) return;

    const chunkSizeSelect = document.getElementById('chunkSizeSelect');
    if (chunkSizeSelect) {
        chunkSize = chunkSizeSelect.value || 'all';
    }

    let orderedDeck = parsedCards.map(card => ({ ...card }));
    if (studyOrder === 'random') {
        orderedDeck = shuffleArray(orderedDeck);
    }

    studyChunks = [];
    if (isChunkStudyMode()) {
        const size = parseInt(chunkSize, 10);
        for (let i = 0; i < orderedDeck.length; i += size) {
            studyChunks.push(orderedDeck.slice(i, i + size));
        }
    } else {
        studyChunks.push(orderedDeck);
    }

    currentChunkIndex = 0;

    // Update deck title in header
    const deckTitleEl = document.getElementById('studyDeckTitle');
    if (deckTitleEl) {
        deckTitleEl.textContent = currentDeckName || '';
        deckTitleEl.style.display = currentDeckName ? 'block' : 'none';
    }

    loadChunk(0);
}

function loadChunk(chunkIdx) {
    if (!studyChunks.length || chunkIdx < 0 || chunkIdx >= studyChunks.length) return;

    currentChunkIndex = chunkIdx;
    currentChunkCards = studyChunks[currentChunkIndex].map(card => ({ ...card }));
    studyList = currentChunkCards.map(card => ({ ...card }));

    // Reset study state for this chunk
    currentIndex = 0;
    stats.known = 0;
    stats.unknown = 0;
    cardStates = new Array(studyList.length).fill('unseen');
    isAnimating = false;

    // Reset slide animation classes if any
    const flashcard = document.getElementById('flashcard');
    if (flashcard) {
        flashcard.classList.remove('animate-slide-out-left', 'animate-slide-out-right', 'animate-slide-in-left', 'animate-slide-in-right');
    }

    // Switch view
    document.getElementById('selectionView').style.display = 'none';
    document.getElementById('studyView').style.display = 'block';
    document.getElementById('statsView').style.display = 'none';
    window.scrollTo(0, 0);

    renderCurrentCard();
}

function startNextChunk() {
    if (!isChunkStudyMode()) return;
    if (currentChunkIndex >= studyChunks.length - 1) return;

    // Enforce mastery gate: all cards in current pass must be marked 'known'
    const allCorrect = cardStates.length > 0 && cardStates.every(state => state === 'known');
    if (!allCorrect) return;

    loadChunk(currentChunkIndex + 1);
}

function backToList() {
    stopExamPaceAlternator();
    const checkpointModal = document.getElementById('examCheckpointModal');
    if (checkpointModal && checkpointModal.open) {
        examPendingCheckpointTransition = false;
        checkpointModal.close();
    }
    document.getElementById('selectionView').style.display = 'block';
    document.getElementById('studyView').style.display = 'none';
    document.getElementById('statsView').style.display = 'none';
    const toast = document.getElementById('examStageToast');
    if (toast) toast.style.display = 'none';
    if (studyMode === 'exam') {
        renderExamDashboard();
        updateStartButtonCount();
    }
}

// 4. Render Current Flashcard
function renderCurrentCard() {
    if (studyMode === 'exam' && window.FlashcardsExam) {
        renderCurrentExamCard();
        return;
    }

    // Ensure normal mode UI state is restored cleanly
    stopExamPaceAlternator();
    const flashcardReset = document.getElementById('flashcard');
    if (flashcardReset) flashcardReset.classList.remove('is-exam-card');
    const examBanner = document.getElementById('examStudyBanner');
    if (examBanner) examBanner.style.display = 'none';
    const examToast = document.getElementById('examStageToast');
    if (examToast) examToast.style.display = 'none';
    const examRoundProgress = document.getElementById('examRoundProgress');
    if (examRoundProgress) examRoundProgress.style.display = 'none';
    const normalProgressBar = document.getElementById('normalProgressBar');
    if (normalProgressBar) normalProgressBar.style.display = '';
    const frontMeta = document.getElementById('examCardFrontMeta');
    if (frontMeta) frontMeta.style.display = 'none';
    const backMeta = document.getElementById('examCardBackMeta');
    if (backMeta) backMeta.style.display = 'none';
    const btnPrevEl = document.getElementById('btnPrev');
    const btnNextEl = document.getElementById('btnNext');
    const btnUndoEl = document.getElementById('btnUndoExam');
    const btnSearchStudyEl = document.getElementById('btnSearchExamInStudy');
    const btnSaveStudyEl = document.getElementById('btnSaveExamInStudy');
    if (btnPrevEl) btnPrevEl.style.display = '';
    if (btnNextEl) btnNextEl.style.display = '';
    if (btnUndoEl) btnUndoEl.style.display = 'none';
    if (btnSearchStudyEl) btnSearchStudyEl.style.display = 'none';
    if (btnSaveStudyEl) btnSaveStudyEl.style.display = 'none';

    if (studyList.length === 0 || currentIndex >= studyList.length) {
        showStats();
        return;
    }

    const t = studyList[currentIndex];
    
    // Update progress text & progress bar
    const progressEl = document.getElementById('progressText');
    if (progressEl) {
        if (isChunkStudyMode() && studyChunks.length > 1) {
            progressEl.textContent = `묶음 ${currentChunkIndex + 1}/${studyChunks.length} · ${currentIndex + 1} / ${studyList.length}`;
        } else {
            progressEl.textContent = `${currentIndex + 1} / ${studyList.length}`;
        }
    }
    const progressPercent = ((currentIndex + 1) / studyList.length) * 100;
    document.getElementById('progressBarFill').style.width = `${progressPercent}%`;

    // Make sure card is face down (unflipped)
    const cardInner = document.getElementById('cardInner');
    cardInner.classList.remove('flipped');
    updateFeedbackControlsVisibility();

    // Populate Front (질문) and Back (답변) according to frontSideMode ('1' or '2')
    const frontTitle = document.getElementById('cardFrontTitle');
    const frontSentence = document.getElementById('cardFrontSentence');
    const backHeader = document.getElementById('cardBackHeader');
    const backTerm = document.getElementById('cardBackTerm');
    const backSentence = document.getElementById('cardBackSentence');
    const meaningDiv = document.getElementById('cardBackMeaning');

    const isReversed = frontSideMode === '2';
    const rawFront = isReversed
        ? String(t.answer || '').replace(/^[\r\n]+|\s+$/g, '')
        : String(t.question || '').replace(/^[\r\n]+|\s+$/g, '');
    const rawBack = isReversed
        ? String(t.question || '').replace(/^[\r\n]+|\s+$/g, '')
        : String(t.answer || '').replace(/^[\r\n]+|\s+$/g, '');
    const questionText = rawFront || '(질문 없음)';
    const answerText = rawBack;

    const qLines = questionText.replace(/\u200B/g, '').split('\n');
    const questionHasRich = hasRichContent(questionText);
    const answerHasRich = hasRichContent(answerText);
    const isImageCard = questionHasRich || answerHasRich;
    const isBackOnly2 = backDisplayMode === 'only2';

    const flashcardEl = document.getElementById('flashcard');
    const studyViewEl = document.getElementById('studyView');
    const cardBackEl = document.querySelector('#cardInner .card-back');
    if (flashcardEl) {
        flashcardEl.classList.toggle('has-image-card', isImageCard);
        flashcardEl.classList.toggle('no-back-answer', !answerText && !isBackOnly2);
    }
    if (studyViewEl) {
        studyViewEl.classList.toggle('study-has-image', isImageCard);
    }
    if (cardBackEl) {
        cardBackEl.classList.toggle('card-back-only-2', isBackOnly2);
        cardBackEl.classList.toggle('card-back-image-only',
            isBackOnly2 ? answerHasRich : (isImageCard && !answerText)
        );
    }

    if (backHeader) {
        backHeader.style.display = isBackOnly2 ? 'none' : 'block';
    }

    if (questionHasRich) {
        const richFrontHtml = renderMarkdownAndMath(questionText);
        frontTitle.innerHTML = richFrontHtml;
        if (frontSentence) {
            frontSentence.style.display = 'none';
            frontSentence.innerHTML = '';
        }

        backTerm.innerHTML = richFrontHtml;
        if (backSentence) {
            backSentence.style.display = 'none';
            backSentence.innerHTML = '';
        }
    } else if (qLines.length > 1) {
        const parsedFront = splitStructuredFace(questionText);
        const mainText = parsedFront.header;
        const mainTitleHtml = renderInlineMarkdownAndHtml(mainText);

        let highlightedSentenceHtml = '';
        if (isReversed) {
            highlightedSentenceHtml = renderMarkdownAndMath(parsedFront.body);
        } else {
            const sentenceText = qLines.slice(1).join('\n').replace(/^[\r\n]+|\s+$/g, '');
            highlightedSentenceHtml = highlightTargetInSentence(sentenceText, mainText);
        }

        // Front (질문 면)
        frontTitle.innerHTML = mainTitleHtml;
        if (frontSentence) {
            frontSentence.style.display = 'block';
            frontSentence.innerHTML = highlightedSentenceHtml;
            renderKaTeXInElement(frontSentence);
        }

        // Back Header (뒷면 상단 질문 면 표시)
        backTerm.innerHTML = mainTitleHtml;
        if (backSentence) {
            backSentence.style.display = 'block';
            backSentence.innerHTML = highlightedSentenceHtml;
            renderKaTeXInElement(backSentence);
        }
    } else {
        const singleTitleHtml = renderInlineMarkdownAndHtml(questionText);
        // Front (질문 면)
        frontTitle.innerHTML = singleTitleHtml;
        if (frontSentence) {
            frontSentence.style.display = 'none';
            frontSentence.innerHTML = '';
        }

        // Back Header (뒷면 상단 질문 면 표시)
        backTerm.innerHTML = singleTitleHtml;
        if (backSentence) {
            backSentence.style.display = 'none';
            backSentence.innerHTML = '';
        }
    }
    renderKaTeXInElement(frontTitle);
    renderKaTeXInElement(backTerm);

    // Populate Answer Side on Back (뒷면 하단 답변 면 표시)
    const aLines = answerText ? answerText.replace(/\u200B/g, '').split('\n') : [];
    const firstLineRich = aLines.length > 0 && hasRichContent(aLines[0]);

    if (!answerText) {
        if (backHeader) backHeader.style.borderBottom = 'none';
        if (isBackOnly2) {
            meaningDiv.style.display = '';
            meaningDiv.innerHTML = renderMarkdownAndMath('');
        } else {
            meaningDiv.style.display = 'none';
            meaningDiv.innerHTML = '';
        }
    } else {
        if (backHeader) backHeader.style.borderBottom = isBackOnly2 ? 'none' : '';
        meaningDiv.style.display = '';
        if (aLines.length > 1 && !firstLineRich) {
            const parsedBack = splitStructuredFace(answerText);
            const meaningHeader = parsedBack.header;
            const meaningHeaderHtml = renderInlineMarkdownAndHtml(meaningHeader);
            const translationBody = parsedBack.body;
            const bodyHtml = isReversed && !hasRichContent(translationBody)
                ? highlightTargetInSentence(translationBody, meaningHeader)
                : renderMarkdownAndMath(translationBody);
            meaningDiv.innerHTML = `
                <div class="card-back-target-meaning">${meaningHeaderHtml}</div>
                <div class="card-back-translation-body">${bodyHtml}</div>
            `;
        } else {
            meaningDiv.innerHTML = renderMarkdownAndMath(answerText);
        }
        renderKaTeXInElement(meaningDiv);
    }

    // Disable/Enable Nav buttons
    document.getElementById('btnPrev').disabled = currentIndex === 0;
    document.getElementById('btnNext').disabled = currentIndex === studyList.length - 1;
}

// Card Transition slide helper
function transitionCard(direction, callback) {
    if (isAnimating) return;
    isAnimating = true;

    const flashcard = document.getElementById('flashcard');
    const cardInner = document.getElementById('cardInner');
    
    if (!flashcard) {
        callback();
        isAnimating = false;
        return;
    }

    // Temporarily disable 3D flip transition to prevent spinning when changing cards
    if (cardInner) {
        cardInner.style.transition = 'none';
    }

    // Remove any leftover animation classes
    flashcard.classList.remove('animate-slide-out-left', 'animate-slide-out-right', 'animate-slide-in-left', 'animate-slide-in-right');

    // Apply slide-out animation class
    const outClass = direction === 'next' ? 'animate-slide-out-left' : 'animate-slide-out-right';
    flashcard.classList.add(outClass);

    // Wait for the slide-out animation (220ms matches CSS duration)
    setTimeout(() => {
        // Update content (this also calls renderCurrentCard which removes 'flipped' class instantly)
        callback();

        // Swap outClass to inClass
        flashcard.classList.remove(outClass);
        const inClass = direction === 'next' ? 'animate-slide-in-right' : 'animate-slide-in-left';
        flashcard.classList.add(inClass);

        // Wait for slide-in animation to complete
        setTimeout(() => {
            flashcard.classList.remove(inClass);
            // Restore the 3D flip transition after slide animation is fully complete
            if (cardInner) {
                cardInner.style.transition = '';
            }
            isAnimating = false;
        }, 220);
    }, 220);
}

function isCardFlipped() {
    const cardInner = document.getElementById('cardInner');
    return Boolean(cardInner && cardInner.classList.contains('flipped'));
}

function updateFeedbackControlsVisibility() {
    const controls = document.getElementById('studyFeedbackControls');
    if (controls) {
        controls.style.display = isCardFlipped() ? 'flex' : 'none';
    }
}

// Flip Card Action
function flipCard() {
    if (isAnimating) return;
    const cardInner = document.getElementById('cardInner');
    if (cardInner) {
        cardInner.classList.toggle('flipped');
        updateFeedbackControlsVisibility();
    }
}

// Next / Prev Card Navigation
function nextCard() {
    if (isAnimating) return;
    if (studyMode === 'exam') return;
    if (currentIndex < studyList.length - 1) {
        transitionCard('next', () => {
            currentIndex++;
            renderCurrentCard();
        });
    } else {
        // Show result stats if they click next on the last card
        showStats();
    }
}

function prevCard() {
    if (isAnimating) return;
    if (studyMode === 'exam') return;
    if (currentIndex > 0) {
        transitionCard('prev', () => {
            currentIndex--;
            renderCurrentCard();
        });
    }
}

// Mark card as Known/Unknown (only allowed when flipped to the back face)
function markCard(state) {
    if (isAnimating) return;
    if (!isCardFlipped()) return;
    if (studyMode === 'exam' && window.FlashcardsExam) {
        markExamCard(state);
        return;
    }
    const prevState = cardStates[currentIndex];
    
    // Update stats count
    if (prevState === 'seen' || prevState === 'unseen') {
        stats[state]++;
    } else if (prevState !== state) {
        // Switch state
        stats[state]++;
        stats[prevState === 'known' ? 'known' : 'unknown']--;
    }
    
    cardStates[currentIndex] = state;

    if (currentIndex < studyList.length - 1) {
        transitionCard('next', () => {
            currentIndex++;
            renderCurrentCard();
        });
    } else {
        showStats();
    }
}

// 6. Show Study Statistics Summary
function showStats() {
    if (studyMode === 'exam' && window.FlashcardsExam) {
        showExamStats();
        return;
    }

    const examExtras = document.getElementById('examStatsExtras');
    if (examExtras) examExtras.style.display = 'none';
    const btnSaveExamStats = document.getElementById('btnSaveExamFromStats');
    if (btnSaveExamStats) btnSaveExamStats.style.display = 'none';
    const examExtraControls = document.getElementById('examExtraControls');
    if (examExtraControls) examExtraControls.style.display = 'none';
    const btnBackFromStats = document.getElementById('btnBackFromStats');
    if (btnBackFromStats) btnBackFromStats.textContent = '데이터 입력으로 돌아가기';
    const btnRestartNormal = document.getElementById('btnRestart');
    if (btnRestartNormal) btnRestartNormal.style.display = '';

    document.getElementById('selectionView').style.display = 'none';
    document.getElementById('studyView').style.display = 'none';
    document.getElementById('statsView').style.display = 'block';

    const total = studyList.length;
    let knownCount = 0;
    let unknownCount = 0;
    cardStates.forEach(state => {
        if (state === 'known') knownCount++;
        else unknownCount++; // unseen & unknown counted together
    });

    document.getElementById('statTotal').textContent = total;
    document.getElementById('statKnown').textContent = knownCount;
    document.getElementById('statUnknown').textContent = unknownCount;

    const statsTitle = document.getElementById('statsTitle');
    const statsSubtitle = document.getElementById('statsSubtitle');
    const btnNextChunk = document.getElementById('btnNextChunk');
    const btnRestart = document.getElementById('btnRestart');
    const btnFailed = document.getElementById('btnStudyFailed');

    const chunkMode = isChunkStudyMode();
    const hasNextChunk = chunkMode && currentChunkIndex < studyChunks.length - 1;
    const allCorrect = total > 0 && unknownCount === 0;

    if (chunkMode) {
        if (allCorrect) {
            if (hasNextChunk) {
                const nextCount = studyChunks[currentChunkIndex + 1].length;
                if (statsTitle) {
                    statsTitle.textContent = `🎉 ${currentChunkIndex + 1} / ${studyChunks.length} 묶음 학습 완료!`;
                }
                if (statsSubtitle) {
                    statsSubtitle.textContent = `현재 묶음을 모두 맞췄습니다! 다음 ${nextCount}개 학습으로 넘어갈 수 있습니다.`;
                    statsSubtitle.className = 'stats-subtitle is-success';
                }
                if (btnNextChunk) {
                    btnNextChunk.style.display = 'inline-flex';
                    btnNextChunk.disabled = false;
                    btnNextChunk.textContent = `➡️ 다음 ${nextCount}개 학습하기 (${currentChunkIndex + 2}/${studyChunks.length})`;
                }
                if (btnRestart) {
                    btnRestart.className = 'btn btn-secondary';
                    btnRestart.textContent = '🔄 현재 묶음 다시 학습';
                }
            } else {
                if (statsTitle) {
                    statsTitle.textContent = '🎉 모든 학습을 완료했습니다!';
                }
                if (statsSubtitle) {
                    statsSubtitle.textContent = studyChunks.length > 1
                        ? `전체 ${studyChunks.length}개 묶음(${parsedCards.length}개 카드)을 모두 마스터했습니다!`
                        : '모든 카드를 완벽하게 맞췄습니다!';
                    statsSubtitle.className = 'stats-subtitle is-success';
                }
                if (btnNextChunk) {
                    btnNextChunk.style.display = 'none';
                }
                if (btnRestart) {
                    btnRestart.className = 'btn btn-primary';
                    btnRestart.textContent = '🔄 처음부터 다시 학습하기';
                }
            }
        } else {
            if (statsTitle) {
                statsTitle.textContent = studyChunks.length > 1
                    ? `📝 ${currentChunkIndex + 1} / ${studyChunks.length} 묶음 학습 결과`
                    : '📝 학습 결과';
            }
            if (statsSubtitle) {
                statsSubtitle.textContent = hasNextChunk
                    ? `⚠️ 현재 묶음의 카드를 모두 맞춰야 다음 학습으로 넘어갈 수 있습니다.`
                    : `⚠️ 현재 묶음의 카드를 모두 맞춰야 학습을 완료할 수 있습니다.`;
                statsSubtitle.className = 'stats-subtitle is-warning';
            }
            if (btnNextChunk) {
                if (hasNextChunk) {
                    const nextCount = studyChunks[currentChunkIndex + 1].length;
                    btnNextChunk.style.display = 'inline-flex';
                    btnNextChunk.disabled = true;
                    btnNextChunk.textContent = `🔒 다음 ${nextCount}개 학습하기 (모두 맞춤 필요)`;
                } else {
                    btnNextChunk.style.display = 'none';
                }
            }
            if (btnRestart) {
                btnRestart.className = 'btn btn-primary';
                btnRestart.textContent = '🔄 현재 묶음 다시 학습';
            }
        }
    } else {
        if (statsTitle) {
            statsTitle.textContent = '🎉 학습을 완료했습니다!';
        }
        if (statsSubtitle) {
            statsSubtitle.textContent = '학습 통계를 보여줍니다.';
            statsSubtitle.className = 'stats-subtitle';
        }
        if (btnNextChunk) {
            btnNextChunk.style.display = 'none';
        }
        if (btnRestart) {
            btnRestart.className = 'btn btn-primary';
            btnRestart.textContent = '🔄 다시 학습하기';
        }
    }

    // Show button to study only failed/unknown items if they exist
    if (btnFailed) {
        if (unknownCount > 0) {
            btnFailed.style.display = 'inline-flex';
            btnFailed.textContent = `❌ 틀린 ${unknownCount}개만 다시 학습`;
        } else {
            btnFailed.style.display = 'none';
        }
    }
}

// Stats actions: Restart
function restartStudy() {
    if (isChunkStudyMode()) {
        const allCorrect = cardStates.length > 0 && cardStates.every(state => state === 'known');
        const isLastChunk = currentChunkIndex >= studyChunks.length - 1;
        // If all chunks are completely finished, restart from the very first chunk
        if (allCorrect && isLastChunk) {
            startStudy();
            return;
        }
        // Otherwise, restart the current chunk with all n cards of this chunk
        loadChunk(currentChunkIndex);
        return;
    }

    // Non-chunk ('all') mode: restore full currentChunkCards (and re-shuffle if random)
    if (currentChunkCards.length > 0) {
        studyList = studyOrder === 'random'
            ? shuffleArray(currentChunkCards)
            : currentChunkCards.map(card => ({ ...card }));
    }

    currentIndex = 0;
    stats.known = 0;
    stats.unknown = 0;
    cardStates = new Array(studyList.length).fill('unseen');
    isAnimating = false;
    
    const flashcard = document.getElementById('flashcard');
    if (flashcard) {
        flashcard.classList.remove('animate-slide-out-left', 'animate-slide-out-right', 'animate-slide-in-left', 'animate-slide-in-right');
    }

    document.getElementById('statsView').style.display = 'none';
    document.getElementById('studyView').style.display = 'block';
    
    renderCurrentCard();
}

// Study failed only
function studyFailedOnly() {
    const failedList = [];
    studyList.forEach((t, idx) => {
        if (cardStates[idx] !== 'known') {
            failedList.push(t);
        }
    });

    studyList = studyOrder === 'random' ? shuffleArray(failedList) : failedList;
    currentIndex = 0;
    stats.known = 0;
    stats.unknown = 0;
    cardStates = new Array(studyList.length).fill('unseen');
    isAnimating = false;

    const flashcard = document.getElementById('flashcard');
    if (flashcard) {
        flashcard.classList.remove('animate-slide-out-left', 'animate-slide-out-right', 'animate-slide-in-left', 'animate-slide-in-right');
    }

    document.getElementById('statsView').style.display = 'none';
    document.getElementById('studyView').style.display = 'block';

    renderCurrentCard();
}

// 7. Markdown and KaTeX Helpers
function preserveSpacesAndSyntaxForMarkdown(str) {
    const lines = str.split('\n');
    let inFence = false;

    return lines.map((line) => {
        if (/^\s*```/.test(line)) {
            inFence = !inFence;
            return line;
        }
        if (inFence) return line;

        // Convert tabs to 4 non-breaking spaces
        let processedLine = line.replace(/\t/g, '\u00A0\u00A0\u00A0\u00A0');

        // Preserve leading spaces unless line is a nested markdown list item ("  - ", "  1. ")
        const leadingMatch = processedLine.match(/^( +)([\s\S]*)$/);
        if (leadingMatch) {
            const leadingSpaces = leadingMatch[1];
            const rest = leadingMatch[2];
            const isListMarker = /^(?:[-*+]|\d+\.)\s/.test(rest);
            const preservedLeading = isListMarker ? leadingSpaces : '\u00A0'.repeat(leadingSpaces.length);
            const preservedRest = rest.replace(/(<[^>]+>)|( {2,})/g, (m, tag, sp) => tag ? tag : '\u00A0'.repeat(sp.length));
            processedLine = preservedLeading + preservedRest;
        } else {
            processedLine = processedLine.replace(/(<[^>]+>)|( {2,})/g, (m, tag, sp) => tag ? tag : '\u00A0'.repeat(sp.length));
        }

        // Prevent [phrase](grammar note) from being parsed as a broken markdown link when target is not a URL/image
        processedLine = processedLine.replace(/(?<!!)\[([^\]]+)\]\(([^)]+)\)/g, (match, label, target) => {
            const t = target.trim();
            if (/^(?:https?:|mailto:|tel:|#|\/|\.\/|\.\.\/|image:)/i.test(t)) {
                return match;
            }
            return `\\[${label}](${target})`;
        });

        return processedLine;
    }).join('\n');
}

function renderMarkdownAndMath(text) {
    if (!text) return '<span style="color: var(--text-muted); font-style: italic;">설명 없음</span>';

    const mathBlocks = [];
    const imageBlocks = [];
    const codeBlocks = [];
    const htmlTagBlocks = [];

    let processed = String(text)
        .replace(/\r\n?/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\u200B/g, '');

    // 1. Match $$ ... $$ (block math)
    processed = processed.replace(/\$\$([\s\S]*?)\$\$/g, (match, formula) => {
        const placeholder = `%%BLOCKMATH_${mathBlocks.length}%%`;
        mathBlocks.push({ placeholder, formula, isBlock: true });
        return placeholder;
    });

    // Match $ ... $ (inline math)
    processed = processed.replace(/\$([^\$]+?)\$/g, (match, formula) => {
        const placeholder = `%%INLINEMATH_${mathBlocks.length}%%`;
        mathBlocks.push({ placeholder, formula, isBlock: false });
        return placeholder;
    });

    // 1-1. Protect fenced code blocks ```...``` and inline code `...` before space/HTML processing
    processed = processed.replace(/```[\s\S]*?```/g, (match) => {
        const placeholder = `%%CODEBLOCK_${codeBlocks.length}%%`;
        codeBlocks.push({ placeholder, content: match });
        return placeholder;
    });
    processed = processed.replace(/`[^`\n]+`/g, (match) => {
        const placeholder = `%%INLINECODE_${codeBlocks.length}%%`;
        codeBlocks.push({ placeholder, content: match });
        return placeholder;
    });

    // 2. Process image tags [[filename]] (Clean single-line to avoid markdown codeblock issue)
    processed = processed.replace(
        /\[\[(.*?)\]\]/g,
        (match, filename) => {
            const placeholder = `%%IMG_${imageBlocks.length}%%`;
            imageBlocks.push({
                placeholder,
                html: `<div class="image-container"><img src="img/${filename}" alt="${escapeHtml(filename)}" class="term-image"></div>`
            });
            return placeholder;
        }
    );

    // 2-1. Resolve embedded JSON markdown images ![alt](img_key)
    const map = currentImagesMap || {};
    processed = processed.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (match, alt, rawKey) => {
        const trimmedTarget = rawKey.trim().replace(/^image:/i, '').trim();
        const hashIdx = trimmedTarget.indexOf('#');
        const imgKey = hashIdx !== -1 ? trimmedTarget.slice(0, hashIdx).trim() : trimmedTarget;

        const imgObj = map[imgKey];
        if (imgObj && imgObj.data) {
            const imgHtml = `<div class="image-container"><img src="${imgObj.data}" alt="${escapeHtml(alt || imgObj.name || imgKey)}" class="term-image"></div>`;
            const placeholder = `%%IMG_${imageBlocks.length}%%`;
            imageBlocks.push({ placeholder, html: imgHtml });
            return placeholder;
        }
        return match;
    });

    // 2-2. Preserve spaces (\u00A0) and grammar bracket notations [phrase](note)
    processed = preserveSpacesAndSyntaxForMarkdown(processed);

    // 2-3. Protect inline/formatting HTML tags so marked never treats lines starting with HTML tags
    // as raw unparsed CommonMark HTML blocks (allowing Markdown + \n + HTML to render together)
    processed = processed.replace(
        /<\/?(?!(?:table|thead|tbody|tfoot|tr|th|td|pre|code|ul|ol|li|blockquote)\b)[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*?)?>/gi,
        (match) => {
            const placeholder = `%%HTMLTAG_${htmlTagBlocks.length}%%`;
            htmlTagBlocks.push({ placeholder, tag: match });
            return placeholder;
        }
    );

    // Restore code blocks before marked.parse
    codeBlocks.forEach(item => {
        processed = processed.split(item.placeholder).join(item.content);
    });

    // 3. Render Markdown using marked.js if available
    let html = '';
    if (typeof marked !== 'undefined' && typeof marked.parse === 'function') {
        html = marked.parse(processed, { breaks: true });
    } else {
        html = processed.replace(/\n/g, '<br>');
    }

    // 3-0. Restore protected HTML tags and unwrap <p> around block-level <div>
    htmlTagBlocks.forEach(item => {
        html = html.split(item.placeholder).join(item.tag);
    });
    html = html
        .replace(/<p>\s*(<div\b[^>]*>)/gi, '$1')
        .replace(/(<\/div>)\s*<\/p>/gi, '$1');

    // 3-1. Restore image blocks (unwrap surrounding <p> if sole element in paragraph)
    imageBlocks.forEach(item => {
        const pWrapped = `<p>${item.placeholder}</p>`;
        if (html.includes(pWrapped)) {
            html = html.split(pWrapped).join(item.html);
        } else {
            html = html.split(item.placeholder).join(item.html);
        }
    });

    // 4. Restore math blocks
    mathBlocks.forEach(item => {
        const mathHtml = item.isBlock ? `$$${item.formula}$$` : `$${item.formula}$`;
        html = html.replace(item.placeholder, mathHtml);
    });

    // Wrap tables in responsive container for overflow handling
    html = html.replace(/<table>/g, '<div class="table-responsive"><table>').replace(/<\/table>/g, '</table></div>');

    return html;
}

function renderInlineMarkdownAndHtml(text) {
    if (!text) return '';
    const html = renderMarkdownAndMath(text).trim();
    const singlePMatch = html.match(/^<p>([\s\S]*?)<\/p>$/i);
    if (singlePMatch && !/<\/p>\s*<p>/i.test(singlePMatch[1])) {
        return singlePMatch[1];
    }
    return html;
}

function renderKaTeXInElement(element) {
    if (typeof katex !== 'undefined') {
        // 1. Render ql-formula spans (with '|' replaced with '\')
        element.querySelectorAll('.ql-formula').forEach(el => {
            let formula = el.getAttribute('data-value');
            if (formula) {
                formula = formula.replace(/\|/g, '\\');
                try {
                    katex.render(formula, el, {
                        throwOnError: false,
                        displayMode: false
                    });
                } catch (err) {
                    console.error('KaTeX ql-formula error:', err);
                }
            }
        });

        // 2. Render standard LaTeX delimiters using auto-render
        if (typeof renderMathInElement === 'function') {
            try {
                renderMathInElement(element, {
                    delimiters: [
                        {left: '$$', right: '$$', display: true},
                        {left: '$', right: '$', display: false},
                        {left: '\\(', right: '\\)', display: false},
                        {left: '\\[', right: '\\]', display: true}
                    ],
                    throwOnError: false
                });
            } catch (err) {
                console.error('KaTeX auto-render error:', err);
            }
        }
    }
}

// 8. Keyboard Shortcut navigation Handler
function handleKeyboardShortcuts(e) {
    if (isAnimating) return;
    const guideModal = document.getElementById('guideModal');
    if (guideModal && guideModal.open) return;
    const searchCardsModal = document.getElementById('searchCardsModal');
    if (searchCardsModal && searchCardsModal.open) return;
    const deleteCardModal = document.getElementById('deleteCardConfirmModal');
    if (deleteCardModal && deleteCardModal.open) return;
    const editCardModal = document.getElementById('editCardModal');
    if (editCardModal && editCardModal.open) return;
    const checkpointModal = document.getElementById('examCheckpointModal');
    if (checkpointModal && checkpointModal.open) return;
    const targetTag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT' || (e.target && e.target.isContentEditable)) {
        return;
    }
    // Only capture shortcuts when Study View is actively displayed
    const studyView = document.getElementById('studyView');
    if (studyView && studyView.style.display === 'block') {
        if (studyMode === 'exam') {
            if (e.code === 'KeyZ') {
                e.preventDefault();
                undoExamGrade();
                return;
            }
            if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
                return;
            }
        }
        switch (e.code) {
            case 'Space':
            case 'Enter':
            case 'NumpadEnter':
                e.preventDefault();
                flipCard();
                break;
            case 'ArrowLeft':
                prevCard();
                break;
            case 'ArrowRight':
                nextCard();
                break;
            case 'Digit1':
            case 'Numpad1':
                markCard('unknown');
                break;
            case 'Digit2':
            case 'Numpad2':
                markCard('known');
                break;
            case 'Escape':
            case 'Backspace':
                backToList();
                break;
        }
    }
}

// 9. Exam-Prep Mode Controller (uses window.FlashcardsExam & window.FlashcardsStorage)
function setStudyMode(mode, skipParse) {
    studyMode = mode === 'exam' ? 'exam' : 'normal';
    safeSaveStorage(STORAGE_KEYS.STUDY_MODE, studyMode);

    const btnNormal = document.getElementById('btnModeNormal');
    const btnExam = document.getElementById('btnModeExam');
    if (btnNormal) btnNormal.classList.toggle('active', studyMode === 'normal');
    if (btnExam) btnExam.classList.toggle('active', studyMode === 'exam');

    const normalControls = document.getElementById('normalMethodControls');
    const normalDelimiterBar = document.getElementById('normalDelimiterBar');
    const normalPasteWrapper = document.getElementById('normalPasteWrapper');
    const normalStartContainer = document.getElementById('normalStartContainer');
    const parsedCountBadge = document.getElementById('parsedCountBadge');
    const examSection = document.getElementById('examConfigSection');
    const quickMeta = document.getElementById('examQuickMeta');
    const isExam = studyMode === 'exam';

    if (normalControls) normalControls.style.display = isExam ? 'none' : '';
    if (normalDelimiterBar) normalDelimiterBar.style.display = isExam ? 'none' : '';
    if (normalPasteWrapper) normalPasteWrapper.style.display = isExam ? 'none' : '';
    if (normalStartContainer) normalStartContainer.style.display = isExam ? 'none' : '';
    if (parsedCountBadge) parsedCountBadge.style.display = isExam ? 'none' : '';
    if (examSection) examSection.style.display = isExam ? 'flex' : 'none';
    if (quickMeta) quickMeta.style.display = 'none';

    if (!skipParse) {
        parsePastedData();
    } else if (isExam) {
        renderExamDashboard();
        updateStartButtonCount();
    }
}

function initExamEventListeners() {
    const targetDateInput = document.getElementById('examTargetDate');
    const targetRepsInput = document.getElementById('examTargetReps');
    const dailyQuotaInput = document.getElementById('examDailyQuota');
    const cramModeSelect = document.getElementById('examCramMode');
    const btnApplyRec = document.getElementById('btnApplyRecommendedQuota');
    const btnOrderSeq = document.getElementById('btnExamOrderSeq');
    const btnOrderRand = document.getElementById('btnExamOrderRand');
    const subjectSelect = document.getElementById('examSubjectSelect');
    const btnLoadExam = document.getElementById('btnLoadExamFile');
    const examFileInput = document.getElementById('examFileInput');
    const btnSaveExam = document.getElementById('btnSaveExamFile');
    const btnSaveExamStats = document.getElementById('btnSaveExamFromStats');
    const btnContinueExtra = document.getElementById('btnExamContinueExtra');
    const extraCountInput = document.getElementById('examExtraCountInput');

    const onSettingsChange = (options) => {
        if (!window.FlashcardsExam) return;
        const opts = options || {};
        examSettings = window.FlashcardsExam.normalizeSettings({
            deckName: currentDeckName || examSettings.deckName,
            targetDate: targetDateInput ? targetDateInput.value : examSettings.targetDate,
            targetReps: targetRepsInput ? targetRepsInput.value : examSettings.targetReps,
            dailyQuota: dailyQuotaInput ? dailyQuotaInput.value : examSettings.dailyQuota,
            currentStage: examSettings.currentStage,
            cramMode: cramModeSelect ? cramModeSelect.value : examSettings.cramMode,
            orderMode: opts.orderMode !== undefined ? opts.orderMode : examSettings.orderMode,
            selectedSubject: opts.selectedSubject !== undefined ? opts.selectedSubject : examSettings.selectedSubject,
            subjectStages: examSettings.subjectStages
        }, examSettings);

        if (examCards.length > 0) {
            examCards.forEach((c) => {
                c.goalRate = window.FlashcardsExam.computeGoalRate(c.correctCount, examSettings.targetReps);
            });
            const activeSession = getResumableExamSession();
            if (activeSession) {
                if (opts.dailyQuotaChanged) {
                    activeSession.dailyQuota = examSettings.dailyQuota;
                }
                activeSession.cramActive = window.FlashcardsExam.isFinalDaysActive(examSettings);
                if (opts.reselectItem) {
                    window.FlashcardsExam.reselectCurrentItem(examCards, examSettings, activeSession);
                }
            }
            markExamDirty();
        }
        syncExamSettingInputsFromState();
        renderExamDashboard();
        updateStartButtonCount();
    };

    if (targetDateInput) targetDateInput.addEventListener('change', () => onSettingsChange());
    if (targetRepsInput) targetRepsInput.addEventListener('change', () => onSettingsChange());
    if (dailyQuotaInput) dailyQuotaInput.addEventListener('change', () => onSettingsChange({ dailyQuotaChanged: true }));
    if (cramModeSelect) cramModeSelect.addEventListener('change', () => onSettingsChange());

    if (btnOrderSeq) btnOrderSeq.addEventListener('click', () => onSettingsChange({ orderMode: 'sequential', reselectItem: true }));
    if (btnOrderRand) btnOrderRand.addEventListener('click', () => onSettingsChange({ orderMode: 'random', reselectItem: true }));
    if (subjectSelect) subjectSelect.addEventListener('change', () => onSettingsChange({ selectedSubject: subjectSelect.value, reselectItem: true }));

    if (btnApplyRec) {
        btnApplyRec.addEventListener('click', () => {
            if (lastRecommendedQuota > 0 && dailyQuotaInput) {
                dailyQuotaInput.value = String(lastRecommendedQuota);
                onSettingsChange({ dailyQuotaChanged: true });
            }
        });
    }

    if (btnLoadExam && examFileInput) {
        btnLoadExam.addEventListener('click', () => {
            if (!window.FlashcardsStorage) return;
            window.FlashcardsStorage.loadExamFile(examFileInput, handleExamFileLoaded);
        });
        examFileInput.addEventListener('change', (e) => {
            if (!window.FlashcardsStorage) return;
            window.FlashcardsStorage.handleFallbackFileChange(e, handleExamFileLoaded);
        });
    }

    if (btnSaveExam) {
        btnSaveExam.addEventListener('click', handleSaveExamFile);
    }
    if (btnSaveExamStats) {
        btnSaveExamStats.addEventListener('click', handleSaveExamFile);
    }

    if (extraCountInput && btnContinueExtra) {
        extraCountInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                btnContinueExtra.click();
            }
        });
    }

    if (btnContinueExtra) {
        btnContinueExtra.addEventListener('click', () => {
            const rawVal = extraCountInput ? parseInt(extraCountInput.value, 10) : examSettings.dailyQuota;
            if (!Number.isFinite(rawVal) || rawVal < 1) {
                alert('1 이상의 숫자를 입력해 주세요.');
                if (extraCountInput) {
                    extraCountInput.focus();
                    extraCountInput.select();
                }
                return;
            }
            const clampedCount = Math.min(9999, rawVal);
            if (extraCountInput) extraCountInput.value = String(clampedCount);
            startExamStudy(true, clampedCount);
        });
    }
}

function syncExamSettingInputsFromState() {
    const targetDateInput = document.getElementById('examTargetDate');
    const targetRepsInput = document.getElementById('examTargetReps');
    const dailyQuotaInput = document.getElementById('examDailyQuota');
    const cramModeSelect = document.getElementById('examCramMode');
    const btnOrderSeq = document.getElementById('btnExamOrderSeq');
    const btnOrderRand = document.getElementById('btnExamOrderRand');

    if (targetDateInput) targetDateInput.value = examSettings.targetDate || '';
    if (targetRepsInput) targetRepsInput.value = String(examSettings.targetReps || 10);
    if (dailyQuotaInput) dailyQuotaInput.value = String(examSettings.dailyQuota || 100);
    if (cramModeSelect) cramModeSelect.value = examSettings.cramMode || 'auto';

    const orderMode = examSettings.orderMode === 'random' ? 'random' : 'sequential';
    if (btnOrderSeq) btnOrderSeq.classList.toggle('active', orderMode === 'sequential');
    if (btnOrderRand) btnOrderRand.classList.toggle('active', orderMode === 'random');
}

function markExamDirty() {
    if (window.FlashcardsStorage) {
        window.FlashcardsStorage.markDirty();
    }
    updateExamSaveStatus();
}

function syncExamTextareaFromState() {
    markExamDirty();
}

function getPendingRetryCount(session) {
    if (!session) return 0;
    const queueCount = Array.isArray(session.retryQueue) ? session.retryQueue.length : 0;
    const curRetry = session.currentItem && session.currentItem.isRetry ? 1 : 0;
    return queueCount + curRetry;
}

function getResumableExamSession() {
    if (!window.FlashcardsExam || !examSession || examCards.length === 0) return null;
    const todayStr = window.FlashcardsExam.getLocalDateString();
    const deckSig = window.FlashcardsExam.computeDeckSignature(examCards);
    if (examSession.deckSignature !== deckSig) return null;
    if (examSession.date === todayStr) {
        return examSession;
    }
    const rolled = window.FlashcardsExam.rolloverSessionForNewDay(examCards, examSettings, examSession);
    examSession = rolled;
    examUndoStack = [];
    examMotivation = null;
    examJustTriggeredCheer = false;
    stopExamPaceAlternator();
    return examSession;
}

function loadExamDataFromText(rawText) {
    if (!window.FlashcardsExam) return;
    const delimiter = getActiveDelimiter() || '|';
    const result = window.FlashcardsExam.parseExamData(rawText, delimiter, examSettings);
    examCards = result.cards;
    if (result.hasMetaLine) {
        examSettings = window.FlashcardsExam.normalizeSettings(result.meta, window.FlashcardsExam.DEFAULT_SETTINGS);
        if (examSettings.deckName) {
            currentDeckName = examSettings.deckName;
        }
        examSession = window.FlashcardsExam.hydrateSessionFromMeta(examCards, examSettings, result.sessionMeta);
    } else {
        examSettings.currentStage = result.meta.currentStage;
        examSettings.subjectStages = result.meta.subjectStages;
        examSession = null;
    }
    examUndoStack = [];
    examMotivation = null;
    examJustTriggeredCheer = false;
    stopExamPaceAlternator();
    syncExamSettingInputsFromState();
    renderExamDashboard();
    updateStartButtonCount();
}

function handleExamFileLoaded(payload) {
    if (!payload || !payload.text) return;
    const baseName = String(payload.filename || '').replace(/\.(?:txt|csv)$/i, '').trim();
    currentDeckName = baseName;
    examSettings.deckName = baseName;
    currentImagesMap = {};

    loadExamDataFromText(payload.text);
    if (window.FlashcardsStorage) {
        window.FlashcardsStorage.markClean(payload.filename);
    }
    const resumed = getResumableExamSession();
    const pendingRetries = getPendingRetryCount(resumed);
    let resumeNote = '';
    if (resumed && (resumed.primaryCompleted > 0 || resumed.retryCompleted > 0)) {
        resumeNote = ` · 오늘 ${resumed.primaryCompleted}/${resumed.dailyQuota}장 이어하기${pendingRetries > 0 ? ` (재출제 대기 ${pendingRetries}장)` : ''}`;
    } else if (resumed && pendingRetries > 0) {
        resumeNote = ` · 이전 재출제 대기 ${pendingRetries}장 이어받음`;
    }
    updateExamSaveStatus(`불러옴: ${payload.filename}${payload.hasHandle ? ' (직접 저장 연결됨)' : ''}${resumeNote}`);
}

async function handleSaveExamFile() {
    if (!window.FlashcardsExam || !window.FlashcardsStorage) return;
    if (examCards.length === 0) {
        alert('저장할 시험 대비 카드가 없습니다.');
        return;
    }

    const delimiter = getActiveDelimiter() || '|';
    examSettings.deckName = currentDeckName || examSettings.deckName || 'exam_cards';
    const activeSession = getResumableExamSession();
    const serialized = window.FlashcardsExam.serializeExamData(examCards, examSettings, delimiter, activeSession);
    const suggestedName = examSettings.deckName || 'exam_cards';

    try {
        const res = await window.FlashcardsStorage.saveExamFile(serialized, suggestedName);
        if (!res || res.method === 'cancelled') {
            return;
        }
        if (res.method === 'handle' || res.method === 'picker') {
            updateExamSaveStatus(`✅ 저장됨: ${res.filename}`);
        } else if (res.method === 'share') {
            updateExamSaveStatus(`☁️ 공유 시트 완료: ${res.filename} ('파일에 저장' 후 같은 폴더에서 '대치'를 선택하세요)`);
        } else {
            updateExamSaveStatus(`⬇️ 다운로드됨: ${res.filename} (iCloud 폴더로 이동하세요)`);
        }
    } catch (err) {
        console.error('Failed to save exam file:', err);
        alert('파일 저장 중 오류가 발생했습니다: ' + err.message);
    }
}

function updateExamSaveStatus(customMessage) {
    const el = document.getElementById('examSaveStatus');
    const searchHintEl = document.getElementById('examSearchSaveHint');
    const checkpointHintEl = document.getElementById('examCheckpointSaveHint');
    const studySaveBtn = document.getElementById('btnSaveExamInStudy');
    const dashSaveBtn = document.getElementById('btnSaveExamFile');
    if (customMessage) {
        if (el) {
            el.textContent = customMessage;
            el.classList.remove('is-dirty');
        }
        if (searchHintEl) {
            searchHintEl.textContent = customMessage;
            searchHintEl.classList.remove('is-dirty');
        }
        if (checkpointHintEl) {
            checkpointHintEl.textContent = customMessage;
            checkpointHintEl.classList.remove('is-dirty');
        }
        if (studySaveBtn) {
            studySaveBtn.classList.remove('has-unsaved');
        }
        if (dashSaveBtn) {
            dashSaveBtn.classList.remove('has-unsaved');
        }
        return;
    }
    if (!window.FlashcardsStorage) {
        if (el) el.textContent = '파일을 불러와 학습을 시작하세요';
        if (searchHintEl) searchHintEl.textContent = '';
        if (checkpointHintEl) checkpointHintEl.textContent = '';
        if (studySaveBtn) studySaveBtn.classList.remove('has-unsaved');
        if (dashSaveBtn) dashSaveBtn.classList.remove('has-unsaved');
        return;
    }
    const st = window.FlashcardsStorage.getStatus();
    const isDirty = Boolean(st && st.hasUnsavedChanges);
    if (studySaveBtn) {
        studySaveBtn.classList.toggle('has-unsaved', isDirty);
    }
    if (dashSaveBtn) {
        dashSaveBtn.classList.toggle('has-unsaved', isDirty);
    }
    const applyStatusTo = (node, includeDefault) => {
        if (!node) return;
        if (st.hasUnsavedChanges) {
            node.innerHTML = `<span class="unsaved-dot"></span>저장되지 않은 변경사항${st.activeFileName ? ` (${escapeHtml(st.activeFileName)})` : ''}`;
            node.classList.add('is-dirty');
        } else if (st.activeFileName) {
            node.textContent = `연결됨: ${st.activeFileName}${st.hasHandle ? ' (덮어쓰기 가능)' : ''}`;
            node.classList.remove('is-dirty');
        } else {
            node.textContent = includeDefault ? '파일을 불러와 학습을 시작하세요' : '';
            node.classList.remove('is-dirty');
        }
    };
    applyStatusTo(el, true);
    applyStatusTo(searchHintEl, false);
    applyStatusTo(checkpointHintEl, false);
}

function applyDDayBadgeStyle(el, daysLeft, label) {
    if (!el) return;
    el.textContent = label;
    el.classList.remove('is-soon', 'is-urgent', 'is-unset');
    if (daysLeft === null || daysLeft === undefined) {
        el.classList.add('is-unset');
    } else if (daysLeft <= 3) {
        el.classList.add('is-urgent');
    } else if (daysLeft <= 7) {
        el.classList.add('is-soon');
    }
}

function renderExamDashboard() {
    if (!window.FlashcardsExam) return;
    const analytics = window.FlashcardsExam.computeDeckAnalytics(examCards, examSettings);
    const resumable = getResumableExamSession();

    const dDayBadge = document.getElementById('examDDayBadge');
    applyDDayBadgeStyle(dDayBadge, analytics.daysLeft, analytics.dDayLabel);

    const cramBadge = document.getElementById('examCramBadge');
    if (cramBadge) {
        cramBadge.style.display = analytics.isFinalMode ? 'inline-flex' : 'none';
        cramBadge.textContent = `🔥 직전 (${analytics.focusPoolCount}장)`;
    }

    // 3열 KPI 카드 갱신
    const done = resumable ? resumable.primaryCompleted : 0;
    const quota = resumable ? resumable.dailyQuota : analytics.dailyQuota;
    const retries = getPendingRetryCount(resumable);

    const kpiTodayVal = document.getElementById('examKpiTodayVal');
    const kpiTodaySub = document.getElementById('examKpiTodaySub');
    if (kpiTodayVal) kpiTodayVal.textContent = `${done} / ${quota}`;
    if (kpiTodaySub) {
        kpiTodaySub.textContent = retries > 0
            ? `복습 대기 ${retries}장`
            : (done >= quota && quota > 0 ? '오늘 목표 달성' : `남은 ${Math.max(0, quota - done)}장`);
    }

    const kpiStageVal = document.getElementById('examKpiStageVal');
    const kpiStageSub = document.getElementById('examKpiStageSub');
    if (kpiStageVal) kpiStageVal.textContent = `${analytics.currentStage} / ${analytics.targetReps}`;
    if (kpiStageSub) {
        kpiStageSub.textContent = `도달 ${analytics.reachedCurrentStagePct}% · 목표 80%`;
    }

    const kpiMasteryVal = document.getElementById('examKpiMasteryVal');
    const kpiMasterySub = document.getElementById('examKpiMasterySub');
    if (kpiMasteryVal) kpiMasteryVal.textContent = `${analytics.overallGoalPct}%`;
    if (kpiMasterySub) {
        kpiMasterySub.textContent = `${analytics.masteredCount.toLocaleString()} / ${analytics.totalCards.toLocaleString()}장`;
    }

    // 접힌 시험 설정 헤더 요약 텍스트 갱신
    const settingsSummaryEl = document.getElementById('examSettingsSummaryText');
    if (settingsSummaryEl) {
        const dateLabel = examSettings.targetDate ? examSettings.targetDate.replace(/-/g, '.') : '목표일 미설정';
        let summary = `${dateLabel} · ${examSettings.targetReps}회 · ${examSettings.dailyQuota}장/일`;
        if (examSettings.cramMode === 'on') summary += ' · 직전 ON';
        else if (examSettings.cramMode === 'off') summary += ' · 직전 OFF';
        settingsSummaryEl.textContent = summary;
    }

    // Populate subject selector dropdown (전체 과목 + individual subjects)
    const subjectSelect = document.getElementById('examSubjectSelect');
    if (subjectSelect) {
        const subs = analytics.availableSubjects || [];
        const allOpt = `<option value="">전체 과목 (${analytics.wholeDeckTotal}장)</option>`;
        const subOpts = subs.map((s) =>
            `<option value="${escapeHtml(s.key)}">${escapeHtml(s.label)} (${s.count}장 · ${s.stage}단계 ${s.overallGoalPct}%)</option>`
        ).join('');
        subjectSelect.innerHTML = allOpt + subOpts;
        const targetKey = analytics.activeSubject || '';
        subjectSelect.value = subs.some(s => s.key === targetKey) ? targetKey : '';
    }

    const paceBanner = document.getElementById('examPaceBanner');
    const paceText = document.getElementById('examPaceText');
    if (paceText) {
        paceText.textContent = analytics.paceSummary;
    }
    if (paceBanner) {
        paceBanner.classList.remove('is-good', 'is-warn', 'is-done');
        if (analytics.paceStatus === 'good') paceBanner.classList.add('is-good');
        else if (analytics.paceStatus === 'warn') paceBanner.classList.add('is-warn');
        else if (analytics.paceStatus === 'done') paceBanner.classList.add('is-done');
    }

    const btnApplyRec = document.getElementById('btnApplyRecommendedQuota');
    lastRecommendedQuota = analytics.recommendedDaily;
    if (btnApplyRec) {
        const showRec = analytics.totalCards > 0
            && analytics.daysLeft !== null
            && analytics.daysLeft > 0
            && analytics.recommendedDaily > 0
            && analytics.recommendedDaily !== analytics.dailyQuota;
        btnApplyRec.style.display = showRec ? 'inline-flex' : 'none';
        if (showRec) {
            btnApplyRec.textContent = `${analytics.recommendedDaily}장 적용`;
        }
    }

    const masteryBar = document.getElementById('examMasteryBar');
    const masteryLabel = document.getElementById('examMasteryLabel');
    if (masteryBar) masteryBar.style.width = `${analytics.overallGoalPct}%`;
    if (masteryLabel) {
        if (analytics.activeSubjectLabel && analytics.wholeDeckTotal > analytics.totalCards) {
            masteryLabel.textContent = `${analytics.activeSubjectLabel} ${analytics.overallGoalPct}% · 전체 ${analytics.wholeDeckGoalPct}%`;
        } else {
            masteryLabel.textContent = `${analytics.overallGoalPct}% (${analytics.masteredCount.toLocaleString()} / ${analytics.totalCards.toLocaleString()}장)`;
        }
    }

    const levelDist = document.getElementById('examLevelDist');
    if (levelDist) {
        if (analytics.totalCards === 0) {
            levelDist.innerHTML = '';
        } else {
            const dist = analytics.levelDistribution;
            const maxVal = Math.max(1, ...dist);
            const bars = dist.map((cnt, lvl) => {
                const barPx = cnt > 0 ? Math.max(4, Math.round((cnt / maxVal) * 36)) : 0;
                const isTarget = lvl >= analytics.targetReps;
                const isCurrent = lvl === analytics.currentStage;
                const cls = isTarget ? 'is-mastered' : (isCurrent ? 'is-current' : '');
                const countCls = cnt === 0 ? ' is-zero' : '';
                return `<div class="exam-dist-col ${cls}" title="정답 ${lvl}회: ${cnt}장"><div class="exam-dist-bar-wrap"><span class="exam-dist-count${countCls}">${cnt}</span><div class="exam-dist-bar" style="height:${barPx}px"></div></div><span class="exam-dist-lbl">${lvl}</span></div>`;
            }).join('');
            levelDist.innerHTML = `<div class="exam-dist-title">정답 횟수별 분포 (0~${analytics.targetReps}회)</div><div class="exam-dist-bars">${bars}</div>`;
        }
    }

    updateExamSaveStatus();
}

function startExamStudy(isExtra, extraCount) {
    if (!window.FlashcardsExam || examCards.length === 0) return;

    const existing = getResumableExamSession();
    if (isExtra && existing) {
        examSession = existing;
        const addCount = (Number.isFinite(extraCount) && extraCount >= 1) ? extraCount : examSettings.dailyQuota;
        examSession.dailyQuota = Math.max(examSession.dailyQuota, examSession.primaryCompleted) + addCount;
        examSession.cramActive = window.FlashcardsExam.isFinalDaysActive(examSettings);
        examSession.extraSessionsCompleted = (examSession.extraSessionsCompleted || 0) + 1;
        examSession.currentItem = window.FlashcardsExam.pickNextItem(examCards, examSettings, examSession);
        syncExamTextareaFromState();
    } else if (existing && existing.currentItem) {
        examSession = existing;
        examSession.cramActive = window.FlashcardsExam.isFinalDaysActive(examSettings);
    } else if (existing && !existing.currentItem) {
        examSession = existing;
        showExamStats();
        return;
    } else {
        examSession = window.FlashcardsExam.createSession(examCards, examSettings);
        examUndoStack = [];
    }

    safeSaveStorage(STORAGE_KEYS.EXAM_SESSION, JSON.stringify(examSession));
    ensureExamMotivation();
    examPaceDisplayMode = 'pace';
    examJustTriggeredCheer = false;
    stopExamPaceAlternator();

    const deckTitleEl = document.getElementById('studyDeckTitle');
    if (deckTitleEl) {
        deckTitleEl.textContent = currentDeckName || examSettings.deckName || '시험 대비';
        deckTitleEl.style.display = 'block';
    }

    isAnimating = false;
    const flashcard = document.getElementById('flashcard');
    if (flashcard) {
        flashcard.classList.remove('animate-slide-out-left', 'animate-slide-out-right', 'animate-slide-in-left', 'animate-slide-in-right');
    }

    document.getElementById('selectionView').style.display = 'none';
    document.getElementById('studyView').style.display = 'block';
    document.getElementById('statsView').style.display = 'none';
    window.scrollTo(0, 0);

    renderCurrentExamCard();
}

const EXAM_CHEER_QUOTES = [
    '의욕이 없어도 손은 움직여라. 기분은 태도가 아니다.',
    '천재를 이기는 건 노력이 아니라, 지루함을 견디는 능력이다.',
    '공부는 엉덩이가 아니라, 딴생각을 다시 책으로 끌어오는 횟수로 결정된다.',
    '완벽한 계획은 대부분 안 하기 위한 정교한 핑계다.',
    '오늘 100점을 맞으려 하지 말고, 어제 틀린 1문제만 확실히 내 것으로 만들어라.',
    '슬럼프는 공부량이 적을 때가 아니라, 기준이 너무 높을 때 온다.',
    '동기부여는 불꽃놀이지만, 습관은 가스레인지 불이다. 오래 끓여야 익는다.',
    '대충이라도 시작해라. 시작하지 않은 완벽함은 그냥 0점이다.',
    '머리가 안 돌아가는 날엔 그냥 펜만 잡고 앉아 있어라. 출석 체크만 해도 반은 간다.',
    '잘하는 사람은 원래 잘해서가 아니라, 못하는 상태를 오래 견뎌낸 사람이다.',
    '남의 속도에 맞추다간 내 엔진이 먼저 터진다.',
    '불안함은 네가 망해서 생기는 게 아니라, 잘 해내고 싶다는 알림이다.',
    'SNS 속 남의 하이라이트와 내 공부방의 비하인드 씬을 비교하지 마라.',
    '걱정은 내일의 슬픔을 덜어주는 게 아니라, 오늘의 힘을 갉아먹을 뿐이다.',
    '다들 여유로워 보여도 물 밑에서는 미친 듯이 발을 구르고 있다.',
    '시험은 너의 인격이 아니라, 그날의 컨디션과 암기량을 채점할 뿐이다.',
    '모르는 문제가 나왔다는 건, 공부할 구멍을 시험 전에 미리 찾았다는 뜻이다.',
    '멘탈이 흔들릴 땐 마음을 다잡으려 하지 말고, 그냥 찬물 한 잔 마시고 문제 하나를 더 풀어라.',
    '지금 겪는 막막함은 네가 낯선 영토로 잘 들어가고 있다는 증거다.',
    '어차피 시험날이 오면 다 끝난다. 이 지겨운 시간에도 유통기한이 있다.',
    '도망쳐도 괜찮은데, 도망친 곳에 낙원은 없다. 차라리 여기서 끝내자.',
    '어차피 공부 안 해도 불안하고, 해도 불안하다. 그럼 하고 불안한 게 낫다.',
    '네가 지금 책상 앞에서 멍때리는 이 시간에도, 경쟁자 중 한 명은 1점을 올린다. (그리고 반대로 네가 1줄 읽으면 네가 앞선다.)',
    '합격증은 대단한 위인이 아니라, 그냥 그날 거기 앉아 있던 사람에게 주어진다.',
    '100% 준비된 채로 시험장에 가는 사람은 세상에 없다. 다들 70% 상태로 가서 운과 깡으로 비빈다.',
    '뇌는 원래 게으르다. 공부하기 싫은 건 네 의지가 약해서가 아니라, 네가 정상적인 인간이라서 그렇다.',
    '시험은 인생의 전부는 아니지만, 지금 당장 네가 멋지게 이겨볼 만한 가장 확실한 게임이다.',
    '포기할 땐 포기하더라도, 일단 오늘 분량은 끝내고 내일 포기해라.',
    '기적을 바라지 말고, 네가 그동안 쌓아둔 데이터의 힘을 믿어라.',
    '딱 한 번만 제대로 미쳐보자. 이 지긋지긋한 수험 생활을 다시 반복하기는 싫으니까.',
    '겨울을 지나지 않은 나무는 자신의 나이테를 갖지 못한다.',
    '불 꺼진 방에서도 잉크는 조용히 마르고, 문장은 네 편에 남는다.',
    '어떤 계절은 잎을 다 떨구고 나서야 비로소 제 뼈대를 드러낸다.',
    '서두르지 않아도 해는 뜬다. 다만 너는 네 몫의 새벽을 지키면 된다.',
    '오늘 그은 밑줄 하나가 훗날 너를 건너게 할 징검다리가 된다.',
    '오래 들여다본 문장은 시험지가 닫힌 뒤에도 눈꺼풀 안쪽에 남는다.',
    '바람이 어디서 부는지 묻지 말고, 네가 세운 돛이 단단한지 먼저 살펴라.',
    '밤이 길다고 탓할 필요 없다. 깊은 잠을 잔 뒤에야 아침이 또렷해지듯, 지금의 고요도 그와 같다.',
    '꽃은 피어나는 속도를 남과 의논하지 않는다.',
    '펜촉이 닳아가는 소리는 네가 오늘을 헛되이 보내지 않았다는 가장 정직한 기록이다.',
    '안개 속을 걸을 때는 멀리 보려 애쓰지 마라. 발끝에서 두 걸음 앞만 보이면 충분하다.',
    '무거운 책장을 덮는 순간, 무게는 종이에서 사라지고 너의 단단함으로 옮겨간다.',
    '모든 강은 굽이돌며 바다로 간다. 지금의 우회도 결국 네 흐름의 일부다.',
    '기다림은 아무것도 하지 않는 시간이 아니라, 안에서 조용히 여무는 시간이다.',
    '어제의 너는 오늘의 너에게 이미 꽤 괜찮은 발판을 남겨두었다.',
    '등불을 든 사람은 제 그림자를 두려워하지 않는다.',
    '차가운 새벽 공기를 마시며 책상 앞에 앉았던 날들은 쉽게 바래지 않는다.',
    '시험지의 여백은 비어 있는 것이 아니라, 네가 지나온 시간이 고요히 머무는 자리다.',
    '단단한 껍질을 깨고 나오는 일은 언제나 안쪽에서 시작된다.',
    '이 긴 문장의 마침표를 찍는 날, 너는 훨씬 맑은 얼굴로 다음 장을 넘기게 될 것이다.',
    '오늘 쉬고 싶다는 그 마음, 작년에도 했고 재작년에도 했던 변명이다.',
    '네가 스마트폰 10분 보는 동안, 네가 가고 싶은 자리에 앉을 사람은 문제 3개를 더 푼다.',
    '재능 탓하기 전에, 네가 진짜로 토할 만큼 공부해 본 적이 있는지부터 가슴에 손을 얹고 생각해라.',
    '"어제 많이 했으니까 오늘은 좀 쉬어야지"는 결국 안 하겠다는 뜻이다. 시험날은 네 컨디션을 안 봐준다.',
    '합격은 간절한 사람한테 오는 게 아니라, 그냥 미친 듯이 많이 맞힌 사람한테 온다.',
    '슬럼프는 공부할 시간이 부족해서가 아니라, 네가 너무 한가해서 생기는 사치다.',
    '지금 안 하면 나중에 더 비참한 상태로 똑같은 책을 다시 펴게 된다.',
    '핑계 대면 지금 당장은 편하다. 대신 결과표 나오는 날 피눈물 흘릴 준비나 해라.',
    '"이 정도면 되겠지"라고 안심하는 순간이 바로 떨어지는 순간이다.',
    '네가 지금 앓는 소리를 내도, 세상은 네 사정 따위 1도 궁금해하지 않는다. 오직 점수만 본다.',
    '공부하기 싫은 건 당연한 거다. 싫은데도 책상 앞에 엉덩이 붙이는 게 실력이고, 도망치는 게 본능이다.',
    '계획만 화려하게 짜지 마라. 실천 안 하는 계획표는 그냥 예쁜 쓰레기다.',
    '오늘의 게으름은 내일의 불안으로 돌아오고, 결국 내년의 후회로 끝난다.',
    '대단한 기적 같은 건 없다. 그냥 지금 당장 닥치고 외우는 놈이 이긴다.',
    '네가 "열심히 했다"고 말하는 기준은 남들 눈에는 그냥 "적당히 버텼다" 수준일 수 있다.',
    '포기하고 싶으면 포기해라. 대신 평생 "그때 조금만 더 해볼걸" 하면서 찌질하게 후회하지는 마라.',
    '머리가 나쁜 게 아니라, 안 외워질 때까지 반복할 끈기가 없는 거다.',
    '시험장은 네 노력을 위로해 주는 곳이 아니라, 네 약점을 잔인하게 발라내는 곳이다.',
    '지금 편하게 누워있으면, 나중에 남들 웃을 때 너 혼자 좁은 방에서 울게 된다.',
    '딱 이 한 번만 죽었다 생각하고 끝내라. 이 지겨운 짓거리를 또 하고 싶으면 지금처럼 대충 해라.'
];

let examCheerBag = [];
let examLastCheerQuote = '';

function pickRandomExamCheerQuote() {
    if (EXAM_CHEER_QUOTES.length === 0) return '';
    if (examCheerBag.length === 0) {
        examCheerBag = EXAM_CHEER_QUOTES.slice();
        for (let i = examCheerBag.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = examCheerBag[i];
            examCheerBag[i] = examCheerBag[j];
            examCheerBag[j] = tmp;
        }
        if (examCheerBag.length > 1 && examCheerBag[examCheerBag.length - 1] === examLastCheerQuote) {
            const lastIdx = examCheerBag.length - 1;
            const tmp = examCheerBag[lastIdx];
            examCheerBag[lastIdx] = examCheerBag[0];
            examCheerBag[0] = tmp;
        }
    }
    const picked = examCheerBag.pop();
    examLastCheerQuote = picked;
    return picked;
}

const EXAM_PACE_DISPLAY_MS = 20000;
const EXAM_CHEER_DISPLAY_MS = 10000;

const EXAM_ROUND_CHEER_MESSAGES = {
    20: [
        '🌱 시동 완료! 가장 어려운 첫 구간을 넘겼어',
        '🚀 리듬 잡혔다! 이 속도로 쭉 밀고 가자',
        '✨ 벌써 20% 돌파! 몸이 완전히 풀렸어',
        '🧭 좋은 흐름이야! 한 장씩 차곡차곡 쌓이는 중',
        '⚡ 출발 산뜻해! 지금 집중력 그대로 이어가자',
        '🌤️ 첫 고비 통과! 생각보다 훨씬 빠르게 가는 중'
    ],
    50: [
        '⛰️ 반환점 통과! 지금부터는 가벼운 내리막이야',
        '🔥 벌써 반 이상 해냈어! 남은 건 금방이야',
        '💡 절반 클리어! 머릿속에 확실히 자리 잡는 중',
        '🏃‍♂️ 50% 돌파! 이 페이스면 이번 세트 순식간이야',
        '🎯 딱 절반 넘겼어! 여기서 흐름만 유지하자',
        '🌊 탄력 제대로 붙었어! 남은 절반도 가볍게 밀자'
    ],
    80: [
        '🏁 결승선 코앞! 딱 몇 장만 더 넘기면 세트 완료',
        '⚡ 마지막 스퍼트! 이번 세트 마무리가 눈앞이야',
        '🌟 80% 돌파! 여기까지 온 김에 깔끔하게 끝내자',
        '🔥 거의 다 왔어! 마지막 구간만 집중해서 마무리',
        '🚀 세트 완료 카운트다운! 끝까지 깔끔하게 가자',
        '🎉 8부 능선 넘었어! 몇 문제 뒤면 잠깐 쉴 수 있어'
    ]
};

function pickRoundCheerMessage(roundNumber, tier) {
    const pool = EXAM_ROUND_CHEER_MESSAGES[tier];
    if (!Array.isArray(pool) || pool.length === 0) return '';
    return pool[(Math.max(1, roundNumber) - 1) % pool.length];
}

function getExamMilestoneTier(inRoundPct) {
    const tiers = [80, 50, 20];
    for (let i = 0; i < tiers.length; i++) {
        if (inRoundPct >= tiers[i]) return tiers[i];
    }
    return 0;
}

function computeInitialCheerState(session) {
    if (!window.FlashcardsExam || !session) return { key: 0, message: '' };
    const plan = window.FlashcardsExam.computeRoundPlan(session.dailyQuota, session.todayKnown);
    if (plan.isAllDone) return { key: 0, message: '' };
    const tier = getExamMilestoneTier(plan.inRoundPct);
    return {
        key: tier > 0 ? plan.roundNumber * 100 + tier : 0,
        message: ''
    };
}

function createFreshExamMotivation(session) {
    const initCheer = computeInitialCheerState(session);
    examPaceDisplayMode = 'pace';
    return {
        sessionDate: session ? session.date : '',
        deckSignature: session ? session.deckSignature : '',
        cardShownAt: 0,
        recentDurationsMs: [],
        roundElapsedMs: 0,
        roundKnown: 0,
        roundUnknown: 0,
        masteredTodayCount: 0,
        lastCheckpointKnown: session ? (session.todayKnown || 0) : 0,
        lastCheerKey: initCheer.key,
        activeCheerMessage: initCheer.message
    };
}

function ensureExamMotivation() {
    if (!window.FlashcardsExam || !examSession) return null;
    if (
        !examMotivation ||
        examMotivation.sessionDate !== examSession.date ||
        examMotivation.deckSignature !== examSession.deckSignature
    ) {
        examMotivation = createFreshExamMotivation(examSession);
    }
    return examMotivation;
}

function getAverageExamCardMs() {
    if (!examMotivation || examMotivation.recentDurationsMs.length < 3) return null;
    const sum = examMotivation.recentDurationsMs.reduce((a, b) => a + b, 0);
    return sum / examMotivation.recentDurationsMs.length;
}

function recordExamCardDuration() {
    if (!examMotivation) return;
    const now = Date.now();
    const raw = examMotivation.cardShownAt > 0 ? now - examMotivation.cardShownAt : 0;
    if (raw >= 500 && raw <= 60000) {
        examMotivation.recentDurationsMs.push(raw);
        if (examMotivation.recentDurationsMs.length > 20) {
            examMotivation.recentDurationsMs.shift();
        }
        examMotivation.roundElapsedMs += raw;
    } else if (raw > 60000) {
        examMotivation.roundElapsedMs += getAverageExamCardMs() || 15000;
    } else if (raw > 0) {
        examMotivation.roundElapsedMs += raw;
    }
}

function formatDurationShort(ms) {
    const totalSec = Math.max(0, Math.round((ms || 0) / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return mins > 0 ? `${hrs}시간 ${mins}분` : `${hrs}시간`;
    if (mins > 0) return secs > 0 ? `${mins}분 ${secs}초` : `${mins}분`;
    return `${secs}초`;
}

function computeExamPaceEstimate(session) {
    if (!session) return null;
    const avgMs = getAverageExamCardMs();
    if (!avgMs) return null;

    const remainingPrimary = Math.max(0, session.dailyQuota - session.primaryCompleted);
    const pendingRetries = getPendingRetryCount(session);
    const totalAttempts = (session.todayKnown || 0) + (session.todayUnknown || 0);
    const errRate = Math.min(0.45, ((session.todayUnknown || 0) + 1) / (totalAttempts + 5));
    const estRemaining = remainingPrimary > 0
        ? Math.ceil(remainingPrimary * (1 + errRate)) + pendingRetries
        : Math.max(1, pendingRetries);
    const etaMs = estRemaining * avgMs;
    const finishDate = new Date(Date.now() + etaMs);
    const finishTimeStr = `${String(finishDate.getHours()).padStart(2, '0')}:${String(finishDate.getMinutes()).padStart(2, '0')}`;

    const totalMins = Math.round(etaMs / 60000);
    let etaLabel = '';
    if (etaMs < 60000) {
        etaLabel = '1분 미만 남음';
    } else if (totalMins < 60) {
        etaLabel = `약 ${totalMins}분 남음`;
    } else {
        const hrs = Math.floor(totalMins / 60);
        const mins = totalMins % 60;
        etaLabel = mins > 0 ? `약 ${hrs}시간 ${mins}분 남음` : `약 ${hrs}시간 남음`;
    }

    return {
        avgSec: Math.round((avgMs / 1000) * 10) / 10,
        etaMs,
        etaLabel,
        finishTimeStr,
        estRemaining
    };
}

function getExamPaceLiveText(session) {
    const pace = computeExamPaceEstimate(session);
    if (!pace) return '';
    return pace.etaMs < 60000
        ? '오늘 목표 1분 미만 남음'
        : `오늘 목표 ${pace.etaLabel} (${pace.finishTimeStr} 예상)`;
}

function stopExamPaceAlternator() {
    if (examPaceAlternatorTimer) {
        clearTimeout(examPaceAlternatorTimer);
        examPaceAlternatorTimer = null;
    }
}

function updateExamPaceLiveSlot() {
    const paceLiveEl = document.getElementById('examPaceLive');
    if (!paceLiveEl) return;
    const paceText = examSession ? getExamPaceLiveText(examSession) : '';
    const cheerText = (examMotivation && examMotivation.activeCheerMessage) ? examMotivation.activeCheerMessage : '';

    if (paceText && cheerText) {
        const showCheer = examPaceDisplayMode === 'cheer';
        paceLiveEl.textContent = showCheer ? cheerText : paceText;
        paceLiveEl.classList.toggle('is-cheer', showCheer);
    } else if (cheerText) {
        paceLiveEl.textContent = cheerText;
        paceLiveEl.classList.add('is-cheer');
    } else if (paceText) {
        paceLiveEl.textContent = paceText;
        paceLiveEl.classList.remove('is-cheer');
    } else {
        paceLiveEl.textContent = '';
        paceLiveEl.classList.remove('is-cheer');
    }
}

function scheduleNextExamPaceToggle() {
    stopExamPaceAlternator();
    const delay = examPaceDisplayMode === 'cheer' ? EXAM_CHEER_DISPLAY_MS : EXAM_PACE_DISPLAY_MS;
    examPaceAlternatorTimer = setTimeout(() => {
        examPaceAlternatorTimer = null;
        const studyView = document.getElementById('studyView');
        const isStudyVisible = Boolean(studyView && studyView.style.display === 'block' && studyMode === 'exam' && examSession);
        if (!isStudyVisible) return;

        if (examPaceDisplayMode === 'cheer') {
            examPaceDisplayMode = 'pace';
        } else {
            examPaceDisplayMode = 'cheer';
            if (examMotivation) {
                examMotivation.activeCheerMessage = pickRandomExamCheerQuote();
            }
        }
        updateExamPaceLiveSlot();

        const paceText = getExamPaceLiveText(examSession);
        if (paceText && EXAM_CHEER_QUOTES.length > 0) {
            scheduleNextExamPaceToggle();
        }
    }, delay);
}

function syncExamPaceAlternator(forceMode) {
    if (forceMode === 'cheer' || forceMode === 'pace') {
        examPaceDisplayMode = forceMode;
    }
    const studyView = document.getElementById('studyView');
    const isStudyVisible = Boolean(studyView && studyView.style.display === 'block' && studyMode === 'exam' && examSession);
    const paceText = isStudyVisible ? getExamPaceLiveText(examSession) : '';
    const canAlternate = Boolean(isStudyVisible && paceText && EXAM_CHEER_QUOTES.length > 0);

    if (!canAlternate) {
        stopExamPaceAlternator();
    } else if (forceMode || !examPaceAlternatorTimer) {
        scheduleNextExamPaceToggle();
    }
    updateExamPaceLiveSlot();
}

function formatExamRoundChipText(session) {
    if (!window.FlashcardsExam || !session) return '';
    const plan = window.FlashcardsExam.computeRoundPlan(session.dailyQuota, session.todayKnown);
    if (plan.totalRounds > 1) {
        return plan.isAllDone
            ? `마무리 복습 · ${session.todayKnown}/${session.dailyQuota} (100%)`
            : `세트 ${plan.roundNumber}/${plan.totalRounds} · ${plan.inRoundDone}/${plan.inRoundTarget} (${plan.inRoundPct}%)`;
    }
    return `오늘 ${session.todayKnown}/${session.dailyQuota} (${plan.overallPct}%)`;
}

function renderExamRoundProgress() {
    if (!window.FlashcardsExam || !examSession) return;
    const normalProgressBar = document.getElementById('normalProgressBar');
    const examRoundProgress = document.getElementById('examRoundProgress');
    const barFillEl = document.getElementById('examRoundBarFill');

    if (normalProgressBar) normalProgressBar.style.display = 'none';
    if (examRoundProgress) examRoundProgress.style.display = 'flex';

    const plan = window.FlashcardsExam.computeRoundPlan(examSession.dailyQuota, examSession.todayKnown);

    if (examJustTriggeredCheer) {
        examJustTriggeredCheer = false;
        syncExamPaceAlternator('cheer');
    } else {
        syncExamPaceAlternator();
    }

    if (barFillEl) {
        barFillEl.style.width = `${plan.isAllDone ? 100 : plan.inRoundPct}%`;
    }
}

function showExamFeedbackToast(message, variant, durationMs) {
    const toast = document.getElementById('examStageToast');
    if (!toast) return;
    toast.textContent = message;
    toast.className = `exam-stage-toast is-${variant || 'stage'}`;
    toast.style.display = 'block';
    if (examStageToastTimer) clearTimeout(examStageToastTimer);
    examStageToastTimer = setTimeout(() => {
        toast.style.display = 'none';
    }, durationMs || 2600);
}

function showExamStageToast(newStage) {
    showExamFeedbackToast(
        `🎉 80% 도달! 단계 ${newStage}/${examSettings.targetReps}로 진입했습니다 (뒤처진 카드부터 우선 출제)`,
        'stage',
        4200
    );
}

function openExamCheckpointModal(completedRoundNumber, plan) {
    const modal = document.getElementById('examCheckpointModal');
    if (!modal || !examSession || !examMotivation || !window.FlashcardsExam) return;

    const pace = computeExamPaceEstimate(examSession);
    const rKnown = examMotivation.roundKnown || 0;
    const rUnknown = examMotivation.roundUnknown || 0;
    const rTotal = rKnown + rUnknown;
    const rElapsed = examMotivation.roundElapsedMs || 0;
    const ratio = examSession.todayKnown / Math.max(1, examSession.dailyQuota);

    const titleEl = document.getElementById('examCheckpointTitle');
    const subtitleEl = document.getElementById('examCheckpointSubtitle');
    const segsEl = document.getElementById('examCheckpointSegments');
    const accEl = document.getElementById('examCpAccuracy');
    const accSubEl = document.getElementById('examCpAccuracySub');
    const durEl = document.getElementById('examCpDuration');
    const durSubEl = document.getElementById('examCpDurationSub');
    const etaEl = document.getElementById('examCpEta');
    const etaSubEl = document.getElementById('examCpEtaSub');
    const growthEl = document.getElementById('examCpGrowth');
    const growthSubEl = document.getElementById('examCpGrowthSub');

    if (titleEl) {
        titleEl.textContent = `🏁 세트 ${completedRoundNumber} / ${plan.totalRounds} 완료! (${examSession.todayKnown} / ${examSession.dailyQuota}장)`;
    }
    if (subtitleEl) {
        if (completedRoundNumber === plan.totalRounds - 1) {
            subtitleEl.textContent = '마지막 1세트 남음 · 스퍼트 구간 진입';
        } else if (ratio >= 0.74) {
            subtitleEl.textContent = '3/4 돌파 · 끝이 바로 눈앞';
        } else if (ratio >= 0.49) {
            subtitleEl.textContent = '절반 돌파 · 이제 내리막 구간';
        } else if (ratio >= 0.24) {
            subtitleEl.textContent = '1/4 돌파 · 좋은 리듬 유지 중';
        } else {
            subtitleEl.textContent = '이번 세트 완료 · 잠깐 숨 고르고 다음 세트로 이동';
        }
    }
    if (segsEl) {
        let html = '';
        for (let i = 0; i < plan.totalRounds; i++) {
            if (i === completedRoundNumber - 1) {
                html += '<span class="exam-round-seg is-done is-just-completed"></span>';
            } else if (i < completedRoundNumber) {
                html += '<span class="exam-round-seg is-done"></span>';
            } else {
                html += '<span class="exam-round-seg"></span>';
            }
        }
        segsEl.innerHTML = html;
    }

    const acc = rTotal > 0 ? Math.round((rKnown / rTotal) * 100) : 100;
    if (accEl) accEl.textContent = `${acc}%`;
    if (accSubEl) accSubEl.textContent = `맞춤 ${rKnown} · 틀림 ${rUnknown}`;

    if (durEl) durEl.textContent = formatDurationShort(rElapsed);
    if (durSubEl) durSubEl.textContent = rTotal > 0 ? `장당 ${(rElapsed / 1000 / rTotal).toFixed(1)}초` : '-';

    if (pace) {
        if (etaEl) etaEl.textContent = pace.etaLabel.replace(' 남음', '');
        if (etaSubEl) etaSubEl.textContent = `${pace.finishTimeStr} 완료 예상`;
    } else {
        const remain = Math.max(0, examSession.dailyQuota - examSession.todayKnown);
        if (etaEl) etaEl.textContent = `${remain}장 남음`;
        if (etaSubEl) etaSubEl.textContent = '페이스 계산 중';
    }

    const remainCards = Math.max(0, examSession.dailyQuota - examSession.todayKnown);
    if (growthEl) {
        growthEl.textContent = `${plan.overallPct}%`;
    }
    if (growthSubEl) {
        growthSubEl.textContent = `${examSession.todayKnown}/${examSession.dailyQuota}장 · ${examMotivation.masteredTodayCount > 0 ? `완전정복 +${examMotivation.masteredTodayCount}장` : `남은 ${remainCards}장`}`;
    }

    // Reset current round counters and start next set with estimated finish time first
    examMotivation.roundKnown = 0;
    examMotivation.roundUnknown = 0;
    examMotivation.roundElapsedMs = 0;
    examMotivation.lastCheerKey = completedRoundNumber * 100 + 80;
    examMotivation.activeCheerMessage = '';
    examPaceDisplayMode = 'pace';
    examJustTriggeredCheer = false;
    stopExamPaceAlternator();

    updateExamSaveStatus();
    examCheckpointOpenedAt = Date.now();
    if (typeof modal.showModal === 'function') {
        modal.showModal();
    } else {
        modal.setAttribute('open', '');
    }
    const btnContinue = document.getElementById('btnExamCheckpointContinue');
    if (btnContinue) btnContinue.focus();
}

function initExamCheckpointListeners() {
    const modal = document.getElementById('examCheckpointModal');
    const btnClose = document.getElementById('btnCloseExamCheckpoint');
    const btnSave = document.getElementById('btnExamCheckpointSave');
    const btnContinue = document.getElementById('btnExamCheckpointContinue');

    const closeModal = () => {
        if (!modal) return;
        if (typeof modal.close === 'function') {
            modal.close();
        } else {
            modal.removeAttribute('open');
        }
    };

    if (btnClose) btnClose.addEventListener('click', closeModal);
    if (btnContinue) btnContinue.addEventListener('click', closeModal);
    if (btnSave) {
        btnSave.addEventListener('click', async () => {
            await handleSaveExamFile();
        });
    }

    if (modal) {
        modal.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                if (Date.now() - examCheckpointOpenedAt < 250) {
                    e.preventDefault();
                    return;
                }
                const active = document.activeElement;
                if (active !== btnSave && active !== btnClose) {
                    e.preventDefault();
                    closeModal();
                }
            }
        });

        modal.addEventListener('close', () => {
            if (examPendingCheckpointTransition) {
                examPendingCheckpointTransition = false;
                renderCurrentExamCard();
                scrollStudyViewIntoViewIfNeeded();
            } else if (examMotivation) {
                examMotivation.cardShownAt = Date.now();
            }
        });

        // Fallback for browsers without <dialog closedby="any">
        if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
            modal.addEventListener('click', (event) => {
                if (event.target !== modal) return;
                const rect = modal.getBoundingClientRect();
                const inside = (
                    rect.top <= event.clientY &&
                    event.clientY <= rect.top + rect.height &&
                    rect.left <= event.clientX &&
                    event.clientX <= rect.left + rect.width
                );
                if (!inside) closeModal();
            });
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            stopExamPaceAlternator();
            return;
        }
        if (!examMotivation) return;
        const studyView = document.getElementById('studyView');
        if (!studyView || studyView.style.display !== 'block') return;
        const anyOpen = ['guideModal', 'searchCardsModal', 'deleteCardConfirmModal', 'editCardModal', 'examCheckpointModal']
            .some(id => {
                const el = document.getElementById(id);
                return Boolean(el && el.open);
            });
        if (!anyOpen) {
            examMotivation.cardShownAt = Date.now();
            syncExamPaceAlternator();
        }
    });
}

function renderCurrentExamCard() {
    if (!window.FlashcardsExam || !examSession || !examSession.currentItem) {
        showExamStats();
        return;
    }

    const item = examSession.currentItem;
    const card = examCards.find(c => c.id === item.cardId);
    if (!card) {
        examSession.currentItem = window.FlashcardsExam.pickNextItem(examCards, examSettings, examSession);
        if (!examSession.currentItem) {
            showExamStats();
            return;
        }
        renderCurrentExamCard();
        return;
    }

    ensureExamMotivation();
    if (examMotivation) {
        examMotivation.cardShownAt = Date.now();
    }

    // Header & Progress
    const progressEl = document.getElementById('progressText');
    if (progressEl) {
        progressEl.textContent = item.isRetry
            ? `🔁 복습 · ${examSession.todayKnown} / ${examSession.dailyQuota}`
            : `${examSession.todayKnown} / ${examSession.dailyQuota}`;
    }
    const progressPct = Math.min(100, (examSession.todayKnown / Math.max(1, examSession.dailyQuota)) * 100);
    document.getElementById('progressBarFill').style.width = `${progressPct}%`;
    renderExamRoundProgress();

    // Exam Study Banner (single source of truth)
    refreshExamStudyBanner();

    // Reset flip & hide feedback buttons on front face
    const cardInner = document.getElementById('cardInner');
    if (cardInner) cardInner.classList.remove('flipped');
    updateFeedbackControlsVisibility();

    const flashcardEl = document.getElementById('flashcard');
    const studyViewEl = document.getElementById('studyView');
    const cardBackEl = document.querySelector('#cardInner .card-back');
    const isImageCard = hasRichContent(card.question) || hasRichContent(card.answer) || hasRichContent(card.explanation);

    if (flashcardEl) {
        flashcardEl.classList.add('is-exam-card');
        flashcardEl.classList.toggle('has-image-card', isImageCard);
        flashcardEl.classList.remove('no-back-answer');
    }
    if (studyViewEl) studyViewEl.classList.toggle('study-has-image', isImageCard);
    if (cardBackEl) {
        cardBackEl.classList.remove('card-back-only-2', 'card-back-image-only');
    }

    // Meta chips on Front & Back (left: stats, right: subject name on same row)
    const leftPills = `
        ${item.isRetry ? '<span class="exam-meta-pill is-retry">🔁 복습 재출제</span>' : ''}
        <span class="exam-meta-pill">출제 ${card.shownCount}</span>
        <span class="exam-meta-pill">맞춤 ${card.correctCount}/${examSettings.targetReps} (${card.goalRate}%)</span>
    `;
    const subjectPill = card.subject
        ? `<span class="exam-meta-pill is-subject">${escapeHtml(card.subject)}</span>`
        : '';
    const metaHtml = `<div class="exam-card-meta-left">${leftPills}</div>${subjectPill}`;
    const frontMeta = document.getElementById('examCardFrontMeta');
    const backMeta = document.getElementById('examCardBackMeta');
    if (frontMeta) {
        frontMeta.style.display = 'flex';
        frontMeta.innerHTML = metaHtml;
    }
    if (backMeta) {
        backMeta.style.display = 'flex';
        backMeta.innerHTML = metaHtml;
    }

    // Front Face: Question (no MCQ answer highlight)
    const frontTitle = document.getElementById('cardFrontTitle');
    const frontSentence = document.getElementById('cardFrontSentence');
    if (frontTitle) {
        frontTitle.innerHTML = window.FlashcardsExam.renderExamQuestionHtml(
            card.question,
            card.answer,
            false,
            renderMarkdownAndMath,
            renderInlineMarkdownAndHtml
        );
        renderKaTeXInElement(frontTitle);
    }
    if (frontSentence) {
        frontSentence.style.display = 'none';
        frontSentence.innerHTML = '';
    }

    // Back Face: Question (MCQ correct option highlighted in red + bold + ✔) + Answer + Explanation
    const backHeader = document.getElementById('cardBackHeader');
    const backTerm = document.getElementById('cardBackTerm');
    const backSentence = document.getElementById('cardBackSentence');
    const meaningDiv = document.getElementById('cardBackMeaning');

    if (backHeader) {
        backHeader.style.display = 'block';
        backHeader.style.borderBottom = '';
    }
    if (backTerm) {
        backTerm.innerHTML = window.FlashcardsExam.renderExamQuestionHtml(
            card.question,
            card.answer,
            true,
            renderMarkdownAndMath,
            renderInlineMarkdownAndHtml
        );
        renderKaTeXInElement(backTerm);
    }
    if (backSentence) {
        backSentence.style.display = 'none';
        backSentence.innerHTML = '';
    }

    if (meaningDiv) {
        const mcqCheck = window.FlashcardsExam.parseMcqQuestion(card.question, card.answer);
        const hasHighlightedChoice = mcqCheck.isMcq && mcqCheck.options.some(o => o.isCorrect);
        const answerHtml = (!hasHighlightedChoice && card.answer)
            ? `<div class="exam-back-answer"><span class="exam-section-tag is-answer">정답</span><div class="exam-answer-content">${renderInlineMarkdownAndHtml(card.answer)}</div></div>`
            : '';
        const explanationHtml = card.explanation
            ? `<div class="exam-back-explanation"><span class="exam-section-tag is-exp">해설</span><div class="exam-exp-content">${renderMarkdownAndMath(card.explanation)}</div></div>`
            : '';
        if (answerHtml || explanationHtml) {
            meaningDiv.style.display = '';
            meaningDiv.innerHTML = answerHtml + explanationHtml;
            renderKaTeXInElement(meaningDiv);
        } else {
            meaningDiv.style.display = 'none';
            meaningDiv.innerHTML = '';
            if (backHeader) backHeader.style.borderBottom = 'none';
        }
    }

    // Navigation buttons: hide Prev/Next, show Undo & Save
    const btnPrevEl = document.getElementById('btnPrev');
    const btnNextEl = document.getElementById('btnNext');
    const btnUndoEl = document.getElementById('btnUndoExam');
    const btnSearchStudyEl = document.getElementById('btnSearchExamInStudy');
    const btnSaveStudyEl = document.getElementById('btnSaveExamInStudy');
    if (btnPrevEl) btnPrevEl.style.display = 'none';
    if (btnNextEl) btnNextEl.style.display = 'none';
    if (btnUndoEl) {
        btnUndoEl.style.display = 'inline-flex';
        btnUndoEl.disabled = examUndoStack.length === 0;
    }
    if (btnSearchStudyEl) {
        btnSearchStudyEl.style.display = 'inline-flex';
    }
    if (btnSaveStudyEl) {
        btnSaveStudyEl.style.display = 'inline-flex';
    }
}

// 10. Card Edit Modal Controller
const EDIT_FORMAT_SPECS = {
    bold: { open: '<b>', close: '</b>' },
    underline: { open: '<u>', close: '</u>' },
    math: { open: '$', close: '$' }
};
const EDIT_FORMAT_SHORTCUT_CODES = {
    KeyB: 'bold',
    KeyU: 'underline',
    KeyK: 'math'
};
const EDIT_FORMAT_SHORTCUT_KEYS = {
    b: 'bold',
    u: 'underline',
    k: 'math'
};
const EDIT_FIELD_IDS = ['editCardSubject', 'editCardQuestion', 'editCardAnswer', 'editCardExplanation'];
let lastEditSelection = { el: null, start: 0, end: 0 };
let pendingFormatSelection = null;
let editFormatMirrorEl = null;
let editFormatPopoverRaf = 0;
let isMouseSelectingInEditField = false;
let suppressPopoverHideUntil = 0;

function isEditFieldElement(el) {
    return Boolean(el && EDIT_FIELD_IDS.includes(el.id));
}

function captureEditSelection(el) {
    if (!isEditFieldElement(el) || typeof el.selectionStart !== 'number') return;
    lastEditSelection = {
        el,
        start: el.selectionStart,
        end: typeof el.selectionEnd === 'number' ? el.selectionEnd : el.selectionStart
    };
    updateEditFormatPopover();
}

function getEditSelectionCoords(el, start, end) {
    if (!el || typeof el.value !== 'string') return null;
    if (!editFormatMirrorEl) {
        editFormatMirrorEl = document.createElement('div');
        editFormatMirrorEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(editFormatMirrorEl);
    }
    const mirror = editFormatMirrorEl;
    const cs = window.getComputedStyle(el);
    const isTextarea = el.tagName === 'TEXTAREA';
    const borderL = parseFloat(cs.borderLeftWidth) || 0;
    const borderR = parseFloat(cs.borderRightWidth) || 0;
    const borderT = parseFloat(cs.borderTopWidth) || 0;
    const borderB = parseFloat(cs.borderBottomWidth) || 0;

    Object.assign(mirror.style, {
        position: 'fixed',
        top: '-9999px',
        left: '-9999px',
        visibility: 'hidden',
        pointerEvents: 'none',
        boxSizing: 'border-box',
        width: `${el.clientWidth + borderL + borderR}px`,
        height: 'auto',
        overflow: 'hidden',
        whiteSpace: isTextarea ? 'pre-wrap' : 'pre',
        overflowWrap: isTextarea ? (cs.overflowWrap || 'break-word') : 'normal',
        wordBreak: isTextarea ? (cs.wordBreak || 'normal') : 'normal',
        fontFamily: cs.fontFamily,
        fontSize: cs.fontSize,
        fontWeight: cs.fontWeight,
        fontStyle: cs.fontStyle,
        fontVariant: cs.fontVariant,
        letterSpacing: cs.letterSpacing,
        wordSpacing: cs.wordSpacing,
        lineHeight: cs.lineHeight,
        textTransform: cs.textTransform,
        textIndent: cs.textIndent,
        textAlign: cs.textAlign,
        direction: cs.direction,
        tabSize: cs.tabSize,
        paddingTop: cs.paddingTop,
        paddingRight: cs.paddingRight,
        paddingBottom: cs.paddingBottom,
        paddingLeft: cs.paddingLeft,
        borderTopWidth: `${borderT}px`,
        borderRightWidth: `${borderR}px`,
        borderBottomWidth: `${borderB}px`,
        borderLeftWidth: `${borderL}px`,
        borderStyle: 'solid'
    });

    const value = el.value;
    const before = value.slice(0, start);
    const selected = value.slice(start, end);
    const after = value.slice(end) + '\u200b';

    mirror.textContent = '';
    mirror.appendChild(document.createTextNode(before));
    const span = document.createElement('span');
    span.dataset.sel = '1';
    span.textContent = selected || '\u200b';
    mirror.appendChild(span);
    mirror.appendChild(document.createTextNode(after));

    const mirrorRect = mirror.getBoundingClientRect();
    const rects = span.getClientRects();
    if (!rects || rects.length === 0) return null;

    const firstRect = rects[0];
    const lastRect = rects[rects.length - 1];
    const fieldRect = el.getBoundingClientRect();

    let relTop = firstRect.top - mirrorRect.top - el.scrollTop;
    let relBottom = lastRect.bottom - mirrorRect.top - el.scrollTop;
    let relFirstBottom = firstRect.bottom - mirrorRect.top - el.scrollTop;
    let relLeft = firstRect.left - mirrorRect.left - el.scrollLeft;
    let relRight = firstRect.right - mirrorRect.left - el.scrollLeft;

    // Single-line <input> vertically centers its text inside its box
    if (!isTextarea) {
        const innerHeight = el.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
        const lineBoxHeight = Math.max(firstRect.height, parseFloat(cs.lineHeight) || firstRect.height);
        const verticalCenterOffset = Math.max(0, (innerHeight - lineBoxHeight) / 2);
        relTop += verticalCenterOffset;
        relBottom += verticalCenterOffset;
        relFirstBottom += verticalCenterOffset;
    }

    const top = fieldRect.top + relTop;
    const bottom = fieldRect.top + relBottom;
    const firstBottom = fieldRect.top + relFirstBottom;
    const left = fieldRect.left + relLeft;
    const right = fieldRect.left + relRight;

    // Hide popover if selection is scrolled completely out of the field's visible area
    if (bottom <= fieldRect.top + 2 || top >= fieldRect.bottom - 2) {
        return null;
    }

    const clampedLeft = Math.max(fieldRect.left, Math.min(left, fieldRect.right));
    const clampedRight = Math.max(clampedLeft, Math.min(right, fieldRect.right));
    const visibleTop = Math.max(fieldRect.top, top);
    const visibleBottom = Math.min(fieldRect.bottom, bottom);
    const centerX = (clampedLeft + clampedRight) / 2;

    return {
        top: visibleTop,
        bottom: visibleBottom,
        firstBottom: Math.min(fieldRect.bottom, firstBottom),
        left: clampedLeft,
        right: clampedRight,
        centerX,
        fieldRect
    };
}

function hideEditFormatPopover() {
    const popover = document.getElementById('editFormatPopover');
    if (popover) {
        popover.hidden = true;
        popover.classList.remove('is-below');
    }
}

function scheduleEditFormatPopoverUpdate() {
    if (editFormatPopoverRaf) return;
    editFormatPopoverRaf = window.requestAnimationFrame(() => {
        editFormatPopoverRaf = 0;
        updateEditFormatPopover();
    });
}

function updateEditFormatPopover() {
    const modal = document.getElementById('editCardModal');
    const popover = document.getElementById('editFormatPopover');
    if (!modal || !popover) return;

    if (!modal.open) {
        hideEditFormatPopover();
        return;
    }

    if (isMouseSelectingInEditField) {
        return;
    }

    let sel = null;
    const active = document.activeElement;
    if (isEditFieldElement(active) && typeof active.selectionStart === 'number') {
        sel = {
            el: active,
            start: active.selectionStart,
            end: typeof active.selectionEnd === 'number' ? active.selectionEnd : active.selectionStart
        };
    } else if (Date.now() < suppressPopoverHideUntil && isEditFieldElement(lastEditSelection.el)) {
        sel = lastEditSelection;
    }

    const hasEl = Boolean(sel && isEditFieldElement(sel.el));
    const start = hasEl ? Math.max(0, Math.min(sel.start, sel.el.value.length)) : 0;
    const end = hasEl ? Math.max(start, Math.min(sel.end, sel.el.value.length)) : 0;
    const hasSelection = hasEl && end > start;

    if (!hasSelection) {
        if (Date.now() >= suppressPopoverHideUntil) {
            hideEditFormatPopover();
        }
        return;
    }

    popover.querySelectorAll('[data-format]').forEach((btn) => {
        const spec = EDIT_FORMAT_SPECS[btn.dataset.format];
        const isActive = Boolean(spec && getWrapState(sel.el.value, start, end, spec) !== null);
        btn.classList.toggle('is-active', isActive);
    });

    const coords = getEditSelectionCoords(sel.el, start, end);
    if (!coords) {
        hideEditFormatPopover();
        return;
    }

    popover.hidden = false;
    popover.classList.remove('is-below');

    const popRect = popover.getBoundingClientRect();
    const vv = window.visualViewport;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvLeft = vv ? vv.offsetLeft : 0;
    const vvWidth = vv ? vv.width : window.innerWidth;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const margin = 8;

    const isCoarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const gapAbove = isCoarse ? 26 : 12;

    let top = coords.top - popRect.height - gapAbove;
    let isBelow = false;

    if (top < vvTop + margin) {
        if (!isCoarse) {
            const belowTop = coords.bottom + 12;
            if (belowTop + popRect.height <= vvTop + vvHeight - margin) {
                top = belowTop;
                isBelow = true;
            } else {
                top = Math.max(vvTop + margin, Math.min(belowTop, vvTop + vvHeight - popRect.height - margin));
                isBelow = true;
            }
        } else {
            // Keep above selection region on mobile to avoid colliding with iOS native callout menu below
            top = vvTop + margin;
            isBelow = false;
        }
    }

    const maxTop = vvTop + vvHeight - popRect.height - margin;
    if (top > maxTop) {
        top = Math.max(vvTop + margin, maxTop);
    }

    const minLeft = vvLeft + margin;
    const maxLeft = Math.max(minLeft, vvLeft + vvWidth - popRect.width - margin);
    const left = Math.max(minLeft, Math.min(coords.centerX - popRect.width / 2, maxLeft));

    const arrowLeft = Math.max(16, Math.min(coords.centerX - left, Math.max(16, popRect.width - 16)));

    popover.style.top = `${Math.round(top)}px`;
    popover.style.left = `${Math.round(left)}px`;
    popover.style.setProperty('--arrow-left', `${Math.round(arrowLeft)}px`);
    popover.classList.toggle('is-below', isBelow);
}

function getWrapState(value, start, end, spec) {
    if (!spec) return null;
    const openLen = spec.open.length;
    const closeLen = spec.close.length;

    if (
        start >= openLen &&
        value.slice(start - openLen, start) === spec.open &&
        value.slice(end, end + closeLen) === spec.close
    ) {
        return 'outside';
    }

    if (end > start) {
        const selected = value.slice(start, end);
        if (
            selected.length >= openLen + closeLen &&
            selected.startsWith(spec.open) &&
            selected.endsWith(spec.close)
        ) {
            const inner = selected.slice(openLen, selected.length - closeLen);
            if (!inner.includes(spec.close)) {
                return 'inside';
            }
        }
    }

    return null;
}

function applyEditFormat(formatKey) {
    const spec = EDIT_FORMAT_SPECS[formatKey];
    if (!spec) return;

    let target = null;
    const active = document.activeElement;
    if (isEditFieldElement(active) && typeof active.selectionStart === 'number' && active.selectionEnd > active.selectionStart) {
        target = { el: active, start: active.selectionStart, end: active.selectionEnd };
    } else if (
        pendingFormatSelection &&
        (Date.now() - pendingFormatSelection.ts) < 1200 &&
        isEditFieldElement(pendingFormatSelection.el)
    ) {
        target = {
            el: pendingFormatSelection.el,
            start: pendingFormatSelection.start,
            end: pendingFormatSelection.end
        };
    } else if (isEditFieldElement(active) && typeof active.selectionStart === 'number') {
        target = {
            el: active,
            start: active.selectionStart,
            end: typeof active.selectionEnd === 'number' ? active.selectionEnd : active.selectionStart
        };
    } else if (isEditFieldElement(lastEditSelection.el)) {
        target = {
            el: lastEditSelection.el,
            start: lastEditSelection.start,
            end: lastEditSelection.end
        };
    } else {
        const fallback = document.getElementById('editCardQuestion');
        if (!fallback) return;
        const len = fallback.value.length;
        target = { el: fallback, start: len, end: len };
    }

    pendingFormatSelection = null;

    const el = target.el;
    const value = el.value;
    const start = Math.max(0, Math.min(target.start, value.length));
    const end = Math.max(start, Math.min(target.end, value.length));
    const selected = value.slice(start, end);
    const wrapState = getWrapState(value, start, end, spec);
    const openLen = spec.open.length;
    const closeLen = spec.close.length;

    let replaceStart = start;
    let replaceEnd = end;
    let replacement = '';
    let newStart = start;
    let newEnd = end;

    if (start === end) {
        if (wrapState === 'outside') {
            replaceStart = start - openLen;
            replaceEnd = end + closeLen;
            replacement = '';
            newStart = start - openLen;
            newEnd = newStart;
        } else {
            replacement = spec.open + spec.close;
            newStart = start + openLen;
            newEnd = newStart;
        }
    } else if (wrapState === 'outside') {
        replaceStart = start - openLen;
        replaceEnd = end + closeLen;
        replacement = selected;
        newStart = start - openLen;
        newEnd = end - openLen;
    } else if (wrapState === 'inside') {
        const inner = selected.slice(openLen, selected.length - closeLen);
        replacement = inner;
        newStart = start;
        newEnd = start + inner.length;
    } else {
        replacement = spec.open + selected + spec.close;
        newStart = start + openLen;
        newEnd = end + openLen;
    }

    const prevScrollTop = el.scrollTop;
    if (typeof el.setRangeText === 'function') {
        el.setRangeText(replacement, replaceStart, replaceEnd, 'preserve');
    } else {
        el.value = value.slice(0, replaceStart) + replacement + value.slice(replaceEnd);
    }

    try {
        el.focus({ preventScroll: true });
    } catch (_) {
        el.focus();
    }
    if (typeof el.setSelectionRange === 'function') {
        el.setSelectionRange(newStart, newEnd);
    }
    el.scrollTop = prevScrollTop;

    el.dispatchEvent(new Event('input', { bubbles: true }));
    lastEditSelection = { el, start: newStart, end: newEnd };
    updateEditFormatPopover();
}

function initEditCardModalListeners() {
    const modal = document.getElementById('editCardModal');
    const btnClose = document.getElementById('btnCloseEditCard');
    const btnCancel = document.getElementById('btnCancelEditCard');
    const btnApply = document.getElementById('btnApplyEditCard');
    const popover = document.getElementById('editFormatPopover');
    const editFormBody = modal ? modal.querySelector('.edit-card-form') : null;

    if (btnClose) btnClose.addEventListener('click', closeEditCardModal);
    if (btnCancel) btnCancel.addEventListener('click', closeEditCardModal);
    if (btnApply) btnApply.addEventListener('click', applyEditCard);

    EDIT_FIELD_IDS.forEach((id) => {
        const field = document.getElementById(id);
        if (!field) return;
        field.addEventListener('pointerdown', (event) => {
            if (event.pointerType === 'mouse') {
                isMouseSelectingInEditField = true;
            }
        });
        ['mouseup', 'touchend', 'keyup', 'select', 'input'].forEach((evt) => {
            field.addEventListener(evt, () => {
                isMouseSelectingInEditField = false;
                captureEditSelection(field);
            });
        });
        field.addEventListener('scroll', () => {
            scheduleEditFormatPopoverUpdate();
        }, { passive: true });
        field.addEventListener('blur', () => {
            setTimeout(() => {
                if (Date.now() <= suppressPopoverHideUntil) return;
                const active = document.activeElement;
                if (isEditFieldElement(active)) return;
                if (popover && popover.contains(active)) return;
                hideEditFormatPopover();
            }, 120);
        });
    });

    document.addEventListener('mouseup', () => {
        if (isMouseSelectingInEditField) {
            isMouseSelectingInEditField = false;
            scheduleEditFormatPopoverUpdate();
        }
    });

    document.addEventListener('selectionchange', () => {
        if (!modal || !modal.open) return;
        if (isEditFieldElement(document.activeElement)) {
            captureEditSelection(document.activeElement);
        } else if (Date.now() > suppressPopoverHideUntil) {
            hideEditFormatPopover();
        }
    });

    const onViewportOrScrollChange = () => {
        if (modal && modal.open && popover && !popover.hidden) {
            scheduleEditFormatPopoverUpdate();
        }
    };
    if (editFormBody) {
        editFormBody.addEventListener('scroll', onViewportOrScrollChange, { passive: true });
    }
    window.addEventListener('resize', onViewportOrScrollChange, { passive: true });
    window.addEventListener('scroll', onViewportOrScrollChange, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', onViewportOrScrollChange, { passive: true });
        window.visualViewport.addEventListener('scroll', onViewportOrScrollChange, { passive: true });
    }

    if (popover) {
        popover.querySelectorAll('.edit-format-btn').forEach((btn) => {
            btn.addEventListener('mousedown', (event) => {
                event.preventDefault();
            });
            btn.addEventListener('pointerdown', (event) => {
                suppressPopoverHideUntil = Date.now() + 400;
                const active = document.activeElement;
                if (isEditFieldElement(active) && typeof active.selectionStart === 'number') {
                    pendingFormatSelection = {
                        el: active,
                        start: active.selectionStart,
                        end: typeof active.selectionEnd === 'number' ? active.selectionEnd : active.selectionStart,
                        ts: Date.now()
                    };
                } else if (isEditFieldElement(lastEditSelection.el)) {
                    pendingFormatSelection = {
                        el: lastEditSelection.el,
                        start: lastEditSelection.start,
                        end: lastEditSelection.end,
                        ts: Date.now()
                    };
                }
                if (event.pointerType !== 'touch') {
                    event.preventDefault();
                }
            });
            btn.addEventListener('click', (event) => {
                event.preventDefault();
                applyEditFormat(btn.dataset.format);
            });
        });
    }

    if (modal) {
        modal.addEventListener('close', hideEditFormatPopover);
        modal.addEventListener('keydown', (event) => {
            if (!modal.open || !popover || popover.hidden) return;
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;

            const formatKey = EDIT_FORMAT_SHORTCUT_CODES[event.code]
                || (typeof event.key === 'string' ? EDIT_FORMAT_SHORTCUT_KEYS[event.key.toLowerCase()] : undefined);
            if (!formatKey) return;

            const active = document.activeElement;
            let sel = null;
            if (isEditFieldElement(active) && typeof active.selectionStart === 'number') {
                sel = {
                    el: active,
                    start: active.selectionStart,
                    end: typeof active.selectionEnd === 'number' ? active.selectionEnd : active.selectionStart
                };
            } else if (popover.contains(active) && isEditFieldElement(lastEditSelection.el)) {
                sel = lastEditSelection;
            }
            if (!sel || sel.end <= sel.start) return;

            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;

            const isImePending = event.isComposing || event.keyCode === 229 || event.key === 'Process';
            if (isImePending) {
                suppressPopoverHideUntil = Date.now() + 400;
                pendingFormatSelection = {
                    el: sel.el,
                    start: sel.start,
                    end: sel.end,
                    ts: Date.now()
                };
                if (typeof sel.el.blur === 'function') {
                    sel.el.blur();
                }
                setTimeout(() => {
                    applyEditFormat(formatKey);
                }, 0);
            } else {
                applyEditFormat(formatKey);
            }
        });
    }

    if (modal && typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
        modal.addEventListener('click', (event) => {
            if (event.target !== modal) return;
            const rect = modal.getBoundingClientRect();
            const isInside = (
                rect.top <= event.clientY &&
                event.clientY <= rect.top + rect.height &&
                rect.left <= event.clientX &&
                event.clientX <= rect.left + rect.width
            );
            if (!isInside) closeEditCardModal();
        });
    }
}

function openEditCardModal() {
    if (studyMode === 'exam' && window.FlashcardsExam && examSession && examSession.currentItem) {
        openEditCardModalForExamCard(examSession.currentItem.cardId, 'study-exam');
        return;
    }
    const modal = document.getElementById('editCardModal');
    if (!modal) return;
    if (!(studyList.length > 0 && currentIndex < studyList.length)) return;

    editingCardContext = { source: 'study-normal', index: currentIndex };
    wasFlippedBeforeEdit = isCardFlipped();

    const subjWrap = document.getElementById('editSubjectWrap');
    const expWrap = document.getElementById('editExplanationWrap');
    const qInput = document.getElementById('editCardQuestion');
    const aInput = document.getElementById('editCardAnswer');
    const qLabel = document.getElementById('editCardQuestionLabel');
    const aLabel = document.getElementById('editCardAnswerLabel');
    const card = studyList[currentIndex];

    if (subjWrap) subjWrap.style.display = 'none';
    if (expWrap) expWrap.style.display = 'none';
    if (qLabel) qLabel.textContent = '1면 (질문)';
    if (aLabel) aLabel.textContent = '2면 (답변)';
    if (qInput) qInput.value = card.question || '';
    if (aInput) aInput.value = card.answer || '';

    showEditCardDialog(modal, qInput);
}

function openEditCardModalForExamCard(cardId, source) {
    if (!window.FlashcardsExam || !cardId) return;
    const modal = document.getElementById('editCardModal');
    if (!modal) return;
    const card = examCards.find(c => c.id === cardId);
    if (!card) return;

    editingCardContext = { source: source || 'search-exam', cardId: card.id };
    wasFlippedBeforeEdit = source === 'study-exam' ? isCardFlipped() : false;

    const subjWrap = document.getElementById('editSubjectWrap');
    const expWrap = document.getElementById('editExplanationWrap');
    const subjInput = document.getElementById('editCardSubject');
    const qInput = document.getElementById('editCardQuestion');
    const aInput = document.getElementById('editCardAnswer');
    const expInput = document.getElementById('editCardExplanation');
    const qLabel = document.getElementById('editCardQuestionLabel');
    const aLabel = document.getElementById('editCardAnswerLabel');

    if (subjWrap) subjWrap.style.display = 'flex';
    if (expWrap) expWrap.style.display = 'flex';
    if (qLabel) qLabel.textContent = '문제';
    if (aLabel) aLabel.textContent = '정답';
    if (subjInput) subjInput.value = card.subject || '';
    if (qInput) qInput.value = card.question || '';
    if (aInput) aInput.value = card.answer || '';
    if (expInput) expInput.value = card.explanation || '';

    showEditCardDialog(modal, qInput);
}

function showEditCardDialog(modal, qInput) {
    if (typeof modal.showModal === 'function') {
        modal.showModal();
    } else {
        modal.setAttribute('open', '');
    }
    pendingFormatSelection = null;
    suppressPopoverHideUntil = 0;
    isMouseSelectingInEditField = false;
    if (qInput) {
        qInput.focus();
        lastEditSelection = {
            el: qInput,
            start: typeof qInput.selectionStart === 'number' ? qInput.selectionStart : 0,
            end: typeof qInput.selectionEnd === 'number' ? qInput.selectionEnd : 0
        };
    } else {
        lastEditSelection = { el: null, start: 0, end: 0 };
    }
    hideEditFormatPopover();
}

function closeEditCardModal() {
    const modal = document.getElementById('editCardModal');
    pendingFormatSelection = null;
    suppressPopoverHideUntil = 0;
    isMouseSelectingInEditField = false;
    editingCardContext = null;
    hideEditFormatPopover();
    if (!modal) return;
    if (typeof modal.close === 'function') {
        modal.close();
    } else {
        modal.removeAttribute('open');
    }
    if (examMotivation) {
        examMotivation.cardShownAt = Date.now();
    }
}

function remapExamUndoCardId(oldId, newId) {
    if (!oldId || !newId || oldId === newId || !Array.isArray(examUndoStack)) return;
    examUndoStack.forEach((snap) => {
        if (!snap) return;
        if (snap.cardId === oldId) snap.cardId = newId;
        const s = snap.session;
        if (!s) return;
        if (s.currentItem && s.currentItem.cardId === oldId) {
            s.currentItem.cardId = newId;
        }
        if (Array.isArray(s.retryQueue)) {
            s.retryQueue.forEach((r) => {
                if (r && r.cardId === oldId) r.cardId = newId;
            });
        }
        if (s.lastStepByCard && Object.prototype.hasOwnProperty.call(s.lastStepByCard, oldId)) {
            s.lastStepByCard[newId] = s.lastStepByCard[oldId];
            delete s.lastStepByCard[oldId];
        }
        if (s.tieBreakByCard && Object.prototype.hasOwnProperty.call(s.tieBreakByCard, oldId)) {
            s.tieBreakByCard[newId] = s.tieBreakByCard[oldId];
            delete s.tieBreakByCard[oldId];
        }
    });
}

function applyEditCard() {
    const subjInput = document.getElementById('editCardSubject');
    const qInput = document.getElementById('editCardQuestion');
    const aInput = document.getElementById('editCardAnswer');
    const expInput = document.getElementById('editCardExplanation');

    const newQ = qInput ? qInput.value.trim() : '';
    const newA = aInput ? aInput.value.trim() : '';
    if (!newQ && !newA) {
        alert('문제와 정답을 모두 비울 수 없습니다.');
        return;
    }

    const ctx = editingCardContext;
    if (ctx && (ctx.source === 'study-exam' || ctx.source === 'search-exam') && window.FlashcardsExam) {
        const oldId = ctx.cardId;
        const source = ctx.source;
        const newExp = expInput ? expInput.value.trim() : '';
        const newSubj = subjInput ? subjInput.value.trim() : '';
        const updated = window.FlashcardsExam.updateCardContent(examCards, examSession, oldId, {
            question: newQ,
            answer: newA,
            explanation: newExp,
            subject: newSubj
        });
        if (!updated) return;
        if (updated.id !== oldId) {
            remapExamUndoCardId(oldId, updated.id);
        }
        markExamDirty();
        closeEditCardModal();

        if (source === 'search-exam') {
            populateSearchSubjectFilter();
            renderExamSearchResults();
            renderExamDashboard();
            updateStartButtonCount();
            const studyView = document.getElementById('studyView');
            if (
                studyView &&
                studyView.style.display === 'block' &&
                examSession &&
                examSession.currentItem &&
                examSession.currentItem.cardId === updated.id
            ) {
                const flippedNow = isCardFlipped();
                renderCurrentExamCard();
                if (flippedNow) {
                    const cardInner = document.getElementById('cardInner');
                    if (cardInner) cardInner.classList.add('flipped');
                    updateFeedbackControlsVisibility();
                }
            }
        } else {
            renderCurrentExamCard();
            if (wasFlippedBeforeEdit) {
                const cardInner = document.getElementById('cardInner');
                if (cardInner) cardInner.classList.add('flipped');
                updateFeedbackControlsVisibility();
            }
        }
    } else if (studyList.length > 0 && currentIndex < studyList.length) {
        const idx = (ctx && ctx.source === 'study-normal') ? ctx.index : currentIndex;
        if (studyList[idx]) {
            studyList[idx].question = newQ;
            studyList[idx].answer = newA;
        }
        if (currentChunkCards[idx]) {
            currentChunkCards[idx].question = newQ;
            currentChunkCards[idx].answer = newA;
        }
        closeEditCardModal();
        renderCurrentCard();
        if (wasFlippedBeforeEdit) {
            const cardInner = document.getElementById('cardInner');
            if (cardInner) cardInner.classList.add('flipped');
            updateFeedbackControlsVisibility();
        }
    }
}

// 11. Card Search Modal Controller (Exam Mode)
function initSearchCardsModalListeners() {
    const modal = document.getElementById('searchCardsModal');
    const btnClose = document.getElementById('btnCloseSearchCards');
    const btnDone = document.getElementById('btnDoneSearchCards');
    const btnSave = document.getElementById('btnSaveExamFromSearch');
    const searchInput = document.getElementById('examSearchInput');
    const subjectFilter = document.getElementById('examSearchSubjectFilter');
    const resultsEl = document.getElementById('examSearchResults');

    if (btnClose) btnClose.addEventListener('click', closeSearchCardsModal);
    if (btnDone) btnDone.addEventListener('click', closeSearchCardsModal);
    if (btnSave) btnSave.addEventListener('click', handleSaveExamFile);

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            if (examSearchDebounceTimer) clearTimeout(examSearchDebounceTimer);
            examSearchDebounceTimer = setTimeout(() => {
                examSearchVisibleLimit = 100;
                renderExamSearchResults();
            }, 120);
        });
    }

    if (subjectFilter) {
        subjectFilter.addEventListener('change', () => {
            examSearchVisibleLimit = 100;
            renderExamSearchResults();
        });
    }

    if (resultsEl) {
        resultsEl.addEventListener('click', (event) => {
            const editBtn = event.target.closest('.btn-search-edit-card');
            if (editBtn) {
                const cardId = editBtn.getAttribute('data-card-id');
                if (cardId) openEditCardModalForExamCard(cardId, 'search-exam');
                return;
            }
            const deleteBtn = event.target.closest('.btn-search-delete-card');
            if (deleteBtn) {
                const cardId = deleteBtn.getAttribute('data-card-id');
                if (cardId) openDeleteCardConfirmModal(cardId);
                return;
            }
            const loadMoreBtn = event.target.closest('#btnSearchLoadMore');
            if (loadMoreBtn) {
                examSearchVisibleLimit += 100;
                renderExamSearchResults();
            }
        });
    }

    const deleteModal = document.getElementById('deleteCardConfirmModal');
    const btnCloseDelete = document.getElementById('btnCloseDeleteCardConfirm');
    const btnCancelDelete = document.getElementById('btnCancelDeleteCard');
    const btnConfirmDelete = document.getElementById('btnConfirmDeleteCard');

    if (btnCloseDelete) btnCloseDelete.addEventListener('click', closeDeleteCardConfirmModal);
    if (btnCancelDelete) btnCancelDelete.addEventListener('click', closeDeleteCardConfirmModal);
    if (btnConfirmDelete) btnConfirmDelete.addEventListener('click', confirmDeleteExamCard);

    if (deleteModal && typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
        deleteModal.addEventListener('click', (event) => {
            if (event.target !== deleteModal) return;
            const rect = deleteModal.getBoundingClientRect();
            const isInside = (
                rect.top <= event.clientY &&
                event.clientY <= rect.top + rect.height &&
                rect.left <= event.clientX &&
                event.clientX <= rect.left + rect.width
            );
            if (!isInside) closeDeleteCardConfirmModal();
        });
    }

    if (modal && typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
        modal.addEventListener('click', (event) => {
            if (event.target !== modal) return;
            const rect = modal.getBoundingClientRect();
            const isInside = (
                rect.top <= event.clientY &&
                event.clientY <= rect.top + rect.height &&
                rect.left <= event.clientX &&
                event.clientX <= rect.left + rect.width
            );
            if (!isInside) closeSearchCardsModal();
        });
    }
}

function populateSearchSubjectFilter() {
    const select = document.getElementById('examSearchSubjectFilter');
    if (!select || !window.FlashcardsExam) return;
    const prevValue = select.value;
    const subs = window.FlashcardsExam.getAvailableSubjects(examCards);
    const allOpt = `<option value="">전체 과목 (${examCards.length}장)</option>`;
    const subOpts = subs.map((s) =>
        `<option value="${escapeHtml(s.key)}">${escapeHtml(s.label)} (${s.count}장)</option>`
    ).join('');
    select.innerHTML = allOpt + subOpts;
    select.value = subs.some(s => s.key === prevValue) ? prevValue : '';
}

function openSearchCardsModal() {
    if (!window.FlashcardsExam || examCards.length === 0) return;
    const modal = document.getElementById('searchCardsModal');
    if (!modal) return;
    const searchInput = document.getElementById('examSearchInput');

    examSearchVisibleLimit = 100;
    populateSearchSubjectFilter();
    updateExamSaveStatus();

    if (typeof modal.showModal === 'function') {
        modal.showModal();
    } else {
        modal.setAttribute('open', '');
    }

    renderExamSearchResults();
    if (searchInput) {
        searchInput.focus();
        searchInput.select();
    }
}

function closeSearchCardsModal() {
    const modal = document.getElementById('searchCardsModal');
    if (!modal) return;
    if (typeof modal.close === 'function') {
        modal.close();
    } else {
        modal.removeAttribute('open');
    }
    if (examMotivation) {
        examMotivation.cardShownAt = Date.now();
    }
}

function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightTermsInElement(rootEl, terms) {
    if (!rootEl || !Array.isArray(terms) || terms.length === 0) return;
    const uniqueSorted = Array.from(new Set(terms.map(t => t.toLowerCase()).filter(Boolean)))
        .sort((a, b) => b.length - a.length);
    if (uniqueSorted.length === 0) return;

    const regex = new RegExp(`(${uniqueSorted.map(escapeRegExp).join('|')})`, 'gi');
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;
            if (parent.closest('.katex, mark, script, style')) return NodeFilter.FILTER_REJECT;
            if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_SKIP;
            return NodeFilter.FILTER_ACCEPT;
        }
    });

    const textNodes = [];
    let current;
    while ((current = walker.nextNode())) {
        textNodes.push(current);
    }

    textNodes.forEach((node) => {
        const text = node.nodeValue;
        regex.lastIndex = 0;
        if (!regex.test(text)) return;
        regex.lastIndex = 0;

        const frag = document.createDocumentFragment();
        let lastIdx = 0;
        let match;
        while ((match = regex.exec(text)) !== null) {
            if (match.index > lastIdx) {
                frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
            }
            const mark = document.createElement('mark');
            mark.className = 'search-hl';
            mark.textContent = match[0];
            frag.appendChild(mark);
            lastIdx = regex.lastIndex;
            if (match[0].length === 0) regex.lastIndex++;
        }
        if (lastIdx < text.length) {
            frag.appendChild(document.createTextNode(text.slice(lastIdx)));
        }
        if (node.parentNode) {
            node.parentNode.replaceChild(frag, node);
        }
    });
}

function renderExamSearchResults() {
    if (!window.FlashcardsExam) return;
    const searchInput = document.getElementById('examSearchInput');
    const subjectFilter = document.getElementById('examSearchSubjectFilter');
    const metaEl = document.getElementById('examSearchMeta');
    const resultsEl = document.getElementById('examSearchResults');
    if (!resultsEl) return;

    const query = searchInput ? searchInput.value.trim() : '';
    const subjectKey = subjectFilter ? subjectFilter.value : '';

    if (!query) {
        if (metaEl) metaEl.textContent = `전체 ${examCards.length}장`;
        resultsEl.innerHTML = `<div class="search-empty-state">검색할 단어를 입력하세요.<br>문제·정답·해설·과목명에서 검색하며, 공백으로 여러 단어를 입력하면 모두 포함된 카드를 찾습니다.</div>`;
        return;
    }

    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = window.FlashcardsExam.searchExamCards(examCards, query, subjectKey);

    if (metaEl) {
        metaEl.textContent = `검색 결과 ${matches.length}건 / 전체 ${examCards.length}장`;
    }

    if (matches.length === 0) {
        resultsEl.innerHTML = `<div class="search-empty-state">‘<b>${escapeHtml(query)}</b>’을(를) 포함한 카드가 없습니다.</div>`;
        return;
    }

    const shownMatches = matches.slice(0, examSearchVisibleLimit);
    const cardsHtml = shownMatches.map((card) => {
        const mcqCheck = window.FlashcardsExam.parseMcqQuestion(card.question, card.answer);
        const hasHighlightedChoice = mcqCheck.isMcq && mcqCheck.options.some(o => o.isCorrect);
        const questionHtml = window.FlashcardsExam.renderExamQuestionHtml(
            card.question,
            card.answer,
            true,
            renderMarkdownAndMath,
            renderInlineMarkdownAndHtml
        );
        const answerHtml = (!hasHighlightedChoice && card.answer)
            ? `<div class="exam-back-answer"><span class="exam-section-tag is-answer">정답</span><div class="exam-answer-content">${renderInlineMarkdownAndHtml(card.answer)}</div></div>`
            : '';
        const explanationHtml = card.explanation
            ? `<div class="exam-back-explanation"><span class="exam-section-tag is-exp">해설</span><div class="exam-exp-content">${renderMarkdownAndMath(card.explanation)}</div></div>`
            : '';
        const subjectPill = card.subject
            ? `<span class="exam-meta-pill is-subject">${escapeHtml(card.subject)}</span>`
            : '';
        const goalRate = window.FlashcardsExam.computeGoalRate(card.correctCount, examSettings.targetReps);

        return `
            <article class="search-result-card">
                <div class="search-result-header">
                    <div class="search-result-meta">
                        <span class="search-result-num">#${(card.orderIndex || 0) + 1}</span>
                        ${subjectPill}
                        <span class="exam-meta-pill">출제 ${card.shownCount} · 맞춤 ${card.correctCount}/${examSettings.targetReps} (${goalRate}%)</span>
                    </div>
                    <div class="search-result-actions">
                        <button type="button" class="btn btn-secondary btn-mini btn-search-edit-card" data-card-id="${escapeHtml(card.id)}">✏️ 편집</button>
                        <button type="button" class="btn btn-secondary btn-mini btn-search-delete-card" data-card-id="${escapeHtml(card.id)}">🗑️ 삭제</button>
                    </div>
                </div>
                <div class="search-result-body">
                    ${questionHtml}
                    ${answerHtml}
                    ${explanationHtml}
                </div>
            </article>
        `;
    }).join('');

    const remaining = matches.length - shownMatches.length;
    const loadMoreHtml = remaining > 0
        ? `<div class="search-load-more-wrap"><button type="button" id="btnSearchLoadMore" class="btn btn-secondary btn-mini">더 보기 (${remaining}건 남음)</button></div>`
        : '';

    resultsEl.innerHTML = cardsHtml + loadMoreHtml;
    renderKaTeXInElement(resultsEl);
    highlightTermsInElement(resultsEl, terms);
}

function openDeleteCardConfirmModal(cardId) {
    if (!window.FlashcardsExam || !cardId) return;
    const card = examCards.find(c => c.id === cardId);
    if (!card) return;

    const modal = document.getElementById('deleteCardConfirmModal');
    const previewEl = document.getElementById('deleteCardPreview');
    const cancelBtn = document.getElementById('btnCancelDeleteCard');
    if (!modal) return;

    pendingDeleteCardId = card.id;

    if (previewEl) {
        const plainQ = String(card.question || '')
            .replace(/<[^>]+>/g, '')
            .replace(/\\n/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const snippet = plainQ.length > 140 ? `${plainQ.slice(0, 140)}…` : (plainQ || '(문제 없음)');
        const subjectPill = card.subject
            ? `<span class="exam-meta-pill is-subject">${escapeHtml(card.subject)}</span>`
            : '';
        previewEl.innerHTML = `
            <div class="delete-card-preview-meta">
                <span class="search-result-num">#${(card.orderIndex || 0) + 1}</span>
                ${subjectPill}
            </div>
            <div class="delete-card-preview-text">${escapeHtml(snippet)}</div>
        `;
    }

    if (typeof modal.showModal === 'function') {
        modal.showModal();
    } else {
        modal.setAttribute('open', '');
    }
    if (cancelBtn) {
        cancelBtn.focus();
    }
}

function closeDeleteCardConfirmModal() {
    const modal = document.getElementById('deleteCardConfirmModal');
    pendingDeleteCardId = null;
    if (!modal) return;
    if (typeof modal.close === 'function') {
        modal.close();
    } else {
        modal.removeAttribute('open');
    }
}

function sanitizeExamUndoAfterDelete(deletedCardId) {
    if (!deletedCardId || !Array.isArray(examUndoStack) || !window.FlashcardsExam) return;
    let lastInvalidIdx = -1;
    for (let i = 0; i < examUndoStack.length; i++) {
        const snap = examUndoStack[i];
        if (!snap) continue;
        const hitsCard = snap.cardId === deletedCardId
            || (snap.session && snap.session.currentItem && snap.session.currentItem.cardId === deletedCardId);
        if (hitsCard) lastInvalidIdx = i;
    }
    if (lastInvalidIdx !== -1) {
        examUndoStack = examUndoStack.slice(lastInvalidIdx + 1);
    }
    const newSig = window.FlashcardsExam.computeDeckSignature(examCards);
    examUndoStack.forEach((snap) => {
        if (!snap || !snap.session) return;
        const s = snap.session;
        if (Array.isArray(s.retryQueue)) {
            s.retryQueue = s.retryQueue.filter(r => r && r.cardId !== deletedCardId);
        }
        if (s.lastStepByCard && Object.prototype.hasOwnProperty.call(s.lastStepByCard, deletedCardId)) {
            delete s.lastStepByCard[deletedCardId];
        }
        if (s.tieBreakByCard && Object.prototype.hasOwnProperty.call(s.tieBreakByCard, deletedCardId)) {
            delete s.tieBreakByCard[deletedCardId];
        }
        s.deckSignature = newSig;
    });
}

function refreshExamStudyBanner() {
    const banner = document.getElementById('examStudyBanner');
    if (!banner || !examSession) return;
    banner.style.display = 'flex';
    const retryWait = examSession.retryQueue ? examSession.retryQueue.length : 0;
    const chips = [];
    const roundText = formatExamRoundChipText(examSession);
    if (roundText) {
        chips.push(`<span class="exam-banner-chip is-round">${escapeHtml(roundText)}</span>`);
    }
    if (retryWait > 0) {
        chips.push(`<span class="exam-banner-chip is-retry">재출제 대기 ${retryWait}</span>`);
    }

    if (window.FlashcardsExam && examCards.length > 0) {
        const countdown = window.FlashcardsExam.getNextStageCountdown(examCards, examSettings);
        if (countdown && countdown.remainingCards > 0 && countdown.remainingCards <= 15) {
            if (countdown.remainingTo80 > 0) {
                chips.push(`<span class="exam-banner-chip is-stage-near">🎯 ${countdown.nextStage}단계까지 ${countdown.remainingCards}장</span>`);
            } else if (countdown.unseenCount > 0) {
                chips.push(`<span class="exam-banner-chip is-stage-near">🎯 ${countdown.nextStage}단계 진입까지 미학습 ${countdown.unseenCount}장</span>`);
            }
        }
    }

    if (examSession.cramActive) {
        chips.push('<span class="exam-cram-chip">🔥 시험 직전</span>');
    }

    banner.innerHTML = chips.join('');
}

function confirmDeleteExamCard() {
    if (!window.FlashcardsExam || !pendingDeleteCardId) {
        closeDeleteCardConfirmModal();
        return;
    }
    const cardId = pendingDeleteCardId;
    const res = window.FlashcardsExam.deleteCard(examCards, examSettings, examSession, cardId);
    if (!res) {
        closeDeleteCardConfirmModal();
        return;
    }

    sanitizeExamUndoAfterDelete(cardId);
    markExamDirty();
    closeDeleteCardConfirmModal();

    if (examCards.length === 0) {
        examSession = null;
        examUndoStack = [];
        closeSearchCardsModal();
        document.getElementById('selectionView').style.display = 'block';
        document.getElementById('studyView').style.display = 'none';
        document.getElementById('statsView').style.display = 'none';
        renderExamDashboard();
        updateStartButtonCount();
        return;
    }

    populateSearchSubjectFilter();
    renderExamSearchResults();
    renderExamDashboard();
    updateStartButtonCount();

    const studyView = document.getElementById('studyView');
    if (studyView && studyView.style.display === 'block') {
        if (res.deletedWasCurrentItem) {
            renderCurrentExamCard();
        } else {
            refreshExamStudyBanner();
            const btnUndoEl = document.getElementById('btnUndoExam');
            if (btnUndoEl) btnUndoEl.disabled = examUndoStack.length === 0;
        }
    }

    const statsView = document.getElementById('statsView');
    if (statsView && statsView.style.display === 'block') {
        showExamStats();
    }
}

function scrollStudyViewIntoViewIfNeeded() {
    const studyView = document.getElementById('studyView');
    if (!studyView) return;
    if (studyView.getBoundingClientRect().top < 0) {
        studyView.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
}

function markExamCard(result) {
    if (!window.FlashcardsExam || !examSession || !examSession.currentItem) return;

    ensureExamMotivation();
    const curItem = examSession.currentItem;
    const curCard = examCards.find(c => c.id === curItem.cardId);
    const wasMastered = curCard ? (curCard.correctCount || 0) >= examSettings.targetReps : false;
    const motivationSnapshot = examMotivation ? JSON.parse(JSON.stringify(examMotivation)) : null;

    recordExamCardDuration();

    const outcome = window.FlashcardsExam.gradeCurrentItem(examCards, examSettings, examSession, result);
    if (outcome.undoSnapshot) {
        if (motivationSnapshot) {
            outcome.undoSnapshot._motivationSnapshot = motivationSnapshot;
        }
        examUndoStack.push(outcome.undoSnapshot);
        if (examUndoStack.length > 20) examUndoStack.shift();
    }

    let cardJustMastered = false;
    if (examMotivation) {
        if (result === 'known') {
            examMotivation.roundKnown += 1;
            cardJustMastered = Boolean(curCard && !wasMastered && (curCard.correctCount || 0) >= examSettings.targetReps);
            if (cardJustMastered) examMotivation.masteredTodayCount += 1;
        } else {
            examMotivation.roundUnknown += 1;
        }
    }

    syncExamTextareaFromState();

    // Mini-round checkpoint check
    const plan = window.FlashcardsExam.computeRoundPlan(examSession.dailyQuota, examSession.todayKnown);
    const shouldShowCheckpoint = Boolean(
        result === 'known' &&
        outcome.nextItem &&
        plan.totalRounds > 1 &&
        examSession.todayKnown > 0 &&
        examSession.todayKnown < examSession.dailyQuota &&
        examSession.todayKnown % plan.roundSize === 0 &&
        examMotivation &&
        examSession.todayKnown > examMotivation.lastCheckpointKnown
    );

    // Milestone cheer (20% / 50% / 80%) overrides current quote with EXAM_ROUND_CHEER_MESSAGES for 10s
    if (!shouldShowCheckpoint && result === 'known' && outcome.nextItem && !plan.isAllDone && examMotivation) {
        const matchedTier = getExamMilestoneTier(plan.inRoundPct);
        if (matchedTier > 0) {
            const cheerKey = plan.roundNumber * 100 + matchedTier;
            if (cheerKey > (examMotivation.lastCheerKey || 0)) {
                examMotivation.lastCheerKey = cheerKey;
                examMotivation.activeCheerMessage = pickRoundCheerMessage(plan.roundNumber, matchedTier);
                examPaceDisplayMode = 'cheer';
                examJustTriggeredCheer = true;
            }
        }
    }

    // Priority feedback toast (stage promotion & card mastery only)
    if (outcome.stageAdvancedTo) {
        showExamStageToast(outcome.stageAdvancedTo);
    } else if (cardJustMastered && examMotivation) {
        showExamFeedbackToast(
            `🏆 완전 정복 +1장! (오늘 ${examMotivation.masteredTodayCount}장)`,
            'mastered',
            3200
        );
    }

    if (shouldShowCheckpoint) {
        const completedRoundNumber = Math.round(examSession.todayKnown / plan.roundSize);
        examMotivation.lastCheckpointKnown = examSession.todayKnown;
        examPendingCheckpointTransition = true;
        renderExamRoundProgress();
        refreshExamStudyBanner();
        openExamCheckpointModal(completedRoundNumber, plan);
        return;
    }

    if (outcome.nextItem) {
        transitionCard('next', () => {
            renderCurrentExamCard();
            scrollStudyViewIntoViewIfNeeded();
        });
    } else {
        showExamStats();
    }
}

function undoExamGrade() {
    if (isAnimating || !window.FlashcardsExam || examUndoStack.length === 0) return;
    const snapshot = examUndoStack.pop();
    examSession = window.FlashcardsExam.applyUndoSnapshot(examCards, examSettings, snapshot);
    if (snapshot && snapshot._motivationSnapshot) {
        examMotivation = JSON.parse(JSON.stringify(snapshot._motivationSnapshot));
        examMotivation.cardShownAt = Date.now();
        examPaceDisplayMode = examMotivation.activeCheerMessage ? 'cheer' : 'pace';
    }
    examJustTriggeredCheer = false;
    syncExamTextareaFromState();

    const studyView = document.getElementById('studyView');
    if (studyView && studyView.style.display !== 'block') {
        document.getElementById('selectionView').style.display = 'none';
        document.getElementById('statsView').style.display = 'none';
        studyView.style.display = 'block';
    }
    renderCurrentExamCard();
    scrollStudyViewIntoViewIfNeeded();
}

function showExamStats() {
    stopExamPaceAlternator();
    if (!window.FlashcardsExam) return;
    const analytics = window.FlashcardsExam.computeDeckAnalytics(examCards, examSettings);
    const totalDone = examSession ? (examSession.todayKnown + examSession.todayUnknown) : 0;
    const known = examSession ? examSession.todayKnown : 0;
    const unknown = examSession ? examSession.todayUnknown : 0;
    const retriesDone = examSession ? examSession.retryCompleted : 0;

    document.getElementById('selectionView').style.display = 'none';
    document.getElementById('studyView').style.display = 'none';
    document.getElementById('statsView').style.display = 'block';
    window.scrollTo(0, 0);

    document.getElementById('statTotal').textContent = totalDone;
    document.getElementById('statKnown').textContent = known;
    document.getElementById('statUnknown').textContent = unknown;

    const statsTitle = document.getElementById('statsTitle');
    const statsSubtitle = document.getElementById('statsSubtitle');
    if (analytics.masteredCount === analytics.totalCards && analytics.totalCards > 0) {
        if (statsTitle) statsTitle.textContent = '🏆 모든 카드 목표 도달 완료!';
        if (statsSubtitle) {
            statsSubtitle.textContent = `전체 ${analytics.totalCards}장 모두 목표 ${analytics.targetReps}회 정답을 달성했습니다.`;
            statsSubtitle.className = 'stats-subtitle is-success';
        }
    } else {
        if (statsTitle) statsTitle.textContent = '🎉 오늘의 시험 대비 학습 완료!';
        if (statsSubtitle) {
            statsSubtitle.textContent = `오늘 출제 ${examSession ? examSession.primaryCompleted : 0}장 + 오답 복습 ${retriesDone}장 완료 (총 ${totalDone}회 풀이)`;
            statsSubtitle.className = 'stats-subtitle is-success';
        }
    }

    const examExtras = document.getElementById('examStatsExtras');
    const examStatsSummary = document.getElementById('examStatsSummary');
    const examStatsPace = document.getElementById('examStatsPace');
    const examStatsMastery = document.getElementById('examStatsMastery');

    if (examExtras) examExtras.style.display = 'flex';
    if (examStatsSummary) {
        const dDayCls = analytics.daysLeft === null ? 'is-unset' : (analytics.daysLeft <= 3 ? 'is-urgent' : (analytics.daysLeft <= 7 ? 'is-soon' : ''));
        const stagePrefix = analytics.activeSubjectLabel ? `[${analytics.activeSubjectLabel}] ` : '';
        const motivationBadges = [];
        if (examMotivation && examMotivation.masteredTodayCount > 0) {
            motivationBadges.push(`<span class="exam-banner-chip is-stage-near">🏆 완전정복 +${examMotivation.masteredTodayCount}장</span>`);
        }
        examStatsSummary.innerHTML = `
            <span class="exam-dday-badge ${dDayCls}">${escapeHtml(analytics.dDayLabel)}</span>
            <span class="exam-stat-badge">${escapeHtml(stagePrefix)}단계 ${analytics.currentStage}/${analytics.targetReps} (${analytics.reachedCurrentStagePct}%)</span>
            <span class="exam-stat-badge is-today">${analytics.activeSubjectLabel ? `${escapeHtml(analytics.activeSubjectLabel)} ` : '전체 '}도달률 ${analytics.overallGoalPct}%</span>
            ${motivationBadges.join('')}
        `;
    }
    if (examStatsPace) {
        examStatsPace.textContent = analytics.paceSummary;
        examStatsPace.className = 'exam-pace-box ' + (analytics.paceStatus === 'good' ? 'is-good' : (analytics.paceStatus === 'warn' ? 'is-warn' : (analytics.paceStatus === 'done' ? 'is-done' : '')));
    }
    if (examStatsMastery) {
        const wholeNote = analytics.activeSubjectLabel && analytics.wholeDeckTotal > analytics.totalCards
            ? ` (전체 ${analytics.wholeDeckGoalPct}%)`
            : '';
        examStatsMastery.innerHTML = `
            <div class="exam-mastery-track"><div class="exam-mastery-fill" style="width:${analytics.overallGoalPct}%"></div></div>
            <div class="exam-mastery-hint">목표 도달 카드: ${analytics.masteredCount} / ${analytics.totalCards}장${wholeNote} · 잊지 말고 아래 버튼으로 iCloud에 저장하세요!</div>
        `;
    }

    const btnSaveExamStats = document.getElementById('btnSaveExamFromStats');
    const examExtraControls = document.getElementById('examExtraControls');
    const extraCountInput = document.getElementById('examExtraCountInput');
    const btnContinueExtra = document.getElementById('btnExamContinueExtra');
    const btnBackFromStats = document.getElementById('btnBackFromStats');
    const btnNextChunk = document.getElementById('btnNextChunk');
    const btnRestart = document.getElementById('btnRestart');
    const btnFailed = document.getElementById('btnStudyFailed');

    if (btnSaveExamStats) btnSaveExamStats.style.display = 'inline-flex';
    const showExtra = analytics.masteredCount < analytics.totalCards || analytics.isFinalMode;
    if (examExtraControls) {
        examExtraControls.style.display = showExtra ? 'inline-flex' : 'none';
    }
    if (extraCountInput) {
        extraCountInput.value = String(examSettings.dailyQuota);
    }
    if (btnContinueExtra) {
        btnContinueExtra.textContent = '➕ 더 풀기';
    }
    if (btnBackFromStats) {
        btnBackFromStats.textContent = '대시보드로 돌아가기';
    }
    if (btnNextChunk) btnNextChunk.style.display = 'none';
    if (btnRestart) btnRestart.style.display = 'none';
    if (btnFailed) btnFailed.style.display = 'none';
}
