(function (root) {
  'use strict';

  var SECTION_CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

  // ==================== Minimal Zero-Dependency Standard ZIP (Store Mode + CRC32) ====================
  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str);
    }
    var utf8 = unescape(encodeURIComponent(str));
    var out = new Uint8Array(utf8.length);
    for (var i = 0; i < utf8.length; i++) out[i] = utf8.charCodeAt(i);
    return out;
  }

  function base64ToUint8Array(b64) {
    var bin = typeof atob === 'function'
      ? atob(b64)
      : Buffer.from(b64, 'base64').toString('binary');
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  function buildZipBytes(entries) {
    var localParts = [];
    var centralParts = [];
    var offset = 0;

    for (var i = 0; i < entries.length; i++) {
      var nameBytes = utf8Bytes(entries[i].name);
      var dataBytes = entries[i].data instanceof Uint8Array
        ? entries[i].data
        : utf8Bytes(String(entries[i].data || ''));
      var crc = crc32(dataBytes);
      var size = dataBytes.length;

      // Local File Header (30 bytes + name)
      var lh = new Uint8Array(30 + nameBytes.length);
      var lhv = new DataView(lh.buffer);
      lhv.setUint32(0, 0x04034b50, true); // signature
      lhv.setUint16(4, 20, true);         // version needed 2.0
      lhv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
      lhv.setUint16(8, 0, true);          // method: 0 (store)
      lhv.setUint16(10, 0, true);         // mod time
      lhv.setUint16(12, 0x5421, true);    // mod date
      lhv.setUint32(14, crc, true);
      lhv.setUint32(18, size, true);
      lhv.setUint32(22, size, true);
      lhv.setUint16(26, nameBytes.length, true);
      lhv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      localParts.push(lh, dataBytes);

      // Central Directory Header (46 bytes + name)
      var ch = new Uint8Array(46 + nameBytes.length);
      var chv = new DataView(ch.buffer);
      chv.setUint32(0, 0x02014b50, true); // signature
      chv.setUint16(4, 20, true);         // version made by
      chv.setUint16(6, 20, true);         // version needed
      chv.setUint16(8, 0x0800, true);     // UTF-8 flag
      chv.setUint16(10, 0, true);         // store
      chv.setUint16(12, 0, true);
      chv.setUint16(14, 0x5421, true);
      chv.setUint32(16, crc, true);
      chv.setUint32(20, size, true);
      chv.setUint32(24, size, true);
      chv.setUint16(28, nameBytes.length, true);
      chv.setUint16(30, 0, true);
      chv.setUint16(32, 0, true);
      chv.setUint16(34, 0, true);
      chv.setUint16(36, 0, true);
      chv.setUint32(38, 0, true);
      chv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      centralParts.push(ch);
      offset += lh.length + dataBytes.length;
    }

    var cdSize = 0;
    for (var c = 0; c < centralParts.length; c++) cdSize += centralParts[c].length;

    // End of Central Directory Record (22 bytes)
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    var totalLen = offset + cdSize + eocd.length;
    var result = new Uint8Array(totalLen);
    var pos = 0;
    for (var l = 0; l < localParts.length; l++) {
      result.set(localParts[l], pos);
      pos += localParts[l].length;
    }
    for (var d = 0; d < centralParts.length; d++) {
      result.set(centralParts[d], pos);
      pos += centralParts[d].length;
    }
    result.set(eocd, pos);
    return result;
  }

  // ==================== OOXML Helpers ====================
  function xmlEscape(str) {
    return String(str == null ? '' : str)
      // Remove illegal XML 1.0 control characters
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function makeRun(text, opts) {
    var o = opts || {};
    var rPr = [];
    rPr.push('<w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:eastAsia="微软雅黑" w:cs="Segoe UI"/>');
    if (o.bold) rPr.push('<w:b/>');
    if (o.italic) rPr.push('<w:i/>');
    if (o.color) rPr.push('<w:color w:val="' + o.color + '"/>');
    if (o.size) rPr.push('<w:sz w:val="' + o.size + '"/><w:szCs w:val="' + o.size + '"/>');
    if (o.shading) rPr.push('<w:shd w:val="clear" w:color="auto" w:fill="' + o.shading + '"/>');

    var lines = String(text == null ? '' : text).split(/\r\n?|\n/);
    var content = [];
    for (var i = 0; i < lines.length; i++) {
      if (i > 0) content.push('<w:br/>');
      if (lines[i].length > 0) {
        content.push('<w:t xml:space="preserve">' + xmlEscape(lines[i]) + '</w:t>');
      }
    }
    if (content.length === 0) return '';
    return '<w:r><w:rPr>' + rPr.join('') + '</w:rPr>' + content.join('') + '</w:r>';
  }

  function makeTabRun() {
    return '<w:r><w:tab/></w:r>';
  }

  function makeParagraph(runsXml, opts) {
    var o = opts || {};
    var pPr = [];
    if (o.style) pPr.push('<w:pStyle w:val="' + o.style + '"/>');
    if (o.keepNext) pPr.push('<w:keepNext/>');
    if (o.keepLines) pPr.push('<w:keepLines/>');
    if (o.pageBreakBefore) pPr.push('<w:pageBreakBefore/>');
    if (o.align) pPr.push('<w:jc w:val="' + o.align + '"/>');

    if (o.borders) {
      var bParts = [];
      ['top', 'bottom', 'left', 'right'].forEach(function (side) {
        var b = o.borders[side];
        if (b) {
          bParts.push(
            '<w:' + side + ' w:val="' + (b.val || 'single') +
            '" w:sz="' + (b.sz || 6) +
            '" w:space="' + (b.space != null ? b.space : 4) +
            '" w:color="' + (b.color || 'CBD5E1') + '"/>'
          );
        }
      });
      if (bParts.length) pPr.push('<w:pBdr>' + bParts.join('') + '</w:pBdr>');
    }

    if (o.shading) {
      pPr.push('<w:shd w:val="clear" w:color="auto" w:fill="' + o.shading + '"/>');
    }

    if (o.rightTabPos) {
      pPr.push('<w:tabs><w:tab w:val="right" w:pos="' + o.rightTabPos + '"/></w:tabs>');
    }

    var spAttrs = [];
    if (o.before != null) spAttrs.push('w:before="' + o.before + '"');
    if (o.after != null) spAttrs.push('w:after="' + o.after + '"');
    if (o.line != null) spAttrs.push('w:line="' + o.line + '" w:lineRule="auto"');
    if (spAttrs.length) pPr.push('<w:spacing ' + spAttrs.join(' ') + '/>');

    var indAttrs = [];
    if (o.left != null) indAttrs.push('w:left="' + o.left + '"');
    if (o.right != null) indAttrs.push('w:right="' + o.right + '"');
    if (o.hanging != null) indAttrs.push('w:hanging="' + o.hanging + '"');
    if (indAttrs.length) pPr.push('<w:ind ' + indAttrs.join(' ') + '/>');

    return '<w:p>' + (pPr.length ? '<w:pPr>' + pPr.join('') + '</w:pPr>' : '') + runsXml + '</w:p>';
  }

  function makeImageParagraph(rId, docPrId, widthPx, heightPx) {
    // Max usable width on A4 with 2cm margins = ~17cm = 6,120,000 EMU
    var maxWidthEmu = 5600000;
    var maxHeightEmu = 4000000;
    var emuPerPx = 9525;
    var wEmu = Math.round((widthPx || 480) * emuPerPx);
    var hEmu = Math.round((heightPx || 280) * emuPerPx);

    if (wEmu > maxWidthEmu) {
      var ratioW = maxWidthEmu / wEmu;
      wEmu = maxWidthEmu;
      hEmu = Math.round(hEmu * ratioW);
    }
    if (hEmu > maxHeightEmu) {
      var ratioH = maxHeightEmu / hEmu;
      hEmu = maxHeightEmu;
      wEmu = Math.round(wEmu * ratioH);
    }

    var drawing =
      '<w:r><w:drawing>' +
      '<wp:inline distT="0" distB="0" distL="0" distR="0">' +
      '<wp:extent cx="' + wEmu + '" cy="' + hEmu + '"/>' +
      '<wp:docPr id="' + docPrId + '" name="Picture ' + docPrId + '"/>' +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:nvPicPr><pic:cNvPr id="0" name="image"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="' + rId + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + wEmu + '" cy="' + hEmu + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      '</pic:pic>' +
      '</a:graphicData>' +
      '</a:graphic>' +
      '</wp:inline>' +
      '</w:drawing></w:r>';

    return makeParagraph(drawing, { left: 320, before: 60, after: 100, keepNext: true });
  }

  function makeTableCell(paragraphsXml, opts) {
    var o = opts || {};
    var tcPr = [];
    if (o.width) tcPr.push('<w:tcW w:w="' + o.width + '" w:type="dxa"/>');
    if (o.shading) tcPr.push('<w:shd w:val="clear" w:color="auto" w:fill="' + o.shading + '"/>');
    tcPr.push('<w:vAlign w:val="center"/>');
    tcPr.push(
      '<w:tcMar>' +
      '<w:top w:w="90" w:type="dxa"/>' +
      '<w:bottom w:w="90" w:type="dxa"/>' +
      '<w:left w:w="130" w:type="dxa"/>' +
      '<w:right w:w="130" w:type="dxa"/>' +
      '</w:tcMar>'
    );
    return '<w:tc><w:tcPr>' + tcPr.join('') + '</w:tcPr>' + paragraphsXml + '</w:tc>';
  }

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

  function parseDataUrl(dataUrl) {
    if (typeof dataUrl !== 'string') return null;
    var m = dataUrl.match(/^data:image\/(png|jpeg|jpg|gif|bmp);base64,(.+)$/i);
    if (!m) return null;
    var ext = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase();
    return {
      ext: ext === 'jpeg' ? 'jpg' : ext,
      contentType: 'image/' + (ext === 'jpg' ? 'jpeg' : ext),
      bytes: base64ToUint8Array(m[2])
    };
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

  // ==================== Main Native .docx Builder ====================
  function buildExamDocxBytes(filteredPaper, mode, options) {
    var opts = options || {};
    var imageAssets = opts.imageAssets || {}; // url -> { dataUrl, width, height }
    var isPractice = mode === 'practice';
    var modeLabel = getModeLabel(mode);
    // Usable width on A4 (11906 - 1134*2 = 9638 twips)
    var CONTENT_WIDTH = 9638;

    var mediaEntries = [];
    var relEntries = [];
    var nextRelId = 4; // rId1=styles, rId2=header, rId3=footer
    var nextDocPrId = 1;
    var mediaExtensions = Object.create(null);

    function registerImage(url) {
      var asset = imageAssets[url];
      if (!asset || !asset.dataUrl) return null;
      var parsed = parseDataUrl(asset.dataUrl);
      if (!parsed) return null;
      var rId = 'rId' + nextRelId++;
      var fileName = 'image' + (mediaEntries.length + 1) + '.' + parsed.ext;
      mediaEntries.push({ name: 'word/media/' + fileName, data: parsed.bytes });
      relEntries.push({
        id: rId,
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
        target: 'media/' + fileName
      });
      mediaExtensions[parsed.ext] = parsed.contentType;
      return { rId: rId, docPrId: nextDocPrId++, width: asset.width || 500, height: asset.height || 300 };
    }

    var bodyParts = [];

    // 1. Editorial Paper Title Block
    bodyParts.push(
      makeParagraph(
        makeRun(filteredPaper.title || '课堂派测试', { bold: true, size: 40, color: '0F2942' }) +
        makeRun('   ', { size: 22 }) +
        makeRun(' ' + modeLabel + ' ', { bold: true, size: 20, color: '1D4ED8', shading: 'DBEAFE' }),
        { style: 'Title', align: 'center', before: 0, after: 120 }
      )
    );

    // 2. Meta Information Ribbon (centered subtle bar with bottom cobalt divider)
    var metaSegments = [];
    if (!isPractice && filteredPaper.earnedScore) {
      metaSegments.push(
        '得分：' + filteredPaper.earnedScore + (filteredPaper.totalScore ? ' / ' + filteredPaper.totalScore + ' 分' : ' 分')
      );
    } else if (filteredPaper.totalScore) {
      metaSegments.push('满分：' + filteredPaper.totalScore + ' 分');
    }
    metaSegments.push('导出题数：' + filteredPaper.questions.length + ' 题');
    if (filteredPaper.stats && filteredPaper.stats.missedCount > 0 && !isPractice) {
      metaSegments.push('未满分：' + filteredPaper.stats.missedCount + ' 题');
    }
    if (filteredPaper.submitTime) {
      metaSegments.push('提交时间：' + filteredPaper.submitTime);
    }

    bodyParts.push(
      makeParagraph(
        makeRun(metaSegments.join('   ·   '), { size: 19, color: '475569' }),
        {
          align: 'center',
          before: 0,
          after: 260,
          borders: { bottom: { val: 'single', sz: 12, space: 10, color: '2563EB' } }
        }
      )
    );

    // 3. Questions Grouped by Section
    var sections = groupQuestionsByType(filteredPaper.questions);
    for (var s = 0; s < sections.length; s++) {
      var sec = sections[s];
      var cn = SECTION_CN_NUM[s] || String(s + 1);

      // Section Heading (Heading2 -> shows up cleanly in Word Navigation Pane!)
      bodyParts.push(
        makeParagraph(
          makeRun('  ' + cn + '、' + sec.type + '  ', { bold: true, size: 25, color: '1E3A8A' }) +
          makeRun('（共 ' + sec.items.length + ' 题）', { size: 20, color: '475569' }),
          {
            style: 'Heading2',
            keepNext: true,
            before: s === 0 ? 120 : 280,
            after: 160,
            shading: 'EFF6FF',
            borders: {
              left: { val: 'single', sz: 24, space: 8, color: '2563EB' },
              top: { val: 'single', sz: 4, space: 4, color: 'DBEAFE' },
              bottom: { val: 'single', sz: 4, space: 4, color: 'DBEAFE' }
            }
          }
        )
      );

      for (var i = 0; i < sec.items.length; i++) {
        var q = sec.items[i];

        // Question Metadata Row with native Right-Aligned Tab Stop (never collapses!)
        var leftMetaRuns =
          makeRun('第 ' + q.index + ' 题', { bold: true, size: 21, color: '1E40AF' }) +
          makeRun('  ' + q.type, { size: 19, color: '64748B' }) +
          (q.maxScore != null ? makeRun('（' + q.maxScore.toFixed(1) + '分）', { size: 19, color: '64748B' }) : '') +
          (q.difficulty ? makeRun('  难度：' + q.difficulty, { size: 19, color: '64748B' }) : '');

        var rightScoreRun = '';
        if (!isPractice) {
          var scoreColor =
            q.status === 'correct' ? '047857' :
            q.status === 'partial' ? 'B45309' :
            q.status === 'wrong' ? 'BE123C' : '475569';
          var scoreBg =
            q.status === 'correct' ? 'ECFDF5' :
            q.status === 'partial' ? 'FFFBEB' :
            q.status === 'wrong' ? 'FFF1F2' : 'F1F5F9';
          var icon =
            q.status === 'correct' ? '✓ ' :
            q.status === 'partial' ? '△ ' :
            q.status === 'wrong' ? '✗ ' : '· ';
          rightScoreRun =
            makeTabRun() +
            makeRun(' ' + icon + '得分：' + formatScoreText(q) + ' ', {
              bold: true,
              size: 19,
              color: scoreColor,
              shading: scoreBg
            });
        }

        bodyParts.push(
          makeParagraph(leftMetaRuns + rightScoreRun, {
            rightTabPos: CONTENT_WIDTH,
            keepNext: true,
            keepLines: true,
            before: 180,
            after: 60
          })
        );

        // Stem text
        var cleanStem = stripMarkdownImageTags(q.stemText) || '（题干为空）';
        bodyParts.push(
          makeParagraph(
            makeRun(cleanStem, { bold: true, size: 22, color: '111827' }),
            {
              keepNext: true,
              keepLines: true,
              before: 0,
              after: 90,
              line: 310
            }
          )
        );

        // Embedded stem images (if any)
        var stemImgs = extractMarkdownImageUrls(q.stemText);
        for (var si = 0; si < stemImgs.length; si++) {
          var imgInfo = registerImage(stemImgs[si]);
          if (imgInfo) {
            bodyParts.push(makeImageParagraph(imgInfo.rId, imgInfo.docPrId, imgInfo.width, imgInfo.height));
          }
        }

        // Options (clean hanging indent!)
        if (q.options.length > 0) {
          for (var o = 0; o < q.options.length; o++) {
            var opt = q.options[o];
            var optPrefix = opt.label ? opt.label + '. ' : '';
            var optCleanText = stripMarkdownImageTags(opt.text);
            var isLastOpt = o === q.options.length - 1;

            var optColor = '334155';
            var optBold = false;
            var optShading = null;
            var badgeRun = '';

            if (!isPractice) {
              if (opt.isCorrect === true) {
                optColor = '1D4ED8';
                optBold = true;
                optShading = 'EFF6FF';
                badgeRun += makeRun('  [正确答案]', { bold: true, size: 18, color: '1D4ED8' });
              }
              if (opt.isSelected) {
                if (q.status === 'wrong') {
                  optColor = 'BE123C';
                  optBold = true;
                  optShading = 'FFF1F2';
                  badgeRun += makeRun('  [已选 · 误]', { bold: true, size: 18, color: 'BE123C' });
                } else {
                  optColor = '047857';
                  optBold = true;
                  optShading = 'ECFDF5';
                  badgeRun += makeRun('  [已选 ✓]', { bold: true, size: 18, color: '047857' });
                }
              }
            }

            var prefixRun = isPractice
              ? makeRun('☐  ' + optPrefix, { bold: true, size: 21, color: '475569' })
              : makeRun(optPrefix, { bold: true, size: 21, color: optBold ? optColor : '1E293B' });

            var optRuns = prefixRun + makeRun(optCleanText, { bold: optBold, size: 21, color: optColor }) + badgeRun;

            bodyParts.push(
              makeParagraph(optRuns, {
                left: 560,
                hanging: isPractice ? 420 : 280,
                before: 25,
                after: isLastOpt ? 90 : 35,
                line: 290,
                shading: optShading,
                keepLines: true,
                keepNext: !isLastOpt || !isPractice
              })
            );

            var optImgs = extractMarkdownImageUrls(opt.text);
            for (var oi = 0; oi < optImgs.length; oi++) {
              var optImgInfo = registerImage(optImgs[oi]);
              if (optImgInfo) {
                bodyParts.push(makeImageParagraph(optImgInfo.rId, optImgInfo.docPrId, optImgInfo.width, optImgInfo.height));
              }
            }
          }
        } else if (isPractice) {
          bodyParts.push(
            makeParagraph(makeRun('作答区：', { size: 19, color: '94A3B8' }), {
              left: 280,
              before: 40,
              after: 220,
              borders: { bottom: { val: 'dashed', sz: 6, space: 18, color: 'CBD5E1' } }
            })
          );
        }

        // Answer & Analysis Callout Strip (in review / wrong mode)
        if (!isPractice) {
          var calloutRuns = '';
          if (q.myAnswerText) {
            calloutRuns +=
              makeRun('我的作答：', { bold: true, size: 19, color: '334155' }) +
              makeRun(q.myAnswerText, { bold: true, size: 19, color: q.status === 'wrong' ? 'BE123C' : '047857' });
          }
          if (q.correctAnswerText) {
            calloutRuns +=
              (calloutRuns ? makeRun('    |    ', { size: 19, color: 'CBD5E1' }) : '') +
              makeRun('正确答案：', { bold: true, size: 19, color: '334155' }) +
              makeRun(q.correctAnswerText, { bold: true, size: 19, color: '1D4ED8' });
          } else if (q.status === 'correct' && q.myAnswerText) {
            calloutRuns += makeRun('    ✓ 已拿满分', { bold: true, size: 19, color: '047857' });
          } else if (q.status === 'wrong' || q.status === 'partial') {
            calloutRuns +=
              (calloutRuns ? makeRun('    |    ', { size: 19, color: 'CBD5E1' }) : '') +
              makeRun('标准答案：平台未公布，请核对教材/课件', { size: 19, color: 'BE123C' });
          }

          var isMissed = q.status === 'wrong' || q.status === 'partial';
          if (calloutRuns) {
            bodyParts.push(
              makeParagraph(calloutRuns, {
                left: 280,
                before: 40,
                after: q.analysisText ? 40 : 120,
                line: 280,
                shading: isMissed ? 'FFF5F5' : 'F8FAFC',
                borders: {
                  left: { val: 'single', sz: 18, space: 8, color: isMissed ? 'F43F5E' : '94A3B8' }
                },
                keepLines: true,
                keepNext: Boolean(q.analysisText)
              })
            );
          }

          if (q.analysisText) {
            bodyParts.push(
              makeParagraph(
                makeRun('答案解析：', { bold: true, size: 19, color: '1E3A8A' }) +
                makeRun(stripMarkdownImageTags(q.analysisText), { size: 19, color: '334155' }),
                {
                  left: 280,
                  before: 0,
                  after: 120,
                  line: 290,
                  shading: 'F8FAFC',
                  borders: {
                    left: { val: 'single', sz: 18, space: 8, color: '3B82F6' }
                  },
                  keepLines: true
                }
              )
            );
          }
        }

        // Light separator rule between questions
        bodyParts.push(
          makeParagraph('', {
            before: 0,
            after: 80,
            borders: { bottom: { val: 'single', sz: 4, space: 2, color: 'E2E8F0' } }
          })
        );
      }
    }

    // 4. Practice Mode Answer Key Table on a Fresh Page
    if (isPractice) {
      bodyParts.push(
        makeParagraph(
          makeRun('  参考答案与核对  ', { bold: true, size: 26, color: '1E3A8A' }),
          {
            style: 'Heading2',
            pageBreakBefore: true,
            keepNext: true,
            before: 0,
            after: 140,
            shading: 'EFF6FF',
            borders: { left: { val: 'single', sz: 24, space: 8, color: '2563EB' } }
          }
        )
      );

      if (!filteredPaper.viewAnswer) {
        bodyParts.push(
          makeParagraph(
            makeRun(
              '说明：本卷平台未公布标准答案，以下已拿满分的题目显示已验证正确的作答，未满分的题目标注为「待核对」。',
              { size: 19, color: '64748B' }
            ),
            { before: 0, after: 140 }
          )
        );
      }

      var colWidths = [1100, 1600, 2600, CONTENT_WIDTH - 1100 - 1600 - 2600];
      var tableRows = [];

      // Repeating Table Header
      tableRows.push(
        '<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' +
        makeTableCell(makeParagraph(makeRun('题号', { bold: true, size: 20, color: 'FFFFFF' }), { align: 'center', before: 20, after: 20 }), { width: colWidths[0], shading: '1E3A8A' }) +
        makeTableCell(makeParagraph(makeRun('题型', { bold: true, size: 20, color: 'FFFFFF' }), { align: 'center', before: 20, after: 20 }), { width: colWidths[1], shading: '1E3A8A' }) +
        makeTableCell(makeParagraph(makeRun('参考答案', { bold: true, size: 20, color: 'FFFFFF' }), { before: 20, after: 20 }), { width: colWidths[2], shading: '1E3A8A' }) +
        makeTableCell(makeParagraph(makeRun('备注', { bold: true, size: 20, color: 'FFFFFF' }), { before: 20, after: 20 }), { width: colWidths[3], shading: '1E3A8A' }) +
        '</w:tr>'
      );

      for (var k = 0; k < filteredPaper.questions.length; k++) {
        var aq = filteredPaper.questions[k];
        var rowBg = k % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
        var ansText = aq.inferredAnswerText || '待核对（未公布）';
        var ansColor = aq.inferredAnswerText ? '047857' : 'BE123C';
        var noteText = aq.correctAnswerText
          ? (aq.analysisText || '标准答案')
          : (aq.answerIsInferred ? '原卷满分作答' : (aq.myAnswerText ? '原卷误选：' + aq.myAnswerText : '未作答'));

        tableRows.push(
          '<w:tr><w:trPr><w:cantSplit/></w:trPr>' +
          makeTableCell(makeParagraph(makeRun(String(aq.index), { bold: true, size: 19, color: '334155' }), { align: 'center', before: 20, after: 20 }), { width: colWidths[0], shading: rowBg }) +
          makeTableCell(makeParagraph(makeRun(aq.type, { size: 19, color: '475569' }), { align: 'center', before: 20, after: 20 }), { width: colWidths[1], shading: rowBg }) +
          makeTableCell(makeParagraph(makeRun(ansText, { bold: true, size: 19, color: ansColor }), { before: 20, after: 20 }), { width: colWidths[2], shading: rowBg }) +
          makeTableCell(makeParagraph(makeRun(noteText, { size: 19, color: '475569' }), { before: 20, after: 20 }), { width: colWidths[3], shading: rowBg }) +
          '</w:tr>'
        );
      }

      bodyParts.push(
        '<w:tbl>' +
        '<w:tblPr>' +
        '<w:tblW w:w="' + CONTENT_WIDTH + '" w:type="dxa"/>' +
        '<w:tblBorders>' +
        '<w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>' +
        '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>' +
        '<w:left w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>' +
        '<w:right w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>' +
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>' +
        '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>' +
        '</w:tblBorders>' +
        '</w:tblPr>' +
        '<w:tblGrid>' +
        colWidths.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') +
        '</w:tblGrid>' +
        tableRows.join('') +
        '</w:tbl>'
      );
    }

    // Section Properties (A4, 2cm margins, header & footer links)
    var sectPr =
      '<w:sectPr>' +
      '<w:headerReference w:type="default" r:id="rId2"/>' +
      '<w:footerReference w:type="default" r:id="rId3"/>' +
      '<w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="680" w:footer="680" w:gutter="0"/>' +
      '</w:sectPr>';

    var documentXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document ' +
      'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
      '<w:body>' + bodyParts.join('') + sectPr + '</w:body>' +
      '</w:document>';

    var stylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr>' +
      '<w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:eastAsia="微软雅黑" w:cs="Segoe UI"/>' +
      '<w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="1F2937"/>' +
      '</w:rPr></w:rPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="1"/></w:pPr></w:style>' +
      '</w:styles>';

    var headerXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      makeParagraph(
        makeRun((filteredPaper.title || '课堂派测试') + '  ·  ' + modeLabel, { size: 17, color: '94A3B8' }),
        { align: 'right', before: 0, after: 0 }
      ) +
      '</w:hdr>';

    var footerXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      makeParagraph(
        makeRun('第 ', { size: 17, color: '94A3B8' }) +
        '<w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:eastAsia="微软雅黑"/><w:sz w:val="17"/><w:color w:val="94A3B8"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r>' +
        '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
        '<w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:eastAsia="微软雅黑"/><w:sz w:val="17"/><w:color w:val="94A3B8"/></w:rPr><w:t>1</w:t></w:r>' +
        '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
        makeRun(' 页  /  共 ', { size: 17, color: '94A3B8' }) +
        '<w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:eastAsia="微软雅黑"/><w:sz w:val="17"/><w:color w:val="94A3B8"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r>' +
        '<w:r><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r>' +
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
        '<w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:eastAsia="微软雅黑"/><w:sz w:val="17"/><w:color w:val="94A3B8"/></w:rPr><w:t>1</w:t></w:r>' +
        '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
        makeRun(' 页', { size: 17, color: '94A3B8' }),
        { align: 'center', before: 0, after: 0 }
      ) +
      '</w:ftr>';

    var docRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
      relEntries.map(function (r) {
        return '<Relationship Id="' + r.id + '" Type="' + r.type + '" Target="' + r.target + '"/>';
      }).join('') +
      '</Relationships>';

    var rootRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';

    var extraDefaults = Object.keys(mediaExtensions).map(function (ext) {
      return '<Default Extension="' + ext + '" ContentType="' + mediaExtensions[ext] + '"/>';
    }).join('');

    var contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      extraDefaults +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' +
      '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
      '</Types>';

    var zipEntries = [
      { name: '[Content_Types].xml', data: contentTypesXml },
      { name: '_rels/.rels', data: rootRelsXml },
      { name: 'word/document.xml', data: documentXml },
      { name: 'word/styles.xml', data: stylesXml },
      { name: 'word/header1.xml', data: headerXml },
      { name: 'word/footer1.xml', data: footerXml },
      { name: 'word/_rels/document.xml.rels', data: docRelsXml }
    ].concat(mediaEntries);

    return buildZipBytes(zipEntries);
  }

  var api = {
    buildZipBytes: buildZipBytes,
    buildExamDocxBytes: buildExamDocxBytes
  };

  root.SlideSaverDocx = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
