// ─── import.js — Excel import + text export ────────────────────────────────

// ── Excel Import ──────────────────────────────────────────────────────────────
// Depends on SheetJS (loaded via CDN in index.html)

function parseExcelFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data  = new Uint8Array(e.target.result);
        const wb    = XLSX.read(data, { type: 'array', cellDates: true });
        const ws    = wb.Sheets[wb.SheetNames[0]];
        const rows  = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
        const attacks = convertExcelRows(rows);
        resolve(attacks);
      } catch (err) { reject(err); }
    };
    reader.onerror = () => reject(new Error('Ошибка чтения файла'));
    reader.readAsArrayBuffer(file);
  });
}

// ── Column mapping (0-based) ──────────────────────────────────────────────────
// 0:Дата  1:Время  2:Головная боль  3:Признаки мигрени  4:Менструальный цикл
// 5:Принятые медикаменты  6:Интенсивность  7:Локализация  8:Характер
// 9:Нагрузки  10:Тошнота  11:ФоТофобия  12:ФоНофобия  13:Триггеры
// 14:Начало боли  15:Окончание боли  16:Комментарии

function convertExcelRows(rows) {
  const attacks = [];
  if (!rows.length) return attacks;

  // Skip header row
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 3) continue;
    if (r[2] !== 'Да') continue; // only headache days

    const dateStr = parseExcelDate(r[0]);
    if (!dateStr) continue;

    const intensity  = parseIntensity(r[6]);
    const location   = parseLocation(r[7]);
    const painType   = parsePainType(r[8]);
    const symptoms   = parseSymptoms(r);
    const triggers   = parseTriggers(r);
    const medications = parseMedications(r[5]);
    const startTime  = resolveTime(dateStr, r[14]);
    const endTime    = resolveTime(dateStr, r[15]);
    const notes      = r[16] ? String(r[16]).trim() : '';
    const timeChip   = toTimeChip(r[14]);

    attacks.push({
      date: dateStr,
      startTime,
      endTime: endTime && r[15] !== 'Нет' && r[15] !== 'нет' ? endTime : null,
      timeChip,
      intensity,
      painType,
      locations: location.locations || (location.loc ? [location.loc] : []),
      location:  location.loc,
      side:      location.side,
      symptoms,
      triggers,
      medications,
      notes,
    });
  }
  return attacks;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function parseExcelDate(val) {
  if (!val) return null;
  if (val instanceof Date) {
    return val.toISOString().slice(0,10);
  }
  const s = String(val).trim();
  // YYYY-MM-DD already
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
  // DD.MM.YYYY
  const m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

function parseIntensity(val) {
  if (val === null || val === undefined || val === '') return 5;
  const n = parseInt(String(val));
  return isNaN(n) ? 5 : Math.max(1, Math.min(10, n));
}

const LOC_MAP = {
  'левый глаз':      { loc: 'leftEye',    side: null },
  'правый глаз':     { loc: 'rightEye',   side: null },
  'оба глаза':       { loc: 'bothEyes',   side: null },
  'за глазами':      { loc: 'behindEyes', side: null },
  'глаз':            { loc: 'behindEyes', side: null },
  'переносица':      { loc: 'noseBridge', side: null },
  'нос':             { loc: 'noseBridge', side: null },
  'шея':             { loc: 'neck',       side: null },
  'ухо':             { loc: 'ear',        side: null },
  'вся':             { loc: 'full',       side: null },
  'слева':           { loc: 'temples',    side: 'left' },
  'справа':          { loc: 'temples',    side: 'right' },
  'лоб':             { loc: 'forehead',   side: null },
  'виски':           { loc: 'temples',    side: null },
  'вески':           { loc: 'temples',    side: null },
  'сверху головы':   { loc: 'top',        side: null },
  'сверху':          { loc: 'top',        side: null },
  'темя':            { loc: 'top',        side: null },
  'затылок':         { loc: 'back',       side: null },
  'челюсть':         { loc: 'jaw',        side: null },
  'зубы':            { loc: 'jaw',        side: null },
  'веки':            { loc: 'eyelids',    side: null },
};
function parseLocation(val) {
  if (!val) return { loc: null, locations: [], side: null };

  const s = String(val).toLowerCase().trim();
  const locations = [];
  let side = null;

  for (const [key, mapped] of Object.entries(LOC_MAP)) {
    if (!s.includes(key)) continue;
    if (mapped.loc && !locations.includes(mapped.loc)) locations.push(mapped.loc);
    if (mapped.side && !side) side = mapped.side;
  }

  return { loc: locations[0] || null, locations, side };
}

const LOCATION_NAMES = {
  temples:'Виски', forehead:'Лоб', back:'Затылок', full:'Вся голова', top:'Темя',
  leftEye:'Левый глаз', rightEye:'Правый глаз', bothEyes:'Оба глаза', behindEyes:'За глазами',
  eyelids:'Веки', noseBridge:'Переносица', jaw:'Челюсть', neck:'Шея', ear:'Ухо'
};
const SIDE_NAMES = { left:'слева', right:'справа', both:'с обеих сторон' };
function formatLocationReport(a) {
  const locations = Array.isArray(a.locations)
    ? a.locations
    : a.location
      ? [a.location]
      : [];

  const loc = [...new Set(locations)]
    .map(item => LOCATION_NAMES[item] || item)
    .filter(Boolean)
    .join(', ');

  const side = SIDE_NAMES[a.side] || '';
  return [loc, side].filter(Boolean).join(' · ');
}

const PAIN_MAP = {
  'ныла':         'aching',
  'распирала':    'bursting',
  'давила':       'pressing',
  'пульсировала': 'throbbing',
  'сжимала':      'squeezing',
  'пронзала':     'sharp',
};
function parsePainType(val) {
  if (!val) return null;
  const s = String(val).toLowerCase().trim();
  for (const [key, mapped] of Object.entries(PAIN_MAP)) {
    if (s.includes(key)) return mapped;
  }
  return null;
}

function parseSymptoms(r) {
  const s = {};
  if (r[10] === 'Да') s.nausea       = true;
  if (r[11] === 'Да') s.photophobia  = true;
  if (r[12] === 'Да') s.phonophobia  = true;
  if (r[3]  === 'Да') s.aura         = true;   // Признаки мигрени
  if (r[4]  === 'Да') s.menstruation = true;   // Менструальный цикл
  return s;
}

const TRIG_TEXT_MAP = {
  'алкоголь': 'alcohol',
  'кальян':   'hookah',
  'стресс':   'stress',
  'погода':   'weather',
  'голод':    'hunger',
  'запах':    'smell',
  'экран':    'screen',
  'кофе':     'caffeine',
  'шум':      'noise',
};
function parseTriggers(r) {
  const t = {};
  if (r[9] === 'Да') t.physActivity = true; // Нагрузки
  const txt = r[13] ? String(r[13]).toLowerCase() : '';
  if (txt) {
    for (const [key, val] of Object.entries(TRIG_TEXT_MAP)) {
      if (txt.includes(key)) t[val] = true;
    }
  }
  return t;
}

// Med format: "Ибупрофен 400, 2 таблетки, Помогло"
const EFF_MAP = { 'помогло': 9, 'немного помогло': 6, 'не помогло': 2, 'не': 2 };
function parseMedications(val) {
  if (!val || val === 'Нет' || val === 'нет') return [];
  const s = String(val).trim();
  const parts = s.split(',').map(p => p.trim());
  const name = parts[0] || '';
  const dose = parts[1] || '';
  let effectiveness = 5;
  const effStr = (parts[2] || '').toLowerCase();
  for (const [key, eff] of Object.entries(EFF_MAP)) {
    if (effStr.includes(key)) { effectiveness = eff; break; }
  }
  if (!name) return [];
  return [{ name, dose, qty: '', effectiveness }];
}

// "Утром" → "08:00" etc.
const TIME_PERIOD_MAP = {
  'утром':   '08:00',
  'днём':    '13:00',
  'вечером': '19:00',
  'ночью':   '02:00',
};
function resolveTime(dateStr, val) {
  if (!val || val === 'Нет' || val === 'нет') return null;
  const s = String(val).trim().toLowerCase();
  const mapped = TIME_PERIOD_MAP[s];
  if (mapped) return `${dateStr}T${mapped}`;
  // HH:MM
  if (/^\d{1,2}:\d{2}$/.test(val)) return `${dateStr}T${String(val).padStart(5,'0')}`;
  return null;
}
function toTimeChip(val) {
  if (!val) return null;
  const s = String(val).trim().toLowerCase();
  const chipMap = { 'утром':'morning', 'днём':'afternoon', 'вечером':'evening', 'ночью':'night' };
  return chipMap[s] || null;
}

// ── Export / Report ───────────────────────────────────────────────────────────
const REPORT_TRIGGER_NAMES = {
  stress:'Стресс', lessSleep:'Мало сна', moreSleep:'Много сна',
  hunger:'Голод', weather:'Погода', smell:'Запахи', noise:'Шум',
  screen:'Экран', physActivity:'Физ. нагрузка',
  alcohol:'Алкоголь', caffeine:'Кофеин', hookah:'Кальян'
};
const REPORT_SYMPTOM_NAMES = {
  nausea:'Тошнота', vomiting:'Рвота', photophobia:'Светобоязнь',
  phonophobia:'Звукобоязнь', aura:'Зрит. мигрень', dizziness:'Головокружение',
  menstruation:'Менструальный цикл', numbness:'Онемение', weakness:'Слабость'
};
const REPORT_MONTHS = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];

