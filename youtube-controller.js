import {
  normalizeUnicodePunctuation,
  parsePassage
} from "./scoring-engine.js";

const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const YT_IFRAME_API_URL = "https://www.youtube.com/iframe_api";

const SENTENCE_ABBREVIATIONS = new Set([
  "mr.", "mrs.", "ms.", "dr.", "prof.", "sr.", "jr.", "st.", "vs.",
  "etc.", "e.g.", "i.e.", "u.s.", "u.k.", "u.s.a.", "a.m.", "p.m.",
  "no.", "fig.", "inc.", "ltd.", "co.", "ph.d.", "rev.", "gen.", "col.",
  "lt.", "capt."
]);

export const YOUTUBE_SAMPLE_LESSONS = Object.freeze([
  {
    id: "cutts-30-days",
    title: "Matt Cutts — Try Something New for 30 Days (TED)",
    videoId: "UNP03fDSj1U",
    url: "https://www.youtube.com/watch?v=UNP03fDSj1U",
    transcript: [
      "0:13 A few years ago, I felt like I was stuck in a rut,",
      "0:17 so I decided to follow in the footsteps of the great American philosopher, Morgan Spurlock,",
      "0:22 and try something new for 30 days.",
      "0:26 The idea is actually pretty simple.",
      "0:29 Think about something you've always wanted to add to your life",
      "0:33 and try it for the next 30 days.",
      "0:37 It turns out 30 days is just about the right amount of time",
      "0:41 to add a new habit or subtract a habit from your life.",
      "0:46 There's a few things I learned while doing these 30-day challenges.",
      "0:51 The first was, instead of the months flying by, forgotten,",
      "0:56 the time was much more memorable."
    ].join("\n")
  },
  {
    id: "brewer-bad-habit",
    title: "Judson Brewer — A Simple Way to Break a Bad Habit (TED)",
    videoId: "-moW9jvvMr4",
    url: "https://www.youtube.com/watch?v=-moW9jvvMr4",
    transcript: [
      "0:14 When I was first learning to meditate,",
      "0:17 the instruction was to simply pay attention to my breath,",
      "0:21 and when my mind wandered, to bring it back.",
      "0:25 Sounded simple enough.",
      "0:28 Yet I'd sit on these silent retreats, sweating through T-shirts in the middle of winter.",
      "0:34 I'd take naps every chance I got because it was really hard work.",
      "0:40 Actually, it was exhausting.",
      "0:43 The instruction was simple enough, but I was missing something really important."
    ].join("\n")
  }
]);

export class YouTubeLoadError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "YouTubeLoadError";
    this.code = code;
  }
}

export function extractYouTubeVideoId(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;
  if (YT_ID_RE.test(raw)) {
    return raw;
  }
  let candidateStr = raw;
  if (!/^https?:\/\//i.test(candidateStr) && /(?:youtube\.com|youtu\.be)/i.test(candidateStr)) {
    candidateStr = `https://${candidateStr}`;
  }
  try {
    const url = new URL(candidateStr);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    let id = null;
    if (host === "youtu.be") {
      id = url.pathname.split("/").filter(Boolean)[0] || null;
    } else if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      if (url.pathname === "/watch" || url.pathname === "/watch/") {
        id = url.searchParams.get("v");
      } else {
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts.length >= 2 && ["shorts", "embed", "live", "v"].includes(parts[0])) {
          id = parts[1];
        } else if (url.searchParams.has("v")) {
          id = url.searchParams.get("v");
        }
      }
    }
    return id && YT_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

let ytApiPromise = null;

