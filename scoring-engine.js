export const PRACTICE_LIBRARY = Object.freeze([
  {
    id: "essentials",
    title: "Pronunciation Essentials (Default)",
    level: "Mixed",
    text:
      "Mastering English pronunciation takes patience, even when a tricky schedule gets in the way. " +
      "I thought the colonel walked through the historic square at 21 minutes past nine, didn't he? " +
      "Although knight and night sound identical, subtle differences in rhythm can transform how clearly you speak. " +
      "Practice every challenging phrase aloud until each vowel and consonant feels completely natural."
  },
  {
    id: "daily",
    title: "Daily Conversation (A2–B1)",
    level: "A2–B1",
    text:
      "Could you tell me where the nearest train station is? " +
      "I'm meeting my friends around quarter past six for dinner downtown. " +
      "Actually, we've been planning this weekend trip for months, and everyone's really excited. " +
      "Don't forget to bring a light jacket because the evening breeze gets chilly."
  },
  {
    id: "ielts",
    title: "IELTS Speaking Part 2 — Technology & Habits (B2–C1)",
    level: "B2–C1",
    text:
      "Over the past decade, digital tools have fundamentally reshaped how I organize my daily routine. " +
      "Although constant notifications can be distracting, thoughtful boundaries help me preserve deep focus. " +
      "Specifically, I schedule 45 minutes every morning for uninterrupted reading before checking messages. " +
      "Ultimately, technology works best when it amplifies human curiosity rather than replacing genuine reflection."
  },
  {
    id: "business",
    title: "Business & Tech Presentation Pitch",
    level: "B2–C1",
    text:
      "Good morning everyone, and thank you for joining our quarterly architecture review. " +
      "Our primary objective this quarter was reducing startup latency by 60 percent across mobile devices. " +
      "By shifting heavy processing directly to the browser, we eliminated costly server bottlenecks entirely. " +
      "Let's walk through the benchmark metrics and discuss how this scales for enterprise customers."
  },
  {
    id: "endings",
    title: "Ending Sounds Mastery (/t/, /d/, /s/, /z/, /k/)",
    level: "Targeted",
    text:
      "Last week, Mark picked up five fresh crisp apples and packed his rugged canvas backpack. " +
      "She walked past the locked gate, noticed six bright lights, and checked her watch twice. " +
      "Clean final consonants keep past tense verbs distinct from present forms in rapid speech."
  },
  {
    id: "tricky",
    title: "Tricky Sounds & Tongue Twisters (/θ/, /ð/, /ɹ/ vs /ɫ/)",
    level: "Challenging",
    text:
      "Three thoughtful brothers gathered feathers along the northern river trail on Thursday morning. " +
      "Truly rural roads rarely lead straight through thick clouds without steep turns. " +
      "Whether the weather stays warm or turns thoroughly frigid, careful breath control steadies your voice."
  }
]);

const ABBREVIATIONS = new Set([
  "mr.", "mrs.", "ms.", "dr.", "prof.", "sr.", "jr.", "st.", "vs.",
  "etc.", "e.g.", "i.e.", "u.s.", "u.k.", "u.s.a.", "a.m.", "p.m.",
  "no.", "fig.", "inc.", "ltd.", "co.", "ph.d.", "rev.", "gen.", "col.",
  "lt.", "capt."
]);

const CONTRACTIONS = {
  "don't": ["do", "not"],
  "doesn't": ["does", "not"],
  "didn't": ["did", "not"],
  "won't": ["will", "not"],
  "wouldn't": ["would", "not"],
  "can't": ["can", "not"],
  "cannot": ["can", "not"],
  "couldn't": ["could", "not"],
  "shouldn't": ["should", "not"],
  "shan't": ["shall", "not"],
  "mustn't": ["must", "not"],
  "needn't": ["need", "not"],
  "mightn't": ["might", "not"],
  "ain't": ["is", "not"],
  "i'm": ["i", "am"],
  "you're": ["you", "are"],
  "we're": ["we", "are"],
  "they're": ["they", "are"],
  "he's": ["he", "is"],
  "she's": ["she", "is"],
  "it's": ["it", "is"],
  "that's": ["that", "is"],
  "there's": ["there", "is"],
  "here's": ["here", "is"],
  "what's": ["what", "is"],
  "who's": ["who", "is"],
  "where's": ["where", "is"],
  "when's": ["when", "is"],
  "why's": ["why", "is"],
  "how's": ["how", "is"],
  "everyone's": ["everyone", "is"],
  "isn't": ["is", "not"],
  "aren't": ["are", "not"],
  "wasn't": ["was", "not"],
  "weren't": ["were", "not"],
  "hasn't": ["has", "not"],
  "haven't": ["have", "not"],
  "hadn't": ["had", "not"],
  "i've": ["i", "have"],
  "you've": ["you", "have"],
  "we've": ["we", "have"],
  "they've": ["they", "have"],
  "who've": ["who", "have"],
  "could've": ["could", "have"],
  "would've": ["would", "have"],
  "should've": ["should", "have"],
  "might've": ["might", "have"],
  "must've": ["must", "have"],
  "i'll": ["i", "will"],
  "you'll": ["you", "will"],
  "he'll": ["he", "will"],
  "she'll": ["she", "will"],
  "it'll": ["it", "will"],
  "we'll": ["we", "will"],
  "they'll": ["they", "will"],
  "that'll": ["that", "will"],
  "there'll": ["there", "will"],
  "who'll": ["who", "will"],
  "what'll": ["what", "will"],
  "i'd": ["i", "would"],
  "you'd": ["you", "would"],
  "he'd": ["he", "would"],
  "she'd": ["she", "would"],
  "it'd": ["it", "would"],
  "we'd": ["we", "would"],
  "they'd": ["they", "would"],
  "that'd": ["that", "would"],
  "there'd": ["there", "would"],
  "who'd": ["who", "would"],
  "how'd": ["how", "did"],
  "let's": ["let", "us"],
  "gonna": ["going", "to"],
  "wanna": ["want", "to"],
  "gotta": ["got", "to"],
  "kinda": ["kind", "of"],
  "sorta": ["sort", "of"],
  "y'all": ["you", "all"],
  "o'clock": ["of", "clock"],
  "ma'am": ["madam"],
  "mr": ["mister"],
  "mrs": ["missus"],
  "dr": ["doctor"],
  "prof": ["professor"],
  "vs": ["versus"]
};

const ONES_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen"
];

const TENS_WORDS = [
  "", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"
];

