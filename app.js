import {
  AudioCaptureManager,
  AudioValidationError,
  revokeAudioUrl
} from "./audio-processor.js";
import {
  IpaDictionary,
  classifyScore,
  evaluateSingleWord,
  evaluateTokens,
  expandWordToken,
  parsePassage
} from "./scoring-engine.js";

const STORAGE_KEY = "speakclear_session_v1";
const TELEPROMPTER_PREFS_KEY = "speakclear_teleprompter_prefs_v1";
const TP_FONT_MIN = 20;
const TP_FONT_MAX = 48;
const TP_FONT_STEP = 2;

const INFERENCE_TIMEOUT_MS = Object.freeze({
  word: 25000,
  sentence: 45000,
  full: 90000
});

function getDefaultTpFontSize() {
  return typeof window !== "undefined" && window.innerWidth <= 680 ? 22 : 30;
}

function clampTpFontSize(size) {
  const num = Number(size);
  if (!Number.isFinite(num)) return null;
  return Math.max(TP_FONT_MIN, Math.min(TP_FONT_MAX, Math.round(num)));
}

function safeStorageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeStorageRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

const SAMPLE_PASSAGE =
  "Mastering English pronunciation takes patience, even when a tricky schedule gets in the way. " +
  "I thought the colonel walked through the historic square at 21 minutes past nine, didn't he? " +
  "Although knight and night sound identical, subtle differences in rhythm can transform how clearly you speak. " +
  "Practice every challenging phrase aloud until each vowel and consonant feels completely natural.";

const APP_STATE = Object.freeze({
  MODEL_LOADING: "MODEL_LOADING",
  IDLE: "IDLE",
  RECORDING_FULL: "RECORDING_FULL",
  RECORDING_SENTENCE: "RECORDING_SENTENCE",
  RECORDING_WORD: "RECORDING_WORD",
  PROCESSING: "PROCESSING"
});

class SpeechManager {
  constructor() {
    this.voices = [];
    this.selectedVoice = null;
    this._speakSeq = 0;
    this._activeUtterance = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      this._refreshVoices();
      window.speechSynthesis.onvoiceschanged = () => this._refreshVoices();
    }
  }

  get supported() {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  _refreshVoices() {
    if (!this.supported) return;
    this.voices = window.speechSynthesis.getVoices() || [];
    this.selectedVoice = this._pickBestVoice(this.voices);
  }

  _pickBestVoice(voices) {
    if (!voices || voices.length === 0) return null;
    const enUs = voices.filter((v) => /^en[-_]US$/i.test(v.lang));
    const enAny = voices.filter((v) => /^en\b/i.test(v.lang));

    return (
      enUs.find((v) => /Google US English/i.test(v.name)) ||
      enUs.find((v) => /Microsoft .* Natural/i.test(v.name)) ||
      enAny.find((v) => /\b(Aria|Jenny|Guy|Samantha|Alex)\b/i.test(v.name)) ||
      enUs.find((v) => v.localService === false) ||
      enUs[0] ||
      enAny[0] ||
      null
    );
  }

  stop() {
    this._speakSeq += 1;
    this._activeUtterance = null;
    if (this.supported) {
      window.speechSynthesis.cancel();
    }
  }

  async speak(text, rate = 1.0) {
    if (!this.supported || !text) {
      return false;
    }
    const seq = ++this._speakSeq;
    window.speechSynthesis.cancel();
    await new Promise((resolve) => setTimeout(resolve, 30));
    if (seq !== this._speakSeq) {
      return false;
    }

    if (!this.selectedVoice) {
      this._refreshVoices();
    }

    const utterance = new SpeechSynthesisUtterance(text);
    if (this.selectedVoice) {
      utterance.voice = this.selectedVoice;
      utterance.lang = this.selectedVoice.lang;
    } else {
      utterance.lang = "en-US";
    }
    utterance.rate = rate;
    utterance.pitch = 1.0;

    this._activeUtterance = utterance;
    utterance.onend = () => {
      if (this._activeUtterance === utterance) {
        this._activeUtterance = null;
      }
    };
    utterance.onerror = () => {
      if (this._activeUtterance === utterance) {
        this._activeUtterance = null;
      }
    };

    window.speechSynthesis.speak(utterance);
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    return true;
  }
}

class WhisperClient {
  constructor({ onProgress, onReady, onLoadError, onRecovering }) {
    this.onProgress = onProgress;
    this.onReady = onReady;
    this.onLoadError = onLoadError;
    this.onRecovering = onRecovering || (() => {});
    this.worker = null;
    this.nextRequestId = 1;
    this.pending = new Map();
    this.fileProgress = new Map();
    this.ready = false;
    this._createWorker();
  }

  _createWorker() {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore terminate errors.
      }
    }
    this.worker = new Worker("./whisper-worker.js", { type: "module" });
    this.worker.addEventListener("message", (event) => this._handleMessage(event.data));
    this.worker.addEventListener("error", (event) => {
      const msg = event?.message || "Whisper worker encountered a runtime error.";
      const wasReady = this.ready;
      this._failAllPending(new Error(msg));
      if (!wasReady) {
        this.onLoadError(msg);
      } else {
        this._recoverStalledWorker();
      }
    });
    this.worker.addEventListener("messageerror", () => {
      const msg = "Whisper worker message serialization failed.";
      this._failAllPending(new Error(msg));
      if (!this.ready) {
        this.onLoadError(msg);
      }
    });
  }

  _clearPendingEntry(requestId) {
    const entry = this.pending.get(requestId);
    if (!entry) return null;
    clearTimeout(entry.timeoutId);
    this.pending.delete(requestId);
    return entry;
  }

  _failAllPending(err) {
    for (const [id] of [...this.pending]) {
      const entry = this._clearPendingEntry(id);
      if (entry) {
        entry.reject(err);
      }
    }
  }

  init() {
    this.ready = false;
    this.fileProgress.clear();
    if (!this.worker) {
      this._createWorker();
    }
    this.worker.postMessage({ type: "INIT" });
  }

  _handleMessage(msg) {
    if (!msg || !msg.type) return;

    if (msg.type === "PROGRESS") {
      if (msg.file) {
        const prev = this.fileProgress.get(msg.file) || { loaded: 0, total: 0, progress: 0 };
        this.fileProgress.set(msg.file, {
          loaded: typeof msg.loaded === "number" ? msg.loaded : prev.loaded,
          total: typeof msg.total === "number" ? msg.total : prev.total,
          progress: typeof msg.progress === "number" ? msg.progress : (msg.status === "done" ? 100 : prev.progress)
        });
      }
      this.onProgress(this._computeProgressSummary(msg));
      return;
    }

    if (msg.type === "READY") {
      this.ready = true;
      this.onReady();
      return;
    }

    if (msg.type === "RESULT") {
      const entry = this._clearPendingEntry(msg.requestId);
      if (entry) {
        entry.resolve({ text: msg.text, elapsedMs: msg.elapsedMs });
      }
      return;
    }

    if (msg.type === "ERROR") {
      if (msg.requestId == null) {
        if (!this.ready) {
          this.onLoadError(msg.message || "Failed to load Whisper model.");
        } else {
          this._failAllPending(new Error(msg.message || "Speech AI worker error."));
        }
        return;
      }
      const entry = this._clearPendingEntry(msg.requestId);
      if (entry) {
        entry.reject(new Error(msg.message || "Transcription failed."));
      }
    }
  }

  _computeProgressSummary(latestMsg) {
    let totalBytes = 0;
    let loadedBytes = 0;
    let pctSum = 0;
    let pctCount = 0;

    for (const info of this.fileProgress.values()) {
      if (info.total > 0) {
        totalBytes += info.total;
        loadedBytes += Math.min(info.loaded, info.total);
      }
      if (typeof info.progress === "number") {
        pctSum += info.progress;
        pctCount += 1;
      }
    }

    let percent = 0;
    if (totalBytes > 0) {
      percent = Math.round((loadedBytes / totalBytes) * 100);
    } else if (pctCount > 0) {
      percent = Math.round(pctSum / pctCount);
    } else if (typeof latestMsg.progress === "number") {
      percent = Math.round(latestMsg.progress);
    }

    return {
      percent: Math.max(0, Math.min(100, percent)),
      file: latestMsg.file ? latestMsg.file.split("/").pop() : "",
      status: latestMsg.status || "loading"
    };
  }

  cancelPending(reason = "Cancelled") {
    this._failAllPending(new Error(reason));
  }

  _recoverStalledWorker() {
    this.ready = false;
    this.fileProgress.clear();
    this._createWorker();
    this.onRecovering();
    this.init();
  }

  transcribe(float32Audio, mode, expectedWords = []) {
    const requestId = this.nextRequestId++;
    const timeoutMs = INFERENCE_TIMEOUT_MS[mode] || INFERENCE_TIMEOUT_MS.full;

    if (!(float32Audio instanceof Float32Array) || float32Audio.length === 0) {
      return {
        requestId,
        promise: Promise.reject(new Error("Audio buffer is empty or invalid."))
      };
    }

    const ownedBuffer =
      float32Audio.byteOffset === 0 && float32Audio.byteLength === float32Audio.buffer.byteLength
        ? float32Audio
        : new Float32Array(float32Audio);

    const promise = new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        const entry = this._clearPendingEntry(requestId);
        if (entry) {
          this._recoverStalledWorker();
          entry.reject(
            new Error(
              `Speech analysis timed out after ${Math.round(timeoutMs / 1000)}s. Recovering AI engine—please try again.`
            )
          );
        }
      }, timeoutMs);

      this.pending.set(requestId, { resolve, reject, timeoutId });

      try {
        this.worker.postMessage(
          {
            type: "TRANSCRIBE",
            requestId,
            float32Audio: ownedBuffer,
            mode,
            expectedWords
          },
          [ownedBuffer.buffer]
        );
      } catch (err) {
        const entry = this._clearPendingEntry(requestId);
        if (entry) {
          entry.reject(err instanceof Error ? err : new Error("Failed to send audio to worker."));
        }
      }
    });

    return { requestId, promise };
  }
}