export function loadYouTubeIframeApi({ timeoutMs = 10000 } = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new YouTubeLoadError("LOAD_FAILED", "Browser DOM is unavailable."));
  }
  if (window.YT && typeof window.YT.Player === "function") {
    return Promise.resolve(window.YT);
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return Promise.reject(
      new YouTubeLoadError(
        "OFFLINE",
        "You appear to be offline. Connect to the internet to load YouTube videos."
      )
    );
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise((resolve, reject) => {
    let settled = false;
    let timerId = 0;

    const cleanupFailure = () => {
      clearTimeout(timerId);
      ytApiPromise = null;
      const staleScript = document.querySelector('script[data-yt-iframe-api="1"]');
      if (staleScript && (!window.YT || typeof window.YT.Player !== "function")) {
        staleScript.remove();
      }
    };

    const fail = (code, message) => {
      if (settled) return;
      settled = true;
      cleanupFailure();
      reject(new YouTubeLoadError(code, message));
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timerId);
      resolve(window.YT);
    };

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === "function") {
        try {
          prevReady();
        } catch {
          void 0;
        }
      }
      if (window.YT && typeof window.YT.Player === "function") {
        succeed();
      }
    };

    timerId = setTimeout(() => {
      fail(
        "TIMEOUT",
        "Timed out loading the YouTube IFrame API. Check your connection or ad blocker and retry."
      );
    }, Math.max(1000, timeoutMs));

    const existingScript = document.querySelector(`script[src="${YT_IFRAME_API_URL}"]`);
    if (existingScript) {
      if (window.YT && typeof window.YT.Player === "function") {
        succeed();
      }
      return;
    }

    const script = document.createElement("script");
    script.src = YT_IFRAME_API_URL;
    script.async = true;
    script.dataset.ytIframeApi = "1";
    script.onerror = () => {
      fail(
        "LOAD_FAILED",
        "Could not load YouTube Player API. Please check your network or content blockers."
      );
    };
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function formatSegmentTime(seconds, showTenths = false) {
  const safe = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  if (showTenths) {
    const wholeSecs = Math.floor(rem);
    const tenths = Math.floor((rem - wholeSecs + 0.0001) * 10);
    return `${String(mins).padStart(2, "0")}:${String(wholeSecs).padStart(2, "0")}.${tenths}`;
  }
  const secs = Math.floor(rem);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function parseTimestampSec(token) {
  const clean = String(token || "").trim().replace(",", ".");
  const parts = clean.split(":");
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s) && m >= 0 && s >= 0 && s < 60) {
      return m * 60 + s;
    }
    return null;
  }
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s) && h >= 0 && m >= 0 && m < 60 && s >= 0 && s < 60) {
      return h * 3600 + m * 60 + s;
    }
    return null;
  }
  return null;
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ");
}

function sanitizeCueText(rawLine) {
  let s = decodeHtmlEntities(normalizeUnicodePunctuation(rawLine));
  s = s
    .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>/g, " ")
    .replace(/<\/?(?:c(?:\.[^>\s]+)?|i|b|u|v(?:\s+[^>]*)?|lang(?:\s+[^>]*)?|ruby|rt)\b[^>]*>/gi, " ")
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/\((?:music|applause|laughter|cheering|sighs?|laughs?|chuckles?|inaudible|silence|singing|noise)[^)]*\)/gi, " ")
    .replace(/[♪♫♬♩]+/g, " ")
    .replace(/^\s*(?:>{1,2}\s*|Speaker\s+\d+\s*:\s*)/gim, "")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

const CUE_TIMING_RE = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)(?:\s+.*)?$/;
const YT_STAMP_ONLY_RE = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s*$/;
const YT_INLINE_RE = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s+(.+?)\s*$/;

