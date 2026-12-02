import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import zlib from "node:zlib";

const SOURCE_URLS = [
  {
    name: "FrequencyWords (en_50k)",
    url: "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt"
  },
  {
    name: "Norvig 1-gram (count_1w)",
    url: "https://norvig.com/ngrams/count_1w.txt"
  }
];

const PINNED_WORDS = [
  "'bout", "'cause", "'course", "'cuse", "'em", "'gain", "'kay", "'round", "'til", "'tis", "'twas",
  "don't", "doesn't", "didn't", "won't", "wouldn't", "can't", "cannot", "couldn't",
  "shouldn't", "shan't", "mustn't", "needn't", "mightn't", "ain't",
  "isn't", "aren't", "wasn't", "weren't", "hasn't", "haven't", "hadn't",
  "i'm", "you're", "we're", "they're", "he's", "she's", "it's", "that's",
  "there's", "here's", "what's", "who's", "where's", "when's", "why's", "how's", "everyone's",
  "let's", "i've", "you've", "we've", "they've", "who've",
  "could've", "would've", "should've", "might've", "must've",
  "i'll", "you'll", "he'll", "she'll", "it'll", "we'll", "they'll", "that'll", "there'll", "who'll", "what'll",
  "i'd", "you'd", "he'd", "she'd", "it'd", "we'd", "they'd", "that'd", "there'd", "who'd", "how'd",
  "o'clock", "gonna", "wanna", "gotta", "kinda", "sorta", "y'all", "ma'am",
  "mr.", "mrs.", "ms.", "dr.", "prof.", "vs.", "etc.", "a.m.", "p.m.", "u.s.", "u.k.", "u.s.a.", "e.g.", "i.e.", "ph.d.",
  "mr", "mrs", "ms", "dr", "prof", "vs", "etc", "sr", "jr", "st",
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
  "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
  "hundred", "thousand", "million", "billion",
  "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "twelfth",
  "colonel", "kernel", "schedule", "squirrel", "rural", "choir", "subtle", "knight", "night", "knife",
  "queue", "yacht", "gauge", "niche", "genre", "rhythm", "pronunciation", "ephemeral", "ubiquitous",
  "mischievous", "paradigm", "anemone", "almond", "salmon", "receipt", "wednesday", "february",
  "comfortable", "vegetable", "chocolate", "clothes", "through", "thought", "though", "although",
  "thorough", "thoroughly", "tough", "enough", "island", "debt", "doubt", "library", "interesting",
  "different", "temperature", "literally", "specifically", "especially", "often", "listen", "castle",
  "whistle", "psychology", "mnemonic", "chaos", "echo", "ache", "stomach", "suite", "pharaoh",
  "espresso", "asterisk", "nuclear", "months", "strength", "world", "girl", "work", "word",
  "vowel", "consonant", "patience", "natural", "quarterly", "latency", "bottlenecks", "enterprise",
  "uninterrupted", "notifications", "thoughtful", "feathers", "frigid", "backpack", "canvas"
];

const MAJOR_SECTIONS = [
  "_misc",
  "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m",
  "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z"
];

function parseArgs(argv) {
  const positional = [];
  let freqFile = null;

  for (const arg of argv) {
    if (arg.startsWith("--freq=")) {
      freqFile = arg.slice("--freq=".length).trim() || null;
    } else {
      positional.push(arg);
    }
  }

  const inputPath = path.resolve(positional[0] || "./dict");
  const outputFile = path.resolve(positional[1] || "./dict/_misc.json");
  const parsedLimit = Number.parseInt(positional[2] || "50000", 10);
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50000;

  return { inputPath, outputFile, limit, freqFile: freqFile ? path.resolve(freqFile) : null };
}

