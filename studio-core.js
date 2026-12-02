export const SETTINGS_KEY = "speakclear_settings_v1";

export const INFERENCE_TIMEOUT_MS = Object.freeze({
  word: 25000,
  sentence: 45000,
  full: 90000
});

export const APP_STATE = Object.freeze({
  MODEL_LOADING: "MODEL_LOADING",
  IDLE: "IDLE",
  RECORDING_FULL: "RECORDING_FULL",
  RECORDING_SENTENCE: "RECORDING_SENTENCE",
  RECORDING_WORD: "RECORDING_WORD",
  PROCESSING: "PROCESSING"
});

export const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 50;

export function safeStorageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeStorageRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    return;
  }
}

export function formatTimer(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(total / 60)).padStart(2, "0");
  const secs = String(total % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function classifyWpmPace(wpm) {
  if (!Number.isFinite(wpm) || wpm <= 0) {
    return { label: "Ready", className: "pace-neutral" };
  }
  if (wpm < 105) {
    return { label: "Slow", className: "pace-slow" };
  }
  if (wpm <= 155) {
    return { label: "Natural", className: "pace-natural" };
  }
  return { label: "Fast", className: "pace-fast" };
}

export function statusBadgeMeta(status, score) {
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

export class MediaArbitrator {
  constructor() {
    this._owners = new Map();
  }

  register(ownerId, stopFn) {
    if (!ownerId || typeof stopFn !== "function") return;
    this._owners.set(ownerId, { ownerId, stopFn });
  }

  unregister(ownerId) {
    this._owners.delete(ownerId);
  }

  claim(ownerId) {
    for (const [id, entry] of [...this._owners.entries()]) {
      if (id !== ownerId) {
        try {
          entry.stopFn();
        } catch {
          continue;
        }
      }
    }
  }

  stopAll() {
    for (const entry of [...this._owners.values()]) {
      try {
        entry.stopFn();
      } catch {
        continue;
      }
    }
  }
}

export class SpeechManager {
  constructor({ onVoicesUpdated = null, mediaArbitrator = null, ownerId = "tts" } = {}) {
    this.voices = [];
    this.preferredVoiceName = "";
    this.selectedVoice = null;
    this._speakSeq = 0;
    this._activeUtterance = null;
    this._activeResolver = null;
    this._onVoicesUpdated = onVoicesUpdated;
    this.mediaArbitrator = mediaArbitrator;
    this.ownerId = ownerId;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      this._refreshVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        this._refreshVoices();
        if (typeof this._onVoicesUpdated === "function") {
          this._onVoicesUpdated(this.getEnglishVoices());
        }
      };
    }
  }

  get supported() {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  getEnglishVoices() {
    return this.voices.filter((v) => /^en\b/i.test(v.lang));
  }

  setPreferredVoiceName(name) {
    this.preferredVoiceName = String(name || "");
    this.selectedVoice = this._pickBestVoice(this.voices);
  }

  _refreshVoices() {
    if (!this.supported) return;
    this.voices = window.speechSynthesis.getVoices() || [];
    this.selectedVoice = this._pickBestVoice(this.voices);
  }

  _pickBestVoice(voices) {
    if (!voices || voices.length === 0) return null;
    if (this.preferredVoiceName) {
      const exact = voices.find((v) => v.name === this.preferredVoiceName);
      if (exact) return exact;
    }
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
    if (this._activeResolver) {
      const resolve = this._activeResolver;
      this._activeResolver = null;
      resolve(false);
    }
    if (this.supported) {
      window.speechSynthesis.cancel();
    }
  }

  async speak(text, rate = 1.0) {
    if (!this.supported || !text) {
      return false;
    }
    if (this.mediaArbitrator) {
      this.mediaArbitrator.claim(this.ownerId);
    }
    this.stop();
    const seq = ++this._speakSeq;
    await new Promise((resolve) => setTimeout(resolve, 35));
    if (seq !== this._speakSeq) {
      return false;
    }

    if (!this.selectedVoice) {
      this._refreshVoices();
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (completed) => {
        if (settled) return;
        settled = true;
        clearTimeout(safetyTimeout);
        if (this._activeResolver === finish) {
          this._activeResolver = null;
        }
        resolve(completed);
      };

      const estimatedMs = Math.max(4000, Math.round((text.length * 95) / Math.max(0.5, rate)) + 2500);
      const safetyTimeout = setTimeout(() => finish(true), estimatedMs);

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
      this._activeResolver = finish;

      utterance.onend = () => {
        if (this._activeUtterance === utterance) {
          this._activeUtterance = null;
        }
        finish(seq === this._speakSeq);
      };
      utterance.onerror = () => {
        if (this._activeUtterance === utterance) {
          this._activeUtterance = null;
        }
        finish(false);
      };

      window.speechSynthesis.speak(utterance);
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    });
  }
}