function parseTimedSrtOrVtt(lines) {
  const cues = [];
  let inMetadataBlock = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      inMetadataBlock = false;
      i += 1;
      continue;
    }

    if (inMetadataBlock) {
      i += 1;
      continue;
    }

    if (
      /^WEBVTT\b/i.test(line) ||
      /^(?:NOTE|STYLE|REGION)\b/i.test(line) ||
      (cues.length === 0 && /^(?:Kind|Language)\s*:/i.test(line))
    ) {
      if (/^(?:NOTE|STYLE|REGION)\b/i.test(line)) {
        inMetadataBlock = true;
      }
      i += 1;
      continue;
    }

    const timingMatch = line.match(CUE_TIMING_RE);
    if (!timingMatch) {
      i += 1;
      continue;
    }

    const startSec = parseTimestampSec(timingMatch[1]);
    const endSec = parseTimestampSec(timingMatch[2]);
    i += 1;

    const cueLines = [];
    while (i < lines.length) {
      const nextRaw = lines[i];
      const nextTrim = nextRaw.trim();
      if (!nextTrim) {
        i += 1;
        break;
      }
      if (CUE_TIMING_RE.test(nextTrim)) {
        break;
      }
      if (
        /^\d+$/.test(nextTrim) &&
        i + 1 < lines.length &&
        CUE_TIMING_RE.test(lines[i + 1].trim())
      ) {
        i += 1;
        break;
      }
      cueLines.push(nextTrim);
      i += 1;
    }

    if (startSec === null || endSec === null) continue;

    const cleanedLines = cueLines.map(sanitizeCueText).filter(Boolean);
    if (cleanedLines.length === 0) continue;

    const prev = cues[cues.length - 1];
    if (
      prev &&
      startSec <= prev.endSec + 0.08 &&
      prev._lines &&
      prev._lines.length > 0 &&
      cleanedLines.length > 1 &&
      cleanedLines[0] === prev._lines[prev._lines.length - 1]
    ) {
      cleanedLines.shift();
    }
    if (cleanedLines.length === 0) continue;

    const text = cleanedLines.join(" ").replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (prev && text === prev.text && endSec - startSec < 0.25) {
      continue;
    }

    cues.push({
      startSec,
      endSec: Math.max(startSec + 0.3, endSec),
      text,
      _lines: cleanedLines
    });
  }

  return cues;
}