function normalizeGaIpa(rawIpa) {
  let core = String(rawIpa || "").trim();
  core = core.replace(/^~?\/+|\/+$/g, "");
  core = core.replace(/ː/g, "");
  core = core.replace(/əʊ/g, "oʊ");
  core = core.replace(/(?<![aeɔ])ɪə(?![ɹr])/g, "ɪɹ");
  core = core.replace(/(?<![aeɔ])ɪə(?=[ɹr])/g, "ɪ");
  core = core.replace(/eə(?![ɹr])/g, "ɛɹ");
  core = core.replace(/eə(?=[ɹr])/g, "ɛ");
  core = core.replace(/(?<![ao])ʊə(?![ɹr])/g, "ʊɹ");
  core = core.replace(/(?<![ao])ʊə(?=[ɹr])/g, "ʊ");
  core = core
    .replace(/ɐ/g, "ə")
    .replace(/ɒ/g, "ɑ")
    .replace(/ʌ/g, "ə")
    .replace(/ɚ/g, "ɝ")
    .replace(/ɜ/g, "ɝ")
    .replace(/g/g, "ɡ")
    .replace(/r/g, "ɹ")
    .replace(/l/g, "ɫ");
  return `/${core}/`;
}

export function normalizeDictKey(rawKey) {
  return String(rawKey || "")
    .trim()
    .toLowerCase()
    .replace(/^[^a-z0-9']+|[^a-z0-9]+$/g, "");
}

export function ingestJsonEntries(obj, merged) {
  if (!obj || typeof obj !== "object") return;
  for (const [rawKey, rawVal] of Object.entries(obj)) {
    if (typeof rawVal === "string" && rawVal.trim()) {
      const trimmedRaw = rawKey.trim().toLowerCase();
      const key = normalizeDictKey(trimmedRaw);
      if (!key) continue;
      const isDottedAbbrev = trimmedRaw.endsWith(".") && key.includes(".");
      if (!merged.has(key) || isDottedAbbrev) {
        merged.set(key, normalizeGaIpa(rawVal));
      }
    } else if (rawVal && typeof rawVal === "object" && !Array.isArray(rawVal)) {
      ingestJsonEntries(rawVal, merged);
    }
  }
}

function loadSourceIntoMap(inputPath) {
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Input source does not exist: ${inputPath}`);
  }

  const stat = fs.statSync(inputPath);
  const merged = new Map();

  if (stat.isFile()) {
    const data = JSON.parse(fs.readFileSync(inputPath, "utf8"));
    ingestJsonEntries(data, merged);
    return { merged, fileCount: 1 };
  }

  const files = fs
    .readdirSync(inputPath)
    .filter((f) => f.endsWith(".json") && f.toLowerCase() !== "manifest.json")
    .sort((a, b) => a.localeCompare(b));

  if (files.length === 0) {
    throw new Error(`No JSON files found in: ${inputPath}`);
  }

  for (const file of files) {
    const fullPath = path.join(inputPath, file);
    const data = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    ingestJsonEntries(data, merged);
  }

  return { merged, fileCount: files.length };
}

async function fetchTextWithTimeout(url, timeoutMs = 25000) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timerId);
  }
}

function ingestFrequencyText(text, merged, selected, limit) {
  let added = 0;
  const lines = String(text || "").split(/\r?\n/);
  for (const line of lines) {
    if (selected.size >= limit) break;
    const trimmed = line.trim();
    if (!trimmed) continue;
    const spaceIdx = trimmed.search(/\s/);
    const word = normalizeDictKey(spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx));
    if (!word || selected.has(word)) continue;
    if (merged.has(word)) {
      selected.set(word, merged.get(word));
      added += 1;
    }
  }
  return added;
}

function scoreFallbackWord(word) {
  if (/^[a-z]{3,12}$/.test(word)) {
    return 1000 - Math.abs(word.length - 6.5) * 14;
  }
  if (/^[a-z]{1,2}$/.test(word)) {
    return 860 - word.length * 10;
  }
  if (/^[a-z]{13,18}$/.test(word)) {
    return 780 - (word.length - 12) * 20;
  }
  if (/^[a-z]+'[a-z]+$/.test(word) && !word.endsWith("'s")) {
    return 720 - word.length * 4;
  }
  if (/^[a-z]+-[a-z]+$/.test(word)) {
    return 560 - word.length * 4;
  }
  if (word.endsWith("'s") || word.endsWith("'")) {
    return 180 - word.length * 3;
  }
  return 100 - word.length * 4;
}

function fillRemainingWithHeuristic(merged, selected, limit) {
  if (selected.size >= limit) return 0;
  const remaining = [];
  for (const word of merged.keys()) {
    if (!selected.has(word)) {
      remaining.push({ word, rank: scoreFallbackWord(word) });
    }
  }
  remaining.sort((a, b) => b.rank - a.rank || a.word.localeCompare(b.word));

  let added = 0;
  for (const item of remaining) {
    if (selected.size >= limit) break;
    selected.set(item.word, merged.get(item.word));
    added += 1;
  }
  return added;
}

function getMajorSection(word) {
  if (/^[a-z]/.test(word)) {
    return word[0];
  }
  return "_misc";
}

async function main() {
  const { inputPath, outputFile, limit, freqFile } = parseArgs(process.argv.slice(2));
  const { merged, fileCount } = loadSourceIntoMap(inputPath);
  const selected = new Map();

  let pinnedCount = 0;
  for (const rawPin of PINNED_WORDS) {
    if (selected.size >= limit) break;
    const key = normalizeDictKey(rawPin);
    if (key && merged.has(key) && !selected.has(key)) {
      selected.set(key, merged.get(key));
      pinnedCount += 1;
    }
  }

  let corpusAdded = 0;
  if (freqFile && fs.existsSync(freqFile) && selected.size < limit) {
    const localText = fs.readFileSync(freqFile, "utf8");
    corpusAdded += ingestFrequencyText(localText, merged, selected, limit);
  }

  for (const source of SOURCE_URLS) {
    if (selected.size >= limit) break;
    try {
      const text = await fetchTextWithTimeout(source.url, 25000);
      const count = ingestFrequencyText(text, merged, selected, limit);
      corpusAdded += count;
      console.log(`Loaded ${source.name}: +${count.toLocaleString("en-US")} words`);
    } catch (err) {
      console.warn(`Skipped ${source.name}: ${err?.message || "fetch failed"}`);
    }
  }

  const heuristicAdded = fillRemainingWithHeuristic(merged, selected, limit);

  const buckets = new Map(MAJOR_SECTIONS.map((sec) => [sec, []]));
  for (const word of selected.keys()) {
    const sec = getMajorSection(word);
    if (!buckets.has(sec)) {
      buckets.set(sec, []);
    }
    buckets.get(sec).push(word);
  }

  const sectionedOutput = Object.create(null);
  for (const sec of MAJOR_SECTIONS) {
    const words = buckets.get(sec) || [];
    words.sort((a, b) => a.localeCompare(b));
    const secObj = Object.create(null);
    for (const word of words) {
      secObj[word] = selected.get(word);
    }
    sectionedOutput[sec] = secObj;
  }

  const verticalJson = `${JSON.stringify(sectionedOutput, null, 2)}\n`;
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, verticalJson, "utf8");

  const rawBytes = Buffer.byteLength(verticalJson, "utf8");
  const gzipBytes = zlib.gzipSync(Buffer.from(verticalJson, "utf8"), { level: 9 }).length;

  console.log(
    `Source files read: ${fileCount} | Unique source words: ${merged.size.toLocaleString("en-US")}`
  );
  console.log(
    `Exported: ${selected.size.toLocaleString("en-US")} words across ${MAJOR_SECTIONS.length} sections (pinned: ${pinnedCount}, corpus: ${corpusAdded.toLocaleString("en-US")}, heuristic: ${heuristicAdded.toLocaleString("en-US")})`
  );
  console.log(
    `Output: ${outputFile} | Raw: ${(rawBytes / (1024 * 1024)).toFixed(2)} MB | Gzipped: ${(gzipBytes / 1024).toFixed(1)} KB`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