// Все цифры отчёта считаются здесь; текст, карточка и печать берут их отсюда
function buildReportData(attacks) {
  const ts = a => new Date(a.startTime || a.date);
  const sorted = [...attacks].sort((a,b) => ts(a) - ts(b));
  const first  = ts(sorted[0]);
  const last   = ts(sorted[sorted.length-1]);
  const now    = new Date();
  const last30 = attacks.filter(a => (now - ts(a)) < 30*86400000).length;
  const last90 = attacks.filter(a => (now - ts(a)) < 90*86400000).length;

  const byMonth = {};
  attacks.forEach(a => {
    const key = (a.startTime||a.date||'').slice(0,7);
    (byMonth[key] = byMonth[key] || []).push(a);
  });
  const months = Object.entries(byMonth)
    .sort(([a],[b]) => a.localeCompare(b))
    .slice(-12)
    .map(([key, arr]) => {
      const [y,m] = key.split('-');
      return {
        label: `${REPORT_MONTHS[+m-1]} ${y}`,
        short: REPORT_MONTHS[+m-1],
        days:  new Set(arr.map(a => (a.startTime||a.date||'').slice(0,10))).size,
        max:   Math.max(...arr.map(a => a.intensity||0)),
      };
    });

  const levels = { low:0, mid:0, high:0 };
  attacks.forEach(a => {
    const v = a.intensity || 0;
    levels[v <= 3 ? 'low' : v <= 6 ? 'mid' : 'high']++;
  });

  const triggers  = calcTriggerRisk(attacks);
  const symptFreq = calcSymptomFreq(attacks);

  const locationFreq = {};
  attacks.forEach(a => {
    const locations = Array.isArray(a.locations) ? a.locations : (a.location ? [a.location] : []);
    [...new Set(locations.filter(Boolean))].forEach(loc => {
      if (!locationFreq[loc]) locationFreq[loc] = { count: 0, pct: 0, label: LOCATION_NAMES[loc] || loc };
      locationFreq[loc].count++;
    });
  });
  Object.values(locationFreq).forEach(v => { v.pct = Math.round(v.count / attacks.length * 100); });

  const recent = [...attacks].sort((a,b) => ts(b) - ts(a)).slice(0,5).map(a => ({
    date: ts(a),
    intensity: a.intensity || 0,
    location: formatLocationReport(a),
    triggers: Object.entries(a.triggers||{}).filter(([,v]) => v).map(([k]) => REPORT_TRIGGER_NAMES[k] || k),
  }));

  return {
    first, last, now,
    total: attacks.length,
    daysSpan: Math.max(1, Math.ceil((last - first) / 86400000) + 1),
    last30, last90,
    form: last30 >= 15 ? { level:'high', text:'Хроническая мигрень (≥15 в месяц)' }
        : last30 >= 8  ? { level:'mid',  text:'Частая мигрень (≥8 в месяц)' }
        :                { level:'low',  text:'Эпизодическая форма' },
    avgInt: calcAvgIntensity(attacks).toFixed(1),
    avgDur: calcAvgDuration(attacks),
    levels, months,
    triggers: Object.entries(triggers).filter(([k,v]) => v >= 30 && k !== 'poorSleep')
      .sort(([,a],[,b]) => b-a).slice(0,4).map(([k,v]) => ({ label: REPORT_TRIGGER_NAMES[k] || k, pct: v })),
    symptoms: Object.entries(symptFreq).filter(([,v]) => v.pct >= 20)
      .sort(([,a],[,b]) => b.pct-a.pct).slice(0,5).map(([k,v]) => ({ label: REPORT_SYMPTOM_NAMES[k] || k, pct: v.pct })),
    locations: Object.values(locationFreq).sort((a,b) => b.pct-a.pct).slice(0,5),
    meds: calcMedEffectiveness(attacks).slice(0,5),
    recent,
  };
}