const FALLBACK_IPA = new Map([
  ["the", "/ðə/"],
  ["a", "/ə/"],
  ["an", "/æn/"],
  ["and", "/ænd/"],
  ["or", "/ɔɹ/"],
  ["but", "/bət/"],
  ["in", "/ɪn/"],
  ["on", "/ɑn/"],
  ["at", "/æt/"],
  ["to", "/tu/"],
  ["for", "/fɔɹ/"],
  ["of", "/əv/"],
  ["with", "/wɪð/"],
  ["from", "/fɹəm/"],
  ["by", "/baɪ/"],
  ["as", "/æz/"],
  ["is", "/ɪz/"],
  ["are", "/ɑɹ/"],
  ["was", "/wɑz/"],
  ["were", "/wɝ/"],
  ["be", "/bi/"],
  ["been", "/bɪn/"],
  ["being", "/ˈbiɪŋ/"],
  ["have", "/hæv/"],
  ["has", "/hæz/"],
  ["had", "/hæd/"],
  ["do", "/du/"],
  ["does", "/dəz/"],
  ["did", "/dɪd/"],
  ["will", "/wɪɫ/"],
  ["would", "/wʊd/"],
  ["can", "/kæn/"],
  ["could", "/kʊd/"],
  ["should", "/ʃʊd/"],
  ["may", "/meɪ/"],
  ["might", "/maɪt/"],
  ["must", "/məst/"],
  ["i", "/aɪ/"],
  ["you", "/ju/"],
  ["he", "/hi/"],
  ["she", "/ʃi/"],
  ["it", "/ɪt/"],
  ["we", "/wi/"],
  ["they", "/ðeɪ/"],
  ["me", "/mi/"],
  ["him", "/hɪm/"],
  ["them", "/ðɛm/"],
  ["us", "/əs/"],
  ["my", "/maɪ/"],
  ["your", "/jʊɹ/"],
  ["his", "/hɪz/"],
  ["her", "/hɝ/"],
  ["our", "/aʊɝ/"],
  ["their", "/ðɛɹ/"],
  ["this", "/ðɪs/"],
  ["that", "/ðæt/"],
  ["these", "/ðiz/"],
  ["those", "/ðoʊz/"],
  ["there", "/ðɛɹ/"],
  ["here", "/hiɹ/"],
  ["what", "/wət/"],
  ["where", "/wɛɹ/"],
  ["when", "/wɛn/"],
  ["why", "/waɪ/"],
  ["how", "/haʊ/"],
  ["who", "/hu/"],
  ["which", "/wɪtʃ/"],
  ["not", "/nɑt/"],
  ["no", "/noʊ/"],
  ["yes", "/jɛs/"],
  ["all", "/ɔɫ/"],
  ["every", "/ɛvɝi/"],
  ["each", "/itʃ/"],
  ["more", "/mɔɹ/"],
  ["most", "/moʊst/"],
  ["some", "/səm/"],
  ["any", "/ɛni/"],
  ["if", "/ɪf/"],
  ["then", "/ðɛn/"],
  ["than", "/ðæn/"],
  ["so", "/soʊ/"],
  ["very", "/vɛɹi/"],
  ["just", "/dʒəst/"],
  ["only", "/oʊnɫi/"],
  ["also", "/ɔɫsoʊ/"],
  ["into", "/ˈɪntu/"],
  ["over", "/ˈoʊvɝ/"],
  ["about", "/əˈbaʊt/"],
  ["even", "/ˈivən/"],
  ["still", "/stɪɫ/"],
  ["until", "/ənˈtɪɫ/"],
  ["because", "/bɪˈkɔz/"],
  ["while", "/waɪɫ/"],
  ["good", "/ɡʊd/"],
  ["great", "/ɡɹeɪt/"],
  ["time", "/taɪm/"],
  ["make", "/meɪk/"],
  ["take", "/teɪk/"],
  ["takes", "/teɪks/"],
  ["speak", "/spik/"],
  ["english", "/ˈɪŋɡɫɪʃ/"],
  ["practice", "/ˈpɹæktəs/"],
  ["pronunciation", "/pɹəˌnənsiˈeɪʃən/"],
  ["colonel", "/ˈkɝnəɫ/"],
  ["kernel", "/ˈkɝnəɫ/"],
  ["through", "/ˈθɹu/"],
  ["thought", "/ˈθɔt/"],
  ["though", "/ˈðoʊ/"],
  ["although", "/ˌɔɫˈðoʊ/"],
  ["thorough", "/ˈθɝoʊ/"],
  ["thoroughly", "/ˈθɝoʊɫi/"],
  ["tough", "/ˈtəf/"],
  ["enough", "/ɪˈnəf/"],
  ["schedule", "/ˈskɛdʒuɫ/"],
  ["squirrel", "/ˈskwɝəɫ/"],
  ["rural", "/ˈɹʊɹəɫ/"],
  ["choir", "/ˈkwaɪɝ/"],
  ["island", "/ˈaɪɫənd/"],
  ["subtle", "/ˈsətəɫ/"],
  ["debt", "/ˈdɛt/"],
  ["doubt", "/ˈdaʊt/"],
  ["receipt", "/ɹɪˈsit/"],
  ["salmon", "/ˈsæmən/"],
  ["almond", "/ˈɑmənd/"],
  ["wednesday", "/ˈwɛnzdeɪ/"],
  ["february", "/ˈfɛbjuˌɛɹi/"],
  ["library", "/ˈɫaɪbɹɛɹi/"],
  ["comfortable", "/ˈkəmfɝtəbəɫ/"],
  ["vegetable", "/ˈvɛdʒtəbəɫ/"],
  ["chocolate", "/ˈtʃɔkɫət/"],
  ["interesting", "/ˈɪntɹəstɪŋ/"],
  ["different", "/ˈdɪfɝənt/"],
  ["temperature", "/ˈtɛmpɹətʃɝ/"],
  ["literally", "/ˈɫɪtɝəɫi/"],
  ["specifically", "/spəˈsɪfɪkɫi/"],
  ["especially", "/əˈspɛʃəɫi/"],
  ["often", "/ˈɔfən/"],
  ["listen", "/ˈɫɪsən/"],
  ["castle", "/ˈkæsəɫ/"],
  ["whistle", "/ˈwɪsəɫ/"],
  ["knight", "/ˈnaɪt/"],
  ["night", "/ˈnaɪt/"],
  ["knife", "/ˈnaɪf/"],
  ["psychology", "/saɪˈkɑɫədʒi/"],
  ["mnemonic", "/nɪˈmɑnɪk/"],
  ["chaos", "/ˈkeɪɑs/"],
  ["echo", "/ˈɛkoʊ/"],
  ["ache", "/ˈeɪk/"],
  ["stomach", "/ˈstəmək/"],
  ["genre", "/ˈʒɑnɹə/"],
  ["niche", "/ˈnitʃ/"],
  ["suite", "/ˈswit/"],
  ["yacht", "/ˈjɑt/"],
  ["gauge", "/ˈɡeɪdʒ/"],
  ["queue", "/ˈkju/"],
  ["pharaoh", "/ˈfɛɹoʊ/"],
  ["ephemeral", "/ɪˈfɛmɝəɫ/"],
  ["ubiquitous", "/juˈbɪkwətəs/"],
  ["paradigm", "/ˈpɛɹəˌdaɪm/"],
  ["anemone", "/əˈnɛməni/"],
  ["mischievous", "/ˈmɪstʃəvəs/"],
  ["espresso", "/ɛˈspɹɛsoʊ/"],
  ["asterisk", "/ˈæstɝɪsk/"],
  ["nuclear", "/ˈnukɫiɝ/"],
  ["clothes", "/ˈkɫoʊðz/"],
  ["months", "/ˈmənθs/"],
  ["sixth", "/ˈsɪksθ/"],
  ["twelfth", "/ˈtwɛɫfθ/"],
  ["strength", "/ˈstɹɛŋθ/"],
  ["world", "/ˈwɝɫd/"],
  ["girl", "/ˈɡɝɫ/"],
  ["work", "/ˈwɝk/"],
  ["word", "/ˈwɝd/"],
  ["rhythm", "/ˈɹɪðəm/"],
  ["vowel", "/ˈvaʊəɫ/"],
  ["consonant", "/ˈkɑnsənənt/"],
  ["patience", "/ˈpeɪʃəns/"],
  ["natural", "/ˈnætʃɝəɫ/"],
  ["mr", "/ˈmɪstɝ/"],
  ["mrs", "/ˈmɪsɪz/"],
  ["ms", "/ˈmɪz/"],
  ["dr", "/ˈdɑktɝ/"],
  ["prof", "/pɹəˈfɛsɝ/"],
  ["u.s", "/ˈjuˈɛs/"],
  ["u.s.a", "/ˈjuˈɛsˈeɪ/"],
  ["u.k", "/ˈjuˈkeɪ/"],
  ["e.g", "/ˈiˈdʒi/"],
  ["i.e", "/ˈaɪˈi/"],
  ["etc", "/ɛtˈsɛtɝə/"],
  ["a.m", "/ˈeɪˈɛm/"],
  ["p.m", "/ˈpiˈɛm/"],
  ["ph.d", "/ˈpiˈeɪtʃˈdi/"],
  ["sr", "/ˈsinjɝ/"],
  ["jr", "/ˈdʒunjɝ/"],
  ["st", "/ˈseɪnt/"],
  ["fig", "/ˈfɪɡjɝ/"],
  ["inc", "/ɪnˈkɔɹpɝeɪtɪd/"],
  ["ltd", "/ˈɫɪmɪtɪd/"],
  ["co", "/ˈkəmpəni/"],
  ["zero", "/ˈzɪɹoʊ/"],
  ["one", "/ˈwən/"],
  ["two", "/ˈtu/"],
  ["three", "/ˈθɹi/"],
  ["four", "/ˈfɔɹ/"],
  ["five", "/ˈfaɪv/"],
  ["six", "/ˈsɪks/"],
  ["seven", "/ˈsɛvən/"],
  ["eight", "/ˈeɪt/"],
  ["nine", "/ˈnaɪn/"],
  ["ten", "/ˈtɛn/"],
  ["eleven", "/ɪˈɫɛvən/"],
  ["twelve", "/ˈtwɛɫv/"],
  ["thirteen", "/ˈθɝˈtin/"],
  ["fourteen", "/ˈfɔɹˈtin/"],
  ["fifteen", "/ˈfɪfˈtin/"],
  ["sixteen", "/ˈsɪksˈtin/"],
  ["seventeen", "/ˈsɛvənˈtin/"],
  ["eighteen", "/eɪˈtin/"],
  ["nineteen", "/ˈnaɪnˈtin/"],
  ["twenty", "/ˈtwɛni/"],
  ["thirty", "/ˈθɝti/"],
  ["forty", "/ˈfɔɹti/"],
  ["fifty", "/ˈfɪfti/"],
  ["sixty", "/ˈsɪksti/"],
  ["seventy", "/ˈsɛvənti/"],
  ["eighty", "/ˈeɪti/"],
  ["ninety", "/ˈnaɪnti/"],
  ["hundred", "/ˈhəndɹəd/"],
  ["thousand", "/ˈθaʊzənd/"],
  ["million", "/ˈmɪɫjən/"]
]);

