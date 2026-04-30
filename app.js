// ─── State ─────────────────────────────────────────────────────────────────
let allAttacks = [];
let calMonth, calYear;
let selectedPills  = {};
let selectedChip   = null; // active time chip key
let medRowCount    = 0;
let editingAttackId = null;
let editingAttackOriginal = null;

const MONTHS_RU  = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const INTENSITY_EMOJI = { 1:'😌', 2:'🙂', 3:'😶', 4:'😕', 5:'😐', 6:'😣', 7:'😖', 8:'😩', 9:'😫', 10:'🤯' };
const SYMPTOM_LABEL = {
  nausea:'Тошнота', vomiting:'Рвота', photophobia:'Свет', phonophobia:'Звук',
  aura:'Зрит. мигрень', dizziness:'Головокружение', numbness:'Онемение',
  weakness:'Слабость', menstruation:'Менструация'
};
const TRIGGER_LABEL = {
  stress:'Стресс', lessSleep:'Мало сна', moreSleep:'Много сна', poorSleep:'Недосып',
  hunger:'Голод', weather:'Погода', smell:'Запахи', noise:'Шум',
  runnyNose:'Насморк', screen:'Экран', physActivity:'Физ. нагрузка',
  alcohol:'Алкоголь', caffeine:'Кофеин', hookah:'Кальян'
};

const LOCATION_LABEL = {
  temples:'Виски', forehead:'Лоб', back:'Затылок', full:'Вся голова', top:'Темя',
  leftEye:'Левый глаз', rightEye:'Правый глаз', bothEyes:'Оба глаза', behindEyes:'За глазами',
  eyelids:'Веки', noseBridge:'Переносица', jaw:'Челюсть', neck:'Шея', ear:'Ухо'
};
const SIDE_LABEL = { left:'слева', right:'справа', both:'с обеих сторон' };
function normalizeLocations(attackOrLocations) {
  const raw = Array.isArray(attackOrLocations)
    ? attackOrLocations
    : Array.isArray(attackOrLocations?.locations)
      ? attackOrLocations.locations
      : attackOrLocations?.location
        ? [attackOrLocations.location]
        : [];

  return [...new Set(raw.filter(Boolean))];
}

function formatLocation(locationOrAttack, side = null) {
  const locations = Array.isArray(locationOrAttack) || typeof locationOrAttack === 'object'
    ? normalizeLocations(locationOrAttack)
    : normalizeLocations([locationOrAttack]);

  const locText = locations
    .map(loc => LOCATION_LABEL[loc] || loc)
    .filter(Boolean)
    .join(', ');

  const sideValue = typeof locationOrAttack === 'object' && !Array.isArray(locationOrAttack)
    ? locationOrAttack.side
    : side;

  const sideText = sideValue ? SIDE_LABEL[sideValue] : '';
  return [locText, sideText].filter(Boolean).join(' · ');
}

function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function setSheetMode(mode = 'create') {
  const isEdit = mode === 'edit';
  const title = document.querySelector('.sheet-title');
  const subtitle = document.querySelector('.sheet-subtitle');
  const submitText = document.querySelector('#attackForm .submit-btn span');

  if (title) {
    title.innerHTML = isEdit
      ? 'Редактируем приступ <img src="icons/logo.png" alt="🧠" class="icon-sheet">'
      : 'Поделись с Мигри <img src="icons/logo.png" alt="🧠" class="icon-sheet">';
  }
  if (subtitle) {
    subtitle.textContent = isEdit
      ? 'Поправь данные — аналитика пересчитается автоматически'
      : 'Расскажи о приступе — я помогу собрать данные для врача';
  }
  if (submitText) submitText.textContent = isEdit ? 'Сохранить изменения' : 'Сохранить запись';
}

// Time chip → computed time (hours offset from now, or fixed hour)
const CHIP_MAP = {
  morning:   { label:'Утром',       fixedHour: 8  },
  afternoon: { label:'Днём',        fixedHour: 13 },
  evening:   { label:'Вечером',     fixedHour: 19 },
  night:     { label:'Ночью',       fixedHour: 2  },
  ago1:      { label:'1–2 ч назад', offsetMin: 90  },
  ago3:      { label:'3–4 ч назад', offsetMin: 210 },
  ago5:      { label:'5+ ч назад',  offsetMin: 300 },
};

// ─── Init ───────────────────────────────────────────────────────────────────
async function init() {
  try {
    await openDB();
    allAttacks = await getAllAttacks();
  } catch (e) {
    console.error('DB:', e);
    allAttacks = [];
  }
  const now = new Date();
  calMonth = now.getMonth();
  calYear  = now.getFullYear();

  initTheme();
  initMedRows();
  setDefaultDate();
  renderAll();
  setupListeners();
  initEasterEgg();
  registerSW();
}

function renderAll() {
  renderCalendar();
  renderStats();
  renderLastAttack();
  renderWeekCards();
  renderTimeOfDay();
  renderMedications();
  renderInsights();
}

// ─── Theme ──────────────────────────────────────────────────────────────────
function initTheme() {
  const saved = localStorage.getItem('migry_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeIcon(saved);
}
function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('migry_theme', next);
  updateThemeIcon(next);
}
function updateThemeIcon(theme) {
  const btn = document.getElementById('themeToggle');
  btn.querySelector('.icon-sun').style.display  = theme === 'dark'  ? 'block' : 'none';
  btn.querySelector('.icon-moon').style.display = theme === 'light' ? 'block' : 'none';
}

