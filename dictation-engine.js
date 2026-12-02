import {
  classifyScore,
  computeWordScore,
  expandWordToken,
  levenshteinChars,
  normalizeWordToken,
  splitRawTokens
} from "./scoring-engine.js";

const CONFUSABLE_CLUSTERS = [
  ["knight", "night"],
  ["their", "there", "they're"],
  ["to", "too", "two"],
  ["thought", "though", "through", "tough", "thorough"],
  ["weather", "whether"],
  ["sheep", "ship"],
  ["live", "leave"],
  ["walk", "walked", "work"],
  ["past", "passed"],
  ["write", "right", "rite"],
  ["accept", "except"],
  ["affect", "effect"],
  ["quiet", "quite"],
  ["desert", "dessert"],
  ["principal", "principle"],
  ["loose", "lose"],
  ["advice", "advise"],
  ["breathe", "breath"],
  ["clothes", "close"],
  ["hear", "here"],
  ["know", "no", "now"],
  ["knew", "new"],
  ["peace", "piece"],
  ["plain", "plane"],
  ["steal", "steel"],
  ["wait", "weight"],
  ["week", "weak"],
  ["break", "brake"],
  ["buy", "by", "bye"],
  ["cell", "sell"],
  ["hour", "our"],
  ["meat", "meet"],
  ["pair", "pear", "pare"],
  ["rain", "reign", "rein"],
  ["sea", "see"],
  ["some", "sum"],
  ["son", "sun"],
  ["tail", "tale"],
  ["wear", "where"],
  ["wood", "would"],
  ["than", "then"],
  ["its", "it's"],
  ["your", "you're"],
  ["whose", "who's"],
  ["been", "bean"],
  ["feel", "fill"],
  ["sit", "seat"],
  ["hit", "heat"],
  ["bit", "beat"],
  ["slip", "sleep"],
  ["rich", "reach"],
  ["pull", "pool"],
  ["full", "fool"],
  ["look", "luck"],
  ["bad", "bed"],
  ["man", "men"],
  ["had", "head"],
  ["sad", "said"],
  ["pan", "pen"],
  ["fan", "van"],
  ["thin", "tin"],
  ["thick", "tick"],
  ["three", "tree"],
  ["think", "sink"],
  ["thank", "tank"],
  ["light", "right"],
  ["lock", "rock"],
  ["read", "red"],
  ["lead", "led"],
  ["road", "rode"],
  ["one", "won"],
  ["flower", "flour"],
  ["allowed", "aloud"],
  ["bored", "board"],
  ["course", "coarse"],
  ["fair", "fare"],
  ["feat", "feet"],
  ["find", "fined"],
  ["heal", "heel"],
  ["hole", "whole"],
  ["made", "maid"],
  ["mail", "male"],
  ["main", "mane"],
  ["morning", "mourning"],
  ["none", "nun"],
  ["pain", "pane"],
  ["patience", "patients"],
  ["presence", "presents"],
  ["stationary", "stationery"],
  ["threw", "through"],
  ["waist", "waste"],
  ["way", "weigh"],
  ["bare", "bear"],
  ["blew", "blue"],
  ["cent", "scent", "sent"],
  ["dear", "deer"],
  ["die", "dye"],
  ["eye", "i"],
  ["forth", "fourth"],
  ["great", "grate"],
  ["grown", "groan"],
  ["hair", "hare"],
  ["hall", "haul"],
  ["heard", "herd"],
  ["higher", "hire"],
  ["knot", "not"],
  ["loan", "lone"],
  ["minor", "miner"],
  ["muscle", "mussel"],
  ["pause", "paws"],
  ["peak", "peek"],
  ["pour", "poor"],
  ["pray", "prey"],
  ["profit", "prophet"],
  ["raise", "rays"],
  ["role", "roll"],
  ["root", "route"],
  ["sail", "sale"],
  ["scene", "seen"],
  ["sight", "site", "cite"],
  ["sole", "soul"],
  ["stair", "stare"],
  ["suit", "suite"],
  ["throne", "thrown"],
  ["tire", "tyre"],
  ["vain", "vein", "vane"],
  ["wail", "whale"],
  ["war", "wore"],
  ["warn", "worn"],
  ["which", "witch"]
];

export const CONFUSABLE_PAIRS = (() => {
  const map = new Map();
  for (const cluster of CONFUSABLE_CLUSTERS) {
    for (const word of cluster) {
      const key = normalizeWordToken(word);
      if (!key) continue;
      if (!map.has(key)) {
        map.set(key, []);
      }
      const arr = map.get(key);
      for (const other of cluster) {
        const cleanOther = normalizeWordToken(other);
        if (cleanOther && cleanOther !== key && !arr.includes(cleanOther)) {
          arr.push(cleanOther);
        }
      }
    }
  }
  return map;
})();