const MULTI_CHAR_PHONEMES = ["tʃ", "dʒ", "eɪ", "aɪ", "ɔɪ", "aʊ", "oʊ"];
const SIBILANT_ENDINGS = ["tʃ", "dʒ", "s", "z", "ʃ", "ʒ"];
const VOICELESS_ENDINGS = new Set(["p", "t", "k", "f", "θ", "s", "ʃ", "tʃ"]);
const VOICELESS_ED_ENDINGS = new Set(["p", "k", "f", "θ", "s", "ʃ", "tʃ"]);

const VOWEL_PHONEMES = new Set([
  "i", "ɪ", "eɪ", "ɛ", "æ", "ɑ", "ɔ", "oʊ", "ʊ", "u", "ə", "ɝ", "aɪ", "aʊ", "ɔɪ", "e", "o", "a"
]);

const VOICING_PAIR_MAP = new Map([
  ["p", "b"], ["b", "p"],
  ["t", "d"], ["d", "t"],
  ["k", "ɡ"], ["ɡ", "k"],
  ["f", "v"], ["v", "f"],
  ["θ", "ð"], ["ð", "θ"],
  ["s", "z"], ["z", "s"],
  ["ʃ", "ʒ"], ["ʒ", "ʃ"],
  ["tʃ", "dʒ"], ["dʒ", "tʃ"]
]);

const CLOSE_VOWEL_PAIRS = new Set([
  "i|ɪ", "ɪ|i",
  "u|ʊ", "ʊ|u",
  "eɪ|ɛ", "ɛ|eɪ",
  "ɛ|æ", "æ|ɛ",
  "ɑ|ɔ", "ɔ|ɑ",
  "æ|ɑ", "ɑ|æ",
  "ə|ɝ", "ɝ|ə",
  "oʊ|ɔ", "ɔ|oʊ",
  "ɪ|ɛ", "ɛ|ɪ",
  "ə|ɪ", "ɪ|ə",
  "ʊ|ə", "ə|ʊ",
  "aɪ|aʊ", "aʊ|aɪ",
  "ɝ|ɔ", "ɔ|ɝ"
]);

const CLOSE_CONSONANT_PAIRS = new Set([
  "θ|t", "t|θ", "θ|s", "s|θ", "θ|f", "f|θ",
  "ð|d", "d|ð", "ð|z", "z|ð", "ð|v", "v|ð",
  "ɹ|ɫ", "ɫ|ɹ",
  "n|ŋ", "ŋ|n", "m|n", "n|m",
  "ʃ|s", "s|ʃ", "tʃ|ʃ", "ʃ|tʃ", "dʒ|ʒ", "ʒ|dʒ",
  "w|v", "v|w", "b|v", "v|b",
  "tʃ|t", "t|tʃ", "dʒ|d", "d|dʒ"
]);

export function classifyScore(score) {
  if (score >= 85) return "correct";
  if (score >= 50) return "minor";
  return "major";
}

function stripInvisibleAndNormalizeSpaces(text) {
  return String(text || "")
    .replace(/\r\n?|\u2028|\u2029/g, "\n")
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, "");
}

export function normalizeUnicodePunctuation(text) {
  return stripInvisibleAndNormalizeSpaces(text)
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u02BC\uFF07]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033\uFF02]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-");
}

