/* Stride app. Vanilla JS, renders HTML strings using the designer's components (window.UI) and classes. */
(function () {
  'use strict';
  const { UI, API, F } = window;
  const I = (n, o) => UI.icon(n, o);
  const esc = UI.esc;
  const $ = (s) => document.querySelector(s);
  const TABS = ['today', 'plan', 'insights', 'coach'];
  const TYPE_ATTR = { easy: 'easy', tempo: 'tempo', long: 'long', recovery: 'recovery', race: 'intervals', rest: 'rest' };

  let S = null; // server state
  let tab = 'today';
  let chatBusy = false;
  let L = null; // log-flow state
  let openPhases = null; // Set of phase names expanded in the plan; defaults to the current phase

  /* ------------------------------------------------------------------ helpers */
  const allSessions = () => S.plan.weeks.flatMap((w) => w.sessions.map((s) => Object.assign({}, s, { week: w.n, phase: w.phase })));
  const findSession = (id) => allSessions().find((s) => s.id === id);
  const todayStr = () => S.summary.today;
  const weekOf = (date) => S.plan.weeks.find((w) => w.start <= date && date <= F.addDays(w.start, 6));
  const currentWeek = () => S.plan.weeks.find((w) => w.n === S.summary.current_week) || null;
  const runFor = (sid) => S.runs.find((r) => r.session_id === sid);
  const lastRun = () => S.runs[S.runs.length - 1] || null;

  function toast(msg, kind) {
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'error' ? ' toast--error' : kind === 'warn' ? ' toast--warn' : '');
    el.setAttribute('role', 'status');
    el.innerHTML = '<span class="toast__icon">' + I(kind === 'error' || kind === 'warn' ? 'alert' : 'check', { size: 18 }) + '</span>' + esc(msg);
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function open(id) { $(id).classList.add('is-open'); }
  function close(id) { $(id).classList.remove('is-open'); }

  function hdr(eyebrow, title, extra) {
    const streak = S.summary.streak.current;
    return '<header class="hdr"><div class="hdr__text"><div class="hdr__eyebrow">' + esc(eyebrow) + '</div><h1 class="hdr__title">' + title + '</h1></div>' +
      '<div class="hdr__actions">' +
      (extra === 'nostreak' ? '' : '<button class="streak-pill' + (streak === 0 ? ' is-zero' : '') + '" data-act="streak" aria-label="' + streak + ' run streak">' + UI.flame(20) + streak + '</button>') +
      '<button class="icon-btn" data-act="settings" aria-label="Settings">' + I('menu') + '</button></div></header>';
  }

  const hrText = (s) => {
    if (s.type === 'race' || !s.hr_hi) return null;
    if (s.type === 'tempo' && s.hr_lo) return { z: 'Z4', r: s.hr_lo + '–' + s.hr_hi };
    return { z: 'Z2', r: '≤' + s.hr_hi };
  };

  const WHY = {
    easy: (s) => 'Easy miles build the aerobic engine. Keep heart rate under ' + (s.hr_hi || S.profile.hr.easy_cap) + ' bpm, and slow down or walk if it creeps up.',
    recovery: () => 'This one is for recovery, not fitness. If your legs feel heavy, shorten it.',
    tempo: () => 'Comfortably-hard running raises the pace you can hold for longer. Stay controlled, not all-out.',
    long: () => 'The long run is the backbone of marathon training. Slow, steady, and practise fuelling.',
    race: (s) => (s.km > 30 ? 'Race day. Start controlled, fuel early.' : 'A test effort so the plan can recalibrate your paces from real data.'),
  };

  /* ------------------------------------------------------------------ nav */
  function renderNav() {
    const item = (t, icon, label) => '<button class="nav__item" data-tab="' + t + '"' + (tab === t ? ' aria-current="page"' : '') + '>' + I(icon) + '<span>' + label + '</span></button>';
    $('#nav').innerHTML = item('today', 'today', 'Today') + item('plan', 'plan', 'Plan') +
      '<button class="nav__fab" data-act="log" aria-label="Log run">' + I('run') + '</button>' +
      item('insights', 'insights', 'Insights') + item('coach', 'coach', 'Coach');
  }

  /* ------------------------------------------------------------------ TODAY */
  const hstat = (v, u, l, tone) => '<div class="hstat' + (tone ? ' hstat--' + tone : '') + '"><span class="num">' + v + (u ? '<span class="num__unit">' + u + '</span>' : '') + '</span><small>' + esc(l) + '</small></div>';

  function heroCard() {
    const sm = S.summary, t = todayStr();
    let s = sm.today_session, rest = false;
    if (!s) { s = sm.next_session; rest = true; }
    if (!s) return '<article class="card hero" data-type="rest"><p class="hero__note">No more sessions in the plan.</p></article>';
    const type = TYPE_ATTR[s.type] || 'easy';
    const run = s.status === 'done' ? runFor(s.id) : null;
    const hr = hrText(s), cap = s.hr_hi;
    const dd = dayDiff(s.date, t);
    const when = rest ? (dd === 1 ? 'Tomorrow' : F.dayShort(s.date) + ' ' + F.dateShort(s.date))
      : run ? 'Done' : s.status === 'skipped' ? 'Skipped' : 'Today';
    let dist, stats, note;
    if (run) {
      const over = run.avg_hr && cap ? run.avg_hr - cap : null;
      dist = F.km(run.distance_km);
      stats = hstat(F.pace(run.avg_pace_sec), '/km', 'avg pace') +
        hstat(run.avg_hr || '–', run.avg_hr ? 'bpm' : '', over == null ? 'avg HR' : over > 0 ? over + ' over cap' : 'under cap', over == null ? '' : over > 0 ? 'bad' : 'ok');
      note = 'Planned ' + F.km(s.km) + ' km' + (s.pace_lo ? ' at ' + F.paceRange(s.pace_lo, s.pace_hi) + '/km' : '') + (cap ? ', HR ≤' + cap : '') + '.';
      note = esc(note);
    } else {
      dist = F.km(s.km);
      stats = (s.pace_lo ? hstat(F.pace(Math.round((s.pace_lo + s.pace_hi) / 2)), '/km', s.type === 'tempo' ? 'tempo block' : F.paceRange(s.pace_lo, s.pace_hi)) : hstat('Hard', '', 'even pacing')) +
        (hr ? hstat(hr.r, 'bpm', s.type === 'tempo' ? 'heart rate' : 'HR cap') : hstat('Feel', '', 'no HR cap'));
      note = s.coach_edited ? '<b>Coach adjusted:</b> ' + esc(s.note) : esc((WHY[s.type] || WHY.easy)(s));
    }
    return '<article class="card hero" data-type="' + type + '">' +
      '<div class="hero__top"><span class="pill pill--type" data-type="' + type + '">' + esc(s.title || F.typeLabel(s.type)) + '</span>' +
      '<span class="hero__when' + (run ? ' is-done' : '') + '">' + (run ? I('check', { size: 16 }) : '') + esc(when) + '</span></div>' +
      '<div class="hero__body"><div class="hero__dist"><span class="num">' + dist + '</span><span class="unit">km</span></div><div class="hero__stats">' + stats + '</div></div>' +
      '<p class="hero__note" data-act="expand-note" role="button" tabindex="0" aria-expanded="false">' + note + '</p>' +
      (rest && canMoveToday(s) ? '<button class="btn btn--ghost btn--block hero-move" data-move="' + s.id + '" data-to="' + t + '">' + I('run', { size: 22 }) + 'Run it today instead</button>' : '') +
      '</article>';
  }

  function weekCard() {
    const wp = S.summary.week_progress, cw = currentWeek();
    if (!cw) return '';
    const left = cw.sessions.filter((x) => x.status === 'planned' && x.date >= todayStr()).length;
    return '<section class="card weekcard" aria-label="This week ' + wp.pct + ' percent complete">' +
      '<div class="weekcard__gauge">' + UI.arcGauge({ pct: wp.pct, value: wp.pct + '%' }) + '</div>' +
      '<div class="weekcard__text"><span class="label">This week</span>' +
      '<div class="weekcard__km"><span class="num">' + F.km(wp.done_km) + '</span><span class="weekcard__of">/ ' + F.km(wp.planned_km) + ' km</span></div>' +
      '<small>Week ' + cw.n + ' · ' + esc(cw.phase) + '</small><small class="weekcard__left">' + (left ? left + (left === 1 ? ' run' : ' runs') + ' left' : 'All runs done') + '</small></div></section>';
  }

  function dayTitle() {
    const s = S.summary.today_session;
    if (!s) return 'Rest day';
    if (s.status === 'done') return 'Done for today';
    if (s.status === 'skipped') return 'Skipped today';
    return s.type === 'long' ? 'Long run day' : s.type === 'race' ? (s.km > 30 ? 'Race day' : 'Test day') : 'Run day';
  }

  // An upcoming planned session can be pulled to today when today has no run of its own.
  function canMoveToday(s) {
    const t = todayStr();
    return s && s.status === 'planned' && s.type !== 'race' && s.date > t && dayDiff(s.date, t) <= 6 && !dayTaken(t, s.id);
  }
  function dayTaken(date, exceptId) {
    return allSessions().some((x) => x.id !== exceptId && x.date === date && x.status !== 'skipped');
  }

  function weekStripHtml() {
    const w = currentWeek();
    if (!w) return '';
    const t = todayStr();
    const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const days = letters.map((d, i) => {
      const date = F.addDays(w.start, i);
      const s = w.sessions.find((x) => x.date === date);
      let state = 'rest', km = null, extraLabel = '';
      const extra = !s ? S.runs.filter((r) => r.date === date && !r.session_id) : [];
      if (extra.length) { state = 'done'; km = F.km(extra.reduce((a, r) => a + r.distance_km, 0)); }
      if (s) {
        km = F.km(s.km);
        if (s.status === 'done') {
          const r = runFor(s.id);
          const late = r && r.date !== s.date;
          state = r && (late || r.distance_km < s.km * 0.85 || r.distance_km > s.km * 1.15) ? 'half' : 'done';
          if (r) km = F.km(r.distance_km);
          if (late) extraLabel = ', ran on ' + F.dayShort(r.date);
        } else if (s.status === 'skipped' || date < t) state = 'missed';
        else state = 'planned';
      }
      return { d, state, km, sid: s ? s.id : null, today: date === t, label: F.dayLong(date) + (s ? ', ' + F.typeLabel(s.type) + ' ' + F.km(s.km) + ' km, ' + s.status + extraLabel : ', rest') };
    });
    return '<div class="card card--pad-sm">' + UI.weekStrip(days) + '</div>';
  }

  function renderToday() {
    const lr = lastRun();
    const verdict = lr && lr.review ? ({ ahead: ['Ahead', 'ok'], on_track: ['On track', 'ok'], behind: ['Behind', 'warn'], caution: ['Caution', 'warn'] })[lr.review.verdict] : null;
    const feedback = lr && lr.review && lr.review.coach_note
      ? '<article class="card cnote" data-act="expand-note" role="button" tabindex="0" aria-expanded="false"><div class="cnote__head"><span class="avatar">' + I('sparkle') + '</span><span class="label">Coach · ' + esc(F.dateShort(lr.date)) + '</span>' +
        (verdict ? '<span class="pill pill--' + verdict[1] + '">' + verdict[0] + '</span>' : '') + '</div>' +
        '<p class="cnote__text">' + esc(lr.review.coach_note) + '</p></article>'
      : '';

    const missed = allSessions().filter((s) => s.status === 'planned' && s.date < todayStr() && s.date >= F.addDays(todayStr(), -7) && s.type !== 'race')
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2);
    const missedCard = missed.length
      ? '<div class="card"><div class="card__head"><span class="card__icon" style="--c:var(--magenta)">' + I('alert') + '</span><span class="card__title">Missed a run?</span></div><div class="stack stack--sm">' +
        missed.map((s) => '<div class="missed-row"><div><b>' + esc(F.dayShort(s.date) + ' · ' + F.typeLabel(s.type).toLowerCase() + ' ' + F.km(s.km) + ' km') + '</b><div class="hint">Ran it on another day? Log it with the real date.</div></div>' +
          '<div class="missed-actions"><button class="btn btn--soft btn--sm" data-sess-log="' + s.id + '">Log it</button><button class="btn btn--ghost btn--sm" data-sess-skip="' + s.id + '">Missed</button></div></div>').join('') + '</div></div>'
      : '';

    const wk = S.runs.filter((r) => r.date > F.addDays(todayStr(), -7) && r.avg_hr);
    const avgHr = wk.length ? Math.round(wk.reduce((a, r) => a + r.avg_hr, 0) / wk.length) : null;
    const cap = S.profile.hr.easy_cap, over = avgHr ? avgHr - cap : null;
    const hrCard = '<div class="card"><div class="card__head"><span class="card__icon" style="--c:var(--magenta)">' + I('heart') + '</span><span class="card__title">Average heart rate</span><span class="card__meta">Last 7 days</span></div>' +
      '<div class="row row--between" style="align-items:flex-end"><span class="num num--lg">' + (avgHr || '–') + '<span class="num__unit">bpm</span></span>' +
      (avgHr ? '<span class="pill ' + (over > 0 ? 'pill--bad">' + over + ' over cap' : 'pill--ok">Under cap') + '</span>' : '') + '</div>' +
      '<div class="card__foot"><span>' + (avgHr ? 'Easy runs should stay at or under ' + cap + ' bpm.' : 'Log a run with heart rate to see this.') + '</span></div></div>';

    $('#screen-today').innerHTML =
      hdr(F.dayShort(todayStr()) + ' ' + F.dateShort(todayStr()), esc(dayTitle())) +
      '<div class="stack">' + weekCard() + heroCard() + feedback + missedCard + weekStripHtml() + hrCard + '</div>';
  }

  /* ------------------------------------------------------------------ PLAN */
  const PHASE_ORDER = ['Base', 'Build', 'Peak', 'Taper'];

  function renderPlan() {
    const sm = S.summary, p = S.profile, t = todayStr();
    const totalWeeks = S.plan.weeks.length;
    const cur = sm.current_week || 0;
    const mp = p.target_time_sec / 42.195;
    const countdown =
      '<article class="card countdown"><div class="countdown__top"><div><span class="label">Race day · ' + esc(F.dateShort(p.race_date)) + ' ' + p.race_date.slice(0, 4) + '</span>' +
      '<div class="countdown__days" style="margin-top:8px"><span class="num">' + Math.max(0, sm.days_to_race) + '</span><span>days</span></div></div>' +
      '<div class="countdown__target"><span class="label">Target</span><div class="num">' + F.hms(p.target_time_sec) + '</div><span class="muted">' + F.pace(mp) + ' /km</span></div></div>' +
      '<div class="countdown__bar">' + UI.slantBar({ segments: 20, filled: Math.max(1, Math.round((cur / totalWeeks) * 20)), tone: 'green', label: 'Week ' + cur + ' of ' + totalWeeks }) +
      '<div class="countdown__scale"><span class="label">Week ' + cur + '</span><span class="label">of ' + totalWeeks + '</span></div></div></article>';

    if (!openPhases) { const cw = S.plan.weeks.find((w) => w.n === cur); openPhases = new Set([cw ? cw.phase : 'Base']); }
    const groups = PHASE_ORDER.map((ph) => ({ ph, weeks: S.plan.weeks.filter((w) => w.phase === ph) })).filter((g) => g.weeks.length);
    const letters = { 0: 'S', 1: 'M', 2: 'T', 3: 'W', 4: 'T', 5: 'F', 6: 'S' };
    const dayLetter = (d) => letters[new Date(d + 'T00:00:00Z').getUTCDay()];
    const phases = groups.map((g) => {
      const km = Math.round(g.weeks.reduce((a, w) => a + w.km, 0));
      const rows = g.weeks.map((w) => {
        const end = F.addDays(w.start, 6);
        const isCur = w.n === cur;
        const isDone = end < t && w.sessions.every((s) => s.status !== 'planned');
        const sess = w.sessions.map((s) => '<span class="session' + (s.status === 'done' ? ' is-done' : s.status === 'skipped' ? ' is-skipped' : '') + '" role="button" tabindex="0" data-type="' + (TYPE_ATTR[s.type] || 'easy') + '" data-sid="' + s.id + '" aria-label="' + esc(F.dayLong(s.date) + ' ' + F.typeLabel(s.type) + ' ' + F.km(s.km) + ' km') + '"><span class="session__d">' + dayLetter(s.date) + '</span><b>' + F.km(s.km) + '</b></span>').join('');
        return '<div class="week-row' + (isDone ? ' is-done' : '') + (isCur ? ' is-current' : '') + '"' + (isCur ? ' id="cur-week"' : '') + '>' + (isCur ? '<span class="week-row__tag">This week</span>' : '') +
          '<div class="week-row__lead"><span class="week-row__wk">Wk ' + w.n + '</span><span class="week-row__km">' + F.km(w.km) + '<small>km</small></span></div>' +
          '<div class="week-row__sessions">' + sess + '</div>' + (w.milestone ? '<div class="week-row__ms">' + I('flag', { size: 16 }) + '<span>' + esc(w.milestone) + '</span></div>' : '') + '</div>';
      }).join('');
      const isOpen = openPhases.has(g.ph);
      return '<div class="phase' + (isOpen ? '' : ' is-collapsed') + '" data-phase="' + g.ph.toLowerCase() + '"><div class="phase__head" role="button" tabindex="0" aria-expanded="' + isOpen + '" data-phase-toggle="' + g.ph + '"><span class="phase__dot"></span><span class="phase__name">' + g.ph + '</span><span class="phase__range">Wk ' + g.weeks[0].n + '–' + g.weeks[g.weeks.length - 1].n + '</span><span class="phase__km">' + km + ' km</span><span class="phase__chev">' + I('chev-d', { size: 18 }) + '</span></div>' + rows + '</div>';
    }).join('');

    $('#screen-plan').innerHTML = hdr(esc(p.race_name), 'Your plan') + '<div class="stack">' + countdown + phases + '</div>';
  }

  /* ------------------------------------------------------------------ INSIGHTS */
  function weekStats() {
    return S.plan.weeks.map((w) => {
      const end = F.addDays(w.start, 6);
      const rs = S.runs.filter((r) => r.date >= w.start && r.date <= end);
      const km = rs.reduce((a, r) => a + r.distance_km, 0);
      const sec = rs.reduce((a, r) => a + (r.duration_sec || 0), 0);
      const hrRuns = rs.filter((r) => r.avg_hr);
      return {
        n: w.n, plan: w.km, km, runs: rs.length,
        pace: km > 0 ? sec / km : null,
        hr: hrRuns.length ? hrRuns.reduce((a, r) => a + r.avg_hr, 0) / hrRuns.length : null,
        longest: rs.length ? Math.max.apply(null, rs.map((r) => r.distance_km)) : 0,
      };
    });
  }

  function renderInsights() {
    const sm = S.summary, rd = sm.readiness, cw = sm.current_week || 1;
    const ws = weekStats();
    const idx = cw - 1;
    const last8 = ws.slice(Math.max(0, idx - 7), idx + 1);
    const w = currentWeek();
    const span = ws.slice(Math.max(0, idx - 4), idx + 4);

    const stat = (v, unit, label) => '<div class="istat"><b>' + v + (unit ? '<small>' + unit + '</small>' : '') + '</b><span>' + label + '</span></div>';
    const readiness = '<div class="card">' + UI.arcGauge({ variant: 'dash', pct: rd.score, value: rd.score, status: rd.label, label: 'RACE READINESS', glyph: 'run', ariaLabel: 'Race readiness ' + rd.score + ' out of 100' }) +
      '<div class="istats">' +
      stat(F.km(rd.longest_km), ' / 32 km', 'Longest run') + stat(F.km(rd.weekly_km_4w), ' / 45 km', 'Weekly avg, 4 wk') + stat(rd.consistency, '%', 'Sessions done') +
      stat(sm.streak.current, '', 'Current streak') + stat(sm.streak.best, '', 'Best streak') + stat(sm.total_runs, '', 'Runs logged') +
      '</div></div>';

    const weekly = '<div class="card"><div class="row row--between weekly-head" style="align-items:flex-end"><div><span class="label">Your week</span><div class="num num--sm" style="margin-top:6px">' + (w ? esc(F.dateShort(w.start) + ' – ' + F.dateShort(F.addDays(w.start, 6))) : '') + '</div></div>' +
      '<span class="num num--lg">' + F.km(sm.week_progress.done_km) + '<span class="num__unit">km</span></span></div>' +
      UI.weekBars({ step: 5, items: span.map((x) => ({ label: x.n === cw ? 'NOW' : 'W' + x.n, value: x.n > cw ? null : Math.round(x.km), plan: Math.round(x.plan), state: x.n === cw ? 'current' : 'done' })), ariaLabel: 'Weekly kilometres, done versus planned' }) + '</div>';

    const labels = last8.map((x) => 'W' + x.n);
    const lab = labels.map((l, i) => (i === 0 || i === labels.length - 1 || i % 2 === 0 ? l : ''));
    const paceData = last8.map((x) => (x.pace ? x.pace : null));
    const hrData = last8.map((x) => (x.hr ? Math.round(x.hr) : null));
    const havePace = paceData.filter((v) => v != null).length >= 2;
    const haveHr = hrData.filter((v) => v != null).length >= 2;
    const delta = (arr, fmt, unit, lowerBetter) => {
      const v = arr.filter((x) => x != null);
      if (v.length < 2) return '';
      const d = v[v.length - 1] - v[0];
      const good = lowerBetter ? d < 0 : d > 0;
      return '<span class="delta ' + (good ? 'delta--up' : 'delta--down') + '"><b>' + (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + '</b> ' + unit + '</span>';
    };
    const lastVal = (arr) => { const v = arr.filter((x) => x != null); return v.length ? v[v.length - 1] : null; };
    const empty = '<div class="hint" style="padding:18px 4px 6px">Trends show up once you have runs in two different weeks.</div>';
    const pv = lastVal(paceData), hv = lastVal(hrData);
    const paceCard = '<article class="card chart-card"><div class="chart-card__head"><div><span class="label">Avg pace</span><div class="chart-card__value"><span class="num">' + (pv ? F.pace(pv) : '–') + '</span><span class="muted">/km</span></div></div>' + (havePace ? delta(paceData, (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0'), 'pace', true) : '') + '</div>' +
      (havePace ? UI.lineChart({ data: paceData, labels: lab, color: 'var(--teal)', invert: true, min: Math.min.apply(null, paceData.filter(Boolean)) - 15, max: Math.max.apply(null, paceData.filter(Boolean)) + 15, fmt: (v) => F.pace(v), ticks: 3, ariaLabel: 'Average pace by week' }) : empty) + '</article>';
    const hrCard = '<article class="card chart-card"><div class="chart-card__head"><div><span class="label">Avg heart rate</span><div class="chart-card__value"><span class="num">' + (hv || '–') + '</span><span class="muted">bpm</span></div></div>' + (haveHr ? delta(hrData, (x) => String(Math.round(x)), 'bpm', true) : '') + '</div>' +
      (haveHr ? UI.lineChart({ data: hrData, labels: lab, color: 'var(--magenta)', min: Math.min.apply(null, hrData.filter(Boolean)) - 4, max: Math.max.apply(null, hrData.filter(Boolean)) + 4, ticks: 3, ariaLabel: 'Average heart rate by week' }) : empty) + '</article>';

    const lastFour = ws.slice(Math.max(0, idx - 3), idx + 1);
    const longCard = '<article class="card"><div class="card__head"><span class="card__icon" style="--c:var(--mint)">' + I('mountain') + '</span><span class="card__title">Longest run per week</span><span class="card__meta">goal 32 km</span></div><div class="stack stack--sm">' +
      lastFour.map((x, i) => '<div class="bar-row' + (i === lastFour.length - 1 ? ' is-current' : '') + '"><span class="bar-row__lbl">Wk ' + x.n + '</span>' + UI.slantBar({ segments: 16, filled: Math.round((x.longest / 32) * 16), tone: i === lastFour.length - 1 ? 'teal' : 'mint', size: 'sm', label: F.km(x.longest) + ' of 32 km' }) + '<span class="bar-row__val">' + (x.longest ? F.km(x.longest) + ' km' : '–') + '</span></div>').join('') + '</div></article>';

    const hist = S.runs.length
      ? '<div class="section-title">Run history <small>' + S.runs.length + (S.runs.length === 1 ? ' run' : ' runs') + '</small></div><div class="card card--list"><div class="hlist">' +
        S.runs.slice().reverse().slice(0, 12).map((r) => '<div class="hrow"><div class="hrow__date"><b>' + esc(F.dateShort(r.date).split(' ')[0]) + '</b><span>' + esc(F.dateShort(r.date).split(' ')[1]) + '</span></div><div class="hrow__main"><div><b>' + F.km(r.distance_km) + ' km</b><span class="muted"> · ' + F.pace(r.avg_pace_sec) + '/km' + (r.avg_hr ? ' · ' + r.avg_hr + ' bpm' : '') + '</span></div>' + (r.notes ? '<div class="hint run-note">' + esc(r.notes) + '</div>' : '') + '</div></div>').join('') + '</div></div>'
      : '';

    const trends = havePace || haveHr ? paceCard + hrCard
      : '<article class="card"><div class="istats istats--2"><div class="istat"><b>' + (pv ? F.pace(pv) : '–') + '<small> /km</small></b><span>Avg pace</span></div><div class="istat"><b>' + (hv || '–') + '<small> bpm</small></b><span>Avg heart rate</span></div></div>' +
        '<p class="hint" style="margin-top:14px">Pace and heart-rate trends appear once you have runs in two different weeks.</p></article>';
    $('#screen-insights').innerHTML = hdr(Math.max(0, sm.days_to_race) + ' days to race', 'Insights', 'nostreak') + '<div class="stack">' + readiness +
      '<div class="section-title">Weekly <small>done vs planned</small></div>' + weekly + '<div class="section-title">Trends <small>last 8 weeks</small></div>' + trends + longCard + hist + '</div>';
  }

  /* ------------------------------------------------------------------ COACH */
  const fmtTime = (iso) => { try { return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };

  function appliedHtml(applied) {
    if (!applied || !applied.length) return '';
    return '<div class="applied"><b>Plan updated</b>' + applied.map((a) => {
      const s = findSession(a.id);
      const what = s ? F.dayShort(a.after.date) + ' ' + F.typeLabel(a.after.type).toLowerCase() : 'Session';
      const chg = a.after.status === 'skipped' ? 'skipped' : a.before.date !== a.after.date ? 'moved to ' + F.dateShort(a.after.date) : a.before.km !== a.after.km ? a.before.km + ' → ' + a.after.km + ' km' : 'notes updated';
      return '<div>' + esc(what) + ': ' + esc(chg) + '</div>';
    }).join('') + '</div>';
  }

  const bubble = (m) => m.role === 'user'
    ? '<div class="bubble-row bubble-row--user"><div class="bubble bubble--user">' + esc(m.content).replace(/\n/g, '<br>') + '<span class="bubble__meta">' + fmtTime(m.at) + '</span></div></div>'
    : '<div class="bubble-row"><span class="avatar avatar--sm">' + I('sparkle') + '</span><div class="bubble">' + esc(m.content).split(/\n{2,}/).map((p) => '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('') + appliedHtml(m.changes) + '<span class="bubble__meta">Coach · ' + fmtTime(m.at) + '</span></div></div>';

  function renderCoach(typing) {
    const msgs = S.chat.length ? S.chat.map(bubble).join('') :
      '<div class="bubble-row"><span class="avatar avatar--sm">' + I('sparkle') + '</span><div class="bubble"><p>Hi' + (S.profile.name ? ' ' + esc(S.profile.name) : '') + '. I’m your coach. Log a run and I’ll review it and adjust your plan. You can also ask me anything: soreness, travel, pacing, fuelling.</p><span class="bubble__meta">Coach</span></div></div>';
    const typingRow = typing ? '<div class="bubble-row"><span class="avatar avatar--sm">' + I('sparkle') + '</span><div class="bubble bubble--typing" aria-label="Coach is typing"><i></i><i></i><i></i></div></div>' : '';
    const chips = ['Am I on track?', 'I’m feeling sore', 'I’m travelling this week', 'Make this week easier'];
    $('#screen-coach').innerHTML = hdr('Ask anything', 'Your coach', 'nostreak') +
      (S.ai.enabled ? '' : '<div class="banner" style="margin:0 0 10px">The AI coach is switched off because the server has no API key. Logging runs still works with basic feedback.</div>') +
      '<div class="chat" id="chat">' + msgs + typingRow + '</div>' +
      '<div class="chips" role="group">' + chips.map((c) => '<button class="chip" data-chip="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>' +
      '<div class="composer">' +
      '<label class="composer__field"><span class="sr-only">Message</span><input class="composer__input" id="chat-input" placeholder="Ask your coach…" autocomplete="off" enterkeyhint="send"></label>' +
      '<button class="icon-btn icon-btn--green" id="chat-send" aria-label="Send">' + I('send') + '</button></div>';
    const chat = $('#chat');
    if (chat) chat.scrollTop = chat.scrollHeight;
  }

  async function sendChat(text) {
    text = (text || '').trim();
    if (!text || chatBusy) return;
    chatBusy = true;
    S.chat.push({ role: 'user', content: text, at: new Date().toISOString() });
    renderCoach(true);
    try {
      const r = await API.chat(text);
      S.chat.push({ role: 'assistant', content: r.reply, at: new Date().toISOString(), changes: r.applied && r.applied.length ? r.applied : undefined });
      S.plan = r.plan; S.profile = r.profile; S.summary = r.summary;
      if (r.applied && r.applied.length) toast('Plan updated');
    } catch (e) {
      S.chat.pop();
      toast(e.code === 'no_api_key' ? 'AI is off: add ANTHROPIC_API_KEY on the server' : e.message, 'error');
    }
    chatBusy = false;
    render();
    renderCoach(false);
  }

  /* ------------------------------------------------------------------ SESSION DETAIL */
  function openSession(id) {
    const s = findSession(id);
    if (!s) return;
    const run = runFor(s.id);
    const hr = hrText(s);
    const past = s.date < todayStr();
    const canAct = s.status === 'planned';
    const canLog = s.status === 'planned' && s.date <= F.addDays(todayStr(), 2);
    const canMove = canAct && !past && s.type !== 'race';
    const moveDays = canMove ? Array.from({ length: 7 }, (_, i) => F.addDays(todayStr(), i)) : [];
    const moveHtml = canMove
      ? '<div class="move-block"><span class="label">Move to</span><div class="tagrow">' + moveDays.map((d) => {
          const cur = d === s.date, taken = !cur && dayTaken(d, s.id);
          const name = d === todayStr() ? 'Today' : F.dayShort(d);
          return '<button type="button" class="chip' + (cur ? ' is-selected' : '') + '"' + (cur || taken ? ' disabled' : ' data-move="' + s.id + '" data-to="' + d + '"') + ' aria-label="' + esc(F.dateLong(d) + (cur ? ', current day' : taken ? ', already has a run' : '')) + '">' + esc(name) + '</button>';
        }).join('') + '</div>' + (s.original_date && s.original_date !== s.date ? '<span class="hint">Originally ' + esc(F.dayShort(s.original_date) + ' ' + F.dateShort(s.original_date)) + '.</span>' : '') + '</div>'
      : '';
    const rows = [
      ['Date', F.dateLong(s.date)],
      ['Type', F.typeLabel(s.type)],
      ['Distance', F.km(s.km) + ' km'],
      s.pace_lo ? ['Target pace', F.paceRange(s.pace_lo, s.pace_hi) + ' /km'] : null,
      hr ? ['Heart rate', hr.r + ' bpm'] : null,
      ['Status', s.status === 'done' ? (run && run.date !== s.date ? 'Done on ' + F.dateShort(run.date) : 'Done') : s.status === 'skipped' ? (past ? 'Missed' : 'Skipped') : past ? 'Missed' : 'Planned'],
    ].filter(Boolean);
    $('#session-sheet').innerHTML =
      '<div class="sheet__grab"></div><div class="sheet__head"><div><h2 class="sheet__title">' + esc(s.title || F.typeLabel(s.type)) + '</h2><p class="sheet__sub">Week ' + s.week + ' · ' + esc(s.phase) + (s.coach_edited ? ' · adjusted by coach' : '') + '</p></div><button class="icon-btn" data-close aria-label="Close">' + I('close') + '</button></div>' +
      '<div class="sheet__body"><div class="detail-list">' + rows.map((r) => '<div><span>' + r[0] + '</span><b>' + esc(r[1]) + '</b></div>').join('') + '</div>' +
      '<p class="hint" style="margin-top:12px">' + esc(s.note || '') + '</p>' +
      moveHtml +
      (run ? '<div class="card card--flat" style="margin-top:12px"><span class="label">Your run</span><div class="num num--sm" style="margin-top:6px">' + F.km(run.distance_km) + ' km · ' + F.pace(run.avg_pace_sec) + '/km' + (run.avg_hr ? ' · ' + run.avg_hr + ' bpm' : '') + '</div></div>' : '') +
      '</div><div class="sheet__foot">' +
      (canLog ? '<button class="btn btn--primary btn--block" data-sess-log="' + s.id + '">' + I('run', { size: 22 }) + (past ? 'I ran this on another day' : 'Log this run') + '</button>' : '') +
      (canAct ? '<button class="btn btn--soft btn--block" data-sess-skip="' + s.id + '">' + (past ? 'Mark as missed' : 'Skip this session') + '</button>' : '') + '</div>';
    open('#ov-session');
  }

  /* ------------------------------------------------------------------ LOG FLOW */
  function startLog(preSessionId, explicit) {
    L = { step: 1, preSession: preSessionId || null, explicit: !!explicit, file: null, previewUrl: null, ex: null, edited: {}, paceTouched: false };
    renderLog();
    open('#ov-log');
  }

  function stepper(n) { return '<div class="stepper">' + [1, 2, 3].map((i) => '<i' + (i <= n ? ' class="is-on"' : '') + '></i>').join('') + '</div>'; }

  function sheetHead(title, sub) {
    return '<div class="sheet__grab"></div><div class="sheet__head"><div><h2 class="sheet__title">' + title + '</h2><p class="sheet__sub">' + sub + '</p></div><button class="icon-btn" data-close aria-label="Close">' + I('close') + '</button></div>';
  }

  function renderLog() {
    const el = $('#log-sheet');
    if (L.step === 1) {
      el.innerHTML = sheetHead('Log your run', 'Upload the summary screenshot from your Galaxy Watch') + stepper(1) +
        '<div class="sheet__body"><label class="dropzone" id="dropzone"><input type="file" id="shot" accept="image/*" multiple><span class="dropzone__icon">' + I('upload') + '</span><span class="dropzone__title">Choose screenshot(s)</span><span class="dropzone__hint">Run split across several screens? Select them all at once (up to 4). You confirm before anything changes.</span></label></div>' +
        '<div class="sheet__foot"><button class="btn btn--soft btn--block" data-act="manual">' + I('edit', { size: 20 }) + 'Enter it manually instead</button></div>';
    } else if (L.step === 2) {
      el.innerHTML = sheetHead('Reading your run', 'This takes a few seconds') + stepper(2) +
        '<div class="sheet__body"><div class="preview"><img class="preview__img" src="' + L.previewUrl + '" alt="Your screenshot"><div class="preview__info"><div class="preview__name">' + (L.files.length > 1 ? L.files.length + ' screenshots' : esc(L.files[0].name)) + '</div><div class="preview__size">' + Math.round(L.files.reduce((a, f) => a + f.size, 0) / 1024) + ' KB</div></div></div>' +
        '<div class="scan"><div class="spinner" role="status"></div><div><b>Reading the numbers…</b><p class="muted">Checking distance, time, pace and heart rate</p></div></div>' +
        '<div class="stack stack--sm" style="margin-top:14px"><div class="skeleton skeleton--card"></div></div></div>';
    } else {
      const ex = L.ex || {};
      const t = ex.duration_sec != null ? F.hms(ex.duration_sec) : '';
      const date = ex.date || todayStr();
      const warn = (v) => (!L.manual && (v == null || v === '') ? ' is-warn' : '');
      const field = (id, label, val, unit, extra, mode) => '<label class="field-card' + (extra || '') + '"><span class="label">' + label + '</span><span class="field-card__row"><input class="field-card__input" id="' + id + '" value="' + esc(val == null ? '' : val) + '" inputmode="' + (mode || 'decimal') + '" placeholder="' + (({ 'f-dist': '0.0', 'f-time': 'h:mm:ss', 'f-pace': 'm:ss' })[id] || '–') + '" autocomplete="off"><span class="field-card__unit">' + unit + '</span></span></label>';
      el.innerHTML = sheetHead('Confirm your run', L.manual ? 'Enter the numbers from your watch' : 'Check what I read. Tap any value to fix it.') + stepper(3) +
        '<div class="sheet__body">' +
        (ex.notes && !L.manual && ex.notes.length <= 140 ? '<div class="banner" style="margin-bottom:12px">' + esc(ex.notes) + '</div>' : '') +
        (ex.is_run === false ? '<div class="banner banner--error" style="margin-bottom:12px">This doesn’t look like a running workout. Check the screenshot.</div>' : '') +
        '<div class="field-grid">' +
        '<label class="field-card field-card--wide field-card--date"><span class="label">Date</span><span class="field-card__row"><span class="date-show" id="f-date-show">' + esc(dateNice(date)) + '</span>' + I('calendar', { size: 22 }) + '</span><input class="date-native" id="f-date" type="date" value="' + date + '" max="' + todayStr() + '" aria-label="Run date"></label>' +
        field('f-dist', 'Distance', ex.distance_km, 'km', warn(ex.distance_km)) +
        field('f-time', 'Time', t, '', warn(ex.duration_sec), 'text') +
        field('f-pace', 'Avg pace', ex.avg_pace_sec_per_km ? F.pace(ex.avg_pace_sec_per_km) : '', '/km', warn(ex.avg_pace_sec_per_km), 'text') +
        field('f-hr', 'Avg HR', ex.avg_hr, 'bpm', warn(ex.avg_hr), 'numeric') +
        '</div><div class="field-grid field-grid--3">' +
        field('f-maxhr', 'Max HR', ex.max_hr, 'bpm', '', 'numeric') +
        field('f-cad', 'Cadence', ex.cadence_spm, 'spm', '', 'numeric') +
        field('f-cal', 'Calories', ex.calories, 'kcal', '', 'numeric') +
        '</div>' +
        '<div class="sheet-sec"><label class="label" for="f-session">Count this run as</label><select class="select" id="f-session"></select><span class="field__hint" id="f-sess-hint"></span></div>' +
        '<div class="sheet-sec"><span class="label">How did it feel? <span class="sheet-sec__opt">Optional</span></span><div class="tagrow">' + ['Felt great', 'Dehydrated', 'Felt unwell', 'Poor sleep', 'Hot / humid', 'Sore / niggle', 'Hilly route'].map((x) => '<button type="button" class="chip" data-tag="' + x + '">' + x + '</button>').join('') + '</div><textarea class="textarea" id="f-notes" maxlength="250" rows="2" placeholder="Anything else the coach should know"></textarea></div></div>' +
        '<div class="sheet__foot"><button class="btn btn--primary btn--block" id="confirm-run">Confirm &amp; update plan</button><button class="btn btn--text" data-act="log-back">Back</button></div>';
      fillSessionSelect(L.explicit ? L.preSession : (L.suggested || L.preSession));
    }
  }

  const dateNice = (d) => (d ? F.dayShort(d) + ' ' + F.dateShort(d) + (d === todayStr() ? ' · Today' : '') : 'Pick a date');
  const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

  // Offers every open session from the last 14 days (missed ones are labelled) plus the next 3 days,
  // nearest to the run date first, and always an "extra run" choice.
  function fillSessionSelect(selectId) {
    const sel = $('#f-session');
    if (!sel) return;
    const date = ($('#f-date') || {}).value || todayStr();
    const t = todayStr();
    const opts = allSessions()
      .filter((s) => s.status === 'planned' && s.date >= F.addDays(t, -14) && s.date <= F.addDays(t, 3))
      .sort((a, b) => Math.abs(dayDiff(a.date, date)) - Math.abs(dayDiff(b.date, date)) || a.date.localeCompare(b.date));
    sel.innerHTML = '<option value="">Extra run (not in the plan)</option>' + opts.map((s) => '<option value="' + s.id + '">' + esc(F.dayShort(s.date) + ' ' + F.dateShort(s.date) + ' · ' + F.typeLabel(s.type) + ' ' + F.km(s.km) + ' km' + (s.date < t ? ' · missed' : '')) + '</option>').join('');
    if (selectId && opts.some((s) => s.id === selectId)) sel.value = selectId;
    updateSessionHint();
  }

  function updateSessionHint() {
    const el = $('#f-sess-hint');
    if (!el) return;
    const id = ($('#f-session') || {}).value, date = ($('#f-date') || {}).value;
    const s = id && findSession(id);
    if (!s) { el.textContent = 'Not tied to a planned session. It still counts toward this week’s distance and the coach sees it.'; return; }
    const d = dayDiff(date, s.date);
    el.textContent = d === 0 ? 'Right on schedule.'
      : 'Planned for ' + F.dateLong(s.date) + ', and you ran it ' + Math.abs(d) + (Math.abs(d) === 1 ? ' day ' : ' days ') + (d > 0 ? 'later' : 'earlier') + '. It counts as done, and the coach will check the days around it.';
  }

  function compressImage(file, maxPx) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = maxPx || 1600, sc = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((b) => { URL.revokeObjectURL(url); resolve(b ? new File([b], 'run.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  async function onShot(list) {
    const files = Array.from(list || []).filter((f) => /^image\//.test(f.type)).slice(0, 4);
    if (!files.length) return;
    L.files = files;
    L.previewUrl = URL.createObjectURL(files[0]);
    L.step = 2; renderLog();
    try {
      const small = await Promise.all(files.map((f) => compressImage(f, files.length > 1 ? 1400 : 1600)));
      const r = await API.extract(small);
      L.ex = r.extracted; L.suggested = r.suggested_session_id; L.manual = false;
      L.step = 3; renderLog();
    } catch (e) {
      L.ex = {}; L.manual = true; L.step = 3; renderLog();
      toast(e.code === 'no_api_key' ? 'AI is off, so enter the numbers yourself' : 'Couldn’t read it: ' + e.message, 'warn');
    }
  }

  function readForm() {
    const v = (id) => ($(id) || {}).value;
    const num = (id) => { const x = parseFloat(String(v(id) || '').replace(',', '.')); return Number.isFinite(x) ? x : null; };
    const dur = F.parseTime(v('#f-time') || '', false);
    const pace = F.parseTime(v('#f-pace') || '', false);
    return { date: v('#f-date'), distance_km: num('#f-dist'), duration_sec: dur, avg_pace_sec: pace, avg_hr: num('#f-hr'), max_hr: num('#f-maxhr'), cadence: num('#f-cad'), calories: num('#f-cal'), notes: ((Array.from(document.querySelectorAll('.tagrow .chip.is-selected')).map((b) => b.dataset.tag).join(', ')) + ((v('#f-notes') || '').trim() ? (document.querySelector('.tagrow .chip.is-selected') ? '. ' : '') + v('#f-notes').trim() : '')).slice(0, 300), session_id: v('#f-session') || null, source: L.manual ? 'manual' : 'screenshot' };
  }

  async function confirmRun() {
    const body = readForm();
    if (!body.distance_km) return toast('Enter the distance', 'warn');
    if (!body.duration_sec) return toast('Enter the time as h:mm:ss', 'warn');
    const btn = $('#confirm-run');
    btn.disabled = true; btn.textContent = 'Coach is reviewing…';
    try {
      const r = await API.logRun(body);
      S.plan = r.plan; S.profile = r.profile; S.summary = r.summary; S.runs.push(r.run); S.runs.sort((a, b) => a.date.localeCompare(b.date));
      close('#ov-log'); L = null;
      render();
      showResult(r);
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Confirm & update plan';
      toast(e.message, 'error');
    }
  }

  function showResult(r) {
    const rv = r.review;
    const titles = { ahead: 'Ahead of plan', on_track: 'On track', behind: 'A bit behind', caution: 'Easy does it' };
    const good = rv.verdict === 'ahead' || rv.verdict === 'on_track';
    const streak = S.summary.streak.current;
    const changes = (r.applied || []).map((a) => {
      const up = a.after.km > a.before.km, down = a.after.km < a.before.km;
      const skipped = a.after.status === 'skipped';
      const c = skipped || down ? 'var(--magenta)' : up ? 'var(--mint)' : 'var(--teal)';
      const icon = skipped ? 'close' : up ? 'up' : down ? 'down' : 'edit';
      const sub = skipped ? 'Skipped' : a.before.date !== a.after.date ? 'Moved to ' + F.dateShort(a.after.date) : 'Adjusted';
      const delta = skipped ? '' : a.before.km !== a.after.km ? a.before.km + ' → ' + a.after.km + ' km' : '';
      return '<li class="change" style="--c:' + c + '"><span class="change__icon">' + I(icon, { size: 20 }) + '</span><div><div class="change__t">' + esc(F.dayLong(a.before.date) + ' ' + F.typeLabel(a.before.type).toLowerCase()) + '</div><div class="change__s">' + sub + '</div></div><span class="change__delta">' + delta + '</span></li>';
    }).join('');
    const flags = (rv.flags || []).map((f) => '<div class="banner" style="margin-top:8px;text-align:left">' + esc(f) + '</div>').join('');
    $('#result-modal').innerHTML =
      (good ? '<div class="confetti"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>' : '') +
      '<button class="modal__x" data-close aria-label="Close">×</button><div class="modal__icon">' + (streak > 1 ? UI.flame(64) : I('sparkle', { size: 56 })) + '</div>' +
      '<h2 class="modal__title">' + (streak > 1 ? '<span class="num">' + streak + '</span> Run Streak' : esc(titles[rv.verdict] || 'Run logged')) + '</h2>' +
      (streak > 1 ? '<p class="modal__text"><b>' + esc(titles[rv.verdict] || '') + '.</b></p>' : '') +
      '<p class="modal__text">' + esc(rv.coach_note) + '</p>' +
      (changes ? '<ul class="change-list">' + changes + '</ul>' : '<p class="modal__text muted">' + esc(rv.what_changed || 'No changes to the plan.') + '</p>') +
      flags +
      (rv.ai === false ? '<p class="hint" style="margin-top:10px">Basic review only: the AI coach was unavailable.</p>' : '') +
      '<button class="btn btn--primary" data-close style="margin-top:14px">Got it</button>';
    open('#ov-result');
  }

  /* ------------------------------------------------------------------ SETTINGS */
  function openSettings() {
    const p = S.profile;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    $('#settings-sheet').innerHTML = sheetHead('Settings', 'Race, target and heart-rate limits') +
      '<div class="sheet__body"><div class="stack">' +
      '<div class="field"><label class="field__label" for="s-name">Your name</label><input class="input" id="s-name" value="' + esc(p.name) + '" maxlength="40" autocomplete="off"></div>' +
      '<div class="field"><label class="field__label" for="s-race">Race</label><input class="input" id="s-race" value="' + esc(p.race_name) + '"></div>' +
      '<div class="field-row"><div class="field"><label class="field__label" for="s-date">Race date</label><input class="input" id="s-date" type="date" value="' + p.race_date + '"></div>' +
      '<div class="field"><label class="field__label" for="s-target">Target (h:mm)</label><input class="input input--time" id="s-target" value="' + Math.floor(p.target_time_sec / 3600) + ':' + String(Math.round((p.target_time_sec % 3600) / 60)).padStart(2, '0') + '" inputmode="numeric"></div></div>' +
      '<div class="field-row"><div class="field"><label class="field__label" for="s-cap">Easy HR cap</label><input class="input" id="s-cap" value="' + p.hr.easy_cap + '" inputmode="numeric"></div>' +
      '<div class="field"><label class="field__label" for="s-max">Max HR</label><input class="input" id="s-max" value="' + (p.max_hr || '') + '" inputmode="numeric" placeholder="unknown"></div></div>' +
      '<div class="field"><label class="field__label" for="s-tz">Time zone</label><input class="input" id="s-tz" value="' + esc(p.timezone) + '"><span class="field__hint">Your device says ' + esc(tz) + '. Change this when you travel.</span></div>' +
      '<label class="toggle"><span>Rebuild the weeks ahead with these settings</span><input type="checkbox" id="s-regen"><span class="toggle__track"></span></label>' +
      '<div class="hint">AI coach: ' + (S.ai.enabled ? 'on (' + esc(S.ai.model) + ')' : 'off. Set ANTHROPIC_API_KEY on the server.') + '</div>' +
      '<button class="btn btn--ghost btn--sm" data-act="clear-chat">Clear coach chat</button>' +
      (API.mode() === 'supabase' ? '<button class="btn btn--ghost btn--sm" data-act="sign-out">Sign out</button>' : '') +
      '</div></div><div class="sheet__foot"><button class="btn btn--primary btn--block" id="save-settings">Save</button></div>';
    open('#ov-settings');
  }

  /* ---- first sign-in on a new account: their own race and starting fitness ---- */
  function openSetup() {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const fld = (id, label, attrs, hint) => '<div class="field"><label class="field__label" for="' + id + '">' + label + '</label><input class="input" id="' + id + '" ' + attrs + ' autocomplete="off">' + (hint ? '<span class="field__hint">' + hint + '</span>' : '') + '</div>';
    $('#setup-sheet').innerHTML =
      '<div class="sheet__head"><div><h2 class="sheet__title">Welcome to Stride</h2><p class="sheet__sub">Tell me about your race and where you are now. I’ll build your plan from this.</p></div></div>' +
      '<div class="sheet__body"><div class="stack">' +
      '<span class="label">You</span>' +
      '<div class="field-row">' + fld('su-name', 'First name', 'maxlength="40"') + fld('su-age', 'Age', 'inputmode="numeric" maxlength="2"') + '</div>' +
      '<span class="label setup-sec">Your race</span>' +
      fld('su-race', 'Race', 'value="Melbourne Marathon" maxlength="60"') +
      '<div class="field-row">' + fld('su-date', 'Race date', 'type="date" min="' + F.addDays(todayStr(), 84) + '"') + fld('su-target', 'Goal time (h:mm)', 'inputmode="numeric" placeholder="4:30"') + '</div>' +
      '<span class="label setup-sec">Where you are now</span>' +
      '<div class="field-row">' + fld('su-long', 'Longest recent run (km)', 'inputmode="decimal" placeholder="10"') + fld('su-longt', 'It took (minutes)', 'inputmode="numeric" placeholder="70"') + '</div>' +
      fld('su-week', 'Km per week lately', 'inputmode="decimal" placeholder="20"', 'An honest average of the last month. 0 is fine.') +
      '<div class="field"><span class="field__label">Runs per week you can do</span><div class="tagrow" id="su-rpw">' + [2, 3, 4, 5].map((n) => '<button type="button" class="chip' + (n === 3 ? ' is-selected' : '') + '" data-rpw="' + n + '">' + n + '</button>').join('') + '</div></div>' +
      fld('su-max', 'Max heart rate (optional)', 'inputmode="numeric" placeholder="Leave blank if unsure"', 'Blank is fine: I’ll estimate it from your age.') +
      '</div></div><div class="sheet__foot"><button class="btn btn--primary btn--block" id="setup-go">Build my plan</button></div>';
    S.__tz = tz;
    open('#ov-setup');
  }

  async function saveSetup() {
    const v = (id) => ($(id).value || '').trim();
    const tt = v('#su-target').split(/[:.]/).map(Number);
    const sel = $('#su-rpw .chip.is-selected');
    const body = {
      name: v('#su-name'), age: +v('#su-age'), race_name: v('#su-race'), race_date: v('#su-date'),
      target_time_sec: tt.length > 1 && tt.every(Number.isFinite) ? tt[0] * 3600 + tt[1] * 60 : NaN,
      longest_km: parseFloat(v('#su-long')), longest_time_min: parseFloat(v('#su-longt')),
      weekly_km: parseFloat(v('#su-week')), runs_per_week: sel ? +sel.dataset.rpw : 3,
      max_hr: v('#su-max') ? +v('#su-max') : null, timezone: S.__tz,
    };
    const btn = $('#setup-go'); btn.disabled = true; btn.textContent = 'Building…';
    try {
      S = await API.setup(body);
      close('#ov-setup'); render();
      toast('Your plan is ready. First run: ' + (S.summary.today_session ? 'today' : F.dayShort((S.summary.next_session || {}).date || todayStr())));
    } catch (e) { btn.disabled = false; btn.textContent = 'Build my plan'; toast(e.message, 'error'); }
  }

  async function saveSettings() {
    const v = (id) => $(id).value.trim();
    const tt = v('#s-target').split(':').map(Number);
    const target = Number.isFinite(tt[0]) ? tt[0] * 3600 + (tt[1] || 0) * 60 : null;
    const body = { name: v('#s-name'), race_name: v('#s-race'), race_date: v('#s-date'), timezone: v('#s-tz'), regenerate: $('#s-regen').checked };
    if (target) body.target_time_sec = target;
    const cap = parseInt(v('#s-cap'), 10); if (cap) body.easy_hr_cap = cap;
    const mx = parseInt(v('#s-max'), 10); if (mx) body.max_hr = mx;
    try {
      await API.saveProfile(body);
      S = await API.state();
      close('#ov-settings'); render(); toast('Saved');
    } catch (e) { toast(e.message, 'error'); }
  }

  /* ------------------------------------------------------------------ passcode */
  function askAuth(msg) {
    const sb = API.mode() === 'supabase';
    $('#pass-modal').innerHTML = '<div class="modal__icon">' + I('lock', { size: 48 }) + '</div><h2 class="modal__title">' + (sb ? 'Sign in' : 'Enter passcode') + '</h2>' +
      '<p class="modal__text">' + esc(msg || (sb ? 'Use the same account as your other apps.' : 'This Stride server is protected.')) + '</p>' +
      '<div class="field" style="width:100%;text-align:left">' +
      (sb ? '<label class="field__label" for="auth-email">Email</label><input class="input" id="auth-email" type="email" autocomplete="username" inputmode="email" style="margin-bottom:10px">' : '') +
      '<label class="field__label" for="auth-pass">' + (sb ? 'Password' : 'Passcode') + '</label><input class="input" id="auth-pass" type="password" autocomplete="current-password"></div>' +
      '<button class="btn btn--primary" id="auth-go" style="margin-top:12px">' + (sb ? 'Sign in' : 'Unlock') + '</button>';
    open('#ov-pass');
    const f = $(sb ? '#auth-email' : '#auth-pass'); if (f) f.focus();
  }

  // When a sign-in expires mid-task, ask again and let the waiting request finish instead of failing.
  let authResolve = null;
  API.onAuthRequired = () => new Promise((resolve) => {
    authResolve = resolve;
    askAuth('Your sign-in expired. Sign in again and I’ll pick up where you left off.');
  });

  async function doAuth() {
    const btn = $('#auth-go');
    btn.disabled = true;
    try {
      if (API.mode() === 'supabase') await API.signIn($('#auth-email').value.trim(), $('#auth-pass').value);
      else API.setPasscode($('#auth-pass').value);
      close('#ov-pass');
      if (authResolve) { const r = authResolve; authResolve = null; r(); return; }
      init();
    } catch (e) {
      btn.disabled = false;
      toast(e.message, 'error');
    }
  }

  /* ------------------------------------------------------------------ render + events */
  function render() {
    TABS.forEach((t) => { const el = $('#screen-' + t); if (el) el.hidden = t !== tab; });
    renderNav();
    if (tab === 'today') renderToday();
    else if (tab === 'plan') renderPlan();
    else if (tab === 'insights') renderInsights();
    else renderCoach(chatBusy);
  }

  function go(t) {
    tab = t; history.replaceState(null, '', '#' + t);
    render();
    window.scrollTo(0, 0);
    if (t === 'plan') { const c = $('#cur-week'); if (c) c.scrollIntoView({ block: 'center' }); }
  }

  document.addEventListener('click', async (e) => {
    const rp = e.target.closest && e.target.closest('#su-rpw .chip');
    if (rp) { document.querySelectorAll('#su-rpw .chip').forEach((c) => c.classList.toggle('is-selected', c === rp)); return; }
    if (e.target.closest && e.target.closest('#setup-go')) return saveSetup();
    const tg = e.target.closest && e.target.closest('.tagrow .chip');
    if (tg) { tg.classList.toggle('is-selected'); return; }
    const t = e.target.closest('[data-tab],[data-act],[data-close],[data-sid],[data-phase-toggle],[data-chip],[data-sess-log],[data-sess-skip],[data-move],#confirm-run,#save-settings,#chat-send,#auth-go');
    if (!t) return;
    if (t.dataset.tab) return go(t.dataset.tab);
    if (t.dataset.phaseToggle) { const ph = t.dataset.phaseToggle; if (openPhases.has(ph)) openPhases.delete(ph); else openPhases.add(ph); const y = window.scrollY; renderPlan(); window.scrollTo(0, y); return; }
    if (t.dataset.move) {
      if (t.disabled) return;
      t.disabled = true;
      try {
        const r = await API.move(t.dataset.move, t.dataset.to);
        S.plan = r.plan; S.summary = r.summary; close('#ov-session'); render();
        toast(t.dataset.to === todayStr() ? 'Moved to today. Here’s your run.' : 'Moved to ' + F.dayShort(t.dataset.to));
        if (r.warning) setTimeout(() => toast(r.warning), 1200);
        if (t.dataset.to === todayStr()) { if (tab !== 'today') go('today'); else window.scrollTo({ top: 0, behavior: 'smooth' }); }
      } catch (err) { t.disabled = false; toast(err.message, 'error'); }
      return;
    }
    if (t.dataset.sid) return openSession(t.dataset.sid);
    if (t.dataset.chip) return sendChat(t.dataset.chip);
    if (t.hasAttribute('data-close')) { const ov = t.closest('.overlay'); if (ov) ov.classList.remove('is-open'); return; }
    if (t.id === 'chat-send') { const i = $('#chat-input'); const v = i.value; i.value = ''; return sendChat(v); }
    if (t.id === 'confirm-run') return confirmRun();
    if (t.id === 'save-settings') return saveSettings();
    if (t.id === 'auth-go') return doAuth();
    if (t.dataset.sessLog) { close('#ov-session'); return startLog(t.dataset.sessLog, true); }
    if (t.dataset.sessSkip) {
      const sk = findSession(t.dataset.sessSkip), wasPast = sk && sk.date < todayStr();
      try { const r = await API.skip(t.dataset.sessSkip, wasPast ? 'Missed' : 'Skipped by you'); S.plan = r.plan; S.summary = r.summary; close('#ov-session'); render(); toast(wasPast ? 'Marked as missed' : 'Session skipped'); } catch (err) { toast(err.message, 'error'); }
      return;
    }
    switch (t.dataset.act) {
      case 'log': { const s = S.summary.today_session; return startLog(s && s.status === 'planned' ? s.id : null); }
      case 'expand-note': { const o = t.classList.toggle('is-open'); t.setAttribute('aria-expanded', o); return; }
      case 'settings': return openSettings();
      case 'streak': return toast(S.summary.streak.current + ' completed runs in a row. Best: ' + S.summary.streak.best);
      case 'manual': L.manual = true; L.ex = {}; L.step = 3; return renderLog();
      case 'log-back': L.step = 1; return renderLog();
      case 'sign-out': API.signOut(); location.reload(); return;
      case 'clear-chat': try { await API.clearChat(); S.chat = []; close('#ov-settings'); render(); toast('Chat cleared'); } catch (err) { toast(err.message, 'error'); } return;
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'shot') onShot(e.target.files);
    if (e.target.id === 'f-date') { const sh = $('#f-date-show'); if (sh) sh.textContent = dateNice(e.target.value); }
    if (e.target.id === 'f-date') fillSessionSelect(($('#f-session') || {}).value || null);
    if (e.target.id === 'f-session') updateSessionHint();
  });

  document.addEventListener('input', (e) => {
    const id = e.target.id;
    if (id === 'f-pace') L.paceTouched = true;
    if ((id === 'f-dist' || id === 'f-time') && L && !L.paceTouched) {
      const d = parseFloat($('#f-dist').value.replace(',', '.')), s = F.parseTime($('#f-time').value, false);
      if (d > 0 && s > 0) $('#f-pace').value = F.pace(Math.round(s / d));
    }
    if (e.target.classList && e.target.classList.contains('field-card__input')) { const fc = e.target.closest('.field-card'); fc.classList.add('is-edited'); if (e.target.value.trim()) fc.classList.remove('is-warn'); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target.id === 'auth-pass' || e.target.id === 'auth-email')) { e.preventDefault(); doAuth(); }
    if (e.key === 'Enter' && e.target.id === 'chat-input') { const v = e.target.value; e.target.value = ''; sendChat(v); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.sid) { e.preventDefault(); openSession(e.target.dataset.sid); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.phaseToggle) { e.preventDefault(); e.target.click(); }
    if (e.key === 'Escape') document.querySelectorAll('.overlay.is-open').forEach((o) => { if (o.id !== 'ov-pass' && o.id !== 'ov-setup') o.classList.remove('is-open'); });
  });

  // drag and drop onto the dropzone
  document.addEventListener('dragover', (e) => { const z = e.target.closest('#dropzone'); if (z) { e.preventDefault(); z.classList.add('is-over'); } });
  document.addEventListener('dragleave', (e) => { const z = e.target.closest('#dropzone'); if (z) z.classList.remove('is-over'); });
  document.addEventListener('drop', (e) => { const z = e.target.closest('#dropzone'); if (z) { e.preventDefault(); z.classList.remove('is-over'); onShot(e.dataTransfer.files); } });

  async function init() {
    try {
      await API.init();
      if (API.mode() === 'supabase' && !API.signedIn()) return askAuth();
      S = await API.state();
    } catch (e) {
      if (e.status === 401) { API.signOut(); return askAuth(API.mode() === 'supabase' ? 'Please sign in again.' : 'Wrong passcode, try again.'); }
      if (e.status === 403) { API.signOut(); return askAuth(e.message + ' Sign in with the allowed account.'); }
      document.body.insertAdjacentHTML('afterbegin', '<div class="banner banner--error" style="margin:16px">Can’t reach the Stride server: ' + esc(e.message) + '</div>');
      return;
    }
    const h = location.hash.slice(1);
    if (TABS.includes(h)) tab = h;
    render();
    if (S.profile && S.profile.onboarded === false) openSetup();
  }

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && S && !document.querySelector('.overlay.is-open')) {
      try { S = await API.state(); render(); } catch (e) { /* offline, keep what we have */ }
    }
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  init();
})();
