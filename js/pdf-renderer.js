(function (root) {
  'use strict';

  var SECTION_CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  var PAGE_W = 794;
  var PAGE_H = 1123;
  var SCALE = 2; // 1588 x 2246 px (~192 DPI crisp print quality)
  var MARGIN_X = 52;
  var TOP_Y = 66;
  var BOTTOM_Y = 1054;
  var CONTENT_W = PAGE_W - MARGIN_X * 2;
  var FONT_FAMILY = '"Microsoft YaHei", "PingFang SC", "Segoe UI", -apple-system, sans-serif';
  var NO_LINE_START = /^[，。、；：！？）》】」』”’.,;:!?)}\]]/;

  function getModeLabel(mode) {
    if (mode === 'practice') return '空白刷题版';
    if (mode === 'wrong') return '错题本';
    return '完整复习版';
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

  function formatScoreText(q) {
    var maxPart = q.maxScore != null ? q.maxScore.toFixed(1) : '?';
    if (q.earnedScore === null) return '未评分 / ' + maxPart + '分';
    return q.earnedScore.toFixed(1) + ' / ' + maxPart + '分';
  }

  function stripMarkdownImageTags(text) {
    var cleaned = String(text || '').replace(/\n?!\[[^\]]*\]\([^)]+\)\n?/g, '\n').trim();
    if (root.SlideSaverExam && typeof root.SlideSaverExam.prettifyLatex === 'function') {
      return root.SlideSaverExam.prettifyLatex(cleaned);
    }
    return cleaned;
  }

  function extractMarkdownImageUrls(text) {
    var urls = [];
    var re = /!\[[^\]]*\]\((https?:\/\/[^)]+)\)/g;
    var m;
    while ((m = re.exec(String(text || ''))) !== null) {
      if (urls.indexOf(m[1]) === -1) urls.push(m[1]);
    }
    return urls;
  }

  function setFont(ctx, size, bold) {
    ctx.font = (bold ? '700 ' : '400 ') + size + 'px ' + FONT_FAMILY;
  }

  function fillRoundRect(ctx, x, y, w, h, r, fillColor, strokeColor, lineWidth) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
    if (fillColor) {
      ctx.fillStyle = fillColor;
      ctx.fill();
    }
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth || 1;
      ctx.stroke();
    }
  }

  function wrapLines(ctx, text, maxWidth) {
    var paragraphs = String(text == null ? '' : text).split(/\r\n?|\n/);
    var out = [];

    for (var p = 0; p < paragraphs.length; p++) {
      var raw = paragraphs[p];
      if (!raw) {
        if (out.length > 0) out.push('');
        continue;
      }
      var line = '';
      for (var i = 0; i < raw.length; i++) {
        var ch = raw[i];
        var next = line + ch;
        if (ctx.measureText(next).width > maxWidth && line.length > 0) {
          // Keep closing punctuation attached to end of previous line when possible
          if (NO_LINE_START.test(ch) && line.length > 1) {
            out.push(line + ch);
            line = '';
          } else {
            out.push(line);
            line = ch === ' ' ? '' : ch;
          }
        } else {
          line = next;
        }
      }
      if (line.length > 0) out.push(line);
    }
    return out.length > 0 ? out : [''];
  }

  function fitImageSize(imgEl, maxW, maxH) {
    var iw = (imgEl && (imgEl.naturalWidth || imgEl.width)) || 400;
    var ih = (imgEl && (imgEl.naturalHeight || imgEl.height)) || 240;
    var ratio = Math.min(1, maxW / iw, maxH / ih);
    return { w: Math.round(iw * ratio), h: Math.round(ih * ratio) };
  }

  function createPageCanvas() {
    var canvas = document.createElement('canvas');
    canvas.width = PAGE_W * SCALE;
    canvas.height = PAGE_H * SCALE;
    var ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.textBaseline = 'top';
    return { canvas: canvas, ctx: ctx };
  }

  function loadImagesForPdf(imageAssets) {
    var urls = Object.keys(imageAssets || {});
    var loaded = Object.create(null);
    if (!urls.length) return Promise.resolve(loaded);

    return Promise.all(
      urls.map(function (url) {
        var asset = imageAssets[url];
        if (!asset || !asset.dataUrl) return Promise.resolve();
        return new Promise(function (resolve) {
          var img = new Image();
          img.onload = function () {
            loaded[url] = img;
            resolve();
          };
          img.onerror = function () {
            resolve();
          };
          img.src = asset.dataUrl;
        });
      })
    ).then(function () {
      return loaded;
    });
  }

  function renderExamPagesToCanvases(filteredPaper, mode, loadedImages) {
    var isPractice = mode === 'practice';
    var modeLabel = getModeLabel(mode);
    var pages = [];
    var current = createPageCanvas();
    pages.push(current);
    var ctx = current.ctx;
    var y = TOP_Y;

    function newPage() {
      current = createPageCanvas();
      pages.push(current);
      ctx = current.ctx;
      y = TOP_Y;
    }

    function ensureSpace(neededHeight) {
      if (y + neededHeight > BOTTOM_Y && y > TOP_Y + 2) {
        newPage();
      }
    }

    // ---------- 1. Editorial Header on Page 1 ----------
    // Top subtle cobalt-to-cyan accent bar
    var grad = ctx.createLinearGradient(0, 0, PAGE_W, 0);
    grad.addColorStop(0, '#1D4ED8');
    grad.addColorStop(1, '#06B6D4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, PAGE_W, 5);

    y = 44;
    // Title + Mode Pill centered
    setFont(ctx, 22, true);
    var titleText = filteredPaper.title || '课堂派测试';
    var titleW = ctx.measureText(titleText).width;
    setFont(ctx, 11.5, true);
    var pillW = ctx.measureText(modeLabel).width + 18;
    var totalHeadW = Math.min(CONTENT_W, titleW + 12 + pillW);

    if (titleW + 12 + pillW <= CONTENT_W) {
      var startX = MARGIN_X + (CONTENT_W - totalHeadW) / 2;
      setFont(ctx, 22, true);
      ctx.fillStyle = '#0F2942';
      ctx.fillText(titleText, startX, y);

      fillRoundRect(ctx, startX + titleW + 12, y + 3, pillW, 22, 5, '#DBEAFE', '#BFDBFE', 1);
      setFont(ctx, 11.5, true);
      ctx.fillStyle = '#1D4ED8';
      ctx.fillText(modeLabel, startX + titleW + 21, y + 8);
      y += 36;
    } else {
      setFont(ctx, 20, true);
      var titleLines = wrapLines(ctx, titleText, CONTENT_W);
      ctx.fillStyle = '#0F2942';
      for (var tl = 0; tl < titleLines.length; tl++) {
        var lw = ctx.measureText(titleLines[tl]).width;
        ctx.fillText(titleLines[tl], MARGIN_X + (CONTENT_W - lw) / 2, y);
        y += 28;
      }
      var pillX = MARGIN_X + (CONTENT_W - pillW) / 2;
      fillRoundRect(ctx, pillX, y + 2, pillW, 22, 5, '#DBEAFE', '#BFDBFE', 1);
      setFont(ctx, 11.5, true);
      ctx.fillStyle = '#1D4ED8';
      ctx.fillText(modeLabel, pillX + 9, y + 7);
      y += 32;
    }

    // Meta bar
    var metaParts = [];
    if (!isPractice && filteredPaper.earnedScore) {
      metaParts.push('得分：' + filteredPaper.earnedScore + (filteredPaper.totalScore ? ' / ' + filteredPaper.totalScore + ' 分' : ' 分'));
    } else if (filteredPaper.totalScore) {
      metaParts.push('满分：' + filteredPaper.totalScore + ' 分');
    }
    metaParts.push('导出题数：' + filteredPaper.questions.length + ' 题');
    if (!isPractice && filteredPaper.stats && filteredPaper.stats.missedCount > 0) {
      metaParts.push('未满分：' + filteredPaper.stats.missedCount + ' 题');
    }
    if (filteredPaper.submitTime) {
      metaParts.push('提交时间：' + filteredPaper.submitTime);
    }
    var metaStr = metaParts.join('   ·   ');
    setFont(ctx, 11.5, false);
    ctx.fillStyle = '#64748B';
    var metaW = ctx.measureText(metaStr).width;
    ctx.fillText(metaStr, MARGIN_X + Math.max(0, (CONTENT_W - metaW) / 2), y);
    y += 24;

    // Header divider line
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, y);
    ctx.lineTo(PAGE_W - MARGIN_X, y);
    ctx.stroke();
    y += 18;

    // ---------- 2. Measure & Draw Each Question ----------
    function layoutQuestion(q) {
      var layout = {
        metaH: 22,
        stemLines: [],
        stemImgs: [],
        options: [],
        blankH: 0,
        answerLines: [],
        analysisLines: [],
        totalH: 0
      };

      var h = layout.metaH + 6;

      // Stem text
      setFont(ctx, 13.5, true);
      var cleanStem = stripMarkdownImageTags(q.stemText) || '（题干为空）';
      layout.stemLines = wrapLines(ctx, cleanStem, CONTENT_W);
      h += layout.stemLines.length * 21 + 8;

      // Stem images
      var sImgUrls = extractMarkdownImageUrls(q.stemText);
      for (var si = 0; si < sImgUrls.length; si++) {
        var imgEl = loadedImages[sImgUrls[si]];
        if (imgEl) {
          var dim = fitImageSize(imgEl, CONTENT_W - 24, 240);
          layout.stemImgs.push({ img: imgEl, w: dim.w, h: dim.h });
          h += dim.h + 10;
        }
      }

      // Options
      if (q.options.length > 0) {
        var optIndent = isPractice ? 36 : 28;
        var optTextW = CONTENT_W - optIndent - 16;
        setFont(ctx, 12.5, false);
        for (var o = 0; o < q.options.length; o++) {
          var opt = q.options[o];
          var cleanOpt = stripMarkdownImageTags(opt.text);
          var badgeText = '';
          if (!isPractice) {
            if (opt.isSelected) badgeText += q.status === 'wrong' ? '  [已选·误]' : '  [已选 ✓]';
            if (opt.isCorrect === true) badgeText += '  [正确答案]';
          }
          var optLines = wrapLines(ctx, cleanOpt + badgeText, optTextW);
          var optImgs = [];
          var oImgUrls = extractMarkdownImageUrls(opt.text);
          var optImgH = 0;
          for (var oi = 0; oi < oImgUrls.length; oi++) {
            var oImgEl = loadedImages[oImgUrls[oi]];
            if (oImgEl) {
              var oDim = fitImageSize(oImgEl, optTextW, 180);
              optImgs.push({ img: oImgEl, w: oDim.w, h: oDim.h });
              optImgH += oDim.h + 8;
            }
          }
          var blockH = optLines.length * 19.5 + 10 + optImgH;
          layout.options.push({
            opt: opt,
            lines: optLines,
            imgs: optImgs,
            blockH: blockH,
            optIndent: optIndent
          });
          h += blockH + 4;
        }
        h += 4;
      } else if (isPractice) {
        layout.blankH = 56;
        h += layout.blankH + 10;
      }

      // Answer / Analysis strip
      if (!isPractice) {
        var ansSegs = [];
        if (q.myAnswerText) ansSegs.push('我的作答：' + q.myAnswerText);
        if (q.correctAnswerText) {
          ansSegs.push('正确答案：' + q.correctAnswerText);
        } else if (q.status === 'correct' && q.myAnswerText) {
          ansSegs.push('✓ 已拿满分');
        } else if (q.status === 'wrong' || q.status === 'partial') {
          ansSegs.push('标准答案：平台未公布，请结合教材核对');
        }
        setFont(ctx, 11.5, false);
        if (ansSegs.length > 0) {
          layout.answerLines = wrapLines(ctx, ansSegs.join('   |   '), CONTENT_W - 28);
        }
        if (q.analysisText) {
          layout.analysisLines = wrapLines(ctx, '答案解析：' + stripMarkdownImageTags(q.analysisText), CONTENT_W - 28);
        }
        var boxLinesCount = layout.answerLines.length + layout.analysisLines.length;
        if (boxLinesCount > 0) {
          h += boxLinesCount * 18 + 16 + (layout.analysisLines.length > 0 && layout.answerLines.length > 0 ? 4 : 0);
        }
      }

      h += 18; // bottom divider + spacing
      layout.totalH = h;
      return layout;
    }

    function drawQuestion(q, layout) {
      var canKeepTogether = layout.totalH <= BOTTOM_Y - TOP_Y;
      if (canKeepTogether) {
        ensureSpace(layout.totalH);
      } else {
        ensureSpace(90);
      }

      // Meta row
      setFont(ctx, 12, true);
      ctx.fillStyle = '#1E40AF';
      var qNumStr = '第 ' + q.index + ' 题';
      ctx.fillText(qNumStr, MARGIN_X, y + 2);
      var curX = MARGIN_X + ctx.measureText(qNumStr).width + 8;

      setFont(ctx, 11.5, false);
      ctx.fillStyle = '#64748B';
      var metaRest =
        q.type +
        (q.maxScore != null ? '（' + q.maxScore.toFixed(1) + '分）' : '') +
        (q.difficulty ? '  ·  难度：' + q.difficulty : '');
      ctx.fillText(metaRest, curX, y + 2.5);

      if (!isPractice) {
        var scoreColor =
          q.status === 'correct' ? '#047857' :
          q.status === 'partial' ? '#B45309' :
          q.status === 'wrong' ? '#BE123C' : '#475569';
        var scoreBg =
          q.status === 'correct' ? '#ECFDF5' :
          q.status === 'partial' ? '#FFFBEB' :
          q.status === 'wrong' ? '#FFF1F2' : '#F1F5F9';
        var icon =
          q.status === 'correct' ? '✓ ' :
          q.status === 'partial' ? '△ ' :
          q.status === 'wrong' ? '✗ ' : '· ';
        var badgeStr = icon + '得分：' + formatScoreText(q);
        setFont(ctx, 11, true);
        var bw = ctx.measureText(badgeStr).width + 16;
        var bx = PAGE_W - MARGIN_X - bw;
        fillRoundRect(ctx, bx, y, bw, 21, 5, scoreBg);
        ctx.fillStyle = scoreColor;
        ctx.fillText(badgeStr, bx + 8, y + 4.5);
      }
      y += layout.metaH + 6;

      // Stem text
      setFont(ctx, 13.5, true);
      ctx.fillStyle = '#111827';
      for (var sl = 0; sl < layout.stemLines.length; sl++) {
        if (!canKeepTogether) ensureSpace(24);
        ctx.fillText(layout.stemLines[sl], MARGIN_X, y);
        y += 21;
      }
      y += 8;

      // Stem images
      for (var si = 0; si < layout.stemImgs.length; si++) {
        var sImg = layout.stemImgs[si];
        if (!canKeepTogether) ensureSpace(sImg.h + 12);
        ctx.drawImage(sImg.img, MARGIN_X + 12, y, sImg.w, sImg.h);
        y += sImg.h + 10;
      }

      // Options
      for (var o = 0; o < layout.options.length; o++) {
        var item = layout.options[o];
        if (!canKeepTogether) ensureSpace(item.blockH + 6);

        var opt = item.opt;
        var optBg = null;
        var optTextColor = '#334155';
        var optBold = false;

        if (!isPractice) {
          if (opt.isCorrect === true) {
            optBg = '#EFF6FF';
            optTextColor = '#1D4ED8';
            optBold = true;
          }
          if (opt.isSelected) {
            if (q.status === 'wrong') {
              optBg = '#FFF1F2';
              optTextColor = '#BE123C';
              optBold = true;
            } else {
              optBg = '#ECFDF5';
              optTextColor = '#047857';
              optBold = true;
            }
          }
        }

        if (optBg) {
          fillRoundRect(ctx, MARGIN_X + 4, y, CONTENT_W - 8, item.blockH, 5, optBg);
        }

        var lineY = y + 5;
        if (isPractice) {
          // Crisp vector checkbox
          fillRoundRect(ctx, MARGIN_X + 10, lineY + 2, 12, 12, 2.5, '#FFFFFF', '#94A3B8', 1.2);
          if (opt.label) {
            setFont(ctx, 12.5, true);
            ctx.fillStyle = '#334155';
            ctx.fillText(opt.label + '.', MARGIN_X + 28, lineY);
          }
        } else if (opt.label) {
          setFont(ctx, 12.5, true);
          ctx.fillStyle = optBold ? optTextColor : '#1E293B';
          ctx.fillText(opt.label + '.', MARGIN_X + 12, lineY);
        }

        var textX = MARGIN_X + (isPractice ? (opt.label ? 48 : 30) : (opt.label ? 32 : 14));
        setFont(ctx, 12.5, optBold);
        ctx.fillStyle = optTextColor;
        for (var ol = 0; ol < item.lines.length; ol++) {
          ctx.fillText(item.lines[ol], textX, lineY);
          lineY += 19.5;
        }
        for (var oi = 0; oi < item.imgs.length; oi++) {
          var oImg = item.imgs[oi];
          ctx.drawImage(oImg.img, textX, lineY + 2, oImg.w, oImg.h);
          lineY += oImg.h + 8;
        }

        y += item.blockH + 4;
      }

      if (layout.options.length > 0) y += 4;

      // Blank practice box for subjective questions
      if (layout.blankH > 0) {
        if (!canKeepTogether) ensureSpace(layout.blankH + 12);
        ctx.save();
        ctx.setLineDash([4, 4]);
        fillRoundRect(ctx, MARGIN_X + 6, y, CONTENT_W - 12, layout.blankH, 6, '#FAFAFA', '#CBD5E1', 1);
        ctx.restore();
        setFont(ctx, 11, false);
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('作答区：', MARGIN_X + 16, y + 10);
        y += layout.blankH + 10;
      }

      // Answer & Analysis callout box
      var totalAnsLines = layout.answerLines.length + layout.analysisLines.length;
      if (!isPractice && totalAnsLines > 0) {
        var boxH =
          totalAnsLines * 18 +
          14 +
          (layout.answerLines.length > 0 && layout.analysisLines.length > 0 ? 4 : 0);
        if (!canKeepTogether) ensureSpace(boxH + 8);

        var isMissed = q.status === 'wrong' || q.status === 'partial';
        fillRoundRect(ctx, MARGIN_X + 6, y, CONTENT_W - 12, boxH, 5, isMissed ? '#FFF5F5' : '#F8FAFC');
        ctx.fillStyle = isMissed ? '#F43F5E' : '#3B82F6';
        ctx.fillRect(MARGIN_X + 6, y, 3.5, boxH);

        var ay = y + 7;
        setFont(ctx, 11.5, true);
        ctx.fillStyle = isMissed ? '#9F1239' : '#334155';
        for (var al = 0; al < layout.answerLines.length; al++) {
          ctx.fillText(layout.answerLines[al], MARGIN_X + 18, ay);
          ay += 18;
        }
        if (layout.answerLines.length > 0 && layout.analysisLines.length > 0) ay += 4;
        setFont(ctx, 11.5, false);
        ctx.fillStyle = '#334155';
        for (var nl = 0; nl < layout.analysisLines.length; nl++) {
          ctx.fillText(layout.analysisLines[nl], MARGIN_X + 18, ay);
          ay += 18;
        }
        y += boxH + 6;
      }

      // Subtle divider rule
      y += 6;
      ctx.strokeStyle = '#E5E7EB';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, y);
      ctx.lineTo(PAGE_W - MARGIN_X, y);
      ctx.stroke();
      y += 12;
    }

    var sections = groupQuestionsByType(filteredPaper.questions);
    for (var s = 0; s < sections.length; s++) {
      var sec = sections[s];
      var cn = SECTION_CN_NUM[s] || String(s + 1);

      // Keep section banner attached to at least the first question's top area
      ensureSpace(120);
      fillRoundRect(ctx, MARGIN_X, y, CONTENT_W, 32, 6, '#EFF6FF', '#DBEAFE', 1);
      ctx.fillStyle = '#2563EB';
      ctx.fillRect(MARGIN_X, y, 4.5, 32);

      setFont(ctx, 14, true);
      ctx.fillStyle = '#1E3A8A';
      var secTitle = cn + '、' + sec.type;
      ctx.fillText(secTitle, MARGIN_X + 16, y + 8.5);
      var stW = ctx.measureText(secTitle).width;

      setFont(ctx, 12, false);
      ctx.fillStyle = '#475569';
      ctx.fillText('（共 ' + sec.items.length + ' 题）', MARGIN_X + 18 + stW, y + 10);
      y += 44;

      for (var qi = 0; qi < sec.items.length; qi++) {
        var q = sec.items[qi];
        var qLayout = layoutQuestion(q);
        drawQuestion(q, qLayout);
      }
    }

    // ---------- 3. Practice Mode Answer Key Table on a New Page ----------
    if (isPractice && filteredPaper.questions.length > 0) {
      newPage();

      fillRoundRect(ctx, MARGIN_X, y, CONTENT_W, 32, 6, '#EFF6FF', '#DBEAFE', 1);
      ctx.fillStyle = '#2563EB';
      ctx.fillRect(MARGIN_X, y, 4.5, 32);
      setFont(ctx, 14, true);
      ctx.fillStyle = '#1E3A8A';
      ctx.fillText('参考答案与核对', MARGIN_X + 16, y + 8.5);
      y += 42;

      if (!filteredPaper.viewAnswer) {
        setFont(ctx, 11.5, false);
        ctx.fillStyle = '#64748B';
        var noteLines = wrapLines(
          ctx,
          '说明：本卷平台未公布标准答案，以下已拿满分的题目显示已验证正确的作答，未满分的题目标注为「待核对」。',
          CONTENT_W
        );
        for (var nli = 0; nli < noteLines.length; nli++) {
          ctx.fillText(noteLines[nli], MARGIN_X, y);
          y += 18;
        }
        y += 8;
      }

      var colW = [64, 96, 175, CONTENT_W - 64 - 96 - 175];
      var colX = [
        MARGIN_X,
        MARGIN_X + colW[0],
        MARGIN_X + colW[0] + colW[1],
        MARGIN_X + colW[0] + colW[1] + colW[2]
      ];

      function drawTableHeader() {
        fillRoundRect(ctx, MARGIN_X, y, CONTENT_W, 30, 4, '#1E3A8A');
        setFont(ctx, 12, true);
        ctx.fillStyle = '#FFFFFF';
        var headers = ['题号', '题型', '参考答案', '备注'];
        for (var hi = 0; hi < headers.length; hi++) {
          ctx.fillText(headers[hi], colX[hi] + 10, y + 8.5);
        }
        y += 30;
      }

      drawTableHeader();

      for (var k = 0; k < filteredPaper.questions.length; k++) {
        var aq = filteredPaper.questions[k];
        var ansStr = aq.inferredAnswerText || '待核对（未公布）';
        var noteStr = aq.correctAnswerText
          ? (aq.analysisText || '标准答案')
          : (aq.answerIsInferred ? '原卷满分作答' : (aq.myAnswerText ? '原卷误选：' + aq.myAnswerText : '未作答'));

        setFont(ctx, 11.5, false);
        var ansLines = wrapLines(ctx, ansStr, colW[2] - 18);
        var noteLines2 = wrapLines(ctx, noteStr, colW[3] - 18);
        var rowLines = Math.max(1, ansLines.length, noteLines2.length);
        var rowH = rowLines * 18 + 12;

        if (y + rowH > BOTTOM_Y) {
          newPage();
          drawTableHeader();
        }

        ctx.fillStyle = k % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
        ctx.fillRect(MARGIN_X, y, CONTENT_W, rowH);
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(MARGIN_X, y, CONTENT_W, rowH);

        // Vertical column separators
        for (var ci = 1; ci < colX.length; ci++) {
          ctx.beginPath();
          ctx.moveTo(colX[ci], y);
          ctx.lineTo(colX[ci], y + rowH);
          ctx.stroke();
        }

        setFont(ctx, 11.5, true);
        ctx.fillStyle = '#334155';
        ctx.fillText(String(aq.index), colX[0] + 14, y + 7);

        setFont(ctx, 11.5, false);
        ctx.fillStyle = '#475569';
        ctx.fillText(aq.type, colX[1] + 10, y + 7);

        setFont(ctx, 11.5, true);
        ctx.fillStyle = aq.inferredAnswerText ? '#047857' : '#BE123C';
        for (var ai = 0; ai < ansLines.length; ai++) {
          ctx.fillText(ansLines[ai], colX[2] + 10, y + 7 + ai * 18);
        }

        setFont(ctx, 11.5, false);
        ctx.fillStyle = '#475569';
        for (var ni = 0; ni < noteLines2.length; ni++) {
          ctx.fillText(noteLines2[ni], colX[3] + 10, y + 7 + ni * 18);
        }

        y += rowH;
      }
    }

    // ---------- 4. Stamp Subtle Running Header (Page 2+) & Footer Page Numbers on All Pages ----------
    var totalPages = pages.length;
    var headerRightText = (filteredPaper.title || '课堂派测试') + '  ·  ' + modeLabel;

    for (var pi = 0; pi < totalPages; pi++) {
      var pCtx = pages[pi].ctx;

      if (pi > 0) {
        setFont(pCtx, 10, false);
        pCtx.fillStyle = '#94A3B8';
        var hw = pCtx.measureText(headerRightText).width;
        pCtx.fillText(headerRightText, PAGE_W - MARGIN_X - hw, 28);
        pCtx.strokeStyle = '#F1F5F9';
        pCtx.lineWidth = 1;
        pCtx.beginPath();
        pCtx.moveTo(MARGIN_X, 46);
        pCtx.lineTo(PAGE_W - MARGIN_X, 46);
        pCtx.stroke();
      }

      var footerText = '第 ' + (pi + 1) + ' 页  /  共 ' + totalPages + ' 页';
      setFont(pCtx, 10.5, false);
      pCtx.fillStyle = '#94A3B8';
      var fw = pCtx.measureText(footerText).width;
      pCtx.fillText(footerText, (PAGE_W - fw) / 2, PAGE_H - 38);
    }

    return pages;
  }

  async function exportExamDirectPdf(filteredPaper, mode, options) {
    var opts = options || {};
    var jsPDF = opts.jsPDF || (root.jspdf && root.jspdf.jsPDF);
    if (!jsPDF) {
      throw new Error('jsPDF 引擎未加载，请刷新页面重试');
    }

    var loadedImages = await loadImagesForPdf(opts.imageAssets || {});
    var pages = renderExamPagesToCanvases(filteredPaper, mode || 'review', loadedImages);

    var pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'pt',
      format: 'a4',
      compress: true
    });

    var pdfW = pdf.internal.pageSize.getWidth();
    var pdfH = pdf.internal.pageSize.getHeight();

    for (var i = 0; i < pages.length; i++) {
      if (i > 0) {
        pdf.addPage('a4', 'portrait');
      }
      var dataUrl = pages[i].canvas.toDataURL('image/jpeg', 0.92);
      pdf.addImage(dataUrl, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
      // Release canvas bitmap memory immediately
      pages[i].canvas.width = 0;
      pages[i].canvas.height = 0;
    }

    var filename = opts.filename || ((filteredPaper.title || '课堂派测试') + '.pdf');
    if (opts.returnBlobOnly) {
      return { pageCount: pages.length, blob: pdf.output('blob') };
    }
    pdf.save(filename);
    return { pageCount: pages.length, filename: filename };
  }

  // ==================== PPT A4 Note-Taking Handout PDF (2 slides/page + ruled lines) ====================
  function renderSlidesHandoutCanvases(slideImages, title) {
    var pages = [];
    var totalSlides = slideImages.length;
    var totalPages = Math.max(1, Math.ceil(totalSlides / 2));
    var headerText = (title || '课堂派课件') + '  ·  A4 笔记讲义版';

    for (var p = 0; p < totalPages; p++) {
      var page = createPageCanvas();
      var ctx = page.ctx;

      // Top accent line
      var grad = ctx.createLinearGradient(0, 0, PAGE_W, 0);
      grad.addColorStop(0, '#2563EB');
      grad.addColorStop(1, '#06B6D4');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, PAGE_W, 4);

      // Running header
      setFont(ctx, 11, true);
      ctx.fillStyle = '#334155';
      ctx.fillText(title || '课堂派课件', MARGIN_X, 20);
      setFont(ctx, 10, false);
      ctx.fillStyle = '#94A3B8';
      var rightTag = 'A4 笔记讲义版（2合1）';
      ctx.fillText(rightTag, PAGE_W - MARGIN_X - ctx.measureText(rightTag).width, 21);

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, 42);
      ctx.lineTo(PAGE_W - MARGIN_X, 42);
      ctx.stroke();

      // Two slots per A4 portrait page (upper & lower)
      var slotStartYs = [58, 566];
      var slotH = 486;
      var slideBoxMaxW = CONTENT_W - 24;
      var slideBoxMaxH = 338;

      for (var slot = 0; slot < 2; slot++) {
        var idx = p * 2 + slot;
        if (idx >= totalSlides) break;

        var slideItem = slideImages[idx];
        var sy = slotStartYs[slot];

        // Soft card container for this slide + note area
        fillRoundRect(ctx, MARGIN_X, sy, CONTENT_W, slotH, 8, '#FFFFFF', '#E2E8F0', 1);

        // Slide badge (P1 / 29)
        var badgeStr = 'P' + (idx + 1) + ' / ' + totalSlides;
        setFont(ctx, 10.5, true);
        var bw = ctx.measureText(badgeStr).width + 14;
        fillRoundRect(ctx, MARGIN_X + 12, sy + 10, bw, 20, 4, '#EFF6FF', '#BFDBFE', 1);
        ctx.fillStyle = '#1D4ED8';
        ctx.fillText(badgeStr, MARGIN_X + 19, sy + 14.5);

        // Draw slide centered cleanly preserving original aspect ratio
        var imgEl = slideItem.img;
        var fit = fitImageSize(imgEl, slideBoxMaxW, slideBoxMaxH);
        var imgX = MARGIN_X + (CONTENT_W - fit.w) / 2;
        var imgY = sy + 36 + (slideBoxMaxH - fit.h) / 2;

        // Subtle crisp frame around slide image
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(imgX - 1, imgY - 1, fit.w + 2, fit.h + 2);
        ctx.drawImage(imgEl, imgX, imgY, fit.w, fit.h);
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        ctx.strokeRect(imgX - 0.5, imgY - 0.5, fit.w + 1, fit.h + 1);

        // Note lines area beneath the slide (4 generous full-width ruled lines)
        var noteTopY = sy + 382;
        setFont(ctx, 10, true);
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('NOTES / 课堂笔记', MARGIN_X + 16, noteTopY);

        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 0.8;
        ctx.setLineDash([3, 3]);
        for (var nl = 0; nl < 4; nl++) {
          var ly = noteTopY + 22 + nl * 23;
          ctx.beginPath();
          ctx.moveTo(MARGIN_X + 16, ly);
          ctx.lineTo(PAGE_W - MARGIN_X - 16, ly);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // Footer page number
      var footerText = '第 ' + (p + 1) + ' 页  /  共 ' + totalPages + ' 页';
      setFont(ctx, 10.5, false);
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(footerText, (PAGE_W - ctx.measureText(footerText).width) / 2, PAGE_H - 36);

      pages.push(page);
    }

    return pages;
  }

  async function exportSlidesHandoutPdf(slideDataList, options) {
    var opts = options || {};
    var jsPDF = opts.jsPDF || (root.jspdf && root.jspdf.jsPDF);
    if (!jsPDF) {
      throw new Error('jsPDF 引擎未加载，请刷新页面重试');
    }

    // Load each slide dataUrl into an Image element
    var loadedSlides = await Promise.all(
      slideDataList.map(function (item) {
        return new Promise(function (resolve, reject) {
          var img = new Image();
          img.onload = function () {
            resolve({ img: img, width: img.naturalWidth, height: img.naturalHeight });
          };
          img.onerror = function () {
            reject(new Error('幻灯片图片解码失败'));
          };
          img.src = item.dataUrl;
        });
      })
    );

    var pages = renderSlidesHandoutCanvases(loadedSlides, opts.title || '课堂派课件');

    var pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'pt',
      format: 'a4',
      compress: true
    });
    var pdfW = pdf.internal.pageSize.getWidth();
    var pdfH = pdf.internal.pageSize.getHeight();

    for (var i = 0; i < pages.length; i++) {
      if (i > 0) pdf.addPage('a4', 'portrait');
      var dataUrl = pages[i].canvas.toDataURL('image/jpeg', 0.91);
      pdf.addImage(dataUrl, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
      pages[i].canvas.width = 0;
      pages[i].canvas.height = 0;
    }

    var filename = opts.filename || ((opts.title || '课堂派课件') + '_笔记讲义版.pdf');
    pdf.save(filename);
    return { pageCount: pages.length, filename: filename };
  }

  var api = {
    renderExamPagesToCanvases: renderExamPagesToCanvases,
    exportExamDirectPdf: exportExamDirectPdf,
    renderSlidesHandoutCanvases: renderSlidesHandoutCanvases,
    exportSlidesHandoutPdf: exportSlidesHandoutPdf
  };

  root.SlideSaverPdf = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
