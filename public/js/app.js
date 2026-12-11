/* 百题斩 · 前端逻辑 */
(function () {
  'use strict';

  /* ---------------- 小工具 ---------------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const addDays = (d, n) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  };
  const todayYmd = () => ymd(new Date());
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

  const INTERVALS = [1, 2, 4, 7, 15, 30];

  /* ---------------- 状态 ---------------- */
  const STORAGE_KEY = 'btz.state.v1';
  const TOKEN_KEY = 'btz.token.v1';

  const DEFAULT_STATE = {
    version: 1,
    questions: [],
    activity: {},
    settings: { theme: 'indigo', mode: 'light', hintDismissedAt: 0 },
    user: null,
  };

  function blankState() {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return blankState();
      const s = JSON.parse(raw);
      const base = blankState();
      return {
        ...base,
        ...s,
        settings: { ...base.settings, ...(s.settings || {}) },
        activity: s.activity || {},
        questions: Array.isArray(s.questions) ? s.questions : [],
      };
    } catch (e) {
      return blankState();
    }
  }

  let state = loadState();
  let saveTimer = null;

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      /* 存储满了也不阻断使用 */
    }
    scheduleSync();
  }

  /* ---------------- 艾宾浩斯排期 ---------------- */
  function buildSchedule(baseDate) {
    return INTERVALS.map((days) => ({
      due: ymd(addDays(baseDate, days)),
      done: false,
    }));
  }

  function nextDue(q) {
    return q.schedule.find((s) => !s.done) || null;
  }

  function isDue(q, day) {
    return q.schedule.some((s) => !s.done && s.due <= day);
  }

  function isMastered(q) {
    return q.schedule.every((s) => s.done);
  }

  function dueQuestions(day) {
    return state.questions.filter((q) => isDue(q, day));
  }

  function bumpActivity(day, field, n) {
    const a = (state.activity[day] = state.activity[day] || { added: 0, reviewed: 0 });
    a[field] = (a[field] || 0) + n;
  }

  function dayVolume(day) {
    const a = state.activity[day];
    return a ? (a.added || 0) * 1 + (a.reviewed || 0) * 1 : 0;
  }

  function levelOf(day) {
    const v = dayVolume(day);
    if (v <= 0) return 0;
    if (v <= 2) return 1;
    if (v <= 5) return 2;
    if (v <= 9) return 3;
    return 4;
  }

  function streak() {
    let n = 0;
    let cursor = new Date();
    if (dayVolume(ymd(cursor)) === 0) cursor = addDays(cursor, -1);
    while (dayVolume(ymd(cursor)) > 0 && n < 3660) {
      n += 1;
      cursor = addDays(cursor, -1);
    }
    return n;
  }

  /* ---------------- 渲染：今日复习 ---------------- */
  function renderReviewCard() {
    const day = todayYmd();
    const due = dueQuestions(day).sort((a, b) => (nextDue(a)?.due || '').localeCompare(nextDue(b)?.due || ''));

    $('#reviewCount').textContent = due.length;
    $('#reviewDate').textContent = `今日复习 · ${new Date().getMonth() + 1}月${new Date().getDate()}日 周${WEEK[new Date().getDay()]}`;

    const counts = {};
    due.forEach((q) => (counts[q.type] = (counts[q.type] || 0) + 1));
    const typesEl = $('#reviewTypes');
    typesEl.innerHTML = '';
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .forEach(([t, c]) => {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.innerHTML = `${t}<b>×${c}</b>`;
        typesEl.appendChild(chip);
      });

    const preview = $('#reviewPreview');
    preview.innerHTML = '';
    due.slice(0, 3).forEach((q, i) => {
      const li = document.createElement('li');
      li.className = 'review-item';
      li.style.animationDelay = `${i * 60}ms`;
      li.innerHTML = `<span class="review-item__idx">${i + 1}</span>
        <span class="review-item__text"></span>
        <span class="review-item__type">${q.type}</span>`;
      li.querySelector('.review-item__text').textContent = q.text.replace(/\s+/g, ' ');
      preview.appendChild(li);
    });

    const act = state.activity[day] || { reviewed: 0 };
    const total = due.length + (act.reviewed || 0);
    const done = act.reviewed || 0;
    const pct = total ? Math.round((done / total) * 100) : 0;
    $('#reviewMeter').style.width = pct + '%';
    $('#reviewFootText').textContent = total
      ? `今日已完成 ${done} / ${total} 道`
      : '今天没有待复习的题目，去拍几张新题吧';

    $('#startReviewBtn').style.visibility = due.length ? 'visible' : 'hidden';
  }

  function renderStats() {
    const day = todayYmd();
    const mastered = state.questions.filter(isMastered).length;
    $('#statStreak').textContent = streak();
    $('#statTotal').textContent = state.questions.length;
    $('#statMastered').textContent = mastered;
    $('#statToday').textContent = (state.activity[day] || {}).reviewed || 0;
  }

  /* ---------------- 渲染：日历 ---------------- */
  let calCursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let selectedDay = todayYmd();

  function renderCalendar() {
    const label = $('#calLabel');
    label.textContent = `${calCursor.getFullYear()}年${calCursor.getMonth() + 1}月`;

    const grid = $('#calGrid');
    grid.innerHTML = '';

    const first = new Date(calCursor.getFullYear(), calCursor.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7; // 周一开头
    const start = addDays(first, -offset);
    const today = todayYmd();

    for (let i = 0; i < 42; i += 1) {
      const d = addDays(start, i);
      const key = ymd(d);
      const inMonth = d.getMonth() === calCursor.getMonth();
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cal-cell';
      if (!inMonth) cell.classList.add('is-other');
      if (key === today) cell.classList.add('is-today');
      if (key === selectedDay) cell.classList.add('is-selected');

      const vol = dayVolume(key);
      if (vol > 0) {
        const lv = levelOf(key);
        cell.style.background = `color-mix(in oklab, var(--md-sys-color-primary) ${lv * 9}%, transparent)`;
      }

      const plans = state.questions.filter((q) => q.schedule.some((s) => s.due === key && !s.done)).length;
      const done = state.questions.filter((q) => q.schedule.some((s) => s.due === key && s.done)).length;
      const added = (state.activity[key] || {}).added || 0;

      const dots = [];
      for (let k = 0; k < Math.min(3, done); k += 1) dots.push('<i class="is-done"></i>');
      for (let k = 0; k < Math.min(3 - dots.length, plans); k += 1) dots.push('<i class="is-plan"></i>');
      if (!dots.length && added > 0) dots.push('<i></i>');

      cell.innerHTML = `<span class="cal-cell__day">${d.getDate()}</span>
        <span class="cal-dots">${dots.join('')}</span>`;
      cell.dataset.day = key;
      cell.addEventListener('click', () => {
        selectedDay = key;
        renderCalendar();
        renderDayDetail(key);
      });
      grid.appendChild(cell);
    }
  }

  function renderDayDetail(key) {
    const box = $('#dayDetail');
    const d = parseYmd(key);
    const isFuture = key > todayYmd();
    $('#dayDetailTitle').textContent = `${d.getMonth() + 1}月${d.getDate()}日 · 周${WEEK[d.getDay()]}`;

    const rows = [];
    const act = state.activity[key] || { added: 0, reviewed: 0 };
    if (act.added) rows.push({ tag: '新增', text: `录入了 ${act.added} 道题`, state: '' });
    if (act.reviewed) rows.push({ tag: '复习', text: `完成了 ${act.reviewed} 次复习`, state: '' });

    state.questions.forEach((q) => {
      q.schedule.forEach((s, idx) => {
        if (s.due !== key) return;
        rows.push({
          tag: `第${idx + 1}轮`,
          text: q.text.replace(/\s+/g, ' ').slice(0, 40),
          state: s.done ? '已完成' : isFuture ? '待复习' : '待复习',
        });
      });
    });

    if (!rows.length) rows.push({ tag: '—', text: '这一天没有记录', state: '' });

    const body = $('#dayDetailBody');
    body.innerHTML = '';
    rows.slice(0, 12).forEach((r) => {
      const div = document.createElement('div');
      div.className = 'day-row';
      div.innerHTML = `<span class="day-row__tag"></span><span class="day-row__text"></span><span class="day-row__state"></span>`;
      div.querySelector('.day-row__tag').textContent = r.tag;
      div.querySelector('.day-row__text').textContent = r.text;
      div.querySelector('.day-row__state').textContent = r.state;
      body.appendChild(div);
    });

    box.hidden = false;
  }

  /* ---------------- 渲染：热力图 ---------------- */
  function heatWeeks() {
    const el = $('#heatmap');
    const width = (el && el.clientWidth) || Math.min(700, window.innerWidth - 56);
    const gap = 3;
    const target = 12;
    return Math.max(14, Math.min(60, Math.round((width + gap) / (target + gap))));
  }

  function renderHeatmap() {
    const el = $('#heatmap');
    if (!el) return;
    el.innerHTML = '';
    const weeks = heatWeeks();
    const today = new Date();
    const mondayOffset = (today.getDay() + 6) % 7;
    const thisMonday = addDays(today, -mondayOffset);
    const start = addDays(thisMonday, -7 * (weeks - 1));

    for (let i = 0; i < weeks * 7; i += 1) {
      const d = addDays(start, i);
      const key = ymd(d);
      const cell = document.createElement('span');
      const lv = levelOf(key);
      cell.className = `hcell h${lv}`;
      if (key > todayYmd()) cell.classList.add('hcell--future');
      cell.title = `${key} · 学习 ${dayVolume(key)} 次`;
      el.appendChild(cell);
    }
  }

  /* 接下来两周的复习安排（桌面端右侧填充） */
  function renderPlanMini() {
    const box = $('#planMini');
    if (!box) return;
    const rows = [];
    const today = new Date();
    let max = 1;
    for (let i = 0; i < 14; i += 1) {
      const d = addDays(today, i);
      const key = ymd(d);
      const n = state.questions.filter((q) => q.schedule.some((s) => s.due === key && !s.done)).length;
      if (n > 0) {
        rows.push({ key, n, label: `${d.getMonth() + 1}/${d.getDate()} 周${WEEK[d.getDay()]}` });
        max = Math.max(max, n);
      }
    }
    if (!rows.length) {
      box.innerHTML = '<div class="plan-mini__title">接下来两周</div><div class="plan-empty">暂无复习安排，先去拍几张新题吧</div>';
      return;
    }
    box.innerHTML = '<div class="plan-mini__title">接下来两周</div>' + rows
      .slice(0, 6)
      .map(
        (r) =>
          `<div class="plan-row"><span class="plan-row__d">${r.label}</span><span class="plan-row__bar"><i style="width:${
            Math.round((r.n / max) * 100) + '%'
          }"></i></span><span class="plan-row__n">${r.n} 道</span></div>`
      )
      .join('');
  }

  function renderAll() {
    renderReviewCard();
    renderStats();
    renderCalendar();
    renderHeatmap();
    renderPlanMini();
    updateAuthUI();
  }

  /* ---------------- 主题 ---------------- */
  function applyTheme() {
    const s = state.settings;
    window.BTZColor.apply(s.theme || 'indigo', s.mode === 'dark');
    $$('.mode-switch__btn').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === s.mode));
    renderThemeGrid();
  }

  function renderThemeGrid() {
    const grid = $('#themeGrid');
    if (!grid || grid.dataset.built) {
      if (grid) $$('.theme-dot', grid).forEach((d) => d.classList.toggle('is-active', d.dataset.id === state.settings.theme));
      return;
    }
    grid.dataset.built = '1';
    window.BTZColor.THEMES.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-dot';
      btn.dataset.id = t.id;
      const sw = window.BTZColor.palette(t.hue, t.chroma, state.settings.mode === 'dark');
      btn.innerHTML = `<span class="theme-dot__swatch" style="--sw:${sw.primary}"></span><span>${t.name}</span>`;
      btn.addEventListener('click', () => {
        state.settings.theme = t.id;
        save();
        applyTheme();
        toast(`已切换到「${t.name}」主题`);
      });
      grid.appendChild(btn);
    });
    renderThemeGrid();
  }

  /* ---------------- 面板 ---------------- */
  let scrimEl;
  function openSheet(id) {
    scrimEl = $('#scrim');
    scrimEl.hidden = false;
    $('#scrim').onclick = closeSheets;
    $$('.sheet').forEach((s) => (s.hidden = true));
    const el = document.getElementById(id);
    if (el) el.hidden = false;
  }

  function closeSheets() {
    $('#scrim').hidden = true;
    $$('.sheet').forEach((s) => (s.hidden = true));
  }

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (el.hidden = true), 2400);
  }

  /* ---------------- 拍照 + OCR ---------------- */
  const fileInput = $('#fileInput');
  let lastScan = { questions: [], blocks: [], image: null, natural: [0, 0] };

  function compressImage(file, maxDim, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('图片读取失败'));
      };
      img.src = url;
    });
  }

  async function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      toast('请选择图片文件');
      return;
    }
    try {
      const dataUrl = await compressImage(file, 1600, 0.86);
      await runScan(dataUrl);
    } catch (e) {
      toast(e.message || '图片处理失败');
    }
  }

  async function runScan(dataUrl) {
    $('#captureCard').hidden = true;
    $('#resultPanel').hidden = true;
    const panel = $('#scanPanel');
    panel.hidden = false;

    const img = $('#scanImage');
    img.src = dataUrl;
    $('#scanBoxes').innerHTML = '';
    const steps = $$('.scan-step');
    steps.forEach((s) => s.classList.remove('is-active', 'is-done'));

    const setStep = (i, cls) => {
      steps.forEach((s, idx) => {
        s.classList.toggle('is-active', idx === i && cls === 'active');
        s.classList.toggle('is-done', idx < i || (idx === i && cls === 'done'));
      });
    };

    setStep(0, 'active');
    await wait(420);
    setStep(1, 'active');
    setStep(0, 'done');

    const started = Date.now();
    let res;
    try {
      const resp = await fetch('/api/ocr', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ image: dataUrl }),
      });
      res = await resp.json();
    } catch (e) {
      panel.hidden = true;
      $('#captureCard').hidden = false;
      toast('网络异常，识别失败');
      return;
    }

    if (!res.ok) {
      panel.hidden = true;
      $('#captureCard').hidden = false;
      toast(res.error || '识别失败，请重试');
      return;
    }

    const elapsed = Date.now() - started;
    if (elapsed < 900) await wait(900 - elapsed);

    setStep(2, 'active');
    setStep(1, 'done');
    await wait(420);
    setStep(3, 'active');
    setStep(2, 'done');
    await wait(420);
    setStep(3, 'done');

    // 在图片上画出分区
    const boxes = $('#scanBoxes');
    const nw = img.naturalWidth || 1000;
    const nh = img.naturalHeight || 1000;
    lastScan = { questions: res.questions || [], blocks: res.blocks || [], image: dataUrl, natural: [nw, nh] };

    (res.blocks || []).forEach((b) => {
      const div = document.createElement('div');
      div.className = 'scan-box';
      const [x1, y1, x2, y2] = b.box;
      div.style.left = (x1 / nw) * 100 + '%';
      div.style.top = (y1 / nh) * 100 + '%';
      div.style.width = ((x2 - x1) / nw) * 100 + '%';
      div.style.height = ((y2 - y1) / nh) * 100 + '%';
      boxes.appendChild(div);
    });

    await wait(700);
    panel.hidden = true;
    renderResult();
  }

  function renderResult() {
    const panel = $('#resultPanel');
    const list = $('#qList');
    const qs = lastScan.questions;

    $('#resultTitle').textContent = `识别到 ${qs.length} 道题`;
    $('#resultSub').textContent = qs.length ? '勾选要加入计划的题目，系统会按遗忘曲线排期' : '没有识别出题目，可以换一张更清晰的照片';

    list.innerHTML = '';
    const base = new Date();
    qs.forEach((q, i) => {
      const li = document.createElement('li');
      li.className = 'q-item is-on';
      li.dataset.i = i;
      const due = buildSchedule(base).slice(0, 4).map((s) => s.due.slice(5).replace('-', '/')).join(' · ');
      li.innerHTML = `<span class="q-item__box"></span>
        <div class="q-item__body">
          <div class="q-item__text"></div>
          <div class="q-item__meta">
            <span class="chip chip--tertiary">${q.type}</span>
            <span class="chip chip--outline">${q.subject}</span>
            <span class="q-item__due">复习日 ${due} …</span>
          </div>
        </div>`;
      li.querySelector('.q-item__text').textContent = q.text;
      li.addEventListener('click', () => {
        li.classList.toggle('is-on');
        li.classList.toggle('is-off', !li.classList.contains('is-on'));
        syncCheckAll();
      });
      list.appendChild(li);
    });

    panel.hidden = false;
    syncCheckAll();
  }

  function syncCheckAll() {
    const items = $$('.q-item');
    const all = items.length && items.every((i) => i.classList.contains('is-on'));
    $('#checkAll').checked = all;
  }

  function confirmQuestions() {
    const items = $$('.q-item').filter((i) => i.classList.contains('is-on'));
    if (!items.length) {
      toast('至少选择一道题');
      return;
    }
    const base = new Date();
    const day = todayYmd();
    items.forEach((li) => {
      const q = lastScan.questions[Number(li.dataset.i)];
      if (!q) return;
      state.questions.push({
        id: uid(),
        text: q.text,
        type: q.type,
        subject: q.subject,
        number: q.number || '',
        box: q.box || null,
        createdAt: Date.now(),
        baseDate: day,
        schedule: buildSchedule(base),
        source: 'ocr',
      });
    });
    bumpActivity(day, 'added', items.length);
    save();
    renderAll();

    $('#resultPanel').hidden = true;
    $('#captureCard').hidden = false;
    toast(`已加入 ${items.length} 道题，复习计划排好了`);
  }

  /* ---------------- 示例 ---------------- */
  function buildSampleImage() {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 620;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111111';
    ctx.font = '700 34px "Noto Sans SC", sans-serif';
    ctx.fillText('一、选择题', 60, 78);
    ctx.font = '400 27px "Noto Sans SC", sans-serif';
    const lines = [
      '1. 已知函数 f(x)=x²-2x+3，求 f(2) 的值。',
      '2. 若等差数列 {aₙ} 满足 a₁=2，公差 d=3，求 a₁₀。',
      '3. 求不等式 2x-5>0 的解集。',
    ];
    lines.forEach((t, i) => ctx.fillText(t, 60, 170 + i * 76));
    ctx.font = '700 34px "Noto Sans SC", sans-serif';
    ctx.fillText('二、填空题', 60, 470);
    ctx.font = '400 27px "Noto Sans SC", sans-serif';
    ctx.fillText('4. 抛物线 y²=4x 的焦点坐标是______。', 60, 545);
    return canvas.toDataURL('image/jpeg', 0.92);
  }

  /* ---------------- 复习流程 ---------------- */
  let session = { queue: [], index: 0, done: 0 };

  function startReview() {
    const due = dueQuestions(todayYmd());
    if (!due.length) {
      toast('今天没有要复习的题目');
      return;
    }
    session = { queue: due.slice(), index: 0, done: 0 };
    $('#reviewDone').hidden = true;
    $('#reviewOverlay').hidden = false;
    document.body.style.overflow = 'hidden';
    renderReviewStage();
  }

  function renderReviewStage() {
    const q = session.queue[session.index];
    const total = session.queue.length;
    $('#reviewProgressText').textContent = `${Math.min(session.index + 1, total)} / ${total}`;
    $('#reviewProgressMeter').style.width = `${(session.index / total) * 100}%`;
    if (!q) return finishReview();

    const card = $('#reviewCardBig');
    card.style.animation = 'none';
    void card.offsetWidth;
    card.style.animation = '';

    $('#reviewQType').textContent = q.type + (q.subject && q.subject !== '通用' ? ' · ' + q.subject : '');
    $('#reviewQText').textContent = q.text;
    const stageIdx = q.schedule.findIndex((s) => !s.done);
    $('#reviewQMeta').textContent = `第 ${stageIdx + 1} / ${q.schedule.length} 轮 · 下次间隔 ${INTERVALS[Math.min(stageIdx, INTERVALS.length - 1)]} 天`;
  }

  function answer(remembered) {
    const q = session.queue[session.index];
    if (!q) return finishReview();
    const day = todayYmd();

    if (remembered) {
      const s = q.schedule.find((x) => !x.done);
      if (s) s.done = true;
      bumpActivity(day, 'reviewed', 1);
      session.done += 1;
    } else {
      // 没记住：从今天重新开始一轮完整计划
      q.schedule = buildSchedule(new Date());
      bumpActivity(day, 'reviewed', 1);
      session.done += 1;
      if (!q._requeued) {
        q._requeued = true;
        session.queue.push(q);
      }
    }

    save();
    session.index += 1;
    renderReviewStage();
    renderReviewCard();
    renderStats();
    renderCalendar();
    renderHeatmap();
    renderPlanMini();
  }

  function finishReview() {
    $('#reviewProgressMeter').style.width = '100%';
    $('#reviewProgressText').textContent = `${session.queue.length} / ${session.queue.length}`;
    $('#reviewDone').hidden = false;
    $('.review-stage').hidden = true;
    $('#reviewDoneText').textContent = `完成 ${session.done} 次回忆，明天记得回来。`;
    renderAll();
  }

  function exitReview() {
    $('#reviewOverlay').hidden = true;
    $('.review-stage').hidden = false;
    $('#reviewDone').hidden = true;
    document.body.style.overflow = '';
    renderAll();
  }

  /* ---------------- 账号 ---------------- */
  let authMode = 'login';
  let syncTimer = null;

  function token() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function updateAuthUI() {
    const btn = $('#authBtn');
    const label = $('.auth-btn__label', btn);
    const hint = $('#authHint');
    const logged = Boolean(state.user);
    if (label) label.textContent = logged ? state.user.name : '登录 / 注册';
    btn.classList.toggle('btn--tonal', !logged);
    btn.classList.toggle('btn--filled', logged);

    const dismissed = Number(state.settings.hintDismissedAt || 0);
    const expired = Date.now() - dismissed > 7 * 86400000;
    hint.hidden = logged || !expired;
  }

  function scheduleSync() {
    if (!state.user || !token()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(pushState, 900);
  }

  async function pushState() {
    if (!state.user) return;
    try {
      await fetch('/api/sync', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify({
          questions: state.questions,
          activity: state.activity,
          settings: state.settings,
          updatedAt: Date.now(),
        }),
      });
    } catch (e) {
      /* 离线时静默，下次保存会重试 */
    }
  }

  function mergeRemote(remote) {
    if (!remote) return false;
    let changed = false;
    const byId = new Map(state.questions.map((q) => [q.id, q]));
    (remote.questions || []).forEach((q) => {
      if (!q || !q.id) return;
      const local = byId.get(q.id);
      if (!local) {
        state.questions.push(q);
        changed = true;
      } else if ((q.schedule || []).filter((s) => s.done).length > (local.schedule || []).filter((s) => s.done).length) {
        local.schedule = q.schedule;
        changed = true;
      }
    });
    Object.entries(remote.activity || {}).forEach(([day, a]) => {
      const cur = state.activity[day] || { added: 0, reviewed: 0 };
      const merged = {
        added: Math.max(cur.added || 0, a.added || 0),
        reviewed: Math.max(cur.reviewed || 0, a.reviewed || 0),
      };
      if (merged.added !== cur.added || merged.reviewed !== cur.reviewed) {
        state.activity[day] = merged;
        changed = true;
      }
    });
    return changed;
  }

  async function afterAuth(user) {
    state.user = { name: user.name, uid: user.uid };
    save();
    updateAuthUI();
    closeSheets();
    toast(`欢迎，${user.name}`);

    try {
      const resp = await fetch('/api/sync', { headers: { authorization: 'Bearer ' + token() } });
      const data = await resp.json();
      if (data.ok && mergeRemote(data.data)) {
        save();
        renderAll();
      } else {
        pushState();
      }
    } catch (e) {
      /* 云端不可达时保持本地 */
    }
    renderAll();
  }

  async function submitAuth(e) {
    e.preventDefault();
    const name = $('#authName').value.trim();
    const password = $('#authPassword').value;
    const msg = $('#authMsg');
    msg.className = 'auth-form__msg';
    msg.textContent = '';
    if (!name || !password) {
      msg.classList.add('is-error');
      msg.textContent = '请输入用户名和密码';
      return;
    }
    const btn = $('#authSubmit');
    btn.disabled = true;
    btn.textContent = '请稍候…';
    try {
      const resp = await fetch('/api/auth/' + authMode, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, password }),
      });
      const data = await resp.json();
      if (!data.ok) {
        msg.classList.add('is-error');
        msg.textContent = data.error || '操作失败';
        return;
      }
      localStorage.setItem(TOKEN_KEY, data.token);
      await afterAuth(data.user);
    } catch (err) {
      msg.classList.add('is-error');
      msg.textContent = '网络异常，请稍后再试';
    } finally {
      btn.disabled = false;
      btn.textContent = authMode === 'login' ? '登录' : '注册';
    }
  }

  function switchAuthMode(mode) {
    authMode = mode;
    $$('.tabs__btn').forEach((b) => b.classList.toggle('is-active', b.dataset.auth === mode));
    $('#authTitle').textContent = mode === 'login' ? '登录百题斩' : '创建账号';
    $('#authSubmit').textContent = mode === 'login' ? '登录' : '注册并登录';
    $('#authPassword').setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
    $('#authTip').textContent =
      mode === 'login' ? '登录后，本机的题目会合并到云端账号。' : '注册即代表同意把学习数据保存到云端。';
    $('#authMsg').textContent = '';
  }

  async function bootstrapAuth() {
    if (!token()) return;
    try {
      const resp = await fetch('/api/auth/me', { headers: { authorization: 'Bearer ' + token() } });
      const data = await resp.json();
      if (!data.ok) {
        localStorage.removeItem(TOKEN_KEY);
        return;
      }
      state.user = data.user;
      const sync = await fetch('/api/sync', { headers: { authorization: 'Bearer ' + token() } });
      const sdata = await sync.json();
      if (sdata.ok && mergeRemote(sdata.data)) save();
      renderAll();
    } catch (e) {
      /* 离线 */
    }
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    $('#themeBtn').addEventListener('click', () => openSheet('themeSheet'));
    $$('.mode-switch__btn').forEach((b) =>
      b.addEventListener('click', () => {
        state.settings.mode = b.dataset.mode;
        save();
        applyTheme();
      })
    );

    $('#authBtn').addEventListener('click', () => {
      if (state.user) {
        const go = confirm(`当前登录：${state.user.name}\n确定要退出登录吗？（本机数据会保留）`);
        if (go) {
          state.user = null;
          localStorage.removeItem(TOKEN_KEY);
          save();
          updateAuthUI();
          toast('已退出登录');
        }
        return;
      }
      openSheet('authSheet');
      switchAuthMode(authMode);
    });

    $('#authHintClose').addEventListener('click', (e) => {
      e.stopPropagation();
      state.settings.hintDismissedAt = Date.now();
      save();
      updateAuthUI();
    });

    $('#authTabs').addEventListener('click', (e) => {
      const b = e.target.closest('.tabs__btn');
      if (b) switchAuthMode(b.dataset.auth);
    });

    $('#authForm').addEventListener('submit', submitAuth);

    $$('[data-close]').forEach((b) => b.addEventListener('click', closeSheets));

    $('#captureBtn').addEventListener('click', () => fileInput.click());
    $('#demoBtn').addEventListener('click', async () => {
      try {
        await runScan(buildSampleImage());
      } catch (e) {
        toast('示例生成失败');
      }
    });
    fileInput.addEventListener('change', () => {
      handleFile(fileInput.files[0]);
      fileInput.value = '';
    });

    $('#resultClose').addEventListener('click', () => {
      $('#resultPanel').hidden = true;
      $('#captureCard').hidden = false;
    });
    $('#checkAll').addEventListener('change', (e) => {
      $$('.q-item').forEach((li) => {
        li.classList.toggle('is-on', e.target.checked);
        li.classList.toggle('is-off', !e.target.checked);
      });
    });
    $('#confirmBtn').addEventListener('click', confirmQuestions);

    $('#calPrev').addEventListener('click', () => {
      calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() - 1, 1);
      renderCalendar();
    });
    $('#calNext').addEventListener('click', () => {
      calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 1);
      renderCalendar();
    });
    $('#dayDetailClose').addEventListener('click', () => {
      $('#dayDetail').hidden = true;
    });

    $('#startReviewBtn').addEventListener('click', startReview);
    $('#reviewGood').addEventListener('click', () => answer(true));
    $('#reviewBad').addEventListener('click', () => answer(false));
    $('#reviewExit').addEventListener('click', exitReview);
    $('#reviewDoneBtn').addEventListener('click', exitReview);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#reviewOverlay').hidden) exitReview();
        else closeSheets();
      }
      if (!$('#reviewOverlay').hidden) {
        if (e.key === 'ArrowRight' || e.key === ' ') answer(true);
        if (e.key === 'ArrowLeft') answer(false);
      }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(renderHeatmap, 220);
    });
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    applyTheme();
    renderAll();
    bind();
    bootstrapAuth();

    setTimeout(() => {
      if (!state.user && $('#authHint').hidden) updateAuthUI();
    }, 1400);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
