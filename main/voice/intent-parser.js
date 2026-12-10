/**
 * PixelPaw — Offline Rule-Based Voice & Command Intent Parser
 *
 * 100% local & deterministic:
 *  - Normalizes text, strips polite filler words, fixes common speech mis-hearings
 *  - Converts English number words ("twenty five", "one fifty") to digits
 *  - Uses chrono-node for natural dates & times + duration parser ("an hour and a half")
 *  - Plugin-style COMMAND_REGISTRY: add one object { name, category, dangerLevel, examples, patterns, parse }
 *  - Maintains short conversational context for follow-ups ("open chrome" -> "close it", "make it bigger")
 */

const chrono = require('chrono-node');
const { DANGER_LEVELS, hasUnsafeShellSyntax } = require('./safety');
const { levenshtein } = require('./app-index');

const NUMBER_WORDS = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const MISHEARING_FIXES = [
  [/\bpomadoro\b|\bpoma door\b|\bpaloma door\b|\bpamodoro\b/g, 'pomodoro'],
  [/\bcrome\b|\bchome\b|\bkrome\b/g, 'chrome'],
  [/\bspot if i\b|\bspot of i\b|\bspot a fly\b/g, 'spotify'],
  [/\bv s code\b|\bvs code\b|\bvisual studio\b/g, 'vscode'],
  [/\byou tube\b/g, 'youtube'],
  [/\bgit hub\b/g, 'github'],
  [/\bbright ness\b/g, 'brightness'],
  [/\bscreen shot\b|\bscreeen shot\b/g, 'screenshot'],
  [/\bvolum\b|\bball you\b/g, 'volume'],
  [/\bwakeup\b/g, 'wake up'],
  [/\bshut down\b/g, 'shutdown'],
  [/\bpixel paw\b|\bhey pixel\b|\bpixel\b/g, ''],
];

const OUTFIT_MAP = {
  'top hat': { slot: 'head', id: 'top_hat' },
  'party hat': { slot: 'head', id: 'party_hat' },
  'wizard hat': { slot: 'head', id: 'wizard_hat' },
  'wizard': { slot: 'head', id: 'wizard_hat' },
  beanie: { slot: 'head', id: 'beanie' },
  crown: { slot: 'head', id: 'crown' },
  'santa hat': { slot: 'head', id: 'santa_hat' },
  headphones: { slot: 'head', id: 'headphones' },
  glasses: { slot: 'face', id: 'glasses' },
  sunglasses: { slot: 'face', id: 'sunglasses' },
  shades: { slot: 'face', id: 'sunglasses' },
  'bow tie': { slot: 'neck', id: 'bow_tie' },
  bowtie: { slot: 'neck', id: 'bow_tie' },
  bandana: { slot: 'neck', id: 'bandana' },
  scarf: { slot: 'neck', id: 'scarf' },
  collar: { slot: 'neck', id: 'collar_bell' },
  bell: { slot: 'neck', id: 'collar_bell' },
  cape: { slot: 'back', id: 'cape' },
  backpack: { slot: 'back', id: 'backpack' },
};

const FUR_MAP = {
  orange: 'orange_tabby',
  tabby: 'orange_tabby',
  'orange tabby': 'orange_tabby',
  ginger: 'orange_tabby',
  black: 'black',
  dark: 'black',
  midnight: 'black',
  white: 'white',
  snow: 'white',
  grey: 'grey',
  gray: 'grey',
  silver: 'grey',
  calico: 'calico',
  spotted: 'calico',
};

function convertNumberWords(text) {
  let s = text
    .replace(/\b(?:an|1) hour and (?:a )?half\b/g, '90 minutes')
    .replace(/\bhalf an hour\b/g, '30 minutes')
    .replace(/\ban hour\b/g, '1 hour')
    .replace(/\ba minute\b/g, '1 minute')
    .replace(/\ba second\b/g, '1 second')
    .replace(/\ba half\b/g, 'half')
    .replace(/\ba couple(?: of)?\b/g, '2')
    .replace(/\ba few\b/g, '3');

  // Compound "twenty five" -> "25", "one hundred fifty" -> "150", "one fifty" -> "150"
  const tokens = s.split(/\s+/);
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    if (w in NUMBER_WORDS) {
      let val = NUMBER_WORDS[w];
      if (tokens[i + 1] === 'hundred') {
        val *= 100;
        i++;
        if (tokens[i + 1] in NUMBER_WORDS) {
          val += NUMBER_WORDS[tokens[++i]];
          if (val % 10 === 0 && tokens[i + 1] in NUMBER_WORDS && NUMBER_WORDS[tokens[i + 1]] < 10) {
            val += NUMBER_WORDS[tokens[++i]];
          }
        }
      } else if (val >= 20 && val <= 90 && tokens[i + 1] in NUMBER_WORDS && NUMBER_WORDS[tokens[i + 1]] < 10) {
        val += NUMBER_WORDS[tokens[++i]];
      }
      out.push(String(val));
    } else {
      out.push(w);
    }
  }
  return out.join(' ');
}

