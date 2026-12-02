import {
  AudioCaptureManager,
  AudioValidationError,
  revokeAudioUrl
} from "./audio-processor.js";
import {
  IpaDictionary,
  PRACTICE_LIBRARY,
  classifyScore,
  evaluateSingleWord,
  evaluateTokens,
  expandWordToken,
  generatePhonemeCoaching,
  parsePassage,
  segmentIpaPhonemes
} from "./scoring-engine.js";
import {
  APP_STATE,
  ConfettiBurst,
  GAUGE_CIRCUMFERENCE,
  MediaArbitrator,
  SETTINGS_KEY,
  SpeechManager,
  WaveformRenderer,
  WhisperClient,
  classifyWpmPace,
  formatTimer,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  statusBadgeMeta
} from "./studio-core.js";
import { createDictationController } from "./dictation-ui.js";
import { createYouTubeShadowingController } from "./youtube-shadowing.js";

const STORAGE_KEY = "speakclear_session_v2";
const LEGACY_STORAGE_KEY = "speakclear_session_v1";
const TELEPROMPTER_PREFS_KEY = "speakclear_teleprompter_prefs_v1";
const COOP_RELOAD_GUARD_KEY = "speakclear_coop_reload_v1";
const ACTIVE_TAB_KEY = "speakclear_active_tab_v1";
const PRONOUNCE_SUBMODE_KEY = "speakclear_pronounce_submode_v1";

const TP_FONT_MIN = 20;
const TP_FONT_MAX = 48;
const TP_FONT_STEP = 2;

const COMMON_HIGH_FREQ_WORDS = new Set([
  "about", "after", "again", "all", "also", "always", "and", "another", "any",
  "around", "because", "been", "before", "being", "between", "both", "but",
  "could", "doing", "down", "during", "each", "even", "every", "everyone",
  "everyone's", "first", "for", "from", "going", "good", "great", "had",
  "has", "have", "having", "her", "here", "him", "his", "how", "into",
  "its", "just", "know", "like", "little", "long", "made", "make", "many",
  "may", "more", "most", "much", "must", "never", "now", "off",
  "only", "other", "our", "out", "over", "own", "people", "really", "right",
  "said", "same", "see", "she", "should", "since", "some", "something",
  "still", "such", "take", "than", "that", "the", "their", "them", "then",
  "there", "these", "they", "thing", "things", "this", "those", "time",
  "today", "too", "under", "until", "very", "want", "was", "water", "way",
  "well", "were", "what", "when", "where", "which", "while", "who", "will",
  "with", "work", "would", "year", "years", "you", "your"
]);

const TRICKY_PHONEME_WEIGHTS = new Map([
  ["θ", 20],
  ["ð", 18],
  ["ɝ", 16],
  ["ŋ", 14],
  ["ʒ", 20],
  ["dʒ", 16],
  ["tʃ", 16]
]);

const VOWEL_PHONEME_SET = new Set([
  "i", "ɪ", "eɪ", "ɛ", "æ", "ɑ", "ɔ", "oʊ", "ʊ", "u", "ə", "ɝ", "aɪ", "aʊ", "ɔɪ", "e", "o", "a"
]);

function scoreTrickyWordDifficulty(cleanWord, ipa) {
  const w = String(cleanWord || "").toLowerCase();
  if (!w || w.length < 4 || COMMON_HIGH_FREQ_WORDS.has(w)) {
    return 0;
  }
  const phonemes = segmentIpaPhonemes(ipa || "");
  let score = 0;
  let clusterLen = 0;
  let clusterBonus = 0;

  for (const ph of phonemes) {
    const wgt = TRICKY_PHONEME_WEIGHTS.get(ph);
    if (wgt) {
      score += wgt;
    }
    if (VOWEL_PHONEME_SET.has(ph)) {
      clusterLen = 0;
    } else {
      clusterLen += 1;
      if (clusterLen === 2) {
        clusterBonus += 12;
      } else if (clusterLen >= 3) {
        clusterBonus += 10;
      }
    }
  }
  score += clusterBonus;

  const lettersLen = w.replace(/[^a-z]/g, "").length;
  const discrepancy = Math.max(0, lettersLen - phonemes.length);
  if (discrepancy >= 2) {
    score += discrepancy * 8;
  } else if (discrepancy === 1 && lettersLen >= 5) {
    score += 5;
  }

  if (lettersLen >= 6) {
    score += 10 + Math.min(18, (lettersLen - 6) * 3);
  }

  return score;
}

function getDefaultTpFontSize() {
  return typeof window !== "undefined" && window.innerWidth <= 680 ? 22 : 32;
}

function clampTpFontSize(size) {
  const num = Number(size);
  if (!Number.isFinite(num)) return null;
  return Math.max(TP_FONT_MIN, Math.min(TP_FONT_MAX, Math.round(num)));
}

function registerServiceWorkerWithCoopGuard() {
  if (
    !("serviceWorker" in navigator) ||
    (window.location.protocol !== "http:" && window.location.protocol !== "https:")
  ) {
    return;
  }

  const triggerOneTimeReload = () => {
    if (window.crossOriginIsolated || !window.isSecureContext) {
      return;
    }
    try {
      if (window.sessionStorage.getItem(COOP_RELOAD_GUARD_KEY) === "1") {
        return;
      }
      window.sessionStorage.setItem(COOP_RELOAD_GUARD_KEY, "1");
      window.location.reload();
    } catch {
      return;
    }
  };

  navigator.serviceWorker
    .register("./sw.js")
    .then((registration) => {
      if (!window.crossOriginIsolated && window.isSecureContext) {
        if (navigator.serviceWorker.controller) {
          triggerOneTimeReload();
        } else {
          navigator.serviceWorker.addEventListener("controllerchange", triggerOneTimeReload, {
            once: true
          });
          if (registration.active && !navigator.serviceWorker.controller) {
            navigator.serviceWorker.ready.then(() => {
              if (navigator.serviceWorker.controller) {
                triggerOneTimeReload();
              }
            });
          }
        }
      }
    })
    .catch(() => {});
}

