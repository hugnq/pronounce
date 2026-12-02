const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4"
];

const TARGET_SAMPLE_RATE = 16000;
const CAPTURE_SAMPLE_RATE = 48000;
const MIN_DURATION_MS = 200;
const MIN_BLOB_BYTES = 500;
const MIN_PEAK_FLOOR = 0.008;
const FRAME_MS = 20;
const FRAME_SAMPLES = Math.round((FRAME_MS / 1000) * TARGET_SAMPLE_RATE);
const PRE_HANGOVER_MS = 180;
const POST_HANGOVER_MS = 220;
const LONG_PAUSE_FRAMES = Math.round(1500 / FRAME_MS);
const NORMALIZE_TARGET_PEAK = 0.9;
const NORMALIZE_MAX_GAIN = 12;
const RNNOISE_LOAD_TIMEOUT_MS = 2500;

const RNNOISE_ESM_URL = "https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor/+esm";
const RNNOISE_WORKLET_URLS = [
  "https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor/dist/rnnoise/workletProcessor.js",
  "https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js"
];
const RNNOISE_WASM_CANDIDATES = [
  {
    url: "https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor/dist/rnnoise.wasm",
    simdUrl: "https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor/dist/rnnoise_simd.wasm"
  },
  {
    url: "https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor/rnnoise.wasm",
    simdUrl: "https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm"
  }
];

const FALLBACK_GATE_PROCESSOR_CODE = `
class SpeakClearNoiseGateProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.noiseFloor = 0.002;
    this.env = 0;
    this.gain = 1;
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) {
      return true;
    }
    const chIn = input[0];
    const chOut = output[0];
    if (!chIn || !chOut) {
      return true;
    }
    let sumSq = 0;
    for (let i = 0; i < chIn.length; i++) {
      const s = chIn[i];
      sumSq += s * s;
    }
    const blockRms = Math.sqrt(sumSq / chIn.length);
    if (blockRms < this.noiseFloor) {
      this.noiseFloor = this.noiseFloor * 0.98 + blockRms * 0.02;
    } else {
      this.noiseFloor = this.noiseFloor * 0.9995 + blockRms * 0.0005;
    }
    const threshold = Math.max(0.003, this.noiseFloor * 2.4);
    const atk = 0.25;
    const rel = 0.012;
    for (let i = 0; i < chIn.length; i++) {
      const absSample = Math.abs(chIn[i]);
      const coeff = absSample > this.env ? atk : rel;
      this.env += (absSample - this.env) * coeff;
      const targetGain = this.env >= threshold
        ? 1
        : Math.max(0.18, Math.pow(this.env / threshold, 1.4));
      this.gain += (targetGain - this.gain) * (targetGain > this.gain ? 0.35 : 0.015);
      chOut[i] = chIn[i] * this.gain;
    }
    for (let ch = 1; ch < output.length; ch++) {
      const extraOut = output[ch];
      if (extraOut) {
        extraOut.set(chOut);
      }
    }
    return true;
  }
}
registerProcessor("speakclear-noise-gate", SpeakClearNoiseGateProcessor);
`;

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

function withTimeout(promise, timeoutMs) {
  let timerId = 0;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      reject(new Error("Timed out loading audio processor."));
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timerId);
  });
}

async function fetchFirstText(urls) {
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (res && res.ok) {
        return await res.text();
      }
    } catch {
      continue;
    }
  }
  throw new Error("Unable to fetch RNNoise worklet module.");
}

