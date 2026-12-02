import {
  PRACTICE_LIBRARY,
  classifyScore,
  parsePassage
} from "./scoring-engine.js";
import {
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
import {
  generateClozeExercise,
  generateFirstLetterExercise,
  generateScrambleExercise,
  generateSpotMistakeExercise,
  gradeClozeExercise,
  gradeFirstLetterExercise,
  gradeScrambleExercise,
  gradeSentenceExercise,
  gradeSpotMistakeExercise
} from "./dictation-engine.js";

const DICT_SUBMODE_KEY = "speakclear_dictation_submode_v1";
const DICT_SCRIPT_KEY = "speakclear_dictation_script_v1";
const DICT_YT_KEY = "speakclear_dictation_yt_v1";

const SCRIPT_EXERCISES = [
  { id: "sentence", label: "Sentence" },
  { id: "cloze", label: "Smart Cloze" },
  { id: "first-letter", label: "First-Letter" },
  { id: "scramble", label: "Word Bank" },
  { id: "spot-mistake", label: "Spot Mistake" }
];

const YT_EXERCISES = [
  { id: "sentence", label: "Sentence" },
  { id: "cloze", label: "Smart Cloze" },
  { id: "first-letter", label: "First-Letter" },
  { id: "scramble", label: "Word Bank" }
];

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function maskPreviewText(text) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  return words.map((w) => "•".repeat(Math.min(7, Math.max(2, w.length)))).join(" ");
}

