const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4"
];

const TARGET_SAMPLE_RATE = 16000;
const MIN_DURATION_MS = 200;
const MIN_BLOB_BYTES = 500;
const SILENCE_PEAK_THRESHOLD = 0.008;
const TRIM_AMPLITUDE_THRESHOLD = 0.015;
const TRIM_MARGIN_MS = 120;
const NORMALIZE_TARGET_PEAK = 0.9;
const NORMALIZE_MAX_GAIN = 12;

export class AudioValidationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AudioValidationError";
    this.code = code;
  }
}

export function revokeAudioUrl(url) {
  if (typeof url === "string" && url.startsWith("blob:")) {
    URL.revokeObjectURL(url);
  }
}

export class AudioCaptureManager {
  constructor() {
    this._session = null;
  }

  static getSupportedMimeType() {
    if (typeof MediaRecorder === "undefined") {
      return "";
    }
    if (typeof MediaRecorder.isTypeSupported !== "function") {
      return "";
    }
    for (const candidate of MIME_CANDIDATES) {
      if (MediaRecorder.isTypeSupported(candidate)) {
        return candidate;
      }
    }
    return "";
  }

  get isRecording() {
    return Boolean(this._session && !this._session.aborted && !this._session.stopping);
  }

  get hasActiveSession() {
    return Boolean(this._session);
  }