export function normalizeWordToken(raw) {
  const unified = normalizeUnicodePunctuation(raw);
  return unified
    .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "")
    .toLowerCase();
}

export function numberToWords(num) {
  if (!Number.isInteger(num) || num < 0 || num > 9999) {
    return [];
  }
  if (num === 0) {
    return ["zero"];
  }
  const out = [];
  if (num >= 1000) {
    const thousands = Math.floor(num / 1000);
    out.push(ONES_WORDS[thousands], "thousand");
    num %= 1000;
  }
  if (num >= 100) {
    const hundreds = Math.floor(num / 100);
    out.push(ONES_WORDS[hundreds], "hundred");
    num %= 100;
  }
  if (num >= 20) {
    const tens = Math.floor(num / 10);
    out.push(TENS_WORDS[tens]);
    num %= 10;
  }
  if (num > 0) {
    out.push(ONES_WORDS[num]);
  }
  return out;
}

export function expandWordToken(cleanWord) {
  const token = normalizeWordToken(cleanWord);
  if (!token) {
    return [];
  }

  if (Object.hasOwn(CONTRACTIONS, token)) {
    return [...CONTRACTIONS[token]];
  }

  const numericStr = token.replace(/,/g, "");
  if (/^\d{1,4}$/.test(numericStr)) {
    const num = Number.parseInt(numericStr, 10);
    const words = numberToWords(num);
    if (words.length > 0) {
      return words;
    }
  }

  if (token.includes("-")) {
    const parts = token.split("-").filter(Boolean);
    if (parts.length > 1) {
      const expanded = [];
      for (const part of parts) {
        expanded.push(...expandWordToken(part));
      }
      return expanded.length > 0 ? expanded : [token];
    }
  }

  return [token];
}

function stripIpaDecorators(ipa) {
  return String(ipa || "")
    .replace(/^~?\/|\/$/g, "")
    .trim();
}

export function normalizeGaIpaCore(ipaStr) {
  let core = String(ipaStr || "")
    .replace(/[~\/ˈˌː\s]/g, "")
    .replace(/əʊ/g, "oʊ");
  core = core.replace(/(?<![aeɔ])ɪə(?![ɹr])/g, "ɪɹ");
  core = core.replace(/(?<![aeɔ])ɪə(?=[ɹr])/g, "ɪ");
  core = core.replace(/eə(?![ɹr])/g, "ɛɹ");
  core = core.replace(/eə(?=[ɹr])/g, "ɛ");
  core = core.replace(/(?<![ao])ʊə(?![ɹr])/g, "ʊɹ");
  core = core.replace(/(?<![ao])ʊə(?=[ɹr])/g, "ʊ");
  return core
    .replace(/ɐ/g, "ə")
    .replace(/ɒ/g, "ɑ")
    .replace(/ʌ/g, "ə")
    .replace(/ɚ/g, "ɝ")
    .replace(/ɜ/g, "ɝ")
    .replace(/g/g, "ɡ")
    .replace(/r/g, "ɹ")
    .replace(/l/g, "ɫ");
}

function getFinalPhoneme(ipaStr) {
  const raw = normalizeGaIpaCore(stripIpaDecorators(ipaStr));
  for (const multi of MULTI_CHAR_PHONEMES) {
    if (raw.endsWith(multi)) {
      return multi;
    }
  }
  return raw.slice(-1);
}