// ─── Calendar ───────────────────────────────────────────────────────────────
function renderCalendar() {
  document.getElementById('calendarTitle').textContent = `${MONTHS_RU[calMonth]} ${calYear}`;

  const firstDay = new Date(calYear, calMonth, 1);
  const lastDay  = new Date(calYear, calMonth + 1, 0);
  const grid     = document.getElementById('calendarGrid');

  // attack map: day → max intensity
  const attackMap = {};
  allAttacks.forEach(a => {
    const d = new Date(a.startTime || a.date);
    if (d.getMonth() === calMonth && d.getFullYear() === calYear) {
      const key = d.getDate();
      attackMap[key] = Math.max(attackMap[key] || 0, a.intensity || 0);
    }
  });

  let dow = firstDay.getDay();
  if (dow === 0) dow = 7;
  dow--;

  const today = new Date();
  const todayStr = localDateStr(today);
  let html = '';
  for (let i = 0; i < dow; i++) html += '<div class="cal-cell empty"></div>';

  for (let d = 1; d <= lastDay.getDate(); d++) {
    const dateStr = `${calYear}-${String(calMonth+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    const isToday = dateStr === todayStr;
    const intensity = attackMap[d] || 0;
    let ic = '';
    if (intensity > 0) ic = intensity <= 3 ? 'low' : intensity <= 6 ? 'mid' : 'high';

    html += `<div class="cal-cell${isToday ? ' today' : ''}${intensity ? ' has-attack' : ''}" data-intensity="${ic}" data-date="${dateStr}">
      <span class="cal-day">${d}</span>
      ${intensity ? '<span class="cal-dot"></span>' : ''}
    </div>`;
  }
  grid.innerHTML = html;

  grid.querySelectorAll('.cal-cell[data-date]').forEach(cell => {
    cell.addEventListener('click', () => {
      const dateStr = cell.dataset.date;
      const attacks = allAttacks.filter(a => (a.startTime || a.date || '').startsWith(dateStr));

      if (attacks.length === 0) {
        // Empty day → open sheet pre-filled with that date
        openSheet(dateStr);
      } else {
        // Has attacks → show detail modal with "+ Add" button
        showDayModal(attacks, dateStr, true);
      }
    });
  });
}

// ─── Stats ──────────────────────────────────────────────────────────────────
function renderStats() {
  const now    = new Date();
  const last30 = allAttacks.filter(a => (now - new Date(a.startTime || a.date)) < 30 * 86400000);
  const days   = allAttacks.length
    ? Math.max(1, Math.ceil((now - new Date(Math.min(...allAttacks.map(a => new Date(a.startTime||a.date||now))))) / 86400000) + 1)
    : 30;
  const avgInt  = last30.length ? calcAvgIntensity(last30).toFixed(1) : '—';
  const daysFree = last30.length ? calcDaysFree(last30, Math.min(30, days)) : '—';

  document.getElementById('statFreq').textContent         = last30.length || '—';
  document.getElementById('statAvgIntensity').textContent = avgInt;
  document.getElementById('statDaysFree').textContent     = daysFree;
}

// ─── Last Attack ─────────────────────────────────────────────────────────────
function renderLastAttack() {
  const card = document.getElementById('lastAttackCard');
  if (!allAttacks.length) {
    card.innerHTML = `<div class="empty-state"><span class="empty-icon">✨</span><p>Нет записей — нажми «Записать приступ»!</p></div>`;
    card.onclick = null;
    return;
  }
  const a = [...allAttacks].sort((x,y) => new Date(y.startTime||y.date) - new Date(x.startTime||x.date))[0];
  const dt = new Date(a.startTime || a.date);
  const ago = timeAgo(dt);
  const intLevel = a.intensity <= 3 ? 'low' : a.intensity <= 6 ? 'medium' : 'high';
  const intLabel = { low:'Слабая', medium:'Средняя', high:'Сильная' }[intLevel];
  const symptoms = Object.entries(a.symptoms || {}).filter(([,v])=>v).map(([k])=>SYMPTOM_LABEL[k]).filter(Boolean);
  const triggers = Object.entries(a.triggers || {}).filter(([,v])=>v).map(([k])=>TRIGGER_LABEL[k]).filter(Boolean);
  const locationText = formatLocation(a);
  let dur = '';
  if (a.endTime && a.startTime) {
    const m = Math.round((new Date(a.endTime) - new Date(a.startTime)) / 60000);
    dur = m >= 60 ? `${Math.floor(m/60)} ч ${m%60} мин` : `${m} мин`;
  }
  const medName = a.medications?.[0]?.name || '';

  card.innerHTML = `
    <div class="la-header">
      <div><div class="la-date">${formatDate(dt)}</div><div class="la-ago">${ago}</div></div>
      <span class="la-badge ${intLevel}">${intLabel} · ${a.intensity}/10</span>
    </div>
    <div class="la-intensity-bar"><div class="la-intensity-fill" style="width:${(a.intensity/10)*100}%"></div></div>
    ${locationText ? `<div class="la-tags"><span class="la-tag">📍 ${locationText}</span></div>` : ''}
    ${symptoms.length ? `<div class="la-tags">${symptoms.map(s=>`<span class="la-tag">😣 ${s}</span>`).join('')}</div>` : ''}
    ${triggers.length ? `<div class="la-tags">${triggers.map(t=>`<span class="la-tag">⚡ ${t}</span>`).join('')}</div>` : ''}
    <div class="la-meta">
      ${dur ? `<span class="la-meta-item">⏱ ${dur}</span>` : ''}
      ${medName ? `<span class="la-meta-item">💊 ${medName}</span>` : ''}
    </div>`;
  card.style.cursor = 'pointer';
  card.onclick = () => showDayModal([a], (a.startTime||a.date||'').slice(0,10), false);
}

// ─── Week Cards ──────────────────────────────────────────────────────────────
function renderWeekCards() {
  const container = document.getElementById('weekCards');
  const today = new Date(); today.setHours(0,0,0,0);
  const dow = today.getDay() === 0 ? 6 : today.getDay() - 1;
  const monday = new Date(today); monday.setDate(today.getDate() - dow);
  const DAYS = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
  let html = '';

  for (let i = 0; i < 7; i++) {
    const d = new Date(monday); d.setDate(monday.getDate() + i);
    const dateStr  = localDateStr(d);
    const isToday  = d.getTime() === today.getTime();
    const isFuture = d > today;
    const dayAttacks = allAttacks.filter(a => (a.startTime||a.date||'').startsWith(dateStr));
    const maxInt = dayAttacks.length ? Math.max(...dayAttacks.map(a=>a.intensity||0)) : 0;
    let dotClass = 'empty';
    if (!isFuture && dayAttacks.length === 0) dotClass = 'ok';
    else if (maxInt > 0) dotClass = maxInt <= 3 ? 'low' : maxInt <= 6 ? 'mid' : 'high';

    html += `<div class="week-card${isToday ? ' today-card' : ''}" data-date="${dateStr}">
      <span class="wc-day">${DAYS[i]}</span>
      <span class="wc-num">${d.getDate()}</span>
      <span class="wc-dot ${dotClass}"></span>
    </div>`;
  }
  container.innerHTML = html;
  container.querySelectorAll('.week-card').forEach(card => {
    card.addEventListener('click', () => {
      const date    = card.dataset.date;
      const attacks = allAttacks.filter(a => (a.startTime||a.date||'').startsWith(date));
      if (attacks.length) showDayModal(attacks, date, false);
    });
  });
}

// ─── Time of Day ─────────────────────────────────────────────────────────────
function renderTimeOfDay() {
  if (!allAttacks.length) return;
  const tod = calcTOD(allAttacks);
  const max = Math.max(...Object.values(tod), 1);
  const labels = { morning:'Утро', afternoon:'День', evening:'Вечер', night:'Ночь' };
  const icons  = { morning:'🌅', afternoon:'☀️', evening:'🌆', night:'🌙' };
  let html = '';
  Object.entries(tod).forEach(([key, count]) => {
    html += `<div class="tod-bar-wrap">
      <span class="tod-count">${count}</span>
      <div class="tod-bar-track"><div class="tod-bar-fill" style="height:${Math.round((count/max)*100)}%"></div></div>
      <span class="tod-label">${icons[key]}</span>
      <span class="tod-label">${labels[key]}</span>
    </div>`;
  });
  const maxEntry = Object.entries(tod).sort(([,a],[,b])=>b-a)[0];
  const todNames = { morning:'утром', afternoon:'днём', evening:'вечером', night:'ночью' };
  document.getElementById('todChart').innerHTML = html;
  document.getElementById('todInsight').textContent = maxEntry[1] > 0
    ? `Чаще всего приступы начинаются ${todNames[maxEntry[0]]}.`
    : 'Запишите несколько приступов, чтобы увидеть паттерн';
}

// ─── Medications ──────────────────────────────────────────────────────────────
function renderMedications() {
  const card = document.getElementById('medicationCard');
  const meds = calcMedEffectiveness(allAttacks);
  if (!meds.length) {
    card.innerHTML = `<div class="empty-state"><span class="empty-icon">💊</span><p>Добавьте данные о лекарствах при записи приступа</p></div>`;
    return;
  }
  card.innerHTML = `<div class="med-list">${meds.slice(0,5).map(m=>`
    <div class="med-item">
      <div class="med-row"><span class="med-name">${m.name}</span><span class="med-meta">${m.uses} раз · ${m.eff}%</span></div>
      <div class="med-bar-track"><div class="med-bar-fill" style="width:${m.eff}%"></div></div>
    </div>`).join('')}</div>`;
}

// ─── Insights ────────────────────────────────────────────────────────────────
function renderInsights() {
  const container  = document.getElementById('insightsList');
  const now        = new Date();
  const daysTracked = allAttacks.length
    ? Math.ceil((now - new Date(Math.min(...allAttacks.map(a=>new Date(a.startTime||a.date||now))))) / 86400000) + 1
    : 0;

  if (daysTracked < 7 || allAttacks.length < 2) {
    const p = Math.min(daysTracked, 7);
    container.innerHTML = `<div class="glass-card insight-placeholder">
      <span class="insight-icon">🔮</span>
      <p>Инсайты появятся после 7 дней записей</p>
      <div class="progress-track"><div class="progress-bar" style="width:${(p/7)*100}%"></div></div>
      <span class="progress-label">${p}/7 дней</span>
    </div>`;
    return;
  }

  const insights = generateInsights(allAttacks, daysTracked);
  container.innerHTML = `<div class="insight-cards">${insights.map((ins,i)=>`
    <div class="insight-card ${ins.type}" style="animation-delay:${i*60}ms">
      <div class="insight-icon-wrap">${ins.icon}</div>
      <div class="insight-body">
        <div class="insight-title">${ins.title}</div>
        <div class="insight-text">${ins.text}</div>
      </div>
    </div>`).join('')}</div>
  <p class="disclaimer" style="margin-top:8px">⚕️ Только для самоанализа. Не замена врачу.</p>`;
}

// ─── Bottom Sheet ─────────────────────────────────────────────────────────────
function openSheet(presetDate = null, attackToEdit = null) {
  if (attackToEdit) {
    fillAttackForm(attackToEdit);
    setSheetMode('edit');
  } else {
    editingAttackId = null;
    editingAttackOriginal = null;
    resetForm({ keepClosed: true });
    setSheetMode('create');

    if (presetDate) document.getElementById('startDate').value = presetDate;
    else setDefaultDate();
  }

  document.getElementById('bottomSheet').classList.add('open');
  document.getElementById('sheetOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}

function openEditSheet(id) {
  const attack = allAttacks.find(a => Number(a.id) === Number(id));
  if (!attack) { showToast('Запись не найдена'); return; }
  closeDayModal();
  openSheet(null, attack);
}

function closeSheet() {
  document.getElementById('bottomSheet').classList.remove('open');
  document.getElementById('sheetOverlay').classList.remove('open');
  document.body.style.overflow = '';
}

// ─── Time chip helpers ────────────────────────────────────────────────────────
function computeChipTime(chipKey) {
  const now = new Date();
  const cfg = CHIP_MAP[chipKey];
  if (!cfg) return null;

  if (cfg.offsetMin !== undefined) {
    return new Date(now.getTime() - cfg.offsetMin * 60000);
  }
  // Fixed hour — use today (or yesterday for night/early morning)
  const dt = new Date(now);
  dt.setHours(cfg.fixedHour, 0, 0, 0);
  // If fixedHour is in the future and we pick "Ночью", move to yesterday
  if (chipKey === 'night' && dt > now) dt.setDate(dt.getDate() - 1);
  return dt;
}

function formatTime(dt) {
  return dt.toLocaleTimeString('ru-RU', { hour:'2-digit', minute:'2-digit' });
}

// ─── Medication rows ──────────────────────────────────────────────────────────
function initMedRows() {
  medRowCount = 0;
  document.getElementById('medRows').innerHTML = '';
  addMedRow();
}

function addMedRow() {
  medRowCount++;
  const id  = medRowCount;
  const row = document.createElement('div');
  row.className  = 'med-row-item';
  row.dataset.id = id;
  row.innerHTML  = `
    <input type="text"  class="glass-input med-inp" placeholder="Ибупрофен"  data-field="name"  data-rowid="${id}">
    <input type="text"  class="glass-input med-inp" placeholder="400 мг"     data-field="dose"  data-rowid="${id}">
    <input type="text"  class="glass-input med-inp" placeholder="1 таб"      data-field="qty"   data-rowid="${id}">
    ${id > 1 ? `<button type="button" class="med-remove-btn" onclick="removeMedRow(${id})" aria-label="Удалить">✕</button>` : ''}
  `;
  document.getElementById('medRows').appendChild(row);
}

function removeMedRow(id) {
  document.querySelector(`.med-row-item[data-id="${id}"]`)?.remove();
}

function getMedications() {
  const rows = document.querySelectorAll('.med-row-item');
  const rawMeds = [];
  rows.forEach(row => {
    const name = row.querySelector('[data-field="name"]').value.trim();
    const dose = row.querySelector('[data-field="dose"]').value.trim();
    const qty  = row.querySelector('[data-field="qty"]').value.trim();
    if (name) rawMeds.push({ name, dose, qty });
  });
  if (!rawMeds.length) return [];

  const totalEff   = +document.getElementById('medEffSlider').value;
  // Divide the effectiveness score equally across all meds in this record
  const effPerMed  = rawMeds.length > 1 ? +(totalEff / rawMeds.length).toFixed(1) : totalEff;

  return rawMeds.map(m => ({ ...m, effectiveness: effPerMed }));
}

function setMedications(medications = []) {
  medRowCount = 0;
  document.getElementById('medRows').innerHTML = '';

  const meds = medications.length ? medications : [{}];
  meds.forEach(m => {
    addMedRow();
    const row = document.querySelector('.med-row-item[data-id="' + medRowCount + '"]');
    if (!row) return;
    row.querySelector('[data-field="name"]').value = m.name || '';
    row.querySelector('[data-field="dose"]').value = m.dose || '';
    row.querySelector('[data-field="qty"]').value = m.qty || '';
  });

  const avgEff = medications.length
    ? Math.round(medications.reduce((sum, m) => sum + (Number(m.effectiveness) || 5), 0) / medications.length)
    : 5;
  document.getElementById('medEffSlider').value = avgEff;
  document.getElementById('medEffValue').textContent = String(avgEff);
}

// ─── Form default / reset ─────────────────────────────────────────────────────
function localDateStr(dt) {
  // Returns YYYY-MM-DD in LOCAL timezone (fixes UTC-off-by-one at night)
  const d = dt || new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function setDefaultDate() {
  document.getElementById('startDate').value = localDateStr();
}

function getCheckedValues(name) {
  const result = {};
  document.querySelectorAll(`input[name="${name}"]:checked`).forEach(el => { result[el.value] = true; });
  return result;
}

function fillAttackForm(attack) {
  editingAttackId = attack.id;
  editingAttackOriginal = { ...attack };

  document.getElementById('attackForm').reset();
  document.getElementById('startDate').value = (attack.date || attack.startTime || localDateStr()).slice(0, 10);
  document.getElementById('endDate').value = attack.endTime ? attack.endTime.slice(0, 10) : '';

  const intensity = Number(attack.intensity) || 5;
  document.getElementById('intensitySlider').value = intensity;
  document.getElementById('intensityValue').textContent = String(intensity);
  document.getElementById('intensityEmoji').textContent = INTENSITY_EMOJI[intensity] || '😐';
  document.getElementById('attackNotes').value = attack.notes || '';

  selectedPills = {
    painType: attack.painType || null,
    location: normalizeLocations(attack),
    side: attack.side || null,
  };

  document.querySelectorAll('.pill').forEach(pill => {
    const group = pill.dataset.group;
    const value = pill.dataset.value;
    if (group === 'location') pill.classList.toggle('active', selectedPills.location.includes(value));
    else pill.classList.toggle('active', selectedPills[group] === value);
  });

  document.querySelectorAll('input[name="symptom"]').forEach(el => { el.checked = Boolean(attack.symptoms?.[el.value]); });
  document.querySelectorAll('input[name="trigger"]').forEach(el => { el.checked = Boolean(attack.triggers?.[el.value]); });

  selectedChip = attack.timeChip || null;
  document.querySelectorAll('.time-chip').forEach(chip => chip.classList.toggle('active', chip.dataset.chip === selectedChip));
  const result = document.getElementById('timeChipResult');
  const computed = document.getElementById('timeChipComputed');
  if (selectedChip && CHIP_MAP[selectedChip]) {
    computed.textContent = CHIP_MAP[selectedChip].label + ' — как в записи';
    result.style.display = 'block';
  } else {
    result.style.display = 'none';
  }

  setMedications(attack.medications || []);
}

// ─── Form submit ──────────────────────────────────────────────────────────────
async function handleSubmit(e) {
  e.preventDefault();

  const startDate = document.getElementById('startDate').value;
  if (!startDate) { showToast('Укажи дату начала приступа'); return; }

  // Compute actual startTime from date + chip (or preserve old time while editing)
  let startDt = new Date(startDate + 'T12:00');
  if (!selectedChip && editingAttackOriginal?.startTime && startDate === editingAttackOriginal.startTime.slice(0, 10)) {
    startDt = new Date(editingAttackOriginal.startTime);
  }
  if (selectedChip) {
    const computed = computeChipTime(selectedChip);
    if (computed) {
      // Keep date from startDate but use computed hour:min
      const sDate = new Date(startDate + 'T00:00');
      computed.setFullYear(sDate.getFullYear(), sDate.getMonth(), sDate.getDate());
      // for relative chips, date may differ — keep computed as is
      if (selectedChip.startsWith('ago')) startDt = computed;
      else { computed.setFullYear(sDate.getFullYear(), sDate.getMonth(), sDate.getDate()); startDt = computed; }
    }
  }

  const endDate   = document.getElementById('endDate').value;
  const endTime   = endDate ? endDate + 'T23:59' : null;
  const intensity = +document.getElementById('intensitySlider').value;
  const notes     = document.getElementById('attackNotes').value.trim();
  const medications = getMedications();

  const selectedLocations = Array.isArray(selectedPills.location)
    ? selectedPills.location
    : selectedPills.location
      ? [selectedPills.location]
      : [];

  const attack = {
    ...(editingAttackId ? { id: editingAttackId, createdAt: editingAttackOriginal?.createdAt || Date.now() } : {}),
    date:      startDate,
    startTime: startDt.toISOString().slice(0,16),
    endTime,
    intensity,
    timeChip:  selectedChip || null,
    painType:  selectedPills.painType  || null,

    // Новый формат: можно выбрать несколько зон боли.
    // location оставляем как legacy-поле, чтобы старые отчёты/импорт не сломались.
    locations: selectedLocations,
    location:  selectedLocations[0] || null,

    side:      selectedPills.side      || null,
    symptoms:  getCheckedValues('symptom'),
    triggers:  getCheckedValues('trigger'),
    medications,
    notes,
  };

  try {
    if (editingAttackId) {
      await updateAttack(attack);
      showToast('✅ Запись обновлена');
    } else {
      await addAttack(attack);
      showToast('✅ Записано! Мигри всё запомнила.');
    }
    allAttacks = await getAllAttacks();
    closeSheet();
    renderAll();
    resetForm();
  } catch (err) {
    showToast('❌ Ошибка сохранения');
    console.error(err);
  }
}

function resetForm(options = {}) {
  document.getElementById('attackForm').reset();
  editingAttackId = null;
  editingAttackOriginal = null;
  setSheetMode('create');
  setDefaultDate();
  selectedPills = {};
  selectedChip  = null;
  document.querySelectorAll('.pill.active').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.time-chip.active').forEach(c => c.classList.remove('active'));
  document.getElementById('timeChipResult').style.display = 'none';
  document.getElementById('intensitySlider').value = 5;
  document.getElementById('intensityValue').textContent = '5';
  document.getElementById('intensityEmoji').textContent = INTENSITY_EMOJI[5];
  document.getElementById('medEffSlider').value = 5;
  document.getElementById('medEffValue').textContent = '5';
  initMedRows();
}

// ─── Day Modal ────────────────────────────────────────────────────────────────
function showDayModal(attacks, dateStr, showAddBtn) {
  const modal   = document.getElementById('detailModal');
  const overlay = document.getElementById('modalOverlay');
  const content = document.getElementById('modalContent');

  const displayDate = formatDate(new Date(dateStr + 'T00:00:00'));

  let html = `<div class="modal-header">
    <div class="modal-title">📅 ${displayDate}</div>
    <button class="modal-close" onclick="closeDayModal()">✕</button>
  </div>`;

  attacks.forEach((a, i) => {
    const intLevel = a.intensity <= 3 ? 'low' : a.intensity <= 6 ? 'medium' : 'high';
    const intLabel = { low:'Слабая', medium:'Средняя', high:'Сильная' }[intLevel];
    const symptoms = Object.entries(a.symptoms || {}).filter(([,v])=>v).map(([k])=>SYMPTOM_LABEL[k]).filter(Boolean);
    const triggers = Object.entries(a.triggers || {}).filter(([,v])=>v).map(([k])=>TRIGGER_LABEL[k]).filter(Boolean);
    let dur = '';
    if (a.endTime && a.startTime) {
      const m = Math.round((new Date(a.endTime) - new Date(a.startTime)) / 60000);
      dur = m >= 60 ? `${Math.floor(m/60)} ч ${m%60} мин` : `${m} мин`;
    }
    const chipLabel = a.timeChip ? `≈ ${CHIP_MAP[a.timeChip]?.label || ''}` : '';
    const timeStr = chipLabel || formatTime(new Date(a.startTime||a.date));
    const safeNotes = escapeHTML(a.notes || '');
    const medsText = (a.medications || [])
      .filter(m => m.name)
      .map(m => `${escapeHTML(m.name)}${m.dose ? ' ' + escapeHTML(m.dose) : ''}${m.qty ? ' ×' + escapeHTML(m.qty) : ''}${m.effectiveness ? ' (' + escapeHTML(m.effectiveness) + '/10)' : ''}`)
      .join(', ');

    html += `
      ${i > 0 ? '<hr style="border:none;border-top:1px solid var(--glass-border);margin:14px 0">' : ''}
      <div class="modal-detail-row"><span class="modal-detail-key">Время</span><span class="modal-detail-val">${timeStr}</span></div>
      ${dur ? `<div class="modal-detail-row"><span class="modal-detail-key">Длительность</span><span class="modal-detail-val">${dur}</span></div>` : ''}
      <div class="modal-detail-row"><span class="modal-detail-key">Интенсивность</span><span class="modal-detail-val"><span class="la-badge ${intLevel}">${intLabel} · ${a.intensity}/10</span></span></div>
      ${a.painType ? `<div class="modal-detail-row"><span class="modal-detail-key">Тип боли</span><span class="modal-detail-val">${{throbbing:'🌊 Пульсирующая',pressing:'🪨 Давящая',sharp:'⚡ Острая',aching:'😔 Ноющая',bursting:'💥 Распирающая',squeezing:'🤛 Сжимающая',dull:'😶 Тупая'}[a.painType]||a.painType}</span></div>` : ''}
      ${formatLocation(a) ? `<div class="modal-detail-row"><span class="modal-detail-key">Локализация</span><span class="modal-detail-val">${formatLocation(a)}</span></div>` : ''}
      ${symptoms.length ? `<div class="modal-detail-row"><span class="modal-detail-key">Симптомы</span><span class="modal-detail-val">${symptoms.join(', ')}</span></div>` : ''}
      ${triggers.length ? `<div class="modal-detail-row"><span class="modal-detail-key">Триггеры</span><span class="modal-detail-val">${triggers.join(', ')}</span></div>` : ''}
      ${a.medications?.length ? `<div class="modal-detail-row"><span class="modal-detail-key">Лекарство</span><span class="modal-detail-val">${medsText}</span></div>` : ''}
      ${a.notes ? `<div class="modal-detail-row"><span class="modal-detail-key">Заметки</span><span class="modal-detail-val">${safeNotes}</span></div>` : ''}
      <div class="modal-action-grid">
        <button class="modal-edit-btn" onclick="openEditSheet(${a.id})">✏️ Редактировать</button>
        <button class="modal-copy-btn" onclick="duplicateAttackToday(${a.id})">📋 Повторить сегодня</button>
      </div>
      <button class="modal-delete-btn" onclick="deleteAttackById(${a.id})">🗑 Удалить запись</button>
    `;
  });

  // "+ Добавить запись" at the bottom when opened from calendar filled day
  if (showAddBtn) {
    html += `<button class="modal-add-entry-btn" onclick="closeDayModal(); openSheet('${dateStr}')">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
      Добавить запись за этот день
    </button>`;
  }

  content.innerHTML = html;
  modal.classList.add('open');
  overlay.classList.add('open');
}

function closeDayModal() {
  document.getElementById('detailModal').classList.remove('open');
  document.getElementById('modalOverlay').classList.remove('open');
}

async function duplicateAttackToday(id) {
  const source = allAttacks.find(a => Number(a.id) === Number(id));
  if (!source) { showToast('Запись не найдена'); return; }

  const today = localDateStr();
  const sourceStart = new Date(source.startTime || source.date || Date.now());
  const newStart = new Date(today + 'T12:00');
  if (!Number.isNaN(sourceStart.getTime())) {
    newStart.setHours(sourceStart.getHours(), sourceStart.getMinutes(), 0, 0);
  }

  let newEnd = null;
  if (source.startTime && source.endTime) {
    const durationMs = new Date(source.endTime) - new Date(source.startTime);
    if (durationMs > 0) newEnd = new Date(newStart.getTime() + durationMs).toISOString().slice(0, 16);
  }

  const clone = {
    ...source,
    date: today,
    startTime: newStart.toISOString().slice(0, 16),
    endTime: newEnd,
    notes: source.notes ? source.notes + '\n\nПовторено из прошлой записи.' : 'Повторено из прошлой записи.',
  };
  delete clone.id;
  delete clone.createdAt;
  delete clone.updatedAt;

  await addAttack(clone);
  allAttacks = await getAllAttacks();
  closeDayModal();
  renderAll();
  showToast('📋 Запись повторена на сегодня');
}

async function deleteAttackById(id) {
  if (!confirm('Удалить эту запись?')) return;
  await deleteAttack(id);
  allAttacks = await getAllAttacks();
  closeDayModal();
  renderAll();
  showToast('🗑 Запись удалена');
}

// ─── Demo data ────────────────────────────────────────────────────────────────
// ─── Excel Import ──────────────────────────────────────────────────────────────
async function handleImportFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  e.target.value = ''; // reset so same file can be reselected

  showToast('⏳ Читаю файл…');
  try {
    const attacks = await parseExcelFile(file);
    if (!attacks.length) { showToast('❌ Приступов в файле не найдено'); return; }

    let imported = 0;
    for (const a of attacks) {
      await addAttack(a);
      imported++;
    }
    allAttacks = await getAllAttacks();
    renderAll();
    document.getElementById('demoBanner').style.display = 'none';
    showToast(`✅ Импортировано ${imported} записей`);
  } catch (err) {
    console.error('Import error:', err);
    showToast('❌ Ошибка импорта: ' + err.message);
  }
}

// ─── Export / Report ──────────────────────────────────────────────────────────
function openExportModal() {
  if (!allAttacks.length) { showToast('Нет данных для отчёта'); return; }
  const report = generateReport(allAttacks);
  const modal  = document.getElementById('exportModal');
  const ta     = document.getElementById('exportText');
  ta.value = report;
  modal.classList.add('open');
  document.getElementById('exportOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeExportModal() {
  document.getElementById('exportModal').classList.remove('open');
  document.getElementById('exportOverlay').classList.remove('open');
  document.body.style.overflow = '';
}
async function copyReport() {
  const ta = document.getElementById('exportText');
  try {
    await navigator.clipboard.writeText(ta.value);
    showToast('📋 Скопировано в буфер!');
  } catch {
    ta.select(); document.execCommand('copy');
    showToast('📋 Скопировано!');
  }
}

// ─── Toast ────────────────────────────────────────────────────────────────────
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

// ─── Date helpers ─────────────────────────────────────────────────────────────
function formatDate(dt) {
  return dt.toLocaleDateString('ru-RU', { day:'numeric', month:'long', year:'numeric' });
}
function formatTime(dt) {
  return dt.toLocaleTimeString('ru-RU', { hour:'2-digit', minute:'2-digit' });
}
function timeAgo(dt) {
  const diff  = Date.now() - dt.getTime();
  const hours = Math.floor(diff / 3600000);
  const days  = Math.floor(diff / 86400000);
  if (hours < 1)  return 'только что';
  if (hours < 24) return `${hours} ч назад`;
  if (days === 1) return 'вчера';
  return `${days} дн. назад`;
}

// ─── Listeners ───────────────────────────────────────────────────────────────
function setupListeners() {
  document.getElementById('fabBtn').addEventListener('click', () => openSheet());
  document.getElementById('closeSheet').addEventListener('click', closeSheet);
  document.getElementById('sheetOverlay').addEventListener('click', closeSheet);
  document.getElementById('modalOverlay').addEventListener('click', closeDayModal);
  document.getElementById('themeToggle').addEventListener('click', toggleTheme);
  document.getElementById('addMedBtn').addEventListener('click', addMedRow);

  // Export button
  document.getElementById('exportBtn').addEventListener('click', openExportModal);
  document.getElementById('exportOverlay').addEventListener('click', closeExportModal);
  document.getElementById('closeExport').addEventListener('click', closeExportModal);
  document.getElementById('copyReportBtn').addEventListener('click', copyReport);

  // Import — hidden file input triggered by demo banner button
  const importInput = document.getElementById('importFileInput');
  document.getElementById('demoBtn')?.addEventListener('click', () => importInput.click());
  importInput?.addEventListener('change', handleImportFile);

  // Calendar nav
  document.getElementById('prevMonth').addEventListener('click', () => {
    if (--calMonth < 0) { calMonth = 11; calYear--; } renderCalendar();
  });
  document.getElementById('nextMonth').addEventListener('click', () => {
    if (++calMonth > 11) { calMonth = 0; calYear++; } renderCalendar();
  });

  // Intensity slider
  const slider = document.getElementById('intensitySlider');
  slider.addEventListener('input', () => {
    const v = +slider.value;
    document.getElementById('intensityValue').textContent = v;
    document.getElementById('intensityEmoji').textContent = INTENSITY_EMOJI[v] || '😐';
  });

  // Med eff slider
  document.getElementById('medEffSlider').addEventListener('input', function() {
    document.getElementById('medEffValue').textContent = this.value;
  });

  // Pills
  document.querySelectorAll('.pill').forEach(pill => {
    pill.addEventListener('click', () => {
      const group = pill.dataset.group;
      const val = pill.dataset.value;

      // "Где болит" — мультивыбор: виски + глаз + шея и т.д.
      if (group === 'location') {
        const current = Array.isArray(selectedPills.location) ? selectedPills.location : [];
        const isActive = current.includes(val);

        selectedPills.location = isActive
          ? current.filter(item => item !== val)
          : [...current, val];

        pill.classList.toggle('active', !isActive);

        if (!selectedPills.location.length) {
          selectedPills.location = [];
        }
        return;
      }

      // Остальные pill-группы — одиночный выбор.
      document.querySelectorAll(`.pill[data-group="${group}"]`).forEach(p => p.classList.remove('active'));
      pill.classList.toggle('active', selectedPills[group] !== val);
      selectedPills[group] = selectedPills[group] === val ? null : val;
    });
  });

  // Time chips
  document.querySelectorAll('.time-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const key = chip.dataset.chip;
      document.querySelectorAll('.time-chip').forEach(c => c.classList.remove('active'));

      if (selectedChip === key) {
        // deselect
        selectedChip = null;
        document.getElementById('timeChipResult').style.display = 'none';
      } else {
        selectedChip = key;
        chip.classList.add('active');
        const dt = computeChipTime(key);
        const result = document.getElementById('timeChipResult');
        const computed = document.getElementById('timeChipComputed');
        if (dt) {
          computed.textContent = `${CHIP_MAP[key].label} — около ${formatTime(dt)}`;
          result.style.display = 'block';
        }
      }
    });
  });

  // Form submit
  document.getElementById('attackForm').addEventListener('submit', handleSubmit);

  // Swipe down — только по ручке (.sheet-handle), скролл контента не закрывает шторку
  let startY = 0, swipeAllowed = false;
  const sheetHandle = document.querySelector('.sheet-handle');
  sheetHandle.addEventListener('touchstart', e => {
    startY = e.touches[0].clientY;
    swipeAllowed = true;
  }, { passive: true });
  document.getElementById('bottomSheet').addEventListener('touchend', e => {
    if (swipeAllowed && e.changedTouches[0].clientY - startY > 60) closeSheet();
    swipeAllowed = false;
  }, { passive: true });
}

// ── Easter egg — 5 тапов по логотипу ─────────────────────────────────
const EGG_MSGS = [
  '🧠 Мозги с утра мне не ебите',
  '😤 Сначала кофе, потом мигрень',
  '💀 Тихо. Тихо. ТИХО.',
  '🫠 Голова не казённая',
  '🌡️ Температура терпения: критическая',
  '😶‍🌫️ Нейроны в отпуске',
  '🔇 Уменьши яркость. И голос тоже.',
  '🛑 Мозг временно недоступен',
  '💊 Это не баг, это мигрень',
  '🌑 Выключи всё. Вообще всё.',
  '😮‍💨 Думать будем после',
  '🧊 Только холодное и темнота',
  '👃🏻 Где мой нос?!',
  '😵‍💫 Я не могу думать!',
];

let eggTaps = 0, eggTimer;
function initEasterEgg() {
  const logo = document.querySelector('.logo');
  if (!logo || logo.dataset.eggReady === '1') return;
  logo.dataset.eggReady = '1';

  logo.addEventListener('click', () => {
    eggTaps++;
    clearTimeout(eggTimer);
    eggTimer = setTimeout(() => { eggTaps = 0; }, 1500);
    if (eggTaps >= 5) {
      eggTaps = 0;
      showToast(EGG_MSGS[Math.floor(Math.random() * EGG_MSGS.length)]);
    }
  });
}

// ─── SW ───────────────────────────────────────────────────────────────────────
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./service-worker.js').catch(console.error);
  }
}

document.addEventListener('DOMContentLoaded', init);