function parseRawYouTubeLines(lines) {
  const cues = [];
  let current = null;

  const flushCurrent = () => {
    if (!current) return;
    const text = sanitizeCueText(current.lines.join(" "));
    if (text) {
      cues.push({
        startSec: current.startSec,
        endSec: null,
        text
      });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const stampOnly = trimmed.match(YT_STAMP_ONLY_RE);
    if (stampOnly) {
      const startSec = parseTimestampSec(stampOnly[1]);
      if (startSec !== null) {
        flushCurrent();
        current = { startSec, lines: [] };
        continue;
      }
    }

    const inlineMatch = trimmed.match(YT_INLINE_RE);
    if (inlineMatch) {
      const startSec = parseTimestampSec(inlineMatch[1]);
      if (startSec !== null) {
        flushCurrent();
        current = { startSec, lines: [inlineMatch[2]] };
        continue;
      }
    }

    if (current) {
      current.lines.push(trimmed);
    }
  }

  flushCurrent();

  for (let i = 0; i < cues.length; i++) {
    if (i < cues.length - 1) {
      cues[i].endSec = Math.max(cues[i].startSec + 0.5, cues[i + 1].startSec);
    } else {
      const wordCount = cues[i].text.split(/\s+/).filter(Boolean).length;
      cues[i].endSec = cues[i].startSec + Math.max(2.5, wordCount / 2.2);
    }
  }

  return cues;
}

function splitOversizedCue(cue, maxWords = 18) {
  const tokens = cue.text.split(/\s+/).filter(Boolean);
  if (tokens.length <= 20) {
    return [cue];
  }
  const chunks = [];
  const totalDur = Math.max(0.5, cue.endSec - cue.startSec);
  const totalWords = tokens.length;
  for (let offset = 0; offset < totalWords; offset += maxWords) {
    const slice = tokens.slice(offset, offset + maxWords);
    const ratioStart = offset / totalWords;
    const ratioEnd = Math.min(1, (offset + slice.length) / totalWords);
    chunks.push({
      startSec: cue.startSec + totalDur * ratioStart,
      endSec: cue.startSec + totalDur * ratioEnd,
      text: slice.join(" ")
    });
  }
  return chunks;
}

function endsWithTerminalPunctuation(text) {
  const trimmed = String(text || "").trim();
  if (!/[.!?]["')\]]*$/.test(trimmed)) {
    return false;
  }
  const tokens = trimmed.split(/\s+/);
  const lastRaw = tokens[tokens.length - 1] || "";
  const cleaned = normalizeUnicodePunctuation(lastRaw)
    .replace(/^["'(\[]+|["')\],;:]+$/g, "")
    .toLowerCase();
  if (SENTENCE_ABBREVIATIONS.has(cleaned)) {
    return false;
  }
  if (/^[a-z]\.$/i.test(cleaned)) {
    return false;
  }
  return true;
}

function countTextWords(text) {
  const t = String(text || "").trim();
  return t ? t.split(/\s+/).filter(Boolean).length : 0;
}

export function parseYouTubeTranscript(rawText, ipaDict, options = {}) {
  const preRoll = Number.isFinite(Number(options.preRoll)) ? Number(options.preRoll) : 0.15;
  const postRoll = Number.isFinite(Number(options.postRoll)) ? Number(options.postRoll) : 0.25;

  const normalized = normalizeUnicodePunctuation(rawText);
  if (!normalized.trim()) {
    return [];
  }

  const lines = normalized.split("\n");
  const hasCueArrows = lines.some((l) => CUE_TIMING_RE.test(l.trim()));
  const rawCues = hasCueArrows ? parseTimedSrtOrVtt(lines) : parseRawYouTubeLines(lines);

  if (rawCues.length === 0) {
    return [];
  }

  const normalizedCues = [];
  for (const cue of rawCues) {
    for (const chunk of splitOversizedCue(cue, 18)) {
      normalizedCues.push(chunk);
    }
  }

  const mergedGroups = [];
  let group = null;

  const flushGroup = () => {
    if (!group || !group.text) return;
    mergedGroups.push({
      startSec: group.startSec,
      endSec: group.endSec,
      text: group.text
    });
    group = null;
  };

  for (let i = 0; i < normalizedCues.length; i++) {
    const cur = normalizedCues[i];
    const curWords = countTextWords(cur.text);

    if (group) {
      const groupWords = countTextWords(group.text);
      if (groupWords >= 6 && groupWords + curWords > 20) {
        flushGroup();
      }
    }

    if (!group) {
      group = {
        startSec: cur.startSec,
        endSec: cur.endSec,
        text: cur.text
      };
    } else {
      group.endSec = Math.max(group.endSec, cur.endSec);
      group.text = `${group.text} ${cur.text}`.replace(/\s+/g, " ").trim();
    }

    const nextCue = normalizedCues[i + 1] || null;
    const accumulatedWords = countTextWords(group.text);
    const accumulatedDuration = group.endSec - group.startSec;
    const silenceGap = nextCue ? nextCue.startSec - cur.endSec : 0;

    const shouldEnd =
      !nextCue ||
      endsWithTerminalPunctuation(group.text) ||
      silenceGap >= 1.5 ||
      accumulatedWords >= 14 ||
      accumulatedDuration >= 7.5;

    if (shouldEnd) {
      flushGroup();
    }
  }

  flushGroup();

  const segments = [];
  for (const item of mergedGroups) {
    const parsedList = parsePassage(item.text, ipaDict);
    const rawWords = parsedList.flatMap((p) => p.words);
    if (!rawWords.some((w) => !w.isPunctuation)) {
      continue;
    }
    const sentenceIdx = segments.length;
    const startSec = round2(item.startSec);
    const endSec = round2(Math.max(item.startSec + 0.3, item.endSec));
    const words = rawWords.map((w, wordIdx) => ({
      ...w,
      sentenceIdx,
      wordIdx
    }));

    segments.push({
      sentenceIdx,
      startSec,
      endSec,
      playStartSec: Math.max(0, round2(startSec - preRoll)),
      playEndSec: round2(endSec + postRoll),
      text: item.text,
      words
    });
  }

  return segments;
}

function formatVttTimestamp(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const whole = Math.floor(s);
  const ms = Math.round((s - whole) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

export async function fetchCaptionsViaProxy(videoId, proxyBaseUrl) {
  const base = String(proxyBaseUrl || "").trim();
  if (!base) {
    return {
      ok: false,
      reason: "NO_PROXY",
      message: "No YouTube Caption Proxy URL configured in Studio Settings."
    };
  }

  let targetUrl;
  try {
    const url = new URL(base);
    url.searchParams.set("videoId", videoId);
    targetUrl = url.toString();
  } catch {
    return {
      ok: false,
      reason: "INVALID_URL",
      message: "Caption Proxy URL in Studio Settings is not a valid URL."
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(targetUrl, {
      method: "GET",
      signal: controller.signal
    });
    if (!response.ok) {
      return {
        ok: false,
        reason: "HTTP_ERROR",
        message: `Caption proxy returned HTTP ${response.status}.`
      };
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    const rawBody = await response.text();
    if (!rawBody.trim()) {
      return {
        ok: false,
        reason: "EMPTY",
        message: "Caption proxy returned an empty response."
      };
    }

    if (contentType.includes("application/json") || rawBody.trim().startsWith("{")) {
      try {
        const json = JSON.parse(rawBody);
        if (json && typeof json.error === "string" && json.error) {
          return { ok: false, reason: "PROXY_ERROR", message: json.error };
        }
        if (json && Array.isArray(json.cues) && json.cues.length > 0) {
          const lines = ["WEBVTT", ""];
          for (const cue of json.cues) {
            const start = Number(cue.start);
            const dur = Number(cue.dur);
            const txt = String(cue.text || "").trim();
            if (!Number.isFinite(start) || !txt) continue;
            const end = Number.isFinite(dur) && dur > 0 ? start + dur : start + 2.5;
            lines.push(`${formatVttTimestamp(start)} --> ${formatVttTimestamp(end)}`);
            lines.push(txt);
            lines.push("");
          }
          return { ok: true, rawTranscript: lines.join("\n") };
        }
        if (json && typeof json.transcript === "string" && json.transcript.trim()) {
          return { ok: true, rawTranscript: json.transcript };
        }
        return {
          ok: false,
          reason: "INVALID_PAYLOAD",
          message: "Proxy JSON did not include cues or transcript text."
        };
      } catch {
        return {
          ok: false,
          reason: "PARSE_ERROR",
          message: "Failed to parse JSON response from caption proxy."
        };
      }
    }

    return { ok: true, rawTranscript: rawBody };
  } catch (err) {
    if (err && err.name === "AbortError") {
      return {
        ok: false,
        reason: "TIMEOUT",
        message: "Caption proxy request timed out after 10 seconds."
      };
    }
    return {
      ok: false,
      reason: "NETWORK_ERROR",
      message: "Unable to reach caption proxy (CORS or network error). Paste transcript or upload .srt/.vtt."
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

const YT_ERROR_MESSAGES = Object.freeze({
  2: "Invalid YouTube video ID.",
  5: "HTML5 video playback error in browser.",
  100: "Video not found or set to private.",
  101: "The video owner disabled embedded playback. Please choose another video.",
  150: "The video owner disabled embedded playback. Please choose another video."
});

export class YouTubeSegmentPlayer {
  constructor({ hostEl, ownerId, mediaArbitrator, onSegmentEnd = null, onSegmentCancel = null, onStateChange = null, onError = null }) {
    this.hostEl = hostEl;
    this.ownerId = ownerId;
    this.mediaArbitrator = mediaArbitrator;
    this.onSegmentEnd = onSegmentEnd;
    this.onSegmentCancel = onSegmentCancel;
    this.onStateChange = onStateChange;
    this.onError = onError;

    this._player = null;
    this._ready = false;
    this._videoId = null;
    this._initPromise = null;
    this._segmentToken = 0;
    this._pollTimer = 0;
    this._loopTimer = 0;
    this._internalPause = false;
    this._internalPauseTimer = 0;
    this._activeSegment = null;
    this._lastSegment = null;
    this._destroyed = false;

    if (this.mediaArbitrator && this.ownerId) {
      this.mediaArbitrator.register(this.ownerId, () => this.pause());
    }
  }

  _isHostVisible() {
    return Boolean(this.hostEl && this.hostEl.offsetParent !== null && this.hostEl.clientWidth > 0);
  }

  _clearTimers() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = 0;
    }
    if (this._loopTimer) {
      clearTimeout(this._loopTimer);
      this._loopTimer = 0;
    }
  }

  _safePauseVideo() {
    if (this._player && this._ready && typeof this._player.pauseVideo === "function") {
      if (this._internalPauseTimer) {
        clearTimeout(this._internalPauseTimer);
      }
      this._internalPause = true;
      this._internalPauseTimer = setTimeout(() => {
        this._internalPause = false;
        this._internalPauseTimer = 0;
      }, 250);
      try {
        this._player.pauseVideo();
      } catch {
        this._internalPause = false;
        return;
      }
    }
  }

  _applyRate(rate) {
    if (!this._player || !this._ready || typeof this._player.setPlaybackRate !== "function") {
      return;
    }
    try {
      const targetRate = Number.isFinite(Number(rate)) ? Number(rate) : 1.0;
      if (typeof this._player.getAvailablePlaybackRates === "function") {
        const rates = this._player.getAvailablePlaybackRates();
        if (Array.isArray(rates) && rates.length > 0 && !rates.includes(targetRate)) {
          let closest = rates[0];
          let minDiff = Math.abs(closest - targetRate);
          for (const r of rates) {
            const diff = Math.abs(r - targetRate);
            if (diff < minDiff) {
              minDiff = diff;
              closest = r;
            }
          }
          this._player.setPlaybackRate(closest);
          return;
        }
      }
      this._player.setPlaybackRate(targetRate);
    } catch {
      return;
    }
  }

  async ensureReady(videoId) {
    if (this._destroyed) {
      throw new YouTubeLoadError("DESTROYED", "Player has been destroyed.");
    }
    const cleanId = extractYouTubeVideoId(videoId);
    if (!cleanId) {
      throw new YouTubeLoadError("INVALID_ID", "Invalid YouTube URL or 11-character video ID.");
    }
    if (!this._isHostVisible()) {
      throw new YouTubeLoadError("HIDDEN", "YouTube player container is hidden.");
    }

    if (this._player && this._ready) {
      if (this._videoId !== cleanId) {
        this.pause();
        this._videoId = cleanId;
        this._player.cueVideoById(cleanId);
      }
      return this._player;
    }

    if (this._initPromise) {
      await this._initPromise;
      if (this._player && this._ready && this._videoId !== cleanId) {
        this.pause();
        this._videoId = cleanId;
        this._player.cueVideoById(cleanId);
      }
      return this._player;
    }

    this._initPromise = (async () => {
      const YT = await loadYouTubeIframeApi();
      if (this._destroyed || !this._isHostVisible()) {
        throw new YouTubeLoadError("HIDDEN", "YouTube player container is hidden.");
      }

      if (this._player && typeof this._player.destroy === "function") {
        try {
          this._player.destroy();
        } catch {
          void 0;
        }
      }
      this._player = null;
      this._ready = false;
      this.hostEl.innerHTML = "";
      const slot = document.createElement("div");
      slot.className = "yt-iframe-slot";
      this.hostEl.appendChild(slot);

      const playerVars = {
        enablejsapi: 1,
        rel: 0,
        modestbranding: 1,
        cc_load_policy: 0,
        playsinline: 1
      };
      if (
        typeof window !== "undefined" &&
        (window.location.protocol === "http:" || window.location.protocol === "https:") &&
        typeof window.location.origin === "string" &&
        /^https?:\/\/[^/]+/i.test(window.location.origin)
      ) {
        playerVars.origin = window.location.origin;
      }

      this._videoId = cleanId;

      await new Promise((resolve, reject) => {
        let settled = false;
        const initTimeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            reject(new YouTubeLoadError("TIMEOUT", "YouTube player timed out while initializing."));
          }
        }, 12000);

        const applyIframeAllow = () => {
          const iframe = this._player?.getIframe?.();
          if (iframe) {
            iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture");
          }
        };

        try {
          this._player = new YT.Player(slot, {
            host: "https://www.youtube-nocookie.com",
            width: "100%",
            height: "100%",
            videoId: cleanId,
            playerVars,
            events: {
              onReady: () => {
                applyIframeAllow();
                if (!settled) {
                  settled = true;
                  clearTimeout(initTimeout);
                  this._ready = true;
                  resolve(this._player);
                }
              },
              onStateChange: (event) => this._handleStateChange(event),
              onError: (event) => {
                const code = Number(event?.data);
                const message = YT_ERROR_MESSAGES[code] || `YouTube player error (code ${code || "unknown"}).`;
                this.pause();
                if (!settled) {
                  settled = true;
                  clearTimeout(initTimeout);
                  reject(new YouTubeLoadError("PLAYER_ERROR", message));
                }
                if (typeof this.onError === "function") {
                  this.onError({ code, message });
                }
              }
            }
          });
          applyIframeAllow();
        } catch (err) {
          clearTimeout(initTimeout);
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      });

      return this._player;
    })().catch((err) => {
      this._initPromise = null;
      this._ready = false;
      throw err;
    });

    return this._initPromise;
  }

  _handleStateChange(event) {
    const state = event?.data;
    const playingState = window.YT?.PlayerState?.PLAYING ?? 1;
    const pausedState = window.YT?.PlayerState?.PAUSED ?? 2;
    const endedState = window.YT?.PlayerState?.ENDED ?? 0;

    const seg = this._activeSegment;
    if (state === playingState) {
      if (this._internalPauseTimer) {
        clearTimeout(this._internalPauseTimer);
        this._internalPauseTimer = 0;
      }
      this._internalPause = false;
      if (seg && seg.token === this._segmentToken) {
        this._applyRate(seg.rate);
        if (seg.playingSinceMs === 0) {
          seg.playingSinceMs = performance.now();
        }
      } else if (this.mediaArbitrator && this.ownerId) {
        this.mediaArbitrator.claim(this.ownerId);
      }
    } else if (
      state === pausedState &&
      !this._internalPause &&
      seg &&
      seg.token === this._segmentToken &&
      seg.playingSinceMs > 0
    ) {
      const token = seg.token;
      this._segmentToken += 1;
      this._clearTimers();
      this._activeSegment = null;
      if (typeof this.onSegmentCancel === "function") {
        this.onSegmentCancel({ token });
      }
      if (typeof this.onSegmentEnd === "function") {
        this.onSegmentEnd({ token, cancelled: true });
      }
    } else if (state === endedState && seg && seg.token === this._segmentToken) {
      this._clearTimers();
      const token = seg.token;
      if (seg.loop) {
        this._loopTimer = setTimeout(() => {
          this._loopTimer = 0;
          if (token === this._segmentToken) {
            this.playSegment(seg.startSec, seg.endSec, { rate: seg.rate, loop: true });
          }
        }, 450);
      } else {
        this._activeSegment = null;
        if (typeof this.onSegmentEnd === "function") {
          this.onSegmentEnd({ token });
        }
      }
    }

    if (typeof this.onStateChange === "function") {
      this.onStateChange(state);
    }
  }

  playSegment(startSec, endSec, { rate = 1.0, loop = false } = {}) {
    this._segmentToken += 1;
    const token = this._segmentToken;
    this._clearTimers();
    if (this._internalPauseTimer) {
      clearTimeout(this._internalPauseTimer);
      this._internalPauseTimer = 0;
    }
    this._internalPause = false;

    if (this.mediaArbitrator && this.ownerId) {
      this.mediaArbitrator.claim(this.ownerId);
    }

    if (!this._player || !this._ready) {
      return false;
    }

    const safeStart = Math.max(0, Number(startSec) || 0);
    const safeEnd = Math.max(safeStart + 0.3, Number(endSec) || safeStart + 1.0);
    const safeRate = Number.isFinite(Number(rate)) ? Number(rate) : 1.0;

    const seg = {
      startSec: safeStart,
      endSec: safeEnd,
      rate: safeRate,
      loop: Boolean(loop),
      token,
      hasEnteredWindow: false,
      playingSinceMs: 0
    };

    this._activeSegment = seg;
    this._lastSegment = seg;

    try {
      this._applyRate(safeRate);
      this._player.seekTo(safeStart, true);
      this._player.playVideo();
    } catch {
      this._activeSegment = null;
      return false;
    }

    const playingState = window.YT?.PlayerState?.PLAYING ?? 1;
    this._pollTimer = setInterval(() => {
      if (token !== this._segmentToken || this._activeSegment !== seg || !this._player || !this._ready) {
        clearInterval(this._pollTimer);
        this._pollTimer = 0;
        return;
      }

      let playerState;
      let t;
      try {
        playerState = this._player.getPlayerState();
        t = Number(this._player.getCurrentTime());
      } catch {
        return;
      }

      if (playerState !== playingState || !Number.isFinite(t)) {
        return;
      }

      if (t >= seg.startSec - 0.6 && t < seg.endSec - 0.08) {
        seg.hasEnteredWindow = true;
      }

      const fallbackReached =
        seg.playingSinceMs > 0 &&
        performance.now() - seg.playingSinceMs > 1200 &&
        t >= seg.endSec;

      if ((seg.hasEnteredWindow && t >= seg.endSec - 0.05) || fallbackReached) {
        clearInterval(this._pollTimer);
        this._pollTimer = 0;

        if (seg.loop) {
          this._safePauseVideo();
          this._loopTimer = setTimeout(() => {
            this._loopTimer = 0;
            if (token === this._segmentToken) {
              this.playSegment(seg.startSec, seg.endSec, { rate: seg.rate, loop: true });
            }
          }, 450);
        } else {
          this._safePauseVideo();
          this._activeSegment = null;
          if (typeof this.onSegmentEnd === "function") {
            this.onSegmentEnd({ token });
          }
        }
      }
    }, 50);

    return true;
  }

  replaySegment(overrideRate = null) {
    const seg = this._activeSegment || this._lastSegment;
    if (!seg) return false;
    return this.playSegment(seg.startSec, seg.endSec, {
      rate: overrideRate ?? seg.rate,
      loop: seg.loop
    });
  }

  updateActiveSegment({ startSec, endSec, loop } = {}) {
    const targets = [];
    if (this._activeSegment) targets.push(this._activeSegment);
    if (this._lastSegment && this._lastSegment !== this._activeSegment) {
      targets.push(this._lastSegment);
    }
    for (const seg of targets) {
      if (startSec !== undefined && Number.isFinite(Number(startSec))) {
        seg.startSec = Math.max(0, Number(startSec));
      }
      if (endSec !== undefined && Number.isFinite(Number(endSec))) {
        seg.endSec = Math.max(seg.startSec + 0.3, Number(endSec));
      } else if (seg.endSec < seg.startSec + 0.3) {
        seg.endSec = seg.startSec + 0.3;
      }
      if (typeof loop === "boolean") {
        seg.loop = loop;
        if (!loop && this._loopTimer && seg === this._activeSegment) {
          clearTimeout(this._loopTimer);
          this._loopTimer = 0;
          this._activeSegment = null;
          if (typeof this.onSegmentEnd === "function") {
            this.onSegmentEnd({ token: seg.token });
          }
        }
      }
    }
  }

  pause() {
    this._segmentToken += 1;
    this._clearTimers();
    this._activeSegment = null;
    this._safePauseVideo();
  }

  pauseAndSettle(delayMs = 120) {
    this.pause();
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, delayMs)));
  }

  setRate(rate) {
    const safeRate = Number.isFinite(Number(rate)) ? Number(rate) : 1.0;
    if (this._activeSegment) {
      this._activeSegment.rate = safeRate;
    }
    if (this._lastSegment) {
      this._lastSegment.rate = safeRate;
    }
    this._applyRate(safeRate);
  }

  destroy() {
    this._destroyed = true;
    this.pause();
    if (this._internalPauseTimer) {
      clearTimeout(this._internalPauseTimer);
      this._internalPauseTimer = 0;
    }
    this._internalPause = false;
    if (this.mediaArbitrator && this.ownerId) {
      this.mediaArbitrator.unregister(this.ownerId);
    }
    if (this._player && typeof this._player.destroy === "function") {
      try {
        this._player.destroy();
      } catch {
        void 0;
      }
    }
    this._player = null;
    this._ready = false;
    this._initPromise = null;
    this._activeSegment = null;
    this._lastSegment = null;
    if (this.hostEl) {
      this.hostEl.innerHTML = "";
    }
  }
}
