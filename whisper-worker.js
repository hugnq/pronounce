import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2";

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = "Xenova/whisper-tiny.en";

const UNCONDITIONAL_HALLUCINATIONS = new Set([
  "",
  "thanks for watching",
  "bye bye",
  "subtitles by",
  "mbc",
  "amara",
  "silence",
  "blank audio"
]);

let transcriber = null;
let initPromise = null;
let taskQueue = Promise.resolve();

async function ensurePipeline() {
  if (transcriber) {
    return transcriber;
  }
  if (!initPromise) {
    initPromise = pipeline("automatic-speech-recognition", MODEL_ID, {
      quantized: true,
      progress_callback: (info) => {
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
    })
      .then((loaded) => {
        transcriber = loaded;
        return loaded;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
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

async function handleInit() {
  try {
    await ensurePipeline();
    self.postMessage({ type: "READY" });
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
    if (!float32Audio || float32Audio.length === 0) {
      throw new Error("Audio buffer is empty.");
    }
    const asr = await ensurePipeline();
    const audio = float32Audio instanceof Float32Array
      ? float32Audio
      : new Float32Array(float32Audio);

    const options = mode === "word"
      ? { chunk_length_s: 15, return_timestamps: false }
      : { chunk_length_s: 30, stride_length_s: 5, return_timestamps: false };

    const t0 = performance.now();
    const output = await asr(audio, options);
    const rawText = typeof output === "string" ? output : output?.text || "";
    const text = sanitizeTranscript(rawText, expectedWords);

    self.postMessage({
      type: "RESULT",
      requestId,
      text,
      elapsedMs: Math.round(performance.now() - t0)
    });
  } catch (err) {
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

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || !data.type) {
    return;
  }

  if (data.type === "INIT") {
    taskQueue = taskQueue.then(() => handleInit(), () => handleInit());
    return;
  }

  if (data.type === "TRANSCRIBE") {
    taskQueue = taskQueue.then(
      () => handleTranscribe(data),
      () => handleTranscribe(data)
    );
  }
});