function formatTimer(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(total / 60)).padStart(2, "0");
  const secs = String(total % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function drawLevelMeter(canvas, level0To1) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(0, 0, width, height);

  const clamped = Math.max(0, Math.min(1, level0To1));
  if (clamped <= 0.005) {
    return;
  }

  const bars = 16;
  const gap = 2;
  const barWidth = (width - gap * (bars + 1)) / bars;
  const activeBars = Math.round(clamped * bars);

  for (let i = 0; i < bars; i++) {
    const x = gap + i * (barWidth + gap);
    const barHeight = Math.round(height * (0.35 + (i / bars) * 0.55));
    const y = Math.round((height - barHeight) / 2);

    if (i < activeBars) {
      if (i >= bars - 3) {
        ctx.fillStyle = "#dc2626";
      } else if (i >= bars - 6) {
        ctx.fillStyle = "#d97706";
      } else {
        ctx.fillStyle = "#16a34a";
      }
    } else {
      ctx.fillStyle = "#cbd5e1";
    }
    ctx.fillRect(x, y, barWidth, barHeight);
  }
}

function drawTeleprompterMeter(canvas, level0To1, isLight = false) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = isLight ? "#e2e8f0" : "#1e293b";
  ctx.fillRect(0, 0, width, height);

  const bars = 36;
  const gap = 3;
  const barWidth = (width - gap * (bars + 1)) / bars;
  const clamped = Math.max(0, Math.min(1, level0To1));
  const activeBars = clamped <= 0.005 ? 0 : Math.round(clamped * bars);

  for (let i = 0; i < bars; i++) {
    const x = gap + i * (barWidth + gap);
    const ratio = i < activeBars ? 0.36 + 0.56 * Math.sin(((i + 1) / bars) * Math.PI * 0.65) : 0.28;
    const barHeight = Math.round(height * ratio);
    const y = Math.round((height - barHeight) / 2);

    if (i < activeBars) {
      if (i >= bars - 5) {
        ctx.fillStyle = "#ef4444";
      } else if (i >= bars - 11) {
        ctx.fillStyle = "#f59e0b";
      } else {
        ctx.fillStyle = "#22c55e";
      }
    } else {
      ctx.fillStyle = isLight ? "#cbd5e1" : "#334155";
    }
    ctx.fillRect(x, y, barWidth, barHeight);
  }
}

function statusBadgeMeta(status, score) {
  if (score === null || score === undefined) {
    return { label: "Ready", badgeClass: "badge-neutral", boxClass: "feedback-neutral" };
  }
  if (status === "correct") {
    return { label: "Good", badgeClass: "badge-correct", boxClass: "feedback-correct" };
  }
  if (status === "minor") {
    return { label: "Minor Error", badgeClass: "badge-minor", boxClass: "feedback-minor" };
  }
  return { label: "Major Error", badgeClass: "badge-major", boxClass: "feedback-major" };
}

function buildWordTooltip(word) {
  const ipaPart = word.ipa || "~/.../";
  if (word.score === null || word.score === undefined) {
    return `${ipaPart} | Not evaluated yet — click to practice`;
  }
  const heardPart = word.heard ? word.heard : "(omitted)";
  return `${ipaPart} | Score: ${word.score}% | Heard: ${heardPart}`;
}