const FUNCTION_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "of", "in", "on", "at", "to", "for",
  "from", "by", "with", "as", "is", "are", "was", "were", "be", "been", "being",
  "am", "do", "does", "did", "have", "has", "had", "will", "would", "can", "could",
  "should", "may", "might", "must", "it", "its", "this", "that", "these", "those",
  "i", "you", "he", "she", "we", "they", "me", "him", "her", "us", "them", "my",
  "your", "his", "our", "their", "so", "not", "no", "yes", "than", "then", "into"
]);

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function createSeededRng(seedStr) {
  let state = hashString(seedStr) || 1;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function splitWordEdgePunctuation(raw) {
  const str = String(raw || "");
  const match = str.match(/^([^a-zA-Z0-9]*)(.*?)([^a-zA-Z0-9]*)$/);
  if (!match) {
    return { leadingPunct: "", coreRaw: str, trailingPunct: "" };
  }
  return {
    leadingPunct: match[1] || "",
    coreRaw: match[2] || str,
    trailingPunct: match[3] || ""
  };
}

function applyWordCase(candidate, templateRaw) {
  const clean = String(candidate || "");
  const tmpl = String(templateRaw || "");
  if (!clean) return "";
  if (clean === "i") return "I";
  if (clean.startsWith("i'")) return `I${clean.slice(1)}`;
  if (tmpl.length > 0 && tmpl[0] === tmpl[0].toUpperCase() && tmpl[0] !== tmpl[0].toLowerCase()) {
    return clean[0].toUpperCase() + clean.slice(1);
  }
  return clean;
}

function formatChipWord(cleanWord) {
  const w = String(cleanWord || "").toLowerCase();
  if (w === "i") return "I";
  if (w.startsWith("i'")) return `I${w.slice(1)}`;
  return w;
}

export function computeDictationWordScore(refTok, typedTok, ipaDict) {
  const target = normalizeWordToken(refTok);
  const typed = normalizeWordToken(typedTok);

  if (!target || !typed) {
    return { score: 0, status: "major", errorType: typed ? "wrong" : "missing" };
  }

  if (target === typed) {
    return { score: 100, status: "correct", errorType: "exact" };
  }

  if (ipaDict && computeWordScore(target, typed, ipaDict) === 100) {
    return { score: 70, status: "minor", errorType: "homophone" };
  }

  const dist = levenshteinChars([...target], [...typed]);
  const sim = Math.max(0, 1 - dist / Math.max(target.length, typed.length, 1));
  const pct = Math.round(sim * 100);

  if ((dist === 1 && target.length >= 4) || sim >= 0.72) {
    return {
      score: Math.max(55, pct),
      status: "minor",
      errorType: "typo"
    };
  }

  return {
    score: pct,
    status: classifyScore(pct),
    errorType: "wrong"
  };
}

export function evaluateDictationTokens(refWords, userText, ipaDict) {
  const activeRefWords = (refWords || []).filter((w) => w && !w.isPunctuation && w.clean);
  if (activeRefWords.length === 0) {
    return { wordResults: [], extraWords: [], accuracy: null };
  }

  const expandedRef = [];
  for (let idx = 0; idx < activeRefWords.length; idx++) {
    const parts = expandWordToken(activeRefWords[idx].clean);
    for (const part of parts) {
      expandedRef.push({ token: part, originIndex: idx });
    }
  }

  const rawUserTokens = splitRawTokens(userText);
  const expandedUser = [];
  for (let uIdx = 0; uIdx < rawUserTokens.length; uIdx++) {
    const clean = normalizeWordToken(rawUserTokens[uIdx]);
    if (!clean) continue;
    for (const sub of expandWordToken(clean)) {
      expandedUser.push({ token: sub, rawClean: clean, userIdx: uIdx });
    }
  }

  const M = expandedRef.length;
  const N = expandedUser.length;

  if (N === 0) {
    const emptyResults = activeRefWords.map((w) => ({
      wordIdx: w.wordIdx,
      target: w.clean,
      raw: w.raw,
      ipa: w.ipa || (ipaDict ? ipaDict.resolve(w.clean) : ""),
      typed: "",
      score: 0,
      status: "major",
      errorType: "missing"
    }));
    return { wordResults: emptyResults, extraWords: [], accuracy: 0 };
  }

  const DEL_COST = 1.0;
  const INS_COST = 0.85;
  const cols = N + 1;
  const dp = new Float64Array((M + 1) * cols);
  const bt = new Uint8Array((M + 1) * cols);
  const pairCache = new Map();

  const getPair = (refTok, typedTok) => {
    const key = `${refTok}\0${typedTok}`;
    let res = pairCache.get(key);
    if (!res) {
      res = computeDictationWordScore(refTok, typedTok, ipaDict);
      pairCache.set(key, res);
    }
    return res;
  };

  for (let i = 1; i <= M; i++) {
    dp[i * cols] = i * DEL_COST;
    bt[i * cols] = 2;
  }
  for (let j = 1; j <= N; j++) {
    dp[j] = j * INS_COST;
    bt[j] = 3;
  }

  for (let i = 1; i <= M; i++) {
    const refTok = expandedRef[i - 1].token;
    const rowOffset = i * cols;
    const prevRowOffset = (i - 1) * cols;
    for (let j = 1; j <= N; j++) {
      const typedTok = expandedUser[j - 1].token;
      const pair = getPair(refTok, typedTok);
      const diagCost = dp[prevRowOffset + (j - 1)] + (1 - pair.score / 100);
      const upCost = dp[prevRowOffset + j] + DEL_COST;
      const leftCost = dp[rowOffset + (j - 1)] + INS_COST;

      if (diagCost <= upCost && diagCost <= leftCost) {
        dp[rowOffset + j] = diagCost;
        bt[rowOffset + j] = 1;
      } else if (upCost <= leftCost) {
        dp[rowOffset + j] = upCost;
        bt[rowOffset + j] = 2;
      } else {
        dp[rowOffset + j] = leftCost;
        bt[rowOffset + j] = 3;
      }
    }
  }

  const perRefSub = new Array(M);
  const extraReversed = [];
  let i = M;
  let j = N;

  while (i > 0 || j > 0) {
    const step = bt[i * cols + j];
    if (step === 1) {
      const refTok = expandedRef[i - 1].token;
      const userEntry = expandedUser[j - 1];
      const pair = getPair(refTok, userEntry.token);
      perRefSub[i - 1] = {
        subScore: pair.score,
        status: pair.status,
        errorType: pair.errorType,
        typedTok: userEntry.token,
        rawClean: userEntry.rawClean,
        userIdx: userEntry.userIdx
      };
      i -= 1;
      j -= 1;
    } else if (step === 2) {
      perRefSub[i - 1] = {
        subScore: 0,
        status: "major",
        errorType: "missing",
        typedTok: "",
        rawClean: "",
        userIdx: -1
      };
      i -= 1;
    } else {
      extraReversed.push(expandedUser[j - 1].token);
      j -= 1;
    }
  }

  const extraWords = extraReversed.reverse();
  const grouped = Array.from({ length: activeRefWords.length }, () => []);
  for (let k = 0; k < M; k++) {
    grouped[expandedRef[k].originIndex].push(perRefSub[k]);
  }

  let totalScore = 0;
  const wordResults = activeRefWords.map((w, idx) => {
    const subs = grouped[idx];
    const subScores = subs.map((s) => s.subScore);
    let score = 0;
    if (subScores.length === 1) {
      score = subScores[0];
    } else if (subScores.length > 1) {
      const avg = subScores.reduce((a, b) => a + b, 0) / subScores.length;
      const min = Math.min(...subScores);
      score = Math.round(0.65 * avg + 0.35 * min);
    }

    const matchedSubs = subs.filter((s) => s.typedTok);
    let typed = "";
    if (matchedSubs.length > 0) {
      const uniqueUserIndices = new Set(matchedSubs.map((s) => s.userIdx));
      if (uniqueUserIndices.size === 1 && matchedSubs[0].rawClean) {
        typed = matchedSubs[0].rawClean;
      } else {
        typed = matchedSubs.map((s) => s.typedTok).join(" ");
      }
    }

    let errorType = "wrong";
    if (subs.every((s) => s.errorType === "exact")) {
      errorType = "exact";
    } else if (subs.every((s) => !s.typedTok)) {
      errorType = "missing";
    } else if (subs.some((s) => s.errorType === "homophone")) {
      errorType = "homophone";
    } else if (subs.some((s) => s.errorType === "typo")) {
      errorType = "typo";
    }

    let status;
    if (subs.length === 1) {
      status = subs[0].status;
    } else if (errorType === "exact") {
      status = "correct";
    } else if (errorType === "homophone" || errorType === "typo") {
      status = score >= 85 ? "minor" : classifyScore(score);
    } else {
      status = classifyScore(score);
    }

    totalScore += score;
    return {
      wordIdx: w.wordIdx,
      target: w.clean,
      raw: w.raw,
      ipa: w.ipa || (ipaDict ? ipaDict.resolve(w.clean) : ""),
      typed,
      score,
      status,
      errorType
    };
  });

  const denom = activeRefWords.length + extraWords.length * 0.5;
  const accuracy = Math.max(0, Math.min(100, Math.round(totalScore / denom)));
  return { wordResults, extraWords, accuracy };
}

export function getMorphologicalConfusables(word, ipaDict) {
  const w = normalizeWordToken(word);
  if (!w || w.length < 2) return [];

  const rawCandidates = [];

  if (w.endsWith("ies") && w.length > 4) {
    rawCandidates.push(`${w.slice(0, -3)}y`);
  } else if (w.endsWith("es") && w.length > 3) {
    rawCandidates.push(w.slice(0, -2), w.slice(0, -1));
  } else if (w.endsWith("s") && w.length > 2 && !w.endsWith("ss")) {
    rawCandidates.push(w.slice(0, -1));
  } else if (!w.endsWith("s")) {
    rawCandidates.push(`${w}s`, `${w}es`);
    if (w.endsWith("y") && w.length > 2 && !"aeiou".includes(w[w.length - 2])) {
      rawCandidates.push(`${w.slice(0, -1)}ies`);
    }
  }

  if (w.endsWith("ied") && w.length > 4) {
    rawCandidates.push(`${w.slice(0, -3)}y`);
  } else if (w.endsWith("ed") && w.length > 3) {
    rawCandidates.push(w.slice(0, -2), w.slice(0, -1));
    if (w.length > 4 && w[w.length - 3] === w[w.length - 4]) {
      rawCandidates.push(w.slice(0, -3));
    }
  } else if (!w.endsWith("ed")) {
    rawCandidates.push(`${w}ed`, `${w}d`);
  }

  if (w.endsWith("ing") && w.length > 4) {
    rawCandidates.push(w.slice(0, -3), `${w.slice(0, -3)}e`);
  } else if (!w.endsWith("ing")) {
    rawCandidates.push(`${w}ing`);
    if (w.endsWith("e") && !w.endsWith("ee") && w.length > 2) {
      rawCandidates.push(`${w.slice(0, -1)}ing`);
    }
  }

  const vowelSwaps = [
    ["ee", "i"], ["ea", "i"], ["i", "ee"], ["oo", "u"], ["ai", "ay"],
    ["ou", "ow"], ["ow", "ou"], ["a", "e"], ["e", "a"], ["i", "e"], ["e", "i"],
    ["th", "t"], ["th", "d"], ["sh", "s"], ["ch", "sh"], ["v", "f"], ["f", "v"]
  ];
  for (const [from, to] of vowelSwaps) {
    const pos = w.indexOf(from);
    if (pos !== -1) {
      rawCandidates.push(`${w.slice(0, pos)}${to}${w.slice(pos + from.length)}`);
    }
  }

  const out = [];
  const seen = new Set([w]);
  for (const cand of rawCandidates) {
    const clean = normalizeWordToken(cand);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    if (ipaDict && typeof ipaDict._lookupDirect === "function" && ipaDict._lookupDirect(clean)) {
      out.push(clean);
    }
  }
  return out;
}

export function getConfusableDistractors(targetWord, ipaDict, count = 3, excludeSet = new Set()) {
  const w = normalizeWordToken(targetWord);
  if (!w) return [];

  const chosen = [];
  const seen = new Set([w]);
  for (const ex of excludeSet) {
    seen.add(normalizeWordToken(ex));
  }

  const pushUnique = (cand) => {
    const clean = normalizeWordToken(cand);
    if (!clean || seen.has(clean) || /^\d+$/.test(clean)) return false;
    seen.add(clean);
    chosen.push(clean);
    return true;
  };

  const paired = CONFUSABLE_PAIRS.get(w) || [];
  for (const p of paired) {
    pushUnique(p);
    if (chosen.length >= count) return chosen;
  }

  const morphs = getMorphologicalConfusables(w, ipaDict);
  for (const m of morphs) {
    pushUnique(m);
    if (chosen.length >= count) return chosen;
  }

  if (ipaDict && ipaDict.dict) {
    const firstChar = w[0];
    const len = w.length;
    const allMatches = [];
    for (const key in ipaDict.dict) {
      if (key.length < 2 || key[0] !== firstChar) continue;
      if (Math.abs(key.length - len) > 1) continue;
      if (seen.has(key) || !/^[a-z']+$/.test(key)) continue;
      allMatches.push(key);
    }

    let pool = allMatches;
    if (allMatches.length > 240) {
      const sampleSet = new Set();
      const step = allMatches.length / 160;
      for (let i = 0; i < 160; i++) {
        sampleSet.add(allMatches[Math.floor(i * step)]);
      }
      const prefix2 = w.slice(0, 2);
      const suffix2 = w.slice(-2);
      for (let i = 0; i < allMatches.length && sampleSet.size < 320; i++) {
        const k = allMatches[i];
        if ((prefix2.length === 2 && k.startsWith(prefix2)) || (suffix2.length === 2 && k.endsWith(suffix2))) {
          sampleSet.add(k);
        }
      }
      pool = [...sampleSet];
    }

    const scoredPool = pool.map((cand) => {
      const phon = computeWordScore(w, cand, ipaDict);
      const charDist = levenshteinChars([...w], [...cand]);
      return { cand, rank: phon - charDist * 10 };
    });
    scoredPool.sort((a, b) => b.rank - a.rank);

    for (const item of scoredPool) {
      pushUnique(item.cand);
      if (chosen.length >= count) return chosen;
    }
  }

  return chosen;
}

export function generateSentenceExercise(sentence) {
  return {
    mode: "sentence",
    sentenceIdx: sentence.sentenceIdx,
    text: sentence.text,
    words: sentence.words
  };
}

export function gradeSentenceExercise(sentence, userText, ipaDict) {
  const result = evaluateDictationTokens(sentence.words, userText, ipaDict);
  return {
    mode: "sentence",
    ...result
  };
}

export function generateClozeExercise(
  sentence,
  { ratio = 0.5, focus = "balanced", seedOffset = 0 } = {}
) {
  const safeRatio = [0.25, 0.5, 0.75].includes(Number(ratio)) ? Number(ratio) : 0.5;
  const safeFocus = ["balanced", "content", "endings"].includes(focus) ? focus : "balanced";
  const rng = createSeededRng(`${sentence.sentenceIdx}|${sentence.text}|${safeRatio}|${safeFocus}|${seedOffset}`);

  const candidates = sentence.words.filter((w) => !w.isPunctuation && w.clean);
  const blankCount = candidates.length === 0
    ? 0
    : Math.max(1, Math.min(candidates.length, Math.round(candidates.length * safeRatio)));

  const scored = candidates.map((w) => {
    const clean = w.clean;
    const isFunc = FUNCTION_WORDS.has(clean);
    const hasEnding = /(?:ed|es|s|t|d|k)$/.test(clean) || /^\d/.test(clean);
    let weight = 1.0;

    if (safeFocus === "content") {
      weight = isFunc ? 0.55 : clean.length >= 4 ? 3.2 : 2.1;
    } else if (safeFocus === "endings") {
      weight = hasEnding ? 3.4 : isFunc ? 0.5 : 1.0;
    } else {
      weight = isFunc ? 0.85 : 1.45;
    }

    return {
      wordIdx: w.wordIdx,
      score: weight + rng() * 1.15
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const blankSet = new Set(scored.slice(0, blankCount).map((s) => s.wordIdx));

  const items = sentence.words.map((w) => {
    const parts = splitWordEdgePunctuation(w.raw);
    return {
      wordIdx: w.wordIdx,
      raw: w.raw,
      clean: w.clean,
      ipa: w.ipa,
      isPunctuation: w.isPunctuation,
      isBlank: !w.isPunctuation && blankSet.has(w.wordIdx),
      leadingPunct: parts.leadingPunct,
      coreRaw: parts.coreRaw,
      trailingPunct: parts.trailingPunct
    };
  });

  return {
    mode: "cloze",
    sentenceIdx: sentence.sentenceIdx,
    ratio: safeRatio,
    focus: safeFocus,
    seedOffset,
    items,
    blankWordIndices: [...blankSet].sort((a, b) => a - b)
  };
}

export function gradeClozeExercise(exercise, userAnswers, ipaDict) {
  const answersObj = userAnswers || {};
  const blankItems = (exercise.items || []).filter((item) => item.isBlank);
  if (blankItems.length === 0) {
    return { mode: "cloze", wordResults: [], extraWords: [], accuracy: null };
  }

  let total = 0;
  const wordResults = blankItems.map((item) => {
    const typedRaw = String(answersObj[item.wordIdx] || "");
    const target = normalizeWordToken(item.clean || item.raw);
    const typed = normalizeWordToken(typedRaw);
    const targetIpa = item.ipa || (ipaDict ? ipaDict.resolve(target) : "");

    if (!typed) {
      return {
        wordIdx: item.wordIdx,
        target,
        raw: item.raw,
        ipa: targetIpa,
        typed: "",
        score: 0,
        status: "major",
        errorType: "missing"
      };
    }

    const expRef = expandWordToken(target);
    const expTyped = expandWordToken(typed);
    if (expRef.length > 0 && expRef.join(" ") === expTyped.join(" ")) {
      total += 100;
      return {
        wordIdx: item.wordIdx,
        target,
        raw: item.raw,
        ipa: targetIpa,
        typed,
        score: 100,
        status: "correct",
        errorType: "exact"
      };
    }

    const pair = computeDictationWordScore(target, typed, ipaDict);
    total += pair.score;
    return {
      wordIdx: item.wordIdx,
      target,
      raw: item.raw,
      ipa: targetIpa,
      typed,
      ...pair
    };
  });

  return {
    mode: "cloze",
    wordResults,
    extraWords: [],
    accuracy: Math.round(total / blankItems.length)
  };
}

export function maskFirstLetterToken(rawToken) {
  const str = String(rawToken || "");
  let seenFirstAlnum = false;
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (/[a-zA-Z0-9]/.test(ch)) {
      if (!seenFirstAlnum) {
        out += ch;
        seenFirstAlnum = true;
      } else {
        out += "_";
      }
    } else {
      out += ch;
    }
  }
  return out;
}

export function generateFirstLetterExercise(sentence) {
  const maskedTokens = sentence.words.map((w) => {
    if (w.isPunctuation) return w.raw;
    return maskFirstLetterToken(w.raw);
  });

  return {
    mode: "first-letter",
    sentenceIdx: sentence.sentenceIdx,
    maskedTokens,
    maskedText: maskedTokens.join(" "),
    wordCount: sentence.words.filter((w) => !w.isPunctuation && w.clean).length
  };
}

export function gradeFirstLetterExercise(sentence, userText, ipaDict) {
  const result = evaluateDictationTokens(sentence.words, userText, ipaDict);
  return {
    mode: "first-letter",
    ...result
  };
}

export function generateScrambleExercise(sentence, ipaDict, { seedOffset = 0 } = {}) {
  const activeWords = sentence.words.filter((w) => !w.isPunctuation && w.clean);
  const rng = createSeededRng(`scramble|${sentence.sentenceIdx}|${sentence.text}|${seedOffset}`);

  const chips = activeWords.map((w, idx) => ({
    chipId: `real-${idx}`,
    label: formatChipWord(w.clean),
    normalized: w.clean,
    ipa: w.ipa || (ipaDict ? ipaDict.resolve(w.clean) : ""),
    isDistractor: false,
    trapFor: null,
    trapForIpa: null
  }));

  const excludeSet = new Set(activeWords.map((w) => w.clean));
  const targetTrapCount = activeWords.length <= 5 ? 2 : 3;
  const candidateOrder = [...activeWords].sort((a, b) => {
    const aHasPair = CONFUSABLE_PAIRS.has(a.clean) ? 1 : 0;
    const bHasPair = CONFUSABLE_PAIRS.has(b.clean) ? 1 : 0;
    if (aHasPair !== bHasPair) return bHasPair - aHasPair;
    return rng() - 0.5;
  });

  const traps = [];
  for (const srcWord of candidateOrder) {
    if (traps.length >= targetTrapCount) break;
    const distractors = getConfusableDistractors(srcWord.clean, ipaDict, 2, excludeSet);
    for (const d of distractors) {
      if (excludeSet.has(d)) continue;
      excludeSet.add(d);
      traps.push({
        chipId: `trap-${traps.length}`,
        label: formatChipWord(d),
        normalized: d,
        ipa: ipaDict ? ipaDict.resolve(d) : "",
        isDistractor: true,
        trapFor: srcWord.clean,
        trapForIpa: srcWord.ipa || (ipaDict ? ipaDict.resolve(srcWord.clean) : "")
      });
      if (traps.length >= targetTrapCount) break;
    }
  }

  const allChips = [...chips, ...traps];
  for (let i = allChips.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = allChips[i];
    allChips[i] = allChips[j];
    allChips[j] = tmp;
  }

  if (allChips.length > 2) {
    const realPrefix = allChips.slice(0, activeWords.length).map((c) => c.normalized).join(" ");
    const targetSeq = activeWords.map((w) => w.clean).join(" ");
    if (realPrefix === targetSeq) {
      const tmp = allChips[0];
      allChips[0] = allChips[allChips.length - 1];
      allChips[allChips.length - 1] = tmp;
    }
  }

  return {
    mode: "scramble",
    sentenceIdx: sentence.sentenceIdx,
    targetCount: activeWords.length,
    chips: allChips
  };
}

export function gradeScrambleExercise(sentence, exercise, selectedChipIds, ipaDict) {
  const chipMap = new Map((exercise.chips || []).map((c) => [c.chipId, c]));
  const selectedChips = (selectedChipIds || [])
    .map((id) => chipMap.get(id))
    .filter(Boolean);

  const trapsPicked = selectedChips
    .filter((c) => c.isDistractor)
    .map((c) => ({
      chipId: c.chipId,
      trapWord: c.label,
      trapIpa: c.ipa,
      targetWord: c.trapFor,
      targetIpa: c.trapForIpa
    }));

  const assembledText = selectedChips.map((c) => c.label).join(" ");
  const evalResult = evaluateDictationTokens(sentence.words, assembledText, ipaDict);

  const activeRefWords = sentence.words.filter((w) => !w.isPunctuation && w.clean);
  const chipFeedback = selectedChips.map((chip, pos) => {
    if (chip.isDistractor) {
      return {
        chipId: chip.chipId,
        label: chip.label,
        status: "major",
        isTrap: true,
        trapFor: chip.trapFor,
        trapForIpa: chip.trapForIpa,
        trapIpa: chip.ipa
      };
    }
    const refAtPos = activeRefWords[pos];
    if (refAtPos && refAtPos.clean === chip.normalized) {
      return {
        chipId: chip.chipId,
        label: chip.label,
        status: "correct",
        isTrap: false
      };
    }
    return {
      chipId: chip.chipId,
      label: chip.label,
      status: "minor",
      isTrap: false
    };
  });

  const trapPenalty = trapsPicked.length * 10;
  const accuracy =
    evalResult.accuracy === null
      ? null
      : Math.max(0, Math.min(100, evalResult.accuracy - trapPenalty));

  return {
    mode: "scramble",
    ...evalResult,
    trapsPicked,
    chipFeedback,
    accuracy
  };
}

function makeFallbackEndingMutation(word) {
  const w = normalizeWordToken(word);
  if (!w || w.length < 3) return null;
  if (w.endsWith("ed") && w.length > 3) return w.slice(0, -2);
  if (w.endsWith("s") && w.length > 3 && !w.endsWith("ss")) return w.slice(0, -1);
  if (w.endsWith("ing") && w.length > 4) return w.slice(0, -3);
  if (!w.endsWith("s")) return `${w}s`;
  if (w.endsWith("t") || w.endsWith("d")) return w.slice(0, -1);
  return `${w.slice(0, -1)}e`;
}

function isNonHomophoneCandidate(targetClean, candClean, ipaDict) {
  const target = normalizeWordToken(targetClean);
  const cand = normalizeWordToken(candClean);
  if (!target || !cand || cand === target) return false;
  if (ipaDict && computeWordScore(target, cand, ipaDict) === 100) {
    return false;
  }
  return true;
}

export function generateSpotMistakeExercise(sentence, ipaDict, { seedOffset = 0 } = {}) {
  const activeWords = sentence.words.filter((w) => !w.isPunctuation && w.clean);
  const rng = createSeededRng(`spot|${sentence.sentenceIdx}|${sentence.text}|${seedOffset}`);

  const desiredErrors = activeWords.length === 0
    ? 0
    : activeWords.length <= 8
      ? 1
      : activeWords.length <= 16
        ? 2
        : 3;

  const candidateList = [];
  for (const w of activeWords) {
    if (w.clean.length < 2 || /^\d+$/.test(w.clean)) continue;
    let replacement = null;
    let priority = 1;

    const paired = (CONFUSABLE_PAIRS.get(w.clean) || []).filter((c) =>
      isNonHomophoneCandidate(w.clean, c, ipaDict)
    );
    if (paired.length > 0) {
      const idx = Math.floor(rng() * paired.length);
      replacement = paired[idx];
      priority = 4;
    } else {
      const morphs = getMorphologicalConfusables(w.clean, ipaDict).filter((c) =>
        isNonHomophoneCandidate(w.clean, c, ipaDict)
      );
      if (morphs.length > 0) {
        replacement = morphs[Math.floor(rng() * morphs.length)];
        priority = 3;
      } else {
        const fb = makeFallbackEndingMutation(w.clean);
        if (fb && isNonHomophoneCandidate(w.clean, fb, ipaDict)) {
          replacement = fb;
          priority = 1.5;
        }
      }
    }

    if (replacement && replacement !== w.clean) {
      candidateList.push({
        wordIdx: w.wordIdx,
        replacement,
        rank: priority + rng() * 1.1
      });
    }
  }

  candidateList.sort((a, b) => b.rank - a.rank);
  const corruptedMap = new Map();
  for (const c of candidateList.slice(0, desiredErrors)) {
    corruptedMap.set(c.wordIdx, c.replacement);
  }

  const items = sentence.words.map((w) => {
    if (w.isPunctuation) {
      return {
        wordIdx: w.wordIdx,
        isPunctuation: true,
        isCorrupted: false,
        displayedWord: w.raw,
        displayedCore: w.raw,
        leadingPunct: "",
        trailingPunct: "",
        targetWord: "",
        targetRaw: w.raw,
        targetIpa: ""
      };
    }

    const parts = splitWordEdgePunctuation(w.raw);
    const replacementClean = corruptedMap.get(w.wordIdx);
    const isCorrupted = Boolean(replacementClean);
    const displayedCore = isCorrupted
      ? applyWordCase(replacementClean, parts.coreRaw)
      : parts.coreRaw;
    const displayedWord = `${parts.leadingPunct}${displayedCore}${parts.trailingPunct}`;

    return {
      wordIdx: w.wordIdx,
      isPunctuation: false,
      isCorrupted,
      displayedWord,
      displayedCore,
      leadingPunct: parts.leadingPunct,
      trailingPunct: parts.trailingPunct,
      targetWord: w.clean,
      targetRaw: w.raw,
      targetIpa: w.ipa || (ipaDict ? ipaDict.resolve(w.clean) : "")
    };
  });

  return {
    mode: "spot-mistake",
    sentenceIdx: sentence.sentenceIdx,
    errorCount: corruptedMap.size,
    items
  };
}

export function gradeSpotMistakeExercise(exercise, userEdits, ipaDict) {
  const edits = userEdits || {};
  const nonPunct = (exercise.items || []).filter((item) => !item.isPunctuation);

  let corruptedCount = 0;
  let corruptedScoreSum = 0;
  let falsePositiveCount = 0;

  const itemResults = nonPunct.map((item) => {
    const editedRaw = String(edits[item.wordIdx] || "");
    const editedClean = normalizeWordToken(editedRaw);
    const displayedClean = normalizeWordToken(item.displayedCore || item.displayedWord);
    const hasEdited = Boolean(editedClean && editedClean !== displayedClean);

    if (item.isCorrupted) {
      corruptedCount += 1;
      if (!hasEdited) {
        return {
          wordIdx: item.wordIdx,
          outcome: "missed",
          status: "major",
          score: 0,
          displayed: item.displayedCore,
          target: item.targetWord,
          targetIpa: item.targetIpa,
          userEdit: ""
        };
      }

      const expTarget = expandWordToken(item.targetWord);
      const expEdit = expandWordToken(editedClean);
      if (expTarget.length > 0 && expTarget.join(" ") === expEdit.join(" ")) {
        corruptedScoreSum += 100;
        return {
          wordIdx: item.wordIdx,
          outcome: "fixed",
          status: "correct",
          score: 100,
          displayed: item.displayedCore,
          target: item.targetWord,
          targetIpa: item.targetIpa,
          userEdit: editedClean
        };
      }

      const pair = computeDictationWordScore(item.targetWord, editedClean, ipaDict);
      const cappedStatus = pair.status === "correct" ? "minor" : pair.status;
      corruptedScoreSum += pair.score;
      return {
        wordIdx: item.wordIdx,
        outcome: "partial-fix",
        status: cappedStatus,
        score: pair.score,
        errorType: pair.errorType,
        displayed: item.displayedCore,
        target: item.targetWord,
        targetIpa: item.targetIpa,
        userEdit: editedClean
      };
    }

    if (hasEdited) {
      falsePositiveCount += 1;
      return {
        wordIdx: item.wordIdx,
        outcome: "false-positive",
        status: "minor",
        score: 0,
        displayed: item.displayedCore,
        target: item.targetWord,
        targetIpa: item.targetIpa,
        userEdit: editedClean
      };
    }

    return {
      wordIdx: item.wordIdx,
      outcome: "untouched-ok",
      status: "correct",
      score: 100,
      displayed: item.displayedCore,
      target: item.targetWord,
      targetIpa: item.targetIpa,
      userEdit: ""
    };
  });

  const denom = Math.max(1, corruptedCount + falsePositiveCount);
  const accuracy = corruptedCount === 0 && falsePositiveCount === 0
    ? 100
    : Math.max(0, Math.min(100, Math.round(corruptedScoreSum / denom)));

  const wordResults = itemResults
    .filter((r) => r.outcome !== "untouched-ok")
    .map((r) => ({
      wordIdx: r.wordIdx,
      target: r.target,
      raw: r.target,
      ipa: r.targetIpa,
      typed: r.userEdit,
      score: r.score,
      status: r.status,
      errorType: r.outcome === "missed"
        ? "missing-fix"
        : r.outcome === "false-positive"
          ? "false-positive"
          : r.outcome === "fixed"
            ? "exact"
            : r.errorType || "wrong"
    }));

  return {
    mode: "spot-mistake",
    itemResults,
    wordResults,
    extraWords: [],
    corruptedCount,
    falsePositiveCount,
    accuracy
  };
}