export class WhisperClient {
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
    this.modelKey = "tiny";
    this.backend = "Initializing";
    this._createWorker();
  }

  _createWorker() {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        this.worker = null;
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

  init(modelKey = this.modelKey) {
    this.modelKey = modelKey === "base" ? "base" : "tiny";
    this.ready = false;
    this.fileProgress.clear();
    if (!this.worker) {
      this._createWorker();
    }
    this.worker.postMessage({ type: "INIT", modelKey: this.modelKey });
  }

  switchModel(modelKey) {
    const targetKey = modelKey === "base" ? "base" : "tiny";
    this.cancelPending("Model switched");
    this.modelKey = targetKey;
    this.ready = false;
    this.fileProgress.clear();
    this._createWorker();
    this.onRecovering("Switching model...");
    this.init(targetKey);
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
      this.backend = msg.backend || "WASM";
      this.modelKey = msg.modelKey || this.modelKey;
      this.onReady({ backend: this.backend, modelKey: this.modelKey });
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
    if (this.worker && this.pending.size > 0) {
      try {
        this.worker.postMessage({
          type: "CANCEL_ALL",
          upToRequestId: this.nextRequestId - 1
        });
        for (const reqId of this.pending.keys()) {
          this.worker.postMessage({ type: "CANCEL", requestId: reqId });
        }
      } catch {
        this.pending.clear();
      }
    }
    this._failAllPending(new Error(reason));
  }

  _recoverStalledWorker() {
    this.ready = false;
    this.fileProgress.clear();
    this._createWorker();
    this.onRecovering("Recovering Whisper AI...");
    this.init(this.modelKey);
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

export class WaveformRenderer {
  constructor(canvas, barCount = 32) {
    this.canvas = canvas;
    this.barCount = barCount;
    this.smoothed = new Float32Array(barCount);
    this._baseCssWidth = Number(canvas?.getAttribute("width")) || canvas?.width || 160;
    this._baseCssHeight = Number(canvas?.getAttribute("height")) || canvas?.height || 28;
  }

  draw(freqData, level = 0, { darkSurface = false } = {}) {
    if (!this.canvas) return;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;

    const cssWidth = this.canvas.clientWidth > 0 ? this.canvas.clientWidth : this._baseCssWidth;
    const cssHeight = this.canvas.clientHeight > 0 ? this.canvas.clientHeight : this._baseCssHeight;
    const dpr = typeof window !== "undefined" ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1;
    const targetW = Math.max(1, Math.round(cssWidth * dpr));
    const targetH = Math.max(1, Math.round(cssHeight * dpr));

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const width = cssWidth;
    const height = cssHeight;
    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = darkSurface ? "#1e293b" : (document.documentElement.dataset.theme === "dark" ? "#1e293b" : "#e2e8f0");
    ctx.fillRect(0, 0, width, height);

    const bars = this.barCount;
    const gap = Math.max(2, Math.floor(width / (bars * 3.8)));
    const barWidth = Math.max(2, (width - gap * (bars + 1)) / bars);
    const hasBins = freqData && freqData.length > 0 && level > 0.002;
    const usefulBins = hasBins ? Math.min(freqData.length, Math.max(bars, Math.floor(freqData.length * 0.72))) : 0;

    for (let i = 0; i < bars; i++) {
      let target = 0;
      if (hasBins) {
        const binIdx = Math.min(
          usefulBins - 1,
          Math.floor((i / bars) * usefulBins)
        );
        const binVal = freqData[binIdx] / 255;
        target = Math.max(binVal, level * 0.42);
      }
      const prev = this.smoothed[i];
      const next = target > prev ? prev * 0.35 + target * 0.65 : prev * 0.8 + target * 0.2;
      this.smoothed[i] = next < 0.004 ? 0 : next;

      const x = gap + i * (barWidth + gap);
      const norm = Math.min(1, this.smoothed[i]);
      const minH = Math.max(3, height * 0.14);
      const barHeight = Math.round(minH + norm * (height * 0.8 - minH));
      const y = Math.round((height - barHeight) / 2);

      if (norm > 0.76) {
        ctx.fillStyle = "#ef4444";
      } else if (norm > 0.45) {
        ctx.fillStyle = "#f59e0b";
      } else if (norm > 0.06) {
        ctx.fillStyle = "#10b981";
      } else {
        ctx.fillStyle = darkSurface || document.documentElement.dataset.theme === "dark" ? "#334155" : "#cbd5e1";
      }

      if (typeof ctx.roundRect === "function") {
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, Math.min(barWidth / 2, 3));
        ctx.fill();
      } else {
        ctx.fillRect(x, y, barWidth, barHeight);
      }
    }
  }

  reset(darkSurface = false) {
    this.smoothed.fill(0);
    this.draw(null, 0, { darkSurface });
  }
}

export class ConfettiBurst {
  constructor(canvas) {
    this.canvas = canvas;
    this.rafId = 0;
    this.particles = [];
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.particles = [];
    if (this.canvas) {
      const ctx = this.canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
    }
  }

  launch() {
    if (!this.canvas) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    this.stop();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;

    const colors = ["#22c55e", "#3b82f6", "#f59e0b", "#10b981", "#a855f7", "#ef4444"];
    const count = 88;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.4;
      const speed = 7 + Math.random() * 10;
      this.particles.push({
        x: w * (0.25 + Math.random() * 0.5),
        y: h * 0.55,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3,
        size: 5 + Math.random() * 6,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.25,
        alpha: 1
      });
    }

    const tick = () => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      let alive = 0;
      for (const p of this.particles) {
        p.vy += 0.28;
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        if (p.y > h * 0.72) {
          p.alpha -= 0.024;
        }
        if (p.alpha > 0.02 && p.y < h + 30) {
          alive += 1;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
          ctx.restore();
        }
      }
      ctx.restore();

      if (alive > 0) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.stop();
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }
}
