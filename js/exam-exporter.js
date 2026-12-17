(function (root) {
  'use strict';

  var Parser = root.JmuPptParser || null;

  var TYPE_CODE_MAP = {
    '1': '判断题',
    '2': '单选题',
    '3': '多选题',
    '4': '简答题',
    '5': '填空题',
    '6': '不定项选择题',
    '7': '文件题',
    '8': '综合题'
  };

  var DIFFICULTY_MAP = {
    '1': '易',
    '2': '中',
    '3': '难'
  };

  var SECTION_CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

  var LATEX_SYMBOLS = {
    '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\Gamma': 'Γ',
    '\\delta': 'δ', '\\Delta': 'Δ', '\\epsilon': 'ε', '\\varepsilon': 'ε',
    '\\zeta': 'ζ', '\\eta': 'η', '\\theta': 'θ', '\\Theta': 'Θ',
    '\\lambda': 'λ', '\\Lambda': 'Λ', '\\mu': 'μ', '\\nu': 'ν',
    '\\xi': 'ξ', '\\pi': 'π', '\\Pi': 'Π', '\\rho': 'ρ',
    '\\sigma': 'σ', '\\Sigma': 'Σ', '\\tau': 'τ', '\\phi': 'φ',
    '\\varphi': 'φ', '\\Phi': 'Φ', '\\chi': 'χ', '\\psi': 'ψ',
    '\\omega': 'ω', '\\Omega': 'Ω',
    '\\times': '×', '\\cdot': '·', '\\div': '÷', '\\pm': '±', '\\mp': '∓',
    '\\leq': '≤', '\\le': '≤', '\\geq': '≥', '\\ge': '≥',
    '\\neq': '≠', '\\ne': '≠', '\\approx': '≈', '\\equiv': '≡',
    '\\sim': '∼', '\\propto': '∝', '\\infty': '∞',
    '\\sum': '∑', '\\prod': '∏', '\\int': '∫', '\\partial': '∂',
    '\\in': '∈', '\\notin': '∉', '\\subset': '⊂', '\\subseteq': '⊆',
    '\\cup': '∪', '\\cap': '∩', '\\forall': '∀', '\\exists': '∃',
    '\\rightarrow': '→', '\\to': '→', '\\leftarrow': '←',
    '\\Rightarrow': '⇒', '\\Leftarrow': '⇐', '\\Leftrightarrow': '⇔',
    '\\ldots': '…', '\\cdots': '⋯', '\\dots': '…', '\\%': '%'
  };

  var SUP_MAP = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
    '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
    '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'i': 'ⁱ'
  };

  var SUB_MAP = {
    '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
    '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
    '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
    'a': 'ₐ', 'e': 'ₑ', 'i': 'ᵢ', 'j': 'ⱼ', 'k': 'ₖ', 'm': 'ₘ', 'n': 'ₙ',
    'o': 'ₒ', 'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'x': 'ₓ'
  };

  function mapScriptChars(str, map) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      if (!map[str[i]]) return null;
      out += map[str[i]];
    }
    return out;
  }

  function convertLatexExpr(expr) {
    var s = String(expr || '');
    // Unwrap \text{...}, \mathrm{...}, \mathbf{...}, \operatorname{...}
    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|boldsymbol)\s*\{([^{}]*)\}/g, '$1');
    s = s.replace(/\\(?:left|right|displaystyle|textstyle)\b/g, '');
    s = s.replace(/\\[,;:! ]/g, ' ');

    // Overbar & hat (common in statistics: \bar{x}, \hat{y})
    s = s.replace(/\\(?:bar|overline)\s*\{([^{}])\}/g, '$1\u0304');
    s = s.replace(/\\hat\s*\{([^{}])\}/g, '$1\u0302');
    s = s.replace(/\\tilde\s*\{([^{}])\}/g, '$1\u0303');

    // Fractions \frac{a}{b} (iterate up to 3 levels for nested fractions)
    for (var f = 0; f < 3; f++) {
      var prev = s;
      s = s.replace(/\\d?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, function (_, num, den) {
        var n = num.trim();
        var d = den.trim();
        var nSimple = /^[A-Za-z0-9α-ωΑ-Ω]+$/.test(n);
        var dSimple = /^[A-Za-z0-9α-ωΑ-Ω]+$/.test(d);
        return (nSimple ? n : '(' + n + ')') + '/' + (dSimple ? d : '(' + d + ')');
      });
      if (s === prev) break;
    }

    // Square roots \sqrt{x}
    s = s.replace(/\\sqrt\s*\{([^{}]+)\}/g, function (_, inner) {
      var t = inner.trim();
      return /^[A-Za-z0-9]+$/.test(t) ? '√' + t : '√(' + t + ')';
    });

    // Replace known LaTeX command symbols (longest keys first via regex)
    s = s.replace(/\\(?:[a-zA-Z]+|%)/g, function (cmd) {
      return Object.prototype.hasOwnProperty.call(LATEX_SYMBOLS, cmd) ? LATEX_SYMBOLS[cmd] : cmd;
    });

    // Superscripts ^{...} or ^x
    s = s.replace(/\^\{([^{}]+)\}/g, function (full, inner) {
      var mapped = mapScriptChars(inner.trim(), SUP_MAP);
      return mapped || '^(' + inner.trim() + ')';
    });
    s = s.replace(/\^([0-9n])/g, function (_, ch) {
      return SUP_MAP[ch] || '^' + ch;
    });

    // Subscripts _{...} or _x
    s = s.replace(/_\{([^{}]+)\}/g, function (full, inner) {
      var mapped = mapScriptChars(inner.trim(), SUB_MAP);
      return mapped || '_' + inner.trim();
    });
    s = s.replace(/_([0-9ijkmnx])\b/g, function (_, ch) {
      return SUB_MAP[ch] || '_' + ch;
    });

    // Clean leftover single braces around simple tokens
    s = s.replace(/\{([^{}]+)\}/g, '$1');
    return s.replace(/\s{2,}/g, ' ').trim();
  }

  // Prettify inline/block LaTeX math for Word & PDF display (Markdown keeps raw LaTeX intact)
  function prettifyLatex(text) {
    if (typeof text !== 'string' || !text) return '';
    if (text.indexOf('\\') === -1 && text.indexOf('$') === -1 && text.indexOf('^(') === -1 && text.indexOf('_(') === -1) {
      return text;
    }
    var out = text;

    // 1. Convert explicit $$...$$, $...$, \[...\], \(...\) blocks
    out = out.replace(/\$\$([\s\S]+?)\$\$/g, function (_, inner) {
      return convertLatexExpr(inner);
    });
    out = out.replace(/\$([^$\n]+?)\$/g, function (_, inner) {
      return convertLatexExpr(inner);
    });
    out = out.replace(/\\\[([\s\S]+?)\\\]/g, function (_, inner) {
      return convertLatexExpr(inner);
    });
    out = out.replace(/\\\(([\s\S]+?)\\\)/g, function (_, inner) {
      return convertLatexExpr(inner);
    });

    // 2. Convert standalone LaTeX tokens (e.g. from KaTeX annotation or bare expressions)
    if (/\\(?:frac|sqrt|sum|alpha|beta|sigma|mu|bar|hat|leq|geq|neq|times|pm|cdot|div|infty)/.test(out)) {
      out = convertLatexExpr(out);
    }

    // 3. Prettify HTML-converted ^(2) / _(i) from <sup>/<sub>
    out = out.replace(/\^\(([^()]+)\)/g, function (full, inner) {
      var mapped = mapScriptChars(inner.trim(), SUP_MAP);
      return mapped || full;
    });
    out = out.replace(/_\(([^()]+)\)/g, function (full, inner) {
      var mapped = mapScriptChars(inner.trim(), SUB_MAP);
      return mapped || full;
    });

    return out;
  }

  var HTML_NAMED_ENTITIES = {
    nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
    lt: '<', gt: '>', quot: '"', apos: "'", amp: '&',
    ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
    sbquo: '‚', bdquo: '„', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›',
    mdash: '—', ndash: '–', hellip: '…', middot: '·', bull: '•',
    times: '×', divide: '÷', plusmn: '±', minus: '−', deg: '°', permil: '‰',
    le: '≤', ge: '≥', ne: '≠', asymp: '≈', equiv: '≡', infin: '∞',
    radic: '√', sum: '∑', prod: '∏', int: '∫', part: '∂',
    forall: '∀', exist: '∃', isin: '∈', notin: '∉', cap: '∩', cup: '∪',
    sub: '⊂', sube: '⊆', prop: '∝', sim: '∼',
    alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', delta: 'δ', Delta: 'Δ',
    epsilon: 'ε', theta: 'θ', Theta: 'Θ', lambda: 'λ', Lambda: 'Λ',
    mu: 'μ', pi: 'π', Pi: 'Π', rho: 'ρ', sigma: 'σ', Sigma: 'Σ',
    tau: 'τ', phi: 'φ', Phi: 'Φ', omega: 'ω', Omega: 'Ω',
    larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔',
    lArr: '⇐', rArr: '⇒', hArr: '⇔',
    copy: '©', reg: '®', trade: '™', sect: '§',
    yen: '¥', euro: '€', pound: '£', cent: '¢',
    sup1: '¹', sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾',
    prime: '′', Prime: '″'
  };

  function decodeHtmlEntities(str) {
    if (typeof str !== 'string' || !str || str.indexOf('&') === -1) return str || '';
    return str.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z][a-zA-Z0-9]*));/g, function (full, hex, dec, name) {
      if (hex) {
        var hexCode = parseInt(hex, 16);
        if (!isNaN(hexCode) && hexCode >= 0 && hexCode <= 0x10ffff) {
          return typeof String.fromCodePoint === 'function'
            ? String.fromCodePoint(hexCode)
            : String.fromCharCode(hexCode);
        }
        return full;
      }
      if (dec) {
        var decCode = parseInt(dec, 10);
        if (!isNaN(decCode) && decCode >= 0 && decCode <= 0x10ffff) {
          return typeof String.fromCodePoint === 'function'
            ? String.fromCodePoint(decCode)
            : String.fromCharCode(decCode);
        }
        return full;
      }
      if (name) {
        if (Object.prototype.hasOwnProperty.call(HTML_NAMED_ENTITIES, name)) {
          return HTML_NAMED_ENTITIES[name];
        }
        var lower = name.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(HTML_NAMED_ENTITIES, lower)) {
          return HTML_NAMED_ENTITIES[lower];
        }
      }
      return full;
    });
  }

  function normalizeImgUrl(rawUrl, pageProtocol) {
    if (Parser && typeof Parser.normalizeImageUrl === 'function') {
      return Parser.normalizeImageUrl(rawUrl, pageProtocol || 'https:');
    }
    if (typeof rawUrl !== 'string') return null;
    var trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (trimmed.indexOf('//') === 0) {
      trimmed = (pageProtocol === 'http:' ? 'http:' : 'https:') + trimmed;
    }
    try {
      var u = new URL(trimmed);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.href;
    } catch (e) {
      return null;
    }
  }

  function sanitizeFilename(title, fallback) {
    if (Parser && typeof Parser.sanitizeFilename === 'function') {
      return Parser.sanitizeFilename(title, fallback || '课堂派测试');
    }
    var cleaned = String(title || '')
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim();
    return cleaned ? cleaned.slice(0, 120) : (fallback || '课堂派测试');
  }

  // Convert raw HTML string (from API or DOM) into clean plain text / Markdown-safe text
  function htmlToMarkdownText(raw, pageProtocol) {
    if (raw == null) return '';
    var s = String(raw);
    if (!s.trim()) return '';

    // Replace <img> tags with markdown image syntax
    s = s.replace(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi, function (_, src) {
      var norm = normalizeImgUrl(decodeHtmlEntities(src), pageProtocol);
      return norm ? '\n![图片](' + norm + ')\n' : '';
    });

    // Convert line-break / block boundaries to newlines
    s = s
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/\s*(p|div|li|tr|h[1-6])\s*>/gi, '\n')
      .replace(/<\s*li[^>]*>/gi, '- ')
      .replace(/<\s*sup[^>]*>([\s\S]*?)<\/\s*sup\s*>/gi, '^($1)')
      .replace(/<\s*sub[^>]*>([\s\S]*?)<\/\s*sub\s*>/gi, '_($1)')
      .replace(/<script\b[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, '');

    s = decodeHtmlEntities(s);
    s = s
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return s;
  }

  function extractImageUrlsFromHtml(raw, pageProtocol) {
    var urls = [];
    if (typeof raw !== 'string' || !raw) return urls;
    var re = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    var m;
    while ((m = re.exec(raw)) !== null) {
      var norm = normalizeImgUrl(decodeHtmlEntities(m[1]), pageProtocol);
      if (norm && urls.indexOf(norm) === -1) {
        urls.push(norm);
      }
    }
    return urls;
  }

  function collectAllImageUrls(paper, pageProtocol) {
    var set = Object.create(null);
    var urls = [];
    function addAll(list) {
      for (var i = 0; i < list.length; i++) {
        if (!set[list[i]]) {
          set[list[i]] = true;
          urls.push(list[i]);
        }
      }
    }
    if (!paper || !Array.isArray(paper.questions)) return urls;
    for (var q = 0; q < paper.questions.length; q++) {
      var item = paper.questions[q];
      addAll(extractImageUrlsFromHtml(item.stemHtmlRaw || item.stemHtml || '', pageProtocol));
      addAll(extractImageUrlsFromHtml(item.analysisHtmlRaw || item.analysisHtml || '', pageProtocol));
      if (Array.isArray(item.options)) {
        for (var o = 0; o < item.options.length; o++) {
          addAll(extractImageUrlsFromHtml(item.options[o].htmlRaw || item.options[o].html || '', pageProtocol));
        }
      }
    }
    return urls;
  }

  function stripOptionLetterPrefix(text) {
    if (typeof text !== 'string') return '';
    return text.replace(/^\s*[A-Z]\s*[\.\、\)\）]\s*/, '').trim();
  }

  function parseNumericScore(val) {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return isNaN(val) ? null : val;
    var m = String(val).match(/-?\d+(?:\.\d+)?/);
    if (!m) return null;
    var n = parseFloat(m[0]);
    return isNaN(n) ? null : n;
  }

  function computeQuestionStatus(earnedScore, maxScore) {
    if (earnedScore === null || maxScore === null || maxScore <= 0) {
      return 'ungraded';
    }
    if (earnedScore >= maxScore - 1e-6) {
      return 'correct';
    }
    if (earnedScore > 1e-6) {
      return 'partial';
    }
    return 'wrong';
  }

  function parseAnswerTokens(raw) {
    if (raw === null || raw === undefined) return [];
    if (Array.isArray(raw)) {
      return raw
        .map(function (v) { return String(v == null ? '' : v).trim(); })
        .filter(Boolean);
    }
    var s = String(raw).trim();
    if (!s) return [];
    // Handle JSON array string like '["123","456"]'
    if (s[0] === '[' && s[s.length - 1] === ']') {
      try {
        var parsed = JSON.parse(s);
        if (Array.isArray(parsed)) {
          return parsed.map(function (v) { return String(v == null ? '' : v).trim(); }).filter(Boolean);
        }
      } catch (e) {
        // fallback below
      }
    }
    if (s.indexOf(',') !== -1 || s.indexOf('|') !== -1 || s.indexOf(';') !== -1) {
      return s.split(/[,|;]+/).map(function (t) { return t.trim(); }).filter(Boolean);
    }
    return [s];
  }

  function extractSubjectiveEntry(item) {
    if (item === null || item === undefined) return '';
    if (typeof item === 'object') {
      if (typeof item.answer === 'string') return item.answer;
      if (typeof item.content === 'string') return item.content;
      if (typeof item.text === 'string') return item.text;
      if (typeof item.value === 'string') return item.value;
      if (typeof item.title === 'string') return item.title;
      return '';
    }
    return String(item);
  }

  // Keep subjective / fill-in-blank answers intact (never split plain text on commas or semicolons)
  function formatSubjectiveAnswer(raw, pageProtocol) {
    if (raw === null || raw === undefined) return '';
    if (Array.isArray(raw)) {
      return raw
        .map(function (item) {
          return htmlToMarkdownText(extractSubjectiveEntry(item), pageProtocol);
        })
        .filter(Boolean)
        .join('；');
    }
    var s = String(raw).trim();
    if (!s) return '';
    if (s[0] === '[' && s[s.length - 1] === ']') {
      try {
        var parsed = JSON.parse(s);
        if (
          Array.isArray(parsed) &&
          parsed.length > 0 &&
          parsed.every(function (el) {
            return typeof el === 'string' || (el && typeof el === 'object');
          })
        ) {
          var parts = parsed
            .map(function (el) {
              return htmlToMarkdownText(extractSubjectiveEntry(el), pageProtocol);
            })
            .filter(Boolean);
          if (parts.length > 0) return parts.join('；');
        }
      } catch (e) {
        // Treat as ordinary answer text
      }
    }
    return htmlToMarkdownText(s, pageProtocol);
  }

  function isJudgeQuestion(typeName, options) {
    if (typeName && typeName.indexOf('判断') !== -1) return true;
    if (Array.isArray(options) && options.length === 2) {
      var t0 = options[0].text;
      var t1 = options[1].text;
      if ((t0 === '对' && t1 === '错') || (t0 === '正确' && t1 === '错误')) {
        return true;
      }
    }
    return false;
  }

  function formatTimestamp(val) {
    if (val == null || val === '') return '';
    var s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
    if (/^\d{10}$/.test(s)) {
      var d = new Date(Number(s) * 1000);
      if (!isNaN(d.getTime())) {
        return (
          d.getFullYear() + '-' +
          String(d.getMonth() + 1).padStart(2, '0') + '-' +
          String(d.getDate()).padStart(2, '0') + ' ' +
          String(d.getHours()).padStart(2, '0') + ':' +
          String(d.getMinutes()).padStart(2, '0')
        );
      }
    }
    return s;
  }

  function normalizeExamFromApi(statusPayload, listPayload, options) {
    var opts = options || {};
    var pageProtocol = opts.pageProtocol || 'https:';
    var statusData = (statusPayload && statusPayload.data) || {};
    var rawLists =
      (listPayload && listPayload.data && Array.isArray(listPayload.data.lists) && listPayload.data.lists) ||
      (listPayload && listPayload.data && Array.isArray(listPayload.data.list) && listPayload.data.list) ||
      (listPayload && Array.isArray(listPayload.data) && listPayload.data) ||
      [];

    var viewAnswer = statusData.viewanswer === 1 || statusData.viewanswer === '1' || statusData.viewanswer === true;

    var questions = [];
    for (var i = 0; i < rawLists.length; i++) {
      var raw = rawLists[i] || {};
      var typeName =
        (typeof raw.replenishtype === 'string' && raw.replenishtype.trim()) ||
        TYPE_CODE_MAP[String(raw.type || '')] ||
        '其他题';

      var maxScore = parseNumericScore(raw.score);
      var earnedScore = parseNumericScore(raw.myscore !== undefined ? raw.myscore : raw.myscoreShow);
      var difficulty =
        DIFFICULTY_MAP[String(raw.difficulty || '')] ||
        (typeof raw.difficulty === 'string' && raw.difficulty.trim() ? raw.difficulty.trim() : '');

      var stemHtmlRaw = String(raw.title || raw.content || '');
      var stemText = htmlToMarkdownText(stemHtmlRaw, pageProtocol);

      var rawOptions = Array.isArray(raw.options) ? raw.options : [];
      var rightRaw = raw.answer !== undefined ? raw.answer : (raw.rightanswer !== undefined ? raw.rightanswer : raw.right_answer);
      var myTokens = rawOptions.length > 0 ? parseAnswerTokens(raw.myanswer) : [];
      var rightTokens = rawOptions.length > 0 ? parseAnswerTokens(rightRaw) : [];

      var parsedOptions = [];

      // First pass to check if this is a true/false judge question
      var tempTexts = rawOptions.map(function (o) {
        return htmlToMarkdownText(o && (o.title || o.content || o.text || ''), pageProtocol);
      });
      var judgeFlag = isJudgeQuestion(typeName, tempTexts.map(function (t) { return { text: t }; }));

      for (var j = 0; j < rawOptions.length; j++) {
        var optObj = rawOptions[j] || {};
        var optId = optObj.id != null ? String(optObj.id) : '';
        var optHtmlRaw = String(optObj.title || optObj.content || optObj.text || '');
        var rawText = htmlToMarkdownText(optHtmlRaw, pageProtocol);
        var letter = judgeFlag ? '' : String.fromCharCode(65 + j);
        var cleanText = judgeFlag ? rawText : stripOptionLetterPrefix(rawText);

        var isSelected =
          (optId && myTokens.indexOf(optId) !== -1) ||
          (letter && myTokens.indexOf(letter) !== -1) ||
          (judgeFlag && cleanText && myTokens.indexOf(cleanText) !== -1);

        var isCorrect = null;
        if (rightTokens.length > 0) {
          isCorrect =
            (optId && rightTokens.indexOf(optId) !== -1) ||
            (letter && rightTokens.indexOf(letter) !== -1) ||
            (judgeFlag && cleanText && rightTokens.indexOf(cleanText) !== -1);
        } else if (optObj.isanswer === 1 || optObj.isanswer === '1' || optObj.is_right === 1) {
          isCorrect = true;
        }

        parsedOptions.push({
          id: optId,
          label: letter,
          text: cleanText,
          htmlRaw: optHtmlRaw,
          isSelected: Boolean(isSelected),
          isCorrect: isCorrect
        });
      }

      // Format myAnswerText & correctAnswerText
      var myAnswerText = '';
      var correctAnswerText = '';

      if (parsedOptions.length > 0) {
        var selLabels = parsedOptions
          .filter(function (o) { return o.isSelected; })
          .map(function (o) { return o.label || o.text; });
        myAnswerText = selLabels.join('、');

        var rightLabels = parsedOptions
          .filter(function (o) { return o.isCorrect === true; })
          .map(function (o) { return o.label || o.text; });
        if (rightLabels.length > 0) {
          correctAnswerText = rightLabels.join('、');
        }
      } else {
        // Fill-in-blank or short-answer question: preserve raw prose punctuation and HTML entities
        myAnswerText = formatSubjectiveAnswer(raw.myanswer, pageProtocol);
        correctAnswerText = formatSubjectiveAnswer(rightRaw, pageProtocol);
      }

      var analysisHtmlRaw = String(raw.analysis || raw.answer_analysis || raw.resolve || '');
      var analysisText = htmlToMarkdownText(analysisHtmlRaw, pageProtocol);

      var status = computeQuestionStatus(earnedScore, maxScore);
      var inferredAnswerText = correctAnswerText || (status === 'correct' ? myAnswerText : '');

      questions.push({
        index: i + 1,
        type: typeName,
        maxScore: maxScore,
        earnedScore: earnedScore,
        difficulty: difficulty,
        status: status,
        stemText: stemText,
        stemHtmlRaw: stemHtmlRaw,
        options: parsedOptions,
        myAnswerText: myAnswerText,
        correctAnswerText: correctAnswerText,
        inferredAnswerText: inferredAnswerText,
        answerIsInferred: !correctAnswerText && status === 'correct' && Boolean(myAnswerText),
        analysisText: analysisText,
        analysisHtmlRaw: analysisHtmlRaw
      });
    }

    var paperTitle =
      (typeof statusData.title === 'string' && statusData.title.trim()) ||
      opts.domTitle ||
      '课堂派测试';

    return {
      title: paperTitle,
      earnedScore: statusData.doscore != null ? String(statusData.doscore) : (opts.domEarnedScore || ''),
      totalScore: statusData.testpaper_total_score != null ? String(statusData.testpaper_total_score) : '',
      submitTime: formatTimestamp(statusData.createtime || opts.domSubmitTime || ''),
      viewAnswer: viewAnswer,
      source: 'api',
      questions: questions
    };
  }

  // Normalize 互动答题 (InteractApi/doStepSubjectList + studentInteractpaperState)
  function normalizeInteractiveFromApi(statePayload, subjectPayload, options) {
    var opts = options || {};
    var pageProtocol = opts.pageProtocol || 'https:';
    var stateData = (statePayload && statePayload.data) || {};
    var subData = (subjectPayload && subjectPayload.data) || {};
    var step = subData.step || {};
    var rawLists =
      (Array.isArray(subData.subjectList) && subData.subjectList) ||
      (Array.isArray(subData.lists) && subData.lists) ||
      (Array.isArray(subData.list) && subData.list) ||
      [];

    var mappedStatus = {
      data: {
        title: step.title || opts.domTitle || '互动答题',
        doscore: stateData.lastgrade != null && stateData.lastgrade !== '' ? String(stateData.lastgrade) : '',
        testpaper_total_score: step.scoreTotal != null ? String(step.scoreTotal) : '',
        viewanswer: 0,
        createtime: step.begintime || ''
      }
    };

    var adaptedItems = rawLists.map(function (raw) {
      var copy = Object.assign({}, raw);
      if (copy.analyzeInfo && !copy.analysis) {
        copy.analysis = copy.analyzeInfo;
      }
      if (copy.studentAnswer !== undefined && copy.myanswer === undefined) {
        copy.myanswer = copy.studentAnswer;
      } else if (copy.myAnswer !== undefined && copy.myanswer === undefined) {
        copy.myanswer = copy.myAnswer;
      }
      // Only expose standard answer if review modal / graded state is finished
      var canShowAnswer =
        Boolean(opts.allowStandardAnswer) ||
        stateData.isover === 1 || stateData.isover === '1' || stateData.isover === true;
      if (!canShowAnswer) {
        delete copy.answer;
        delete copy.rightanswer;
      }
      return copy;
    });

    var paper = normalizeExamFromApi(mappedStatus, { data: { lists: adaptedItems } }, {
      pageProtocol: pageProtocol,
      domTitle: opts.domTitle
    });
    paper.source = 'interactive-api';
    paper.kind = 'interactive';
    paper.viewAnswer = Boolean(paper.questions.some(function (q) { return Boolean(q.correctAnswerText); }));
    return paper;
  }

  // Fallback parser for 互动答题 review modal (.el-dialog containing ul.content > li)
  function parseInteractiveFromDom(dialogEl, pageProtocol) {
    if (!dialogEl) return null;
    var items = dialogEl.querySelectorAll('.el-dialog__body > ul.content > li, ul.content > li');
    if (!items || items.length === 0) return null;

    // Safety guard: only parse read-only review modals (disabled inputs), never active live quizzes
    var disabledInputs = dialogEl.querySelectorAll('.el-radio.is-disabled, .el-checkbox.is-disabled, .is-disabled');
    if (!disabledInputs || disabledInputs.length === 0) {
      return null;
    }

    var titleEl = dialogEl.querySelector('.el-dialog__header .el-dialog__title, .el-dialog__title');
    var title = titleEl ? titleEl.textContent.trim() : '互动答题';

    var summaryEl = dialogEl.querySelector('.el-dialog__body > p.title');
    var totalScore = '';
    if (summaryEl) {
      var sm = summaryEl.textContent.match(/总分\s*([\d.]+)\s*分/);
      if (sm) totalScore = sm[1];
    }

    var questions = [];
    for (var i = 0; i < items.length; i++) {
      var li = items[i];
      var card =
        li.querySelector('.plugins-testType-SingleChoice, .plugins-testType-Multiplechoice, .plugins-testType-Judge') ||
        li;

      var typeName = '其他题';
      if (card.className.indexOf('SingleChoice') !== -1) typeName = '单选题';
      else if (card.className.indexOf('Multiplechoice') !== -1) typeName = '多选题';
      else if (card.className.indexOf('Judge') !== -1) typeName = '判断题';

      var maxScore = null;
      var difficulty = '';
      var descSpans = card.querySelectorAll('.desc span');
      for (var s = 0; s < descSpans.length; s++) {
        var txt = (descSpans[s].textContent || '').trim();
        if (!txt) continue;
        var tm = txt.match(/^\d+\s*[\.\、]?\s*(.+)$/);
        if (tm && /题$/.test(tm[1].trim())) {
          typeName = tm[1].trim();
          continue;
        }
        var scm = txt.match(/[（(]\s*([\d.]+)\s*分\s*[）)]/);
        if (scm) {
          maxScore = parseFloat(scm[1]);
          continue;
        }
        var dm = txt.match(/难度[:：]\s*(.+)/);
        if (dm) difficulty = dm[1].trim();
      }

      var stemEl = card.querySelector('.content-box');
      var stemHtmlRaw = stemEl ? stemEl.innerHTML : '';
      var stemText = htmlToMarkdownText(stemHtmlRaw, pageProtocol);

      var optEls = card.querySelectorAll('label.el-radio, label.el-checkbox, .Multiplechoice-radio label');
      var isJudge = typeName.indexOf('判断') !== -1 || card.className.indexOf('Judge') !== -1;
      var options = [];

      for (var j = 0; j < optEls.length; j++) {
        var optEl = optEls[j];
        var isSelected =
          optEl.classList.contains('is-checked') ||
          optEl.getAttribute('aria-checked') === 'true' ||
          Boolean(optEl.querySelector('.is-checked'));

        var labelBox =
          optEl.querySelector('.el-radio__label') ||
          optEl.querySelector('.el-checkbox__label') ||
          optEl;
        var optHtmlRaw = labelBox ? labelBox.innerHTML : '';
        var rawText = htmlToMarkdownText(optHtmlRaw, pageProtocol);
        var letter = isJudge ? '' : String.fromCharCode(65 + j);
        var cleanText = isJudge ? rawText : stripOptionLetterPrefix(rawText);

        options.push({
          id: String(j),
          label: letter,
          text: cleanText,
          htmlRaw: optHtmlRaw,
          isSelected: isSelected,
          isCorrect: null
        });
      }

      var myAnswerText = options
        .filter(function (o) { return o.isSelected; })
        .map(function (o) { return o.label || o.text; })
        .join('、');

      questions.push({
        index: i + 1,
        type: typeName,
        maxScore: maxScore,
        earnedScore: null,
        difficulty: difficulty,
        status: 'ungraded',
        stemText: stemText,
        stemHtmlRaw: stemHtmlRaw,
        options: options,
        myAnswerText: myAnswerText,
        correctAnswerText: '',
        inferredAnswerText: '',
        answerIsInferred: false,
        analysisText: '',
        analysisHtmlRaw: ''
      });
    }

    return {
      title: title,
      earnedScore: '',
      totalScore: totalScore,
      submitTime: '',
      viewAnswer: false,
      source: 'interactive-dom',
      kind: 'interactive',
      questions: questions
    };
  }

  // Fallback parser directly from the rendered test review DOM (works even without page reload!)
  function parseExamFromDom(doc, pageProtocol) {
    var rootDoc = doc || (typeof document !== 'undefined' ? document : null);
    if (!rootDoc) return null;

    var container = rootDoc.querySelector('.student-detail-question-block');
    if (!container) return null;

    var titleEl =
      rootDoc.querySelector('.studentTestDetail-hader-box .head-cont span') ||
      rootDoc.querySelector('.studentTestDetail-header-box .head-cont span') ||
      rootDoc.querySelector('.studentTestDetail-hader-box span');
    var title = titleEl ? titleEl.textContent.trim() : '课堂派测试';

    var scoreEl = rootDoc.querySelector('.studentTestDetail-content .desc .top span');
    var earnedTotal = scoreEl ? scoreEl.textContent.trim() : '';

    var timeEl = rootDoc.querySelector('.studentTestDetail-content .desc .bot');
    var submitTime = timeEl ? timeEl.textContent.replace(/^本次测试提交时间[:：]\s*/, '').trim() : '';

    // Question cards are direct children of the inner wrapper div inside .student-detail-question-block
    var cards = [];
    var innerWrap = container.firstElementChild;
    var candidates = innerWrap ? innerWrap.children : container.children;
    for (var c = 0; c < candidates.length; c++) {
      var el = candidates[c];
      if (el.querySelector('.content-box') || el.querySelector('.score-box')) {
        cards.push(el);
      }
    }
    if (cards.length === 0) return null;

    var questions = [];
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var descSpans = card.querySelectorAll('.desc span');
      var typeName = '其他题';
      var maxScore = null;
      var difficulty = '';

      for (var s = 0; s < descSpans.length; s++) {
        var txt = (descSpans[s].textContent || '').trim();
        if (!txt) continue;
        var typeMatch = txt.match(/^\d+\s*[\.\、]\s*(.+)$/);
        if (typeMatch) {
          typeName = typeMatch[1].trim();
          continue;
        }
        var scoreMatch = txt.match(/[（(]\s*([\d.]+)\s*分\s*[）)]/);
        if (scoreMatch) {
          maxScore = parseFloat(scoreMatch[1]);
          continue;
        }
        var diffMatch = txt.match(/难度[:：]\s*(.+)/);
        if (diffMatch) {
          difficulty = diffMatch[1].trim();
        }
      }

      var scoreBox = card.querySelector('.score-box');
      var earnedScore = scoreBox ? parseNumericScore(scoreBox.textContent) : null;

      var stemEl = card.querySelector('.content-box');
      var stemHtmlRaw = stemEl ? stemEl.innerHTML : '';
      var stemText = htmlToMarkdownText(stemHtmlRaw, pageProtocol);

      var optionEls = card.querySelectorAll('label.el-radio, label.el-checkbox');
      var options = [];
      var isJudge = typeName.indexOf('判断') !== -1 || card.className.indexOf('Judge') !== -1;

      for (var j = 0; j < optionEls.length; j++) {
        var optEl = optionEls[j];
        var isSelected =
          optEl.classList.contains('is-checked') ||
          Boolean(optEl.querySelector('.is-checked'));

        var labelBox =
          optEl.querySelector('.el-radio__label') ||
          optEl.querySelector('.el-checkbox__label') ||
          optEl;
        var optHtmlRaw = labelBox ? labelBox.innerHTML : '';
        var rawText = htmlToMarkdownText(optHtmlRaw, pageProtocol);
        var letter = isJudge ? '' : String.fromCharCode(65 + j);
        var cleanText = isJudge ? rawText : stripOptionLetterPrefix(rawText);

        options.push({
          id: String(j),
          label: letter,
          text: cleanText,
          htmlRaw: optHtmlRaw,
          isSelected: isSelected,
          isCorrect: null
        });
      }

      var myAnswerText = '';
      if (options.length > 0) {
        myAnswerText = options
          .filter(function (o) { return o.isSelected; })
          .map(function (o) { return o.label || o.text; })
          .join('、');
      } else {
        // Try subjective answer container
        var answerInput = card.querySelector('textarea, input[type="text"], .student-answer, .my-answer');
        if (answerInput) {
          myAnswerText = (answerInput.value || answerInput.textContent || '').trim();
        }
      }

      // Check if page displays explicit standard answer / explanation blocks (when viewanswer=1)
      var correctAnswerText = '';
      var analysisText = '';
      var analysisHtmlRaw = '';
      var allText = card.textContent || '';
      var rightAnsMatch = allText.match(/(?:正确答案|参考答案)[:：]\s*([^\n]+)/);
      if (rightAnsMatch) {
        correctAnswerText = rightAnsMatch[1].trim();
      }
      var anaMatch = allText.match(/(?:答案解析|试题解析|解析)[:：]\s*([^\n]+)/);
      if (anaMatch) {
        analysisText = anaMatch[1].trim();
      }

      var status = computeQuestionStatus(earnedScore, maxScore);
      var inferredAnswerText = correctAnswerText || (status === 'correct' ? myAnswerText : '');

      questions.push({
        index: i + 1,
        type: typeName,
        maxScore: maxScore,
        earnedScore: earnedScore,
        difficulty: difficulty,
        status: status,
        stemText: stemText,
        stemHtmlRaw: stemHtmlRaw,
        options: options,
        myAnswerText: myAnswerText,
        correctAnswerText: correctAnswerText,
        inferredAnswerText: inferredAnswerText,
        answerIsInferred: !correctAnswerText && status === 'correct' && Boolean(myAnswerText),
        analysisText: analysisText,
        analysisHtmlRaw: analysisHtmlRaw
      });
    }

    var totalPossible = questions.reduce(function (acc, q) {
      return acc + (q.maxScore || 0);
    }, 0);

    return {
      title: title,
      earnedScore: earnedTotal,
      totalScore: totalPossible > 0 ? totalPossible.toFixed(1) : '',
      submitTime: submitTime,
      viewAnswer: Boolean(questions.some(function (q) { return Boolean(q.correctAnswerText); })),
      source: 'dom',
      questions: questions
    };
  }

  function getPaperStats(paper) {
    var qs = (paper && Array.isArray(paper.questions)) ? paper.questions : [];
    var correct = 0;
    var wrong = 0;
    var partial = 0;
    var ungraded = 0;
    for (var i = 0; i < qs.length; i++) {
      if (qs[i].status === 'correct') correct++;
      else if (qs[i].status === 'wrong') wrong++;
      else if (qs[i].status === 'partial') partial++;
      else ungraded++;
    }
    return {
      total: qs.length,
      correct: correct,
      wrong: wrong,
      partial: partial,
      ungraded: ungraded,
      missedCount: wrong + partial
    };
  }

  function filterPaperByMode(paper, mode) {
    var qs = (paper && Array.isArray(paper.questions)) ? paper.questions : [];
    var selected =
      mode === 'wrong'
        ? qs.filter(function (q) { return q.status === 'wrong' || q.status === 'partial'; })
        : qs.slice();

    return {
      title: paper.title,
      earnedScore: paper.earnedScore,
      totalScore: paper.totalScore,
      submitTime: paper.submitTime,
      viewAnswer: paper.viewAnswer,
      source: paper.source,
      mode: mode,
      stats: getPaperStats(paper),
      questions: selected
    };
  }

  function groupQuestionsByType(questions) {
    var sections = [];
    var map = Object.create(null);
    for (var i = 0; i < questions.length; i++) {
      var q = questions[i];
      var key = q.type || '其他题';
      if (!map[key]) {
        map[key] = { type: key, items: [] };
        sections.push(map[key]);
      }
      map[key].items.push(q);
    }
    return sections;
  }

  function getModeLabel(mode) {
    if (mode === 'practice') return '空白刷题版';
    if (mode === 'wrong') return '错题本';
    return '完整复习版';
  }

  function getExportFilename(paper, mode, ext) {
    var base = sanitizeFilename(paper && paper.title, '课堂派测试');
    var suffix = mode === 'practice' ? '_空白刷题版' : (mode === 'wrong' ? '_错题本' : '_复习版');
    return base + suffix + (ext ? '.' + ext : '');
  }

  function formatScoreText(q) {
    var maxPart = q.maxScore != null ? q.maxScore.toFixed(1) : '?';
    if (q.earnedScore === null) return '未评分 / ' + maxPart + '分';
    return q.earnedScore.toFixed(1) + ' / ' + maxPart + '分';
  }

  // ==================== 1. Markdown Generator ====================
  function generateMarkdown(paper, mode) {
    var filtered = filterPaperByMode(paper, mode || 'review');
    var isPractice = mode === 'practice';
    var lines = [];

    lines.push('# ' + filtered.title + '（' + getModeLabel(mode) + '）');
    lines.push('');

    var metaParts = [];
    if (filtered.earnedScore && !isPractice) {
      metaParts.push('得分：**' + filtered.earnedScore + (filtered.totalScore ? ' / ' + filtered.totalScore : '') + '**');
    } else if (filtered.totalScore) {
      metaParts.push('满分：' + filtered.totalScore + ' 分');
    }
    metaParts.push('题数：' + filtered.questions.length + ' 题');
    if (mode === 'wrong') {
      metaParts.push('原卷共 ' + filtered.stats.total + ' 题，未满分 ' + filtered.stats.missedCount + ' 题');
    } else if (!isPractice && filtered.stats.missedCount > 0) {
      metaParts.push('错题/未满分：' + filtered.stats.missedCount + ' 题');
    }
    if (filtered.submitTime) {
      metaParts.push('提交时间：' + filtered.submitTime);
    }
    lines.push('> ' + metaParts.join(' ｜ '));
    lines.push('');

    var sections = groupQuestionsByType(filtered.questions);
    for (var s = 0; s < sections.length; s++) {
      var sec = sections[s];
      var cn = SECTION_CN_NUM[s] || String(s + 1);
      lines.push('## ' + cn + '、' + sec.type + '（共 ' + sec.items.length + ' 题）');
      lines.push('');

      for (var i = 0; i < sec.items.length; i++) {
        var q = sec.items[i];
        var headerMeta = [];
        if (q.maxScore != null) headerMeta.push(q.maxScore.toFixed(1) + '分');
        if (q.difficulty) headerMeta.push('难度：' + q.difficulty);
        if (!isPractice) {
          var statusTag =
            q.status === 'correct' ? '✅ 满分' :
            q.status === 'partial' ? '⚠️ 部分得分' :
            q.status === 'wrong' ? '❌ 错误' : '⏳ 未评分';
          headerMeta.push(statusTag + ' ' + formatScoreText(q));
        }

        lines.push('### ' + q.index + '. ' + (q.stemText || '（题干为空）'));
        if (headerMeta.length > 0) {
          lines.push('*[' + headerMeta.join(' · ') + ']*');
        }
        lines.push('');

        if (q.options.length > 0) {
          for (var o = 0; o < q.options.length; o++) {
            var opt = q.options[o];
            var optPrefix = opt.label ? opt.label + '. ' : '';
            if (isPractice) {
              lines.push('- [ ] ' + optPrefix + opt.text);
            } else {
              var mark = opt.isSelected ? ' **(已选)**' : '';
              var rightMark = opt.isCorrect === true ? ' ✅' : '';
              lines.push('- ' + optPrefix + opt.text + mark + rightMark);
            }
          }
          lines.push('');
        } else if (isPractice) {
          lines.push('作答区：________________________________________');
          lines.push('');
        }

        if (!isPractice) {
          var ansNotes = [];
          if (q.myAnswerText) {
            ansNotes.push('**我的作答**：' + q.myAnswerText);
          }
          if (q.correctAnswerText) {
            ansNotes.push('**正确答案**：' + q.correctAnswerText);
          } else if (q.status === 'correct' && q.myAnswerText) {
            ansNotes.push('**核对结果**：已拿满分（作答正确）');
          } else if (q.status === 'wrong' || q.status === 'partial') {
            ansNotes.push('**正确答案**：平台未公布，请结合教材/课件核对');
          }
          if (ansNotes.length > 0) {
            lines.push('> ' + ansNotes.join(' ｜ '));
          }
          if (q.analysisText) {
            lines.push('> **答案解析**：' + q.analysisText);
          }
          lines.push('');
        }
      }
    }

    // In practice mode, append Answer Key at the very end
    if (isPractice) {
      lines.push('---');
      lines.push('');
      lines.push('## 参考答案与核对');
      lines.push('');
      if (!filtered.viewAnswer) {
        lines.push('> 说明：本卷平台未公布标准答案，以下已拿满分的题目显示已验证正确的作答，未满分的题目标注为「待核对」。');
        lines.push('');
      }
      lines.push('| 题号 | 题型 | 参考答案 | 备注 |');
      lines.push('| --- | --- | --- | --- |');
      for (var k = 0; k < filtered.questions.length; k++) {
        var aq = filtered.questions[k];
        var ansCell = aq.inferredAnswerText || '待核对（平台未公布）';
        var noteCell = aq.correctAnswerText
          ? (aq.analysisText || '标准答案')
          : (aq.answerIsInferred ? '原卷满分作答' : (aq.myAnswerText ? '原卷误选：' + aq.myAnswerText : '未作答'));
        lines.push('| ' + aq.index + ' | ' + aq.type + ' | ' + ansCell.replace(/\|/g, '\\|') + ' | ' + noteCell.replace(/\|/g, '\\|') + ' |');
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  var api = {
    prettifyLatex: prettifyLatex,
    decodeHtmlEntities: decodeHtmlEntities,
    htmlToMarkdownText: htmlToMarkdownText,
    collectAllImageUrls: collectAllImageUrls,
    normalizeExamFromApi: normalizeExamFromApi,
    normalizeInteractiveFromApi: normalizeInteractiveFromApi,
    parseInteractiveFromDom: parseInteractiveFromDom,
    parseExamFromDom: parseExamFromDom,
    getPaperStats: getPaperStats,
    filterPaperByMode: filterPaperByMode,
    getExportFilename: getExportFilename,
    generateMarkdown: generateMarkdown
  };

  root.SlideSaverExam = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