const reportFmtDate  = d => d.toLocaleDateString('ru-RU', { day:'numeric', month:'long', year:'numeric' });
const reportFmtShort = d => d.toLocaleDateString('ru-RU', { day:'numeric', month:'long' });
const reportFmtDur   = m => { const h = Math.floor(m/60), min = m%60; return `${h>0 ? h+' ч ' : ''}${min} мин`; };

// Текст для «Поделиться» и «Скопировать»: без псевдографики, читается в любом мессенджере
function generateReport(attacks) {
  if (!attacks.length) return 'Нет данных для отчёта.';
  const d = buildReportData(attacks);
  const L = [];
  L.push('ДНЕВНИК ГОЛОВНОЙ БОЛИ — МИГРИ', '');
  L.push('📅 Период наблюдения', `${reportFmtDate(d.first)} — ${reportFmtDate(d.last)}`,
         `Всего: ${d.total} приступов за ${d.daysSpan} дн.`, '');
  L.push('📊 Частота', `За 30 дней: ${d.last30}`, `За 90 дней: ${d.last90}`,
         `${d.form.level === 'low' ? '✅' : '⚠️'} ${d.form.text}`, '');
  L.push('💢 Интенсивность', `Средняя: ${d.avgInt}/10`);
  if (d.avgDur) L.push(`Средняя длительность: ${reportFmtDur(d.avgDur)}`);
  L.push(`Слабые (1–3): ${d.levels.low} · средние (4–6): ${d.levels.mid} · сильные (7–10): ${d.levels.high}`, '');
  if (d.months.length) {
    L.push('📆 По месяцам');
    d.months.forEach(m => L.push(`${m.label}: ${m.days} дн. боли, макс. ${m.max}/10`));
    L.push('');
  }
  const list = (title, arr, fmt) => { if (arr.length) { L.push(title); arr.forEach(x => L.push('• ' + fmt(x))); L.push(''); } };
  list('⚡ Основные триггеры', d.triggers,  t => `${t.label}: ${t.pct}% приступов`);
  list('😣 Частые симптомы',   d.symptoms,  t => `${t.label}: ${t.pct}% приступов`);
  list('📍 Где чаще болит',    d.locations, t => `${t.label}: ${t.pct}% приступов`);
  list('💊 Препараты',         d.meds,      m => `${m.name}: ${m.uses} раз, помогает в ${m.eff}%`);
  list('🕐 Последние приступы', d.recent.slice(0,3), r =>
    `${reportFmtShort(r.date)}: ${r.intensity}/10` +
    (r.location ? `, зона: ${r.location}` : '') +
    (r.triggers.length ? `, триггеры: ${r.triggers.join(', ')}` : ''));
  L.push(`Сформировано: ${reportFmtDate(d.now)}`,
         'Мигри — дневник для самонаблюдения. Отчёт для лечащего врача, не диагноз.');
  return L.join('\n');
}