function snippetText(text, maxChars = 48) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function createDictationController(ctx) {
  const mountEl = document.getElementById("tab-dictation");
  if (!mountEl) {
    return {
      setVisible: () => {},
      resetCurrentMode: () => {},
      handleKeydown: () => {}
    };
  }

  mountEl.innerHTML = `
    <div class="dict-top-bar">
      <div class="submode-bar" role="tablist" aria-label="Dictation Source Mode">
        <button id="dict-submode-script" class="submode-btn" type="button" role="tab" data-dict-mode="script" aria-selected="true">
          Script &amp; Auto-TTS
        </button>
        <button id="dict-submode-youtube" class="submode-btn" type="button" role="tab" data-dict-mode="youtube" aria-selected="false">
          YouTube Video
        </button>
      </div>
      <button id="dict-mobile-sidebar-toggle" class="btn btn-secondary btn-sm dict-mobile-sidebar-btn" type="button" aria-expanded="false">
        Sentences (0/0)
      </button>
    </div>

    <div class="dictation-layout">
      <div class="dictation-main-col">
        <section id="dict-script-panel" class="dict-mode-panel">
          <div class="panel dict-setup-panel">
            <div class="panel-header">
              <div class="panel-title-group">
                <h2 class="panel-title">Script &amp; Auto-TTS Dictation</h2>
                <span id="dict-script-count-pill" class="dirty-badge">0 sentences</span>
              </div>
              <div class="dict-setup-header-actions">
                <select id="dict-library-select" class="library-select" aria-label="Choose practice passage"></select>
                <button id="dict-toggle-setup-btn" class="btn btn-ghost btn-sm" type="button" aria-expanded="true">
                  Hide Script Input
                </button>
              </div>
            </div>
            <div id="dict-setup-body" class="dict-setup-body">
              <label for="dict-script-input" class="sr-only">English passage for dictation</label>
              <textarea id="dict-script-input" class="passage-textarea" rows="3" placeholder="Paste any English script or article here..."></textarea>
              <div class="passage-actions">
                <button id="dict-load-script-btn" class="btn btn-primary btn-sm" type="button">
                  Load &amp; Split Sentences
                </button>
                <span class="panel-hint">Uses your browser's native English voice with adjustable speed in Settings.</span>
              </div>
            </div>
          </div>

          <div class="panel dict-stage-panel">
            <div id="dict-script-exercises" class="dict-exercise-bar" role="group" aria-label="Dictation exercise type"></div>
            <div id="dict-script-cloze-opts" class="dict-cloze-opts" hidden></div>

            <div id="dict-script-stage" class="dict-stage"></div>
          </div>
        </section>

        <section id="dict-youtube-panel" class="dict-mode-panel" hidden>
          <div class="panel dict-setup-panel">
            <div class="panel-header">
              <div class="panel-title-group">
                <h2 class="panel-title">YouTube Video Dictation</h2>
                <span id="dict-yt-count-pill" class="dirty-badge">0 segments</span>
              </div>
              <div class="dict-setup-header-actions">
                <select id="dict-yt-preset-select" class="library-select" aria-label="Load sample YouTube lesson"></select>
                <button id="dict-yt-toggle-loader-btn" class="btn btn-ghost btn-sm" type="button" aria-expanded="true">
                  Hide Video Loader
                </button>
              </div>
            </div>

            <div id="dict-yt-loader-body" class="dict-setup-body">
              <div class="yt-url-row">
                <label for="dict-yt-url" class="sr-only">YouTube Video URL or ID</label>
                <input id="dict-yt-url" type="url" class="setting-control yt-url-input" placeholder="Paste YouTube URL or 11-char video ID (e.g. https://www.youtube.com/watch?v=...)">
                <button id="dict-yt-fetch-btn" class="btn btn-secondary btn-sm" type="button">
                  Auto-Fetch Subtitles
                </button>
              </div>
              <div class="yt-transcript-tools">
                <span class="yt-transcript-tip">
                  Tip: On YouTube click <strong>...more</strong> &rarr; <strong>Show transcript</strong> &rarr; copy &amp; paste lines with timestamps here, or upload <code>.srt</code> / <code>.vtt</code>.
                </span>
                <label class="btn btn-ghost btn-sm yt-file-label">
                  Upload .srt/.vtt
                  <input id="dict-yt-file-input" type="file" accept=".srt,.vtt,.txt" hidden>
                </label>
              </div>
              <label for="dict-yt-transcript-input" class="sr-only">Timestamped transcript, SRT, or VTT</label>
              <textarea id="dict-yt-transcript-input" class="passage-textarea yt-transcript-textarea" rows="4" placeholder="0:13 A few years ago, I felt like I was stuck in a rut..."></textarea>
              <div class="passage-actions">
                <button id="dict-yt-load-btn" class="btn btn-primary btn-sm" type="button">
                  Load Video &amp; Split Sentences
                </button>
                <span id="dict-yt-loader-msg" class="panel-hint"></span>
              </div>
            </div>
          </div>

          <div class="panel dict-video-card">
            <div class="yt-player-frame">
              <div id="dict-yt-player-host" class="yt-player-host"></div>
              <div id="dict-yt-player-empty" class="yt-player-empty">
                Choose a Sample Preset above or paste a YouTube URL &amp; transcript to begin.
              </div>
            </div>
            <div id="dict-yt-player-error" class="yt-inline-error" role="alert" hidden></div>

            <div class="yt-segment-controls">
              <button id="dict-yt-play-btn" class="btn btn-primary btn-sm" type="button" disabled>
                Play Clip (Ctrl+Space)
              </button>
              <button id="dict-yt-slow-btn" class="btn btn-secondary btn-sm" type="button" disabled>
                Slow 0.75x
              </button>
              <button id="dict-yt-loop-btn" class="btn btn-ghost btn-sm" type="button" aria-pressed="false" disabled>
                Loop: Off
              </button>
              <button id="dict-yt-autoplay-btn" class="btn btn-chip is-active btn-sm" type="button" aria-pressed="true">
                <span class="chip-dot" aria-hidden="true"></span>
                <span>Auto-Play: On</span>
              </button>
              <div class="yt-nudge-group">
                <button id="dict-yt-nudge-start-btn" class="btn btn-ghost btn-sm" type="button" disabled title="Nudge clip start earlier by 0.5s">
                  -0.5s Start
                </button>
                <span id="dict-yt-time-badge" class="yt-time-badge">00:00.0 - 00:00.0</span>
                <button id="dict-yt-nudge-end-btn" class="btn btn-ghost btn-sm" type="button" disabled title="Nudge clip end later by 0.5s">
                  +0.5s End
                </button>
              </div>
            </div>
          </div>

          <div class="panel dict-stage-panel">
            <div id="dict-yt-exercises" class="dict-exercise-bar" role="group" aria-label="YouTube dictation exercise type"></div>
            <div id="dict-yt-cloze-opts" class="dict-cloze-opts" hidden></div>
            <div id="dict-yt-stage" class="dict-stage"></div>
          </div>
        </section>
      </div>

      <aside id="dict-sidebar" class="panel dict-sidebar" aria-label="Dictation Sentence Navigator">
        <div class="dict-sidebar-header">
          <div class="dict-sidebar-stats">
            <span id="dict-sidebar-completed" class="dict-stat-strong">Completed 0 / 0</span>
            <span id="dict-sidebar-avg" class="accuracy-badge badge-neutral">Avg --%</span>
          </div>
          <div class="dict-sidebar-filters" role="group" aria-label="Filter sentences">
            <button class="dict-filter-chip is-active" type="button" data-filter="all">All</button>
            <button class="dict-filter-chip" type="button" data-filter="unfinished">Unfinished</button>
            <button class="dict-filter-chip" type="button" data-filter="review">Needs Review (&lt;85%)</button>
          </div>
        </div>
        <div id="dict-sentence-list" class="dict-sentence-list"></div>
      </aside>
    </div>
  `;

  const els = {
    submodeScriptBtn: document.getElementById("dict-submode-script"),
    submodeYtBtn: document.getElementById("dict-submode-youtube"),
    mobileSidebarToggle: document.getElementById("dict-mobile-sidebar-toggle"),
    sidebar: document.getElementById("dict-sidebar"),
    sidebarCompleted: document.getElementById("dict-sidebar-completed"),
    sidebarAvg: document.getElementById("dict-sidebar-avg"),
    sentenceList: document.getElementById("dict-sentence-list"),
    scriptPanel: document.getElementById("dict-script-panel"),
    ytPanel: document.getElementById("dict-youtube-panel"),
    scriptCountPill: document.getElementById("dict-script-count-pill"),
    librarySelect: document.getElementById("dict-library-select"),
    toggleSetupBtn: document.getElementById("dict-toggle-setup-btn"),
    setupBody: document.getElementById("dict-setup-body"),
    scriptInput: document.getElementById("dict-script-input"),
    loadScriptBtn: document.getElementById("dict-load-script-btn"),
    scriptExercisesBar: document.getElementById("dict-script-exercises"),
    scriptClozeOpts: document.getElementById("dict-script-cloze-opts"),
    scriptStage: document.getElementById("dict-script-stage"),
    ytCountPill: document.getElementById("dict-yt-count-pill"),
    ytPresetSelect: document.getElementById("dict-yt-preset-select"),
    ytToggleLoaderBtn: document.getElementById("dict-yt-toggle-loader-btn"),
    ytLoaderBody: document.getElementById("dict-yt-loader-body"),
    ytUrl: document.getElementById("dict-yt-url"),
    ytFetchBtn: document.getElementById("dict-yt-fetch-btn"),
    ytFileInput: document.getElementById("dict-yt-file-input"),
    ytTranscriptInput: document.getElementById("dict-yt-transcript-input"),
    ytLoadBtn: document.getElementById("dict-yt-load-btn"),
    ytLoaderMsg: document.getElementById("dict-yt-loader-msg"),
    ytPlayerHost: document.getElementById("dict-yt-player-host"),
    ytPlayerEmpty: document.getElementById("dict-yt-player-empty"),
    ytPlayerError: document.getElementById("dict-yt-player-error"),
    ytPlayBtn: document.getElementById("dict-yt-play-btn"),
    ytSlowBtn: document.getElementById("dict-yt-slow-btn"),
    ytLoopBtn: document.getElementById("dict-yt-loop-btn"),
    ytAutoplayBtn: document.getElementById("dict-yt-autoplay-btn"),
    ytNudgeStartBtn: document.getElementById("dict-yt-nudge-start-btn"),
    ytTimeBadge: document.getElementById("dict-yt-time-badge"),
    ytNudgeEndBtn: document.getElementById("dict-yt-nudge-end-btn"),
    ytExercisesBar: document.getElementById("dict-yt-exercises"),
    ytClozeOpts: document.getElementById("dict-yt-cloze-opts"),
    ytStage: document.getElementById("dict-yt-stage")
  };

  let isVisible = false;
  let mobileSidebarOpen = false;
  let sidebarFilter = "all";
  let saveScriptTimer = 0;
  let saveYtTimer = 0;

  let subMode = safeStorageGet(DICT_SUBMODE_KEY) === "youtube" ? "youtube" : "script";

  const scriptState = {
    scriptText: PRACTICE_LIBRARY[0].text,
    exerciseType: "sentence",
    clozeRatio: 0.5,
    clozeFocus: "balanced",
    seedOffset: 0,
    autoPlay: false,
    setupExpanded: true,
    currentIdx: 0,
    sentences: [],
    activeExercise: null,
    clozeAnswers: {},
    scrambleSelectedIds: [],
    spotEdits: {},
    spotEditingWordIdx: -1
  };

  const ytState = {
    videoId: "",
    videoUrl: "",
    rawTranscript: "",
    exerciseType: "sentence",
    clozeRatio: 0.5,
    clozeFocus: "balanced",
    seedOffset: 0,
    loopClip: false,
    autoPlay: true,
    loaderExpanded: true,
    currentIdx: 0,
    sentences: [],
    activeExercise: null,
    clozeAnswers: {},
    scrambleSelectedIds: [],
    spotEdits: {},
    spotEditingWordIdx: -1
  };

  const ytPlayer = new YouTubeSegmentPlayer({
    hostEl: els.ytPlayerHost,
    ownerId: "dict-youtube",
    mediaArbitrator: ctx.mediaArbitrator,
    onError: ({ message }) => {
      showYtPlayerError(message);
    }
  });

  function showYtPlayerError(msg) {
    if (!msg) {
      els.ytPlayerError.hidden = true;
      els.ytPlayerError.textContent = "";
      return;
    }
    els.ytPlayerError.textContent = msg;
    els.ytPlayerError.hidden = false;
  }

  function getActiveModeState() {
    return subMode === "youtube" ? ytState : scriptState;
  }

  function scheduleSaveScript() {
    clearTimeout(saveScriptTimer);
    saveScriptTimer = setTimeout(() => {
      const payload = {
        scriptText: scriptState.scriptText,
        exerciseType: scriptState.exerciseType,
        clozeRatio: scriptState.clozeRatio,
        clozeFocus: scriptState.clozeFocus,
        autoPlay: scriptState.autoPlay,
        currentIdx: scriptState.currentIdx,
        sentences: scriptState.sentences.map((s) => ({
          text: s.text,
          attempts: s.attempts,
          bestScore: s.bestScore,
          lastScore: s.lastScore,
          status: s.status,
          lastInput: s.lastInput,
          lastResults: s.lastResults,
          revealed: Boolean(s.revealed),
          lastClozeAnswers: s.lastClozeAnswers || null,
          lastScrambleIds: s.lastScrambleIds || null,
          lastSpotEdits: s.lastSpotEdits || null
        }))
      };
      safeStorageSet(DICT_SCRIPT_KEY, JSON.stringify(payload));
    }, 250);
  }

  function scheduleSaveYt() {
    clearTimeout(saveYtTimer);
    saveYtTimer = setTimeout(() => {
      const payload = {
        videoId: ytState.videoId,
        videoUrl: ytState.videoUrl,
        rawTranscript: ytState.rawTranscript,
        exerciseType: ytState.exerciseType,
        clozeRatio: ytState.clozeRatio,
        clozeFocus: ytState.clozeFocus,
        loopClip: ytState.loopClip,
        autoPlay: ytState.autoPlay,
        currentIdx: ytState.currentIdx,
        sentences: ytState.sentences.map((s) => ({
          startSec: s.startSec,
          endSec: s.endSec,
          playStartSec: s.playStartSec,
          playEndSec: s.playEndSec,
          text: s.text,
          attempts: s.attempts,
          bestScore: s.bestScore,
          lastScore: s.lastScore,
          status: s.status,
          lastInput: s.lastInput,
          lastResults: s.lastResults,
          revealed: Boolean(s.revealed),
          lastClozeAnswers: s.lastClozeAnswers || null,
          lastScrambleIds: s.lastScrambleIds || null
        }))
      };
      safeStorageSet(DICT_YT_KEY, JSON.stringify(payload));
    }, 250);
  }

  function scheduleSaveActive() {
    if (subMode === "youtube") {
      scheduleSaveYt();
    } else {
      scheduleSaveScript();
    }
  }

  function createScriptSentenceModels(text, savedSentences = null) {
    const parsed = parsePassage(text, ctx.ipaDict);
    return parsed.map((p, idx) => {
      const saved =
        Array.isArray(savedSentences) &&
        savedSentences[idx] &&
        savedSentences[idx].text === p.text
          ? savedSentences[idx]
          : null;
      return {
        sentenceIdx: idx,
        text: p.text,
        words: p.words.map((w, wIdx) => ({ ...w, sentenceIdx: idx, wordIdx: wIdx })),
        attempts: saved ? Number(saved.attempts) || 0 : 0,
        bestScore: saved && typeof saved.bestScore === "number" ? saved.bestScore : null,
        lastScore: saved && typeof saved.lastScore === "number" ? saved.lastScore : null,
        status: saved?.status || "neutral",
        lastInput: typeof saved?.lastInput === "string" ? saved.lastInput : "",
        lastResults: saved?.lastResults || null,
        revealed: Boolean(saved?.revealed),
        lastClozeAnswers: saved?.lastClozeAnswers || null,
        lastScrambleIds: saved?.lastScrambleIds || null,
        lastSpotEdits: saved?.lastSpotEdits || null,
        _checkedSinceEdit: Boolean(saved?.lastResults)
      };
    });
  }

  function createYtSentenceModels(rawTranscript, savedSentences = null) {
    const parsed = parseYouTubeTranscript(rawTranscript, ctx.ipaDict);
    return parsed.map((seg, idx) => {
      const saved =
        Array.isArray(savedSentences) &&
        savedSentences[idx] &&
        savedSentences[idx].text === seg.text
          ? savedSentences[idx]
          : null;
      return {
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
        words: seg.words,
        attempts: saved ? Number(saved.attempts) || 0 : 0,
        bestScore: saved && typeof saved.bestScore === "number" ? saved.bestScore : null,
        lastScore: saved && typeof saved.lastScore === "number" ? saved.lastScore : null,
        status: saved?.status || "neutral",
        lastInput: typeof saved?.lastInput === "string" ? saved.lastInput : "",
        lastResults: saved?.lastResults || null,
        revealed: Boolean(saved?.revealed),
        lastClozeAnswers: saved?.lastClozeAnswers || null,
        lastScrambleIds: saved?.lastScrambleIds || null,
        _checkedSinceEdit: Boolean(saved?.lastResults)
      };
    });
  }

  function populateSelects() {
    els.librarySelect.innerHTML = "";
    const customOpt = document.createElement("option");
    customOpt.value = "__custom";
    customOpt.textContent = "Practice Library...";
    els.librarySelect.appendChild(customOpt);
    for (const item of PRACTICE_LIBRARY) {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = item.title;
      els.librarySelect.appendChild(opt);
    }

    els.ytPresetSelect.innerHTML = "";
    const presetPlaceholder = document.createElement("option");
    presetPlaceholder.value = "";
    presetPlaceholder.textContent = "Load Sample Lesson...";
    els.ytPresetSelect.appendChild(presetPlaceholder);
    for (const sample of YOUTUBE_SAMPLE_LESSONS) {
      const opt = document.createElement("option");
      opt.value = sample.id;
      opt.textContent = sample.title;
      els.ytPresetSelect.appendChild(opt);
    }
  }

  function syncLibrarySelectToScript() {
    const trimmed = scriptState.scriptText.trim();
    const match = PRACTICE_LIBRARY.find((item) => item.text.trim() === trimmed);
    els.librarySelect.value = match ? match.id : "__custom";
  }

  function syncYtPresetSelect() {
    const trimmed = ytState.rawTranscript.trim();
    const match = YOUTUBE_SAMPLE_LESSONS.find(
      (s) => extractYouTubeVideoId(s.url) === ytState.videoId && s.transcript.trim() === trimmed
    );
    els.ytPresetSelect.value = match ? match.id : "";
  }

  function syncProxyButtonState() {
    const hasProxy = Boolean(ctx.settings.captionProxyUrl && ctx.settings.captionProxyUrl.trim());
    els.ytFetchBtn.disabled = !hasProxy;
    els.ytFetchBtn.title = hasProxy
      ? "Fetch YouTube subtitles via configured Caption Proxy URL"
      : "Configure YouTube Caption Proxy URL in Studio Settings to enable 1-click subtitle fetching";
  }

  function buildActiveExerciseForMode(modeState) {
    const sentence = modeState.sentences[modeState.currentIdx];
    if (!sentence) {
      modeState.activeExercise = null;
      return;
    }

    const type = modeState.exerciseType;
    if (type === "cloze") {
      modeState.activeExercise = generateClozeExercise(sentence, {
        ratio: modeState.clozeRatio,
        focus: modeState.clozeFocus,
        seedOffset: modeState.seedOffset
      });
      modeState.clozeAnswers = sentence.lastClozeAnswers ? { ...sentence.lastClozeAnswers } : {};
    } else if (type === "first-letter") {
      modeState.activeExercise = generateFirstLetterExercise(sentence);
    } else if (type === "scramble") {
      modeState.activeExercise = generateScrambleExercise(sentence, ctx.ipaDict, {
        seedOffset: modeState.seedOffset
      });
      const validIds = new Set(modeState.activeExercise.chips.map((c) => c.chipId));
      modeState.scrambleSelectedIds = Array.isArray(sentence.lastScrambleIds)
        ? sentence.lastScrambleIds.filter((id) => validIds.has(id))
        : [];
    } else if (type === "spot-mistake") {
      modeState.activeExercise = generateSpotMistakeExercise(sentence, ctx.ipaDict, {
        seedOffset: modeState.seedOffset
      });
      modeState.spotEdits = sentence.lastSpotEdits ? { ...sentence.lastSpotEdits } : {};
      modeState.spotEditingWordIdx = -1;
    } else {
      modeState.activeExercise = { mode: "sentence", sentenceIdx: sentence.sentenceIdx };
    }
  }

  function syncSubModeUI() {
    const isYt = subMode === "youtube";
    els.submodeScriptBtn.classList.toggle("is-active", !isYt);
    els.submodeScriptBtn.setAttribute("aria-selected", String(!isYt));
    els.submodeYtBtn.classList.toggle("is-active", isYt);
    els.submodeYtBtn.setAttribute("aria-selected", String(isYt));

    els.scriptPanel.hidden = isYt;
    els.ytPanel.hidden = !isYt;
  }

  function renderExerciseBars() {
    const renderBar = (barEl, clozeEl, list, modeState) => {
      barEl.innerHTML = "";
      for (const item of list) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `dict-ex-btn${modeState.exerciseType === item.id ? " is-active" : ""}`;
        btn.dataset.exType = item.id;
        btn.textContent = item.label;
        barEl.appendChild(btn);
      }

      if (modeState.exerciseType === "cloze") {
        clozeEl.hidden = false;
        clozeEl.innerHTML = `
          <span class="dict-cloze-label">Blanks:</span>
          <div class="dict-ratio-group">
            ${[0.25, 0.5, 0.75]
              .map(
                (r) =>
                  `<button type="button" class="btn btn-sm ${
                    modeState.clozeRatio === r ? "btn-primary" : "btn-ghost"
                  }" data-cloze-ratio="${r}">${Math.round(r * 100)}%</button>`
              )
              .join("")}
          </div>
          <label class="dict-cloze-focus-wrap">
            <span>Focus:</span>
            <select class="library-select dict-cloze-focus-select" aria-label="Cloze blank focus">
              <option value="balanced"${modeState.clozeFocus === "balanced" ? " selected" : ""}>Balanced</option>
              <option value="content"${modeState.clozeFocus === "content" ? " selected" : ""}>Content Words</option>
              <option value="endings"${modeState.clozeFocus === "endings" ? " selected" : ""}>Endings &amp; Numbers</option>
            </select>
          </label>
          <button type="button" class="btn btn-secondary btn-sm" data-action="reroll-cloze">Re-roll Blanks</button>
        `;
      } else {
        clozeEl.hidden = true;
        clozeEl.innerHTML = "";
      }
    };

    renderBar(els.scriptExercisesBar, els.scriptClozeOpts, SCRIPT_EXERCISES, scriptState);
    renderBar(els.ytExercisesBar, els.ytClozeOpts, YT_EXERCISES, ytState);
  }

  function renderWordDiffHtml(sentence, result) {
    if (!result) return "";

    if (result.mode === "spot-mistake" && Array.isArray(result.itemResults)) {
      const chips = result.itemResults
        .filter((r) => r.outcome !== "untouched-ok")
        .map((r) => {
          if (r.outcome === "fixed") {
            return `<button type="button" class="dict-diff-pill diff-correct" data-speak-word="${escapeHtml(r.target)}">
              <span class="diff-word">${escapeHtml(r.target)}</span>
              <span class="diff-tag">Fixed ✓</span>
            </button>`;
          }
          if (r.outcome === "false-positive") {
            return `<button type="button" class="dict-diff-pill diff-minor" data-speak-word="${escapeHtml(r.target)}">
              <span class="diff-word">${escapeHtml(r.displayed)}</span>
              <span class="diff-tag">Originally correct!</span>
              <span class="diff-ipa">${escapeHtml(r.targetIpa || "")}</span>
            </button>`;
          }
          if (r.outcome === "missed") {
            return `<button type="button" class="dict-diff-pill diff-major" data-speak-word="${escapeHtml(r.target)}">
              <span class="diff-word">${escapeHtml(r.displayed)} &rarr; ${escapeHtml(r.target)}</span>
              <span class="diff-tag">Missed Error</span>
              <span class="diff-ipa">${escapeHtml(r.targetIpa || "")}</span>
            </button>`;
          }
          return `<button type="button" class="dict-diff-pill diff-${r.status}" data-speak-word="${escapeHtml(r.target)}">
            <span class="diff-word">${escapeHtml(r.userEdit || "?")} &rarr; ${escapeHtml(r.target)}</span>
            <span class="diff-tag">Close Fix</span>
            <span class="diff-ipa">${escapeHtml(r.targetIpa || "")}</span>
          </button>`;
        })
        .join("");

      return `
        <div class="dict-diff-panel">
          <div class="dict-diff-head">
            <span class="accuracy-badge badge-${classifyScore(result.accuracy ?? 0)}">${result.accuracy ?? 0}%</span>
            <span class="dict-diff-summary">
              ${result.corruptedCount} injected mistake${result.corruptedCount === 1 ? "" : "s"} · ${result.falsePositiveCount} false alarm${result.falsePositiveCount === 1 ? "" : "s"}
            </span>
            <span class="dict-diff-tip">Click any word to hear pronunciation</span>
          </div>
          <div class="dict-diff-tokens">${chips || '<span class="dict-perfect-note">All mistakes caught cleanly!</span>'}</div>
        </div>
      `;
    }

    const pills = (result.wordResults || [])
      .map((w) => {
        if (w.status === "correct") {
          return `<button type="button" class="dict-diff-pill diff-correct" data-speak-word="${escapeHtml(w.target)}">
            <span class="diff-word">${escapeHtml(w.raw || w.target)}</span>
          </button>`;
        }
        let tagLabel = "Wrong";
        if (w.errorType === "homophone") tagLabel = "Homophone";
        else if (w.errorType === "typo") tagLabel = "Typo";
        else if (w.errorType === "missing") tagLabel = "Missing";
        const typedLabel = w.typed ? `${escapeHtml(w.typed)} → ` : "";
        return `<button type="button" class="dict-diff-pill diff-${w.status}" data-speak-word="${escapeHtml(w.target)}">
          <span class="diff-word">${typedLabel}<strong>${escapeHtml(w.target)}</strong></span>
          <span class="diff-tag">${tagLabel}</span>
          <span class="diff-ipa">${escapeHtml(w.ipa || "")}</span>
        </button>`;
      })
      .join("");

    const extrasHtml =
      Array.isArray(result.extraWords) && result.extraWords.length > 0
        ? `<div class="dict-extra-row">Extra words typed: ${result.extraWords
            .map((ew) => `<span class="dict-extra-chip">${escapeHtml(ew)}</span>`)
            .join(" ")}</div>`
        : "";

    const trapsHtml =
      Array.isArray(result.trapsPicked) && result.trapsPicked.length > 0
        ? `<div class="dict-trap-list">${result.trapsPicked
            .map(
              (tr) =>
                `<div class="dict-trap-warning">Phonetic Trap! Selected <strong>${escapeHtml(
                  tr.trapWord
                )}</strong> <code>${escapeHtml(tr.trapIpa || "")}</code> instead of <strong>${escapeHtml(
                  tr.targetWord
                )}</strong> <code>${escapeHtml(tr.targetIpa || "")}</code></div>`
            )
            .join("")}</div>`
        : "";

    const acc = result.accuracy ?? 0;
    return `
      <div class="dict-diff-panel">
        <div class="dict-diff-head">
          <span class="accuracy-badge badge-${classifyScore(acc)}">${acc}%</span>
          <span class="dict-diff-summary">
            ${acc >= 85 ? "Great ear!" : acc >= 50 ? "Almost there — edit and re-check!" : "Listen again slowly and refine."}
          </span>
          <span class="dict-diff-tip">Click any word to listen</span>
        </div>
        <div class="dict-diff-tokens">${pills}</div>
        ${extrasHtml}
        ${trapsHtml}
      </div>
    `;
  }

  function buildScrambleParts(modeState, sentence) {
    const ex = modeState.activeExercise;
    const chipMap = new Map(ex.chips.map((c) => [c.chipId, c]));
    const usedSet = new Set(modeState.scrambleSelectedIds);
    const fbList =
      sentence.lastResults?.mode === "scramble" ? sentence.lastResults.chipFeedback || [] : [];

    const assembledHtml =
      modeState.scrambleSelectedIds.length === 0
        ? `<span class="dict-scramble-placeholder">Click words from the bank below to build the sentence...</span>`
        : modeState.scrambleSelectedIds
            .map((chipId, idx) => {
              const chip = chipMap.get(chipId);
              if (!chip) return "";
              const fb = fbList[idx];
              const cls = fb
                ? fb.isTrap
                  ? " is-trap"
                  : ` is-${fb.status}`
                : "";
              return `<button type="button" class="dict-word-chip is-selected${cls}" data-remove-chip-idx="${idx}">${escapeHtml(
                chip.label
              )}</button>`;
            })
            .join("");

    const bankHtml = ex.chips
      .map((chip) => {
        const used = usedSet.has(chip.chipId);
        return `<button type="button" class="dict-word-chip${
          used ? " is-used" : ""
        }" data-pick-chip-id="${escapeHtml(chip.chipId)}" ${used ? "disabled" : ""}>${escapeHtml(
          chip.label
        )}</button>`;
      })
      .join("");

    return {
      countText: `Assembled Sentence (${modeState.scrambleSelectedIds.length} / ${ex.targetCount} words)`,
      isEmpty: modeState.scrambleSelectedIds.length === 0,
      assembledHtml,
      bankHtml,
      usedSet
    };
  }

  function updateScrambleStageDom(isYtMode, focusPlan = null) {
    const modeState = isYtMode ? ytState : scriptState;
    const sentence = modeState.sentences[modeState.currentIdx];
    const ex = modeState.activeExercise;
    const stageEl = isYtMode ? els.ytStage : els.scriptStage;
    const scrambleRoot = stageEl.querySelector(".dict-scramble-stage");
    if (!sentence || !ex || ex.mode !== "scramble" || !scrambleRoot) {
      renderStageForMode(isYtMode);
      return;
    }

    const parts = buildScrambleParts(modeState, sentence);
    const countEl = scrambleRoot.querySelector(".dict-scramble-tray-count");
    if (countEl) {
      countEl.textContent = parts.countText;
    }

    const undoBtn = scrambleRoot.querySelector('[data-action="scramble-undo"]');
    if (undoBtn) undoBtn.disabled = parts.isEmpty;

    const clearBtn = scrambleRoot.querySelector('[data-action="scramble-clear"]');
    if (clearBtn) clearBtn.disabled = parts.isEmpty;

    const trayEl = scrambleRoot.querySelector(".dict-scramble-tray");
    if (trayEl) {
      trayEl.innerHTML = parts.assembledHtml;
    }

    const bankBtns = [...scrambleRoot.querySelectorAll("[data-pick-chip-id]")];
    for (const btn of bankBtns) {
      const used = parts.usedSet.has(btn.dataset.pickChipId);
      btn.classList.toggle("is-used", used);
      btn.disabled = used;
    }

    if (!focusPlan) return;
    let nextFocus = null;
    if (focusPlan.type === "bank") {
      const from = Math.max(0, Number(focusPlan.fromIndex) || 0);
      for (let i = from + 1; i < bankBtns.length; i++) {
        if (!bankBtns[i].disabled) {
          nextFocus = bankBtns[i];
          break;
        }
      }
      if (!nextFocus) {
        for (let i = Math.min(from - 1, bankBtns.length - 1); i >= 0; i--) {
          if (!bankBtns[i].disabled) {
            nextFocus = bankBtns[i];
            break;
          }
        }
      }
      if (!nextFocus) {
        nextFocus =
          stageEl.querySelector('[data-action="check-answer"]') ||
          undoBtn;
      }
    } else if (focusPlan.type === "tray") {
      const trayBtns = [...scrambleRoot.querySelectorAll("[data-remove-chip-idx]")];
      if (trayBtns.length > 0) {
        const targetIdx = Math.min(Math.max(0, Number(focusPlan.index) || 0), trayBtns.length - 1);
        nextFocus = trayBtns[targetIdx];
      } else {
        nextFocus = bankBtns.find((b) => !b.disabled) || null;
      }
    } else if (focusPlan.type === "undo") {
      if (undoBtn && !undoBtn.disabled) {
        nextFocus = undoBtn;
      } else {
        nextFocus = bankBtns.find((b) => !b.disabled) || null;
      }
    } else if (focusPlan.type === "clear") {
      nextFocus = bankBtns.find((b) => !b.disabled) || null;
    }

    if (nextFocus && typeof nextFocus.focus === "function") {
      nextFocus.focus();
    }
  }

  function renderInteractiveBodyHtml(modeState, sentence, isYtMode) {
    const type = modeState.exerciseType;
    const ex = modeState.activeExercise;
    const inputId = isYtMode ? "dict-yt-input" : "dict-script-answer-input";

    if (type === "cloze" && ex && ex.mode === "cloze") {
      const resultMap = new Map(
        (sentence.lastResults?.mode === "cloze" ? sentence.lastResults.wordResults : []).map((r) => [
          r.wordIdx,
          r
        ])
      );
      const inlineTokens = ex.items
        .map((item) => {
          if (item.isPunctuation) {
            return `<span class="dict-cloze-punct">${escapeHtml(item.raw)}</span>`;
          }
          if (!item.isBlank) {
            return `<span class="dict-cloze-word">${escapeHtml(item.raw)}</span>`;
          }
          const val = modeState.clozeAnswers[item.wordIdx] || "";
          const chWidth = Math.max(4, Math.min(18, (item.coreRaw || item.clean).length + 2));
          const res = resultMap.get(item.wordIdx);
          const statusCls = res ? ` is-${res.status}` : "";
          return `<span class="dict-cloze-slot">${escapeHtml(
            item.leadingPunct
          )}<input type="text" class="dict-cloze-input${statusCls}" data-cloze-word-idx="${
            item.wordIdx
          }" value="${escapeHtml(
            val
          )}" style="width: ${chWidth}ch" autocomplete="off" spellcheck="false" aria-label="Missing word">${escapeHtml(
            item.trailingPunct
          )}</span>`;
        })
        .join(" ");

      return `<div class="dict-cloze-stage">${inlineTokens}</div>`;
    }

    if (type === "first-letter" && ex && ex.mode === "first-letter") {
      const typedWordsCount = sentence.lastInput.trim()
        ? sentence.lastInput.trim().split(/\s+/).filter(Boolean).length
        : 0;
      return `
        <div class="dict-first-letter-box">
          <div class="dict-hint-label">First-Letter Scaffold (${ex.wordCount} words)</div>
          <div class="dict-hint-text">${escapeHtml(ex.maskedText)}</div>
        </div>
        <div class="dict-input-wrap">
          <label for="${inputId}" class="sr-only">Type the full sentence using the first-letter hints</label>
          <textarea id="${inputId}" class="dict-answer-textarea" rows="3" placeholder="Type what you hear using the hints above...">${escapeHtml(
        sentence.lastInput
      )}</textarea>
          <div class="dict-input-meta">
            <span class="dict-word-count-live">Words typed: ${typedWordsCount} / ${ex.wordCount}</span>
          </div>
        </div>
      `;
    }

    if (type === "scramble" && ex && ex.mode === "scramble") {
      const parts = buildScrambleParts(modeState, sentence);

      return `
        <div class="dict-scramble-stage">
          <div class="dict-scramble-tray-head">
            <span class="dict-scramble-tray-count">${parts.countText}</span>
            <div class="dict-scramble-tools">
              <button type="button" class="btn btn-ghost btn-sm" data-action="scramble-undo" ${
                parts.isEmpty ? "disabled" : ""
              }>Undo</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="scramble-clear" ${
                parts.isEmpty ? "disabled" : ""
              }>Clear</button>
            </div>
          </div>
          <div class="dict-scramble-tray">${parts.assembledHtml}</div>
          <div class="dict-scramble-bank-label">Word Bank (watch out for phonetic traps):</div>
          <div class="dict-scramble-bank">${parts.bankHtml}</div>
        </div>
      `;
    }

    if (type === "spot-mistake" && ex && ex.mode === "spot-mistake") {
      const resMap = new Map(
        (sentence.lastResults?.mode === "spot-mistake" ? sentence.lastResults.itemResults : []).map(
          (r) => [r.wordIdx, r]
        )
      );

      const wordsHtml = ex.items
        .map((item) => {
          if (item.isPunctuation) {
            return `<span class="dict-spot-punct">${escapeHtml(item.displayedWord)}</span>`;
          }
          const editVal = modeState.spotEdits[item.wordIdx];
          const isEditing = modeState.spotEditingWordIdx === item.wordIdx;
          const res = resMap.get(item.wordIdx);
          let cls = "";
          if (res && res.outcome !== "untouched-ok") {
            cls = ` is-${res.status}`;
          } else if (editVal) {
            cls = " is-edited";
          }
          if (isEditing) cls += " is-active-edit";

          const label = editVal
            ? `${escapeHtml(item.displayedWord)} → <strong>${escapeHtml(editVal)}</strong>`
            : escapeHtml(item.displayedWord);

          return `<button type="button" class="dict-spot-word${cls}" data-spot-word-idx="${item.wordIdx}">${label}</button>`;
        })
        .join(" ");

      let editorHtml = "";
      if (modeState.spotEditingWordIdx >= 0) {
        const targetItem = ex.items.find((it) => it.wordIdx === modeState.spotEditingWordIdx);
        if (targetItem) {
          const curVal = modeState.spotEdits[targetItem.wordIdx] || targetItem.displayedCore;
          editorHtml = `
            <div class="dict-spot-popover">
              <span class="dict-spot-pop-label">Fix "<strong>${escapeHtml(
                targetItem.displayedCore
              )}</strong>":</span>
              <input type="text" class="setting-control dict-spot-edit-input" value="${escapeHtml(
                curVal
              )}" autocomplete="off" spellcheck="false" aria-label="Corrected word">
              <button type="button" class="btn btn-primary btn-sm" data-action="spot-apply">Apply</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="spot-revert">Revert</button>
            </div>
          `;
        }
      }

      return `
        <div class="dict-spot-stage">
          <div class="dict-spot-hint">Click any word that sounds wrong compared to the audio and type the fix (${ex.errorCount} mistake${ex.errorCount === 1 ? "" : "s"} hidden).</div>
          <div class="dict-spot-words">${wordsHtml}</div>
          ${editorHtml}
        </div>
      `;
    }

    const totalTargetWords = sentence.words.filter((w) => !w.isPunctuation && w.clean).length;
    const typedWordsCount = sentence.lastInput.trim()
      ? sentence.lastInput.trim().split(/\s+/).filter(Boolean).length
      : 0;

    return `
      <div class="dict-input-wrap">
        <label for="${inputId}" class="sr-only">Type what you hear</label>
        <textarea id="${inputId}" class="dict-answer-textarea" rows="3" placeholder="Listen and type what you hear...">${escapeHtml(
      sentence.lastInput
    )}</textarea>
        <div class="dict-input-meta">
          <span class="dict-word-count-live">Words typed: ${typedWordsCount} / ${totalTargetWords}</span>
          <span class="dict-shortcut-inline"><kbd>Ctrl</kbd>+<kbd>Space</kbd> Play &middot; <kbd>Ctrl</kbd>+<kbd>Enter</kbd> Check / Next</span>
        </div>
      </div>
    `;
  }

  function renderStageForMode(isYtMode) {
    const modeState = isYtMode ? ytState : scriptState;
    const stageEl = isYtMode ? els.ytStage : els.scriptStage;
    const total = modeState.sentences.length;

    if (total === 0) {
      stageEl.innerHTML = `
        <div class="empty-state">
          ${
            isYtMode
              ? "No timestamped segments loaded yet. Pick a Sample Preset or paste a YouTube transcript above."
              : "No passage loaded. Paste text above and click Load & Split Sentences."
          }
        </div>
      `;
      return;
    }

    const idx = Math.max(0, Math.min(total - 1, modeState.currentIdx));
    modeState.currentIdx = idx;
    const sentence = modeState.sentences[idx];
    if (!modeState.activeExercise || modeState.activeExercise.sentenceIdx !== idx || modeState.activeExercise.mode !== modeState.exerciseType) {
      buildActiveExerciseForMode(modeState);
    }

    const bestBadgeCls =
      sentence.bestScore === null ? "badge-neutral" : `badge-${classifyScore(sentence.bestScore)}`;
    const bestText = sentence.bestScore === null ? "Best: --%" : `Best: ${sentence.bestScore}%`;

    const audioStripHtml = isYtMode
      ? ""
      : `
        <div class="dict-audio-strip">
          <button type="button" class="btn btn-primary btn-sm" data-action="play-normal">
            Play (Ctrl+Space)
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="play-slow">
            Slow 0.75x (Ctrl+Shift+Space)
          </button>
          <button type="button" class="btn btn-chip btn-sm${modeState.autoPlay ? " is-active" : ""}" data-action="toggle-autoplay" aria-pressed="${String(
          modeState.autoPlay
        )}">
            <span class="chip-dot" aria-hidden="true"></span>
            <span>Auto-Play on Next: ${modeState.autoPlay ? "On" : "Off"}</span>
          </button>
        </div>
      `;

    const revealHtml = sentence.revealed
      ? `
        <div class="dict-reveal-box">
          <span class="dict-reveal-label">${isYtMode ? "Transcript:" : "Reference Answer:"}</span>
          <div class="dict-reveal-words">
            ${sentence.words
              .map((w) =>
                w.isPunctuation
                  ? `<span class="dict-reveal-punct">${escapeHtml(w.raw)}</span>`
                  : `<button type="button" class="dict-reveal-word" data-speak-word="${escapeHtml(
                      w.clean
                    )}">${escapeHtml(w.raw)}</button>`
              )
              .join(" ")}
          </div>
        </div>
      `
      : "";

    const diffHtml = renderWordDiffHtml(sentence, sentence.lastResults);

    stageEl.innerHTML = `
      <div class="dict-stage-head">
        <div class="dict-stage-title-group">
          <span class="sentence-number">Sentence ${idx + 1} / ${total}</span>
          ${
            isYtMode
              ? `<span class="dict-time-pill">${formatSegmentTime(sentence.startSec)}</span>`
              : ""
          }
        </div>
        <div class="dict-stage-badges">
          <span class="dict-attempts-pill">Attempts: ${sentence.attempts}</span>
          <span class="accuracy-badge ${bestBadgeCls}">${bestText}</span>
        </div>
      </div>

      ${audioStripHtml}

      ${renderInteractiveBodyHtml(modeState, sentence, isYtMode)}

      <div class="dict-action-strip">
        <button type="button" class="btn btn-primary btn-sm" data-action="check-answer">
          Check Answer (Ctrl+Enter)
        </button>
        <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-reveal">
          ${sentence.revealed ? (isYtMode ? "Hide Transcript" : "Hide Answer") : isYtMode ? "Show Transcript" : "Show Answer"}
        </button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="retry-sentence">
          ${isYtMode ? "Retry Clip" : "Retry"}
        </button>
        <div class="dict-nav-btns">
          <button type="button" class="btn btn-secondary btn-sm" data-action="prev-sentence" ${
            idx <= 0 ? "disabled" : ""
          }>&larr; Prev</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="next-sentence" ${
            idx >= total - 1 ? "disabled" : ""
          }>Next Sentence &rarr;</button>
        </div>
      </div>

      ${revealHtml}
      ${diffHtml}
    `;
  }

  function syncYtControlsStrip() {
    const hasSentences = ytState.sentences.length > 0;
    const hasVideo = Boolean(ytState.videoId);
    const active = ytState.sentences[ytState.currentIdx] || null;

    els.ytCountPill.textContent = `${ytState.sentences.length} segment${
      ytState.sentences.length === 1 ? "" : "s"
    }`;
    els.ytPlayerEmpty.hidden = hasVideo;

    els.ytPlayBtn.disabled = !hasVideo || !active;
    els.ytSlowBtn.disabled = !hasVideo || !active;
    els.ytLoopBtn.disabled = !hasVideo || !active;
    els.ytNudgeStartBtn.disabled = !active;
    els.ytNudgeEndBtn.disabled = !active;

    els.ytLoopBtn.setAttribute("aria-pressed", String(ytState.loopClip));
    els.ytLoopBtn.classList.toggle("is-active", ytState.loopClip);
    els.ytLoopBtn.textContent = `Loop: ${ytState.loopClip ? "On" : "Off"}`;

    els.ytAutoplayBtn.setAttribute("aria-pressed", String(ytState.autoPlay));
    els.ytAutoplayBtn.classList.toggle("is-active", ytState.autoPlay);
    els.ytAutoplayBtn.querySelector("span:last-child").textContent = `Auto-Play: ${
      ytState.autoPlay ? "On" : "Off"
    }`;

    if (active) {
      els.ytTimeBadge.textContent = `${formatSegmentTime(active.playStartSec, true)} - ${formatSegmentTime(
        active.playEndSec,
        true
      )}`;
    } else {
      els.ytTimeBadge.textContent = "00:00.0 - 00:00.0";
    }
  }

  function renderSidebar() {
    const modeState = getActiveModeState();
    const isYt = subMode === "youtube";
    const list = modeState.sentences;
    const total = list.length;

    let completed = 0;
    let bestSum = 0;
    for (const s of list) {
      if (s.attempts > 0 && typeof s.bestScore === "number") {
        completed += 1;
        bestSum += s.bestScore;
      }
    }

    const avg = completed > 0 ? Math.round(bestSum / completed) : null;
    els.sidebarCompleted.textContent = `Completed ${completed} / ${total}`;
    els.mobileSidebarToggle.textContent = `Sentences (${completed}/${total})`;

    els.sidebarAvg.classList.remove("badge-neutral", "badge-correct", "badge-minor", "badge-major");
    if (avg === null) {
      els.sidebarAvg.textContent = "Avg --%";
      els.sidebarAvg.classList.add("badge-neutral");
    } else {
      els.sidebarAvg.textContent = `Avg ${avg}%`;
      els.sidebarAvg.classList.add(`badge-${classifyScore(avg)}`);
    }

    const filterBtns = els.sidebar.querySelectorAll("[data-filter]");
    for (const btn of filterBtns) {
      btn.classList.toggle("is-active", btn.dataset.filter === sidebarFilter);
    }

    const filtered = list.filter((s) => {
      if (sidebarFilter === "unfinished") return s.attempts === 0;
      if (sidebarFilter === "review") return s.attempts > 0 && (s.bestScore ?? 0) < 85;
      return true;
    });

    if (total === 0) {
      els.sentenceList.innerHTML = `<div class="dict-sidebar-empty">Load a passage or video transcript to see all sentences here.</div>`;
      return;
    }

    if (filtered.length === 0) {
      els.sentenceList.innerHTML = `<div class="dict-sidebar-empty">No sentences match this filter.</div>`;
      return;
    }

    els.sentenceList.innerHTML = filtered
      .map((s) => {
        const isCurrent = s.sentenceIdx === modeState.currentIdx;
        const unlocked = s.attempts > 0 || s.revealed;
        const preview = unlocked ? snippetText(s.text) : maskPreviewText(s.text);
        const triesLabel = `${s.attempts} ${s.attempts === 1 ? "try" : "tries"}`;
        let statusCls = "badge-neutral";
        let statusText = "New";
        if (s.attempts > 0 && typeof s.bestScore === "number") {
          statusCls = `badge-${classifyScore(s.bestScore)}`;
          statusText = s.bestScore >= 85 ? `${s.bestScore}% ✓` : `${s.bestScore}%`;
        }
        return `
          <button type="button" class="dict-sentence-row${isCurrent ? " is-active" : ""}" data-jump-idx="${
          s.sentenceIdx
        }">
            <div class="dict-row-top">
              <span class="dict-row-index">#${s.sentenceIdx + 1}</span>
              ${
                isYt
                  ? `<span class="dict-row-time">${formatSegmentTime(s.startSec)}</span>`
                  : ""
              }
              <span class="dict-row-tries">${triesLabel}</span>
              <span class="accuracy-badge ${statusCls} dict-row-score">${statusText}</span>
            </div>
            <div class="dict-row-preview${unlocked ? "" : " is-masked"}">${escapeHtml(preview)}</div>
          </button>
        `;
      })
      .join("");
  }

  function renderAll() {
    syncSubModeUI();
    els.scriptCountPill.textContent = `${scriptState.sentences.length} sentence${
      scriptState.sentences.length === 1 ? "" : "s"
    }`;
    renderExerciseBars();
    renderStageForMode(false);
    renderStageForMode(true);
    syncYtControlsStrip();
    syncProxyButtonState();
    renderSidebar();
  }

  async function playCurrentAudio(slow = false) {
    if (subMode === "script") {
      const s = scriptState.sentences[scriptState.currentIdx];
      if (!s) return;
      const rate = slow ? 0.75 : ctx.settings.ttsRate;
      await ctx.speech.speak(s.text, rate);
      return;
    }

    const s = ytState.sentences[ytState.currentIdx];
    if (!s || !ytState.videoId) return;
    showYtPlayerError("");
    try {
      await ytPlayer.ensureReady(ytState.videoId);
      ytPlayer.playSegment(s.playStartSec, s.playEndSec, {
        rate: slow ? 0.75 : 1.0,
        loop: ytState.loopClip
      });
    } catch (err) {
      if (err?.code !== "HIDDEN") {
        showYtPlayerError(err?.message || "Unable to play YouTube video clip.");
      }
    }
  }

  function focusActiveExerciseInput() {
    const stageEl = subMode === "youtube" ? els.ytStage : els.scriptStage;
    const textarea = stageEl.querySelector(".dict-answer-textarea");
    if (textarea) {
      textarea.focus();
      return;
    }
    const firstCloze = stageEl.querySelector(".dict-cloze-input");
    if (firstCloze) {
      firstCloze.focus();
    }
  }

  function jumpToSentence(nextIdx, { triggerAutoPlay = true, focusInput = false } = {}) {
    const modeState = getActiveModeState();
    if (nextIdx < 0 || nextIdx >= modeState.sentences.length) return;

    ctx.mediaArbitrator.stopAll();
    modeState.currentIdx = nextIdx;
    buildActiveExerciseForMode(modeState);
    renderStageForMode(subMode === "youtube");
    syncYtControlsStrip();
    renderSidebar();
    scheduleSaveActive();

    if (focusInput) {
      focusActiveExerciseInput();
    }

    if (triggerAutoPlay && modeState.autoPlay) {
      playCurrentAudio(false);
    }
  }

  function checkActiveAnswer() {
    const isYt = subMode === "youtube";
    const modeState = getActiveModeState();
    const sentence = modeState.sentences[modeState.currentIdx];
    if (!sentence) return;

    if (!modeState.activeExercise || modeState.activeExercise.sentenceIdx !== modeState.currentIdx) {
      buildActiveExerciseForMode(modeState);
    }

    let result;
    const type = modeState.exerciseType;
    const stageEl = isYt ? els.ytStage : els.scriptStage;
    const activeEl = document.activeElement;
    const prevClozeWordIdx =
      type === "cloze" &&
      activeEl &&
      stageEl.contains(activeEl) &&
      activeEl.classList.contains("dict-cloze-input")
        ? Number(activeEl.dataset.clozeWordIdx)
        : null;

    if (type === "cloze") {
      result = gradeClozeExercise(modeState.activeExercise, modeState.clozeAnswers, ctx.ipaDict);
      sentence.lastClozeAnswers = { ...modeState.clozeAnswers };
    } else if (type === "first-letter") {
      result = gradeFirstLetterExercise(sentence, sentence.lastInput, ctx.ipaDict);
    } else if (type === "scramble") {
      result = gradeScrambleExercise(
        sentence,
        modeState.activeExercise,
        modeState.scrambleSelectedIds,
        ctx.ipaDict
      );
      sentence.lastScrambleIds = [...modeState.scrambleSelectedIds];
    } else if (type === "spot-mistake") {
      result = gradeSpotMistakeExercise(modeState.activeExercise, modeState.spotEdits, ctx.ipaDict);
      sentence.lastSpotEdits = { ...modeState.spotEdits };
    } else {
      result = gradeSentenceExercise(sentence, sentence.lastInput, ctx.ipaDict);
    }

    const score = result.accuracy ?? 0;
    const prevBest = sentence.bestScore;
    sentence.attempts += 1;
    sentence.lastScore = score;
    sentence.bestScore = prevBest === null ? score : Math.max(prevBest, score);
    sentence.status = classifyScore(score);
    sentence.lastResults = result;
    sentence._checkedSinceEdit = true;

    renderStageForMode(isYt);
    renderSidebar();
    scheduleSaveActive();

    if (type === "cloze") {
      const focusTarget =
        stageEl.querySelector(".dict-cloze-input.is-major") ||
        stageEl.querySelector(".dict-cloze-input.is-minor") ||
        (Number.isInteger(prevClozeWordIdx)
          ? stageEl.querySelector(`.dict-cloze-input[data-cloze-word-idx="${prevClozeWordIdx}"]`)
          : null) ||
        stageEl.querySelector(".dict-cloze-input");
      if (focusTarget) {
        focusTarget.focus();
        if (typeof focusTarget.setSelectionRange === "function") {
          const len = focusTarget.value.length;
          focusTarget.setSelectionRange(len, len);
        }
      }
    }

    if (score >= 90 && (prevBest === null || prevBest < 90)) {
      ctx.launchConfetti();
    }
  }

  function toggleRevealCurrent() {
    const isYt = subMode === "youtube";
    const modeState = getActiveModeState();
    const sentence = modeState.sentences[modeState.currentIdx];
    if (!sentence) return;
    sentence.revealed = !sentence.revealed;
    renderStageForMode(isYt);
    renderSidebar();
    scheduleSaveActive();
  }

  function retryCurrentSentence() {
    const isYt = subMode === "youtube";
    const modeState = getActiveModeState();
    const sentence = modeState.sentences[modeState.currentIdx];
    if (!sentence) return;
    sentence.lastInput = "";
    sentence.lastResults = null;
    sentence.lastClozeAnswers = null;
    sentence.lastScrambleIds = null;
    sentence.lastSpotEdits = null;
    sentence._checkedSinceEdit = false;
    modeState.clozeAnswers = {};
    modeState.scrambleSelectedIds = [];
    modeState.spotEdits = {};
    modeState.spotEditingWordIdx = -1;
    renderStageForMode(isYt);
    renderSidebar();
    scheduleSaveActive();
    focusActiveExerciseInput();
  }

  async function loadScriptText(rawText) {
    ctx.mediaArbitrator.stopAll();
    const text = String(rawText || "");
    scriptState.scriptText = text;
    scriptState.currentIdx = 0;
    scriptState.seedOffset = 0;
    scriptState.sentences = createScriptSentenceModels(text);
    scriptState.activeExercise = null;
    syncLibrarySelectToScript();
    buildActiveExerciseForMode(scriptState);
    renderAll();
    scheduleSaveScript();
  }

  async function loadYouTubeLesson(rawUrlOrId, rawTranscript, { preserveSaved = null } = {}) {
    ctx.mediaArbitrator.stopAll();
    showYtPlayerError("");
    els.ytLoaderMsg.textContent = "";

    const videoId = extractYouTubeVideoId(rawUrlOrId);
    if (!videoId) {
      els.ytLoaderMsg.textContent = "Please enter a valid YouTube URL or 11-character video ID.";
      showYtPlayerError("Invalid YouTube URL or video ID.");
      return false;
    }

    const parsedSentences = createYtSentenceModels(rawTranscript, preserveSaved?.sentences || null);
    if (parsedSentences.length === 0) {
      els.ytLoaderMsg.textContent = "No timestamped subtitle lines found. Include timestamps (e.g. 0:14) or .srt/.vtt cues.";
      return false;
    }

    ytState.videoId = videoId;
    ytState.videoUrl = String(rawUrlOrId || "").trim() || `https://www.youtube.com/watch?v=${videoId}`;
    ytState.rawTranscript = rawTranscript;
    ytState.sentences = parsedSentences;
    ytState.currentIdx = preserveSaved
      ? Math.max(0, Math.min(parsedSentences.length - 1, Number(preserveSaved.currentIdx) || 0))
      : 0;
    ytState.seedOffset = 0;
    ytState.activeExercise = null;
    buildActiveExerciseForMode(ytState);
    renderAll();
    syncYtPresetSelect();
    scheduleSaveYt();

    if (isVisible && subMode === "youtube") {
      try {
        await ytPlayer.ensureReady(videoId);
      } catch (err) {
        if (err?.code !== "HIDDEN") {
          showYtPlayerError(err?.message || "Failed to initialize YouTube player.");
        }
      }
    }
    return true;
  }

  function handleStageClick(event, isYtMode) {
    const modeState = isYtMode ? ytState : scriptState;
    const sentence = modeState.sentences[modeState.currentIdx];

    const speakBtn = event.target.closest("[data-speak-word]");
    if (speakBtn) {
      const w = speakBtn.dataset.speakWord;
      if (w) ctx.speech.speak(w, ctx.settings.ttsRate);
      return;
    }

    const pickChipBtn = event.target.closest("[data-pick-chip-id]");
    if (pickChipBtn && sentence) {
      const chipId = pickChipBtn.dataset.pickChipId;
      if (chipId && !modeState.scrambleSelectedIds.includes(chipId)) {
        const stageEl = isYtMode ? els.ytStage : els.scriptStage;
        const bankBtns = [...stageEl.querySelectorAll(".dict-scramble-bank [data-pick-chip-id]")];
        const fromIndex = bankBtns.indexOf(pickChipBtn);
        modeState.scrambleSelectedIds.push(chipId);
        sentence.lastScrambleIds = [...modeState.scrambleSelectedIds];
        sentence._checkedSinceEdit = false;
        updateScrambleStageDom(isYtMode, { type: "bank", fromIndex });
        scheduleSaveActive();
      }
      return;
    }

    const removeChipBtn = event.target.closest("[data-remove-chip-idx]");
    if (removeChipBtn && sentence) {
      const idx = Number(removeChipBtn.dataset.removeChipIdx);
      if (Number.isInteger(idx) && idx >= 0 && idx < modeState.scrambleSelectedIds.length) {
        modeState.scrambleSelectedIds.splice(idx, 1);
        sentence.lastScrambleIds = [...modeState.scrambleSelectedIds];
        sentence._checkedSinceEdit = false;
        updateScrambleStageDom(isYtMode, { type: "tray", index: idx });
        scheduleSaveActive();
      }
      return;
    }

    const spotWordBtn = event.target.closest("[data-spot-word-idx]");
    if (spotWordBtn && sentence) {
      const wIdx = Number(spotWordBtn.dataset.spotWordIdx);
      modeState.spotEditingWordIdx = modeState.spotEditingWordIdx === wIdx ? -1 : wIdx;
      renderStageForMode(isYtMode);
      if (modeState.spotEditingWordIdx >= 0) {
        const stageEl = isYtMode ? els.ytStage : els.scriptStage;
        const editInput = stageEl.querySelector(".dict-spot-edit-input");
        if (editInput) {
          editInput.focus();
          editInput.select();
        }
      }
      return;
    }

    const actionBtn = event.target.closest("[data-action]");
    if (!actionBtn) return;
    const action = actionBtn.dataset.action;

    if (action === "play-normal") {
      playCurrentAudio(false);
    } else if (action === "play-slow") {
      playCurrentAudio(true);
    } else if (action === "toggle-autoplay") {
      modeState.autoPlay = !modeState.autoPlay;
      renderStageForMode(isYtMode);
      scheduleSaveActive();
    } else if (action === "check-answer") {
      checkActiveAnswer();
    } else if (action === "toggle-reveal") {
      toggleRevealCurrent();
    } else if (action === "retry-sentence") {
      retryCurrentSentence();
    } else if (action === "prev-sentence") {
      jumpToSentence(modeState.currentIdx - 1, { triggerAutoPlay: true, focusInput: true });
    } else if (action === "next-sentence") {
      jumpToSentence(modeState.currentIdx + 1, { triggerAutoPlay: true, focusInput: true });
    } else if (action === "scramble-undo" && sentence) {
      modeState.scrambleSelectedIds.pop();
      sentence.lastScrambleIds = [...modeState.scrambleSelectedIds];
      sentence._checkedSinceEdit = false;
      updateScrambleStageDom(isYtMode, { type: "undo" });
      scheduleSaveActive();
    } else if (action === "scramble-clear" && sentence) {
      modeState.scrambleSelectedIds = [];
      sentence.lastScrambleIds = [];
      sentence._checkedSinceEdit = false;
      updateScrambleStageDom(isYtMode, { type: "clear" });
      scheduleSaveActive();
    } else if (action === "spot-apply" && sentence) {
      const stageEl = isYtMode ? els.ytStage : els.scriptStage;
      const editInput = stageEl.querySelector(".dict-spot-edit-input");
      if (editInput && modeState.spotEditingWordIdx >= 0) {
        const val = editInput.value.trim();
        const item = modeState.activeExercise?.items?.find(
          (it) => it.wordIdx === modeState.spotEditingWordIdx
        );
        if (val && item && val.toLowerCase() !== item.displayedCore.toLowerCase()) {
          modeState.spotEdits[modeState.spotEditingWordIdx] = val;
        } else {
          delete modeState.spotEdits[modeState.spotEditingWordIdx];
        }
        sentence.lastSpotEdits = { ...modeState.spotEdits };
        sentence._checkedSinceEdit = false;
        modeState.spotEditingWordIdx = -1;
        renderStageForMode(isYtMode);
        scheduleSaveActive();
      }
    } else if (action === "spot-revert" && sentence) {
      if (modeState.spotEditingWordIdx >= 0) {
        delete modeState.spotEdits[modeState.spotEditingWordIdx];
        sentence.lastSpotEdits = { ...modeState.spotEdits };
        sentence._checkedSinceEdit = false;
        modeState.spotEditingWordIdx = -1;
        renderStageForMode(isYtMode);
        scheduleSaveActive();
      }
    }
  }

  function handleStageInput(event, isYtMode) {
    const modeState = isYtMode ? ytState : scriptState;
    const sentence = modeState.sentences[modeState.currentIdx];
    if (!sentence) return;

    if (event.target.classList.contains("dict-answer-textarea")) {
      sentence.lastInput = event.target.value;
      sentence._checkedSinceEdit = false;
      const liveCount = event.target.parentElement?.querySelector(".dict-word-count-live");
      if (liveCount) {
        const typedCount = sentence.lastInput.trim()
          ? sentence.lastInput.trim().split(/\s+/).filter(Boolean).length
          : 0;
        const targetCount = sentence.words.filter((w) => !w.isPunctuation && w.clean).length;
        liveCount.textContent = `Words typed: ${typedCount} / ${targetCount}`;
      }
      scheduleSaveActive();
      return;
    }

    if (event.target.classList.contains("dict-cloze-input")) {
      const wIdx = Number(event.target.dataset.clozeWordIdx);
      modeState.clozeAnswers[wIdx] = event.target.value;
      sentence.lastClozeAnswers = { ...modeState.clozeAnswers };
      sentence._checkedSinceEdit = false;
      scheduleSaveActive();
    }
  }

  function handleStageKeydown(event, isYtMode) {
    const modeState = isYtMode ? ytState : scriptState;
    if (event.key === "Enter" && event.target.classList.contains("dict-spot-edit-input")) {
      event.preventDefault();
      const stageEl = isYtMode ? els.ytStage : els.scriptStage;
      stageEl.querySelector('[data-action="spot-apply"]')?.click();
      return;
    }
    if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && event.target.classList.contains("dict-cloze-input")) {
      event.preventDefault();
      const stageEl = isYtMode ? els.ytStage : els.scriptStage;
      const inputs = [...stageEl.querySelectorAll(".dict-cloze-input")];
      const pos = inputs.indexOf(event.target);
      if (pos >= 0 && pos < inputs.length - 1) {
        inputs[pos + 1].focus();
      } else {
        checkActiveAnswer();
      }
      return;
    }
    void modeState;
  }

  function bindExerciseBarEvents(barEl, clozeEl, isYtMode) {
    barEl.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-ex-type]");
      if (!btn) return;
      const nextType = btn.dataset.exType;
      const modeState = isYtMode ? ytState : scriptState;
      if (modeState.exerciseType === nextType) return;
      modeState.exerciseType = nextType;
      modeState.activeExercise = null;
      buildActiveExerciseForMode(modeState);
      renderExerciseBars();
      renderStageForMode(isYtMode);
      scheduleSaveActive();
    });

    clozeEl.addEventListener("click", (event) => {
      const modeState = isYtMode ? ytState : scriptState;
      const ratioBtn = event.target.closest("[data-cloze-ratio]");
      if (ratioBtn) {
        modeState.clozeRatio = Number(ratioBtn.dataset.clozeRatio);
        modeState.clozeAnswers = {};
        if (modeState.sentences[modeState.currentIdx]) {
          modeState.sentences[modeState.currentIdx].lastClozeAnswers = null;
        }
        buildActiveExerciseForMode(modeState);
        renderExerciseBars();
        renderStageForMode(isYtMode);
        scheduleSaveActive();
        return;
      }
      const rerollBtn = event.target.closest('[data-action="reroll-cloze"]');
      if (rerollBtn) {
        modeState.seedOffset += 1;
        modeState.clozeAnswers = {};
        if (modeState.sentences[modeState.currentIdx]) {
          modeState.sentences[modeState.currentIdx].lastClozeAnswers = null;
        }
        buildActiveExerciseForMode(modeState);
        renderStageForMode(isYtMode);
      }
    });

    clozeEl.addEventListener("change", (event) => {
      if (event.target.classList.contains("dict-cloze-focus-select")) {
        const modeState = isYtMode ? ytState : scriptState;
        modeState.clozeFocus = event.target.value;
        modeState.clozeAnswers = {};
        if (modeState.sentences[modeState.currentIdx]) {
          modeState.sentences[modeState.currentIdx].lastClozeAnswers = null;
        }
        buildActiveExerciseForMode(modeState);
        renderStageForMode(isYtMode);
        scheduleSaveActive();
      }
    });
  }

  els.submodeScriptBtn.addEventListener("click", () => {
    if (subMode === "script") return;
    ctx.mediaArbitrator.stopAll();
    subMode = "script";
    safeStorageSet(DICT_SUBMODE_KEY, subMode);
    renderAll();
  });

  els.submodeYtBtn.addEventListener("click", async () => {
    if (subMode === "youtube") return;
    ctx.mediaArbitrator.stopAll();
    subMode = "youtube";
    safeStorageSet(DICT_SUBMODE_KEY, subMode);
    renderAll();
    if (isVisible && ytState.videoId) {
      try {
        await ytPlayer.ensureReady(ytState.videoId);
      } catch (err) {
        if (err?.code !== "HIDDEN") {
          showYtPlayerError(err?.message || "Unable to initialize YouTube player.");
        }
      }
    }
  });

  els.mobileSidebarToggle.addEventListener("click", () => {
    mobileSidebarOpen = !mobileSidebarOpen;
    els.sidebar.classList.toggle("is-mobile-open", mobileSidebarOpen);
    els.mobileSidebarToggle.setAttribute("aria-expanded", String(mobileSidebarOpen));
  });

  els.toggleSetupBtn.addEventListener("click", () => {
    scriptState.setupExpanded = !scriptState.setupExpanded;
    els.setupBody.hidden = !scriptState.setupExpanded;
    els.toggleSetupBtn.setAttribute("aria-expanded", String(scriptState.setupExpanded));
    els.toggleSetupBtn.textContent = scriptState.setupExpanded ? "Hide Script Input" : "Show Script Input";
  });

  els.librarySelect.addEventListener("change", () => {
    const selected = PRACTICE_LIBRARY.find((p) => p.id === els.librarySelect.value);
    if (!selected) return;
    els.scriptInput.value = selected.text;
    loadScriptText(selected.text);
  });

  els.loadScriptBtn.addEventListener("click", () => {
    loadScriptText(els.scriptInput.value);
  });

  els.ytToggleLoaderBtn.addEventListener("click", () => {
    ytState.loaderExpanded = !ytState.loaderExpanded;
    els.ytLoaderBody.hidden = !ytState.loaderExpanded;
    els.ytToggleLoaderBtn.setAttribute("aria-expanded", String(ytState.loaderExpanded));
    els.ytToggleLoaderBtn.textContent = ytState.loaderExpanded ? "Hide Video Loader" : "Show Video Loader";
  });

  els.ytPresetSelect.addEventListener("change", async () => {
    const sample = YOUTUBE_SAMPLE_LESSONS.find((s) => s.id === els.ytPresetSelect.value);
    if (!sample) return;
    els.ytUrl.value = sample.url;
    els.ytTranscriptInput.value = sample.transcript;
    await loadYouTubeLesson(sample.url, sample.transcript);
  });

  els.ytFileInput.addEventListener("change", async () => {
    const file = els.ytFileInput.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      els.ytTranscriptInput.value = content;
      els.ytLoaderMsg.textContent = `Loaded "${file.name}". Click Load Video & Split Sentences.`;
    } catch {
      els.ytLoaderMsg.textContent = "Failed to read subtitle file.";
    } finally {
      els.ytFileInput.value = "";
    }
  });

  els.ytFetchBtn.addEventListener("click", async () => {
    const vid = extractYouTubeVideoId(els.ytUrl.value);
    if (!vid) {
      els.ytLoaderMsg.textContent = "Enter a valid YouTube URL or video ID before fetching subtitles.";
      return;
    }
    els.ytFetchBtn.disabled = true;
    els.ytLoaderMsg.textContent = "Fetching captions via proxy...";
    const res = await fetchCaptionsViaProxy(vid, ctx.settings.captionProxyUrl);
    syncProxyButtonState();
    if (!res.ok) {
      els.ytLoaderMsg.textContent = res.message || "Unable to fetch subtitles.";
      return;
    }
    els.ytTranscriptInput.value = res.rawTranscript;
    els.ytLoaderMsg.textContent = "Captions fetched! Parsing segments...";
    await loadYouTubeLesson(els.ytUrl.value, res.rawTranscript);
  });

  els.ytLoadBtn.addEventListener("click", () => {
    loadYouTubeLesson(els.ytUrl.value, els.ytTranscriptInput.value);
  });

  els.ytPlayBtn.addEventListener("click", () => playCurrentAudio(false));
  els.ytSlowBtn.addEventListener("click", () => playCurrentAudio(true));

  els.ytLoopBtn.addEventListener("click", () => {
    ytState.loopClip = !ytState.loopClip;
    ytPlayer.updateActiveSegment({ loop: ytState.loopClip });
    syncYtControlsStrip();
    scheduleSaveYt();
  });

  els.ytAutoplayBtn.addEventListener("click", () => {
    ytState.autoPlay = !ytState.autoPlay;
    syncYtControlsStrip();
    scheduleSaveYt();
  });

  els.ytNudgeStartBtn.addEventListener("click", () => {
    const active = ytState.sentences[ytState.currentIdx];
    if (!active) return;
    active.playStartSec = Math.max(0, round2(active.playStartSec - 0.5));
    ytPlayer.updateActiveSegment({ startSec: active.playStartSec, endSec: active.playEndSec });
    syncYtControlsStrip();
    scheduleSaveYt();
  });

  els.ytNudgeEndBtn.addEventListener("click", () => {
    const active = ytState.sentences[ytState.currentIdx];
    if (!active) return;
    active.playEndSec = round2(active.playEndSec + 0.5);
    ytPlayer.updateActiveSegment({ startSec: active.playStartSec, endSec: active.playEndSec });
    syncYtControlsStrip();
    scheduleSaveYt();
  });

  els.ytTimeBadge.addEventListener("dblclick", () => {
    const active = ytState.sentences[ytState.currentIdx];
    if (!active) return;
    active.playStartSec = Math.max(0, round2(active.startSec - 0.15));
    active.playEndSec = round2(active.endSec + 0.25);
    ytPlayer.updateActiveSegment({ startSec: active.playStartSec, endSec: active.playEndSec });
    syncYtControlsStrip();
    scheduleSaveYt();
  });

  bindExerciseBarEvents(els.scriptExercisesBar, els.scriptClozeOpts, false);
  bindExerciseBarEvents(els.ytExercisesBar, els.ytClozeOpts, true);

  els.scriptStage.addEventListener("click", (e) => handleStageClick(e, false));
  els.scriptStage.addEventListener("input", (e) => handleStageInput(e, false));
  els.scriptStage.addEventListener("keydown", (e) => handleStageKeydown(e, false));

  els.ytStage.addEventListener("click", (e) => handleStageClick(e, true));
  els.ytStage.addEventListener("input", (e) => handleStageInput(e, true));
  els.ytStage.addEventListener("keydown", (e) => handleStageKeydown(e, true));

  els.sidebar.addEventListener("click", (event) => {
    const filterBtn = event.target.closest("[data-filter]");
    if (filterBtn) {
      sidebarFilter = filterBtn.dataset.filter;
      renderSidebar();
      return;
    }

    const jumpBtn = event.target.closest("[data-jump-idx]");
    if (jumpBtn) {
      const idx = Number(jumpBtn.dataset.jumpIdx);
      jumpToSentence(idx, { triggerAutoPlay: true, focusInput: false });
    }
  });

  ctx.onSettingsChange(() => {
    syncProxyButtonState();
  });

  function refreshModeIpaInPlace(modeState) {
    for (const s of modeState.sentences) {
      for (const w of s.words) {
        if (!w.isPunctuation && w.clean) {
          w.ipa = ctx.ipaDict.resolve(w.clean);
        }
      }
    }
    const ex = modeState.activeExercise;
    if (ex && Array.isArray(ex.items)) {
      for (const item of ex.items) {
        if (item.isPunctuation) continue;
        const lookup = item.targetWord || item.clean;
        if (!lookup) continue;
        const resolved = ctx.ipaDict.resolve(lookup);
        if ("targetIpa" in item) item.targetIpa = resolved;
        if ("ipa" in item) item.ipa = resolved;
      }
    }
  }

  function hasSentenceUserInteraction(modeState, stageEl) {
    const sentence = modeState.sentences[modeState.currentIdx];
    if (!sentence) return false;
    if (
      sentence.attempts > 0 ||
      sentence.revealed ||
      Boolean(sentence.lastInput && sentence.lastInput.length > 0) ||
      (Array.isArray(modeState.scrambleSelectedIds) && modeState.scrambleSelectedIds.length > 0) ||
      Object.values(modeState.clozeAnswers || {}).some((v) => String(v || "").length > 0) ||
      Object.keys(modeState.spotEdits || {}).length > 0 ||
      modeState.spotEditingWordIdx >= 0
    ) {
      return true;
    }
    return Boolean(stageEl && document.activeElement && stageEl.contains(document.activeElement));
  }

  ctx.onIpaReady(() => {
    refreshModeIpaInPlace(scriptState);
    refreshModeIpaInPlace(ytState);
    if (!hasSentenceUserInteraction(scriptState, els.scriptStage)) {
      buildActiveExerciseForMode(scriptState);
      renderStageForMode(false);
    }
    if (!hasSentenceUserInteraction(ytState, els.ytStage)) {
      buildActiveExerciseForMode(ytState);
      renderStageForMode(true);
    }
  });

  function restoreSessions() {
    let savedScript = null;
    try {
      const raw = safeStorageGet(DICT_SCRIPT_KEY);
      if (raw) savedScript = JSON.parse(raw);
    } catch {
      savedScript = null;
    }

    if (savedScript && typeof savedScript === "object" && typeof savedScript.scriptText === "string") {
      scriptState.scriptText = savedScript.scriptText;
      scriptState.exerciseType = SCRIPT_EXERCISES.some((e) => e.id === savedScript.exerciseType)
        ? savedScript.exerciseType
        : "sentence";
      scriptState.clozeRatio = [0.25, 0.5, 0.75].includes(savedScript.clozeRatio)
        ? savedScript.clozeRatio
        : 0.5;
      scriptState.clozeFocus = ["balanced", "content", "endings"].includes(savedScript.clozeFocus)
        ? savedScript.clozeFocus
        : "balanced";
      scriptState.autoPlay = Boolean(savedScript.autoPlay);
      scriptState.sentences = createScriptSentenceModels(scriptState.scriptText, savedScript.sentences);
      scriptState.currentIdx = Math.max(
        0,
        Math.min(Math.max(0, scriptState.sentences.length - 1), Number(savedScript.currentIdx) || 0)
      );
    } else {
      scriptState.sentences = createScriptSentenceModels(scriptState.scriptText);
    }
    els.scriptInput.value = scriptState.scriptText;
    syncLibrarySelectToScript();
    buildActiveExerciseForMode(scriptState);

    let savedYt = null;
    try {
      const raw = safeStorageGet(DICT_YT_KEY);
      if (raw) savedYt = JSON.parse(raw);
    } catch {
      savedYt = null;
    }

    if (savedYt && typeof savedYt === "object" && savedYt.videoId && typeof savedYt.rawTranscript === "string") {
      ytState.videoId = extractYouTubeVideoId(savedYt.videoId) || "";
      ytState.videoUrl = savedYt.videoUrl || (ytState.videoId ? `https://www.youtube.com/watch?v=${ytState.videoId}` : "");
      ytState.rawTranscript = savedYt.rawTranscript;
      ytState.exerciseType = YT_EXERCISES.some((e) => e.id === savedYt.exerciseType)
        ? savedYt.exerciseType
        : "sentence";
      ytState.clozeRatio = [0.25, 0.5, 0.75].includes(savedYt.clozeRatio) ? savedYt.clozeRatio : 0.5;
      ytState.clozeFocus = ["balanced", "content", "endings"].includes(savedYt.clozeFocus)
        ? savedYt.clozeFocus
        : "balanced";
      ytState.loopClip = Boolean(savedYt.loopClip);
      ytState.autoPlay = typeof savedYt.autoPlay === "boolean" ? savedYt.autoPlay : true;
      ytState.sentences = createYtSentenceModels(ytState.rawTranscript, savedYt.sentences);
      ytState.currentIdx = Math.max(
        0,
        Math.min(Math.max(0, ytState.sentences.length - 1), Number(savedYt.currentIdx) || 0)
      );
      els.ytUrl.value = ytState.videoUrl;
      els.ytTranscriptInput.value = ytState.rawTranscript;
      syncYtPresetSelect();
      buildActiveExerciseForMode(ytState);
    } else {
      syncYtPresetSelect();
    }
  }

  populateSelects();
  restoreSessions();
  renderAll();

  return {
    async setVisible(visible) {
      isVisible = Boolean(visible);
      if (!isVisible) {
        ytPlayer.pause();
        return;
      }
      renderAll();
      if (subMode === "youtube" && ytState.videoId) {
        try {
          await ytPlayer.ensureReady(ytState.videoId);
        } catch (err) {
          if (err?.code !== "HIDDEN") {
            showYtPlayerError(err?.message || "Unable to initialize YouTube player.");
          }
        }
      }
    },

    resetCurrentMode() {
      ctx.mediaArbitrator.stopAll();
      if (subMode === "script") {
        clearTimeout(saveScriptTimer);
        safeStorageRemove(DICT_SCRIPT_KEY);
        scriptState.exerciseType = "sentence";
        scriptState.clozeRatio = 0.5;
        scriptState.clozeFocus = "balanced";
        scriptState.seedOffset = 0;
        scriptState.clozeAnswers = {};
        scriptState.scrambleSelectedIds = [];
        scriptState.spotEdits = {};
        scriptState.spotEditingWordIdx = -1;
        els.scriptInput.value = PRACTICE_LIBRARY[0].text;
        loadScriptText(PRACTICE_LIBRARY[0].text);
        ctx.showBanner("Script Dictation session reset.", "info");
        return;
      }

      clearTimeout(saveYtTimer);
      safeStorageRemove(DICT_YT_KEY);
      ytPlayer.pause();
      ytState.videoId = "";
      ytState.videoUrl = "";
      ytState.rawTranscript = "";
      ytState.exerciseType = "sentence";
      ytState.clozeRatio = 0.5;
      ytState.clozeFocus = "balanced";
      ytState.seedOffset = 0;
      ytState.loopClip = false;
      ytState.autoPlay = true;
      ytState.currentIdx = 0;
      ytState.sentences = [];
      ytState.activeExercise = null;
      ytState.clozeAnswers = {};
      ytState.scrambleSelectedIds = [];
      ytState.spotEdits = {};
      ytState.spotEditingWordIdx = -1;
      els.ytUrl.value = "";
      els.ytTranscriptInput.value = "";
      els.ytPresetSelect.value = "";
      els.ytLoaderMsg.textContent = "";
      showYtPlayerError("");
      renderAll();
      ctx.showBanner("YouTube Dictation session reset.", "info");
    },

    handleKeydown(event) {
      if (!isVisible) return;
      const isSpace = event.code === "Space" || event.key === " ";

      if (event.ctrlKey && !event.altKey && isSpace) {
        event.preventDefault();
        playCurrentAudio(event.shiftKey);
        return;
      }

      if (event.altKey && !event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === "r") {
        event.preventDefault();
        playCurrentAudio(false);
        return;
      }

      if (event.ctrlKey && !event.altKey && event.key === "Enter") {
        event.preventDefault();
        const modeState = getActiveModeState();
        const sentence = modeState.sentences[modeState.currentIdx];
        if (!sentence) return;
        if (sentence._checkedSinceEdit && modeState.currentIdx < modeState.sentences.length - 1) {
          jumpToSentence(modeState.currentIdx + 1, { triggerAutoPlay: true, focusInput: true });
        } else {
          checkActiveAnswer();
        }
        return;
      }

      if (event.altKey && !event.ctrlKey && event.key === "ArrowRight") {
        event.preventDefault();
        const modeState = getActiveModeState();
        jumpToSentence(modeState.currentIdx + 1, { triggerAutoPlay: true, focusInput: true });
        return;
      }

      if (event.altKey && !event.ctrlKey && event.key === "ArrowLeft") {
        event.preventDefault();
        const modeState = getActiveModeState();
        jumpToSentence(modeState.currentIdx - 1, { triggerAutoPlay: true, focusInput: true });
      }
    }
  };
}
