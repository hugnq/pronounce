import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_IDS = Object.freeze({
  tiny: "onnx-community/whisper-tiny.en",
  base: "onnx-community/whisper-base.en"
});

const UNCONDITIONAL_HALLUCINATIONS = new Set([
  "",
  "thanks for watching",
  "thank you for watching",
  "bye bye",
  "subtitles by",
  "mbc",
  "amara",
  "silence",
  "blank audio"
]);

let transcriber = null;
let initPromise = null;
let activeModelKey = "tiny";
let activeBackend = "WASM Single-Thread";
let taskQueue = Promise.resolve();
let cancelWatermark = 0;
const cancelledRequestIds = new Set();

function configureWasmThreads() {
  const isIsolated = Boolean(self.crossOriginIsolated);
  const hw =
    typeof navigator !== "undefined" && Number.isFinite(navigator.hardwareConcurrency)
      ? navigator.hardwareConcurrency
      : 2;
  const numThreads = isIsolated ? Math.min(4, Math.max(2, hw)) : 1;
  if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
    env.backends.onnx.wasm.numThreads = numThreads;
  }
  return numThreads;
}

async function detectWebGpu() {
  try {
    if (typeof navigator === "undefined" || !("gpu" in navigator) || !navigator.gpu) {
      return false;
    }
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

function isRequestCancelled(requestId) {
  if (typeof requestId !== "number") {
    return false;
  }
  return requestId <= cancelWatermark || cancelledRequestIds.has(requestId);
}

function emitProgress(info) {
  if (!info) return;
  self.postMessage({
    type: "PROGRESS",
    status: info.status || "progress",
    file: info.file || "",
    progress: typeof info.progress === "number" ? info.progress : null,
    loaded: typeof info.loaded === "number" ? info.loaded : null,
    total: typeof info.total === "number" ? info.total : null
  });
}

async function disposeCurrentPipeline() {
  const prev = transcriber;
  transcriber = null;
  initPromise = null;
  if (prev && typeof prev.dispose === "function") {
    try {
      await prev.dispose();
    } catch {
      return;
    }
  }
}

async function ensurePipeline(requestedModelKey = activeModelKey) {
  const targetKey = Object.hasOwn(MODEL_IDS, requestedModelKey) ? requestedModelKey : "tiny";
  if (transcriber && activeModelKey === targetKey) {
    return transcriber;
  }

  if (transcriber && activeModelKey !== targetKey) {
    await disposeCurrentPipeline();
  }

  if (initPromise && activeModelKey === targetKey) {
    return initPromise;
  }

  activeModelKey = targetKey;
  const modelId = MODEL_IDS[targetKey];
  const wasmThreads = configureWasmThreads();

  initPromise = (async () => {
    const webgpuAvailable = await detectWebGpu();
    if (webgpuAvailable) {
      try {
        const gpuPipe = await pipeline("automatic-speech-recognition", modelId, {
          device: "webgpu",
          dtype: {
            encoder_model: "fp32",
            decoder_model_merged: "q4"
          },
          progress_callback: emitProgress
        });
        transcriber = gpuPipe;
        activeBackend = "WebGPU";
        return gpuPipe;
      } catch {
        emitProgress({ status: "initiate", file: "WASM fallback", progress: 0 });
      }
    }

    const wasmPipe = await pipeline("automatic-speech-recognition", modelId, {
      device: "wasm",
      dtype: "q8",
      progress_callback: emitProgress
    });
    transcriber = wasmPipe;
    activeBackend = wasmThreads > 1 ? "WASM Multi-Thread" : "WASM Single-Thread";
    return wasmPipe;
  })().catch((err) => {
    initPromise = null;
    transcriber = null;
    throw err;
  });

  return initPromise;
}

function sanitizeTranscript(rawText, expectedWords) {
  const stripped = String(rawText || "")
    .replace(/[\u2018\u2019\u2032\u02BC]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\[.*?\]|\(.*?\)|\*.*?\*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!stripped) {
    return "";
  }

  const normalized = stripped
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (UNCONDITIONAL_HALLUCINATIONS.has(normalized)) {
    return "";
  }

  const expectedSet = new Set(
    Array.isArray(expectedWords)
      ? expectedWords.map((w) => String(w || "").toLowerCase().trim()).filter(Boolean)
      : []
  );

  if (normalized === "thank you") {
    if (!expectedSet.has("thank") && !expectedSet.has("thanks") && !expectedSet.has("you")) {
      return "";
    }
  } else if (normalized === "you") {
    const hasYou =
      expectedSet.has("you") ||
      expectedSet.has("you're") ||
      expectedSet.has("you've") ||
      expectedSet.has("you'll") ||
      expectedSet.has("you'd");
    if (!hasYou) {
      return "";
    }
  } else if (normalized === "bye") {
    if (!expectedSet.has("bye")) {
      return "";
    }
  }

  return stripped;
}

async function handleInit(modelKey) {
  try {
    await ensurePipeline(modelKey);
    self.postMessage({
      type: "READY",
      backend: activeBackend,
      modelKey: activeModelKey,
      modelId: MODEL_IDS[activeModelKey]
    });
  } catch (err) {
    self.postMessage({
      type: "ERROR",
      requestId: null,
      message: err?.message || "Failed to load Whisper speech recognition model."
    });
  }
}

async function handleTranscribe({ requestId, float32Audio, mode, expectedWords }) {
  try {
    if (isRequestCancelled(requestId)) {
      cancelledRequestIds.delete(requestId);
      return;
    }

    if (!float32Audio || float32Audio.length === 0) {
      throw new Error("Audio buffer is empty.");
    }

    const asr = await ensurePipeline(activeModelKey);
    if (isRequestCancelled(requestId)) {
      cancelledRequestIds.delete(requestId);
      return;
    }

    const audio = float32Audio instanceof Float32Array
      ? float32Audio
      : new Float32Array(float32Audio);

    const options = mode === "word"
      ? { chunk_length_s: 15, return_timestamps: false }
      : { chunk_length_s: 30, stride_length_s: 5, return_timestamps: false };

    const t0 = performance.now();
    const output = await asr(audio, options);
    if (isRequestCancelled(requestId)) {
      cancelledRequestIds.delete(requestId);
      return;
    }

    const rawText = typeof output === "string" ? output : output?.text || "";
    const text = sanitizeTranscript(rawText, expectedWords);

    cancelledRequestIds.delete(requestId);
    self.postMessage({
      type: "RESULT",
      requestId,
      text,
      elapsedMs: Math.round(performance.now() - t0)
    });
  } catch (err) {
    if (isRequestCancelled(requestId)) {
      cancelledRequestIds.delete(requestId);
      return;
    }
    self.postMessage({
      type: "ERROR",
      requestId,
      message: err?.message || "Speech transcription failed."
    });
  }
}

self.addEventListener("error", (event) => {
  self.postMessage({
    type: "ERROR",
    requestId: null,
    message: event?.message || "Unhandled Whisper worker error."
  });
});

self.addEventListener("unhandledrejection", (event) => {
  const msg = event?.reason?.message || String(event?.reason || "Unhandled worker promise rejection.");
  self.postMessage({
    type: "ERROR",
    requestId: null,
    message: msg
  });
});

self.addEventListener("messageerror", () => {
  self.postMessage({
    type: "ERROR",
    requestId: null,
    message: "Failed to deserialize message sent to Whisper worker."
  });
});

function pruneCancelledRequestIds(maxSize = 128) {
  for (const id of cancelledRequestIds) {
    if (id <= cancelWatermark) {
      cancelledRequestIds.delete(id);
    }
  }
  while (cancelledRequestIds.size > maxSize) {
    const oldest = cancelledRequestIds.values().next();
    if (oldest.done) break;
    cancelledRequestIds.delete(oldest.value);
  }
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || !data.type) {
    return;
  }

  if (data.type === "CANCEL") {
    if (typeof data.requestId === "number") {
      if (data.requestId > cancelWatermark) {
        cancelledRequestIds.add(data.requestId);
      }
      pruneCancelledRequestIds();
    }
    return;
  }

  if (data.type === "CANCEL_ALL") {
    if (typeof data.upToRequestId === "number") {
      cancelWatermark = Math.max(cancelWatermark, data.upToRequestId);
      pruneCancelledRequestIds();
    }
    return;
  }

  if (data.type === "INIT") {
    const modelKey = data.modelKey || "tiny";
    taskQueue = taskQueue.then(
      () => handleInit(modelKey),
      () => handleInit(modelKey)
    );
    return;
  }

  if (data.type === "TRANSCRIBE") {
    taskQueue = taskQueue.then(
      () => handleTranscribe(data),
      () => handleTranscribe(data)
    );
  }
});
