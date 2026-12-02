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
  ["my", "/maɪ/"],
  ["your", "/jʊɹ/"],
  ["his", "/hɪz/"],
  ["her", "/hɝ/"],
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
  ["pronunciation", "/pɹəˌnənsiˈeɪʃən/"],
  ["colonel", "/ˈkɝnəɫ/"],
  ["kernel", "/ˈkɝnəɫ/"],
  ["through", "/ˈθɹu/"],
  ["thought", "/ˈθɔt/"],
  ["though", "/ˈðoʊ/"],
  ["thorough", "/ˈθɝoʊ/"],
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
  ["twenty", "/ˈtwɛni/"],
  ["hundred", "/ˈhəndɹəd/"],
  ["thousand", "/ˈθaʊzənd/"]
]);

const MULTI_CHAR_PHONEMES = ["tʃ", "dʒ", "eɪ", "aɪ", "ɔɪ", "aʊ", "oʊ"];
const SIBILANT_ENDINGS = ["tʃ", "dʒ", "s", "z", "ʃ", "ʒ"];
const VOICELESS_ENDINGS = new Set(["p", "t", "k", "f", "θ", "s", "ʃ", "tʃ"]);
const VOICELESS_ED_ENDINGS = new Set(["p", "k", "f", "θ", "s", "ʃ", "tʃ"]);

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

function getFinalPhoneme(ipaStr) {
  const raw = stripIpaDecorators(ipaStr).replace(/[ˈˌː\s]/g, "");
  for (const multi of MULTI_CHAR_PHONEMES) {
    if (raw.endsWith(multi)) {
      return multi;
    }
  }
  return raw.slice(-1);
}

function graphemeToIpa(word) {
  let w = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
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
  }

  get size() {
    return this._size;
  }

  loadFromObject(obj, { assumeLowercase = false } = {}) {
    if (assumeLowercase && obj && typeof obj === "object") {
      this.dict = obj;
      this._size = Object.keys(obj).length;
      this.loaded = this._size > 0;
      return;
    }
    this.dict = Object.create(null);
    this._size = 0;
    if (obj && typeof obj === "object") {
      for (const key in obj) {
        if (!Object.hasOwn(obj, key)) continue;
        const val = obj[key];
        if (typeof val === "string" && val) {
          const lower = key.toLowerCase();
          if (!Object.hasOwn(this.dict, lower)) {
            this._size += 1;
          }
          this.dict[lower] = val;
        }
      }
    }
    this.loaded = this._size > 0;
  }

  async load(url = "./ipa-dict.json") {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        return false;
      }
      const data = await response.json();
      this.loadFromObject(data, { assumeLowercase: true });
      return this.loaded;
    } catch {
      this.loaded = false;
      return false;
    }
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
  let clean = String(ipaStr || "")
    .replace(/[~\/ˈˌː\s]/g, "")
    .replace(/g/g, "ɡ")
    .replace(/r/g, "ɹ")
    .replace(/l/g, "ɫ")
    .replace(/ʌ/g, "ə")
    .replace(/ɚ/g, "ɝ")
    .replace(/ɜ/g, "ɝ")
    .replace(/əʊ/g, "oʊ");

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

function levenshtein(a, b) {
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
  const ipaSim = 1 - levenshtein(targetPhonemes, heardPhonemes) / maxPhonLen;

  const targetChars = [...target];
  const heardChars = [...heard];
  const maxCharLen = Math.max(targetChars.length, heardChars.length, 1);
  const charSim = 1 - levenshtein(targetChars, heardChars) / maxCharLen;

  const rawScore = Math.max(ipaSim, charSim * 0.85) * 100;
  return Math.max(0, Math.min(100, Math.round(rawScore)));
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

function splitRawTokens(sentenceText) {
  return stripInvisibleAndNormalizeSpaces(sentenceText)
    .replace(/(\u2014|\u2013|--+)/g, " $1 ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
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
      accuracy: null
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
    return { wordResults: [], overallAccuracy: null };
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
    return { wordResults: emptyResults, overallAccuracy: 0 };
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
  return { wordResults, overallAccuracy };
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