// Короткая версия для ссылок с лимитом длины (t.me/share ≈ 4 КБ URL): главное, без списков приступов
function generateReportShort(attacks) {
  if (!attacks.length) return 'Нет данных для отчёта.';
  const d = buildReportData(attacks);
  const L = [
    'Дневник головной боли — Мигри',
    `${reportFmtDate(d.first)} — ${reportFmtDate(d.last)}: ${d.total} приступов`,
    `За 30 дней: ${d.last30} · за 90 дней: ${d.last90}`,
    d.form.text,
    `Сила в среднем ${d.avgInt}/10` + (d.avgDur ? `, длительность ${reportFmtDur(d.avgDur)}` : ''),
  ];
  if (d.triggers.length) L.push('Триггеры: ' + d.triggers.slice(0,3).map(t => `${t.label} ${t.pct}%`).join(', '));
  if (d.meds.length)     L.push('Препараты: ' + d.meds.slice(0,3).map(m => `${m.name} (помогает в ${m.eff}%)`).join(', '));
  return L.join('\n');
}

// Карточка отчёта для окна и печати (PDF)
function renderReportHTML(attacks) {
  const d = buildReportData(attacks);
  const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
  const lvl = v => v >= 7 ? 'high' : v >= 4 ? 'mid' : 'low';
  const bars = (arr, cls = '') => arr.map(x => `
      <div class="rp-bar-row">
        <span class="rp-bar-label">${esc(x.label)}</span>
        <span class="rp-bar-track"><span class="rp-bar-fill ${cls}" style="width:${Math.max(4, x.pct)}%"></span></span>
        <span class="rp-bar-val">${x.pct}%</span>
      </div>`).join('');
  const section = (icon, title, body) => body ? `
    <section class="rp-section"><h3 class="rp-h">${icon} ${title}</h3>${body}</section>` : '';
  const maxDays = Math.max(1, ...d.months.map(m => m.days));
  const pct = n => Math.round(n / Math.max(1, d.total) * 100);

  return `
  <div class="rp">
    <header class="rp-head">
      <img src="icons/logo-shark.png" alt="" class="rp-logo">
      <div>
        <div class="rp-kicker">Дневник головной боли · Мигри</div>
        <div class="rp-period">${reportFmtDate(d.first)} — ${reportFmtDate(d.last)}</div>
      </div>
    </header>

    <div class="rp-form rp-form-${d.form.level}">${d.form.level === 'low' ? '✓' : '!'} ${d.form.text}</div>

    <div class="rp-stats">
      <div class="rp-stat"><b>${d.total}</b><span>приступов<br>за ${d.daysSpan} дн.</span></div>
      <div class="rp-stat"><b>${d.last30}</b><span>за последние<br>30 дней</span></div>
      <div class="rp-stat"><b>${d.avgInt}</b><span>средняя сила<br>из 10</span></div>
      <div class="rp-stat"><b>${d.avgDur ? reportFmtDur(d.avgDur) : '—'}</b><span>средняя<br>длительность</span></div>
    </div>

    ${section('💢', 'Сила приступов', `
      <div class="rp-levels">
        <span class="rp-lvl low"  style="flex:${d.levels.low}"></span>
        <span class="rp-lvl mid"  style="flex:${d.levels.mid}"></span>
        <span class="rp-lvl high" style="flex:${d.levels.high}"></span>
      </div>
      <div class="rp-legend">
        <span><i class="low"></i>слабые 1–3 · ${pct(d.levels.low)}%</span>
        <span><i class="mid"></i>средние 4–6 · ${pct(d.levels.mid)}%</span>
        <span><i class="high"></i>сильные 7–10 · ${pct(d.levels.high)}%</span>
      </div>`)}

    ${section('📆', 'Дни с болью по месяцам', d.months.length > 1 ? `
      <div class="rp-months">${d.months.map(m => `
        <div class="rp-month" title="${esc(m.label)}: ${m.days} дн., макс. ${m.max}/10">
          <span class="rp-month-val">${m.days}</span>
          <span class="rp-month-col"><span class="${lvl(m.max)}" style="height:${Math.round(m.days/maxDays*100)}%"></span></span>
          <span class="rp-month-lbl">${m.short}</span>
        </div>`).join('')}
      </div>` : '')}

    ${section('⚡', 'Основные триггеры', d.triggers.length ? bars(d.triggers, 'warm') : '')}
    ${section('😣', 'Частые симптомы', d.symptoms.length ? bars(d.symptoms) : '')}
    ${section('📍', 'Где чаще болит', d.locations.length ? bars(d.locations, 'cool') : '')}

    ${section('💊', 'Препараты', d.meds.length ? `
      <table class="rp-table">
        <tr><th>Препарат</th><th>Приёмов</th><th>Помогает</th></tr>
        ${d.meds.map(m => `<tr><td>${esc(m.name)}</td><td>${m.uses}</td>
          <td><span class="rp-eff ${m.eff >= 60 ? 'good' : m.eff >= 30 ? 'mid' : 'bad'}">${m.eff}%</span></td></tr>`).join('')}
      </table>` : '')}

    ${section('🕐', 'Последние приступы', `
      <ul class="rp-recent">${d.recent.map(r => `
        <li>
          <span class="rp-int ${lvl(r.intensity)}">${r.intensity}</span>
          <span class="rp-recent-body">
            <b>${reportFmtShort(r.date)}</b>
            ${r.location ? `<span>${esc(r.location)}</span>` : ''}
            ${r.triggers.length ? `<span class="rp-dim">${esc(r.triggers.join(', '))}</span>` : ''}
          </span>
        </li>`).join('')}
      </ul>`)}

    <footer class="rp-foot">Сформировано ${reportFmtDate(d.now)} · Мигри — дневник для самонаблюдения.<br>Отчёт для лечащего врача, не диагноз.</footer>
  </div>`;
}