  async start({ onLevel = null, onTick = null } = {}) {
    if (this._session) {
      await this.abort();
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      throw new AudioValidationError(
        "UNSUPPORTED",
        "Microphone capture is not supported in this browser or context. Use http://localhost or HTTPS."
      );
    }
    if (typeof MediaRecorder === "undefined") {
      throw new AudioValidationError("UNSUPPORTED", "MediaRecorder is not supported in this browser.");
    }

    let stream = null;
    let audioCtx = null;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
    } catch (err) {
      if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
        throw new AudioValidationError(
          "PERMISSION_DENIED",
          "Microphone permission was denied. Please allow microphone access in your browser."
        );
      }
      if (err && (err.name === "NotFoundError" || err.name === "DevicesNotFoundError")) {
        throw new AudioValidationError(
          "NO_MICROPHONE",
          "No microphone was found. Please connect a microphone and try again."
        );
      }
      throw new AudioValidationError(
        "MIC_ERROR",
        `Unable to access microphone: ${err?.message || "Unknown device error"}`
      );
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        throw new Error("AudioContext is not available in this browser.");
      }
      audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const mimeType = AudioCaptureManager.getSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      const chunks = [];
      const session = {
        stream,
        audioCtx,
        source,
        analyser,
        recorder,
        mimeType: recorder.mimeType || mimeType || "audio/webm",
        chunks,
        startTimeMs: performance.now(),
        rafId: 0,
        timerInterval: 0,
        aborted: false,
        stopping: false,
        onLevel,
        onTick,
        stopPromise: null
      };

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        if (!session.stopping && !session.aborted) {
          this._stopCaptureHardware(session);
        }
      };

      const timeData = new Uint8Array(analyser.fftSize);
      const updateMeter = () => {
        if (session.aborted || session.stopping) {
          return;
        }
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const sample = (timeData[i] - 128) / 128;
          sumSq += sample * sample;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const normalized = Math.min(1, Math.sqrt(rms) * 1.45);
        if (typeof onLevel === "function") {
          onLevel(normalized);
        }
        if (typeof onTick === "function") {
          onTick((performance.now() - session.startTimeMs) / 1000);
        }
        session.rafId = requestAnimationFrame(updateMeter);
      };

      recorder.start();
      session.startTimeMs = performance.now();
      session.rafId = requestAnimationFrame(updateMeter);
      session.timerInterval = setInterval(() => {
        if (!session.aborted && !session.stopping && typeof onTick === "function") {
          onTick((performance.now() - session.startTimeMs) / 1000);
        }
      }, 250);
      this._session = session;
    } catch (err) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors.
        }
      });
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
      }
      throw new AudioValidationError(
        "INIT_FAILED",
        `Failed to initialize audio capture: ${err?.message || "Unknown error"}`
      );
    }
  }

  async stop({ padSilenceMs = 0 } = {}) {
    const session = this._session;
    if (!session) {
      throw new AudioValidationError("NOT_RECORDING", "No active recording session.");
    }
    if (session.stopping && session.stopPromise) {
      return session.stopPromise;
    }

    session.stopping = true;
    const stopTask = (async () => {
      try {
        const stopWait = new Promise((resolve, reject) => {
          const { recorder } = session;
          if (!recorder || recorder.state === "inactive") {
            resolve();
            return;
          }
          let settled = false;
          const finish = (fn, arg) => {
            if (settled) return;
            settled = true;
            clearTimeout(stopTimeout);
            fn(arg);
          };
          const stopTimeout = setTimeout(() => {
            finish(resolve);
          }, 4000);
          recorder.onstop = () => finish(resolve);
          recorder.onerror = (event) => {
            finish(reject, event?.error || new Error("MediaRecorder stopped with an error."));
          };
          try {
            recorder.stop();
          } catch (err) {
            finish(reject, err);
          }
        });

        await stopWait;
        await this._stopCaptureHardware(session);
        const durationMs = performance.now() - session.startTimeMs;
        if (session.aborted) {
          return null;
        }

        const blob = new Blob(session.chunks, { type: session.mimeType });
        if (durationMs < MIN_DURATION_MS || blob.size < MIN_BLOB_BYTES) {
          throw new AudioValidationError(
            "TOO_SHORT",
            "Recording was too short. Hold and speak clearly."
          );
        }

        return await this._processBlob(blob, { padSilenceMs, session });
      } finally {
        await this._cleanupSession(session);
      }
    })();

    session.stopPromise = stopTask;
    return stopTask;
  }

  async abort() {
    const session = this._session;
    if (!session) {
      return;
    }
    session.aborted = true;
    if (session.recorder && session.recorder.state !== "inactive") {
      try {
        session.recorder.onstop = null;
        session.recorder.onerror = null;
        session.recorder.stop();
      } catch {
        // Ignore stop error during forced abort.
      }
    }
    await this._cleanupSession(session);
  }

  async _stopCaptureHardware(session) {
    if (!session) return;
    if (session.rafId) {
      try {
        cancelAnimationFrame(session.rafId);
      } catch {
        // Ignore RAF cancel error.
      }
      session.rafId = 0;
    }
    if (session.timerInterval) {
      try {
        clearInterval(session.timerInterval);
      } catch {
        // Ignore interval clear error.
      }
      session.timerInterval = 0;
    }
    if (typeof session.onLevel === "function") {
      try {
        session.onLevel(0);
      } catch {
        // Ignore callback error.
      }
    }
    if (session.stream) {
      try {
        session.stream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // Ignore track stop error.
          }
        });
      } catch {
        // Ignore stream cleanup error.
      }
      session.stream = null;
    }
    if (session.source) {
      try {
        session.source.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      session.source = null;
    }
    if (session.analyser) {
      try {
        session.analyser.disconnect();
      } catch {
        // Ignore analyser disconnect error.
      }
      session.analyser = null;
    }
    if (session.audioCtx) {
      const ctx = session.audioCtx;
      session.audioCtx = null;
      await ctx.close().catch(() => {});
    }
  }

  async _cleanupSession(session) {
    await this._stopCaptureHardware(session);
    if (this._session === session) {
      this._session = null;
    }
  }

  async _processBlob(blob, { padSilenceMs = 0, session }) {
    const arrayBuffer = await blob.arrayBuffer();
    if (session.aborted) {
      return null;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new AudioValidationError("UNSUPPORTED", "AudioContext is not supported in this browser.");
    }
    const decodeCtx = new AudioCtx();
    let audioBuffer;
    try {
      if (decodeCtx.state === "suspended") {
        await decodeCtx.resume();
      }
      audioBuffer = await decodeCtx.decodeAudioData(arrayBuffer);
    } catch {
      throw new AudioValidationError("EMPTY_AUDIO", "No valid audio captured.");
    } finally {
      await decodeCtx.close().catch(() => {});
    }

    if (session.aborted) {
      return null;
    }

    if (!audioBuffer || audioBuffer.duration <= 0.05 || audioBuffer.length === 0) {
      throw new AudioValidationError("EMPTY_AUDIO", "No audio captured.");
    }

    const mono = this._downmixToMono(audioBuffer);
    const resampled = await this._resampleTo16kHz(mono, audioBuffer.sampleRate, audioBuffer.duration);
    if (session.aborted) {
      return null;
    }

    const dcCleaned = this._removeDcAndValidate(resampled);
    const trimmed = this._trimSilence(dcCleaned);
    const normalized = this._normalizePeak(trimmed);
    const float32Audio = padSilenceMs > 0
      ? this._padSilence(normalized, padSilenceMs)
      : normalized;

    const audioUrl = URL.createObjectURL(blob);
    return {
      blob,
      audioUrl,
      float32Audio,
      durationSec: audioBuffer.duration
    };
  }

  _downmixToMono(audioBuffer) {
    const { numberOfChannels, length } = audioBuffer;
    const mono = new Float32Array(length);
    if (numberOfChannels <= 1) {
      mono.set(audioBuffer.getChannelData(0));
      return mono;
    }
    for (let ch = 0; ch < numberOfChannels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] += channelData[i];
      }
    }
    const inv = 1 / numberOfChannels;
    for (let i = 0; i < length; i++) {
      mono[i] *= inv;
    }
    return mono;
  }

  async _resampleTo16kHz(mono, sourceSampleRate, durationSec) {
    if (sourceSampleRate === TARGET_SAMPLE_RATE) {
      return new Float32Array(mono);
    }
    const targetLength = Math.max(1, Math.ceil(durationSec * TARGET_SAMPLE_RATE));
    const offlineCtx = new OfflineAudioContext(1, targetLength, TARGET_SAMPLE_RATE);
    const buffer = offlineCtx.createBuffer(1, mono.length, sourceSampleRate);
    buffer.copyToChannel(mono, 0);
    const source = offlineCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(offlineCtx.destination);
    source.start(0);
    const rendered = await offlineCtx.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  }

  _removeDcAndValidate(samples) {
    const len = samples.length;
    if (len === 0) {
      throw new AudioValidationError("EMPTY_AUDIO", "No audio captured.");
    }
    let sum = 0;
    for (let i = 0; i < len; i++) {
      sum += samples[i];
    }
    const mean = sum / len;

    const output = new Float32Array(len);
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < len; i++) {
      const val = samples[i] - mean;
      output[i] = val;
      const abs = Math.abs(val);
      if (abs > peak) {
        peak = abs;
      }
      sumSq += val * val;
    }
    const rms = Math.sqrt(sumSq / len);

    if (peak < SILENCE_PEAK_THRESHOLD || rms === 0) {
      throw new AudioValidationError(
        "SILENT_AUDIO",
        "No speech detected. Please check your microphone and speak louder."
      );
    }
    return output;
  }

  _trimSilence(samples) {
    const len = samples.length;
    let firstSpeech = -1;
    let lastSpeech = -1;

    for (let i = 0; i < len; i++) {
      if (Math.abs(samples[i]) >= TRIM_AMPLITUDE_THRESHOLD) {
        firstSpeech = i;
        break;
      }
    }
    if (firstSpeech === -1) {
      return samples;
    }
    for (let i = len - 1; i >= firstSpeech; i--) {
      if (Math.abs(samples[i]) >= TRIM_AMPLITUDE_THRESHOLD) {
        lastSpeech = i;
        break;
      }
    }

    const marginSamples = Math.round((TRIM_MARGIN_MS / 1000) * TARGET_SAMPLE_RATE);
    const startIdx = Math.max(0, firstSpeech - marginSamples);
    const endIdx = Math.min(len, lastSpeech + 1 + marginSamples);
    return samples.subarray(startIdx, endIdx);
  }

  _normalizePeak(samples) {
    const len = samples.length;
    let peak = 0;
    for (let i = 0; i < len; i++) {
      const abs = Math.abs(samples[i]);
      if (abs > peak) {
        peak = abs;
      }
    }
    if (peak <= 0) {
      return new Float32Array(samples);
    }
    const gain = Math.min(NORMALIZE_MAX_GAIN, NORMALIZE_TARGET_PEAK / peak);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const scaled = samples[i] * gain;
      out[i] = scaled > 1 ? 1 : scaled < -1 ? -1 : scaled;
    }
    return out;
  }

  _padSilence(samples, padMs) {
    const padSamples = Math.round((padMs / 1000) * TARGET_SAMPLE_RATE);
    if (padSamples <= 0) {
      return samples;
    }
    const padded = new Float32Array(padSamples + samples.length + padSamples);
    padded.set(samples, padSamples);
    return padded;
  }
}
