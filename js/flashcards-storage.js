/* ══════════════════════════════════════════════════════
   flashcards-storage.js — iCloud Drive / 로컬 파일 연동
   - macOS Chrome/Edge: File System Access API (직접 덮어쓰기)
   - iPhone/iPad (iOS/iPadOS): 파일 앱 불러오기 + Web Share API 저장
   - macOS Safari 및 기타: <input type="file"> + Blob 다운로드 폴백
   ══════════════════════════════════════════════════════ */

(function (root) {
    'use strict';

    const state = {
        activeFileHandle: null,
        activeFileName: '',
        lastSavedAt: null,
        hasUnsavedChanges: false
    };

    function isAppleTouchDevice() {
        if (typeof navigator === 'undefined') return false;
        const ua = navigator.userAgent || '';
        const isIOS = /iPad|iPhone|iPod/.test(ua);
        const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
        return isIOS || isIPadOS;
    }

    function ensureTxtFilename(name) {
        const cleaned = String(name || 'exam_cards')
            .trim()
            .replace(/[\\/:*?"<>|]+/g, '_')
            .replace(/\.(?:txt|csv)$/i, '')
            .trim();
        return `${cleaned || 'exam_cards'}.txt`;
    }

    async function decodeFileBuffer(buffer) {
        try {
            return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
        } catch (err) {
            return new TextDecoder('euc-kr').decode(buffer);
        }
    }

    function normalizeText(text) {
        const cleaned = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        try {
            return cleaned.normalize('NFC');
        } catch (e) {
            return cleaned;
        }
    }

    async function readInputFile(file) {
        const buffer = await file.arrayBuffer();
        const decoded = await decodeFileBuffer(buffer);
        return normalizeText(decoded);
    }

    async function loadExamFile(fallbackFileInputEl, onLoaded) {
        // Tier 1: macOS Chrome/Edge File System Access API (retains handle for direct overwrite)
        if (typeof window.showOpenFilePicker === 'function' && !isAppleTouchDevice()) {
            try {
                const [handle] = await window.showOpenFilePicker({
                    multiple: false,
                    types: [
                        {
                            description: '플래시카드 텍스트/CSV 파일',
                            accept: {
                                'text/plain': ['.txt'],
                                'text/csv': ['.csv']
                            }
                        }
                    ]
                });
                if (!handle) return null;
                const file = await handle.getFile();
                const text = await readInputFile(file);
                state.activeFileHandle = handle;
                state.activeFileName = file.name;
                state.hasUnsavedChanges = false;
                state.lastSavedAt = Date.now();
                const payload = { text, filename: file.name, hasHandle: true };
                if (typeof onLoaded === 'function') onLoaded(payload);
                return payload;
            } catch (err) {
                if (err && err.name === 'AbortError') return null;
                console.warn('[Storage] showOpenFilePicker failed, falling back to input:', err);
            }
        }

        // Tier 2: Native <input type="file"> (opens Files app / iCloud Drive on iOS/iPadOS & Finder on Mac Safari)
        if (fallbackFileInputEl) {
            fallbackFileInputEl.value = '';
            fallbackFileInputEl.click();
        }
        return null;
    }

    async function handleFallbackFileChange(event, onLoaded) {
        const file = event && event.target && event.target.files && event.target.files[0];
        if (!file) return null;
        const text = await readInputFile(file);
        state.activeFileHandle = null;
        state.activeFileName = file.name;
        state.hasUnsavedChanges = false;
        state.lastSavedAt = Date.now();
        const payload = { text, filename: file.name, hasHandle: false };
        if (typeof onLoaded === 'function') onLoaded(payload);
        return payload;
    }

    async function saveExamFile(content, suggestedFilename) {
        const filename = state.activeFileName
            ? state.activeFileName
            : ensureTxtFilename(suggestedFilename || 'exam_cards');
        const textContent = String(content || '');

        // Tier 1: Direct overwrite via stored FileSystemFileHandle (macOS Chrome/Edge)
        if (state.activeFileHandle) {
            try {
                const writable = await state.activeFileHandle.createWritable();
                await writable.write(textContent);
                await writable.close();
                state.activeFileName = state.activeFileHandle.name || filename;
                state.lastSavedAt = Date.now();
                state.hasUnsavedChanges = false;
                return { method: 'handle', filename: state.activeFileName };
            } catch (err) {
                console.warn('[Storage] Direct handle overwrite failed, falling back:', err);
                state.activeFileHandle = null;
            }
        }

        // Tier 2: Web Share API on iPhone/iPad (native "파일에 저장 → iCloud Drive")
        if (isAppleTouchDevice() && typeof navigator.share === 'function') {
            try {
                const file = new File([textContent], filename, { type: 'text/plain' });
                const shareData = { files: [file] };
                if (!navigator.canShare || navigator.canShare(shareData)) {
                    await navigator.share(shareData);
                    state.activeFileName = filename;
                    state.lastSavedAt = Date.now();
                    state.hasUnsavedChanges = false;
                    return { method: 'share', filename };
                }
            } catch (err) {
                if (err && err.name === 'AbortError') {
                    return { method: 'cancelled', filename };
                }
                console.warn('[Storage] navigator.share failed, falling back to download:', err);
            }
        }

        // Tier 3: showSaveFilePicker on desktop Chromium
        if (typeof window.showSaveFilePicker === 'function' && !isAppleTouchDevice()) {
            try {
                const handle = await window.showSaveFilePicker({
                    suggestedName: filename,
                    types: [
                        {
                            description: '플래시카드 텍스트 파일',
                            accept: { 'text/plain': ['.txt'] }
                        }
                    ]
                });
                const writable = await handle.createWritable();
                await writable.write(textContent);
                await writable.close();
                state.activeFileHandle = handle;
                state.activeFileName = handle.name || filename;
                state.lastSavedAt = Date.now();
                state.hasUnsavedChanges = false;
                return { method: 'picker', filename: state.activeFileName };
            } catch (err) {
                if (err && err.name === 'AbortError') {
                    return { method: 'cancelled', filename };
                }
                console.warn('[Storage] showSaveFilePicker failed, falling back to download:', err);
            }
        }

        // Tier 4: Blob download fallback (macOS Safari & all other browsers)
        const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        state.activeFileName = filename;
        state.lastSavedAt = Date.now();
        state.hasUnsavedChanges = false;
        return { method: 'download', filename };
    }

    function markDirty() {
        state.hasUnsavedChanges = true;
    }

    function markClean(filename) {
        state.hasUnsavedChanges = false;
        if (filename) state.activeFileName = filename;
        state.lastSavedAt = Date.now();
    }

    function clearHandle() {
        state.activeFileHandle = null;
        state.activeFileName = '';
        state.hasUnsavedChanges = false;
    }

    function setFileName(filename) {
        if (filename) state.activeFileName = ensureTxtFilename(filename);
    }

    function getStatus() {
        return {
            hasHandle: Boolean(state.activeFileHandle),
            activeFileName: state.activeFileName,
            lastSavedAt: state.lastSavedAt,
            hasUnsavedChanges: state.hasUnsavedChanges,
            isAppleTouch: isAppleTouchDevice()
        };
    }

    root.FlashcardsStorage = {
        isAppleTouchDevice,
        ensureTxtFilename,
        loadExamFile,
        handleFallbackFileChange,
        saveExamFile,
        markDirty,
        markClean,
        clearHandle,
        setFileName,
        getStatus
    };
}(typeof self !== 'undefined' ? self : this));