function graphemeToIpa(word) {
  const w = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!w) {
    return "~/.../";
  }

  const rules = [
    [/^kn/, "n"],
    [/^wr/, "ɹ"],
    [/^ps/, "s"],
    [/^wh/, "w"],
    [/^tion\b/, "ʃən"],
    [/^sion\b/, "ʒən"],
    [/^eigh/, "eɪ"],
    [/^ough/, "ɔ"],
    [/^igh/, "aɪ"],
    [/^tch/, "tʃ"],
    [/^dge/, "dʒ"],
    [/^qu/, "kw"],
    [/^ph/, "f"],
    [/^sh/, "ʃ"],
    [/^ch/, "tʃ"],
    [/^th/, "θ"],
    [/^ng/, "ŋ"],
    [/^ck/, "k"],
    [/^(?:ee|ea)/, "i"],
    [/^oo/, "u"],
    [/^(?:ou|ow)/, "aʊ"],
    [/^(?:oi|oy)/, "ɔɪ"],
    [/^(?:au|aw)/, "ɔ"],
    [/^(?:ai|ay)/, "eɪ"],
    [/^(?:er|ir|ur)/, "ɝ"],
    [/^ar/, "ɑɹ"],
    [/^or/, "ɔɹ"]
  ];

  let out = "";
  let i = 0;
  while (i < w.length) {
    let matched = false;
    const sub = w.slice(i);
    for (const [pattern, ipa] of rules) {
      const m = sub.match(pattern);
      if (m) {
        out += ipa;
        i += m[0].length;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    const ch = w[i];
    const next = w[i + 1] || "";

    if (ch === "e" && i === w.length - 1 && w.length > 2) {
      i++;
      continue;
    }

    if (ch === "c") {
      out += "eiy".includes(next) ? "s" : "k";
    } else if (ch === "g") {
      out += "eiy".includes(next) ? "dʒ" : "ɡ";
    } else if (ch === "j") {
      out += "dʒ";
    } else if (ch === "x") {
      out += "ks";
    } else if (ch === "y") {
      out += i === 0 ? "j" : "i";
    } else if (ch === "r") {
      out += "ɹ";
    } else if (ch === "l") {
      out += "ɫ";
    } else if (ch === "a") {
      out += "æ";
    } else if (ch === "e") {
      out += "ɛ";
    } else if (ch === "i") {
      out += "ɪ";
    } else if (ch === "o") {
      out += "ɑ";
    } else if (ch === "u") {
      out += "ə";
    } else {
      out += ch;
    }
    i++;
  }

  return `~/${out || w}/`;
}

export class IpaDictionary {
  constructor() {
    this.dict = Object.create(null);
    this._size = 0;
    this.loaded = false;
    this._loadPromise = null;
  }

  get size() {
    return this._size;
  }

  loadFromObject(obj, { assumeLowercase = false } = {}) {
    this.dict = Object.create(null);
    this._size = 0;
    if (obj && typeof obj === "object") {
      let hasNested = false;
      for (const key in obj) {
        if (!Object.hasOwn(obj, key)) continue;
        const val = obj[key];
        if (typeof val === "string" && val) {
          const lower = assumeLowercase ? key : key.toLowerCase();
          if (!Object.hasOwn(this.dict, lower)) {
            this._size += 1;
          }
          this.dict[lower] = val;
        } else if (val && typeof val === "object" && !Array.isArray(val)) {
          hasNested = true;
          for (const subKey in val) {
            if (!Object.hasOwn(val, subKey)) continue;
            const subVal = val[subKey];
            if (typeof subVal === "string" && subVal) {
              const lower = assumeLowercase ? subKey : subKey.toLowerCase();
              if (!Object.hasOwn(this.dict, lower)) {
                this._size += 1;
              }
              this.dict[lower] = subVal;
            }
          }
        }
      }
      if (assumeLowercase && !hasNested && this._size > 0) {
        this.loaded = true;
        return;
      }
    }
    this.loaded = this._size > 0;
  }

  async load(url = "./dict/_misc.json") {
    if (this.loaded) {
      return true;
    }
    if (!this._loadPromise) {
      this._loadPromise = (async () => {
        try {
          const response = await fetch(url);
          if (!response.ok) {
            this.loaded = false;
            return false;
          }
          const data = await response.json();
          this.loadFromObject(data, { assumeLowercase: true });
          return this.loaded;
        } catch {
          this.loaded = false;
          return false;
        }
      })().then((ok) => {
        if (!ok) {
          this._loadPromise = null;
        }
        return ok;
      });
    }
    return this._loadPromise;
  }

  whenReady() {
    return this._loadPromise || Promise.resolve(this.loaded);
  }

  async ensureWords() {
    return this.whenReady();
  }

  _lookupDirect(word) {
    if (Object.hasOwn(this.dict, word)) {
      const val = this.dict[word];
      if (typeof val === "string" && val) {
        return val;
      }
    }
    return FALLBACK_IPA.get(word) || null;
  }

  _inflectPlural(baseIpa) {
    const isApprox = baseIpa.startsWith("~");
    const core = stripIpaDecorators(baseIpa);
    const last = getFinalPhoneme(core);
    let suffix = "z";
    if (SIBILANT_ENDINGS.includes(last)) {
      suffix = "ɪz";
    } else if (VOICELESS_ENDINGS.has(last)) {
      suffix = "s";
    }
    return `${isApprox ? "~" : ""}/${core}${suffix}/`;
  }

  _inflectPast(baseIpa) {
    const isApprox = baseIpa.startsWith("~");
    const core = stripIpaDecorators(baseIpa);
    const last = getFinalPhoneme(core);
    let suffix = "d";
    if (last === "t" || last === "d") {
      suffix = "ɪd";
    } else if (VOICELESS_ED_ENDINGS.has(last)) {
      suffix = "t";
    }
    return `${isApprox ? "~" : ""}/${core}${suffix}/`;
  }

  _lookupMorphological(word) {
    if (word.endsWith("'s") && word.length > 2) {
      const base = word.slice(0, -2);
      const baseIpa = this._lookupDirect(base);
      if (baseIpa) {
        return this._inflectPlural(baseIpa);
      }
    }

    if (word.endsWith("'") && word.length > 1) {
      const baseIpa = this._lookupDirect(word.slice(0, -1));
      if (baseIpa) {
        return baseIpa;
      }
    }

    if (word.includes("-")) {
      const parts = word.split("-").filter(Boolean);
      if (parts.length > 1) {
        let anyApprox = false;
        const resolvedParts = parts.map((p) => {
          const ipa = this.resolve(p);
          if (ipa.startsWith("~")) anyApprox = true;
          return stripIpaDecorators(ipa);
        });
        return `${anyApprox ? "~" : ""}/${resolvedParts.join(" ")}/`;
      }
    }

    if (word.endsWith("ies") && word.length > 4) {
      const baseIpa = this._lookupDirect(`${word.slice(0, -3)}y`);
      if (baseIpa) {
        return this._inflectPlural(baseIpa);
      }
    }

    if (word.endsWith("es") && word.length > 3) {
      const base1 = this._lookupDirect(word.slice(0, -2));
      if (base1) {
        return this._inflectPlural(base1);
      }
      const base2 = this._lookupDirect(word.slice(0, -1));
      if (base2) {
        return this._inflectPlural(base2);
      }
    }

    if (word.endsWith("s") && word.length > 2) {
      const baseIpa = this._lookupDirect(word.slice(0, -1));
      if (baseIpa) {
        return this._inflectPlural(baseIpa);
      }
    }

    if (word.endsWith("ed") && word.length > 3) {
      const candidates = [word.slice(0, -2), word.slice(0, -1)];
      if (word.endsWith("ied") && word.length > 4) {
        candidates.push(`${word.slice(0, -3)}y`);
      }
      if (word.length > 4 && word[word.length - 3] === word[word.length - 4]) {
        candidates.push(word.slice(0, -3));
      }
      for (const cand of candidates) {
        const baseIpa = this._lookupDirect(cand);
        if (baseIpa) {
          return this._inflectPast(baseIpa);
        }
      }
    }

    if (word.endsWith("ing") && word.length > 4) {
      const candidates = [word.slice(0, -3), `${word.slice(0, -3)}e`];
      if (word.length > 5 && word[word.length - 4] === word[word.length - 5]) {
        candidates.push(word.slice(0, -4));
      }
      if (word.endsWith("ying") && word.length > 4) {
        candidates.push(`${word.slice(0, -4)}ie`);
      }
      for (const cand of candidates) {
        const baseIpa = this._lookupDirect(cand);
        if (baseIpa) {
          const isApprox = baseIpa.startsWith("~");
          return `${isApprox ? "~" : ""}/${stripIpaDecorators(baseIpa)}ɪŋ/`;
        }
      }
    }

    if (word.endsWith("ly") && word.length > 3) {
      const candidates = [word.slice(0, -2), `${word.slice(0, -1)}e`];
      if (word.endsWith("ily") && word.length > 4) {
        candidates.push(`${word.slice(0, -3)}y`);
      }
      for (const cand of candidates) {
        const baseIpa = this._lookupDirect(cand);
        if (baseIpa) {
          const isApprox = baseIpa.startsWith("~");
          const core = stripIpaDecorators(baseIpa);
          const suffix = core.endsWith("ɫ") ? "i" : "ɫi";
          return `${isApprox ? "~" : ""}/${core}${suffix}/`;
        }
      }
    }

    const numeric = word.replace(/,/g, "");
    if (/^\d{1,4}$/.test(numeric)) {
      const parts = numberToWords(Number.parseInt(numeric, 10));
      if (parts.length > 0) {
        const cores = parts.map((p) => stripIpaDecorators(this.resolve(p)));
        return `/${cores.join(" ")}/`;
      }
    }

    return null;
  }

  resolve(rawWord) {
    const word = normalizeWordToken(rawWord);
    if (!word) {
      return "";
    }
    const direct = this._lookupDirect(word);
    if (direct) {
      return direct;
    }
    const morph = this._lookupMorphological(word);
    if (morph) {
      return morph;
    }
    return graphemeToIpa(word);
  }
}

export function segmentIpaPhonemes(ipaStr) {
  const clean = normalizeGaIpaCore(ipaStr);
  const phonemes = [];
  let i = 0;
  while (i < clean.length) {
    let matched = false;
    for (const pair of MULTI_CHAR_PHONEMES) {
      if (clean.startsWith(pair, i)) {
        phonemes.push(pair);
        i += pair.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      phonemes.push(clean[i]);
      i += 1;
    }
  }
  return phonemes;
}

function phonemeSubstitutionCost(a, b) {
  if (a === b) return 0;
  if (VOICING_PAIR_MAP.get(a) === b) return 0.55;
  const key = `${a}|${b}`;
  if (CLOSE_VOWEL_PAIRS.has(key)) return 0.55;
  if (CLOSE_CONSONANT_PAIRS.has(key)) return 0.68;
  const aIsVowel = VOWEL_PHONEMES.has(a);
  const bIsVowel = VOWEL_PHONEMES.has(b);
  if (aIsVowel === bIsVowel) return 0.92;
  return 1.0;
}

function weightedPhonemeDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Float64Array(n + 1);
  let curr = new Float64Array(n + 1);
  for (let j = 0; j <= n; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = phonemeSubstitutionCost(ai, b[j - 1]);
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function levenshteinChars(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = ai === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function computeWordScore(targetWord, heardWord, ipaDict) {
  const target = normalizeWordToken(targetWord);
  const heard = normalizeWordToken(heardWord);
  if (!target || !heard) {
    return 0;
  }
  if (target === heard) {
    return 100;
  }
  if ((target === "u.s" && heard === "us") || (target === "u.k" && heard === "uk")) {
    return 100;
  }

  const targetIpa = ipaDict.resolve(target);
  const heardIpa = ipaDict.resolve(heard);
  const targetPhonemes = segmentIpaPhonemes(targetIpa);
  const heardPhonemes = segmentIpaPhonemes(heardIpa);

  if (
    targetPhonemes.length > 0 &&
    targetPhonemes.join("") === heardPhonemes.join("")
  ) {
    return 100;
  }

  const maxPhonLen = Math.max(targetPhonemes.length, heardPhonemes.length, 1);
  const dist = weightedPhonemeDistance(targetPhonemes, heardPhonemes);
  const ipaSim = Math.max(0, 1 - dist / maxPhonLen);

  const targetIsApprox = !targetIpa || targetIpa.startsWith("~");
  const heardIsApprox = !heardIpa || heardIpa.startsWith("~");

  if (!targetIsApprox && !heardIsApprox) {
    return Math.max(0, Math.min(100, Math.round(ipaSim * 100)));
  }

  const targetChars = [...target];
  const heardChars = [...heard];
  const maxCharLen = Math.max(targetChars.length, heardChars.length, 1);
  const charSim = Math.max(0, 1 - levenshteinChars(targetChars, heardChars) / maxCharLen);
  const blended = ipaSim * 0.65 + charSim * 0.35;
  return Math.max(0, Math.min(100, Math.round(blended * 100)));
}

function alignPhonemes(targetPhonemes, heardPhonemes) {
  const m = targetPhonemes.length;
  const n = heardPhonemes.length;
  const cols = n + 1;
  const dp = new Float64Array((m + 1) * cols);
  const bt = new Uint8Array((m + 1) * cols);

  for (let i = 1; i <= m; i++) {
    dp[i * cols] = i;
    bt[i * cols] = 2;
  }
  for (let j = 1; j <= n; j++) {
    dp[j] = j;
    bt[j] = 3;
  }

  for (let i = 1; i <= m; i++) {
    const row = i * cols;
    const prevRow = (i - 1) * cols;
    const ti = targetPhonemes[i - 1];
    for (let j = 1; j <= n; j++) {
      const subCost = phonemeSubstitutionCost(ti, heardPhonemes[j - 1]);
      const diag = dp[prevRow + j - 1] + subCost;
      const del = dp[prevRow + j] + 1;
      const ins = dp[row + j - 1] + 1;

      if (diag <= del && diag <= ins) {
        dp[row + j] = diag;
        bt[row + j] = 1;
      } else if (del <= ins) {
        dp[row + j] = del;
        bt[row + j] = 2;
      } else {
        dp[row + j] = ins;
        bt[row + j] = 3;
      }
    }
  }

  const ops = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const step = bt[i * cols + j];
    if (step === 1) {
      const t = targetPhonemes[i - 1];
      const h = heardPhonemes[j - 1];
      ops.push({ type: t === h ? "eq" : "sub", target: t, heard: h, targetIdx: i - 1 });
      i -= 1;
      j -= 1;
    } else if (step === 2) {
      ops.push({ type: "del", target: targetPhonemes[i - 1], heard: null, targetIdx: i - 1 });
      i -= 1;
    } else {
      ops.push({ type: "ins", target: null, heard: heardPhonemes[j - 1], targetIdx: i });
      j -= 1;
    }
  }
  ops.reverse();
  return ops;
}

export function generatePhonemeCoaching(targetWord, targetIpa, heardWord, heardIpa, score) {
  const cleanTarget = normalizeWordToken(targetWord);
  const cleanHeard = normalizeWordToken(heardWord);

  if (score === null || score === undefined) {
    return {
      category: "ready",
      title: "Ready to Practice",
      tip: "Listen to the native reference first, then record clearly at a natural pace."
    };
  }

  if (score >= 95 || (cleanTarget && cleanTarget === cleanHeard)) {
    return {
      category: "mastered",
      title: "Clear Pronunciation",
      tip: "Spot-on articulation! Sound closely matches General American pronunciation."
    };
  }

  if (!cleanHeard) {
    return {
      category: "omitted",
      title: "Omitted Word",
      tip: `Missed "${cleanTarget || targetWord}" — speak through the whole phrase without trailing off.`
    };
  }

  const tPhonemes = segmentIpaPhonemes(targetIpa);
  const hPhonemes = segmentIpaPhonemes(heardIpa);

  if (score >= 85) {
    return {
      category: "good",
      title: "Good Clarity",
      tip: "Strong pronunciation! Keep your vowel quality and final consonant crisp."
    };
  }

  const ops = alignPhonemes(tPhonemes, hPhonemes);

  for (const op of ops) {
    if (op.type === "sub" && (op.target === "θ" || op.target === "ð")) {
      const isVoiceless = op.target === "θ";
      if (["t", "d", "s", "z", "f", "v"].includes(op.heard)) {
        return {
          category: "th",
          title: "TH Tongue Placement",
          tip: isVoiceless
            ? `Place your tongue lightly between your teeth for /θ/ instead of /${op.heard}/ (unvoiced air flow).`
            : `Place your tongue lightly between your teeth and vibrate your voice for /ð/ instead of /${op.heard}/.`
        };
      }
    }
  }

  for (const op of ops) {
    if (op.type === "sub" && ((op.target === "ɹ" && op.heard === "ɫ") || (op.target === "ɫ" && op.heard === "ɹ"))) {
      return {
        category: "rl",
        title: "/ɹ/ vs /ɫ/ Contrast",
        tip: op.target === "ɹ"
          ? "Curl or bunch your tongue back without touching the roof of your mouth for /ɹ/ instead of /ɫ/."
          : "Touch your tongue tip firmly against the ridge behind your upper front teeth for /ɫ/ instead of /ɹ/."
      };
    }
  }

  const trailingOp = ops[ops.length - 1];
  if (trailingOp && trailingOp.type === "del" && !VOWEL_PHONEMES.has(trailingOp.target)) {
    return {
      category: "ending",
      title: "Missed Ending Sound",
      tip: `Missed ending sound /${trailingOp.target}/ — release the final consonant clearly before pausing.`
    };
  }

  if (
    tPhonemes.length > 0 &&
    hPhonemes.length > tPhonemes.length &&
    !VOWEL_PHONEMES.has(tPhonemes[tPhonemes.length - 1]) &&
    trailingOp &&
    trailingOp.type === "ins" &&
    VOWEL_PHONEMES.has(trailingOp.heard)
  ) {
    return {
      category: "extra-syllable",
      title: "Extra Ending Vowel",
      tip: `Avoid adding an extra /${trailingOp.heard}/ vowel sound after the final /${tPhonemes[tPhonemes.length - 1]}/ consonant.`
    };
  }

  for (const op of ops) {
    if (op.type === "sub" && VOICING_PAIR_MAP.get(op.target) === op.heard) {
      const voiceless = VOICELESS_ENDINGS.has(op.target);
      return {
        category: "voicing",
        title: "Voicing Contrast",
        tip: voiceless
          ? `Keep /${op.target}/ unvoiced with a crisp burst of air rather than voicing /${op.heard}/.`
          : `Engage your vocal cords for voiced /${op.target}/ instead of unvoiced /${op.heard}/.`
      };
    }
  }

  for (const op of ops) {
    if (op.type === "sub" && VOWEL_PHONEMES.has(op.target) && VOWEL_PHONEMES.has(op.heard)) {
      if ((op.target === "i" && op.heard === "ɪ") || (op.target === "ɪ" && op.heard === "i")) {
        return {
          category: "vowel",
          title: "Tense vs Lax Vowel",
          tip: op.target === "i"
            ? "Stretch into a tense, bright /i/ (like 'sheep') instead of short relaxed /ɪ/ (like 'ship')."
            : "Keep /ɪ/ short and relaxed (like 'ship') rather than stretching to /i/ (like 'sheep')."
        };
      }
      if ((op.target === "æ" && op.heard === "ɛ") || (op.target === "ɛ" && op.heard === "æ")) {
        return {
          category: "vowel",
          title: "Vowel Jaw Opening",
          tip: op.target === "æ"
            ? "Drop your jaw slightly wider for /æ/ (like 'bad') instead of /ɛ/ (like 'bed')."
            : "Keep your jaw mid-relaxed for /ɛ/ (like 'bed') instead of wide /æ/ (like 'bad')."
        };
      }
      return {
        category: "vowel",
        title: "Vowel Quality Shift",
        tip: `Target the /${op.target}/ vowel sound instead of /${op.heard}/ — listen slowly and match mouth shape.`
      };
    }
  }

  const deletedSounds = ops.filter((o) => o.type === "del").map((o) => `/${o.target}/`);
  if (deletedSounds.length > 0) {
    return {
      category: "omission",
      title: "Dropped Sound",
      tip: `Include the ${deletedSounds[0]} sound clearly inside "${cleanTarget}" — try listening at 0.7x speed.`
    };
  }

  const firstSub = ops.find((o) => o.type === "sub");
  if (firstSub) {
    return {
      category: "substitution",
      title: "Sound Adjustment",
      tip: `Aim for /${firstSub.target}/ instead of /${firstSub.heard}/ — compare Target and Heard IPA side by side.`
    };
  }

  return {
    category: "general",
    title: "Rhythm & Clarity",
    tip: `Listen slowly to "${cleanTarget}" and match each syllable stress cleanly.`
  };
}

function splitParagraphSentences(paragraph) {
  const cleanPara = paragraph.replace(/\s+/g, " ").trim();
  if (!cleanPara) {
    return [];
  }

  let rawSegments = [];
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
    for (const part of segmenter.segment(cleanPara)) {
      const seg = part.segment.trim();
      if (seg) {
        rawSegments.push(seg);
      }
    }
  } else {
    rawSegments = cleanPara
      .split(/(?<=[.!?]["')\u201D\u2019\]]*)\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  const merged = [];
  for (let i = 0; i < rawSegments.length; i++) {
    let current = rawSegments[i];
    while (i + 1 < rawSegments.length) {
      const tokens = current.trim().split(/\s+/);
      const rawLast = tokens[tokens.length - 1] || "";
      const lastToken = normalizeUnicodePunctuation(rawLast)
        .replace(/^["'(\[]+|["')\],;:]+$/g, "")
        .toLowerCase();
      const nextSeg = rawSegments[i + 1];
      const isInitialSplit =
        /^[a-z]\.$/i.test(lastToken) && /^[a-z]\./i.test(nextSeg);
      if (isInitialSplit) {
        i += 1;
        current = `${current}${nextSeg}`.replace(/\s+/g, " ").trim();
      } else if (ABBREVIATIONS.has(lastToken)) {
        i += 1;
        const glue = nextSeg.startsWith(",") || nextSeg.startsWith(";") ? "" : " ";
        current = `${current}${glue}${nextSeg}`.replace(/\s+/g, " ").trim();
      } else {
        break;
      }
    }
    if (current) {
      merged.push(current);
    }
  }
  return merged;
}

function splitSentences(text) {
  const normalized = stripInvisibleAndNormalizeSpaces(text).trim();
  if (!normalized) {
    return [];
  }
  const paragraphs = normalized.split(/\n\s*\n+/);
  const all = [];
  for (const para of paragraphs) {
    const segs = splitParagraphSentences(para);
    for (const s of segs) {
      if (s) {
        all.push(s);
      }
    }
  }
  return all;
}

export function splitRawTokens(sentenceText) {
  return stripInvisibleAndNormalizeSpaces(sentenceText)
    .replace(/(\u2014|\u2013|--+)/g, " $1 ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function extractWordsFromText(text) {
  const tokens = splitRawTokens(text);
  const out = [];
  for (const tok of tokens) {
    const clean = normalizeWordToken(tok);
    if (clean) {
      out.push(clean);
    }
  }
  return out;
}

export function parsePassage(text, ipaDict = new IpaDictionary()) {
  const sentencesText = splitSentences(text);
  const parsed = [];
  for (const sentenceText of sentencesText) {
    const rawTokens = splitRawTokens(sentenceText);
    if (rawTokens.length === 0) continue;

    const sentenceIdx = parsed.length;
    const words = rawTokens.map((raw, wordIdx) => {
      const clean = normalizeWordToken(raw);
      const isPunctuation = clean.length === 0;
      const ipa = isPunctuation ? "" : ipaDict.resolve(clean);
      return {
        sentenceIdx,
        wordIdx,
        raw,
        clean,
        ipa,
        isPunctuation,
        score: null,
        bestScore: null,
        attempts: 0,
        status: "neutral",
        heard: "",
        heardIpa: ""
      };
    });

    if (!words.some((w) => !w.isPunctuation)) {
      continue;
    }

    parsed.push({
      sentenceIdx,
      text: sentenceText,
      words,
      accuracy: null,
      wpm: null,
      longPauseCount: 0
    });
  }
  return parsed;
}

function tokenizeHypothesis(spokenText) {
  const rawTokens = splitRawTokens(spokenText);
  const expanded = [];
  for (const raw of rawTokens) {
    const clean = normalizeWordToken(raw);
    if (!clean) continue;
    for (const sub of expandWordToken(clean)) {
      expanded.push({ token: sub, rawClean: clean });
    }
  }
  return expanded;
}

function joinTokensIpa(tokens, ipaDict) {
  if (!tokens || tokens.length === 0) {
    return "";
  }
  if (tokens.length === 1) {
    return ipaDict.resolve(tokens[0]);
  }
  let anyApprox = false;
  const cores = tokens.map((tok) => {
    const ipa = ipaDict.resolve(tok);
    if (ipa.startsWith("~")) anyApprox = true;
    return stripIpaDecorators(ipa);
  });
  return `${anyApprox ? "~" : ""}/${cores.join(" ")}/`;
}

export function evaluateTokens(refWords, spokenText, ipaDict) {
  const activeRefWords = refWords.filter((w) => w && !w.isPunctuation && w.clean);
  if (activeRefWords.length === 0) {
    return { wordResults: [], overallAccuracy: null, spokenWordCount: 0 };
  }

  const expandedRef = [];
  for (let idx = 0; idx < activeRefWords.length; idx++) {
    const parts = expandWordToken(activeRefWords[idx].clean);
    for (const part of parts) {
      expandedRef.push({ token: part, originIndex: idx });
    }
  }

  const expandedHyp = tokenizeHypothesis(spokenText);
  const M = expandedRef.length;
  const N = expandedHyp.length;

  if (N === 0) {
    const emptyResults = activeRefWords.map((w) => ({
      sentenceIdx: w.sentenceIdx,
      wordIdx: w.wordIdx,
      score: 0,
      status: "major",
      heard: "",
      heardIpa: ""
    }));
    return { wordResults: emptyResults, overallAccuracy: 0, spokenWordCount: 0 };
  }

  const DEL_COST = 1.0;
  const INS_COST = 0.85;
  const cols = N + 1;
  const dp = new Float64Array((M + 1) * cols);
  const bt = new Uint8Array((M + 1) * cols);
  const scoreCache = new Map();

  const getScore = (refTok, hypTok) => {
    const key = `${refTok}\0${hypTok}`;
    let val = scoreCache.get(key);
    if (val === undefined) {
      val = computeWordScore(refTok, hypTok, ipaDict);
      scoreCache.set(key, val);
    }
    return val;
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
      const hypTok = expandedHyp[j - 1].token;
      const sim = getScore(refTok, hypTok);
      const diagCost = dp[prevRowOffset + (j - 1)] + (1 - sim / 100);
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
  let i = M;
  let j = N;
  while (i > 0 || j > 0) {
    const step = bt[i * cols + j];
    if (step === 1) {
      const refTok = expandedRef[i - 1].token;
      const hypTok = expandedHyp[j - 1].token;
      perRefSub[i - 1] = {
        subScore: getScore(refTok, hypTok),
        hypToken: hypTok
      };
      i -= 1;
      j -= 1;
    } else if (step === 2) {
      perRefSub[i - 1] = { subScore: 0, hypToken: null };
      i -= 1;
    } else {
      j -= 1;
    }
  }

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

    const matchedTokens = subs.map((s) => s.hypToken).filter(Boolean);
    const heard = matchedTokens.join(" ");
    const heardIpa = joinTokensIpa(matchedTokens, ipaDict);
    totalScore += score;

    return {
      sentenceIdx: w.sentenceIdx,
      wordIdx: w.wordIdx,
      score,
      status: classifyScore(score),
      heard,
      heardIpa
    };
  });

  const overallAccuracy = Math.round(totalScore / activeRefWords.length);
  const rawSpokenCount = splitRawTokens(spokenText).filter((t) => normalizeWordToken(t)).length;
  return { wordResults, overallAccuracy, spokenWordCount: rawSpokenCount };
}

export function evaluateSingleWord(targetWord, spokenText, ipaDict) {
  const target = normalizeWordToken(targetWord);
  const targetIpa = ipaDict.resolve(target);
  const rawTokens = splitRawTokens(spokenText)
    .map(normalizeWordToken)
    .filter(Boolean);

  if (!target || rawTokens.length === 0) {
    return {
      target,
      targetIpa,
      heard: "",
      heardIpa: "",
      score: 0,
      status: "major"
    };
  }

  const targetExpanded = expandWordToken(target);
  const candidates = new Set();

  for (const tok of rawTokens) {
    candidates.add(tok);
    for (const sub of expandWordToken(tok)) {
      candidates.add(sub);
    }
  }
  for (let i = 0; i < rawTokens.length - 1; i++) {
    candidates.add(`${rawTokens[i]}${rawTokens[i + 1]}`);
    candidates.add(`${rawTokens[i]} ${rawTokens[i + 1]}`);
  }
  for (let i = 0; i < rawTokens.length - 2; i++) {
    candidates.add(`${rawTokens[i]}${rawTokens[i + 1]}${rawTokens[i + 2]}`);
    candidates.add(`${rawTokens[i]} ${rawTokens[i + 1]} ${rawTokens[i + 2]}`);
  }
  candidates.add(rawTokens.join(""));
  candidates.add(rawTokens.join(" "));

  let best = {
    heard: rawTokens.join(" "),
    heardIpa: joinTokensIpa(rawTokens, ipaDict),
    score: -1
  };

  for (const cand of candidates) {
    if (!cand) continue;
    let score = 0;
    let heardIpa = "";
    if (cand.includes(" ")) {
      const candParts = cand.split(/\s+/).filter(Boolean);
      const targetRef = [{ sentenceIdx: 0, wordIdx: 0, clean: target, isPunctuation: false }];
      const aligned = evaluateTokens(targetRef, cand, ipaDict);
      score = aligned.wordResults[0]?.score ?? 0;
      heardIpa = aligned.wordResults[0]?.heardIpa || joinTokensIpa(candParts, ipaDict);
    } else {
      score = computeWordScore(target, cand, ipaDict);
      heardIpa = ipaDict.resolve(cand);
    }

    if (
      score > best.score ||
      (score === best.score && cand === target)
    ) {
      best = {
        heard: cand,
        heardIpa,
        score
      };
    }
  }

  if (targetExpanded.length > 1) {
    const targetRef = [{ sentenceIdx: 0, wordIdx: 0, clean: target, isPunctuation: false }];
    const aligned = evaluateTokens(targetRef, rawTokens.join(" "), ipaDict);
    const res = aligned.wordResults[0];
    if (res && res.score > best.score) {
      best = {
        heard: res.heard || rawTokens.join(" "),
        heardIpa: res.heardIpa || joinTokensIpa(rawTokens, ipaDict),
        score: res.score
      };
    }
  }

  const finalScore = Math.max(0, best.score);
  return {
    target,
    targetIpa,
    heard: best.heard,
    heardIpa: best.heardIpa,
    score: finalScore,
    status: classifyScore(finalScore)
  };
}