async function addWorkletFromCode(audioCtx, code) {
  const blob = new Blob([code], { type: "application/javascript" });
  const blobUrl = URL.createObjectURL(blob);
  try {
    await audioCtx.audioWorklet.addModule(blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export class AudioCaptureManager {
  constructor() {
    this._session = null;
    this._rnnoiseAssets = null;
    this._rnnoiseLoadPromise = null;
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

  async _ensureRnnoiseAssets() {
    if (this._rnnoiseAssets) {
      return this._rnnoiseAssets;
    }
    if (!this._rnnoiseLoadPromise) {
      this._rnnoiseLoadPromise = withTimeout(
        (async () => {
          const mod = await import(RNNOISE_ESM_URL);
          const { RnnoiseWorkletNode, loadRnnoise } = mod || {};
          if (typeof RnnoiseWorkletNode !== "function" || typeof loadRnnoise !== "function") {
            throw new Error("RNNoise module exports unavailable.");
          }
          const workletCode = await fetchFirstText(RNNOISE_WORKLET_URLS);
          let wasmBinary = null;
          for (const candidate of RNNOISE_WASM_CANDIDATES) {
            try {
              wasmBinary = await loadRnnoise(candidate);
              if (wasmBinary) {
                break;
              }
            } catch {
              continue;
            }
          }
          if (!wasmBinary) {
            throw new Error("RNNoise WASM binary failed to load.");
          }
          const assets = { RnnoiseWorkletNode, workletCode, wasmBinary };
          this._rnnoiseAssets = assets;
          return assets;
        })(),
        RNNOISE_LOAD_TIMEOUT_MS
      ).catch((err) => {
        this._rnnoiseLoadPromise = null;
        throw err;
      });
    }
    return this._rnnoiseLoadPromise;
  }

  warmupNoiseFilter() {
    this._ensureRnnoiseAssets().catch(() => {});
  }

  async _createNoiseSuppressionNode(audioCtx) {
    if (!audioCtx.audioWorklet || typeof AudioWorkletNode === "undefined") {
      return { node: null, mode: "dsp-only" };
    }

    try {
      const assets = await this._ensureRnnoiseAssets();
      await addWorkletFromCode(audioCtx, assets.workletCode);
      const rnnoiseNode = new assets.RnnoiseWorkletNode(audioCtx, {
        wasmBinary: assets.wasmBinary,
        maxChannels: 1
      });
      return { node: rnnoiseNode, mode: "rnnoise" };
    } catch {
      try {
        await addWorkletFromCode(audioCtx, FALLBACK_GATE_PROCESSOR_CODE);
        const gateNode = new AudioWorkletNode(audioCtx, "speakclear-noise-gate", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1]
        });
        return { node: gateNode, mode: "spectral-gate" };
      } catch {
        return { node: null, mode: "dsp-only" };
      }
    }
  }

  async start({
    onLevel = null,
    onSpectrum = null,
    onTick = null,
    aiNoiseFilter = true
  } = {}) {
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
          noiseSuppression: false,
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

      try {
        audioCtx = new AudioCtx({ sampleRate: CAPTURE_SAMPLE_RATE });
      } catch {
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const highpass = audioCtx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 90;
      highpass.Q.value = 0.7;

      const lowpass = audioCtx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 7500;
      lowpass.Q.value = 0.7;

      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 12;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.15;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(compressor);

      let noiseNode = null;
      let noiseMode = "dsp-only";
      if (aiNoiseFilter) {
        const layer2 = await this._createNoiseSuppressionNode(audioCtx);
        noiseNode = layer2.node;
        noiseMode = layer2.mode;
      }

      const tailNode = noiseNode || compressor;
      if (noiseNode) {
        compressor.connect(noiseNode);
      }

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      tailNode.connect(analyser);

      let destination = null;
      let recordStream = stream;
      if (typeof audioCtx.createMediaStreamDestination === "function") {
        destination = audioCtx.createMediaStreamDestination();
        tailNode.connect(destination);
        if (destination.stream && destination.stream.getAudioTracks().length > 0) {
          recordStream = destination.stream;
        }
      }

      const mimeType = AudioCaptureManager.getSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(recordStream, { mimeType })
        : new MediaRecorder(recordStream);

      const chunks = [];
      const session = {
        stream,
        audioCtx,
        source,
        highpass,
        lowpass,
        compressor,
        noiseNode,
        noiseMode,
        analyser,
        destination,
        recorder,
        mimeType: recorder.mimeType || mimeType || "audio/webm",
        chunks,
        startTimeMs: performance.now(),
        rafId: 0,
        timerInterval: 0,
        aborted: false,
        stopping: false,
        onLevel,
        onSpectrum,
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
      const freqData = new Uint8Array(analyser.frequencyBinCount);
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
        if (typeof onSpectrum === "function") {
          analyser.getByteFrequencyData(freqData);
          onSpectrum(freqData, normalized);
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
      return { noiseMode };
    } catch (err) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          return;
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
        return;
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
        session.rafId = 0;
      }
      session.rafId = 0;
    }
    if (session.timerInterval) {
      try {
        clearInterval(session.timerInterval);
      } catch {
        session.timerInterval = 0;
      }
      session.timerInterval = 0;
    }
    if (typeof session.onLevel === "function") {
      try {
        session.onLevel(0);
      } catch {
        session.onLevel = null;
      }
    }
    if (typeof session.onSpectrum === "function") {
      try {
        session.onSpectrum(null, 0);
      } catch {
        session.onSpectrum = null;
      }
    }
    if (session.destination && session.destination.stream) {
      try {
        session.destination.stream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            return;
          }
        });
      } catch {
        session.destination = null;
      }
    }
    if (session.stream) {
      try {
        session.stream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            return;
          }
        });
      } catch {
        session.stream = null;
      }
      session.stream = null;
    }

    const nodes = [
      "source",
      "highpass",
      "lowpass",
      "compressor",
      "noiseNode",
      "analyser",
      "destination"
    ];
    for (const key of nodes) {
      const node = session[key];
      if (!node) continue;
      if (key === "noiseNode" && typeof node.destroy === "function") {
        try {
          node.destroy();
        } catch {
          session[key] = null;
        }
      }
      if (typeof node.disconnect === "function") {
        try {
          node.disconnect();
        } catch {
          session[key] = null;
        }
      }
      session[key] = null;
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
    const vad = this._adaptiveVadAndTrim(dcCleaned);
    const normalized = this._normalizePeak(vad.trimmed);
    const float32Audio = padSilenceMs > 0
      ? this._padSilence(normalized, padSilenceMs)
      : normalized;

    const audioUrl = URL.createObjectURL(blob);
    return {
      blob,
      audioUrl,
      float32Audio,
      durationSec: audioBuffer.duration,
      activeSpeechDurationSec: vad.activeSpeechDurationSec,
      longPauseCount: vad.longPauseCount,
      noiseFloorDb: vad.noiseFloorDb,
      noiseMode: session.noiseMode || "dsp-only"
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

    if (peak < MIN_PEAK_FLOOR || rms === 0) {
      throw new AudioValidationError(
        "SILENT_AUDIO",
        "No speech detected. Please check your microphone and speak louder."
      );
    }
    return output;
  }

  _adaptiveVadAndTrim(samples) {
    const len = samples.length;
    const numFrames = Math.max(1, Math.floor(len / FRAME_SAMPLES));
    const frameRms = new Float32Array(numFrames);
    let maxFrameRms = 0;

    for (let f = 0; f < numFrames; f++) {
      const start = f * FRAME_SAMPLES;
      const end = f === numFrames - 1 ? len : start + FRAME_SAMPLES;
      const count = Math.max(1, end - start);
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        const s = samples[i];
        sumSq += s * s;
      }
      const r = Math.sqrt(sumSq / count);
      frameRms[f] = r;
      if (r > maxFrameRms) {
        maxFrameRms = r;
      }
    }

    const sortedRms = Array.from(frameRms).sort((a, b) => a - b);
    const p15Idx = Math.floor((sortedRms.length - 1) * 0.15);
    const noiseFloor = sortedRms[p15Idx] || 0;
    const speechThreshold = Math.max(0.012, noiseFloor * 2.8);
    const noiseFloorDb = Math.round(20 * Math.log10(Math.max(noiseFloor, 1e-6)) * 10) / 10;

    if (maxFrameRms < speechThreshold) {
      throw new AudioValidationError(
        "SILENT_AUDIO",
        "No speech detected above background noise. Please speak closer to your microphone."
      );
    }

    let firstSpeechFrame = -1;
    let lastSpeechFrame = -1;
    for (let f = 0; f < numFrames; f++) {
      if (frameRms[f] >= speechThreshold) {
        firstSpeechFrame = f;
        break;
      }
    }
    for (let f = numFrames - 1; f >= firstSpeechFrame; f--) {
      if (frameRms[f] >= speechThreshold) {
        lastSpeechFrame = f;
        break;
      }
    }

    let longPauseCount = 0;
    let longPauseFrames = 0;
    let silentRun = 0;
    for (let f = firstSpeechFrame; f <= lastSpeechFrame; f++) {
      if (frameRms[f] < speechThreshold) {
        silentRun += 1;
      } else {
        if (silentRun >= LONG_PAUSE_FRAMES) {
          longPauseCount += 1;
          longPauseFrames += silentRun;
        }
        silentRun = 0;
      }
    }

    const spanFrames = Math.max(1, lastSpeechFrame - firstSpeechFrame + 1);
    const activeFrames = Math.max(1, spanFrames - longPauseFrames);
    const activeSpeechDurationSec = Math.max(
      0.3,
      Math.round((activeFrames * (FRAME_MS / 1000)) * 100) / 100
    );

    const preSamples = Math.round((PRE_HANGOVER_MS / 1000) * TARGET_SAMPLE_RATE);
    const postSamples = Math.round((POST_HANGOVER_MS / 1000) * TARGET_SAMPLE_RATE);
    const startIdx = Math.max(0, firstSpeechFrame * FRAME_SAMPLES - preSamples);
    const endIdx = Math.min(len, (lastSpeechFrame + 1) * FRAME_SAMPLES + postSamples);

    return {
      trimmed: samples.subarray(startIdx, endIdx),
      activeSpeechDurationSec,
      longPauseCount,
      noiseFloorDb
    };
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
