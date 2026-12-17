(function (root) {
  'use strict';

  var TASK_TYPE_SUBMODULE = {
    '4': '4', // 作业
    '6': '6', // 测试
    '3': '3'  // 互动答题
  };

  function parseTimestampMs(raw) {
    if (raw === null || raw === undefined || raw === '' || raw === 0 || raw === '0') {
      return null;
    }
    if (typeof raw === 'number') {
      if (isNaN(raw) || raw <= 0) return null;
      return raw > 1e11 ? raw : raw * 1000;
    }
    var s = String(raw).trim();
    if (!s || s === '0' || s === '不限' || s === '无' || s === '不限时') return null;
    if (/^\d{10}$/.test(s)) return Number(s) * 1000;
    if (/^\d{13}$/.test(s)) return Number(s);
    var m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (m) {
      var d = new Date(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4] || 23),
        Number(m[5] || 59),
        Number(m[6] || 0)
      );
      return isNaN(d.getTime()) ? null : d.getTime();
    }
    return null;
  }

  function formatShortDeadline(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return (
      String(d.getMonth() + 1).padStart(2, '0') + '/' +
      String(d.getDate()).padStart(2, '0') + ' ' +
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0')
    );
  }

  function formatDateTime(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return (
      d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0') + ' ' +
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0')
    );
  }

  function isActionableType(contentType, typeName) {
    var ct = String(contentType || '');
    var tn = String(typeName || '').trim();
    if (ct === '4' || ct === '6' || ct === '3') return true;
    if (tn === '作业' || tn === '测试' || tn === '互动答题') return true;
    return false;
  }

  var SKIP_NESTED_KEYS = {
    directory: 1,
    dir: 1,
    folder: 1,
    course: 1,
    teacher: 1,
    user: 1,
    creator: 1,
    lessonlink: 1,
    link: 1,
    testInfo: 1,
    attachments: 1,
    files: 1
  };

  function isGradedValue(raw) {
    if (raw === null || raw === undefined) return false;
    if (typeof raw === 'number') return !isNaN(raw) && raw > 0;
    var s = String(raw).trim();
    if (!s || s === '0' || s === '-' || s === '--' || s === '无') return false;
    if (/^(未批|未批改|未批阅|待批|待批改|待批阅|未提交|未完成|未作答|未参与|待提交|暂存|已打回|打回|重交)$/.test(s)) {
      return false;
    }
    if (/^\d+(?:\.\d+)?(?:\s*分)?$/.test(s)) {
      return parseFloat(s) > 0;
    }
    if (/^([A-F][+-]?|优|优秀|良|良好|中|中等|及格|合格|通过|已完成|已批改|已批阅)$/i.test(s)) {
      return true;
    }
    return false;
  }

  function detectCompletionState(node) {
    if (!node || typeof node !== 'object') return 'unknown';

    // 1. Explicit text status fields
    var stateText = String(
      node.stateText ||
      node.statusText ||
      node.handup_status_text ||
      node.mstatusText ||
      node.submit_status_text ||
      node.status_text ||
      ''
    ).trim();
    if (/^(已提交|已批改|已批阅|已完成|已参与|已交卷|查看作答)$/.test(stateText)) return 'completed';
    if (/^(未提交|未完成|未作答|未参与|待提交|进行中|作答中|前往答题|继续答题|已打回|打回重交|重新提交|暂存)$/.test(stateText)) {
      return 'pending';
    }

    // Explicit teacher-return / resubmit flags always force pending
    if (
      node.rehandup === 1 ||
      node.rehandup === '1' ||
      node.studentRehandup === 1 ||
      node.studentRehandup === '1' ||
      (node.testInfo && typeof node.testInfo === 'object' && (node.testInfo.rehandup === 1 || node.testInfo.rehandup === '1'))
    ) {
      return 'pending';
    }

    var sawPending = false;

    // 2. Ketangpai homework student status (contenttype=4: mstatus 0=未提交, 1=已提交, 2=已批改, 3=已打回)
    if (node.mstatus !== undefined && node.mstatus !== null && node.mstatus !== '') {
      var ms = String(node.mstatus).trim();
      if (ms === '1' || ms === '2') return 'completed';
      if (ms === '3') return 'pending';
      if (ms === '0') sawPending = true;
    }

    // 3. Ketangpai testpaper status in getCourseContent (contenttype=6: submit_state 1=未参与, 2=作答中, 4/5/6=已提交/已批改)
    if (node.submit_state !== undefined && node.submit_state !== null && node.submit_state !== '') {
      var ss = Number(node.submit_state);
      if (!isNaN(ss)) {
        if (ss >= 4) return 'completed';
        if (ss === 0 || ss === 1 || ss === 2) sawPending = true;
      }
    }

    // 4. Ketangpai interactive quiz status in getCourseContent (contenttype=3: studentSubmitState -1/0/1=未完成, >=2=已完成/查看作答)
    if (node.studentSubmitState !== undefined && node.studentSubmitState !== null && node.studentSubmitState !== '') {
      var iss = Number(node.studentSubmitState);
      if (!isNaN(iss)) {
        if (iss >= 2) return 'completed';
        if (iss <= 1) sawPending = true;
      }
    }

    // 5. Nested testInfo status on interactive quiz items
    if (node.testInfo && typeof node.testInfo === 'object') {
      if (isGradedValue(node.testInfo.lastgrade) || isGradedValue(node.testInfo.testgrade)) {
        return 'completed';
      }
      if (node.testInfo.state !== undefined && node.testInfo.state !== null && node.testInfo.state !== '') {
        var tis = Number(node.testInfo.state);
        if (!isNaN(tis)) {
          if (tis >= 2) return 'completed';
          if (tis === 0 || tis === 1) sawPending = true;
        }
      }
    }

    // 6. Testpaper detail status (TestpaperApi/doSubmitStatus: dosubmit_status 0=未作答, 1=作答中, 2=已交卷)
    if (node.dosubmit_status !== undefined && node.dosubmit_status !== null && node.dosubmit_status !== '') {
      var ds = String(node.dosubmit_status).trim();
      if (ds === '2') return 'completed';
      if (ds === '0' || ds === '1') sawPending = true;
    }

    // 7. Other explicit 0/1 or boolean submit/completion flags
    var flagKeys = ['handup', 'is_submit', 'isSubmit', 'is_handup', 'ishandup', 'isover', 'is_finish', 'isFinish'];
    for (var i = 0; i < flagKeys.length; i++) {
      var v = node[flagKeys[i]];
      if (v === undefined || v === null || v === '') continue;
      if (v === 1 || v === '1' || v === true) return 'completed';
      if (v === 0 || v === '0' || v === false) sawPending = true;
    }

    // 8. Real score / grade on graded homework, test, or interactive quiz
    if (isGradedValue(node.grade) || isGradedValue(node.score) || isGradedValue(node.studentLastgrade)) {
      return 'completed';
    }

    // 9. Previously normalized flags (note: bare completed:false without completionState stays 'unknown')
    if (node.completionState === 'completed' || node.completed === true) return 'completed';
    if (sawPending || node.completionState === 'pending') return 'pending';
    return 'unknown';
  }

  function detectCompletedFlag(node) {
    return detectCompletionState(node) === 'completed';
  }

  function inferTypeFromNode(node, fallbackType) {
    var ct = node.contenttype != null ? String(node.contenttype) : (node.contentType != null ? String(node.contentType) : '');
    var tn = String(node.contenttypename || node.typeName || node.activitylabel || '').trim();
    if (!ct && !tn) {
      if (
        node.testpaperid ||
        node.dosubmit_status !== undefined ||
        node.submit_state !== undefined ||
        node.testpaper_total_score !== undefined
      ) {
        ct = '6';
        tn = '测试';
      } else if (node.studentSubmitState !== undefined || node.testInfo !== undefined) {
        ct = '3';
        tn = '互动答题';
      } else if (
        node.homeworkid ||
        node.mstatus !== undefined ||
        node.handup !== undefined ||
        node.allow_overtime !== undefined ||
        node.isallowdelay !== undefined
      ) {
        ct = '4';
        tn = '作业';
      } else if (fallbackType) {
        ct = fallbackType;
      }
    }
    if (!ct && tn) {
      ct = tn === '测试' ? '6' : (tn === '作业' ? '4' : (tn === '互动答题' ? '3' : ''));
    }
    if (!tn) {
      tn = ct === '6' ? '测试' : (ct === '4' ? '作业' : (ct === '3' ? '互动答题' : ''));
    }
    return { contentType: ct, typeName: tn };
  }

  function looksLikeActivityNode(node, inListContext) {
    if (!node || typeof node !== 'object') return false;
    if (
      node.contentid != null ||
      node.testpaperid != null ||
      node.homeworkid != null ||
      node.contenttype != null ||
      node.contentType != null ||
      node.contenttypename != null ||
      node.activitylabel != null ||
      node.contenttitle != null ||
      node.endtime !== undefined ||
      node.end_time !== undefined ||
      node.deadline !== undefined ||
      node.dosubmit_status !== undefined ||
      node.submit_state !== undefined ||
      node.studentSubmitState !== undefined ||
      node.mstatus !== undefined ||
      node.handup !== undefined ||
      node.is_submit !== undefined ||
      node.isSubmit !== undefined ||
      node.isover !== undefined ||
      node.allow_overtime !== undefined ||
      node.isallowdelay !== undefined
    ) {
      return true;
    }
    if (inListContext && typeof node.title === 'string' && node.title.trim()) {
      return true;
    }
    return false;
  }

  // Passively index courseId -> courseName mappings from home/todo payloads
  function extractCourseNames(payload) {
    var map = Object.create(null);
    if (!payload || typeof payload !== 'object') return map;
    var seen = [];

    function visit(node, depth, parentKey) {
      if (!node || typeof node !== 'object' || depth > 6) return;
      if (seen.indexOf(node) !== -1) return;
      seen.push(node);

      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i++) visit(node[i], depth + 1, parentKey);
        return;
      }

      var cid = node.courseid != null ? String(node.courseid).trim() : (node.courseId != null ? String(node.courseId).trim() : '');
      var cname =
        (typeof node.coursename === 'string' && node.coursename.trim()) ||
        (typeof node.courseName === 'string' && node.courseName.trim()) ||
        '';
      if (cid && cname && cname !== '课程活动') {
        map[cid] = cname;
      } else if (
        node.id != null &&
        typeof node.coursename === 'string' &&
        node.coursename.trim() &&
        node.coursename.trim() !== '课程活动'
      ) {
        map[String(node.id).trim()] = node.coursename.trim();
      } else if (
        parentKey &&
        /course/i.test(parentKey) &&
        node.id != null &&
        typeof node.name === 'string' &&
        node.name.trim() &&
        node.contenttype == null &&
        node.endtime === undefined
      ) {
        map[String(node.id).trim()] = node.name.trim();
      }

      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var val = node[key];
        if (val && typeof val === 'object') {
          visit(val, depth + 1, key);
        }
      }
    }

    visit(payload.data || payload, 0, '');
    return map;
  }

  // Extract active enrolled student courses from listMyCoursesTree / semesterCourseList / semesterList / getTodayDashboard
  function extractEnrolledCourses(payload) {
    var byId = Object.create(null);
    if (!payload || typeof payload !== 'object') return [];
    var seen = [];

    function pushCourse(node) {
      if (!node || typeof node !== 'object') return;
      var cid =
        (node.courseid != null && String(node.courseid).trim()) ||
        (node.courseId != null && String(node.courseId).trim()) ||
        (node.id != null && String(node.id).trim()) ||
        '';
      var cname =
        (typeof node.coursename === 'string' && node.coursename.trim()) ||
        (typeof node.courseName === 'string' && node.courseName.trim()) ||
        '';
      if (!cid || !cname || cname === '课程活动') return;
      // Exclude activity items that happen to carry courseid + coursename unless this object is a course record itself
      if (node.contenttype != null || node.contentid != null || node.testpaperid != null || node.mstatus !== undefined) {
        var actCid = node.courseid != null ? String(node.courseid).trim() : '';
        if (actCid && !byId[actCid]) {
          byId[actCid] = { id: actCid, name: cname, semester: '', term: '', active: true };
        }
        return;
      }
      // Exclude teacher courses (role === 1) or ended/unvisitable courses
      if (node.role !== undefined && node.role !== null && String(node.role) !== '0') return;
      if (String(node.classending) === '1' || String(node.canvisit) === '0') return;

      byId[cid] = {
        id: cid,
        name: cname,
        semester: node.semester != null ? String(node.semester) : '',
        term: node.term != null ? String(node.term) : '',
        active: true
      };
    }

    function visit(node, depth) {
      if (!node || typeof node !== 'object' || depth > 6) return;
      if (seen.indexOf(node) !== -1) return;
      seen.push(node);

      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i++) visit(node[i], depth + 1);
        return;
      }

      pushCourse(node);

      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k++) {
        var val = node[keys[k]];
        if (val && typeof val === 'object') {
          visit(val, depth + 1);
        }
      }
    }

    visit(payload.data !== undefined ? payload.data : payload, 0);
    return Object.keys(byId).map(function (k) { return byId[k]; });
  }

  // Passively index activity titles, deadlines, and completion status from course content & home cockpit
  function extractCourseCatalog(payload, contextMeta) {
    var result = Object.create(null);
    if (!payload || typeof payload !== 'object') return result;
    var ctx = contextMeta || {};

    var seen = [];
    function visit(node, depth, inListContext) {
      if (!node || typeof node !== 'object' || depth > 7) return;
      if (seen.indexOf(node) !== -1) return;
      seen.push(node);

      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i++) visit(node[i], depth + 1, true);
        return;
      }

      var rawId =
        node.contentid != null ? node.contentid :
        (node.testpaperid != null ? node.testpaperid :
        (node.homeworkid != null ? node.homeworkid : node.id));
      var rawTitle =
        (typeof node.title === 'string' && node.title.trim()) ||
        (typeof node.contenttitle === 'string' && node.contenttitle.trim()) ||
        (typeof node.name === 'string' && node.name.trim()) ||
        '';

      if (rawId != null && rawTitle && looksLikeActivityNode(node, inListContext)) {
        var idKey = String(rawId);
        var endMs = parseTimestampMs(
          node.endtime !== undefined ? node.endtime :
          (node.end_time !== undefined ? node.end_time : node.deadline)
        );
        var startMs = parseTimestampMs(
          node.starttime !== undefined ? node.starttime :
          (node.begintime !== undefined ? node.begintime : (node.publish_time || node.createtime))
        );
        var inferred = inferTypeFromNode(node, ctx.contentType || '');
        var courseId = node.courseid != null ? String(node.courseid) : (ctx.courseId || '');
        var courseName =
          (typeof node.coursename === 'string' && node.coursename.trim()) ||
          (typeof node.courseName === 'string' && node.courseName.trim()) ||
          ctx.courseName ||
          '';
        var completionState = detectCompletionState(node);
        var completed = completionState === 'completed';

        var prev = result[idKey];
        if (!prev) {
          result[idKey] = {
            id: idKey,
            title: rawTitle,
            endtimeMs: endMs,
            starttimeMs: startMs,
            courseId: courseId,
            courseName: courseName,
            contentType: inferred.contentType,
            typeName: inferred.typeName,
            completed: completed,
            completionState: completionState,
            updatedAt: Date.now()
          };
        } else {
          if (endMs && !prev.endtimeMs) prev.endtimeMs = endMs;
          if (startMs && !prev.starttimeMs) prev.starttimeMs = startMs;
          if (courseId && !prev.courseId) prev.courseId = courseId;
          if (courseName && !prev.courseName) prev.courseName = courseName;
          if (inferred.contentType && !prev.contentType) {
            prev.contentType = inferred.contentType;
            prev.typeName = inferred.typeName || prev.typeName;
          }
          if (completionState === 'completed') {
            prev.completed = true;
            prev.completionState = 'completed';
          } else if (completionState === 'pending' && prev.completionState !== 'completed') {
            prev.completed = false;
            prev.completionState = 'pending';
          }
          prev.updatedAt = Date.now();
        }
      }

      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (SKIP_NESTED_KEYS[key]) continue;
        var val = node[key];
        if (val && typeof val === 'object') {
          visit(val, depth + 1, false);
        }
      }
    }

    visit(payload.data || payload, 0, false);
    return result;
  }

  function classifyUrgency(deadlineMs, nowMs) {
    if (!deadlineMs) {
      return { level: 'no_deadline', rank: 3, text: '不限时' };
    }
    var diff = deadlineMs - nowMs;
    if (diff < 0) {
      var overDays = Math.max(1, Math.floor(Math.abs(diff) / 86400000));
      return { level: 'overdue', rank: 4, text: '已过期 ' + overDays + ' 天' };
    }
    if (diff <= 48 * 3600000) {
      var hrs = Math.floor(diff / 3600000);
      var mins = Math.max(1, Math.floor((diff % 3600000) / 60000));
      return {
        level: 'urgent',
        rank: 0,
        text: hrs >= 1 ? '剩 ' + hrs + ' 小时' : '剩 ' + mins + ' 分钟'
      };
    }
    if (diff <= 7 * 86400000) {
      var days = Math.floor(diff / 86400000);
      return { level: 'soon', rank: 1, text: '剩 ' + days + ' 天' };
    }
    var farDays = Math.ceil(diff / 86400000);
    return { level: 'upcoming', rank: 2, text: '剩 ' + farDays + ' 天' };
  }

  function buildCourseRoute(courseId, contentType) {
    if (!courseId) return '#/main/todo';
    var sub = TASK_TYPE_SUBMODULE[String(contentType || '')] || '6';
    return (
      '#/main/classDetail?courseid=' +
      encodeURIComponent(String(courseId)) +
      '&courserole=0&modulename=CourseContent&submodulename=' +
      sub
    );
  }

  // Extract raw todo entries from either Todo/getTodoList or CourseListenerApi/home
  function extractRawTodoEntries(payload) {
    if (!payload || typeof payload !== 'object') return [];
    if (Array.isArray(payload)) return payload;
    var d = payload.data !== undefined ? payload.data : payload;
    if (Array.isArray(d)) return d;
    if (!d || typeof d !== 'object') return [];
    if (Array.isArray(d.list)) return d.list;
    if (Array.isArray(d.todoList)) return d.todoList;
    if (Array.isArray(d.todo_list)) return d.todo_list;
    if (d.todo && Array.isArray(d.todo.list)) return d.todo.list;
    if (Array.isArray(d.tasks)) return d.tasks;
    return [];
  }

  function hasTodoListArray(payload) {
    if (!payload || typeof payload !== 'object') return false;
    if (Array.isArray(payload)) return true;
    var d = payload.data !== undefined ? payload.data : payload;
    if (Array.isArray(d)) return true;
    if (!d || typeof d !== 'object') return false;
    return Boolean(
      Array.isArray(d.list) ||
      Array.isArray(d.todoList) ||
      Array.isArray(d.todo_list) ||
      (d.todo && Array.isArray(d.todo.list)) ||
      Array.isArray(d.tasks)
    );
  }

  function analyzeTodoListResponse(payload, requestMeta) {
    var req = requestMeta || {};
    var entries = extractRawTodoEntries(payload);
    var hasArray = hasTodoListArray(payload);
    var isSuccess =
      hasArray &&
      !(payload && (payload.status === 0 || payload.status === '0'));

    var d = (payload && typeof payload === 'object' && !Array.isArray(payload))
      ? (payload.data || payload)
      : {};

    var isCompletedQuery = Boolean(
      req.is_finish === '1' ||
      req.isFinish === '1' ||
      req.finish === '1' ||
      req.completed === '1' ||
      req.is_finish === 'true' ||
      req.isFinish === 'true'
    );

    // Verified on kt.jmu.edu.cn: Futurev2/Todo/getTodoList uses `type` ("", "4", "6", "3") and `classid`
    var rawCt = String(req.contenttype || req.contentType || req.type || '').trim();
    var filterContentType =
      rawCt && rawCt !== '0' && rawCt !== '-1' && rawCt.toLowerCase() !== 'all' ? rawCt : '';

    var rawCid = String(req.courseid || req.courseId || req.classid || '').trim();
    var filterCourseId = rawCid && rawCid !== '0' ? rawCid : '';

    var page = Number(d.currentPage || d.page || d.pageNo || req.currentPage || req.page || req.pageNo || 1);
    if (isNaN(page) || page < 1) page = 1;

    var rawPageTotal =
      d.pageTotal != null ? d.pageTotal :
      (d.totalPage != null ? d.totalPage :
      (d.total_page != null ? d.total_page : null));
    var pageTotal = rawPageTotal != null && rawPageTotal !== '' ? Number(rawPageTotal) : null;

    var rawTotal =
      d.listTotal != null ? d.listTotal :
      (d.total != null ? d.total :
      (d.count != null ? d.count :
      (d.todo && d.todo.total != null ? d.todo.total : null)));
    var total = rawTotal != null && rawTotal !== '' ? Number(rawTotal) : null;

    var rawPageSize =
      d.pageSize != null ? d.pageSize :
      (d.limit != null ? d.limit :
      (req.pageSize != null ? req.pageSize :
      (req.limit != null ? req.limit : null)));
    var pageSize = rawPageSize != null && rawPageSize !== '' ? Number(rawPageSize) : null;

    var isFullSinglePage = false;
    if (isSuccess && page === 1) {
      if (pageTotal !== null && !isNaN(pageTotal)) {
        isFullSinglePage = pageTotal <= 1;
      } else if (total !== null && !isNaN(total)) {
        isFullSinglePage = entries.length >= total;
      } else if (pageSize !== null && !isNaN(pageSize) && pageSize > 0) {
        isFullSinglePage = entries.length < pageSize;
      } else if (entries.length === 0 && !req.fromHome) {
        isFullSinglePage = true;
      }
    }

    return {
      entries: entries,
      isSuccess: isSuccess,
      isCompletedQuery: isCompletedQuery,
      isFullSinglePage: isFullSinglePage,
      filterContentType: filterContentType,
      filterCourseId: filterCourseId
    };
  }

  function normalizeTodoItems(todoPayload, catalogMap, ignoredMap, nowMs) {
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var catalog = catalogMap || {};
    var ignored = ignoredMap || {};
    var rawList = Array.isArray(todoPayload) ? todoPayload : extractRawTodoEntries(todoPayload);

    // Build cross-record courseId -> courseName map so catalog items inherit real course names
    var courseNameById = Object.create(null);
    function rememberCourseName(cid, cname) {
      var idStr = cid != null ? String(cid).trim() : '';
      var nameStr = typeof cname === 'string' ? cname.trim() : '';
      if (idStr && nameStr && nameStr !== '课程活动') {
        courseNameById[idStr] = nameStr;
      }
    }
    for (var r0 = 0; r0 < rawList.length; r0++) {
      var row0 = rawList[r0];
      if (row0) rememberCourseName(row0.courseid != null ? row0.courseid : row0.courseId, row0.coursename || row0.courseName);
    }
    var catKeys0 = Object.keys(catalog);
    for (var c0 = 0; c0 < catKeys0.length; c0++) {
      var ce0 = catalog[catKeys0[c0]];
      if (ce0) rememberCourseName(ce0.courseId || ce0.courseid, ce0.courseName || ce0.coursename);
    }

    var byKey = Object.create(null);
    var items = [];

    function pushNormalized(raw, fromCatalogOnly) {
      var id = raw.id != null ? String(raw.id) : '';
      var contentId = raw.contentid != null ? String(raw.contentid) : (raw.contentId != null ? String(raw.contentId) : id);
      if (!contentId) return;

      var courseId = raw.courseid != null ? String(raw.courseid) : (raw.courseId != null ? String(raw.courseId) : '');
      var inferred = inferTypeFromNode(raw);
      var contentType = inferred.contentType;
      var typeName = inferred.typeName || '活动';
      var actionable = isActionableType(contentType, typeName);
      if (fromCatalogOnly && !actionable) return;

      var cached = catalog[contentId] || catalog[id] || null;
      var resolvedCourseId = courseId || (cached && cached.courseId) || '';
      var courseName =
        String(
          raw.coursename ||
          raw.courseName ||
          (cached && cached.courseName) ||
          (resolvedCourseId && courseNameById[resolvedCourseId]) ||
          ''
        ).trim() || '课程活动';

      var rawTitle = typeof raw.contenttitle === 'string'
        ? raw.contenttitle.trim()
        : (typeof raw.title === 'string' ? raw.title.trim() : '');
      var rawDesc =
        typeof raw.contentdescription === 'string'
          ? raw.contentdescription.trim()
          : (typeof raw.contentdescrption === 'string' ? raw.contentdescrption.trim() : '');

      var title = rawTitle;
      var titleRepaired = false;
      var titleMissing = false;

      if (!title && cached && cached.title) {
        title = cached.title;
        titleRepaired = true;
      } else if (!title && rawDesc) {
        title = rawDesc.split(/\r?\n/)[0].slice(0, 60);
      } else if (!title) {
        title = courseName + ' · 未命名' + typeName;
        titleMissing = true;
      }

      var publishMs = parseTimestampMs(raw.publish_time || raw.starttime || (cached && cached.starttimeMs));
      var deadlineMs = parseTimestampMs(raw.endtime !== undefined ? raw.endtime : raw.endtimeMs);
      if (!deadlineMs && cached && cached.endtimeMs) {
        deadlineMs = cached.endtimeMs;
      }

      var completed = detectCompletedFlag(raw) || Boolean(cached && (cached.completed || cached.completionState === 'completed'));
      var urgency = classifyUrgency(deadlineMs, now);
      var isIgnored = Boolean(ignored[contentId]);

      var normalized = {
        id: id || contentId,
        contentId: contentId,
        ignoreKey: contentId,
        courseId: resolvedCourseId,
        courseName: courseName,
        contentType: contentType,
        typeName: typeName,
        title: title,
        titleRepaired: titleRepaired,
        titleMissing: titleMissing,
        description: rawDesc,
        publishMs: publishMs,
        publishText: formatShortDeadline(publishMs),
        deadlineMs: deadlineMs,
        deadlineShort: formatShortDeadline(deadlineMs),
        deadlineText: deadlineMs ? formatDateTime(deadlineMs) : '不限时',
        urgencyLevel: urgency.level,
        urgencyRank: urgency.rank,
        countdownText: urgency.text,
        isActionable: actionable,
        completed: completed,
        isIgnored: isIgnored,
        routeHash: buildCourseRoute(resolvedCourseId, contentType)
      };

      var prev = byKey[contentId];
      if (!prev) {
        byKey[contentId] = normalized;
        items.push(normalized);
      } else {
        // Merge richer fields into existing record
        if (prev.titleMissing && !normalized.titleMissing) {
          prev.title = normalized.title;
          prev.titleMissing = false;
          prev.titleRepaired = normalized.titleRepaired;
        }
        if ((prev.courseName === '课程活动' || !prev.courseName) && normalized.courseName && normalized.courseName !== '课程活动') {
          prev.courseName = normalized.courseName;
        }
        if (!prev.deadlineMs && normalized.deadlineMs) {
          prev.deadlineMs = normalized.deadlineMs;
          prev.deadlineShort = normalized.deadlineShort;
          prev.deadlineText = normalized.deadlineText;
          prev.urgencyLevel = normalized.urgencyLevel;
          prev.urgencyRank = normalized.urgencyRank;
          prev.countdownText = normalized.countdownText;
        }
        if (normalized.completed) prev.completed = true;
      }
    }

    for (var i = 0; i < rawList.length; i++) {
      pushNormalized(rawList[i] || {}, false);
    }

    // Also surface actionable items explicitly confirmed as uncompleted while browsing course tabs
    // (Skip entries with unknown/legacy completionState so already-submitted items are never falsely promoted)
    var catKeys = Object.keys(catalog);
    for (var c = 0; c < catKeys.length; c++) {
      var entry = catalog[catKeys[c]];
      if (
        entry &&
        !entry.completed &&
        entry.completionState === 'pending' &&
        isActionableType(entry.contentType, entry.typeName)
      ) {
        pushNormalized(entry, true);
      }
    }

    items.sort(function (a, b) {
      if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank;
      if (a.deadlineMs && b.deadlineMs) return a.deadlineMs - b.deadlineMs;
      return (b.publishMs || 0) - (a.publishMs || 0);
    });

    return items;
  }

  function buildDdlBuckets(items) {
    var actionable = (items || []).filter(function (it) {
      return it && it.isActionable && !it.completed && !it.isIgnored;
    });
    var withDeadline = actionable.filter(function (it) {
      return it.deadlineMs && it.urgencyLevel !== 'overdue';
    });
    var noDeadline = actionable.filter(function (it) {
      return !it.deadlineMs;
    });
    var urgent48h = withDeadline.filter(function (it) {
      return it.urgencyLevel === 'urgent';
    });
    var ignoredList = (items || []).filter(function (it) {
      return it && it.isActionable && it.isIgnored;
    });

    return {
      withDeadline: withDeadline,
      noDeadline: noDeadline,
      urgent48hCount: urgent48h.length,
      ignoredCount: ignoredList.length,
      ignoredList: ignoredList
    };
  }

  // ==================== RFC 5545 .ics Calendar Generator ====================
  function icsEscape(str) {
    return String(str == null ? '' : str)
      .replace(/\\/g, '\\\\')
      .replace(/\r\n?|\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function formatIcsUtc(ms) {
    var d = new Date(ms);
    return (
      d.getUTCFullYear() +
      String(d.getUTCMonth() + 1).padStart(2, '0') +
      String(d.getUTCDate()).padStart(2, '0') + 'T' +
      String(d.getUTCHours()).padStart(2, '0') +
      String(d.getUTCMinutes()).padStart(2, '0') +
      String(d.getUTCSeconds()).padStart(2, '0') + 'Z'
    );
  }

  function generateIcsCalendar(items, nowMs) {
    var stamp = formatIcsUtc(typeof nowMs === 'number' ? nowMs : Date.now());
    var eligible = (items || []).filter(function (it) {
      return it && it.deadlineMs && !it.isIgnored && !it.completed && it.urgencyLevel !== 'overdue';
    });

    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SlideSaver//DDL Reminder//ZH',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:智慧教学平台 DDL 提醒'
    ];

    for (var i = 0; i < eligible.length; i++) {
      var it = eligible[i];
      var endMs = it.deadlineMs;
      var startMs = endMs - 30 * 60000;
      var summary = '[' + it.typeName + '] ' + it.courseName + ' - ' + it.title;
      var desc = '课程：' + it.courseName + '\n类型：' + it.typeName + '\n截止时间：' + it.deadlineText;
      if (it.description) {
        desc += '\n说明：' + it.description;
      }

      lines.push('BEGIN:VEVENT');
      lines.push('UID:slidesaver-' + icsEscape(it.contentId || it.id) + '@kt.jmu.edu.cn');
      lines.push('DTSTAMP:' + stamp);
      lines.push('DTSTART:' + formatIcsUtc(startMs));
      lines.push('DTEND:' + formatIcsUtc(endMs));
      lines.push('SUMMARY:' + icsEscape(summary));
      lines.push('DESCRIPTION:' + icsEscape(desc));
      lines.push('BEGIN:VALARM');
      lines.push('TRIGGER:-PT24H');
      lines.push('ACTION:DISPLAY');
      lines.push('DESCRIPTION:' + icsEscape('明天截止：' + summary));
      lines.push('END:VALARM');
      lines.push('BEGIN:VALARM');
      lines.push('TRIGGER:-PT2H');
      lines.push('ACTION:DISPLAY');
      lines.push('DESCRIPTION:' + icsEscape('2小时后截止：' + summary));
      lines.push('END:VALARM');
      lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  function generateTodoMarkdown(items) {
    var list = (items || []).filter(function (it) { return it && !it.isIgnored && !it.completed; });
    var lines = ['# 智慧教学平台待办 DDL 清单', ''];
    lines.push('> 导出时间：' + formatDateTime(Date.now()) + ' ｜ 共 ' + list.length + ' 项');
    lines.push('');

    var groups = [
      { level: 'urgent', title: '🔴 48 小时内截止（特急）' },
      { level: 'soon', title: '🟠 7 天内截止（近期）' },
      { level: 'upcoming', title: '🔵 已设截止时间（远期）' },
      { level: 'no_deadline', title: '⚪ 不限时' }
    ];

    for (var g = 0; g < groups.length; g++) {
      var groupItems = list.filter(function (it) { return it.urgencyLevel === groups[g].level; });
      if (!groupItems.length) continue;
      lines.push('## ' + groups[g].title + '（' + groupItems.length + ' 项）');
      lines.push('');
      for (var i = 0; i < groupItems.length; i++) {
        var it = groupItems[i];
        lines.push(
          '- [ ] **[' + it.typeName + '] ' + it.courseName + '** — ' + it.title +
          '（' + it.countdownText + (it.deadlineMs ? '，截止 ' + it.deadlineShort : '') + '）'
        );
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  var api = {
    parseTimestampMs: parseTimestampMs,
    detectCompletionState: detectCompletionState,
    detectCompletedFlag: detectCompletedFlag,
    extractCourseNames: extractCourseNames,
    extractEnrolledCourses: extractEnrolledCourses,
    extractCourseCatalog: extractCourseCatalog,
    extractRawTodoEntries: extractRawTodoEntries,
    analyzeTodoListResponse: analyzeTodoListResponse,
    normalizeTodoItems: normalizeTodoItems,
    buildDdlBuckets: buildDdlBuckets,
    generateIcsCalendar: generateIcsCalendar,
    generateTodoMarkdown: generateTodoMarkdown
  };

  root.SlideSaverTodo = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