function main() {
  const els = {
    protocolWarning: document.getElementById("protocol-warning"),
    modelStatusPanel: document.getElementById("model-status-panel"),
    modelStatusDot: document.getElementById("model-status-dot"),
    modelStatusText: document.getElementById("model-status-text"),
    modelProgressTrack: document.getElementById("model-progress-track"),
    modelProgressFill: document.getElementById("model-progress-fill"),
    retryModelBtn: document.getElementById("retry-model-btn"),
    ipaDictBadge: document.getElementById("ipa-dict-badge"),
    loadSampleBtn: document.getElementById("load-sample-btn"),
    resetSessionBtn: document.getElementById("reset-session-btn"),
    statusBanner: document.getElementById("status-banner"),
    statusBannerText: document.getElementById("status-banner-text"),
    statusBannerClose: document.getElementById("status-banner-close"),
    passageInput: document.getElementById("passage-input"),
    analyzeBtn: document.getElementById("analyze-btn"),
    clearBtn: document.getElementById("clear-btn"),
    recordFullBtn: document.getElementById("record-full-btn"),
    recordFullLabel: document.getElementById("record-full-label"),
    fullTimer: document.getElementById("full-timer"),
    fullMeter: document.getElementById("full-meter"),
    playFullBtn: document.getElementById("play-full-btn"),
    rerecordFullBtn: document.getElementById("rerecord-full-btn"),
    overallAccuracyBadge: document.getElementById("overall-accuracy-badge"),
    sentencesContainer: document.getElementById("sentences-container"),
    wordModal: document.getElementById("word-modal"),
    modalCloseX: document.getElementById("modal-close-x"),
    modalWord: document.getElementById("modal-word"),
    modalTargetIpa: document.getElementById("modal-target-ipa"),
    modalFeedbackBox: document.getElementById("modal-feedback-box"),
    modalStatusBadge: document.getElementById("modal-status-badge"),
    modalScore: document.getElementById("modal-score"),
    modalAttempts: document.getElementById("modal-attempts"),
    modalBestScore: document.getElementById("modal-best-score"),
    modalCompareTargetIpa: document.getElementById("modal-compare-target-ipa"),
    modalHeard: document.getElementById("modal-heard"),
    modalHeardIpa: document.getElementById("modal-heard-ipa"),
    modalListenNormalBtn: document.getElementById("modal-listen-normal-btn"),
    modalListenSlowBtn: document.getElementById("modal-listen-slow-btn"),
    modalRecordBtn: document.getElementById("modal-record-btn"),
    modalRecordLabel: document.getElementById("modal-record-label"),
    modalTimer: document.getElementById("modal-timer"),
    modalMeter: document.getElementById("modal-meter"),
    modalPlayBtn: document.getElementById("modal-play-btn"),
    modalCloseBtn: document.getElementById("modal-close-btn"),
    sentencesHeading: document.getElementById("sentences-heading"),
    teleprompterOverlay: document.getElementById("teleprompter-overlay"),
    teleprompterCard: document.getElementById("teleprompter-card"),
    teleprompterRecDot: document.getElementById("teleprompter-rec-dot"),
    teleprompterStatusLabel: document.getElementById("teleprompter-status-label"),
    teleprompterTimer: document.getElementById("teleprompter-timer"),
    teleprompterFontDec: document.getElementById("teleprompter-font-dec"),
    teleprompterFontReadout: document.getElementById("teleprompter-font-readout"),
    teleprompterFontInc: document.getElementById("teleprompter-font-inc"),
    teleprompterFontReset: document.getElementById("teleprompter-font-reset"),
    teleprompterThemeBtn: document.getElementById("teleprompter-theme-btn"),
    teleprompterHeaderCancel: document.getElementById("teleprompter-header-cancel"),
    teleprompterReadingStage: document.getElementById("teleprompter-reading-stage"),
    teleprompterSentences: document.getElementById("teleprompter-sentences"),
    teleprompterAlert: document.getElementById("teleprompter-alert"),
    teleprompterAlertText: document.getElementById("teleprompter-alert-text"),
    teleprompterMeter: document.getElementById("teleprompter-meter"),
    teleprompterProcessing: document.getElementById("teleprompter-processing"),
    teleprompterStopBtn: document.getElementById("teleprompter-stop-btn"),
    teleprompterStopLabel: document.getElementById("teleprompter-stop-label"),
    teleprompterRestartBtn: document.getElementById("teleprompter-restart-btn"),
    teleprompterCancelBtn: document.getElementById("teleprompter-cancel-btn")
  };

  if (window.location.protocol === "file:") {
    els.protocolWarning.hidden = false;
  }

  if (
    "serviceWorker" in navigator &&
    (window.location.protocol === "http:" || window.location.protocol === "https:")
  ) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const audioManager = new AudioCaptureManager();
  const ipaDict = new IpaDictionary();
  const speech = new SpeechManager();
  const playbackAudio = new Audio();

  let appState = APP_STATE.MODEL_LOADING;
  let modelReady = false;
  let isStartingCapture = false;
  let activeSentenceIdx = null;
  let activeJobToken = 0;
  let saveTimer = 0;

  let sentences = [];
  let fullAudioUrl = null;
  const sentenceAudioUrls = new Map();

  const modalState = {
    open: false,
    sentenceIdx: -1,
    wordIdx: -1,
    attempts: 0,
    bestScore: null,
    audioUrl: null,
    lastFocusEl: null
  };

  function loadTeleprompterPrefs() {
    let parsed = null;
    try {
      const raw = safeStorageGet(TELEPROMPTER_PREFS_KEY);
      if (raw) {
        parsed = JSON.parse(raw);
      }
    } catch {
      parsed = null;
    }
    const fontSize = parsed && typeof parsed === "object" ? clampTpFontSize(parsed.fontSize) : null;
    const theme = parsed && parsed.theme === "light" ? "light" : "dark";
    return { fontSize, theme };
  }

  const initialTpPrefs = loadTeleprompterPrefs();
  const teleprompterState = {
    open: false,
    activeSentenceIdx: 0,
    awaitingRetry: false,
    fontSize: initialTpPrefs.fontSize,
    theme: initialTpPrefs.theme,
    lastFocusEl: null
  };

  function saveTeleprompterPrefs() {
    try {
      safeStorageSet(
        TELEPROMPTER_PREFS_KEY,
        JSON.stringify({
          fontSize: teleprompterState.fontSize,
          theme: teleprompterState.theme
        })
      );
    } catch {
      // Ignore storage errors.
    }
  }

  function syncBodyScrollLock() {
    document.body.classList.toggle("overlay-open", modalState.open || teleprompterState.open);
  }

  function showBanner(message, variant = "warning") {
    els.statusBannerText.textContent = message;
    els.statusBanner.classList.remove("is-error", "is-info");
    if (variant === "error") {
      els.statusBanner.classList.add("is-error");
    } else if (variant === "info") {
      els.statusBanner.classList.add("is-info");
    }
    els.statusBanner.hidden = false;
  }

  function hideBanner() {
    els.statusBanner.hidden = true;
    els.statusBannerText.textContent = "";
  }

  function stopPlayback() {
    playbackAudio.pause();
    try {
      playbackAudio.currentTime = 0;
    } catch {
      // Ignore if media is not loaded.
    }
  }

  function stopAllAudio() {
    speech.stop();
    stopPlayback();
  }

  function safeRevokeAudioUrl(url) {
    if (!url) return;
    if (playbackAudio.src === url) {
      stopPlayback();
      playbackAudio.removeAttribute("src");
      playbackAudio.load();
    }
    revokeAudioUrl(url);
  }

  function playUrl(url) {
    if (!url) return;
    stopAllAudio();
    playbackAudio.src = url;
    playbackAudio.play().catch((err) => {
      showBanner(`Unable to play audio: ${err?.message || "Playback error"}`, "error");
    });
  }

  function revokeAllAudioUrls() {
    stopPlayback();
    safeRevokeAudioUrl(fullAudioUrl);
    fullAudioUrl = null;
    for (const url of sentenceAudioUrls.values()) {
      safeRevokeAudioUrl(url);
    }
    sentenceAudioUrls.clear();
    safeRevokeAudioUrl(modalState.audioUrl);
    modalState.audioUrl = null;
  }

  function scheduleSaveSession() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const payload = {
          passageText: els.passageInput.value,
          sentences: sentences.map((s) => ({
            text: s.text,
            words: s.words.map((w) => ({
              score: w.score,
              status: w.status,
              heard: w.heard,
              heardIpa: w.heardIpa
            }))
          }))
        };
        safeStorageSet(STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore serialization or storage errors.
      }
    }, 250);
  }

  function recalculateScores() {
    let totalScore = 0;
    let totalCount = 0;

    for (const sentence of sentences) {
      let sSum = 0;
      let sCount = 0;
      for (const word of sentence.words) {
        if (!word.isPunctuation && word.score !== null && word.score !== undefined) {
          sSum += word.score;
          sCount += 1;
          totalScore += word.score;
          totalCount += 1;
        }
      }
      sentence.accuracy = sCount > 0 ? Math.round(sSum / sCount) : null;
    }

    const globalAcc = totalCount > 0 ? Math.round(totalScore / totalCount) : null;
    applyAccuracyBadge(els.overallAccuracyBadge, globalAcc);

    for (const sentence of sentences) {
      const badge = els.sentencesContainer.querySelector(
        `[data-sentence-badge="${sentence.sentenceIdx}"]`
      );
      if (badge) {
        applyAccuracyBadge(badge, sentence.accuracy);
      }
    }
  }

  function applyAccuracyBadge(el, score) {
    el.classList.remove("badge-neutral", "badge-correct", "badge-minor", "badge-major");
    if (score === null || score === undefined) {
      el.textContent = "--%";
      el.classList.add("badge-neutral");
      return;
    }
    el.textContent = `${score}%`;
    const cls = classifyScore(score);
    el.classList.add(`badge-${cls}`);
  }

  function updateWordElement(sentenceIdx, wordIdx) {
    const word = sentences[sentenceIdx]?.words[wordIdx];
    if (!word) return;
    const btn = els.sentencesContainer.querySelector(
      `.word-btn[data-sentence-idx="${sentenceIdx}"][data-word-idx="${wordIdx}"]`
    );
    if (!btn) return;
    btn.classList.remove("word-neutral", "word-correct", "word-minor", "word-major");
    btn.classList.add(`word-${word.status || "neutral"}`);
    btn.title = buildWordTooltip(word);
    btn.setAttribute(
      "aria-label",
      `${word.clean}, IPA ${word.ipa || "unknown"}, ${
        word.score === null ? "not evaluated" : `score ${word.score} percent`
      }`
    );
  }

  function renderSentences() {
    els.sentencesContainer.innerHTML = "";
    if (sentences.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent =
        "No passage analyzed yet. Enter text above or click 'Load Sample Passage' to begin.";
      els.sentencesContainer.appendChild(empty);
      recalculateScores();
      syncControls();
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const sentence of sentences) {
      const card = document.createElement("article");
      card.className = "sentence-card";
      card.dataset.sentenceCard = String(sentence.sentenceIdx);

      const header = document.createElement("div");
      header.className = "sentence-card-header";

      const title = document.createElement("span");
      title.className = "sentence-number";
      title.textContent = `Sentence ${sentence.sentenceIdx + 1}`;

      const badge = document.createElement("span");
      badge.className = "accuracy-badge badge-neutral";
      badge.dataset.sentenceBadge = String(sentence.sentenceIdx);
      applyAccuracyBadge(badge, sentence.accuracy);

      header.append(title, badge);

      const wordsWrap = document.createElement("div");
      wordsWrap.className = "sentence-words";

      for (const word of sentence.words) {
        if (word.isPunctuation) {
          const punct = document.createElement("span");
          punct.className = "word-punct";
          punct.textContent = word.raw;
          wordsWrap.appendChild(punct);
          continue;
        }

        const wordBtn = document.createElement("button");
        wordBtn.type = "button";
        wordBtn.className = `word-btn word-${word.status || "neutral"}`;
        wordBtn.dataset.sentenceIdx = String(sentence.sentenceIdx);
        wordBtn.dataset.wordIdx = String(word.wordIdx);
        wordBtn.textContent = word.raw;
        wordBtn.title = buildWordTooltip(word);
        wordBtn.setAttribute(
          "aria-label",
          `${word.clean}, IPA ${word.ipa || "unknown"}, ${
            word.score === null ? "not evaluated" : `score ${word.score} percent`
          }`
        );
        wordsWrap.appendChild(wordBtn);
      }

      const toolbar = document.createElement("div");
      toolbar.className = "sentence-toolbar";

      const recBtn = document.createElement("button");
      recBtn.type = "button";
      recBtn.className = "btn btn-record btn-sm";
      recBtn.dataset.action = "record-sentence";
      recBtn.dataset.sentenceIdx = String(sentence.sentenceIdx);
      recBtn.innerHTML = `<span class="rec-indicator" aria-hidden="true"></span><span>Record Sentence</span>`;

      const meterWrap = document.createElement("div");
      meterWrap.className = "sentence-meter-wrap";
      meterWrap.dataset.sentenceMeterWrap = String(sentence.sentenceIdx);
      meterWrap.hidden = true;

      const sTimer = document.createElement("span");
      sTimer.className = "timer-readout";
      sTimer.dataset.sentenceTimer = String(sentence.sentenceIdx);
      sTimer.textContent = "00:00";

      const sBar = document.createElement("div");
      sBar.className = "sentence-meter-bar";
      const sFill = document.createElement("div");
      sFill.className = "sentence-meter-fill";
      sFill.dataset.sentenceMeterFill = String(sentence.sentenceIdx);
      sBar.appendChild(sFill);
      meterWrap.append(sTimer, sBar);

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "btn btn-secondary btn-sm";
      playBtn.dataset.action = "play-sentence";
      playBtn.dataset.sentenceIdx = String(sentence.sentenceIdx);
      playBtn.textContent = "Play Mine";

      const rerecordBtn = document.createElement("button");
      rerecordBtn.type = "button";
      rerecordBtn.className = "btn btn-secondary btn-sm";
      rerecordBtn.dataset.action = "rerecord-sentence";
      rerecordBtn.dataset.sentenceIdx = String(sentence.sentenceIdx);
      rerecordBtn.textContent = "Re-record";

      const listenBtn = document.createElement("button");
      listenBtn.type = "button";
      listenBtn.className = "btn btn-ghost btn-sm";
      listenBtn.dataset.action = "listen-sentence";
      listenBtn.dataset.sentenceIdx = String(sentence.sentenceIdx);
      listenBtn.textContent = "Listen Native";

      toolbar.append(recBtn, meterWrap, playBtn, rerecordBtn, listenBtn);
      card.append(header, wordsWrap, toolbar);
      fragment.appendChild(card);
    }

    els.sentencesContainer.appendChild(fragment);
    recalculateScores();
    syncControls();
  }

  function syncControls() {
    const hasSentences = sentences.length > 0;
    const isIdle = appState === APP_STATE.IDLE;
    const isRecFull = appState === APP_STATE.RECORDING_FULL;
    const isRecSentence = appState === APP_STATE.RECORDING_SENTENCE;
    const isRecWord = appState === APP_STATE.RECORDING_WORD;
    const isProcessing = appState === APP_STATE.PROCESSING;

    els.recordFullBtn.disabled = !hasSentences || isStartingCapture || (!isIdle && !isRecFull);
    els.recordFullBtn.classList.toggle("is-recording", isRecFull);
    if (isRecFull) {
      els.recordFullLabel.textContent = "Stop & Evaluate";
    } else if (isProcessing && activeSentenceIdx === null && !modalState.open) {
      els.recordFullLabel.textContent = "Evaluating...";
    } else {
      els.recordFullLabel.textContent = "Record Full Passage";
    }

    els.playFullBtn.disabled = !fullAudioUrl || isRecFull || isRecSentence || isRecWord || isStartingCapture;
    els.rerecordFullBtn.disabled = !fullAudioUrl || !isIdle || isStartingCapture;

    const cards = els.sentencesContainer.querySelectorAll("[data-sentence-card]");
    for (const card of cards) {
      const sIdx = Number(card.dataset.sentenceCard);
      const isThisRec = isRecSentence && activeSentenceIdx === sIdx;
      const isThisProc = isProcessing && activeSentenceIdx === sIdx;

      card.classList.toggle("is-active-recording", isThisRec);

      const recBtn = card.querySelector('[data-action="record-sentence"]');
      if (recBtn) {
        const recText = recBtn.querySelector("span:last-child");
        recBtn.disabled = isStartingCapture || (!isIdle && !isThisRec);
        recBtn.classList.toggle("is-recording", isThisRec);
        if (recText) {
          recText.textContent = isThisRec ? "Stop" : isThisProc ? "Evaluating..." : "Record Sentence";
        }
      }

      const meterWrap = card.querySelector(`[data-sentence-meter-wrap="${sIdx}"]`);
      if (meterWrap) {
        meterWrap.hidden = !isThisRec;
      }

      const hasUrl = sentenceAudioUrls.has(sIdx);
      const playBtn = card.querySelector('[data-action="play-sentence"]');
      const rerecordBtn = card.querySelector('[data-action="rerecord-sentence"]');
      const listenBtn = card.querySelector('[data-action="listen-sentence"]');
      if (playBtn) {
        playBtn.disabled = !hasUrl || isRecFull || isRecSentence || isRecWord || isStartingCapture;
      }
      if (rerecordBtn) {
        rerecordBtn.disabled = !hasUrl || !isIdle || isStartingCapture;
      }
      if (listenBtn) {
        listenBtn.disabled = isRecFull || isRecSentence || isRecWord || isStartingCapture;
      }
    }

    els.modalListenNormalBtn.disabled = !modalState.open || isRecWord;
    els.modalListenSlowBtn.disabled = !modalState.open || isRecWord;
    els.modalRecordBtn.disabled = !modalState.open || isStartingCapture || (!isIdle && !isRecWord);
    els.modalRecordBtn.classList.toggle("is-recording", isRecWord);
    if (isRecWord) {
      els.modalRecordLabel.textContent = "Stop";
    } else if (isProcessing && modalState.open) {
      els.modalRecordLabel.textContent = "Evaluating...";
    } else {
      els.modalRecordLabel.textContent = "Record Word";
    }
    els.modalPlayBtn.disabled = !modalState.audioUrl || isRecWord;
    syncTeleprompterUI();
  }

  function applyTeleprompterAppearance() {
    const size = teleprompterState.fontSize ?? getDefaultTpFontSize();
    els.teleprompterCard.style.setProperty("--tp-font-size", `${size}px`);
    els.teleprompterFontReadout.textContent = `${size}px`;
    els.teleprompterFontDec.disabled = size <= TP_FONT_MIN;
    els.teleprompterFontInc.disabled = size >= TP_FONT_MAX;

    const isLight = teleprompterState.theme === "light";
    els.teleprompterCard.classList.toggle("theme-light", isLight);
    els.teleprompterCard.classList.toggle("theme-dark", !isLight);
    els.teleprompterThemeBtn.textContent = isLight ? "Dark Mode" : "Light Paper";
    els.teleprompterThemeBtn.setAttribute("aria-pressed", String(isLight));
  }

  function renderTeleprompterSentences() {
    els.teleprompterSentences.innerHTML = "";
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i];
      const block = document.createElement("button");
      block.type = "button";
      block.className = "teleprompter-sentence-block";
      if (i === teleprompterState.activeSentenceIdx) {
        block.classList.add("is-active");
      }
      block.dataset.tpSentenceIdx = String(i);

      const num = document.createElement("span");
      num.className = "teleprompter-sentence-num";
      num.textContent = String(i + 1);

      const textSpan = document.createElement("span");
      textSpan.className = "teleprompter-sentence-text";
      textSpan.textContent = s.text;

      block.append(num, textSpan);
      fragment.appendChild(block);
    }
    els.teleprompterSentences.appendChild(fragment);
  }

  function setTeleprompterActiveSentence(idx, { scroll = true } = {}) {
    if (sentences.length === 0) return;
    const clamped = Math.max(0, Math.min(sentences.length - 1, idx));
    teleprompterState.activeSentenceIdx = clamped;
    const blocks = els.teleprompterSentences.querySelectorAll("[data-tp-sentence-idx]");
    for (const block of blocks) {
      const bIdx = Number(block.dataset.tpSentenceIdx);
      const active = bIdx === clamped;
      block.classList.toggle("is-active", active);
      if (active && scroll) {
        block.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }

  function stepTeleprompterSentence(delta) {
    if (!teleprompterState.open || sentences.length === 0) return;
    setTeleprompterActiveSentence(teleprompterState.activeSentenceIdx + delta, { scroll: true });
  }

  function showTeleprompterAlert(message) {
    els.teleprompterAlertText.textContent = message;
    els.teleprompterAlert.hidden = false;
  }

  function hideTeleprompterAlert() {
    els.teleprompterAlert.hidden = true;
    els.teleprompterAlertText.textContent = "";
  }

  function syncTeleprompterUI() {
    if (!teleprompterState.open) return;
    const isRecFull = appState === APP_STATE.RECORDING_FULL;
    const isProcFull = appState === APP_STATE.PROCESSING && activeSentenceIdx === null && !modalState.open;
    const isAwaitingRetry = teleprompterState.awaitingRetry && !isRecFull && !isProcFull;

    els.teleprompterRecDot.classList.remove("is-recording", "is-paused", "is-analyzing");
    if (isProcFull) {
      els.teleprompterRecDot.classList.add("is-analyzing");
      els.teleprompterStatusLabel.textContent = "Analyzing Pronunciation...";
    } else if (isRecFull) {
      els.teleprompterRecDot.classList.add("is-recording");
      els.teleprompterStatusLabel.textContent = "Recording Full Passage";
    } else if (isStartingCapture) {
      els.teleprompterRecDot.classList.add("is-paused");
      els.teleprompterStatusLabel.textContent = "Connecting Microphone...";
    } else if (isAwaitingRetry) {
      els.teleprompterRecDot.classList.add("is-paused");
      els.teleprompterStatusLabel.textContent = "Ready to Restart";
    } else {
      els.teleprompterRecDot.classList.add("is-paused");
      els.teleprompterStatusLabel.textContent = "Full Passage Teleprompter";
    }

    els.teleprompterProcessing.hidden = !isProcFull;
    els.teleprompterStopBtn.disabled = !isRecFull || isStartingCapture || isProcFull;
    els.teleprompterRestartBtn.disabled = isStartingCapture || isProcFull;
    els.teleprompterCancelBtn.disabled = false;
    els.teleprompterHeaderCancel.disabled = false;

    if (isProcFull) {
      els.teleprompterStopLabel.textContent = "Analyzing...";
    } else {
      els.teleprompterStopLabel.textContent = "Stop & Evaluate (Space)";
    }
  }

  function closeTeleprompterOverlay({ restoreFocus = true } = {}) {
    if (!teleprompterState.open) return;
    teleprompterState.open = false;
    teleprompterState.awaitingRetry = false;
    els.teleprompterOverlay.hidden = true;
    els.teleprompterTimer.textContent = "00:00";
    drawTeleprompterMeter(els.teleprompterMeter, 0, teleprompterState.theme === "light");
    hideTeleprompterAlert();
    els.teleprompterProcessing.hidden = true;
    syncBodyScrollLock();
    syncControls();

    if (restoreFocus && teleprompterState.lastFocusEl && typeof teleprompterState.lastFocusEl.focus === "function") {
      teleprompterState.lastFocusEl.focus();
    }
    teleprompterState.lastFocusEl = null;
  }

  async function abortOngoingWork() {
    activeJobToken += 1;
    isStartingCapture = false;
    whisper.cancelPending("Operation cancelled");
    if (audioManager.hasActiveSession) {
      await audioManager.abort();
    }
    activeSentenceIdx = null;
    els.fullTimer.textContent = "00:00";
    drawLevelMeter(els.fullMeter, 0);
    els.teleprompterTimer.textContent = "00:00";
    drawTeleprompterMeter(els.teleprompterMeter, 0, teleprompterState.theme === "light");
    els.modalTimer.textContent = "00:00";
    drawLevelMeter(els.modalMeter, 0);
    appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
    syncControls();
  }

  function analyzePassageText(text, preservedEvaluations = null) {
    revokeAllAudioUrls();
    const parsed = parsePassage(text, ipaDict);

    if (Array.isArray(preservedEvaluations) && preservedEvaluations.length === parsed.length) {
      for (let s = 0; s < parsed.length; s++) {
        const savedWords = preservedEvaluations[s]?.words;
        if (Array.isArray(savedWords) && savedWords.length === parsed[s].words.length) {
          for (let w = 0; w < parsed[s].words.length; w++) {
            const target = parsed[s].words[w];
            const saved = savedWords[w];
            if (!target.isPunctuation && saved && typeof saved.score === "number") {
              target.score = saved.score;
              target.status = saved.status || classifyScore(saved.score);
              target.heard = saved.heard || "";
              target.heardIpa = saved.heardIpa || "";
            }
          }
        }
      }
    }

    sentences = parsed;
    renderSentences();
    scheduleSaveSession();
  }

  function refreshAllWordIpas() {
    for (const sentence of sentences) {
      for (const word of sentence.words) {
        if (!word.isPunctuation && word.clean) {
          word.ipa = ipaDict.resolve(word.clean);
          updateWordElement(sentence.sentenceIdx, word.wordIdx);
        }
      }
    }
    if (modalState.open) {
      const word = sentences[modalState.sentenceIdx]?.words[modalState.wordIdx];
      if (word) {
        els.modalTargetIpa.textContent = word.ipa || "~/.../";
        els.modalCompareTargetIpa.textContent = word.ipa || "~/.../";
      }
    }
  }

  function updateModalFeedback({
    score,
    status,
    heard,
    heardIpa,
    attempts,
    bestScore,
    targetIpa
  }) {
    const meta = statusBadgeMeta(status, score);
    els.modalFeedbackBox.classList.remove(
      "feedback-neutral",
      "feedback-correct",
      "feedback-minor",
      "feedback-major"
    );
    els.modalFeedbackBox.classList.add(meta.boxClass);

    els.modalStatusBadge.classList.remove(
      "badge-neutral",
      "badge-correct",
      "badge-minor",
      "badge-major"
    );
    els.modalStatusBadge.classList.add(meta.badgeClass);
    els.modalStatusBadge.textContent = meta.label;

    els.modalScore.textContent = score === null || score === undefined ? "--%" : `${score}%`;
    els.modalAttempts.textContent = `Attempts: ${attempts}`;
    els.modalBestScore.textContent =
      bestScore === null || bestScore === undefined ? "Best Score: --%" : `Best Score: ${bestScore}%`;
    els.modalCompareTargetIpa.textContent = targetIpa || "~/.../";
    els.modalHeard.textContent = heard ? heard : score !== null ? "(none)" : "—";
    els.modalHeardIpa.textContent = heardIpa || "—";
  }

  function openWordModal(sentenceIdx, wordIdx) {
    const word = sentences[sentenceIdx]?.words[wordIdx];
    if (!word || word.isPunctuation) return;

    modalState.open = true;
    modalState.sentenceIdx = sentenceIdx;
    modalState.wordIdx = wordIdx;
    modalState.attempts = 0;
    modalState.bestScore = word.score !== null && word.score !== undefined ? word.score : null;
    safeRevokeAudioUrl(modalState.audioUrl);
    modalState.audioUrl = null;
    modalState.lastFocusEl = document.activeElement;

    els.modalWord.textContent = word.clean;
    els.modalTargetIpa.textContent = word.ipa || "~/.../";
    els.modalTimer.textContent = "00:00";
    drawLevelMeter(els.modalMeter, 0);

    updateModalFeedback({
      score: word.score,
      status: word.status,
      heard: word.heard,
      heardIpa: word.heardIpa,
      attempts: 0,
      bestScore: modalState.bestScore,
      targetIpa: word.ipa
    });

    els.wordModal.hidden = false;
    syncBodyScrollLock();
    syncControls();
    els.modalListenNormalBtn.focus();
  }

  async function closeWordModal() {
    if (!modalState.open) return;
    stopAllAudio();
    if (appState === APP_STATE.RECORDING_WORD || appState === APP_STATE.PROCESSING) {
      await abortOngoingWork();
    }
    safeRevokeAudioUrl(modalState.audioUrl);
    modalState.audioUrl = null;
    modalState.open = false;
    modalState.sentenceIdx = -1;
    modalState.wordIdx = -1;
    els.wordModal.hidden = true;
    syncBodyScrollLock();
    syncControls();

    if (modalState.lastFocusEl && typeof modalState.lastFocusEl.focus === "function") {
      modalState.lastFocusEl.focus();
    }
  }

  const whisper = new WhisperClient({
    onProgress: ({ percent, file }) => {
      els.modelProgressFill.style.width = `${percent}%`;
      const fileLabel = file ? ` (${file})` : "";
      els.modelStatusText.textContent = `Loading Whisper AI... ${percent}%${fileLabel}`;
    },
    onRecovering: () => {
      modelReady = false;
      els.modelStatusPanel.classList.remove("status-ready", "status-error");
      els.modelStatusPanel.classList.add("status-loading");
      els.modelStatusDot.classList.remove("dot-ready", "dot-error");
      els.modelStatusDot.classList.add("dot-loading");
      els.modelProgressTrack.hidden = false;
      els.modelProgressFill.style.width = "0%";
      els.retryModelBtn.hidden = true;
      els.modelStatusText.textContent = "Recovering Whisper AI...";
      syncControls();
    },
    onReady: () => {
      modelReady = true;
      if (appState === APP_STATE.MODEL_LOADING) {
        appState = APP_STATE.IDLE;
      }
      els.modelStatusPanel.classList.remove("status-loading", "status-error");
      els.modelStatusPanel.classList.add("status-ready");
      els.modelStatusDot.classList.remove("dot-loading", "dot-error");
      els.modelStatusDot.classList.add("dot-ready");
      els.modelProgressTrack.hidden = true;
      els.retryModelBtn.hidden = true;
      els.modelStatusText.textContent = "Offline AI Ready";
      syncControls();
    },
    onLoadError: (message) => {
      modelReady = false;
      appState = APP_STATE.MODEL_LOADING;
      els.modelStatusPanel.classList.remove("status-loading", "status-ready");
      els.modelStatusPanel.classList.add("status-error");
      els.modelStatusDot.classList.remove("dot-loading", "dot-ready");
      els.modelStatusDot.classList.add("dot-error");
      els.modelStatusText.textContent = "AI Model Load Failed";
      els.retryModelBtn.hidden = false;
      showBanner(`Speech AI failed to load: ${message}`, "error");
      syncControls();
    }
  });

  async function openTeleprompterAndRecord() {
    if (appState !== APP_STATE.IDLE || isStartingCapture || sentences.length === 0) return;
    teleprompterState.lastFocusEl = document.activeElement;
    teleprompterState.open = true;
    teleprompterState.activeSentenceIdx = 0;
    teleprompterState.awaitingRetry = false;
    applyTeleprompterAppearance();
    renderTeleprompterSentences();
    hideTeleprompterAlert();
    els.teleprompterTimer.textContent = "00:00";
    drawTeleprompterMeter(els.teleprompterMeter, 0, teleprompterState.theme === "light");
    els.teleprompterOverlay.hidden = false;
    els.teleprompterReadingStage.scrollTop = 0;
    syncBodyScrollLock();
    syncTeleprompterUI();
    els.teleprompterStopBtn.focus();

    const started = await startFullRecording();
    if (!started && teleprompterState.open) {
      closeTeleprompterOverlay({ restoreFocus: true });
    }
  }

  async function restartTeleprompterRecording() {
    if (!teleprompterState.open || isStartingCapture) return;
    if (appState === APP_STATE.PROCESSING) return;

    await abortOngoingWork();
    if (!teleprompterState.open) return;

    teleprompterState.awaitingRetry = false;
    hideTeleprompterAlert();
    setTeleprompterActiveSentence(0, { scroll: true });
    els.teleprompterTimer.textContent = "00:00";
    drawTeleprompterMeter(els.teleprompterMeter, 0, teleprompterState.theme === "light");

    if (appState !== APP_STATE.IDLE) return;
    const started = await startFullRecording();
    if (!started && teleprompterState.open) {
      teleprompterState.awaitingRetry = true;
      showTeleprompterAlert("Microphone unavailable. Check permissions and click Restart Recording or Cancel.");
      syncTeleprompterUI();
    } else if (started && teleprompterState.open) {
      els.teleprompterStopBtn.focus();
    }
  }

  async function cancelAndCloseTeleprompter() {
    if (!teleprompterState.open) return;
    await abortOngoingWork();
    closeTeleprompterOverlay({ restoreFocus: true });
  }

  async function startFullRecording() {
    if (appState !== APP_STATE.IDLE || isStartingCapture || sentences.length === 0) return false;
    hideBanner();
    stopAllAudio();

    const startToken = ++activeJobToken;
    isStartingCapture = true;
    syncControls();

    try {
      await audioManager.start({
        onLevel: (lvl) => {
          drawLevelMeter(els.fullMeter, lvl);
          if (teleprompterState.open) {
            drawTeleprompterMeter(els.teleprompterMeter, lvl, teleprompterState.theme === "light");
          }
        },
        onTick: (sec) => {
          const formatted = formatTimer(sec);
          els.fullTimer.textContent = formatted;
          if (teleprompterState.open) {
            els.teleprompterTimer.textContent = formatted;
          }
        }
      });
      if (startToken !== activeJobToken) {
        await audioManager.abort();
        return false;
      }
      appState = APP_STATE.RECORDING_FULL;
      activeSentenceIdx = null;
      teleprompterState.awaitingRetry = false;
      return true;
    } catch (err) {
      if (startToken === activeJobToken) {
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        showBanner(err?.message || "Unable to start recording.", "error");
      }
      return false;
    } finally {
      isStartingCapture = false;
      syncControls();
    }
  }

  async function stopFullRecording() {
    if (appState !== APP_STATE.RECORDING_FULL) return;
    const jobToken = ++activeJobToken;
    appState = APP_STATE.PROCESSING;
    hideTeleprompterAlert();
    syncControls();

    let keepOverlayForRetry = false;
    let evaluatedSuccess = false;

    try {
      const captured = await audioManager.stop();
      if (!captured) return;
      if (jobToken !== activeJobToken) {
        safeRevokeAudioUrl(captured.audioUrl);
        return;
      }

      safeRevokeAudioUrl(fullAudioUrl);
      fullAudioUrl = captured.audioUrl;
      syncControls();

      const allRefWords = sentences.flatMap((s) =>
        s.words.filter((w) => !w.isPunctuation && w.clean)
      );
      const expectedWords = allRefWords.flatMap((w) => [w.clean, ...expandWordToken(w.clean)]);
      const audioSamples = captured.float32Audio;
      captured.float32Audio = null;
      const { promise } = whisper.transcribe(audioSamples, "full", expectedWords);
      const result = await promise;
      if (jobToken !== activeJobToken) return;

      if (!result.text) {
        const msg = "No clear speech recognized. Please speak closer to the microphone and try again.";
        if (teleprompterState.open) {
          keepOverlayForRetry = true;
          teleprompterState.awaitingRetry = true;
          showTeleprompterAlert(msg);
        } else {
          showBanner(msg);
        }
        return;
      }

      const evaluation = evaluateTokens(allRefWords, result.text, ipaDict);
      for (const res of evaluation.wordResults) {
        const target = sentences[res.sentenceIdx]?.words[res.wordIdx];
        if (target) {
          target.score = res.score;
          target.status = res.status;
          target.heard = res.heard;
          target.heardIpa = res.heardIpa;
          updateWordElement(res.sentenceIdx, res.wordIdx);
        }
      }
      recalculateScores();
      scheduleSaveSession();
      evaluatedSuccess = true;
    } catch (err) {
      if (jobToken !== activeJobToken) return;
      if (err instanceof AudioValidationError) {
        if (teleprompterState.open) {
          keepOverlayForRetry = true;
          teleprompterState.awaitingRetry = true;
          showTeleprompterAlert(err.message);
        } else {
          showBanner(err.message);
        }
      } else {
        if (teleprompterState.open) {
          closeTeleprompterOverlay({ restoreFocus: true });
        }
        showBanner(err?.message || "Evaluation failed.", "error");
      }
    } finally {
      if (jobToken === activeJobToken) {
        els.fullTimer.textContent = "00:00";
        drawLevelMeter(els.fullMeter, 0);
        els.teleprompterTimer.textContent = "00:00";
        drawTeleprompterMeter(els.teleprompterMeter, 0, teleprompterState.theme === "light");
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;

        if (evaluatedSuccess && teleprompterState.open) {
          closeTeleprompterOverlay({ restoreFocus: false });
          if (els.sentencesHeading) {
            els.sentencesHeading.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        } else if (!keepOverlayForRetry && teleprompterState.open && !teleprompterState.awaitingRetry) {
          closeTeleprompterOverlay({ restoreFocus: true });
        } else {
          syncControls();
        }
      }
    }
  }

  async function startSentenceRecording(sentenceIdx) {
    if (appState !== APP_STATE.IDLE || isStartingCapture || !sentences[sentenceIdx]) return;
    hideBanner();
    stopAllAudio();

    const startToken = ++activeJobToken;
    isStartingCapture = true;
    syncControls();

    try {
      await audioManager.start({
        onLevel: (lvl) => {
          const fill = els.sentencesContainer.querySelector(
            `[data-sentence-meter-fill="${sentenceIdx}"]`
          );
          if (fill) {
            fill.style.width = `${Math.round(lvl * 100)}%`;
          }
        },
        onTick: (sec) => {
          const timerEl = els.sentencesContainer.querySelector(
            `[data-sentence-timer="${sentenceIdx}"]`
          );
          if (timerEl) {
            timerEl.textContent = formatTimer(sec);
          }
        }
      });
      if (startToken !== activeJobToken) {
        await audioManager.abort();
        return;
      }
      appState = APP_STATE.RECORDING_SENTENCE;
      activeSentenceIdx = sentenceIdx;
    } catch (err) {
      if (startToken === activeJobToken) {
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        showBanner(err?.message || "Unable to start recording.", "error");
      }
    } finally {
      isStartingCapture = false;
      syncControls();
    }
  }

  async function stopSentenceRecording() {
    if (appState !== APP_STATE.RECORDING_SENTENCE || activeSentenceIdx === null) return;
    const sIdx = activeSentenceIdx;
    const jobToken = ++activeJobToken;
    appState = APP_STATE.PROCESSING;
    syncControls();

    try {
      const captured = await audioManager.stop();
      if (!captured) return;
      if (jobToken !== activeJobToken) {
        safeRevokeAudioUrl(captured.audioUrl);
        return;
      }

      safeRevokeAudioUrl(sentenceAudioUrls.get(sIdx));
      sentenceAudioUrls.set(sIdx, captured.audioUrl);
      syncControls();

      const sentence = sentences[sIdx];
      if (!sentence) return;
      const refWords = sentence.words.filter((w) => !w.isPunctuation && w.clean);
      const expectedWords = refWords.flatMap((w) => [w.clean, ...expandWordToken(w.clean)]);
      const audioSamples = captured.float32Audio;
      captured.float32Audio = null;
      const { promise } = whisper.transcribe(audioSamples, "sentence", expectedWords);
      const result = await promise;
      if (jobToken !== activeJobToken) return;

      if (!result.text) {
        showBanner("No clear speech recognized for this sentence. Please try again.");
        return;
      }

      const evaluation = evaluateTokens(refWords, result.text, ipaDict);
      for (const res of evaluation.wordResults) {
        const target = sentences[res.sentenceIdx]?.words[res.wordIdx];
        if (target) {
          target.score = res.score;
          target.status = res.status;
          target.heard = res.heard;
          target.heardIpa = res.heardIpa;
          updateWordElement(res.sentenceIdx, res.wordIdx);
        }
      }
      recalculateScores();
      scheduleSaveSession();
    } catch (err) {
      if (jobToken !== activeJobToken) return;
      if (err instanceof AudioValidationError) {
        showBanner(err.message);
      } else {
        showBanner(err?.message || "Sentence evaluation failed.", "error");
      }
    } finally {
      if (jobToken === activeJobToken) {
        const timerEl = els.sentencesContainer.querySelector(
          `[data-sentence-timer="${sIdx}"]`
        );
        if (timerEl) timerEl.textContent = "00:00";
        const fillEl = els.sentencesContainer.querySelector(
          `[data-sentence-meter-fill="${sIdx}"]`
        );
        if (fillEl) fillEl.style.width = "0%";
        activeSentenceIdx = null;
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        syncControls();
      }
    }
  }

  async function startWordRecording() {
    if (appState !== APP_STATE.IDLE || isStartingCapture || !modalState.open) return;
    hideBanner();
    stopAllAudio();

    const startToken = ++activeJobToken;
    isStartingCapture = true;
    syncControls();

    try {
      await audioManager.start({
        onLevel: (lvl) => drawLevelMeter(els.modalMeter, lvl),
        onTick: (sec) => {
          els.modalTimer.textContent = formatTimer(sec);
        }
      });
      if (startToken !== activeJobToken || !modalState.open) {
        await audioManager.abort();
        return;
      }
      appState = APP_STATE.RECORDING_WORD;
    } catch (err) {
      if (startToken === activeJobToken) {
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        showBanner(err?.message || "Unable to start word recording.", "error");
      }
    } finally {
      isStartingCapture = false;
      syncControls();
    }
  }

  async function stopWordRecording() {
    if (appState !== APP_STATE.RECORDING_WORD || !modalState.open) return;
    const sIdx = modalState.sentenceIdx;
    const wIdx = modalState.wordIdx;
    const word = sentences[sIdx]?.words[wIdx];
    if (!word) {
      await abortOngoingWork();
      return;
    }

    const jobToken = ++activeJobToken;
    appState = APP_STATE.PROCESSING;
    syncControls();

    try {
      const captured = await audioManager.stop({ padSilenceMs: 300 });
      if (!captured) return;
      if (jobToken !== activeJobToken) {
        safeRevokeAudioUrl(captured.audioUrl);
        return;
      }

      safeRevokeAudioUrl(modalState.audioUrl);
      modalState.audioUrl = captured.audioUrl;
      syncControls();

      const expectedWords = [word.clean, ...expandWordToken(word.clean)];
      const audioSamples = captured.float32Audio;
      captured.float32Audio = null;
      const { promise } = whisper.transcribe(audioSamples, "word", expectedWords);
      const workerResult = await promise;
      if (jobToken !== activeJobToken || !modalState.open) return;

      if (!workerResult.text) {
        showBanner("No clear speech recognized. Speak clearly and try again.");
        return;
      }

      const evalResult = evaluateSingleWord(word.clean, workerResult.text, ipaDict);
      modalState.attempts += 1;
      modalState.bestScore =
        modalState.bestScore === null
          ? evalResult.score
          : Math.max(modalState.bestScore, evalResult.score);

      updateModalFeedback({
        score: evalResult.score,
        status: evalResult.status,
        heard: evalResult.heard,
        heardIpa: evalResult.heardIpa,
        attempts: modalState.attempts,
        bestScore: modalState.bestScore,
        targetIpa: word.ipa
      });

      if (word.score === null || evalResult.score > word.score) {
        word.score = evalResult.score;
        word.status = evalResult.status;
        word.heard = evalResult.heard;
        word.heardIpa = evalResult.heardIpa;
        updateWordElement(sIdx, wIdx);
        recalculateScores();
        scheduleSaveSession();
      }
    } catch (err) {
      if (jobToken !== activeJobToken) return;
      if (err instanceof AudioValidationError) {
        showBanner(err.message);
      } else {
        showBanner(err?.message || "Word evaluation failed.", "error");
      }
    } finally {
      if (jobToken === activeJobToken) {
        els.modalTimer.textContent = "00:00";
        drawLevelMeter(els.modalMeter, 0);
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        syncControls();
      }
    }
  }

  els.statusBannerClose.addEventListener("click", hideBanner);

  els.retryModelBtn.addEventListener("click", () => {
    hideBanner();
    els.modelStatusPanel.classList.remove("status-error", "status-ready");
    els.modelStatusPanel.classList.add("status-loading");
    els.modelStatusDot.classList.remove("dot-error", "dot-ready");
    els.modelStatusDot.classList.add("dot-loading");
    els.modelProgressFill.style.width = "0%";
    els.modelProgressTrack.hidden = false;
    els.retryModelBtn.hidden = true;
    els.modelStatusText.textContent = "Retrying Whisper AI...";
    whisper.init();
  });

  els.analyzeBtn.addEventListener("click", async () => {
    hideBanner();
    stopAllAudio();
    await abortOngoingWork();
    if (teleprompterState.open) {
      closeTeleprompterOverlay({ restoreFocus: false });
    }
    if (modalState.open) {
      await closeWordModal();
    }
    analyzePassageText(els.passageInput.value);
  });

  els.clearBtn.addEventListener("click", async () => {
    hideBanner();
    stopAllAudio();
    await abortOngoingWork();
    if (teleprompterState.open) {
      closeTeleprompterOverlay({ restoreFocus: false });
    }
    if (modalState.open) {
      await closeWordModal();
    }
    els.passageInput.value = "";
    analyzePassageText("");
  });

  els.loadSampleBtn.addEventListener("click", async () => {
    hideBanner();
    stopAllAudio();
    await abortOngoingWork();
    if (teleprompterState.open) {
      closeTeleprompterOverlay({ restoreFocus: false });
    }
    if (modalState.open) {
      await closeWordModal();
    }
    els.passageInput.value = SAMPLE_PASSAGE;
    analyzePassageText(SAMPLE_PASSAGE);
  });

  els.resetSessionBtn.addEventListener("click", async () => {
    hideBanner();
    stopAllAudio();
    await abortOngoingWork();
    if (teleprompterState.open) {
      closeTeleprompterOverlay({ restoreFocus: false });
    }
    if (modalState.open) {
      await closeWordModal();
    }
    clearTimeout(saveTimer);
    safeStorageRemove(STORAGE_KEY);
    els.passageInput.value = SAMPLE_PASSAGE;
    revokeAllAudioUrls();
    sentences = parsePassage(SAMPLE_PASSAGE, ipaDict);
    renderSentences();
    showBanner("Session reset. Saved scores and recordings cleared.", "info");
  });

  els.passageInput.addEventListener("input", () => {
    scheduleSaveSession();
  });

  els.recordFullBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.RECORDING_FULL) {
      await stopFullRecording();
    } else if (appState === APP_STATE.IDLE) {
      await openTeleprompterAndRecord();
    }
  });

  els.playFullBtn.addEventListener("click", () => {
    playUrl(fullAudioUrl);
  });

  els.rerecordFullBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.IDLE) {
      await openTeleprompterAndRecord();
    }
  });

  els.teleprompterFontDec.addEventListener("click", (event) => {
    const current = teleprompterState.fontSize ?? getDefaultTpFontSize();
    teleprompterState.fontSize = clampTpFontSize(current - TP_FONT_STEP);
    saveTeleprompterPrefs();
    applyTeleprompterAppearance();
    if (event.detail > 0) els.teleprompterFontDec.blur();
  });

  els.teleprompterFontInc.addEventListener("click", (event) => {
    const current = teleprompterState.fontSize ?? getDefaultTpFontSize();
    teleprompterState.fontSize = clampTpFontSize(current + TP_FONT_STEP);
    saveTeleprompterPrefs();
    applyTeleprompterAppearance();
    if (event.detail > 0) els.teleprompterFontInc.blur();
  });

  els.teleprompterFontReset.addEventListener("click", (event) => {
    teleprompterState.fontSize = null;
    saveTeleprompterPrefs();
    applyTeleprompterAppearance();
    if (event.detail > 0) els.teleprompterFontReset.blur();
  });

  els.teleprompterThemeBtn.addEventListener("click", (event) => {
    teleprompterState.theme = teleprompterState.theme === "light" ? "dark" : "light";
    saveTeleprompterPrefs();
    applyTeleprompterAppearance();
    drawTeleprompterMeter(els.teleprompterMeter, 0, teleprompterState.theme === "light");
    if (event.detail > 0) els.teleprompterThemeBtn.blur();
  });

  els.teleprompterSentences.addEventListener("click", (event) => {
    const block = event.target.closest("[data-tp-sentence-idx]");
    if (!block) return;
    const idx = Number(block.dataset.tpSentenceIdx);
    setTeleprompterActiveSentence(idx, { scroll: true });
    if (event.detail > 0) {
      block.blur();
    }
  });

  els.teleprompterStopBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.RECORDING_FULL) {
      await stopFullRecording();
    }
  });

  els.teleprompterRestartBtn.addEventListener("click", async () => {
    await restartTeleprompterRecording();
  });

  els.teleprompterCancelBtn.addEventListener("click", async () => {
    await cancelAndCloseTeleprompter();
  });

  els.teleprompterHeaderCancel.addEventListener("click", async () => {
    await cancelAndCloseTeleprompter();
  });

  els.sentencesContainer.addEventListener("click", async (event) => {
    const wordBtn = event.target.closest(".word-btn");
    if (wordBtn) {
      const sIdx = Number(wordBtn.dataset.sentenceIdx);
      const wIdx = Number(wordBtn.dataset.wordIdx);
      if (
        appState === APP_STATE.RECORDING_FULL ||
        appState === APP_STATE.RECORDING_SENTENCE ||
        appState === APP_STATE.PROCESSING ||
        isStartingCapture
      ) {
        await abortOngoingWork();
      }
      openWordModal(sIdx, wIdx);
      return;
    }

    const actionBtn = event.target.closest("[data-action]");
    if (!actionBtn) return;

    const action = actionBtn.dataset.action;
    const sIdx = Number(actionBtn.dataset.sentenceIdx);

    if (action === "record-sentence") {
      if (appState === APP_STATE.RECORDING_SENTENCE && activeSentenceIdx === sIdx) {
        await stopSentenceRecording();
      } else if (appState === APP_STATE.IDLE) {
        await startSentenceRecording(sIdx);
      }
    } else if (action === "play-sentence") {
      playUrl(sentenceAudioUrls.get(sIdx));
    } else if (action === "rerecord-sentence") {
      if (appState === APP_STATE.IDLE) {
        await startSentenceRecording(sIdx);
      }
    } else if (action === "listen-sentence") {
      stopAllAudio();
      const sentence = sentences[sIdx];
      if (sentence) {
        speech.speak(sentence.text, 1.0);
      }
    }
  });

  els.modalListenNormalBtn.addEventListener("click", (event) => {
    stopAllAudio();
    const word = sentences[modalState.sentenceIdx]?.words[modalState.wordIdx];
    if (word) {
      speech.speak(word.clean, 1.0);
    }
    if (event.detail > 0) {
      els.modalListenNormalBtn.blur();
    }
  });

  els.modalListenSlowBtn.addEventListener("click", (event) => {
    stopAllAudio();
    const word = sentences[modalState.sentenceIdx]?.words[modalState.wordIdx];
    if (word) {
      speech.speak(word.clean, 0.7);
    }
    if (event.detail > 0) {
      els.modalListenSlowBtn.blur();
    }
  });

  els.modalRecordBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.RECORDING_WORD) {
      await stopWordRecording();
    } else if (appState === APP_STATE.IDLE) {
      await startWordRecording();
    }
  });

  els.modalPlayBtn.addEventListener("click", (event) => {
    playUrl(modalState.audioUrl);
    if (event.detail > 0) {
      els.modalPlayBtn.blur();
    }
  });

  els.modalCloseBtn.addEventListener("click", closeWordModal);
  els.modalCloseX.addEventListener("click", closeWordModal);

  els.wordModal.addEventListener("click", (event) => {
    if (event.target === els.wordModal) {
      closeWordModal();
    }
  });

  window.addEventListener("keydown", async (event) => {
    const target = event.target;
    const isTextField =
      target &&
      (target.tagName === "TEXTAREA" ||
        target.tagName === "INPUT" ||
        target.tagName === "SELECT" ||
        target.isContentEditable);

    if (teleprompterState.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        await cancelAndCloseTeleprompter();
        return;
      }

      if (event.key === "ArrowDown" && !isTextField) {
        event.preventDefault();
        stepTeleprompterSentence(1);
        return;
      }

      if (event.key === "ArrowUp" && !isTextField) {
        event.preventDefault();
        stepTeleprompterSentence(-1);
        return;
      }

      const isSpace = event.code === "Space" || event.key === " ";
      const isEnter = event.key === "Enter";
      if ((isSpace || isEnter) && !isTextField) {
        const isExplicitOtherBtn =
          target &&
          target.tagName === "BUTTON" &&
          !target.classList.contains("teleprompter-sentence-block") &&
          target !== els.teleprompterStopBtn;
        if (isExplicitOtherBtn) {
          return;
        }
        event.preventDefault();
        if (appState === APP_STATE.RECORDING_FULL) {
          await stopFullRecording();
        } else if (isSpace && teleprompterState.awaitingRetry && appState === APP_STATE.IDLE) {
          await restartTeleprompterRecording();
        }
      }
      return;
    }

    if (!modalState.open) return;

    if (event.key === "Escape") {
      event.preventDefault();
      await closeWordModal();
      return;
    }

    if (event.code === "Space" || event.key === " ") {
      if (isTextField) {
        return;
      }
      event.preventDefault();
      if (
        target &&
        target.tagName === "BUTTON" &&
        target !== els.modalRecordBtn &&
        (target === els.modalCloseBtn || target === els.modalCloseX)
      ) {
        target.click();
        return;
      }
      if (appState === APP_STATE.RECORDING_WORD) {
        await stopWordRecording();
      } else if (appState === APP_STATE.IDLE) {
        await startWordRecording();
      }
    }
  });

  function restoreInitialSession() {
    let restored = null;
    try {
      const raw = safeStorageGet(STORAGE_KEY);
      if (raw) {
        restored = JSON.parse(raw);
      }
    } catch {
      restored = null;
    }

    if (restored && typeof restored === "object" && typeof restored.passageText === "string") {
      els.passageInput.value = restored.passageText;
      const savedSentences = Array.isArray(restored.sentences) ? restored.sentences : null;
      analyzePassageText(restored.passageText, savedSentences);
    } else {
      els.passageInput.value = SAMPLE_PASSAGE;
      sentences = parsePassage(SAMPLE_PASSAGE, ipaDict);
      renderSentences();
    }
  }

  restoreInitialSession();
  whisper.init();

  ipaDict.load("./ipa-dict.json").then((loaded) => {
    if (loaded) {
      els.ipaDictBadge.textContent = `IPA Dict: ${ipaDict.size.toLocaleString("en-US")} words`;
      els.ipaDictBadge.classList.remove("status-neutral");
      els.ipaDictBadge.classList.add("status-ready");
      refreshAllWordIpas();
    } else {
      els.ipaDictBadge.textContent = "IPA Dict: Built-in Fallback";
    }
  });
}

main();
