import {
  AudioValidationError,
  revokeAudioUrl
} from "./audio-processor.js";
import {
  classifyScore,
  evaluateTokens,
  expandWordToken
} from "./scoring-engine.js";
import {
  WaveformRenderer,
  classifyWpmPace,
  formatTimer,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet
} from "./studio-core.js";
import {
  YOUTUBE_SAMPLE_LESSONS,
  YouTubeSegmentPlayer,
  extractYouTubeVideoId,
  fetchCaptionsViaProxy,
  formatSegmentTime,
  parseYouTubeTranscript
} from "./youtube-controller.js";

const YTS_STORAGE_KEY = "speakclear_yt_shadow_v1";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function snippetText(text, maxChars = 54) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function createYouTubeShadowingController(ctx) {
  const mountEl = document.getElementById("pronounce-youtube-studio");
  if (!mountEl) {
    return {
      setVisible: () => {},
      resetSession: () => {},
      handleKeydown: () => {}
    };
  }

  mountEl.innerHTML = `
    <div class="yts-top-bar">
      <div class="panel yts-loader-panel">
        <div class="panel-header">
          <div class="panel-title-group">
            <h2 class="panel-title">YouTube Shadowing Studio</h2>
            <span id="yts-count-pill" class="dirty-badge">0 segments</span>
          </div>
          <div class="dict-setup-header-actions">
            <select id="yts-preset-select" class="library-select" aria-label="Load sample YouTube shadowing lesson"></select>
            <button id="yts-mobile-sidebar-toggle" class="btn btn-secondary btn-sm dict-mobile-sidebar-btn" type="button" aria-expanded="false">
              Sentences (0/0)
            </button>
            <button id="yts-toggle-loader-btn" class="btn btn-ghost btn-sm" type="button" aria-expanded="true">
              Hide Video Loader
            </button>
          </div>
        </div>

        <div id="yts-loader-body" class="dict-setup-body">
          <div class="yt-url-row">
            <label for="yts-url-input" class="sr-only">YouTube Video URL or ID</label>
            <input id="yts-url-input" type="url" class="setting-control yt-url-input" placeholder="Paste YouTube URL or 11-char video ID (e.g. https://www.youtube.com/watch?v=...)">
            <button id="yts-fetch-btn" class="btn btn-secondary btn-sm" type="button">
              Auto-Fetch Subtitles
            </button>
          </div>
          <div class="yt-transcript-tools">
            <span class="yt-transcript-tip">
              Tip: On YouTube click <strong>...more</strong> &rarr; <strong>Show transcript</strong> &rarr; copy &amp; paste timestamps here, or upload <code>.srt</code> / <code>.vtt</code>.
            </span>
            <label class="btn btn-ghost btn-sm yt-file-label">
              Upload .srt/.vtt
              <input id="yts-file-input" type="file" accept=".srt,.vtt,.txt" hidden>
            </label>
          </div>
          <label for="yts-transcript-input" class="sr-only">Timestamped transcript, SRT, or VTT</label>
          <textarea id="yts-transcript-input" class="passage-textarea yt-transcript-textarea" rows="3" placeholder="0:13 A few years ago, I felt like I was stuck in a rut..."></textarea>
          <div class="passage-actions">
            <button id="yts-load-btn" class="btn btn-primary btn-sm" type="button">
              Load Shadowing Video
            </button>
            <span id="yts-loader-msg" class="panel-hint"></span>
          </div>
        </div>
      </div>
    </div>

    <div class="yts-layout">
      <div class="yts-main-col">
        <div class="panel yts-video-card">
          <div class="yt-player-frame">
            <div id="yts-player-host" class="yt-player-host"></div>
            <div id="yts-player-empty" class="yt-player-empty">
              Choose a Sample Preset above or paste a YouTube URL &amp; transcript to start shadowing.
            </div>
          </div>
          <div id="yts-player-error" class="yt-inline-error" role="alert" hidden></div>

          <div class="yt-segment-controls">
            <button id="yts-play-clip-btn" class="btn btn-primary btn-sm" type="button" disabled>
              Play Clip (R)
            </button>
            <button id="yts-slow-clip-btn" class="btn btn-secondary btn-sm" type="button" disabled>
              Slow 0.75x (S)
            </button>
            <button id="yts-autoplay-btn" class="btn btn-chip is-active btn-sm" type="button" aria-pressed="true">
              <span class="chip-dot" aria-hidden="true"></span>
              <span>Auto-Play: On</span>
            </button>
            <button id="yts-autoshadow-btn" class="btn tp-btn-shadow btn-sm" type="button" disabled>
              Auto-Shadow
            </button>
            <div class="yt-nudge-group">
              <button id="yts-nudge-start-btn" class="btn btn-ghost btn-sm" type="button" disabled title="Nudge clip start earlier by 0.5s">
                -0.5s Start
              </button>
              <span id="yts-time-badge" class="yt-time-badge">00:00.0 - 00:00.0</span>
              <button id="yts-nudge-end-btn" class="btn btn-ghost btn-sm" type="button" disabled title="Nudge clip end later by 0.5s">
                +0.5s End
              </button>
            </div>
          </div>
        </div>

        <section id="yts-stage-card" class="panel yts-stage-card" aria-label="Active YouTube Shadowing Sentence">
          <div class="yts-stage-head">
            <div class="yts-stage-title-group">
              <span id="yts-sentence-counter" class="sentence-number">Sentence 0 / 0</span>
              <span id="yts-attempts-pill" class="dict-attempts-pill">Attempts: 0</span>
            </div>
            <div class="yts-stage-meta">
              <span id="yts-wpm-pill" class="sentence-wpm-pill" hidden>-- WPM</span>
              <span id="yts-accuracy-badge" class="accuracy-badge badge-neutral">--%</span>
              <button id="yts-inline-ipa-btn" class="btn btn-ghost btn-sm" type="button" aria-pressed="false">
                Inline IPA: Off
              </button>
            </div>
          </div>

          <div id="yts-shadow-banner" class="yts-shadow-banner" hidden>
            <span id="yts-shadow-text" class="yts-shadow-text">Listen carefully...</span>
            <button id="yts-shadow-cancel-btn" class="btn btn-ghost btn-sm" type="button">Cancel (Esc)</button>
          </div>

          <div id="yts-words-stage" class="sentence-words yts-words-stage"></div>

          <div id="yts-alert" class="yts-alert" role="alert" hidden>
            <span id="yts-alert-text"></span>
          </div>

          <div class="yts-dock">
            <div class="yts-dock-primary">
              <button id="yts-record-btn" class="btn btn-record" type="button" disabled>
                <span class="rec-indicator" aria-hidden="true"></span>
                <span id="yts-record-label">Loading AI...</span>
              </button>
              <div class="meter-group" aria-label="Shadowing recording level and duration">
                <span id="yts-timer" class="timer-readout">00:00</span>
                <canvas id="yts-waveform" class="level-meter yts-waveform-canvas" width="160" height="28" aria-hidden="true"></canvas>
              </div>
              <div id="yts-processing" class="yts-processing" hidden>
                <span class="tp-spinner" aria-hidden="true"></span>
                <span>Analyzing shadowing...</span>
              </div>
            </div>

            <div class="yts-dock-secondary">
              <button id="yts-play-mine-btn" class="btn btn-secondary btn-sm" type="button" disabled>
                Play Mine
              </button>
              <button id="yts-compare-btn" class="btn btn-secondary btn-sm" type="button" disabled>
                Compare: Clip &rarr; Mine
              </button>
              <div class="yts-nav-group">
                <button id="yts-prev-btn" class="btn btn-secondary btn-sm" type="button" disabled>&larr; Prev Sentence</button>
                <button id="yts-next-btn" class="btn btn-secondary btn-sm" type="button" disabled>Next Sentence &rarr;</button>
              </div>
            </div>
          </div>

          <div class="yts-shortcut-hint">
            Shortcuts: <kbd>Space</kbd> Record/Stop &middot; <kbd>R</kbd> Play Clip &middot; <kbd>S</kbd> Slow 0.75x &middot; <kbd>&larr;</kbd>/<kbd>&rarr;</kbd> Prev/Next &middot; <kbd>Esc</kbd> Cancel
          </div>
        </section>
      </div>

      <aside id="yts-sidebar" class="panel yts-sidebar" aria-label="Shadowing Sentence Navigator">
        <div class="yts-sidebar-head">
          <div class="dict-sidebar-stats">
            <span id="yts-sidebar-mastered" class="dict-stat-strong">Mastered 0 / 0</span>
            <span id="yts-sidebar-overall" class="accuracy-badge badge-neutral">Overall --%</span>
          </div>
          <div class="drill-track" aria-hidden="true">
            <div id="yts-mastery-fill" class="drill-progress-fill" style="width: 0%"></div>
          </div>
          <div class="dict-sidebar-filters" role="group" aria-label="Filter shadowing sentences">
            <button class="dict-filter-chip is-active" type="button" data-yts-filter="all">All</button>
            <button class="dict-filter-chip" type="button" data-yts-filter="practice">Needs Practice (&lt;85%)</button>
          </div>
        </div>
        <div id="yts-sentence-list" class="dict-sentence-list"></div>
      </aside>
    </div>
  `;

  const els = {
    countPill: document.getElementById("yts-count-pill"),
    presetSelect: document.getElementById("yts-preset-select"),
    mobileSidebarToggle: document.getElementById("yts-mobile-sidebar-toggle"),
    toggleLoaderBtn: document.getElementById("yts-toggle-loader-btn"),
    loaderBody: document.getElementById("yts-loader-body"),
    urlInput: document.getElementById("yts-url-input"),
    fetchBtn: document.getElementById("yts-fetch-btn"),
    fileInput: document.getElementById("yts-file-input"),
    transcriptInput: document.getElementById("yts-transcript-input"),
    loadBtn: document.getElementById("yts-load-btn"),
    loaderMsg: document.getElementById("yts-loader-msg"),
    playerHost: document.getElementById("yts-player-host"),
    playerEmpty: document.getElementById("yts-player-empty"),
    playerError: document.getElementById("yts-player-error"),
    playClipBtn: document.getElementById("yts-play-clip-btn"),
    slowClipBtn: document.getElementById("yts-slow-clip-btn"),
    autoplayBtn: document.getElementById("yts-autoplay-btn"),
    autoshadowBtn: document.getElementById("yts-autoshadow-btn"),
    nudgeStartBtn: document.getElementById("yts-nudge-start-btn"),
    timeBadge: document.getElementById("yts-time-badge"),
    nudgeEndBtn: document.getElementById("yts-nudge-end-btn"),
    stageCard: document.getElementById("yts-stage-card"),
    sentenceCounter: document.getElementById("yts-sentence-counter"),
    attemptsPill: document.getElementById("yts-attempts-pill"),
    wpmPill: document.getElementById("yts-wpm-pill"),
    accuracyBadge: document.getElementById("yts-accuracy-badge"),
    inlineIpaBtn: document.getElementById("yts-inline-ipa-btn"),
    shadowBanner: document.getElementById("yts-shadow-banner"),
    shadowText: document.getElementById("yts-shadow-text"),
    shadowCancelBtn: document.getElementById("yts-shadow-cancel-btn"),
    wordsStage: document.getElementById("yts-words-stage"),
    alertBox: document.getElementById("yts-alert"),
    alertText: document.getElementById("yts-alert-text"),
    recordBtn: document.getElementById("yts-record-btn"),
    recordLabel: document.getElementById("yts-record-label"),
    timer: document.getElementById("yts-timer"),
    waveformCanvas: document.getElementById("yts-waveform"),
    processing: document.getElementById("yts-processing"),
    playMineBtn: document.getElementById("yts-play-mine-btn"),
    compareBtn: document.getElementById("yts-compare-btn"),
    prevBtn: document.getElementById("yts-prev-btn"),
    nextBtn: document.getElementById("yts-next-btn"),
    sidebar: document.getElementById("yts-sidebar"),
    sidebarMastered: document.getElementById("yts-sidebar-mastered"),
    sidebarOverall: document.getElementById("yts-sidebar-overall"),
    masteryFill: document.getElementById("yts-mastery-fill"),
    sentenceList: document.getElementById("yts-sentence-list")
  };

  const ytsWave = new WaveformRenderer(els.waveformCanvas, 26);
  const ytsAudioUrls = new Map();

  let isVisible = false;
  let mobileSidebarOpen = false;
  let sidebarFilter = "all";
  let loaderExpanded = true;
  let isStartingCapture = false;
  let isRecording = false;
  let isProcessing = false;
  let activeRecordSentenceIdx = null;
  let shadowJobToken = 0;
  let shadowFlowToken = 0;
  let shadowActive = false;
  let compareActive = false;
  let internalArbGuard = false;
  let segmentEndWaiter = null;
  let saveTimer = 0;

  const state = {
    videoId: "",
    videoUrl: "",
    rawTranscript: "",
    autoPlay: true,
    showInlineIpa: false,
    currentIdx: 0,
    sentences: []
  };

  const ytPlayer = new YouTubeSegmentPlayer({
    hostEl: els.playerHost,
    ownerId: "yts-youtube",
    mediaArbitrator: ctx.mediaArbitrator,
    onSegmentEnd: ({ token, cancelled = false }) => {
      if (segmentEndWaiter && segmentEndWaiter.ytToken === token) {
        const resolve = segmentEndWaiter.resolve;
        segmentEndWaiter = null;
        resolve(!cancelled);
      }
      if (cancelled && (shadowActive || compareActive)) {
        shadowFlowToken += 1;
        shadowActive = false;
        compareActive = false;
        els.shadowBanner.hidden = true;
        syncControls();
      }
    },
    onError: ({ message }) => {
      showPlayerError(message);
      if (segmentEndWaiter) {
        const resolve = segmentEndWaiter.resolve;
        segmentEndWaiter = null;
        resolve(false);
      }
    }
  });

  function resolveSegmentWaiter(ok = false) {
    if (segmentEndWaiter) {
      const resolve = segmentEndWaiter.resolve;
      segmentEndWaiter = null;
      resolve(ok);
    }
  }

  function showPlayerError(msg) {
    if (!msg) {
      els.playerError.hidden = true;
      els.playerError.textContent = "";
      return;
    }
    els.playerError.textContent = msg;
    els.playerError.hidden = false;
  }

  function showInlineAlert(msg) {
    if (!msg) {
      els.alertBox.hidden = true;
      els.alertText.textContent = "";
      return;
    }
    els.alertText.textContent = msg;
    els.alertBox.hidden = false;
  }

  function revokeAllYtsAudioUrls() {
    for (const url of ytsAudioUrls.values()) {
      revokeAudioUrl(url);
    }
    ytsAudioUrls.clear();
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const payload = {
        videoId: state.videoId,
        videoUrl: state.videoUrl,
        rawTranscript: state.rawTranscript,
        autoPlay: state.autoPlay,
        showInlineIpa: state.showInlineIpa,
        currentIdx: state.currentIdx,
        sentences: state.sentences.map((s) => ({
          startSec: s.startSec,
          endSec: s.endSec,
          playStartSec: s.playStartSec,
          playEndSec: s.playEndSec,
          text: s.text,
          attempts: s.attempts,
          accuracy: s.accuracy,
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
      safeStorageSet(YTS_STORAGE_KEY, JSON.stringify(payload));
    }, 250);
  }

  function populatePresets() {
    els.presetSelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Load Sample Lesson...";
    els.presetSelect.appendChild(placeholder);
    for (const sample of YOUTUBE_SAMPLE_LESSONS) {
      const opt = document.createElement("option");
      opt.value = sample.id;
      opt.textContent = sample.title;
      els.presetSelect.appendChild(opt);
    }
  }

  function syncPresetSelect() {
    const trimmed = state.rawTranscript.trim();
    const match = YOUTUBE_SAMPLE_LESSONS.find(
      (s) => extractYouTubeVideoId(s.url) === state.videoId && s.transcript.trim() === trimmed
    );
    els.presetSelect.value = match ? match.id : "";
  }

  function syncProxyButtonState() {
    const hasProxy = Boolean(ctx.settings.captionProxyUrl && ctx.settings.captionProxyUrl.trim());
    els.fetchBtn.disabled = !hasProxy;
    els.fetchBtn.title = hasProxy
      ? "Fetch YouTube subtitles via configured Caption Proxy URL"
      : "Configure YouTube Caption Proxy URL in Studio Settings to enable 1-click subtitle fetching";
  }

  function computeSentenceAccuracy(sentence) {
    let sum = 0;
    let count = 0;
    for (const w of sentence.words) {
      if (!w.isPunctuation && typeof w.score === "number") {
        sum += w.score;
        count += 1;
      }
    }
    sentence.accuracy = count > 0 ? Math.round(sum / count) : null;
  }

  function createSentenceModels(rawTranscript, savedSentences = null) {
    const parsed = parseYouTubeTranscript(rawTranscript, ctx.ipaDict);
    return parsed.map((seg, idx) => {
      const saved =
        Array.isArray(savedSentences) &&
        savedSentences[idx] &&
        savedSentences[idx].text === seg.text
          ? savedSentences[idx]
          : null;

      const words = seg.words.map((w, wIdx) => {
        const sw = saved && Array.isArray(saved.words) ? saved.words[wIdx] : null;
        if (!w.isPunctuation && sw && typeof sw.score === "number") {
          return {
            ...w,
            sentenceIdx: idx,
            wordIdx: wIdx,
            score: sw.score,
            bestScore: typeof sw.bestScore === "number" ? sw.bestScore : sw.score,
            attempts: typeof sw.attempts === "number" ? sw.attempts : 1,
            status: sw.status || classifyScore(sw.score),
            heard: sw.heard || "",
            heardIpa: sw.heardIpa || ""
          };
        }
        return { ...w, sentenceIdx: idx, wordIdx: wIdx };
      });

      const model = {
        sentenceIdx: idx,
        startSec: seg.startSec,
        endSec: seg.endSec,
        playStartSec:
          saved && Number.isFinite(Number(saved.playStartSec))
            ? Number(saved.playStartSec)
            : seg.playStartSec,
        playEndSec:
          saved && Number.isFinite(Number(saved.playEndSec))
            ? Number(saved.playEndSec)
            : seg.playEndSec,
        text: seg.text,
        words,
        attempts: saved ? Number(saved.attempts) || 0 : 0,
        accuracy: null,
        wpm: saved && Number.isFinite(Number(saved.wpm)) ? Number(saved.wpm) : null,
        longPauseCount: saved ? Number(saved.longPauseCount) || 0 : 0
      };
      computeSentenceAccuracy(model);
      return model;
    });
  }

  function renderStage() {
    const total = state.sentences.length;
    if (total === 0) {
      els.sentenceCounter.textContent = "Sentence 0 / 0";
      els.attemptsPill.textContent = "Attempts: 0";
      els.wpmPill.hidden = true;
      els.accuracyBadge.className = "accuracy-badge badge-neutral";
      els.accuracyBadge.textContent = "--%";
      els.wordsStage.innerHTML = `<div class="empty-state">Load a YouTube video &amp; transcript above to begin sentence-by-sentence pronunciation shadowing.</div>`;
      return;
    }

    const idx = Math.max(0, Math.min(total - 1, state.currentIdx));
    state.currentIdx = idx;
    const sentence = state.sentences[idx];

    els.sentenceCounter.textContent = `Sentence ${idx + 1} / ${total}`;
    els.attemptsPill.textContent = `Attempts: ${sentence.attempts}`;

    if (sentence.wpm) {
      const pace = classifyWpmPace(sentence.wpm);
      els.wpmPill.hidden = false;
      els.wpmPill.textContent = `${sentence.wpm} WPM · ${pace.label}`;
    } else {
      els.wpmPill.hidden = true;
    }

    els.accuracyBadge.classList.remove("badge-neutral", "badge-correct", "badge-minor", "badge-major");
    if (sentence.accuracy === null) {
      els.accuracyBadge.classList.add("badge-neutral");
      els.accuracyBadge.textContent = "--%";
    } else {
      els.accuracyBadge.classList.add(`badge-${classifyScore(sentence.accuracy)}`);
      els.accuracyBadge.textContent = `${sentence.accuracy}%`;
    }

    els.wordsStage.classList.toggle("show-inline-ipa", state.showInlineIpa);
    els.inlineIpaBtn.setAttribute("aria-pressed", String(state.showInlineIpa));
    els.inlineIpaBtn.textContent = `Inline IPA: ${state.showInlineIpa ? "On" : "Off"}`;

    els.wordsStage.innerHTML = "";
    const fragment = document.createDocumentFragment();
    for (const word of sentence.words) {
      if (word.isPunctuation) {
        const punct = document.createElement("span");
        punct.className = "word-punct";
        punct.textContent = word.raw;
        fragment.appendChild(punct);
        continue;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `word-btn word-${word.status || "neutral"}`;
      btn.dataset.ytsSentenceIdx = String(sentence.sentenceIdx);
      btn.dataset.ytsWordIdx = String(word.wordIdx);

      const main = document.createElement("span");
      main.className = "word-main";
      main.textContent = word.raw;

      const ipa = document.createElement("span");
      ipa.className = "word-sub-ipa";
      ipa.textContent = word.ipa || "~/.../";

      btn.append(main, ipa);
      btn.setAttribute(
        "aria-label",
        `${word.clean}, IPA ${word.ipa || "unknown"}, ${
          word.score === null ? "not evaluated" : `score ${word.score} percent`
        }`
      );
      fragment.appendChild(btn);
    }
    els.wordsStage.appendChild(fragment);
  }

  function renderSidebar() {
    const total = state.sentences.length;
    let mastered = 0;
    let evalSum = 0;
    let evalCount = 0;

    for (const s of state.sentences) {
      if (typeof s.accuracy === "number") {
        evalSum += s.accuracy;
        evalCount += 1;
        if (s.accuracy >= 85) {
          mastered += 1;
        }
      }
    }

    const overall = evalCount > 0 ? Math.round(evalSum / evalCount) : null;
    els.sidebarMastered.textContent = `Mastered ${mastered} / ${total}`;
    els.mobileSidebarToggle.textContent = `Sentences (${mastered}/${total})`;
    els.masteryFill.style.width = total > 0 ? `${Math.round((mastered / total) * 100)}%` : "0%";

    els.sidebarOverall.classList.remove("badge-neutral", "badge-correct", "badge-minor", "badge-major");
    if (overall === null) {
      els.sidebarOverall.classList.add("badge-neutral");
      els.sidebarOverall.textContent = "Overall --%";
    } else {
      els.sidebarOverall.classList.add(`badge-${classifyScore(overall)}`);
      els.sidebarOverall.textContent = `Overall ${overall}%`;
    }

    const filterBtns = els.sidebar.querySelectorAll("[data-yts-filter]");
    for (const btn of filterBtns) {
      btn.classList.toggle("is-active", btn.dataset.ytsFilter === sidebarFilter);
    }

    if (total === 0) {
      els.sentenceList.innerHTML = `<div class="dict-sidebar-empty">Load a YouTube video &amp; transcript to practice sentence shadowing.</div>`;
      return;
    }

    const filtered = state.sentences.filter((s) => {
      if (sidebarFilter === "practice") {
        return s.accuracy === null || s.accuracy < 85;
      }
      return true;
    });

    if (filtered.length === 0) {
      els.sentenceList.innerHTML = `<div class="dict-sidebar-empty">All sentences are mastered (&ge;85%)!</div>`;
      return;
    }

    els.sentenceList.innerHTML = filtered
      .map((s) => {
        const isCurrent = s.sentenceIdx === state.currentIdx;
        const badgeCls = s.accuracy === null ? "badge-neutral" : `badge-${classifyScore(s.accuracy)}`;
        const badgeText = s.accuracy === null ? "--%" : `${s.accuracy}%`;
        return `
          <button type="button" class="dict-sentence-row${isCurrent ? " is-active" : ""}" data-yts-jump-idx="${
          s.sentenceIdx
        }">
            <div class="dict-row-top">
              <span class="dict-row-index">#${s.sentenceIdx + 1}</span>
              <span class="dict-row-time">${formatSegmentTime(s.startSec)}</span>
              <span class="dict-row-tries">${s.attempts} ${s.attempts === 1 ? "try" : "tries"}</span>
              <span class="accuracy-badge ${badgeCls} dict-row-score">${badgeText}</span>
            </div>
            <div class="dict-row-preview">${escapeHtml(snippetText(s.text))}</div>
          </button>
        `;
      })
      .join("");
  }

  function syncControls() {
    const hasVideo = Boolean(state.videoId);
    const total = state.sentences.length;
    const active = state.sentences[state.currentIdx] || null;
    const modelReady = ctx.getModelReady();
    const busy = isRecording || isProcessing || isStartingCapture || shadowActive || compareActive;

    els.countPill.textContent = `${total} segment${total === 1 ? "" : "s"}`;
    els.playerEmpty.hidden = hasVideo;

    els.playClipBtn.disabled = !hasVideo || !active || isRecording || isStartingCapture || isProcessing;
    els.slowClipBtn.disabled = !hasVideo || !active || isRecording || isStartingCapture || isProcessing;
    els.autoshadowBtn.disabled = !modelReady || !hasVideo || !active || busy;
    els.autoshadowBtn.textContent = shadowActive ? "Shadowing..." : "Auto-Shadow";
    els.nudgeStartBtn.disabled = !active || busy;
    els.nudgeEndBtn.disabled = !active || busy;

    els.autoplayBtn.setAttribute("aria-pressed", String(state.autoPlay));
    els.autoplayBtn.classList.toggle("is-active", state.autoPlay);
    els.autoplayBtn.querySelector("span:last-child").textContent = `Auto-Play: ${
      state.autoPlay ? "On" : "Off"
    }`;

    if (active) {
      els.timeBadge.textContent = `${formatSegmentTime(active.playStartSec, true)} - ${formatSegmentTime(
        active.playEndSec,
        true
      )}`;
    } else {
      els.timeBadge.textContent = "00:00.0 - 00:00.0";
    }

    els.processing.hidden = !isProcessing;

    if (!modelReady) {
      els.recordBtn.disabled = true;
      els.recordBtn.classList.remove("is-recording");
      els.recordLabel.textContent = "Loading AI...";
    } else if (isRecording) {
      els.recordBtn.disabled = isStartingCapture;
      els.recordBtn.classList.add("is-recording");
      els.recordLabel.textContent = "Stop & Evaluate (Space)";
    } else if (isProcessing) {
      els.recordBtn.disabled = true;
      els.recordBtn.classList.remove("is-recording");
      els.recordLabel.textContent = "Evaluating...";
    } else {
      els.recordBtn.disabled = !active || isStartingCapture || shadowActive || compareActive;
      els.recordBtn.classList.remove("is-recording");
      els.recordLabel.textContent = "Record Shadowing (Space)";
    }

    const hasMine = active ? ytsAudioUrls.has(active.sentenceIdx) : false;
    els.playMineBtn.disabled = !hasMine || isRecording || isStartingCapture || isProcessing;
    els.compareBtn.disabled = !hasVideo || !active || !hasMine || busy;
    els.compareBtn.textContent = compareActive ? "Comparing..." : "Compare: Clip → Mine";

    els.prevBtn.disabled = !active || state.currentIdx <= 0 || isRecording || isProcessing || isStartingCapture;
    els.nextBtn.disabled = !active || state.currentIdx >= total - 1 || isRecording || isProcessing || isStartingCapture;
  }

  function renderAll() {
    syncProxyButtonState();
    renderStage();
    renderSidebar();
    syncControls();
  }

  function abortShadowingWork() {
    if (internalArbGuard) return;
    shadowFlowToken += 1;
    shadowJobToken += 1;
    shadowActive = false;
    compareActive = false;
    resolveSegmentWaiter(false);
    els.shadowBanner.hidden = true;

    if (isStartingCapture || isRecording) {
      isStartingCapture = false;
      isRecording = false;
      activeRecordSentenceIdx = null;
      if (ctx.audioManager.hasActiveSession) {
        ctx.audioManager.abort().catch(() => {});
      }
    }

    if (isProcessing) {
      isProcessing = false;
      activeRecordSentenceIdx = null;
      ctx.whisper.cancelPending("YouTube shadowing cancelled");
    }

    els.timer.textContent = "00:00";
    ytsWave.reset(false);
    syncControls();
  }

  ctx.mediaArbitrator.register("yts-shadow", () => abortShadowingWork());

  async function playActiveClip(slow = false) {
    const s = state.sentences[state.currentIdx];
    if (!s || !state.videoId) return false;
    showPlayerError("");
    showInlineAlert("");
    try {
      await ytPlayer.ensureReady(state.videoId);
      return ytPlayer.playSegment(s.playStartSec, s.playEndSec, {
        rate: slow ? 0.75 : 1.0,
        loop: false
      });
    } catch (err) {
      if (err?.code !== "HIDDEN") {
        showPlayerError(err?.message || "Unable to play YouTube video clip.");
      }
      return false;
    }
  }

  function playClipAndAwaitEnd(sentence, rate = 1.0) {
    return new Promise((resolve) => {
      resolveSegmentWaiter(false);
      let started = false;
      internalArbGuard = true;
      try {
        started = ytPlayer.playSegment(sentence.playStartSec, sentence.playEndSec, {
          rate,
          loop: false
        });
      } finally {
        internalArbGuard = false;
      }
      if (!started) {
        resolve(false);
        return;
      }
      const ytToken = ytPlayer._segmentToken;
      segmentEndWaiter = { ytToken, resolve };
    });
  }

  async function startShadowRecording() {
    const sentence = state.sentences[state.currentIdx];
    if (!sentence || !ctx.getModelReady() || isRecording || isProcessing || isStartingCapture) {
      return false;
    }

    showInlineAlert("");
    const jobToken = ++shadowJobToken;
    shadowFlowToken += 1;
    shadowActive = false;
    compareActive = false;
    resolveSegmentWaiter(false);
    els.shadowBanner.hidden = true;

    isStartingCapture = true;
    syncControls();

    try {
      await ytPlayer.pauseAndSettle(120);
      if (jobToken !== shadowJobToken || !isVisible) {
        return false;
      }

      ctx.mediaArbitrator.claim("yts-shadow");

      await ctx.audioManager.start({
        aiNoiseFilter: ctx.settings.aiNoiseFilter,
        onSpectrum: (freq, lvl) => {
          ytsWave.draw(freq, lvl, { darkSurface: false });
        },
        onTick: (sec) => {
          els.timer.textContent = formatTimer(sec);
        }
      });

      if (jobToken !== shadowJobToken || !isVisible) {
        await ctx.audioManager.abort();
        return false;
      }

      isRecording = true;
      activeRecordSentenceIdx = sentence.sentenceIdx;
      return true;
    } catch (err) {
      if (jobToken === shadowJobToken) {
        showInlineAlert(err?.message || "Unable to access microphone.");
      }
      return false;
    } finally {
      isStartingCapture = false;
      syncControls();
    }
  }

  async function stopShadowRecording() {
    if (!isRecording || activeRecordSentenceIdx === null) return;
    const sIdx = activeRecordSentenceIdx;
    const sentence = state.sentences[sIdx];
    const jobToken = ++shadowJobToken;

    isRecording = false;
    isProcessing = true;
    syncControls();

    try {
      const captured = await ctx.audioManager.stop();
      if (!captured) return;
      if (jobToken !== shadowJobToken || !sentence) {
        revokeAudioUrl(captured.audioUrl);
        return;
      }

      const prevUrl = ytsAudioUrls.get(sIdx);
      if (prevUrl) {
        revokeAudioUrl(prevUrl);
      }
      ytsAudioUrls.set(sIdx, captured.audioUrl);
      syncControls();

      const refWords = sentence.words.filter((w) => !w.isPunctuation && w.clean);
      const expectedWords = refWords.flatMap((w) => [w.clean, ...expandWordToken(w.clean)]);
      const audioSamples = captured.float32Audio;
      captured.float32Audio = null;

      const { promise } = ctx.whisper.transcribe(audioSamples, "sentence", expectedWords);
      const result = await promise;
      if (jobToken !== shadowJobToken) return;

      if (!result.text) {
        showInlineAlert("No clear speech recognized. Speak clearly into your microphone and try again.");
        return;
      }

      await ctx.ipaDict.whenReady();
      if (jobToken !== shadowJobToken) return;

      const evaluation = evaluateTokens(refWords, result.text, ctx.ipaDict);
      for (const res of evaluation.wordResults) {
        const target = sentence.words[res.wordIdx];
        if (target) {
          target.attempts = (target.attempts || 0) + 1;
          target.score = res.score;
          target.bestScore =
            target.bestScore === null || target.bestScore === undefined
              ? res.score
              : Math.max(target.bestScore, res.score);
          target.status = res.status;
          target.heard = res.heard;
          target.heardIpa = res.heardIpa;
        }
      }

      sentence.attempts = (sentence.attempts || 0) + 1;
      sentence.wpm =
        captured.activeSpeechDurationSec > 0 && evaluation.spokenWordCount > 0
          ? Math.round((evaluation.spokenWordCount / captured.activeSpeechDurationSec) * 60)
          : null;
      sentence.longPauseCount = captured.longPauseCount || 0;
      computeSentenceAccuracy(sentence);

      renderStage();
      renderSidebar();
      scheduleSave();

      if (sentence.accuracy !== null && sentence.accuracy >= 90) {
        ctx.launchConfetti();
      }
    } catch (err) {
      if (jobToken !== shadowJobToken) return;
      showInlineAlert(
        err instanceof AudioValidationError
          ? err.message
          : err?.message || "Shadowing evaluation failed."
      );
    } finally {
      if (jobToken === shadowJobToken) {
        isProcessing = false;
        activeRecordSentenceIdx = null;
        els.timer.textContent = "00:00";
        ytsWave.reset(false);
        syncControls();
      }
    }
  }

  async function startAutoShadowFlow() {
    const sentence = state.sentences[state.currentIdx];
    if (!sentence || !state.videoId || !ctx.getModelReady()) return;
    if (isRecording || isProcessing || isStartingCapture || shadowActive || compareActive) return;

    showInlineAlert("");
    showPlayerError("");
    const flowToken = ++shadowFlowToken;
    ctx.mediaArbitrator.claim("yts-shadow");

    shadowActive = true;
    els.shadowBanner.hidden = false;
    els.shadowText.textContent = "Listen carefully to the YouTube clip...";
    syncControls();

    try {
      await ytPlayer.ensureReady(state.videoId);
      if (flowToken !== shadowFlowToken || !isVisible) return;

      const clipFinished = await playClipAndAwaitEnd(sentence, 1.0);
      if (!clipFinished || flowToken !== shadowFlowToken || !isVisible) {
        if (flowToken === shadowFlowToken && shadowActive) {
          shadowActive = false;
          els.shadowBanner.hidden = true;
          syncControls();
        }
        return;
      }

      const beats = [
        { label: "Get Ready... 3", ms: 620 },
        { label: "Get Ready... 2", ms: 620 },
        { label: "Get Ready... 1", ms: 620 },
        { label: "Speak!", ms: 120 }
      ];

      for (const beat of beats) {
        if (flowToken !== shadowFlowToken || !isVisible) return;
        els.shadowText.textContent = beat.label;
        await new Promise((resolve) => setTimeout(resolve, beat.ms));
      }

      if (flowToken !== shadowFlowToken || !isVisible) return;
      shadowActive = false;
      els.shadowBanner.hidden = true;
      await startShadowRecording();
    } catch (err) {
      shadowActive = false;
      els.shadowBanner.hidden = true;
      syncControls();
      if (err?.code !== "HIDDEN") {
        showPlayerError(err?.message || "Unable to play YouTube clip for Auto-Shadow.");
      }
    }
  }

  async function startCompareFlow() {
    const sentence = state.sentences[state.currentIdx];
    if (!sentence || !state.videoId) return;
    const userUrl = ytsAudioUrls.get(sentence.sentenceIdx);
    if (!userUrl) return;
    if (isRecording || isProcessing || isStartingCapture || shadowActive || compareActive) return;

    showInlineAlert("");
    showPlayerError("");
    const flowToken = ++shadowFlowToken;
    ctx.mediaArbitrator.claim("yts-shadow");

    compareActive = true;
    syncControls();

    try {
      await ytPlayer.ensureReady(state.videoId);
      if (flowToken !== shadowFlowToken || !isVisible) return;

      const clipDone = await playClipAndAwaitEnd(sentence, 1.0);
      if (!clipDone || flowToken !== shadowFlowToken || !isVisible) {
        if (flowToken === shadowFlowToken && compareActive) {
          compareActive = false;
          syncControls();
        }
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 180));
      if (flowToken !== shadowFlowToken || !isVisible) return;

      compareActive = false;
      syncControls();

      internalArbGuard = true;
      try {
        ctx.playUrl(userUrl);
      } finally {
        internalArbGuard = false;
      }
    } catch (err) {
      compareActive = false;
      syncControls();
      if (err?.code !== "HIDDEN") {
        showPlayerError(err?.message || "Unable to compare clip with your recording.");
      }
    }
  }

  async function jumpToSentence(nextIdx) {
    if (nextIdx < 0 || nextIdx >= state.sentences.length) return;
    abortShadowingWork();
    ytPlayer.pause();
    showInlineAlert("");
    state.currentIdx = nextIdx;
    renderStage();
    renderSidebar();
    syncControls();
    scheduleSave();

    if (state.autoPlay && state.videoId && isVisible) {
      await playActiveClip(false);
    }
  }

  async function loadVideoAndTranscript(rawUrlOrId, rawTranscript, { preserveSaved = null } = {}) {
    abortShadowingWork();
    ytPlayer.pause();
    showPlayerError("");
    showInlineAlert("");
    els.loaderMsg.textContent = "";

    const videoId = extractYouTubeVideoId(rawUrlOrId);
    if (!videoId) {
      els.loaderMsg.textContent = "Please enter a valid YouTube URL or 11-character video ID.";
      showPlayerError("Invalid YouTube URL or video ID.");
      return false;
    }

    const parsed = createSentenceModels(rawTranscript, preserveSaved?.sentences || null);
    if (parsed.length === 0) {
      els.loaderMsg.textContent = "No timestamped subtitle lines found. Include timestamps (e.g. 0:14) or .srt/.vtt cues.";
      return false;
    }

    revokeAllYtsAudioUrls();
    ctx.revokeExternalWordAudioByPrefix?.("yts:");

    state.videoId = videoId;
    state.videoUrl = String(rawUrlOrId || "").trim() || `https://www.youtube.com/watch?v=${videoId}`;
    state.rawTranscript = rawTranscript;
    state.sentences = parsed;
    state.currentIdx = preserveSaved
      ? Math.max(0, Math.min(parsed.length - 1, Number(preserveSaved.currentIdx) || 0))
      : 0;

    renderAll();
    syncPresetSelect();
    scheduleSave();

    if (isVisible) {
      try {
        await ytPlayer.ensureReady(videoId);
      } catch (err) {
        if (err?.code !== "HIDDEN") {
          showPlayerError(err?.message || "Failed to initialize YouTube player.");
        }
      }
    }
    return true;
  }

  els.toggleLoaderBtn.addEventListener("click", () => {
    loaderExpanded = !loaderExpanded;
    els.loaderBody.hidden = !loaderExpanded;
    els.toggleLoaderBtn.setAttribute("aria-expanded", String(loaderExpanded));
    els.toggleLoaderBtn.textContent = loaderExpanded ? "Hide Video Loader" : "Show Video Loader";
  });

  els.mobileSidebarToggle.addEventListener("click", () => {
    mobileSidebarOpen = !mobileSidebarOpen;
    els.sidebar.classList.toggle("is-mobile-open", mobileSidebarOpen);
    els.mobileSidebarToggle.setAttribute("aria-expanded", String(mobileSidebarOpen));
  });

  els.presetSelect.addEventListener("change", async () => {
    const sample = YOUTUBE_SAMPLE_LESSONS.find((s) => s.id === els.presetSelect.value);
    if (!sample) return;
    els.urlInput.value = sample.url;
    els.transcriptInput.value = sample.transcript;
    await loadVideoAndTranscript(sample.url, sample.transcript);
  });

  els.fileInput.addEventListener("change", async () => {
    const file = els.fileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      els.transcriptInput.value = text;
      els.loaderMsg.textContent = `Loaded "${file.name}". Click Load Shadowing Video.`;
    } catch {
      els.loaderMsg.textContent = "Failed to read subtitle file.";
    } finally {
      els.fileInput.value = "";
    }
  });

  els.fetchBtn.addEventListener("click", async () => {
    const vid = extractYouTubeVideoId(els.urlInput.value);
    if (!vid) {
      els.loaderMsg.textContent = "Enter a valid YouTube URL or video ID before fetching subtitles.";
      return;
    }
    els.fetchBtn.disabled = true;
    els.loaderMsg.textContent = "Fetching captions via proxy...";
    const res = await fetchCaptionsViaProxy(vid, ctx.settings.captionProxyUrl);
    syncProxyButtonState();
    if (!res.ok) {
      els.loaderMsg.textContent = res.message || "Unable to fetch subtitles.";
      return;
    }
    els.transcriptInput.value = res.rawTranscript;
    els.loaderMsg.textContent = "Captions fetched! Parsing segments...";
    await loadVideoAndTranscript(els.urlInput.value, res.rawTranscript);
  });

  els.loadBtn.addEventListener("click", () => {
    loadVideoAndTranscript(els.urlInput.value, els.transcriptInput.value);
  });

  els.playClipBtn.addEventListener("click", () => playActiveClip(false));
  els.slowClipBtn.addEventListener("click", () => playActiveClip(true));

  els.autoplayBtn.addEventListener("click", () => {
    state.autoPlay = !state.autoPlay;
    syncControls();
    scheduleSave();
  });

  els.autoshadowBtn.addEventListener("click", startAutoShadowFlow);
  els.shadowCancelBtn.addEventListener("click", abortShadowingWork);

  els.nudgeStartBtn.addEventListener("click", () => {
    const active = state.sentences[state.currentIdx];
    if (!active) return;
    active.playStartSec = Math.max(0, round2(active.playStartSec - 0.5));
    ytPlayer.updateActiveSegment({ startSec: active.playStartSec, endSec: active.playEndSec });
    syncControls();
    scheduleSave();
  });

  els.nudgeEndBtn.addEventListener("click", () => {
    const active = state.sentences[state.currentIdx];
    if (!active) return;
    active.playEndSec = round2(active.playEndSec + 0.5);
    ytPlayer.updateActiveSegment({ startSec: active.playStartSec, endSec: active.playEndSec });
    syncControls();
    scheduleSave();
  });

  els.timeBadge.addEventListener("dblclick", () => {
    const active = state.sentences[state.currentIdx];
    if (!active) return;
    active.playStartSec = Math.max(0, round2(active.startSec - 0.15));
    active.playEndSec = round2(active.endSec + 0.25);
    ytPlayer.updateActiveSegment({ startSec: active.playStartSec, endSec: active.playEndSec });
    syncControls();
    scheduleSave();
  });

  els.inlineIpaBtn.addEventListener("click", () => {
    state.showInlineIpa = !state.showInlineIpa;
    renderStage();
    scheduleSave();
  });

  els.recordBtn.addEventListener("click", async () => {
    if (isRecording) {
      await stopShadowRecording();
    } else {
      await startShadowRecording();
    }
  });

  els.playMineBtn.addEventListener("click", () => {
    const active = state.sentences[state.currentIdx];
    if (!active) return;
    const url = ytsAudioUrls.get(active.sentenceIdx);
    if (url) ctx.playUrl(url);
  });

  els.compareBtn.addEventListener("click", startCompareFlow);
  els.prevBtn.addEventListener("click", () => jumpToSentence(state.currentIdx - 1));
  els.nextBtn.addEventListener("click", () => jumpToSentence(state.currentIdx + 1));

  els.wordsStage.addEventListener("click", (event) => {
    const wordBtn = event.target.closest("[data-yts-word-idx]");
    if (!wordBtn) return;
    if (isRecording || isStartingCapture || isProcessing || shadowActive || compareActive) {
      return;
    }
    const sIdx = Number(wordBtn.dataset.ytsSentenceIdx);
    const wIdx = Number(wordBtn.dataset.ytsWordIdx);
    const sentence = state.sentences[sIdx];
    const wordObj = sentence?.words[wIdx];
    if (!wordObj || wordObj.isPunctuation) return;

    ctx.openExternalWordModal({
      wordObj,
      audioKey: `yts:${sIdx}:${wIdx}`,
      triggerEl: wordBtn,
      onWordUpdated: () => {
        computeSentenceAccuracy(sentence);
        renderStage();
        renderSidebar();
        syncControls();
        scheduleSave();
      }
    });
  });

  els.sidebar.addEventListener("click", (event) => {
    const filterBtn = event.target.closest("[data-yts-filter]");
    if (filterBtn) {
      sidebarFilter = filterBtn.dataset.ytsFilter;
      renderSidebar();
      return;
    }

    const jumpBtn = event.target.closest("[data-yts-jump-idx]");
    if (jumpBtn) {
      jumpToSentence(Number(jumpBtn.dataset.ytsJumpIdx));
    }
  });

  ctx.onModelStateChange(() => {
    syncControls();
  });

  ctx.onSettingsChange(() => {
    syncProxyButtonState();
  });

  ctx.onIpaReady(() => {
    for (const s of state.sentences) {
      for (const w of s.words) {
        if (!w.isPunctuation && w.clean) {
          w.ipa = ctx.ipaDict.resolve(w.clean);
        }
      }
    }
    renderStage();
  });

  function restoreSession() {
    let saved = null;
    try {
      const raw = safeStorageGet(YTS_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = null;
    }

    if (saved && typeof saved === "object" && saved.videoId && typeof saved.rawTranscript === "string") {
      state.videoId = extractYouTubeVideoId(saved.videoId) || "";
      state.videoUrl = saved.videoUrl || (state.videoId ? `https://www.youtube.com/watch?v=${state.videoId}` : "");
      state.rawTranscript = saved.rawTranscript;
      state.autoPlay = typeof saved.autoPlay === "boolean" ? saved.autoPlay : true;
      state.showInlineIpa = Boolean(saved.showInlineIpa);
      state.sentences = createSentenceModels(state.rawTranscript, saved.sentences);
      state.currentIdx = Math.max(
        0,
        Math.min(Math.max(0, state.sentences.length - 1), Number(saved.currentIdx) || 0)
      );
      els.urlInput.value = state.videoUrl;
      els.transcriptInput.value = state.rawTranscript;
    }
    syncPresetSelect();
  }

  populatePresets();
  restoreSession();
  renderAll();

  return {
    async setVisible(visible) {
      isVisible = Boolean(visible);
      if (!isVisible) {
        abortShadowingWork();
        ytPlayer.pause();
        return;
      }
      renderAll();
      if (state.videoId) {
        try {
          await ytPlayer.ensureReady(state.videoId);
        } catch (err) {
          if (err?.code !== "HIDDEN") {
            showPlayerError(err?.message || "Unable to initialize YouTube player.");
          }
        }
      }
    },

    resetSession() {
      abortShadowingWork();
      ytPlayer.pause();
      revokeAllYtsAudioUrls();
      ctx.revokeExternalWordAudioByPrefix?.("yts:");
      clearTimeout(saveTimer);
      safeStorageRemove(YTS_STORAGE_KEY);
      state.videoId = "";
      state.videoUrl = "";
      state.rawTranscript = "";
      state.autoPlay = true;
      state.showInlineIpa = false;
      state.currentIdx = 0;
      state.sentences = [];
      els.urlInput.value = "";
      els.transcriptInput.value = "";
      els.presetSelect.value = "";
      els.loaderMsg.textContent = "";
      showPlayerError("");
      showInlineAlert("");
      renderAll();
      ctx.showBanner("YouTube Shadowing session reset.", "info");
    },

    handleKeydown(event) {
      if (!isVisible || ctx.isAnyOverlayOpen()) return;
      const target = event.target;
      const isTextField =
        target &&
        (target.tagName === "TEXTAREA" ||
          target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isTextField) return;

      if (event.key === "Escape") {
        if (isRecording || isStartingCapture || isProcessing || shadowActive || compareActive) {
          event.preventDefault();
          abortShadowingWork();
        }
        return;
      }

      const isSpace = event.code === "Space" || event.key === " ";
      if (isSpace && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (target && target.tagName === "BUTTON" && target !== els.recordBtn) {
          return;
        }
        event.preventDefault();
        if (isRecording) {
          stopShadowRecording();
        } else if (!isStartingCapture && !isProcessing && !shadowActive && !compareActive) {
          startShadowRecording();
        }
        return;
      }

      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const lower = event.key.toLowerCase();
        if (lower === "r") {
          event.preventDefault();
          playActiveClip(false);
          return;
        }
        if (lower === "s") {
          event.preventDefault();
          playActiveClip(true);
          return;
        }
      }

      if (event.key === "ArrowLeft" && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        jumpToSentence(state.currentIdx - 1);
        return;
      }

      if (event.key === "ArrowRight" && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        jumpToSentence(state.currentIdx + 1);
      }
    }
  };
}