function main() {
  const els = {
    appHeader: document.querySelector(".app-header"),
    mainContent: document.querySelector(".main-content"),
    confettiCanvas: document.getElementById("confetti-canvas"),
    protocolWarning: document.getElementById("protocol-warning"),
    tabBtnPronounce: document.getElementById("tab-btn-pronounce"),
    tabBtnDictation: document.getElementById("tab-btn-dictation"),
    tabPronounce: document.getElementById("tab-pronounce"),
    tabDictation: document.getElementById("tab-dictation"),
    pronounceSubmodeText: document.getElementById("pronounce-submode-text"),
    pronounceSubmodeYoutube: document.getElementById("pronounce-submode-youtube"),
    pronounceTextStudio: document.getElementById("pronounce-text-studio"),
    pronounceYoutubeStudio: document.getElementById("pronounce-youtube-studio"),
    modelStatusPanel: document.getElementById("model-status-panel"),
    modelStatusDot: document.getElementById("model-status-dot"),
    modelStatusText: document.getElementById("model-status-text"),
    modelProgressTrack: document.getElementById("model-progress-track"),
    modelProgressFill: document.getElementById("model-progress-fill"),
    retryModelBtn: document.getElementById("retry-model-btn"),
    ipaDictBadge: document.getElementById("ipa-dict-badge"),
    headerNoiseBtn: document.getElementById("header-noise-btn"),
    settingsBtn: document.getElementById("settings-btn"),
    resetSessionBtn: document.getElementById("reset-session-btn"),
    statusBanner: document.getElementById("status-banner"),
    statusBannerText: document.getElementById("status-banner-text"),
    statusBannerClose: document.getElementById("status-banner-close"),
    passageDirtyBadge: document.getElementById("passage-dirty-badge"),
    passageLibrarySelect: document.getElementById("passage-library-select"),
    passageInput: document.getElementById("passage-input"),
    analyzeBtn: document.getElementById("analyze-btn"),
    clearBtn: document.getElementById("clear-btn"),
    accuracyRingProgress: document.getElementById("accuracy-ring-progress"),
    overallAccuracyBadge: document.getElementById("overall-accuracy-badge"),
    wpmBadge: document.getElementById("wpm-badge"),
    wpmPaceTag: document.getElementById("wpm-pace-tag"),
    pausesBadge: document.getElementById("pauses-badge"),
    breakdownGoodCount: document.getElementById("breakdown-good-count"),
    breakdownMinorCount: document.getElementById("breakdown-minor-count"),
    breakdownMajorCount: document.getElementById("breakdown-major-count"),
    breakdownBarGood: document.getElementById("breakdown-bar-good"),
    breakdownBarMinor: document.getElementById("breakdown-bar-minor"),
    breakdownBarMajor: document.getElementById("breakdown-bar-major"),
    recordFullBtn: document.getElementById("record-full-btn"),
    recordFullLabel: document.getElementById("record-full-label"),
    fullTimer: document.getElementById("full-timer"),
    fullMeter: document.getElementById("full-meter"),
    playFullBtn: document.getElementById("play-full-btn"),
    rerecordFullBtn: document.getElementById("rerecord-full-btn"),
    controlNoiseToggle: document.getElementById("control-noise-toggle"),
    drillWeakBtn: document.getElementById("drill-weak-btn"),
    shareCardBtn: document.getElementById("share-card-btn"),
    sentencesHeading: document.getElementById("sentences-heading"),
    inlineIpaQuickToggle: document.getElementById("inline-ipa-quick-toggle"),
    sentencesContainer: document.getElementById("sentences-container"),
    mobileDock: document.getElementById("mobile-dock"),
    mobileRecordBtn: document.getElementById("mobile-record-btn"),
    mobileRecordLabel: document.getElementById("mobile-record-label"),
    mobileMeter: document.getElementById("mobile-meter"),
    mobileAccuracyBadge: document.getElementById("mobile-accuracy-badge"),
    wordPopover: document.getElementById("word-popover"),
    popoverWord: document.getElementById("popover-word"),
    popoverIpa: document.getElementById("popover-ipa"),
    popoverScore: document.getElementById("popover-score"),
    popoverHeard: document.getElementById("popover-heard"),
    popoverTip: document.getElementById("popover-tip"),
    wordModal: document.getElementById("word-modal"),
    drillBar: document.getElementById("drill-bar"),
    drillProgressText: document.getElementById("drill-progress-text"),
    drillMasteredPill: document.getElementById("drill-mastered-pill"),
    drillSkipBtn: document.getElementById("drill-skip-btn"),
    drillNextBtn: document.getElementById("drill-next-btn"),
    drillProgressFill: document.getElementById("drill-progress-fill"),
    drillCompletePanel: document.getElementById("drill-complete-panel"),
    drillCompleteSummary: document.getElementById("drill-complete-summary"),
    drillDoneBtn: document.getElementById("drill-done-btn"),
    modalStudioBody: document.getElementById("modal-studio-body"),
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
    modalCoachingTitle: document.getElementById("modal-coaching-title"),
    modalCoachingTip: document.getElementById("modal-coaching-tip"),
    modalListenNormalBtn: document.getElementById("modal-listen-normal-btn"),
    modalListenSlowBtn: document.getElementById("modal-listen-slow-btn"),
    modalRecordBtn: document.getElementById("modal-record-btn"),
    modalRecordLabel: document.getElementById("modal-record-label"),
    modalTimer: document.getElementById("modal-timer"),
    modalMeter: document.getElementById("modal-meter"),
    modalPlayBtn: document.getElementById("modal-play-btn"),
    modalCloseBtn: document.getElementById("modal-close-btn"),
    focusStudioOverlay: document.getElementById("focus-studio-overlay"),
    focusStudioCard: document.getElementById("focus-studio-card"),
    fsRecDot: document.getElementById("fs-rec-dot"),
    fsModeBadge: document.getElementById("fs-mode-badge"),
    fsStatusLabel: document.getElementById("fs-status-label"),
    fsTimer: document.getElementById("fs-timer"),
    fsSentenceNav: document.getElementById("fs-sentence-nav"),
    fsPrevBtn: document.getElementById("fs-prev-btn"),
    fsSentenceCounter: document.getElementById("fs-sentence-counter"),
    fsNextBtn: document.getElementById("fs-next-btn"),
    fsFontDec: document.getElementById("fs-font-dec"),
    fsFontReadout: document.getElementById("fs-font-readout"),
    fsFontInc: document.getElementById("fs-font-inc"),
    fsFontReset: document.getElementById("fs-font-reset"),
    fsIpaBtn: document.getElementById("fs-ipa-btn"),
    fsNoiseBtn: document.getElementById("fs-noise-btn"),
    fsThemeBtn: document.getElementById("fs-theme-btn"),
    fsHeaderClose: document.getElementById("fs-header-close"),
    fsReadingStage: document.getElementById("fs-reading-stage"),
    fsFullSentences: document.getElementById("fs-full-sentences"),
    fsSentenceStage: document.getElementById("fs-sentence-stage"),
    fsSentenceMetrics: document.getElementById("fs-sentence-metrics"),
    fsSentenceAccuracy: document.getElementById("fs-sentence-accuracy"),
    fsSentenceWpm: document.getElementById("fs-sentence-wpm"),
    fsSentenceTip: document.getElementById("fs-sentence-tip"),
    fsShadowBanner: document.getElementById("fs-shadow-banner"),
    fsShadowText: document.getElementById("fs-shadow-text"),
    fsSentenceWords: document.getElementById("fs-sentence-words"),
    fsWordDrawer: document.getElementById("fs-word-drawer"),
    fsDrawerWord: document.getElementById("fs-drawer-word"),
    fsDrawerIpa: document.getElementById("fs-drawer-ipa"),
    fsDrawerScore: document.getElementById("fs-drawer-score"),
    fsDrawerHeard: document.getElementById("fs-drawer-heard"),
    fsDrawerHeardIpa: document.getElementById("fs-drawer-heard-ipa"),
    fsDrawerTipTitle: document.getElementById("fs-drawer-tip-title"),
    fsDrawerTip: document.getElementById("fs-drawer-tip"),
    fsDrawerListenBtn: document.getElementById("fs-drawer-listen-btn"),
    fsDrawerSlowBtn: document.getElementById("fs-drawer-slow-btn"),
    fsDrawerRecordBtn: document.getElementById("fs-drawer-record-btn"),
    fsDrawerRecordLabel: document.getElementById("fs-drawer-record-label"),
    fsDrawerPlayBtn: document.getElementById("fs-drawer-play-btn"),
    fsDrawerCloseBtn: document.getElementById("fs-drawer-close-btn"),
    fsAlert: document.getElementById("fs-alert"),
    fsAlertText: document.getElementById("fs-alert-text"),
    fsWaveform: document.getElementById("fs-waveform"),
    fsProcessing: document.getElementById("fs-processing"),
    fsProcessingText: document.getElementById("fs-processing-text"),
    fsFullActions: document.getElementById("fs-full-actions"),
    fsFullStopBtn: document.getElementById("fs-full-stop-btn"),
    fsFullStopLabel: document.getElementById("fs-full-stop-label"),
    fsFullRestartBtn: document.getElementById("fs-full-restart-btn"),
    fsFullCancelBtn: document.getElementById("fs-full-cancel-btn"),
    fsSentenceActions: document.getElementById("fs-sentence-actions"),
    fsListenNormalBtn: document.getElementById("fs-listen-normal-btn"),
    fsListenSlowBtn: document.getElementById("fs-listen-slow-btn"),
    fsShadowBtn: document.getElementById("fs-shadow-btn"),
    fsSentenceRecordBtn: document.getElementById("fs-sentence-record-btn"),
    fsSentenceRecordLabel: document.getElementById("fs-sentence-record-label"),
    fsSentencePlayBtn: document.getElementById("fs-sentence-play-btn"),
    fsNextSentenceBtn: document.getElementById("fs-next-sentence-btn"),
    fsHints: document.getElementById("fs-hints"),
    settingsDrawer: document.getElementById("settings-drawer"),
    settingsBackdrop: document.getElementById("settings-backdrop"),
    settingsCloseBtn: document.getElementById("settings-close-btn"),
    settingTheme: document.getElementById("setting-theme"),
    settingNoiseFilter: document.getElementById("setting-noise-filter"),
    settingModelEngine: document.getElementById("setting-model-engine"),
    settingBackendBadge: document.getElementById("setting-backend-badge"),
    settingTtsVoice: document.getElementById("setting-tts-voice"),
    settingTtsSpeed: document.getElementById("setting-tts-speed"),
    settingTtsSpeedVal: document.getElementById("setting-tts-speed-val"),
    settingInlineIpa: document.getElementById("setting-inline-ipa"),
    settingCaptionProxy: document.getElementById("setting-caption-proxy"),
    shareModal: document.getElementById("share-modal"),
    shareCloseX: document.getElementById("share-close-x"),
    shareCanvas: document.getElementById("share-canvas"),
    shareDownloadBtn: document.getElementById("share-download-btn"),
    shareCopyBtn: document.getElementById("share-copy-btn"),
    shareFeedbackText: document.getElementById("share-feedback-text"),
    shareCloseBtn: document.getElementById("share-close-btn")
  };

  if (window.location.protocol === "file:") {
    els.protocolWarning.hidden = false;
  }

  registerServiceWorkerWithCoopGuard();

  const audioManager = new AudioCaptureManager();
  const ipaDict = new IpaDictionary();
  const mediaArbitrator = new MediaArbitrator();
  const confetti = new ConfettiBurst(els.confettiCanvas);
  const fullWave = new WaveformRenderer(els.fullMeter, 24);
  const mobileWave = new WaveformRenderer(els.mobileMeter, 20);
  const modalWave = new WaveformRenderer(els.modalMeter, 22);
  const fsWave = new WaveformRenderer(els.fsWaveform, 48);

  const playbackAudio = new Audio();

  const modelStateListeners = new Set();
  const settingsListeners = new Set();
  const ipaReadyListeners = new Set();

  function notifyModelStateListeners(info = {}) {
    for (const cb of modelStateListeners) {
      try {
        cb({ ready: modelReady, ...info });
      } catch {
        continue;
      }
    }
  }

  function notifySettingsListeners() {
    for (const cb of settingsListeners) {
      try {
        cb(settings);
      } catch {
        continue;
      }
    }
  }

  function notifyIpaReadyListeners() {
    for (const cb of ipaReadyListeners) {
      try {
        cb();
      } catch {
        continue;
      }
    }
  }

  function loadSettings() {
    let parsed = {};
    try {
      const raw = safeStorageGet(SETTINGS_KEY);
      if (raw) parsed = JSON.parse(raw) || {};
    } catch {
      parsed = {};
    }
    const theme = ["system", "light", "dark"].includes(parsed.theme) ? parsed.theme : "system";
    const aiNoiseFilter = typeof parsed.aiNoiseFilter === "boolean" ? parsed.aiNoiseFilter : true;
    const modelKey = parsed.modelKey === "base" ? "base" : "tiny";
    const voiceName = typeof parsed.voiceName === "string" ? parsed.voiceName : "";
    const rawRate = Number(parsed.ttsRate);
    const ttsRate = Number.isFinite(rawRate) ? Math.max(0.7, Math.min(1.1, rawRate)) : 1.0;
    const showInlineIpa = Boolean(parsed.showInlineIpa);
    const captionProxyUrl = typeof parsed.captionProxyUrl === "string" ? parsed.captionProxyUrl : "";
    return { theme, aiNoiseFilter, modelKey, voiceName, ttsRate, showInlineIpa, captionProxyUrl };
  }

  const settings = loadSettings();

  function saveSettings() {
    safeStorageSet(SETTINGS_KEY, JSON.stringify(settings));
  }

  function resolveEffectiveTheme() {
    if (settings.theme === "dark") return "dark";
    if (settings.theme === "light") return "light";
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  function applyGlobalTheme() {
    const effective = resolveEffectiveTheme();
    document.documentElement.dataset.theme = effective;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", effective === "dark" ? "#090e1a" : "#2563eb");
    }
    fullWave.reset(false);
    mobileWave.reset(false);
    modalWave.reset(false);
  }

  function loadFocusPrefs() {
    let parsed = null;
    try {
      const raw = safeStorageGet(TELEPROMPTER_PREFS_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    const fontSize = parsed && typeof parsed === "object" ? clampTpFontSize(parsed.fontSize) : null;
    const theme = parsed && parsed.theme === "light" ? "light" : "dark";
    const showIpa = Boolean(parsed && parsed.showIpa);
    return { fontSize, theme, showIpa };
  }

  const initialFocusPrefs = loadFocusPrefs();

  const focusState = {
    open: false,
    mode: "full",
    sentenceIdx: 0,
    activeGuideIdx: 0,
    selectedWordIdx: -1,
    awaitingRetry: false,
    shadowActive: false,
    shadowToken: 0,
    fontSize: initialFocusPrefs.fontSize,
    theme: initialFocusPrefs.theme,
    showIpa: initialFocusPrefs.showIpa,
    lastFocusEl: null
  };

  function saveFocusPrefs() {
    safeStorageSet(
      TELEPROMPTER_PREFS_KEY,
      JSON.stringify({
        fontSize: focusState.fontSize,
        theme: focusState.theme,
        showIpa: focusState.showIpa
      })
    );
  }

  let appState = APP_STATE.MODEL_LOADING;
  let modelReady = false;
  let isStartingCapture = false;
  let activeSentenceIdx = null;
  let activeJobToken = 0;
  let saveTimer = 0;
  let settingsOpen = false;
  let shareOpen = false;
  let activeTab = safeStorageGet(ACTIVE_TAB_KEY) === "dictation" ? "dictation" : "pronounce";
  let pronounceSubMode = safeStorageGet(PRONOUNCE_SUBMODE_KEY) === "youtube" ? "youtube" : "text";

  let sentences = [];
  let analyzedText = "";
  let fullAudioUrl = null;
  let fullFluency = { wpm: null, longPauseCount: 0, isLatest: false };
  const sentenceAudioUrls = new Map();
  const wordAudioUrls = new Map();

  const modalState = {
    open: false,
    sentenceIdx: -1,
    wordIdx: -1,
    externalTarget: null,
    lastFocusEl: null
  };

  const drillState = {
    active: false,
    queue: [],
    index: 0,
    masteredKeys: new Set(),
    completed: false
  };

  const popoverState = {
    visible: false,
    anchorEl: null
  };

  const speech = new SpeechManager({
    onVoicesUpdated: (voices) => populateVoiceOptions(voices),
    mediaArbitrator,
    ownerId: "tts"
  });
  speech.setPreferredVoiceName(settings.voiceName);

  mediaArbitrator.register("tts", () => speech.stop());
  mediaArbitrator.register("playback", () => stopPlayback());
  mediaArbitrator.register("mic", () => {
    if (appState !== APP_STATE.IDLE && appState !== APP_STATE.MODEL_LOADING) {
      abortOngoingWork();
    }
  });

  function populateLibrarySelect() {
    els.passageLibrarySelect.innerHTML = "";
    const customOpt = document.createElement("option");
    customOpt.value = "__custom";
    customOpt.textContent = "Practice Library...";
    els.passageLibrarySelect.appendChild(customOpt);

    for (const item of PRACTICE_LIBRARY) {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = `${item.title}`;
      els.passageLibrarySelect.appendChild(opt);
    }
  }

  function syncLibrarySelectToText(text) {
    const trimmed = String(text || "").trim();
    const match = PRACTICE_LIBRARY.find((item) => item.text.trim() === trimmed);
    els.passageLibrarySelect.value = match ? match.id : "__custom";
  }

  function populateVoiceOptions(voices = speech.getEnglishVoices()) {
    const prev = settings.voiceName;
    els.settingTtsVoice.innerHTML = "";
    const autoOpt = document.createElement("option");
    autoOpt.value = "";
    autoOpt.textContent = "Automatic Best English Voice";
    els.settingTtsVoice.appendChild(autoOpt);

    for (const v of voices) {
      const opt = document.createElement("option");
      opt.value = v.name;
      opt.textContent = `${v.name} (${v.lang})`;
      els.settingTtsVoice.appendChild(opt);
    }
    els.settingTtsVoice.value = prev;
  }

  function syncSettingsUI() {
    els.settingTheme.value = settings.theme;
    els.settingNoiseFilter.checked = settings.aiNoiseFilter;
    els.settingModelEngine.value = settings.modelKey;
    els.settingTtsSpeed.value = String(settings.ttsRate);
    els.settingTtsSpeedVal.textContent = `${settings.ttsRate.toFixed(2)}x`;
    els.settingInlineIpa.checked = settings.showInlineIpa;
    els.settingCaptionProxy.value = settings.captionProxyUrl || "";

    const filterLabel = settings.aiNoiseFilter ? "On" : "Off";
    els.headerNoiseBtn.classList.toggle("is-active", settings.aiNoiseFilter);
    els.headerNoiseBtn.setAttribute("aria-pressed", String(settings.aiNoiseFilter));
    els.headerNoiseBtn.querySelector("span:last-child").textContent = `AI Noise Filter: ${filterLabel}`;

    els.controlNoiseToggle.setAttribute("aria-pressed", String(settings.aiNoiseFilter));
    els.controlNoiseToggle.textContent = `Filter: ${filterLabel}`;

    els.fsNoiseBtn.setAttribute("aria-pressed", String(settings.aiNoiseFilter));
    els.fsNoiseBtn.textContent = `AI Filter: ${filterLabel}`;

    els.sentencesContainer.classList.toggle("show-inline-ipa", settings.showInlineIpa);
    els.inlineIpaQuickToggle.setAttribute("aria-pressed", String(settings.showInlineIpa));
    els.inlineIpaQuickToggle.textContent = `Inline IPA: ${settings.showInlineIpa ? "On" : "Off"}`;
  }

  function syncBodyScrollLock() {
    const anyOverlayOpen = modalState.open || focusState.open || settingsOpen || shareOpen;
    document.body.classList.toggle("overlay-open", anyOverlayOpen);
    if (els.appHeader) els.appHeader.inert = anyOverlayOpen;
    if (els.mainContent) els.mainContent.inert = anyOverlayOpen;
    if (els.mobileDock) els.mobileDock.inert = anyOverlayOpen;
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
      return;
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
    mediaArbitrator.claim("playback");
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
    for (const [key, url] of [...wordAudioUrls.entries()]) {
      if (!String(key).startsWith("yts:")) {
        safeRevokeAudioUrl(url);
        wordAudioUrls.delete(key);
      }
    }
  }

  function revokeExternalWordAudioByPrefix(prefix) {
    for (const [key, url] of [...wordAudioUrls.entries()]) {
      if (String(key).startsWith(prefix)) {
        safeRevokeAudioUrl(url);
        wordAudioUrls.delete(key);
      }
    }
  }

  function wordKey(sIdx, wIdx) {
    return `${sIdx}:${wIdx}`;
  }

  function updateDirtyIndicator() {
    const isDirty = els.passageInput.value.trim() !== analyzedText.trim();
    els.passageDirtyBadge.hidden = !isDirty;
  }

  function scheduleSaveSession() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const payload = {
          version: 2,
          draftText: els.passageInput.value,
          analyzedText,
          fullFluency,
          sentences: sentences.map((s) => ({
            text: s.text,
            wpm: s.wpm,
            longPauseCount: s.longPauseCount,
            words: s.words.map((w) => ({
              score: w.score,
              bestScore: w.bestScore,
              attempts: w.attempts,
              status: w.status,
              heard: w.heard,
              heardIpa: w.heardIpa
            }))
          }))
        };
        safeStorageSet(STORAGE_KEY, JSON.stringify(payload));
      } catch {
        return;
      }
    }, 250);
  }

  function updateIpaBadge(loadedOverride = null) {
    if (ipaDict.loaded) {
      els.ipaDictBadge.textContent = `IPA Dict: ${ipaDict.size.toLocaleString("en-US")} words`;
      els.ipaDictBadge.classList.remove("status-neutral");
      els.ipaDictBadge.classList.add("status-ready");
    } else if (loadedOverride === false) {
      els.ipaDictBadge.textContent = "IPA Dict: Built-in Fallback";
      els.ipaDictBadge.classList.add("status-neutral");
      els.ipaDictBadge.classList.remove("status-ready");
    } else {
      els.ipaDictBadge.textContent = "IPA Dict: Loading...";
      els.ipaDictBadge.classList.add("status-neutral");
      els.ipaDictBadge.classList.remove("status-ready");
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
    el.classList.add(`badge-${classifyScore(score)}`);
  }

  function updateGaugeVisual(score) {
    els.accuracyRingProgress.classList.remove("is-correct", "is-minor", "is-major");
    if (score === null || score === undefined) {
      els.overallAccuracyBadge.textContent = "--%";
      els.accuracyRingProgress.style.strokeDashoffset = String(GAUGE_CIRCUMFERENCE);
      return;
    }
    const clamped = Math.max(0, Math.min(100, score));
    const offset = GAUGE_CIRCUMFERENCE * (1 - clamped / 100);
    els.overallAccuracyBadge.textContent = `${clamped}%`;
    els.accuracyRingProgress.style.strokeDashoffset = String(offset);
    els.accuracyRingProgress.classList.add(`is-${classifyScore(clamped)}`);
  }

  function getWeakWordRefs() {
    const refs = [];
    for (const s of sentences) {
      for (const w of s.words) {
        if (!w.isPunctuation && w.score !== null && w.score !== undefined && w.score < 85) {
          refs.push({ sentenceIdx: s.sentenceIdx, wordIdx: w.wordIdx });
        }
      }
    }
    return refs;
  }

  function computeAnalyticsSummary() {
    let totalScore = 0;
    let totalEvaluated = 0;
    let goodCount = 0;
    let minorCount = 0;
    let majorCount = 0;
    const nailedTricky = [];

    for (const sentence of sentences) {
      let sSum = 0;
      let sCount = 0;
      for (const word of sentence.words) {
        if (!word.isPunctuation && word.score !== null && word.score !== undefined) {
          sSum += word.score;
          sCount += 1;
          totalScore += word.score;
          totalEvaluated += 1;
          const cls = classifyScore(word.score);
          if (cls === "correct") {
            goodCount += 1;
            const difficulty = scoreTrickyWordDifficulty(word.clean, word.ipa);
            if (difficulty > 0) {
              nailedTricky.push({
                word: word.clean,
                ipa: word.ipa,
                score: word.score,
                difficulty
              });
            }
          } else if (cls === "minor") {
            minorCount += 1;
          } else {
            majorCount += 1;
          }
        }
      }
      sentence.accuracy = sCount > 0 ? Math.round(sSum / sCount) : null;
    }

    const globalAcc = totalEvaluated > 0 ? Math.round(totalScore / totalEvaluated) : null;

    const sentenceWpms = sentences
      .map((s) => s.wpm)
      .filter((val) => Number.isFinite(val) && val > 0);
    let displayWpm = null;
    let displayPauses = 0;

    if (fullFluency.isLatest && Number.isFinite(fullFluency.wpm) && fullFluency.wpm > 0) {
      displayWpm = fullFluency.wpm;
      displayPauses = fullFluency.longPauseCount || 0;
    } else if (sentenceWpms.length > 0) {
      displayWpm = Math.round(sentenceWpms.reduce((a, b) => a + b, 0) / sentenceWpms.length);
      displayPauses = sentences.reduce((acc, s) => acc + (s.longPauseCount || 0), 0);
    } else if (Number.isFinite(fullFluency.wpm) && fullFluency.wpm > 0) {
      displayWpm = fullFluency.wpm;
      displayPauses = fullFluency.longPauseCount || 0;
    }

    return {
      globalAcc,
      totalEvaluated,
      goodCount,
      minorCount,
      majorCount,
      displayWpm,
      displayPauses,
      nailedTricky
    };
  }

  function recalculateScores() {
    const summary = computeAnalyticsSummary();

    updateGaugeVisual(summary.globalAcc);
    applyAccuracyBadge(els.mobileAccuracyBadge, summary.globalAcc);

    const pace = classifyWpmPace(summary.displayWpm);
    els.wpmBadge.textContent = summary.displayWpm ? `${summary.displayWpm} WPM` : "-- WPM";
    els.wpmPaceTag.textContent = pace.label;
    els.wpmPaceTag.className = `pace-tag ${pace.className}`;
    els.pausesBadge.textContent = summary.displayWpm !== null ? String(summary.displayPauses) : "--";

    els.breakdownGoodCount.textContent = String(summary.goodCount);
    els.breakdownMinorCount.textContent = String(summary.minorCount);
    els.breakdownMajorCount.textContent = String(summary.majorCount);

    const denom = Math.max(1, summary.totalEvaluated);
    els.breakdownBarGood.style.width = summary.totalEvaluated > 0 ? `${(summary.goodCount / denom) * 100}%` : "0%";
    els.breakdownBarMinor.style.width = summary.totalEvaluated > 0 ? `${(summary.minorCount / denom) * 100}%` : "0%";
    els.breakdownBarMajor.style.width = summary.totalEvaluated > 0 ? `${(summary.majorCount / denom) * 100}%` : "0%";

    const weakRefs = getWeakWordRefs();
    if (weakRefs.length > 0) {
      els.drillWeakBtn.hidden = false;
      els.drillWeakBtn.textContent = `Drill ${weakRefs.length} Weak Word${weakRefs.length === 1 ? "" : "s"}`;
    } else {
      els.drillWeakBtn.hidden = true;
    }

    els.shareCardBtn.disabled = summary.totalEvaluated === 0;

    for (const sentence of sentences) {
      const badge = els.sentencesContainer.querySelector(
        `[data-sentence-badge="${sentence.sentenceIdx}"]`
      );
      if (badge) {
        applyAccuracyBadge(badge, sentence.accuracy);
      }
      const wpmEl = els.sentencesContainer.querySelector(
        `[data-sentence-wpm="${sentence.sentenceIdx}"]`
      );
      if (wpmEl) {
        if (sentence.wpm) {
          wpmEl.hidden = false;
          wpmEl.textContent = `${sentence.wpm} WPM`;
        } else {
          wpmEl.hidden = true;
        }
      }
    }

    if (focusState.open && focusState.mode === "sentence") {
      updateFocusSentenceMetrics();
    }
  }

  function updateWordElement(sentenceIdx, wordIdx) {
    const word = sentences[sentenceIdx]?.words[wordIdx];
    if (!word) return;
    const btn = els.sentencesContainer.querySelector(
      `.word-btn[data-sentence-idx="${sentenceIdx}"][data-word-idx="${wordIdx}"]`
    );
    if (btn) {
      btn.classList.remove("word-neutral", "word-correct", "word-minor", "word-major");
      btn.classList.add(`word-${word.status || "neutral"}`);
      const ipaSpan = btn.querySelector(".word-sub-ipa");
      if (ipaSpan) {
        ipaSpan.textContent = word.ipa || "~/.../";
      }
      btn.setAttribute(
        "aria-label",
        `${word.clean}, IPA ${word.ipa || "unknown"}, ${
          word.score === null ? "not evaluated" : `score ${word.score} percent`
        }`
      );
    }

    if (focusState.open && focusState.mode === "sentence" && focusState.sentenceIdx === sentenceIdx) {
      const fsBtn = els.fsSentenceWords.querySelector(
        `.fs-word-btn[data-word-idx="${wordIdx}"]`
      );
      if (fsBtn) {
        fsBtn.classList.remove("word-neutral", "word-correct", "word-minor", "word-major");
        fsBtn.classList.add(`word-${word.status || "neutral"}`);
        const fsIpa = fsBtn.querySelector(".fs-word-ipa");
        if (fsIpa) {
          fsIpa.textContent = word.ipa || "~/.../";
        }
      }
    }

    if (focusState.open && focusState.mode === "full") {
      const fsFullIpa = els.fsFullSentences.querySelector(
        `[data-fs-full-ipa="${sentenceIdx}:${wordIdx}"]`
      );
      if (fsFullIpa) {
        fsFullIpa.textContent = word.ipa || "~/.../";
      }
    }
  }

  function renderSentences() {
    els.sentencesContainer.innerHTML = "";
    if (sentences.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent =
        "No passage analyzed yet. Enter text above or pick a passage from the Practice Library.";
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

      const metaGroup = document.createElement("div");
      metaGroup.className = "sentence-card-meta";

      const wpmPill = document.createElement("span");
      wpmPill.className = "sentence-wpm-pill";
      wpmPill.dataset.sentenceWpm = String(sentence.sentenceIdx);
      if (sentence.wpm) {
        wpmPill.textContent = `${sentence.wpm} WPM`;
      } else {
        wpmPill.hidden = true;
      }

      const badge = document.createElement("span");
      badge.className = "accuracy-badge badge-neutral";
      badge.dataset.sentenceBadge = String(sentence.sentenceIdx);
      applyAccuracyBadge(badge, sentence.accuracy);

      metaGroup.append(wpmPill, badge);
      header.append(title, metaGroup);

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

        const mainText = document.createElement("span");
        mainText.className = "word-main";
        mainText.textContent = word.raw;

        const ipaSpan = document.createElement("span");
        ipaSpan.className = "word-sub-ipa";
        ipaSpan.textContent = word.ipa || "~/.../";

        wordBtn.append(mainText, ipaSpan);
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

      const studioBtn = document.createElement("button");
      studioBtn.type = "button";
      studioBtn.className = "btn btn-primary btn-sm";
      studioBtn.dataset.action = "practice-sentence";
      studioBtn.dataset.sentenceIdx = String(sentence.sentenceIdx);
      studioBtn.textContent = "Practice Sentence";

      const recBtn = document.createElement("button");
      recBtn.type = "button";
      recBtn.className = "btn btn-record btn-sm";
      recBtn.dataset.action = "record-sentence";
      recBtn.dataset.sentenceIdx = String(sentence.sentenceIdx);
      recBtn.innerHTML = `<span class="rec-indicator" aria-hidden="true"></span><span>Quick Record</span>`;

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

      const listenBtn = document.createElement("button");
      listenBtn.type = "button";
      listenBtn.className = "btn btn-ghost btn-sm";
      listenBtn.dataset.action = "listen-sentence";
      listenBtn.dataset.sentenceIdx = String(sentence.sentenceIdx);
      listenBtn.textContent = "Listen Native";

      toolbar.append(studioBtn, recBtn, meterWrap, playBtn, listenBtn);
      card.append(header, wordsWrap, toolbar);
      fragment.appendChild(card);
    }

    els.sentencesContainer.appendChild(fragment);
    recalculateScores();
    syncControls();
  }

  function showWordPopover(anchorEl, sentenceIdx, wordIdx) {
    const word = sentences[sentenceIdx]?.words[wordIdx];
    if (!word || word.isPunctuation || !anchorEl) return;
    if (modalState.open || settingsOpen || shareOpen) return;

    popoverState.visible = true;
    popoverState.anchorEl = anchorEl;

    els.popoverWord.textContent = word.clean;
    els.popoverIpa.textContent = word.ipa || "~/.../";
    applyAccuracyBadge(els.popoverScore, word.score);

    if (word.score === null || word.score === undefined) {
      els.popoverHeard.textContent = "Not evaluated yet — click to practice";
    } else {
      const bestTxt =
        word.bestScore !== null && word.bestScore !== undefined && word.bestScore !== word.score
          ? ` (Best: ${word.bestScore}%)`
          : "";
      els.popoverHeard.textContent = `Heard: ${word.heard || "(omitted)"}${bestTxt}`;
    }

    const coaching = generatePhonemeCoaching(
      word.clean,
      word.ipa,
      word.heard,
      word.heardIpa,
      word.score
    );
    els.popoverTip.textContent = coaching.tip;

    els.wordPopover.hidden = false;

    const rect = anchorEl.getBoundingClientRect();
    const popRect = els.wordPopover.getBoundingClientRect();
    const pad = 10;
    let left = rect.left + rect.width / 2 - popRect.width / 2;
    left = Math.max(pad, Math.min(window.innerWidth - popRect.width - pad, left));

    let top = rect.top - popRect.height - 8;
    if (top < pad) {
      top = Math.min(window.innerHeight - popRect.height - pad, rect.bottom + 8);
    }

    els.wordPopover.style.left = `${Math.round(left)}px`;
    els.wordPopover.style.top = `${Math.round(top)}px`;
  }

  function hideWordPopover() {
    if (!popoverState.visible) return;
    popoverState.visible = false;
    popoverState.anchorEl = null;
    els.wordPopover.hidden = true;
  }

  function syncControls() {
    const hasSentences = sentences.length > 0;
    const isIdle = appState === APP_STATE.IDLE;
    const isRecFull = appState === APP_STATE.RECORDING_FULL;
    const isRecSentence = appState === APP_STATE.RECORDING_SENTENCE;
    const isRecWord = appState === APP_STATE.RECORDING_WORD;
    const isProcessing = appState === APP_STATE.PROCESSING;

    const fullRecDisabled = !hasSentences || isStartingCapture || (!isIdle && !isRecFull);
    els.recordFullBtn.disabled = fullRecDisabled;
    els.recordFullBtn.classList.toggle("is-recording", isRecFull);
    els.mobileRecordBtn.disabled = fullRecDisabled;
    els.mobileRecordBtn.classList.toggle("is-recording", isRecFull);

    if (isRecFull) {
      els.recordFullLabel.textContent = "Stop & Evaluate";
      els.mobileRecordLabel.textContent = "Stop";
    } else if (isProcessing && activeSentenceIdx === null && !modalState.open && !focusState.open) {
      els.recordFullLabel.textContent = "Evaluating...";
      els.mobileRecordLabel.textContent = "Wait...";
    } else {
      els.recordFullLabel.textContent = "Record Full Passage";
      els.mobileRecordLabel.textContent = "Record";
    }

    els.playFullBtn.disabled = !fullAudioUrl || isRecFull || isRecSentence || isRecWord || isStartingCapture;
    els.rerecordFullBtn.disabled = !fullAudioUrl || !isIdle || isStartingCapture;

    const cards = els.sentencesContainer.querySelectorAll("[data-sentence-card]");
    for (const card of cards) {
      const sIdx = Number(card.dataset.sentenceCard);
      const isThisRec = isRecSentence && activeSentenceIdx === sIdx && !focusState.open;
      const isThisProc = isProcessing && activeSentenceIdx === sIdx && !focusState.open;

      card.classList.toggle("is-active-recording", isThisRec);

      const studioBtn = card.querySelector('[data-action="practice-sentence"]');
      if (studioBtn) {
        studioBtn.disabled = isStartingCapture || !isIdle;
      }

      const recBtn = card.querySelector('[data-action="record-sentence"]');
      if (recBtn) {
        const recText = recBtn.querySelector("span:last-child");
        recBtn.disabled = isStartingCapture || (!isIdle && !isThisRec);
        recBtn.classList.toggle("is-recording", isThisRec);
        if (recText) {
          recText.textContent = isThisRec ? "Stop" : isThisProc ? "Evaluating..." : "Quick Record";
        }
      }

      const meterWrap = card.querySelector(`[data-sentence-meter-wrap="${sIdx}"]`);
      if (meterWrap) {
        meterWrap.hidden = !isThisRec;
      }

      const hasUrl = sentenceAudioUrls.has(sIdx);
      const playBtn = card.querySelector('[data-action="play-sentence"]');
      const listenBtn = card.querySelector('[data-action="listen-sentence"]');
      if (playBtn) {
        playBtn.disabled = !hasUrl || isRecFull || isRecSentence || isRecWord || isStartingCapture;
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
    const modalWordUrl = modalState.open
      ? modalState.externalTarget
        ? wordAudioUrls.get(modalState.externalTarget.audioKey)
        : modalState.sentenceIdx >= 0
          ? wordAudioUrls.get(wordKey(modalState.sentenceIdx, modalState.wordIdx))
          : null
      : null;
    els.modalPlayBtn.disabled = !modalWordUrl || isRecWord;

    if (drillState.active) {
      els.drillSkipBtn.disabled = isRecWord || isProcessing;
      els.drillNextBtn.disabled = isRecWord || isProcessing;
    }

    syncFocusStudioUI();
  }

  function applyFocusAppearance() {
    const size = focusState.fontSize ?? getDefaultTpFontSize();
    els.focusStudioCard.style.setProperty("--tp-font-size", `${size}px`);
    els.fsFontReadout.textContent = `${size}px`;
    els.fsFontDec.disabled = size <= TP_FONT_MIN;
    els.fsFontInc.disabled = size >= TP_FONT_MAX;

    const isLight = focusState.theme === "light";
    els.focusStudioCard.classList.toggle("theme-light", isLight);
    els.focusStudioCard.classList.toggle("theme-dark", !isLight);
    els.fsThemeBtn.textContent = isLight ? "Dark Mode" : "Light Paper";
    els.fsThemeBtn.setAttribute("aria-pressed", String(isLight));

    els.fsIpaBtn.setAttribute("aria-pressed", String(focusState.showIpa));
    els.fsSentenceWords.classList.toggle("show-ipa", focusState.showIpa);
    els.fsFullSentences.classList.toggle("show-ipa", focusState.showIpa);
  }

  function renderFocusFullSentences() {
    els.fsFullSentences.innerHTML = "";
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i];
      const block = document.createElement("button");
      block.type = "button";
      block.className = "fs-sentence-block";
      if (i === focusState.activeGuideIdx) {
        block.classList.add("is-active");
      }
      block.dataset.tpSentenceIdx = String(i);

      const num = document.createElement("span");
      num.className = "fs-sentence-num";
      num.textContent = String(i + 1);

      const textSpan = document.createElement("span");
      textSpan.className = "fs-sentence-text";

      for (const word of s.words) {
        if (word.isPunctuation) {
          textSpan.append(document.createTextNode(`${word.raw} `));
          continue;
        }
        const wrap = document.createElement("span");
        wrap.className = "fs-full-word-wrap";
        const main = document.createElement("span");
        main.textContent = word.raw;
        const ipa = document.createElement("span");
        ipa.className = "fs-full-word-ipa";
        ipa.dataset.fsFullIpa = `${i}:${word.wordIdx}`;
        ipa.textContent = word.ipa || "~/.../";
        wrap.append(main, ipa);
        textSpan.appendChild(wrap);
      }

      block.append(num, textSpan);
      fragment.appendChild(block);
    }
    els.fsFullSentences.appendChild(fragment);
  }

  function updateFocusSentenceMetrics() {
    const sentence = sentences[focusState.sentenceIdx];
    if (!sentence) return;
    applyAccuracyBadge(els.fsSentenceAccuracy, sentence.accuracy);
    if (sentence.wpm) {
      const pace = classifyWpmPace(sentence.wpm);
      els.fsSentenceWpm.hidden = false;
      els.fsSentenceWpm.textContent = `${sentence.wpm} WPM · ${pace.label}`;
    } else {
      els.fsSentenceWpm.hidden = true;
    }
    const evaluated = sentence.accuracy !== null && sentence.accuracy !== undefined;
    els.fsSentenceTip.textContent = evaluated
      ? "Click any word for inline phoneme coaching"
      : "Press Space to record, or try Auto-Shadow";
  }

  function renderFocusSentenceStage() {
    const sentence = sentences[focusState.sentenceIdx];
    if (!sentence) return;

    els.fsSentenceCounter.textContent = `${focusState.sentenceIdx + 1} / ${sentences.length}`;
    els.fsPrevBtn.disabled = focusState.sentenceIdx <= 0;
    els.fsNextBtn.disabled = focusState.sentenceIdx >= sentences.length - 1;
    els.fsNextSentenceBtn.disabled = focusState.sentenceIdx >= sentences.length - 1;

    updateFocusSentenceMetrics();

    els.fsSentenceWords.innerHTML = "";
    const fragment = document.createDocumentFragment();
    for (const word of sentence.words) {
      if (word.isPunctuation) {
        const punct = document.createElement("span");
        punct.className = "fs-word-punct";
        punct.textContent = word.raw;
        fragment.appendChild(punct);
        continue;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `fs-word-btn word-${word.status || "neutral"}`;
      if (word.wordIdx === focusState.selectedWordIdx) {
        btn.classList.add("is-selected");
      }
      btn.dataset.wordIdx = String(word.wordIdx);

      const mainSpan = document.createElement("span");
      mainSpan.textContent = word.raw;

      const ipaSpan = document.createElement("span");
      ipaSpan.className = "fs-word-ipa";
      ipaSpan.textContent = word.ipa || "~/.../";

      btn.append(mainSpan, ipaSpan);
      fragment.appendChild(btn);
    }
    els.fsSentenceWords.appendChild(fragment);

    if (focusState.selectedWordIdx >= 0) {
      openFocusWordDrawer(focusState.selectedWordIdx);
    } else {
      els.fsWordDrawer.hidden = true;
    }
  }

  function openFocusWordDrawer(wordIdx) {
    const sentence = sentences[focusState.sentenceIdx];
    const word = sentence?.words[wordIdx];
    if (!word || word.isPunctuation) return;

    focusState.selectedWordIdx = wordIdx;
    const allBtns = els.fsSentenceWords.querySelectorAll(".fs-word-btn");
    for (const b of allBtns) {
      b.classList.toggle("is-selected", Number(b.dataset.wordIdx) === wordIdx);
    }

    els.fsDrawerWord.textContent = word.clean;
    els.fsDrawerIpa.textContent = word.ipa || "~/.../";
    applyAccuracyBadge(els.fsDrawerScore, word.score);
    els.fsDrawerHeard.textContent = word.heard ? word.heard : word.score !== null ? "(none)" : "—";
    els.fsDrawerHeardIpa.textContent = word.heardIpa || "—";

    const coaching = generatePhonemeCoaching(
      word.clean,
      word.ipa,
      word.heard,
      word.heardIpa,
      word.score
    );
    els.fsDrawerTipTitle.textContent = coaching.title;
    els.fsDrawerTip.textContent = coaching.tip;
    els.fsDrawerPlayBtn.disabled = !wordAudioUrls.has(wordKey(focusState.sentenceIdx, wordIdx));
    els.fsWordDrawer.hidden = false;
  }

  function closeFocusWordDrawer() {
    focusState.selectedWordIdx = -1;
    els.fsWordDrawer.hidden = true;
    const allBtns = els.fsSentenceWords.querySelectorAll(".fs-word-btn");
    for (const b of allBtns) {
      b.classList.remove("is-selected");
    }
  }

  function setFocusGuideSentence(idx, { scroll = true } = {}) {
    if (sentences.length === 0) return;
    const clamped = Math.max(0, Math.min(sentences.length - 1, idx));
    focusState.activeGuideIdx = clamped;
    const blocks = els.fsFullSentences.querySelectorAll("[data-tp-sentence-idx]");
    for (const block of blocks) {
      const bIdx = Number(block.dataset.tpSentenceIdx);
      const active = bIdx === clamped;
      block.classList.toggle("is-active", active);
      if (active && scroll) {
        block.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }

  function showFocusAlert(message) {
    els.fsAlertText.textContent = message;
    els.fsAlert.hidden = false;
  }

  function hideFocusAlert() {
    els.fsAlert.hidden = true;
    els.fsAlertText.textContent = "";
  }

  function syncFocusStudioUI() {
    if (!focusState.open) return;

    const isFull = focusState.mode === "full";
    const isRecFull = appState === APP_STATE.RECORDING_FULL;
    const isRecSentence = appState === APP_STATE.RECORDING_SENTENCE;
    const isRecDrawerWord = appState === APP_STATE.RECORDING_WORD;
    const isProc = appState === APP_STATE.PROCESSING;

    els.fsSentenceNav.hidden = isFull;
    els.fsFullSentences.hidden = !isFull;
    els.fsSentenceStage.hidden = isFull;
    els.fsFullActions.hidden = !isFull;
    els.fsSentenceActions.hidden = isFull;

    els.fsModeBadge.textContent = isFull
      ? "Full Passage"
      : `Sentence ${focusState.sentenceIdx + 1} / ${sentences.length}`;

    els.fsRecDot.classList.remove("is-recording", "is-paused", "is-analyzing");
    if (isProc) {
      els.fsRecDot.classList.add("is-analyzing");
      els.fsStatusLabel.textContent = "Analyzing Pronunciation...";
    } else if (isRecFull || isRecSentence || isRecDrawerWord) {
      els.fsRecDot.classList.add("is-recording");
      els.fsStatusLabel.textContent = isRecDrawerWord
        ? "Recording Word..."
        : isFull
          ? "Recording Full Passage"
          : "Recording Sentence";
    } else if (focusState.shadowActive) {
      els.fsRecDot.classList.add("is-analyzing");
      els.fsStatusLabel.textContent = "Auto-Shadowing";
    } else if (isStartingCapture) {
      els.fsRecDot.classList.add("is-paused");
      els.fsStatusLabel.textContent = "Connecting Microphone...";
    } else if (focusState.awaitingRetry) {
      els.fsRecDot.classList.add("is-paused");
      els.fsStatusLabel.textContent = "Ready to Retry";
    } else {
      els.fsRecDot.classList.add("is-paused");
      els.fsStatusLabel.textContent = isFull ? "Full Passage Studio" : "Sentence Focus Studio";
    }

    els.fsProcessing.hidden = !isProc;

    if (isFull) {
      els.fsFullStopBtn.disabled = !isRecFull || isStartingCapture || isProc;
      els.fsFullRestartBtn.disabled = isStartingCapture || isProc;
      els.fsFullStopLabel.textContent = isProc ? "Analyzing..." : "Stop & Evaluate (Space)";
      els.fsHints.innerHTML =
        "Shortcuts: <kbd>Space</kbd> / <kbd>Enter</kbd> Stop &amp; Evaluate &middot; <kbd>&uarr;</kbd> <kbd>&darr;</kbd> Guide sentence &middot; <kbd>Esc</kbd> Cancel";
    } else {
      const busyElsewhere = isRecFull || isRecDrawerWord || isProc || isStartingCapture || focusState.shadowActive;
      const canRecSentence = modelReady && !busyElsewhere;
      els.fsListenNormalBtn.disabled = isRecSentence || isRecDrawerWord || isProc || isStartingCapture;
      els.fsListenSlowBtn.disabled = isRecSentence || isRecDrawerWord || isProc || isStartingCapture;
      els.fsShadowBtn.disabled = !modelReady || isRecSentence || isRecDrawerWord || isProc || isStartingCapture;
      els.fsShadowBtn.textContent = focusState.shadowActive ? "Shadowing..." : "Auto-Shadow";
      els.fsSentenceRecordBtn.disabled = isRecSentence ? false : !canRecSentence;
      els.fsSentenceRecordBtn.classList.toggle("is-recording", isRecSentence);
      els.fsSentenceRecordLabel.textContent = isRecSentence
        ? "Stop & Evaluate (Space)"
        : isProc
          ? "Evaluating..."
          : "Record (Space)";
      els.fsSentencePlayBtn.disabled =
        !sentenceAudioUrls.has(focusState.sentenceIdx) || isRecSentence || isRecDrawerWord || isProc;
      els.fsPrevBtn.disabled = focusState.sentenceIdx <= 0 || isRecSentence || isRecDrawerWord || isProc;
      els.fsNextBtn.disabled =
        focusState.sentenceIdx >= sentences.length - 1 || isRecSentence || isRecDrawerWord || isProc;
      els.fsNextSentenceBtn.disabled =
        focusState.sentenceIdx >= sentences.length - 1 || isRecSentence || isRecDrawerWord || isProc;

      els.fsDrawerRecordBtn.disabled =
        !modelReady || isRecSentence || isProc || isStartingCapture || focusState.shadowActive || (appState !== APP_STATE.IDLE && !isRecDrawerWord);
      els.fsDrawerRecordBtn.classList.toggle("is-recording", isRecDrawerWord);
      els.fsDrawerRecordLabel.textContent = isRecDrawerWord
        ? "Stop"
        : isProc
          ? "Evaluating..."
          : "Record This Word";
      els.fsDrawerPlayBtn.disabled =
        focusState.selectedWordIdx < 0 ||
        !wordAudioUrls.has(wordKey(focusState.sentenceIdx, focusState.selectedWordIdx)) ||
        isRecDrawerWord ||
        isRecSentence;

      els.fsHints.innerHTML =
        "Shortcuts: <kbd>Space</kbd> Record/Stop &middot; <kbd>&larr;</kbd> <kbd>&rarr;</kbd> Prev/Next Sentence &middot; Click any word for coaching &middot; <kbd>Esc</kbd> Close";
    }
  }

  function cancelShadowCountdown() {
    focusState.shadowToken += 1;
    focusState.shadowActive = false;
    els.fsShadowBanner.hidden = true;
  }

  function closeFocusStudio({ restoreFocus = true } = {}) {
    if (!focusState.open) return;
    cancelShadowCountdown();
    focusState.open = false;
    focusState.awaitingRetry = false;
    closeFocusWordDrawer();
    els.focusStudioOverlay.hidden = true;
    els.fsTimer.textContent = "00:00";
    fsWave.reset(focusState.theme !== "light");
    hideFocusAlert();
    els.fsProcessing.hidden = true;
    syncBodyScrollLock();
    syncControls();

    if (restoreFocus && focusState.lastFocusEl && typeof focusState.lastFocusEl.focus === "function") {
      focusState.lastFocusEl.focus();
    }
    focusState.lastFocusEl = null;
  }

  function openSentenceFocusStudio(sentenceIdx) {
    if (sentences.length === 0 || !sentences[sentenceIdx]) return;
    hideWordPopover();
    stopAllAudio();
    focusState.lastFocusEl = document.activeElement;
    focusState.open = true;
    focusState.mode = "sentence";
    focusState.sentenceIdx = sentenceIdx;
    focusState.selectedWordIdx = -1;
    focusState.awaitingRetry = false;
    cancelShadowCountdown();
    applyFocusAppearance();
    renderFocusSentenceStage();
    hideFocusAlert();
    els.fsTimer.textContent = "00:00";
    fsWave.reset(focusState.theme !== "light");
    els.focusStudioOverlay.hidden = false;
    els.fsReadingStage.scrollTop = 0;
    syncBodyScrollLock();
    syncControls();
    els.fsSentenceRecordBtn.focus();
  }

  async function switchFocusSentence(delta) {
    if (!focusState.open || focusState.mode !== "sentence") return;
    const nextIdx = focusState.sentenceIdx + delta;
    if (nextIdx < 0 || nextIdx >= sentences.length) return;
    stopAllAudio();
    cancelShadowCountdown();
    if (appState !== APP_STATE.IDLE && appState !== APP_STATE.MODEL_LOADING) {
      await abortOngoingWork();
    }
    focusState.sentenceIdx = nextIdx;
    focusState.selectedWordIdx = -1;
    focusState.awaitingRetry = false;
    hideFocusAlert();
    els.fsTimer.textContent = "00:00";
    fsWave.reset(focusState.theme !== "light");
    renderFocusSentenceStage();
    syncControls();
  }

  async function startAutoShadowing() {
    if (!focusState.open || focusState.mode !== "sentence" || appState !== APP_STATE.IDLE) return;
    const sentence = sentences[focusState.sentenceIdx];
    if (!sentence) return;

    hideFocusAlert();
    stopAllAudio();
    const token = ++focusState.shadowToken;
    focusState.shadowActive = true;
    syncFocusStudioUI();

    els.fsShadowBanner.hidden = false;
    els.fsShadowText.textContent = "Listen carefully to native pronunciation...";

    const spokeOk = await speech.speak(sentence.text, settings.ttsRate);
    if (token !== focusState.shadowToken || !focusState.open) {
      return;
    }
    if (!spokeOk && !speech.supported) {
      cancelShadowCountdown();
      showFocusAlert("Text-to-Speech is unavailable in this browser. Click Record to practice.");
      syncFocusStudioUI();
      return;
    }

    const beats = ["Ready... 3", "Ready... 2", "Ready... 1", "Speak now!"];
    for (let i = 0; i < beats.length; i++) {
      if (token !== focusState.shadowToken || !focusState.open) {
        return;
      }
      els.fsShadowText.textContent = beats[i];
      await new Promise((resolve) => setTimeout(resolve, i === beats.length - 1 ? 350 : 620));
    }

    if (token !== focusState.shadowToken || !focusState.open) {
      return;
    }
    focusState.shadowActive = false;
    els.fsShadowBanner.hidden = true;
    await startFocusSentenceRecording();
  }

  async function abortOngoingWork() {
    activeJobToken += 1;
    isStartingCapture = false;
    cancelShadowCountdown();
    whisper.cancelPending("Operation cancelled");
    if (audioManager.hasActiveSession) {
      await audioManager.abort();
    }
    activeSentenceIdx = null;
    els.fullTimer.textContent = "00:00";
    fullWave.reset(false);
    mobileWave.reset(false);
    els.fsTimer.textContent = "00:00";
    fsWave.reset(focusState.theme !== "light");
    els.modalTimer.textContent = "00:00";
    modalWave.reset(false);
    appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
    syncControls();
  }

  function analyzePassageText(text, preserved = null) {
    revokeAllAudioUrls();
    const cleanText = String(text || "");
    analyzedText = cleanText;
    const parsed = parsePassage(cleanText, ipaDict);

    if (preserved && Array.isArray(preserved.sentences) && preserved.sentences.length === parsed.length) {
      const restoredWpm = preserved.fullFluency?.wpm ?? null;
      const hasSavedSentenceWpms = preserved.sentences.some(
        (s) => Number.isFinite(s?.wpm) && s.wpm > 0
      );
      const isLatest =
        typeof preserved.fullFluency?.isLatest === "boolean"
          ? preserved.fullFluency.isLatest
          : Number.isFinite(restoredWpm) && restoredWpm > 0 && !hasSavedSentenceWpms;
      fullFluency = {
        wpm: restoredWpm,
        longPauseCount: preserved.fullFluency?.longPauseCount ?? 0,
        isLatest
      };
      for (let s = 0; s < parsed.length; s++) {
        const savedSentence = preserved.sentences[s];
        parsed[s].wpm = Number.isFinite(savedSentence?.wpm) ? savedSentence.wpm : null;
        parsed[s].longPauseCount = Number.isFinite(savedSentence?.longPauseCount)
          ? savedSentence.longPauseCount
          : 0;
        const savedWords = savedSentence?.words;
        if (Array.isArray(savedWords) && savedWords.length === parsed[s].words.length) {
          for (let w = 0; w < parsed[s].words.length; w++) {
            const target = parsed[s].words[w];
            const saved = savedWords[w];
            if (!target.isPunctuation && saved && typeof saved.score === "number") {
              target.score = saved.score;
              target.bestScore = typeof saved.bestScore === "number" ? saved.bestScore : saved.score;
              target.attempts = typeof saved.attempts === "number" ? saved.attempts : 1;
              target.status = saved.status || classifyScore(saved.score);
              target.heard = saved.heard || "";
              target.heardIpa = saved.heardIpa || "";
            }
          }
        }
      }
    } else {
      fullFluency = { wpm: null, longPauseCount: 0, isLatest: false };
    }

    sentences = parsed;
    syncLibrarySelectToText(cleanText);
    updateDirtyIndicator();
    renderSentences();
    scheduleSaveSession();
    if (ipaDict.loaded) {
      updateIpaBadge();
    }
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
      const word =
        modalState.externalTarget?.wordObj ||
        sentences[modalState.sentenceIdx]?.words[modalState.wordIdx];
      if (word) {
        word.ipa = ipaDict.resolve(word.clean);
        els.modalTargetIpa.textContent = word.ipa || "~/.../";
        els.modalCompareTargetIpa.textContent = word.ipa || "~/.../";
      }
    }
    if (focusState.open && focusState.mode === "sentence" && focusState.selectedWordIdx >= 0) {
      const word = sentences[focusState.sentenceIdx]?.words[focusState.selectedWordIdx];
      if (word) {
        els.fsDrawerIpa.textContent = word.ipa || "~/.../";
      }
    }
  }

  function updateModalFeedback(word) {
    const score = word.score;
    const status = word.status;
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
    els.modalAttempts.textContent = `Attempts: ${word.attempts || 0}`;
    els.modalBestScore.textContent =
      word.bestScore === null || word.bestScore === undefined ? "Best: --%" : `Best: ${word.bestScore}%`;
    els.modalCompareTargetIpa.textContent = word.ipa || "~/.../";
    els.modalHeard.textContent = word.heard ? word.heard : score !== null ? "(none)" : "—";
    els.modalHeardIpa.textContent = word.heardIpa || "—";

    const coaching = generatePhonemeCoaching(
      word.clean,
      word.ipa,
      word.heard,
      word.heardIpa,
      score
    );
    els.modalCoachingTitle.textContent = coaching.title;
    els.modalCoachingTip.textContent = coaching.tip;
  }

  function syncDrillUI() {
    if (!drillState.active) {
      els.drillBar.hidden = true;
      els.drillCompletePanel.hidden = true;
      els.modalStudioBody.hidden = false;
      return;
    }

    if (drillState.completed) {
      els.drillBar.hidden = true;
      els.modalStudioBody.hidden = true;
      els.drillCompletePanel.hidden = false;
      els.drillCompleteSummary.textContent = `You mastered ${drillState.masteredKeys.size} of ${drillState.queue.length} weak word${drillState.queue.length === 1 ? "" : "s"} in this drill.`;
      return;
    }

    els.drillBar.hidden = false;
    els.drillCompletePanel.hidden = true;
    els.modalStudioBody.hidden = false;

    const total = drillState.queue.length;
    const currentIdx = drillState.index;
    els.drillProgressText.textContent = `Word ${currentIdx + 1} of ${total} (${drillState.masteredKeys.size} mastered)`;
    const pct = total > 0 ? Math.round((drillState.masteredKeys.size / total) * 100) : 0;
    els.drillProgressFill.style.width = `${pct}%`;

    const ref = drillState.queue[currentIdx];
    const isMastered = ref ? drillState.masteredKeys.has(wordKey(ref.sentenceIdx, ref.wordIdx)) : false;
    els.drillMasteredPill.hidden = !isMastered;
    els.drillNextBtn.textContent = currentIdx >= total - 1 ? "Finish" : "Next →";
  }

  function openWordModal(sentenceIdx, wordIdx, { preserveDrill = false } = {}) {
    const word = sentences[sentenceIdx]?.words[wordIdx];
    if (!word || word.isPunctuation) return;

    hideWordPopover();
    if (!preserveDrill) {
      drillState.active = false;
      drillState.completed = false;
      drillState.queue = [];
      drillState.masteredKeys.clear();
    }

    modalState.open = true;
    modalState.sentenceIdx = sentenceIdx;
    modalState.wordIdx = wordIdx;
    modalState.externalTarget = null;
    if (!modalState.lastFocusEl) {
      modalState.lastFocusEl = document.activeElement;
    }

    els.modalWord.textContent = word.clean;
    els.modalTargetIpa.textContent = word.ipa || "~/.../";
    els.modalTimer.textContent = "00:00";
    modalWave.reset(false);

    updateModalFeedback(word);
    syncDrillUI();

    els.wordModal.hidden = false;
    syncBodyScrollLock();
    syncControls();
    els.modalListenNormalBtn.focus();
  }

  function openExternalWordModal({ wordObj, audioKey, onWordUpdated = null, triggerEl = null }) {
    if (!wordObj || wordObj.isPunctuation) return;

    hideWordPopover();
    mediaArbitrator.stopAll();
    drillState.active = false;
    drillState.completed = false;
    drillState.queue = [];
    drillState.masteredKeys.clear();

    modalState.open = true;
    modalState.sentenceIdx = -1;
    modalState.wordIdx = -1;
    modalState.externalTarget = { wordObj, audioKey, onWordUpdated };
    modalState.lastFocusEl = triggerEl || document.activeElement;

    els.modalWord.textContent = wordObj.clean;
    els.modalTargetIpa.textContent = wordObj.ipa || "~/.../";
    els.modalTimer.textContent = "00:00";
    modalWave.reset(false);

    updateModalFeedback(wordObj);
    syncDrillUI();

    els.wordModal.hidden = false;
    syncBodyScrollLock();
    syncControls();
    els.modalListenNormalBtn.focus();
  }

  function startWeakWordsDrill() {
    const refs = getWeakWordRefs();
    if (refs.length === 0) return;

    drillState.active = true;
    drillState.completed = false;
    drillState.queue = refs;
    drillState.index = 0;
    drillState.masteredKeys = new Set();

    modalState.lastFocusEl = document.activeElement;
    openWordModal(refs[0].sentenceIdx, refs[0].wordIdx, { preserveDrill: true });
  }

  async function advanceDrill(delta = 1) {
    if (!drillState.active) return;
    stopAllAudio();
    if (appState === APP_STATE.RECORDING_WORD || appState === APP_STATE.PROCESSING) {
      await abortOngoingWork();
    }
    const nextIdx = drillState.index + delta;
    if (nextIdx >= drillState.queue.length) {
      drillState.completed = true;
      syncDrillUI();
      if (drillState.masteredKeys.size > 0) {
        confetti.launch();
      }
      return;
    }
    drillState.index = nextIdx;
    const ref = drillState.queue[nextIdx];
    openWordModal(ref.sentenceIdx, ref.wordIdx, { preserveDrill: true });
  }

  async function closeWordModal() {
    if (!modalState.open) return;
    stopAllAudio();
    if (appState === APP_STATE.RECORDING_WORD || appState === APP_STATE.PROCESSING) {
      await abortOngoingWork();
    }
    modalState.open = false;
    modalState.sentenceIdx = -1;
    modalState.wordIdx = -1;
    modalState.externalTarget = null;
    drillState.active = false;
    drillState.completed = false;
    els.wordModal.hidden = true;
    syncBodyScrollLock();
    syncControls();

    if (modalState.lastFocusEl && typeof modalState.lastFocusEl.focus === "function") {
      modalState.lastFocusEl.focus();
    }
    modalState.lastFocusEl = null;
  }

  function recordWordAttempt(word, { score, status, heard, heardIpa }) {
    word.attempts = (word.attempts || 0) + 1;
    word.score = score;
    word.bestScore = word.bestScore === null || word.bestScore === undefined
      ? score
      : Math.max(word.bestScore, score);
    word.status = status;
    word.heard = heard;
    word.heardIpa = heardIpa;
  }

  const whisper = new WhisperClient({
    onProgress: ({ percent, file }) => {
      els.modelProgressFill.style.width = `${percent}%`;
      const fileLabel = file ? ` (${file})` : "";
      els.modelStatusText.textContent = `Loading AI... ${percent}%${fileLabel}`;
    },
    onRecovering: (label) => {
      modelReady = false;
      if (appState === APP_STATE.IDLE) {
        appState = APP_STATE.MODEL_LOADING;
      }
      els.modelStatusPanel.classList.remove("status-ready", "status-error");
      els.modelStatusPanel.classList.add("status-loading");
      els.modelStatusDot.classList.remove("dot-ready", "dot-error");
      els.modelStatusDot.classList.add("dot-loading");
      els.modelProgressTrack.hidden = false;
      els.modelProgressFill.style.width = "0%";
      els.retryModelBtn.hidden = true;
      els.modelStatusText.textContent = label || "Recovering Whisper AI...";
      els.settingBackendBadge.textContent = "Loading...";
      syncControls();
      notifyModelStateListeners({ state: "recovering", label });
    },
    onReady: ({ backend, modelKey }) => {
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
      const modelLabel = modelKey === "base" ? "Base" : "Tiny";
      els.modelStatusText.textContent = `AI Ready · ${backend}`;
      els.modelStatusPanel.title = `Model: Whisper ${modelLabel} · Backend: ${backend}`;
      els.settingBackendBadge.textContent = `${backend} (${modelLabel})`;
      if (settings.aiNoiseFilter) {
        audioManager.warmupNoiseFilter();
      }
      syncControls();
      notifyModelStateListeners({ state: "ready", backend, modelKey });
    },
    onLoadError: (message) => {
      modelReady = false;
      appState = APP_STATE.MODEL_LOADING;
      els.modelStatusPanel.classList.remove("status-loading", "status-ready");
      els.modelStatusPanel.classList.add("status-error");
      els.modelStatusDot.classList.remove("dot-loading", "dot-ready");
      els.modelStatusDot.classList.add("dot-error");
      els.modelStatusText.textContent = "AI Model Load Failed";
      els.settingBackendBadge.textContent = "Load Failed";
      els.retryModelBtn.hidden = false;
      showBanner(`Speech AI failed to load: ${message}`, "error");
      syncControls();
      notifyModelStateListeners({ state: "error", message });
    }
  });

  async function openFullFocusAndRecord() {
    if (appState !== APP_STATE.IDLE || isStartingCapture || sentences.length === 0) return;
    hideWordPopover();
    focusState.lastFocusEl = document.activeElement;
    focusState.open = true;
    focusState.mode = "full";
    focusState.activeGuideIdx = 0;
    focusState.awaitingRetry = false;
    cancelShadowCountdown();
    applyFocusAppearance();
    renderFocusFullSentences();
    hideFocusAlert();
    els.fsTimer.textContent = "00:00";
    fsWave.reset(focusState.theme !== "light");
    els.focusStudioOverlay.hidden = false;
    els.fsReadingStage.scrollTop = 0;
    syncBodyScrollLock();
    syncFocusStudioUI();
    els.fsFullStopBtn.focus();

    const started = await startFullRecording();
    if (!started && focusState.open) {
      closeFocusStudio({ restoreFocus: true });
    }
  }

  async function restartFullFocusRecording() {
    if (!focusState.open || focusState.mode !== "full" || isStartingCapture) return;
    if (appState === APP_STATE.PROCESSING) return;

    await abortOngoingWork();
    if (!focusState.open) return;

    focusState.awaitingRetry = false;
    hideFocusAlert();
    setFocusGuideSentence(0, { scroll: true });
    els.fsTimer.textContent = "00:00";
    fsWave.reset(focusState.theme !== "light");

    if (appState !== APP_STATE.IDLE) return;
    const started = await startFullRecording();
    if (!started && focusState.open) {
      focusState.awaitingRetry = true;
      showFocusAlert("Microphone unavailable. Check permissions and click Restart Recording or Cancel.");
      syncFocusStudioUI();
    } else if (started && focusState.open) {
      els.fsFullStopBtn.focus();
    }
  }

  async function cancelAndCloseFocusStudio() {
    if (!focusState.open) return;
    stopAllAudio();
    if (appState !== APP_STATE.IDLE && appState !== APP_STATE.MODEL_LOADING) {
      await abortOngoingWork();
    }
    closeFocusStudio({ restoreFocus: true });
  }

  async function startFullRecording() {
    if (appState !== APP_STATE.IDLE || isStartingCapture || sentences.length === 0) return false;
    hideBanner();
    mediaArbitrator.claim("mic");
    stopAllAudio();

    const startToken = ++activeJobToken;
    isStartingCapture = true;
    syncControls();

    try {
      await audioManager.start({
        aiNoiseFilter: settings.aiNoiseFilter,
        onSpectrum: (freq, lvl) => {
          fullWave.draw(freq, lvl, { darkSurface: false });
          mobileWave.draw(freq, lvl, { darkSurface: false });
          if (focusState.open) {
            fsWave.draw(freq, lvl, { darkSurface: focusState.theme !== "light" });
          }
        },
        onTick: (sec) => {
          const formatted = formatTimer(sec);
          els.fullTimer.textContent = formatted;
          if (focusState.open) {
            els.fsTimer.textContent = formatted;
          }
        }
      });
      if (startToken !== activeJobToken) {
        await audioManager.abort();
        return false;
      }
      appState = APP_STATE.RECORDING_FULL;
      activeSentenceIdx = null;
      focusState.awaitingRetry = false;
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
    hideFocusAlert();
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
        if (focusState.open) {
          keepOverlayForRetry = true;
          focusState.awaitingRetry = true;
          showFocusAlert(msg);
        } else {
          showBanner(msg);
        }
        return;
      }

      await ipaDict.whenReady();
      if (jobToken !== activeJobToken) return;

      const evaluation = evaluateTokens(allRefWords, result.text, ipaDict);
      for (const res of evaluation.wordResults) {
        const target = sentences[res.sentenceIdx]?.words[res.wordIdx];
        if (target) {
          recordWordAttempt(target, res);
          updateWordElement(res.sentenceIdx, res.wordIdx);
        }
      }

      const wpm =
        captured.activeSpeechDurationSec > 0 && evaluation.spokenWordCount > 0
          ? Math.round((evaluation.spokenWordCount / captured.activeSpeechDurationSec) * 60)
          : null;
      fullFluency = {
        wpm,
        longPauseCount: captured.longPauseCount || 0,
        isLatest: true
      };

      recalculateScores();
      scheduleSaveSession();
      evaluatedSuccess = true;

      if (evaluation.overallAccuracy !== null && evaluation.overallAccuracy >= 90) {
        confetti.launch();
      }
    } catch (err) {
      if (jobToken !== activeJobToken) return;
      if (err instanceof AudioValidationError) {
        if (focusState.open) {
          keepOverlayForRetry = true;
          focusState.awaitingRetry = true;
          showFocusAlert(err.message);
        } else {
          showBanner(err.message);
        }
      } else {
        if (focusState.open) {
          closeFocusStudio({ restoreFocus: true });
        }
        showBanner(err?.message || "Evaluation failed.", "error");
      }
    } finally {
      if (jobToken === activeJobToken) {
        els.fullTimer.textContent = "00:00";
        fullWave.reset(false);
        mobileWave.reset(false);
        els.fsTimer.textContent = "00:00";
        fsWave.reset(focusState.theme !== "light");
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;

        if (evaluatedSuccess && focusState.open) {
          closeFocusStudio({ restoreFocus: false });
          if (els.sentencesHeading) {
            els.sentencesHeading.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        } else if (!keepOverlayForRetry && focusState.open && !focusState.awaitingRetry) {
          closeFocusStudio({ restoreFocus: true });
        } else {
          syncControls();
        }
      }
    }
  }

  async function startSentenceRecording(sentenceIdx, { inFocusStudio = false } = {}) {
    if (appState !== APP_STATE.IDLE || isStartingCapture || !sentences[sentenceIdx]) return false;
    hideBanner();
    if (inFocusStudio) hideFocusAlert();
    mediaArbitrator.claim("mic");
    stopAllAudio();

    const startToken = ++activeJobToken;
    isStartingCapture = true;
    syncControls();

    try {
      await audioManager.start({
        aiNoiseFilter: settings.aiNoiseFilter,
        onLevel: (lvl) => {
          const fill = els.sentencesContainer.querySelector(
            `[data-sentence-meter-fill="${sentenceIdx}"]`
          );
          if (fill) {
            fill.style.width = `${Math.round(lvl * 100)}%`;
          }
        },
        onSpectrum: (freq, lvl) => {
          if (inFocusStudio && focusState.open) {
            fsWave.draw(freq, lvl, { darkSurface: focusState.theme !== "light" });
          }
        },
        onTick: (sec) => {
          const formatted = formatTimer(sec);
          if (inFocusStudio && focusState.open) {
            els.fsTimer.textContent = formatted;
          } else {
            const timerEl = els.sentencesContainer.querySelector(
              `[data-sentence-timer="${sentenceIdx}"]`
            );
            if (timerEl) {
              timerEl.textContent = formatted;
            }
          }
        }
      });
      if (startToken !== activeJobToken) {
        await audioManager.abort();
        return false;
      }
      appState = APP_STATE.RECORDING_SENTENCE;
      activeSentenceIdx = sentenceIdx;
      return true;
    } catch (err) {
      if (startToken === activeJobToken) {
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        const msg = err?.message || "Unable to start recording.";
        if (inFocusStudio && focusState.open) {
          showFocusAlert(msg);
        } else {
          showBanner(msg, "error");
        }
      }
      return false;
    } finally {
      isStartingCapture = false;
      syncControls();
    }
  }

  async function startFocusSentenceRecording() {
    if (!focusState.open || focusState.mode !== "sentence") return false;
    return startSentenceRecording(focusState.sentenceIdx, { inFocusStudio: true });
  }

  async function stopSentenceRecording({ inFocusStudio = false } = {}) {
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
        const msg = "No clear speech recognized for this sentence. Please try again.";
        if (inFocusStudio && focusState.open) {
          showFocusAlert(msg);
        } else {
          showBanner(msg);
        }
        return;
      }

      await ipaDict.whenReady();
      if (jobToken !== activeJobToken) return;

      const evaluation = evaluateTokens(refWords, result.text, ipaDict);
      for (const res of evaluation.wordResults) {
        const target = sentences[res.sentenceIdx]?.words[res.wordIdx];
        if (target) {
          recordWordAttempt(target, res);
          updateWordElement(res.sentenceIdx, res.wordIdx);
        }
      }

      sentence.wpm =
        captured.activeSpeechDurationSec > 0 && evaluation.spokenWordCount > 0
          ? Math.round((evaluation.spokenWordCount / captured.activeSpeechDurationSec) * 60)
          : null;
      sentence.longPauseCount = captured.longPauseCount || 0;
      fullFluency.isLatest = false;

      recalculateScores();
      scheduleSaveSession();

      if (focusState.open && focusState.mode === "sentence" && focusState.sentenceIdx === sIdx) {
        renderFocusSentenceStage();
      }
    } catch (err) {
      if (jobToken !== activeJobToken) return;
      const msg = err?.message || "Sentence evaluation failed.";
      if (inFocusStudio && focusState.open) {
        showFocusAlert(msg);
      } else {
        showBanner(msg, err instanceof AudioValidationError ? "warning" : "error");
      }
    } finally {
      if (jobToken === activeJobToken) {
        const timerEl = els.sentencesContainer.querySelector(`[data-sentence-timer="${sIdx}"]`);
        if (timerEl) timerEl.textContent = "00:00";
        const fillEl = els.sentencesContainer.querySelector(`[data-sentence-meter-fill="${sIdx}"]`);
        if (fillEl) fillEl.style.width = "0%";
        if (focusState.open) {
          els.fsTimer.textContent = "00:00";
          fsWave.reset(focusState.theme !== "light");
        }
        activeSentenceIdx = null;
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        syncControls();
      }
    }
  }

  async function startWordRecording({ inFocusDrawer = false } = {}) {
    const canStart = inFocusDrawer
      ? focusState.open && focusState.mode === "sentence" && focusState.selectedWordIdx >= 0
      : modalState.open;
    if (appState !== APP_STATE.IDLE || isStartingCapture || !canStart) return;

    hideBanner();
    if (inFocusDrawer) hideFocusAlert();
    mediaArbitrator.claim("mic");
    stopAllAudio();

    const startToken = ++activeJobToken;
    isStartingCapture = true;
    syncControls();

    try {
      await audioManager.start({
        aiNoiseFilter: settings.aiNoiseFilter,
        onSpectrum: (freq, lvl) => {
          if (inFocusDrawer && focusState.open) {
            fsWave.draw(freq, lvl, { darkSurface: focusState.theme !== "light" });
          } else {
            modalWave.draw(freq, lvl, { darkSurface: false });
          }
        },
        onTick: (sec) => {
          const formatted = formatTimer(sec);
          if (inFocusDrawer && focusState.open) {
            els.fsTimer.textContent = formatted;
          } else {
            els.modalTimer.textContent = formatted;
          }
        }
      });
      if (startToken !== activeJobToken || (!modalState.open && !focusState.open)) {
        await audioManager.abort();
        return;
      }
      appState = APP_STATE.RECORDING_WORD;
    } catch (err) {
      if (startToken === activeJobToken) {
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        const msg = err?.message || "Unable to start word recording.";
        if (inFocusDrawer && focusState.open) {
          showFocusAlert(msg);
        } else {
          showBanner(msg, "error");
        }
      }
    } finally {
      isStartingCapture = false;
      syncControls();
    }
  }

  async function stopWordRecording({ inFocusDrawer = false } = {}) {
    const external = !inFocusDrawer ? modalState.externalTarget : null;
    const sIdx = inFocusDrawer ? focusState.sentenceIdx : modalState.sentenceIdx;
    const wIdx = inFocusDrawer ? focusState.selectedWordIdx : modalState.wordIdx;
    const word = external ? external.wordObj : sentences[sIdx]?.words[wIdx];

    if (appState !== APP_STATE.RECORDING_WORD || !word) {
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

      const key = external ? external.audioKey : wordKey(sIdx, wIdx);
      safeRevokeAudioUrl(wordAudioUrls.get(key));
      wordAudioUrls.set(key, captured.audioUrl);
      syncControls();

      const expectedWords = [word.clean, ...expandWordToken(word.clean)];
      const audioSamples = captured.float32Audio;
      captured.float32Audio = null;
      const { promise } = whisper.transcribe(audioSamples, "word", expectedWords);
      const workerResult = await promise;
      if (jobToken !== activeJobToken) return;

      if (!workerResult.text) {
        const msg = "No clear speech recognized. Speak clearly and try again.";
        if (inFocusDrawer && focusState.open) {
          showFocusAlert(msg);
        } else {
          showBanner(msg);
        }
        return;
      }

      await ipaDict.whenReady();
      if (jobToken !== activeJobToken) return;

      const evalResult = evaluateSingleWord(word.clean, workerResult.text, ipaDict);
      recordWordAttempt(word, evalResult);

      if (external) {
        if (modalState.open) {
          updateModalFeedback(word);
        }
        if (typeof external.onWordUpdated === "function") {
          external.onWordUpdated(word);
        }
      } else {
        updateWordElement(sIdx, wIdx);
        recalculateScores();
        scheduleSaveSession();

        if (inFocusDrawer && focusState.open && focusState.mode === "sentence") {
          openFocusWordDrawer(wIdx);
        } else if (modalState.open) {
          updateModalFeedback(word);
          if (drillState.active && evalResult.score >= 85) {
            drillState.masteredKeys.add(key);
          }
          syncDrillUI();
        }
      }
    } catch (err) {
      if (jobToken !== activeJobToken) return;
      const msg = err?.message || "Word evaluation failed.";
      if (inFocusDrawer && focusState.open) {
        showFocusAlert(msg);
      } else {
        showBanner(msg, err instanceof AudioValidationError ? "warning" : "error");
      }
    } finally {
      if (jobToken === activeJobToken) {
        if (inFocusDrawer && focusState.open) {
          els.fsTimer.textContent = "00:00";
          fsWave.reset(focusState.theme !== "light");
        } else {
          els.modalTimer.textContent = "00:00";
          modalWave.reset(false);
        }
        appState = modelReady ? APP_STATE.IDLE : APP_STATE.MODEL_LOADING;
        syncControls();
      }
    }
  }

  function renderShareCardCanvas() {
    const canvas = els.shareCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 1200;
    const H = 630;
    canvas.width = W;
    canvas.height = H;

    const summary = computeAnalyticsSummary();
    const score = summary.globalAcc ?? 0;

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#090e1a");
    bgGrad.addColorStop(0.55, "#0f172a");
    bgGrad.addColorStop(1, "#111c33");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const glow1 = ctx.createRadialGradient(180, 90, 20, 180, 90, 420);
    glow1.addColorStop(0, "rgba(59, 130, 246, 0.28)");
    glow1.addColorStop(1, "rgba(59, 130, 246, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(1040, 520, 20, 1040, 520, 420);
    glow2.addColorStop(0, "rgba(16, 185, 129, 0.22)");
    glow2.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(28, 28, W - 56, H - 56, 26);
    ctx.stroke();

    const logoGrad = ctx.createLinearGradient(64, 64, 120, 120);
    logoGrad.addColorStop(0, "#2563eb");
    logoGrad.addColorStop(1, "#10b981");
    ctx.fillStyle = logoGrad;
    ctx.beginPath();
    ctx.roundRect(64, 64, 58, 58, 16);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 24px Inter, Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("SC", 93, 94);

    ctx.textAlign = "left";
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 30px Inter, Segoe UI, sans-serif";
    ctx.fillText("SpeakClear AI Studio", 138, 84);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 18px Inter, Segoe UI, sans-serif";
    ctx.fillText("Client-Side English Pronunciation Report", 138, 114);

    const dateStr = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    }).format(new Date());
    ctx.textAlign = "right";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 18px Inter, Segoe UI, sans-serif";
    ctx.fillText(dateStr, W - 68, 94);

    const cx = 235;
    const cy = 335;
    const r = 122;

    ctx.strokeStyle = "rgba(148, 163, 184, 0.18)";
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    const ringColor = score >= 85 ? "#22c55e" : score >= 50 ? "#eab308" : "#ef4444";
    ctx.strokeStyle = ringColor;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (score / 100));
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 66px Inter, Segoe UI, sans-serif";
    ctx.fillText(`${score}%`, cx, cy - 8);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 18px Inter, Segoe UI, sans-serif";
    ctx.fillText("ACCURACY", cx, cy + 44);

    const rx = 430;
    const rw = 700;

    ctx.fillStyle = "rgba(30, 41, 59, 0.72)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.18)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(rx, 180, rw, 140, 20);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 16px Inter, Segoe UI, sans-serif";
    ctx.fillText("SPEAKING PACE & WORD BREAKDOWN", rx + 28, 212);

    const pace = classifyWpmPace(summary.displayWpm);
    const wpmText = summary.displayWpm ? `${summary.displayWpm} WPM (${pace.label})` : "Self-Paced";
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 28px Inter, Segoe UI, sans-serif";
    ctx.fillText(wpmText, rx + 28, 250);

    ctx.textAlign = "right";
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "700 18px Inter, Segoe UI, sans-serif";
    ctx.fillText(
      `${summary.goodCount} Good  ·  ${summary.minorCount} Minor  ·  ${summary.majorCount} Major`,
      rx + rw - 28,
      250
    );

    const barX = rx + 28;
    const barY = 282;
    const barW = rw - 56;
    const barH = 16;
    ctx.fillStyle = "rgba(148, 163, 184, 0.2)";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 8);
    ctx.fill();

    const totalWords = Math.max(1, summary.totalEvaluated);
    const wGood = (summary.goodCount / totalWords) * barW;
    const wMinor = (summary.minorCount / totalWords) * barW;
    const wMajor = (summary.majorCount / totalWords) * barW;

    let curX = barX;
    if (wGood > 0) {
      ctx.fillStyle = "#22c55e";
      ctx.fillRect(curX, barY, wGood, barH);
      curX += wGood;
    }
    if (wMinor > 0) {
      ctx.fillStyle = "#eab308";
      ctx.fillRect(curX, barY, wMinor, barH);
      curX += wMinor;
    }
    if (wMajor > 0) {
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(curX, barY, wMajor, barH);
    }

    ctx.fillStyle = "rgba(30, 41, 59, 0.72)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.18)";
    ctx.beginPath();
    ctx.roundRect(rx, 344, rw, 160, 20);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 16px Inter, Segoe UI, sans-serif";
    ctx.fillText("TOP TRICKY WORDS NAILED", rx + 28, 378);

    const uniqueNailed = [];
    const seen = new Set();
    const sortedTricky = [...summary.nailedTricky].sort(
      (a, b) =>
        (b.difficulty - a.difficulty) ||
        (b.score - a.score) ||
        (b.word.length - a.word.length)
    );
    for (const item of sortedTricky) {
      if (!seen.has(item.word)) {
        seen.add(item.word);
        uniqueNailed.push(item);
      }
      if (uniqueNailed.length >= 3) break;
    }

    if (uniqueNailed.length === 0) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "600 22px Inter, Segoe UI, sans-serif";
      ctx.fillText("Keep practicing words to unlock nailed highlights!", rx + 28, 434);
    } else {
      const chipW = 205;
      const chipGap = 16;
      uniqueNailed.forEach((item, idx) => {
        const cxChip = rx + 28 + idx * (chipW + chipGap);
        ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
        ctx.strokeStyle = "rgba(34, 197, 94, 0.45)";
        ctx.beginPath();
        ctx.roundRect(cxChip, 404, chipW, 76, 14);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#86efac";
        ctx.font = "800 21px Inter, Segoe UI, sans-serif";
        const label = item.word.length > 13 ? `${item.word.slice(0, 12)}…` : item.word;
        ctx.fillText(label, cxChip + 14, 432);

        ctx.fillStyle = "#cbd5e1";
        ctx.font = "600 15px Segoe UI, Noto Sans, sans-serif";
        ctx.fillText(`${item.ipa} · ${item.score}%`, cxChip + 14, 460);
      });
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.font = "600 17px Inter, Segoe UI, sans-serif";
    ctx.fillText("100% Private Browser Speech AI · General American IPA Scoring", 64, H - 58);
  }

  function openShareModal() {
    hideWordPopover();
    shareOpen = true;
    els.shareFeedbackText.textContent = "";
    renderShareCardCanvas();
    els.shareModal.hidden = false;
    syncBodyScrollLock();
    els.shareDownloadBtn.focus();
  }

  function closeShareModal() {
    if (!shareOpen) return;
    shareOpen = false;
    els.shareModal.hidden = true;
    syncBodyScrollLock();
  }

  function openSettingsDrawer() {
    hideWordPopover();
    settingsOpen = true;
    syncSettingsUI();
    els.settingsDrawer.hidden = false;
    syncBodyScrollLock();
    els.settingsCloseBtn.focus();
  }

  function closeSettingsDrawer() {
    if (!settingsOpen) return;
    settingsOpen = false;
    els.settingsDrawer.hidden = true;
    syncBodyScrollLock();
  }

  function toggleNoiseFilter() {
    settings.aiNoiseFilter = !settings.aiNoiseFilter;
    saveSettings();
    syncSettingsUI();
    if (settings.aiNoiseFilter) {
      audioManager.warmupNoiseFilter();
    }
    notifySettingsListeners();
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
    whisper.init(settings.modelKey);
  });

  els.headerNoiseBtn.addEventListener("click", toggleNoiseFilter);
  els.controlNoiseToggle.addEventListener("click", toggleNoiseFilter);
  els.fsNoiseBtn.addEventListener("click", (event) => {
    toggleNoiseFilter();
    if (event.detail > 0) els.fsNoiseBtn.blur();
  });

  els.settingsBtn.addEventListener("click", openSettingsDrawer);
  els.settingsCloseBtn.addEventListener("click", closeSettingsDrawer);
  els.settingsBackdrop.addEventListener("click", closeSettingsDrawer);

  els.settingTheme.addEventListener("change", () => {
    settings.theme = els.settingTheme.value;
    saveSettings();
    applyGlobalTheme();
    notifySettingsListeners();
  });

  els.settingNoiseFilter.addEventListener("change", () => {
    settings.aiNoiseFilter = els.settingNoiseFilter.checked;
    saveSettings();
    syncSettingsUI();
    if (settings.aiNoiseFilter) {
      audioManager.warmupNoiseFilter();
    }
    notifySettingsListeners();
  });

  els.settingModelEngine.addEventListener("change", async () => {
    const nextKey = els.settingModelEngine.value === "base" ? "base" : "tiny";
    if (nextKey === settings.modelKey) return;
    settings.modelKey = nextKey;
    saveSettings();
    modelReady = false;
    appState = APP_STATE.MODEL_LOADING;
    syncControls();
    notifyModelStateListeners({ state: "recovering", label: "Switching model..." });
    mediaArbitrator.stopAll();
    await abortOngoingWork();
    whisper.switchModel(nextKey);
  });

  els.settingTtsVoice.addEventListener("change", () => {
    settings.voiceName = els.settingTtsVoice.value;
    speech.setPreferredVoiceName(settings.voiceName);
    saveSettings();
    notifySettingsListeners();
  });

  els.settingTtsSpeed.addEventListener("input", () => {
    const val = Number(els.settingTtsSpeed.value);
    if (Number.isFinite(val)) {
      settings.ttsRate = val;
      els.settingTtsSpeedVal.textContent = `${val.toFixed(2)}x`;
      saveSettings();
      notifySettingsListeners();
    }
  });

  els.settingInlineIpa.addEventListener("change", () => {
    settings.showInlineIpa = els.settingInlineIpa.checked;
    saveSettings();
    syncSettingsUI();
  });

  const handleProxyInput = () => {
    settings.captionProxyUrl = els.settingCaptionProxy.value.trim();
    saveSettings();
    notifySettingsListeners();
  };
  els.settingCaptionProxy.addEventListener("input", handleProxyInput);
  els.settingCaptionProxy.addEventListener("change", handleProxyInput);

  els.inlineIpaQuickToggle.addEventListener("click", () => {
    settings.showInlineIpa = !settings.showInlineIpa;
    saveSettings();
    syncSettingsUI();
  });

  if (window.matchMedia) {
    const darkMq = window.matchMedia("(prefers-color-scheme: dark)");
    if (typeof darkMq.addEventListener === "function") {
      darkMq.addEventListener("change", () => {
        if (settings.theme === "system") {
          applyGlobalTheme();
        }
      });
    }
  }

  els.passageLibrarySelect.addEventListener("change", async () => {
    const selectedId = els.passageLibrarySelect.value;
    if (selectedId === "__custom") return;
    const item = PRACTICE_LIBRARY.find((p) => p.id === selectedId);
    if (!item) return;

    hideBanner();
    stopAllAudio();
    await abortOngoingWork();
    if (focusState.open) closeFocusStudio({ restoreFocus: false });
    if (modalState.open) await closeWordModal();

    els.passageInput.value = item.text;
    analyzePassageText(item.text);
  });

  els.analyzeBtn.addEventListener("click", async () => {
    hideBanner();
    stopAllAudio();
    await abortOngoingWork();
    if (focusState.open) closeFocusStudio({ restoreFocus: false });
    if (modalState.open) await closeWordModal();
    analyzePassageText(els.passageInput.value);
  });

  els.clearBtn.addEventListener("click", async () => {
    hideBanner();
    stopAllAudio();
    await abortOngoingWork();
    if (focusState.open) closeFocusStudio({ restoreFocus: false });
    if (modalState.open) await closeWordModal();
    els.passageInput.value = "";
    analyzePassageText("");
  });

  els.resetSessionBtn.addEventListener("click", async () => {
    hideBanner();
    mediaArbitrator.stopAll();
    if (activeTab === "dictation") {
      dictationController.resetCurrentMode();
      return;
    }
    if (activeTab === "pronounce" && pronounceSubMode === "youtube") {
      ytShadowController.resetSession();
      return;
    }
    stopAllAudio();
    await abortOngoingWork();
    if (focusState.open) closeFocusStudio({ restoreFocus: false });
    if (modalState.open) await closeWordModal();
    clearTimeout(saveTimer);
    safeStorageRemove(STORAGE_KEY);
    safeStorageRemove(LEGACY_STORAGE_KEY);
    const defaultText = PRACTICE_LIBRARY[0].text;
    els.passageInput.value = defaultText;
    analyzePassageText(defaultText);
    showBanner("Session reset. Saved scores and recordings cleared.", "info");
  });

  els.passageInput.addEventListener("input", () => {
    syncLibrarySelectToText(els.passageInput.value);
    updateDirtyIndicator();
    scheduleSaveSession();
  });

  const handleFullRecordClick = async () => {
    if (appState === APP_STATE.RECORDING_FULL) {
      await stopFullRecording();
    } else if (appState === APP_STATE.IDLE) {
      await openFullFocusAndRecord();
    }
  };

  els.recordFullBtn.addEventListener("click", handleFullRecordClick);
  els.mobileRecordBtn.addEventListener("click", handleFullRecordClick);

  els.playFullBtn.addEventListener("click", () => {
    playUrl(fullAudioUrl);
  });

  els.rerecordFullBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.IDLE) {
      await openFullFocusAndRecord();
    }
  });

  els.drillWeakBtn.addEventListener("click", startWeakWordsDrill);
  els.drillSkipBtn.addEventListener("click", () => advanceDrill(1));
  els.drillNextBtn.addEventListener("click", () => advanceDrill(1));
  els.drillDoneBtn.addEventListener("click", closeWordModal);

  els.shareCardBtn.addEventListener("click", openShareModal);
  els.shareCloseX.addEventListener("click", closeShareModal);
  els.shareCloseBtn.addEventListener("click", closeShareModal);
  els.shareModal.addEventListener("click", (event) => {
    if (event.target === els.shareModal) {
      closeShareModal();
    }
  });

  els.shareDownloadBtn.addEventListener("click", () => {
    els.shareCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "speakclear-score-card.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      els.shareFeedbackText.textContent = "PNG Score Card downloaded!";
    }, "image/png");
  });

  els.shareCopyBtn.addEventListener("click", () => {
    els.shareCanvas.toBlob(async (blob) => {
      if (!blob) return;
      if (
        !navigator.clipboard ||
        typeof navigator.clipboard.write !== "function" ||
        typeof ClipboardItem === "undefined"
      ) {
        els.shareFeedbackText.textContent =
          "Clipboard image copy is not supported in this browser. Use Download PNG instead.";
        return;
      }
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        els.shareFeedbackText.textContent = "Score Card image copied to clipboard!";
      } catch {
        els.shareFeedbackText.textContent =
          "Clipboard access denied by browser. Use Download PNG instead.";
      }
    }, "image/png");
  });

  els.fsFontDec.addEventListener("click", (event) => {
    const current = focusState.fontSize ?? getDefaultTpFontSize();
    focusState.fontSize = clampTpFontSize(current - TP_FONT_STEP);
    saveFocusPrefs();
    applyFocusAppearance();
    if (event.detail > 0) els.fsFontDec.blur();
  });

  els.fsFontInc.addEventListener("click", (event) => {
    const current = focusState.fontSize ?? getDefaultTpFontSize();
    focusState.fontSize = clampTpFontSize(current + TP_FONT_STEP);
    saveFocusPrefs();
    applyFocusAppearance();
    if (event.detail > 0) els.fsFontInc.blur();
  });

  els.fsFontReset.addEventListener("click", (event) => {
    focusState.fontSize = null;
    saveFocusPrefs();
    applyFocusAppearance();
    if (event.detail > 0) els.fsFontReset.blur();
  });

  els.fsIpaBtn.addEventListener("click", (event) => {
    focusState.showIpa = !focusState.showIpa;
    saveFocusPrefs();
    applyFocusAppearance();
    if (event.detail > 0) els.fsIpaBtn.blur();
  });

  els.fsThemeBtn.addEventListener("click", (event) => {
    focusState.theme = focusState.theme === "light" ? "dark" : "light";
    saveFocusPrefs();
    applyFocusAppearance();
    fsWave.reset(focusState.theme !== "light");
    if (event.detail > 0) els.fsThemeBtn.blur();
  });

  els.fsHeaderClose.addEventListener("click", cancelAndCloseFocusStudio);
  els.fsFullCancelBtn.addEventListener("click", cancelAndCloseFocusStudio);

  els.fsFullSentences.addEventListener("click", (event) => {
    const block = event.target.closest("[data-tp-sentence-idx]");
    if (!block) return;
    setFocusGuideSentence(Number(block.dataset.tpSentenceIdx), { scroll: true });
    if (event.detail > 0) block.blur();
  });

  els.fsFullStopBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.RECORDING_FULL) {
      await stopFullRecording();
    }
  });

  els.fsFullRestartBtn.addEventListener("click", restartFullFocusRecording);

  els.fsPrevBtn.addEventListener("click", () => switchFocusSentence(-1));
  els.fsNextBtn.addEventListener("click", () => switchFocusSentence(1));
  els.fsNextSentenceBtn.addEventListener("click", () => switchFocusSentence(1));

  els.fsListenNormalBtn.addEventListener("click", () => {
    const sentence = sentences[focusState.sentenceIdx];
    if (sentence) speech.speak(sentence.text, settings.ttsRate);
  });

  els.fsListenSlowBtn.addEventListener("click", () => {
    const sentence = sentences[focusState.sentenceIdx];
    if (sentence) speech.speak(sentence.text, 0.75);
  });

  els.fsShadowBtn.addEventListener("click", startAutoShadowing);

  els.fsSentenceRecordBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.RECORDING_SENTENCE) {
      await stopSentenceRecording({ inFocusStudio: true });
    } else if (appState === APP_STATE.IDLE) {
      await startFocusSentenceRecording();
    }
  });

  els.fsSentencePlayBtn.addEventListener("click", () => {
    playUrl(sentenceAudioUrls.get(focusState.sentenceIdx));
  });

  els.fsSentenceWords.addEventListener("click", (event) => {
    const btn = event.target.closest(".fs-word-btn");
    if (!btn) return;
    if (focusState.shadowActive) {
      cancelShadowCountdown();
      speech.stop();
      syncFocusStudioUI();
    }
    const wIdx = Number(btn.dataset.wordIdx);
    openFocusWordDrawer(wIdx);
  });

  els.fsDrawerCloseBtn.addEventListener("click", closeFocusWordDrawer);

  els.fsDrawerListenBtn.addEventListener("click", () => {
    const word = sentences[focusState.sentenceIdx]?.words[focusState.selectedWordIdx];
    if (word) speech.speak(word.clean, settings.ttsRate);
  });

  els.fsDrawerSlowBtn.addEventListener("click", () => {
    const word = sentences[focusState.sentenceIdx]?.words[focusState.selectedWordIdx];
    if (word) speech.speak(word.clean, 0.7);
  });

  els.fsDrawerRecordBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.RECORDING_WORD) {
      await stopWordRecording({ inFocusDrawer: true });
    } else if (appState === APP_STATE.IDLE) {
      await startWordRecording({ inFocusDrawer: true });
    }
  });

  els.fsDrawerPlayBtn.addEventListener("click", () => {
    playUrl(wordAudioUrls.get(wordKey(focusState.sentenceIdx, focusState.selectedWordIdx)));
  });

  els.sentencesContainer.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const wordBtn = event.target.closest(".word-btn");
    if (!wordBtn) return;
    showWordPopover(
      wordBtn,
      Number(wordBtn.dataset.sentenceIdx),
      Number(wordBtn.dataset.wordIdx)
    );
  });

  els.sentencesContainer.addEventListener("pointerout", (event) => {
    const wordBtn = event.target.closest(".word-btn");
    if (!wordBtn) return;
    const related = event.relatedTarget;
    if (related && wordBtn.contains(related)) return;
    hideWordPopover();
  });

  els.sentencesContainer.addEventListener("focusin", (event) => {
    const wordBtn = event.target.closest(".word-btn");
    if (!wordBtn) return;
    showWordPopover(
      wordBtn,
      Number(wordBtn.dataset.sentenceIdx),
      Number(wordBtn.dataset.wordIdx)
    );
  });

  els.sentencesContainer.addEventListener("focusout", (event) => {
    const wordBtn = event.target.closest(".word-btn");
    if (!wordBtn) return;
    hideWordPopover();
  });

  window.addEventListener("scroll", hideWordPopover, { passive: true });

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

    if (action === "practice-sentence") {
      if (appState === APP_STATE.IDLE && !isStartingCapture) {
        openSentenceFocusStudio(sIdx);
      }
    } else if (action === "record-sentence") {
      if (appState === APP_STATE.RECORDING_SENTENCE && activeSentenceIdx === sIdx) {
        await stopSentenceRecording({ inFocusStudio: false });
      } else if (appState === APP_STATE.IDLE) {
        await startSentenceRecording(sIdx, { inFocusStudio: false });
      }
    } else if (action === "play-sentence") {
      playUrl(sentenceAudioUrls.get(sIdx));
    } else if (action === "listen-sentence") {
      stopAllAudio();
      const sentence = sentences[sIdx];
      if (sentence) {
        speech.speak(sentence.text, settings.ttsRate);
      }
    }
  });

  els.modalListenNormalBtn.addEventListener("click", (event) => {
    stopAllAudio();
    const word =
      modalState.externalTarget?.wordObj ||
      sentences[modalState.sentenceIdx]?.words[modalState.wordIdx];
    if (word) speech.speak(word.clean, settings.ttsRate);
    if (event.detail > 0) els.modalListenNormalBtn.blur();
  });

  els.modalListenSlowBtn.addEventListener("click", (event) => {
    stopAllAudio();
    const word =
      modalState.externalTarget?.wordObj ||
      sentences[modalState.sentenceIdx]?.words[modalState.wordIdx];
    if (word) speech.speak(word.clean, 0.7);
    if (event.detail > 0) els.modalListenSlowBtn.blur();
  });

  els.modalRecordBtn.addEventListener("click", async () => {
    if (appState === APP_STATE.RECORDING_WORD) {
      await stopWordRecording({ inFocusDrawer: false });
    } else if (appState === APP_STATE.IDLE) {
      await startWordRecording({ inFocusDrawer: false });
    }
  });

  els.modalPlayBtn.addEventListener("click", (event) => {
    const key = modalState.externalTarget
      ? modalState.externalTarget.audioKey
      : wordKey(modalState.sentenceIdx, modalState.wordIdx);
    const url = wordAudioUrls.get(key);
    playUrl(url);
    if (event.detail > 0) els.modalPlayBtn.blur();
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

    if (shareOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeShareModal();
      }
      return;
    }

    if (settingsOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSettingsDrawer();
      }
      return;
    }

    if (focusState.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        await cancelAndCloseFocusStudio();
        return;
      }

      if (focusState.mode === "full") {
        if (event.key === "ArrowDown" && !isTextField) {
          event.preventDefault();
          setFocusGuideSentence(focusState.activeGuideIdx + 1, { scroll: true });
          return;
        }
        if (event.key === "ArrowUp" && !isTextField) {
          event.preventDefault();
          setFocusGuideSentence(focusState.activeGuideIdx - 1, { scroll: true });
          return;
        }
        const isSpace = event.code === "Space" || event.key === " ";
        const isEnter = event.key === "Enter";
        if ((isSpace || isEnter) && !isTextField) {
          const isExplicitOtherBtn =
            target &&
            target.tagName === "BUTTON" &&
            !target.classList.contains("fs-sentence-block") &&
            target !== els.fsFullStopBtn;
          if (isExplicitOtherBtn) return;
          event.preventDefault();
          if (appState === APP_STATE.RECORDING_FULL) {
            await stopFullRecording();
          } else if (isSpace && focusState.awaitingRetry && appState === APP_STATE.IDLE) {
            await restartFullFocusRecording();
          }
        }
        return;
      }

      if (event.key === "ArrowRight" && !isTextField) {
        event.preventDefault();
        await switchFocusSentence(1);
        return;
      }
      if (event.key === "ArrowLeft" && !isTextField) {
        event.preventDefault();
        await switchFocusSentence(-1);
        return;
      }

      const isSpace = event.code === "Space" || event.key === " ";
      if (isSpace && !isTextField) {
        if (target && target.tagName === "BUTTON" && target !== els.fsSentenceRecordBtn) {
          return;
        }
        event.preventDefault();
        if (appState === APP_STATE.RECORDING_WORD) {
          await stopWordRecording({ inFocusDrawer: true });
        } else if (appState === APP_STATE.RECORDING_SENTENCE) {
          await stopSentenceRecording({ inFocusStudio: true });
        } else if (appState === APP_STATE.IDLE && !focusState.shadowActive) {
          await startFocusSentenceRecording();
        }
      }
      return;
    }

    if (modalState.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        await closeWordModal();
        return;
      }

      if ((event.code === "Space" || event.key === " ") && !isTextField && !drillState.completed) {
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
          await stopWordRecording({ inFocusDrawer: false });
        } else if (appState === APP_STATE.IDLE) {
          await startWordRecording({ inFocusDrawer: false });
        }
      }
      return;
    }

    if (activeTab === "dictation") {
      dictationController.handleKeydown(event);
      return;
    }

    if (activeTab === "pronounce" && pronounceSubMode === "youtube") {
      ytShadowController.handleKeydown(event);
    }
  });

  const appContext = {
    speech,
    whisper,
    audioManager,
    ipaDict,
    settings,
    mediaArbitrator,
    playUrl,
    getModelReady: () => modelReady,
    getAppState: () => appState,
    onModelStateChange: (cb) => {
      modelStateListeners.add(cb);
      return () => modelStateListeners.delete(cb);
    },
    onSettingsChange: (cb) => {
      settingsListeners.add(cb);
      return () => settingsListeners.delete(cb);
    },
    onIpaReady: (cb) => {
      if (ipaDict.loaded) {
        cb();
        return () => {};
      }
      ipaReadyListeners.add(cb);
      return () => ipaReadyListeners.delete(cb);
    },
    showBanner,
    hideBanner,
    launchConfetti: () => confetti.launch(),
    openExternalWordModal,
    revokeExternalWordAudioByPrefix,
    getActiveTab: () => activeTab,
    getPronounceSubMode: () => pronounceSubMode,
    isAnyOverlayOpen: () => modalState.open || focusState.open || settingsOpen || shareOpen
  };

  const dictationController = createDictationController(appContext);
  const ytShadowController = createYouTubeShadowingController(appContext);

  function applyNavigationVisibility() {
    const isPronounce = activeTab === "pronounce";
    const isDictation = activeTab === "dictation";
    const isTextMode = pronounceSubMode === "text";
    const isYtShadowMode = pronounceSubMode === "youtube";

    els.tabBtnPronounce.classList.toggle("is-active", isPronounce);
    els.tabBtnPronounce.setAttribute("aria-selected", String(isPronounce));
    els.tabBtnDictation.classList.toggle("is-active", isDictation);
    els.tabBtnDictation.setAttribute("aria-selected", String(isDictation));

    els.tabPronounce.hidden = !isPronounce;
    els.tabDictation.hidden = !isDictation;

    els.pronounceSubmodeText.classList.toggle("is-active", isTextMode);
    els.pronounceSubmodeText.setAttribute("aria-selected", String(isTextMode));
    els.pronounceSubmodeYoutube.classList.toggle("is-active", isYtShadowMode);
    els.pronounceSubmodeYoutube.setAttribute("aria-selected", String(isYtShadowMode));

    els.pronounceTextStudio.hidden = !isTextMode;
    els.pronounceYoutubeStudio.hidden = !isYtShadowMode;

    els.mobileDock.hidden = !(isPronounce && isTextMode);

    dictationController.setVisible(isDictation);
    ytShadowController.setVisible(isPronounce && isYtShadowMode);
  }

  async function switchTab(nextTab) {
    const target = nextTab === "dictation" ? "dictation" : "pronounce";
    if (target === activeTab) return;
    mediaArbitrator.stopAll();
    hideWordPopover();
    if (modalState.open) await closeWordModal();
    if (focusState.open) await cancelAndCloseFocusStudio();
    activeTab = target;
    safeStorageSet(ACTIVE_TAB_KEY, activeTab);
    applyNavigationVisibility();
  }

  async function switchPronounceSubMode(nextSubMode) {
    const target = nextSubMode === "youtube" ? "youtube" : "text";
    if (target === pronounceSubMode && activeTab === "pronounce") return;
    mediaArbitrator.stopAll();
    hideWordPopover();
    if (modalState.open) await closeWordModal();
    if (focusState.open) await cancelAndCloseFocusStudio();
    pronounceSubMode = target;
    safeStorageSet(PRONOUNCE_SUBMODE_KEY, pronounceSubMode);
    applyNavigationVisibility();
  }

  els.tabBtnPronounce.addEventListener("click", () => switchTab("pronounce"));
  els.tabBtnDictation.addEventListener("click", () => switchTab("dictation"));
  els.pronounceSubmodeText.addEventListener("click", () => switchPronounceSubMode("text"));
  els.pronounceSubmodeYoutube.addEventListener("click", () => switchPronounceSubMode("youtube"));

  function restoreInitialSession() {
    let restored = null;
    try {
      const raw = safeStorageGet(STORAGE_KEY) || safeStorageGet(LEGACY_STORAGE_KEY);
      if (raw) {
        restored = JSON.parse(raw);
      }
    } catch {
      restored = null;
    }

    if (restored && typeof restored === "object") {
      const hasV2 = typeof restored.analyzedText === "string";
      const draftText = typeof restored.draftText === "string"
        ? restored.draftText
        : typeof restored.passageText === "string"
          ? restored.passageText
          : PRACTICE_LIBRARY[0].text;
      const targetAnalyzed = hasV2
        ? restored.analyzedText
        : typeof restored.passageText === "string"
          ? restored.passageText
          : draftText;

      els.passageInput.value = draftText;
      analyzePassageText(targetAnalyzed, restored);
      return;
    }

    const defaultText = PRACTICE_LIBRARY[0].text;
    els.passageInput.value = defaultText;
    analyzePassageText(defaultText);
  }

  applyGlobalTheme();
  populateLibrarySelect();
  populateVoiceOptions();
  syncSettingsUI();
  restoreInitialSession();
  applyNavigationVisibility();

  requestAnimationFrame(() => {
    ipaDict.load("./dict/_misc.json").then((loaded) => {
      updateIpaBadge(loaded);
      if (loaded) {
        refreshAllWordIpas();
        notifyIpaReadyListeners();
      }
    });
  });

  const scheduleModelInit = () => {
    whisper.init(settings.modelKey);
  };

  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(scheduleModelInit, { timeout: 400 });
  } else {
    requestAnimationFrame(() => {
      setTimeout(scheduleModelInit, 60);
    });
  }
}

main();