function normalizeText(raw) {
  let s = String(raw || '').toLowerCase().trim();
  s = s.replace(/[?!,;'’]+|\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  s = s
    .replace(/\bwhat s\b/g, 'what is')
    .replace(/\bwhats\b/g, 'what is')
    .replace(/\bhow s\b/g, 'how is')
    .replace(/\bdon t\b/g, 'do not');

  for (const [re, rep] of MISHEARING_FIXES) {
    s = s.replace(re, rep);
  }
  s = s.replace(/\s+/g, ' ').trim();

  // Strip polite prefixes
  s = s.replace(/^(please|can you|could you|would you|will you|hey|hi|hello|yo|ok|okay)\s+/g, '');
  s = s.replace(/^(please|can you|could you|would you|will you)\s+/g, '');
  s = s.replace(/\s+(please|for me|right now|now)$/g, '').trim();

  return convertNumberWords(s);
}

function parseDurationSeconds(text) {
  const s = convertNumberWords(String(text || '').toLowerCase());
  const re = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\b/g;
  let total = 0;
  let matched = false;
  let m;
  while ((m = re.exec(s)) !== null) {
    matched = true;
    const val = parseFloat(m[1]);
    const u = m[2][0];
    if (u === 'h') total += val * 3600;
    else if (u === 'm') total += val * 60;
    else total += val;
  }
  if (matched && total > 0) return Math.round(total);
  const plain = s.match(/\b(\d+)\b/);
  return plain ? Math.max(1, Number(plain[1]) * 60) : null;
}

function findBestOutfit(query) {
  const clean = query.toLowerCase().replace(/^(a|an|the|my|your)\s+/i, '').trim();
  if (OUTFIT_MAP[clean]) return OUTFIT_MAP[clean];
  for (const [k, v] of Object.entries(OUTFIT_MAP)) {
    if (clean.includes(k) || levenshtein(clean, k) <= 2) return v;
  }
  return null;
}

function findBestFur(query) {
  const clean = query.toLowerCase().trim();
  if (FUR_MAP[clean]) return FUR_MAP[clean];
  for (const [k, v] of Object.entries(FUR_MAP)) {
    if (clean.includes(k)) return v;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Plugin-Style Command Registry
// ---------------------------------------------------------------------------
const COMMAND_REGISTRY = [
  // Confirmations / Cancellation / Repeat / Help
  {
    name: 'voice.confirm_yes',
    category: 'System & Safety',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Confirm a pending action',
    examples: ['yes', 'confirm', 'go ahead', 'do it'],
    parse: (norm) =>
      /^(yes|yeah|yep|yup|sure|confirm|ok|okay|do it|go ahead|proceed)$/.test(norm)
        ? { slots: {}, confidence: 0.98, spoken_confirmation: 'Confirmed.' }
        : null,
  },
  {
    name: 'voice.confirm_no',
    category: 'System & Safety',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Cancel a pending confirmation or current action',
    examples: ['no', 'cancel', 'never mind', 'abort'],
    parse: (norm) =>
      /^(no|nope|nah|cancel|never mind|nevermind|abort|forget it)$/.test(norm)
        ? { slots: {}, confidence: 0.98, spoken_confirmation: 'Okay, cancelled.' }
        : null,
  },
  {
    name: 'voice.repeat',
    category: 'Help',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Repeat the last spoken response',
    examples: ['repeat that', 'say that again'],
    parse: (norm) =>
      /^(repeat|repeat that|say that again|what did you say)$/.test(norm)
        ? { slots: {}, confidence: 0.95, spoken_confirmation: '' }
        : null,
  },
  {
    name: 'voice.help',
    category: 'Help',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'List supported voice command categories',
    examples: ['what can you do', 'help', 'commands'],
    parse: (norm) =>
      /^(help|commands|what can you do|what commands do you know)$/.test(norm)
        ? { slots: {}, confidence: 0.96, spoken_confirmation: 'Here is what I can help with!' }
        : null,
  },

  // Time & Date
  {
    name: 'time.now',
    category: 'Time & Date',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Speak and show the current local time',
    examples: ['what time is it', 'tell me the time', 'time'],
    parse: (norm) =>
      /^(?:tell me\s+)?(?:time|clock|what time is it|what is the time|the time|current time)$/.test(norm)
        ? { slots: {}, confidence: 0.97 }
        : null,
  },
  {
    name: 'time.date',
    category: 'Time & Date',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Speak and show today’s date',
    examples: ['what is today s date', 'what day is it', 'date'],
    parse: (norm) =>
      /^(date|today|what is the date|what is today s date|what is todays date|what day is it|what day is today)$/.test(norm)
        ? { slots: {}, confidence: 0.96 }
        : null,
  },

  // Timers
  {
    name: 'timer.pomodoro',
    category: 'Timers',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Start a Pomodoro focus timer (default 25 min)',
    examples: ['start a 25 minute pomodoro', 'start pomodoro'],
    parse: (norm) => {
      if (!/\bpomodoro\b/.test(norm)) return null;
      const secs = parseDurationSeconds(norm) || 25 * 60;
      return { slots: { seconds: secs, label: 'Pomodoro' }, confidence: 0.96 };
    },
  },
  {
    name: 'timer.status',
    category: 'Timers',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Check remaining time on active timers',
    examples: ['how much time is left', 'check timers', 'timers'],
    parse: (norm) =>
      /^(timers|check timer|check timers|how much time is left|time left|timer status)$/.test(norm)
        ? { slots: {}, confidence: 0.95 }
        : null,
  },
  {
    name: 'timer.extend',
    category: 'Timers',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Add extra minutes to the active timer',
    examples: ['add 5 more minutes', 'extend timer by 10 minutes'],
    parse: (norm) => {
      if (!/(add|extend).*(more\s+)?(minute|minutes|min|mins|second|seconds|hour|hours)/.test(norm)) return null;
      const secs = parseDurationSeconds(norm);
      if (!secs) return null;
      return { slots: { seconds: secs }, confidence: 0.94 };
    },
  },
  {
    name: 'timer.pause',
    category: 'Timers',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Pause or resume the active timer',
    examples: ['pause the timer', 'resume the timer'],
    parse: (norm) => {
      if (/^(pause|hold)\s+(the\s+)?timer$/.test(norm)) return { slots: { action: 'pause' }, confidence: 0.95 };
      if (/^(resume|unpause|continue)\s+(the\s+)?timer$/.test(norm)) return { slots: { action: 'resume' }, confidence: 0.95 };
      return null;
    },
  },
  {
    name: 'timer.cancel',
    category: 'Timers',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Cancel or stop active timers',
    examples: ['cancel the timer', 'stop the timer'],
    parse: (norm) =>
      /^(cancel|stop|clear|delete)\s+(the\s+|my\s+|all\s+)?timers?$/.test(norm)
        ? { slots: {}, confidence: 0.96 }
        : null,
  },
  {
    name: 'timer.add',
    category: 'Timers',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Set a countdown timer',
    examples: ['set a timer for 10 minutes', 'timer 5m Tea', 'timer 45s'],
    parse: (norm, raw) => {
      if (!/\btimer\b/.test(norm)) return null;
      const secs = parseDurationSeconds(norm);
      if (!secs) return null;
      const labelMatch = raw.match(/(?:called|named|for)\s+([a-zA-Z0-9 ]{2,24})$/i);
      let label = 'Timer';
      if (labelMatch && !/\d|minute|second|hour/i.test(labelMatch[1])) {
        label = labelMatch[1].trim();
      } else {
        const shortM = norm.match(/^timer\s+\S+\s+(.+)$/);
        if (shortM) label = shortM[1].trim().slice(0, 32);
      }
      return { slots: { seconds: secs, label }, confidence: 0.95 };
    },
  },

  // Calendar
  {
    name: 'calendar.agenda',
    category: 'Calendar',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Read today’s or upcoming scheduled events',
    examples: ['what is on my schedule today', 'show my agenda', 'upcoming events'],
    parse: (norm) =>
      /\b(agenda|upcoming events|what is on my calendar|what is on my schedule|show my schedule|my schedule)\b/.test(norm) ||
      norm === 'calendar' ||
      norm === 'schedule'
        ? { slots: {}, confidence: 0.94 }
        : null,
  },
  {
    name: 'calendar.delete_last',
    category: 'Calendar',
    dangerLevel: DANGER_LEVELS.MEDIUM,
    description: 'Delete the most recently saved calendar event',
    examples: ['delete the last event', 'remove last calendar event'],
    parse: (norm) =>
      /^(delete|remove|cancel)\s+(the\s+)?last\s+(calendar\s+)?event$/.test(norm)
        ? { slots: {}, confidence: 0.94 }
        : null,
  },
  {
    name: 'calendar.remind',
    category: 'Calendar',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Set a spoken reminder in N minutes or at a time',
    examples: ['remind me to call mom in 30 minutes'],
    parse: (norm, raw) => {
      const m = norm.match(/^remind me to (.+)$/);
      if (!m) return null;
      const text = raw.replace(/.*remind me to\s+/i, '').trim();
      const parsed = chrono.parse(text, new Date(), { forwardDate: true });
      if (parsed.length > 0) {
        return { slots: { text }, confidence: 0.94 };
      }
      const secs = parseDurationSeconds(text);
      if (secs) {
        const title = text.replace(/\bin\s+.+$/i, '').trim() || 'Reminder';
        return { slots: { seconds: secs, title }, confidence: 0.92 };
      }
      return { slots: { text }, confidence: 0.72 };
    },
  },
  {
    name: 'calendar.add',
    category: 'Calendar',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Add a natural-language calendar event and export .ics',
    examples: ['add dentist tomorrow at 3 pm to my calendar', 'add Meeting tomorrow 3pm'],
    parse: (norm, raw) => {
      if (!/^(add|schedule|create)\b/.test(norm)) return null;
      const cleaned = raw
        .replace(/^(please|can you|could you)\s+/i, '')
        .replace(/^(add|schedule|create)\s+(an?\s+event\s+)?/i, '')
        .replace(/\s+to my calendar$/i, '')
        .trim();
      const parsed = chrono.parse(cleaned, new Date(), { forwardDate: true });
      if (parsed.length === 0) return null;
      return { slots: { text: cleaned }, confidence: 0.94 };
    },
  },

  // Pet Controls
  {
    name: 'pet.stop_talking',
    category: 'Pet Control',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Stop the cat from speaking immediately',
    examples: ['be quiet', 'stop talking', 'shush', 'shut up'],
    parse: (norm) =>
      /^(be quiet|quiet|stop talking|hush|shush|shut up|silence)$/.test(norm)
        ? { slots: {}, confidence: 0.98 }
        : null,
  },
  {
    name: 'pet.size_set',
    category: 'Pet Control',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Resize the desktop pet (bigger, smaller, or exact %)',
    examples: ['make yourself bigger', 'make it smaller', 'set size to 150 percent'],
    parse: (norm, _raw, ctx) => {
      const pctMatch = norm.match(/(?:set\s+)?size\s+(?:to\s+)?(\d+)/);
      if (pctMatch) {
        return { slots: { size: Number(pctMatch[1]) }, confidence: 0.96 };
      }
      if (/(make\s+(yourself|the pet|cat|it)|get|grow)\s+(bigger|larger)/.test(norm) || norm === 'bigger') {
        return { slots: { delta: 25 }, confidence: 0.94 };
      }
      if (/(make\s+(yourself|the pet|cat|it)|get|shrink)\s+(smaller|tinier)/.test(norm) || norm === 'smaller') {
        return { slots: { delta: -25 }, confidence: 0.94 };
      }
      if (ctx?.lastSubject === 'size' && /^(bigger|smaller)$/.test(norm)) {
        return { slots: { delta: norm === 'bigger' ? 25 : -25 }, confidence: 0.9 };
      }
      return null;
    },
  },
  {
    name: 'pet.outfit_wear',
    category: 'Pet Control',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Equip an outfit item or seasonal preset',
    examples: ['wear a top hat', 'put on sunglasses', 'outfit wizard_hat'],
    parse: (norm) => {
      const m = norm.match(/^(?:wear|put on|equip|outfit)\s+(.+)$/);
      if (!m) return null;
      const arg = m[1].trim();
      if (arg === 'clear' || arg === 'none') {
        return { slots: { clearAll: true }, confidence: 0.95 };
      }
      const match = findBestOutfit(arg);
      if (match) return { slots: { outfit: match }, confidence: 0.94 };
      if (['winter', 'birthday', 'halloween', 'santa'].includes(arg)) {
        return { slots: { preset: arg }, confidence: 0.94 };
      }
      return null;
    },
  },
  {
    name: 'pet.outfit_remove',
    category: 'Pet Control',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Remove a specific outfit or clear all outfits',
    examples: ['take off the hat', 'remove glasses', 'clear outfits'],
    parse: (norm) => {
      if (/^(clear|remove all|take off all)\s+outfits?$/.test(norm)) {
        return { slots: { clearAll: true }, confidence: 0.96 };
      }
      const m = norm.match(/^(?:take off|remove)\s+(?:the\s+|my\s+|your\s+)?(.+)$/);
      if (!m) return null;
      const target = m[1].trim();
      if (target === 'hat') return { slots: { slot: 'head' }, confidence: 0.94 };
      if (target === 'glasses' || target === 'sunglasses') return { slots: { slot: 'face' }, confidence: 0.94 };
      if (target === 'scarf' || target === 'collar' || target === 'bow tie') return { slots: { slot: 'neck' }, confidence: 0.94 };
      if (target === 'cape' || target === 'backpack') return { slots: { slot: 'back' }, confidence: 0.94 };
      const match = findBestOutfit(target);
      if (match) return { slots: { slot: match.slot }, confidence: 0.93 };
      return null;
    },
  },
  {
    name: 'pet.fur',
    category: 'Pet Control',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Change fur color or pattern',
    examples: ['change fur to black', 'make fur calico', 'orange tabby fur'],
    parse: (norm) => {
      const m = norm.match(/(?:change|set|make)?\s*(?:your\s+)?fur\s+(?:color\s+)?(?:to\s+)?(.+)$/);
      if (!m) return null;
      const fur = findBestFur(m[1]);
      return fur ? { slots: { furPattern: fur }, confidence: 0.95 } : null;
    },
  },
  {
    name: 'pet.switch',
    category: 'Pet Control',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Switch between cat, dog, and bird companions',
    examples: ['switch to the dog', 'pet bird', 'change pet to cat'],
    parse: (norm) => {
      const m = norm.match(/^(?:switch|change|pet)\s+(?:pet\s+)?(?:to\s+)?(?:the\s+)?(cat|dog|bird)$/);
      return m ? { slots: { petType: m[1] }, confidence: 0.97 } : null;
    },
  },
  {
    name: 'pet.state',
    category: 'Pet Control',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Control pet sleep, roaming, hiding, and animations',
    examples: ['go to sleep', 'wake up', 'stop walking', 'roam around', 'sit here', 'come to the corner', 'hide', 'show yourself'],
    parse: (norm) => {
      if (/^(go to sleep|sleep|take a nap|nap)$/.test(norm)) return { slots: { action: 'sleep' }, confidence: 0.97 };
      if (/^(wake|wake up)$/.test(norm)) return { slots: { action: 'wake' }, confidence: 0.97 };
      if (/^(stop walking|stay|stay here|stay in one spot|sit here|sit)$/.test(norm)) return { slots: { action: 'stay' }, confidence: 0.95 };
      if (/^(roam|roam around|start walking|walk around)$/.test(norm)) return { slots: { action: 'roam' }, confidence: 0.95 };
      if (/^(come to the corner|go to the corner|corner)$/.test(norm)) return { slots: { action: 'corner' }, confidence: 0.94 };
      if (/^(hide|hide yourself)$/.test(norm)) return { slots: { action: 'hide' }, confidence: 0.96 };
      if (/^(show|show yourself|come back)$/.test(norm)) return { slots: { action: 'show' }, confidence: 0.96 };
      if (/^(jump|hop)$/.test(norm)) return { slots: { action: 'jump' }, confidence: 0.96 };
      if (/^(panel|open panel|open settings)$/.test(norm)) return { slots: { action: 'panel' }, confidence: 0.95 };
      return null;
    },
  },
  {
    name: 'pet.fun',
    category: 'Fun',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Jokes, purr, meow, and playful tricks',
    examples: ['tell me a joke', 'purr', 'meow', 'do a trick'],
    parse: (norm) => {
      if (/\bjoke\b/.test(norm)) return { slots: { kind: 'joke' }, confidence: 0.97 };
      if (/^(purr|purr for me)$/.test(norm)) return { slots: { kind: 'purr' }, confidence: 0.98 };
      if (/^(meow|speak|say meow)$/.test(norm)) return { slots: { kind: 'meow' }, confidence: 0.98 };
      if (/\btrick\b/.test(norm)) return { slots: { kind: 'trick' }, confidence: 0.96 };
      return null;
    },
  },

  // Laptop Control — Apps & Macros
  {
    name: 'apps.refresh',
    category: 'Apps',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Rescan installed applications on this computer',
    examples: ['refresh apps', 'rescan applications'],
    parse: (norm) =>
      /^(refresh|rescan|update)\s+(the\s+)?(app|apps|applications|app index)$/.test(norm)
        ? { slots: {}, confidence: 0.96 }
        : null,
  },
  {
    name: 'apps.close',
    category: 'Apps',
    dangerLevel: DANGER_LEVELS.MEDIUM,
    description: 'Quit an application gracefully',
    examples: ['close chrome', 'quit spotify', 'close it', 'close this window'],
    parse: (norm, _raw, ctx) => {
      if (/^(close this window|close window)$/.test(norm)) {
        return { slots: { currentWindow: true }, confidence: 0.94 };
      }
      const forceMatch = norm.match(/^force\s+(?:close|quit)\s+(.+)$/);
      if (forceMatch) {
        const appName = forceMatch[1].trim() === 'it' && ctx?.lastApp ? ctx.lastApp : forceMatch[1].trim();
        return { slots: { appName, force: true }, confidence: 0.94, dangerLevel: DANGER_LEVELS.HIGH };
      }
      const m = norm.match(/^(?:close|quit|exit)\s+(.+)$/);
      if (!m) return null;
      const target = m[1].trim();
      const appName = target === 'it' && ctx?.lastApp ? ctx.lastApp : target;
      return { slots: { appName, force: false }, confidence: 0.93 };
    },
  },

  // Laptop Control — Files & Folders (Reveal Only)
  {
    name: 'files.open_last_screenshot',
    category: 'Files & Folders',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Reveal the latest screenshot in Finder/Explorer',
    examples: ['open my last screenshot', 'show last screenshot'],
    parse: (norm) =>
      /^(open|show)\s+(my\s+|the\s+)?(last|latest)\s+screenshot$/.test(norm)
        ? { slots: {}, confidence: 0.96 }
        : null,
  },
  {
    name: 'files.open_folder',
    category: 'Files & Folders',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Open Downloads, Documents, Desktop, or Pictures folder',
    examples: ['open downloads folder', 'open desktop'],
    parse: (norm) => {
      if (norm === 'show desktop') return null;
      const m = norm.match(/^(?:open|show)\s+(?:my\s+|the\s+)?(downloads|documents|desktop|pictures|screenshots)(?:\s+folder)?$/);
      return m ? { slots: { folder: m[1] }, confidence: 0.97 } : null;
    },
  },

  // Laptop Control — Web & Search
  {
    name: 'web.search',
    category: 'Web',
    dangerLevel: DANGER_LEVELS.MEDIUM,
    description: 'Search Google in the default browser',
    examples: ['search for cute cats on google', 'google electron docs'],
    parse: (norm, raw) => {
      const m =
        raw.match(/(?:search\s+(?:for\s+)?)(.+?)(?:\s+on\s+google)?$/i) ||
        raw.match(/^google\s+(.+)$/i);
      if (!m) return null;
      const q = m[1].replace(/\s+on\s+google$/i, '').trim();
      return q ? { slots: { query: q }, confidence: 0.93 } : null;
    },
  },
  {
    name: 'web.open',
    category: 'Web',
    dangerLevel: DANGER_LEVELS.MEDIUM,
    description: 'Open a website or bookmark in the default browser',
    examples: ['open youtube', 'open github.com'],
    parse: (norm, _raw, ctx) => {
      const m = norm.match(/^open\s+(.+)$/);
      if (!m) return null;
      const target = m[1].trim();
      const bookmarks = ctx?.bookmarks || {};
      if (bookmarks[target] || /\.[a-z]{2,}(\/|$)/i.test(target) || /^https?:\/\//i.test(target)) {
        return { slots: { target }, confidence: 0.94 };
      }
      return null;
    },
  },

  // Generic App Launch (after folder/website check so "open downloads" & "open youtube" route accurately!)
  {
    name: 'apps.open',
    category: 'Apps',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Launch an installed application',
    examples: ['open chrome', 'open spotify', 'open calculator', 'launch vscode'],
    parse: (norm) => {
      const m = norm.match(/^(?:open|launch|start)\s+(.+)$/);
      if (!m) return null;
      return { slots: { appName: m[1].trim() }, confidence: 0.9 };
    },
  },

  // Laptop Control — Volume, Display, Media, Windows, System Info, Power
  {
    name: 'system.volume_set',
    category: 'Sound & Display',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Set system speaker volume (0–100%)',
    examples: ['set volume to 40', 'volume 60 percent'],
    parse: (norm) => {
      const m = norm.match(/^(?:set\s+)?volume\s+(?:to\s+)?(\d+)(?:\s*percent)?$/);
      return m ? { slots: { level: Number(m[1]) }, confidence: 0.96 } : null;
    },
  },
  {
    name: 'system.volume_step',
    category: 'Sound & Display',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Turn volume up, down, mute, or unmute',
    examples: ['volume up', 'volume down', 'mute', 'unmute'],
    parse: (norm) => {
      if (/^(volume up|turn up( the)? volume|louder|increase volume)$/.test(norm)) return { slots: { action: 'up' }, confidence: 0.96 };
      if (/^(volume down|turn down( the)? volume|quieter|softer|decrease volume)$/.test(norm)) return { slots: { action: 'down' }, confidence: 0.96 };
      if (/^(mute|mute volume|mute audio|mute sound)$/.test(norm)) return { slots: { action: 'mute' }, confidence: 0.97 };
      if (/^(unmute|unmute volume|unmute audio|unmute sound)$/.test(norm)) return { slots: { action: 'unmute' }, confidence: 0.97 };
      return null;
    },
  },
  {
    name: 'system.brightness_step',
    category: 'Sound & Display',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Adjust screen brightness up or down',
    examples: ['brightness up', 'brightness down'],
    parse: (norm) => {
      if (/^(brightness up|turn up( the)? brightness|brighter|increase brightness)$/.test(norm)) {
        return { slots: { action: 'up' }, confidence: 0.96 };
      }
      if (/^(brightness down|turn down( the)? brightness|dimmer|decrease brightness)$/.test(norm)) {
        return { slots: { action: 'down' }, confidence: 0.96 };
      }
      return null;
    },
  },
  {
    name: 'system.dnd',
    category: 'Sound & Display',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Toggle Do Not Disturb focus mode (best effort per OS)',
    examples: ['do not disturb', 'turn on do not disturb'],
    parse: (norm) =>
      /\bdo not disturb\b/.test(norm)
        ? { slots: { enable: !/\boff\b|\bdisable\b/.test(norm) }, confidence: 0.92 }
        : null,
  },
  {
    name: 'system.media',
    category: 'Media',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Control media playback (play/pause, next, previous)',
    examples: ['play pause', 'next track', 'previous track'],
    parse: (norm) => {
      if (/^(play|pause|play pause|pause music|resume music|play music)$/.test(norm)) {
        return { slots: { action: 'play_pause' }, confidence: 0.95 };
      }
      if (/^(next|next track|next song|skip|skip song)$/.test(norm)) {
        return { slots: { action: 'next' }, confidence: 0.96 };
      }
      if (/^(previous|previous track|previous song|last song|go back)$/.test(norm)) {
        return { slots: { action: 'prev' }, confidence: 0.96 };
      }
      return null;
    },
  },
  {
    name: 'system.screenshot',
    category: 'Windows & Desktop',
    dangerLevel: DANGER_LEVELS.MEDIUM,
    description: 'Capture a screenshot to Pictures/Screenshots',
    examples: ['take a screenshot', 'screenshot'],
    parse: (norm) =>
      /^(take a screenshot|take screenshot|screenshot|capture screen)$/.test(norm)
        ? { slots: {}, confidence: 0.97 }
        : null,
  },
  {
    name: 'system.window',
    category: 'Windows & Desktop',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Minimize, maximize, switch window, or show desktop',
    examples: ['show desktop', 'switch window', 'minimize window', 'maximize window'],
    parse: (norm) => {
      if (/^(show desktop|hide all windows)$/.test(norm)) return { slots: { action: 'desktop' }, confidence: 0.95 };
      if (/^(switch window|next window|alt tab)$/.test(norm)) return { slots: { action: 'switch' }, confidence: 0.94 };
      if (/^(minimize|minimize window|minimize this)$/.test(norm)) return { slots: { action: 'minimize' }, confidence: 0.94 };
      if (/^(maximize|maximize window|fullscreen window)$/.test(norm)) return { slots: { action: 'maximize' }, confidence: 0.94 };
      return null;
    },
  },
  {
    name: 'system.info',
    category: 'System Info',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Check battery level, free storage, IP address, or Wi-Fi name',
    examples: ['what is my battery level', 'how much storage is left', 'what is my ip', 'what is my wifi name'],
    parse: (norm) => {
      if (/\bbattery\b/.test(norm)) return { slots: { metric: 'battery' }, confidence: 0.96 };
      if (/\b(storage|disk space|free space)\b/.test(norm)) return { slots: { metric: 'storage' }, confidence: 0.95 };
      if (/\b(ip|ip address|wifi|wi fi|network)\b/.test(norm)) return { slots: { metric: 'network' }, confidence: 0.95 };
      return null;
    },
  },
  {
    name: 'system.lock',
    category: 'Power & Lock',
    dangerLevel: DANGER_LEVELS.MEDIUM,
    description: 'Lock the computer screen',
    examples: ['lock the screen', 'lock computer'],
    parse: (norm) =>
      /^(lock|lock screen|lock the screen|lock my computer|lock laptop)$/.test(norm)
        ? { slots: {}, confidence: 0.97 }
        : null,
  },
  {
    name: 'system.power_sleep',
    category: 'Power & Lock',
    dangerLevel: DANGER_LEVELS.HIGH,
    description: 'Put the computer to sleep (always confirms)',
    examples: ['sleep the computer', 'put laptop to sleep'],
    parse: (norm) =>
      /^(sleep the computer|put the computer to sleep|put computer to sleep|put laptop to sleep|sleep laptop)$/.test(norm)
        ? { slots: {}, confidence: 0.96 }
        : null,
  },
  {
    name: 'system.power_restart',
    category: 'Power & Lock',
    dangerLevel: DANGER_LEVELS.HIGH,
    description: 'Restart the computer (always confirms)',
    examples: ['restart the computer', 'reboot laptop'],
    parse: (norm) =>
      /^(restart|reboot|restart the computer|restart computer|reboot computer|restart laptop)$/.test(norm)
        ? { slots: {}, confidence: 0.96 }
        : null,
  },
  {
    name: 'system.power_shutdown',
    category: 'Power & Lock',
    dangerLevel: DANGER_LEVELS.HIGH,
    description: 'Shut down the computer (always confirms)',
    examples: ['shut down the computer', 'power off'],
    parse: (norm) =>
      /^(?:shutdown|shut down|power off|turn off)(?:\s+(?:the\s+|my\s+)?(?:computer|laptop|pc|mac|system))?$/.test(norm)
        ? { slots: {}, confidence: 0.96 }
        : null,
  },
  {
    name: 'system.dictate',
    category: 'Dictation',
    dangerLevel: DANGER_LEVELS.LOW,
    description: 'Capture free-form dictation (routes to optional whisper.cpp when enabled)',
    examples: ['dictate hello world'],
    parse: (norm, raw) => {
      const m = norm.match(/^(?:dictate|type)\s+(.+)$/);
      if (!m) return null;
      return { slots: { text: raw.replace(/^(?:dictate|type)\s+/i, '').trim() }, confidence: 0.92 };
    },
  },
];

function getAllowedIntentSet() {
  const s = new Set(COMMAND_REGISTRY.map((c) => c.name));
  s.add('macro.run');
  return s;
}

function getCommandCheatSheet() {
  return COMMAND_REGISTRY.filter((c) => !c.name.startsWith('voice.confirm')).map((c) => ({
    name: c.name,
    category: c.category,
    dangerLevel: c.dangerLevel,
    description: c.description,
    examples: c.examples,
  }));
}

class IntentParser {
  constructor() {
    this.context = {
      lastApp: null,
      lastSubject: null,
      lastResponse: '',
    };
  }

  parse(rawText, { asrConfidence = 1.0, macros = [], bookmarks = {} } = {}) {
    const raw = String(rawText || '').trim();
    if (!raw) {
      return { intent: 'unknown', slots: {}, confidence: 0, dangerLevel: DANGER_LEVELS.LOW, raw };
    }

    if (hasUnsafeShellSyntax(raw)) {
      return {
        intent: 'blocked',
        slots: {},
        confidence: 1.0,
        dangerLevel: DANGER_LEVELS.HIGH,
        raw,
        spoken_confirmation: 'I cannot run commands with unsafe characters.',
      };
    }

    const norm = normalizeText(raw);

    // 1. Check user-defined safe macros first (exact / fuzzy trigger match)
    if (Array.isArray(macros) && macros.length > 0) {
      for (const macro of macros) {
        const trigger = normalizeText(macro.trigger || '');
        if (trigger && (norm === trigger || levenshtein(norm, trigger) <= 1)) {
          return {
            intent: 'macro.run',
            slots: { macro },
            confidence: Math.min(1, 0.96 * asrConfidence),
            dangerLevel: DANGER_LEVELS.MEDIUM,
            raw,
            spoken_confirmation: `Running ${macro.trigger}!`,
          };
        }
      }
    }

    // 2. Run through plugin registry
    for (const entry of COMMAND_REGISTRY) {
      const hit = entry.parse(norm, raw, { ...this.context, bookmarks });
      if (hit) {
        const finalConf = Math.max(0, Math.min(1, hit.confidence * (0.4 + 0.6 * asrConfidence)));
        if (entry.name === 'apps.open' && hit.slots?.appName) {
          this.context.lastApp = hit.slots.appName;
        }
        if (entry.name === 'pet.size_set') {
          this.context.lastSubject = 'size';
        }
        return {
          intent: entry.name,
          slots: hit.slots || {},
          confidence: finalConf,
          dangerLevel: hit.dangerLevel || entry.dangerLevel || DANGER_LEVELS.LOW,
          spoken_confirmation: hit.spoken_confirmation || '',
          raw,
        };
      }
    }

    return {
      intent: 'unknown',
      slots: {},
      confidence: 0.2 * asrConfidence,
      dangerLevel: DANGER_LEVELS.LOW,
      raw,
      spoken_confirmation: 'Hmm, I did not understand that. Say help for commands.',
    };
  }
}

module.exports = {
  COMMAND_REGISTRY,
  IntentParser,
  normalizeText,
  parseDurationSeconds,
  getAllowedIntentSet,
  getCommandCheatSheet,
};
