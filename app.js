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
      ? 'Редактируем приступ <img src="icons/logo-shark.png" alt="🧠" class="icon-sheet">'
      : 'Поделись с Мигри <img src="icons/logo-shark.png" alt="🧠" class="icon-sheet">';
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
  setupPWAInstall();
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
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f0eeff' : '#0b0a1d');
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
  const modal  = document.getElementById('exportModal');
  document.getElementById('exportView').innerHTML = renderReportHTML(allAttacks);
  modal.classList.add('open');
  document.getElementById('exportOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeExportModal() {
  document.getElementById('exportModal').classList.remove('open');
  document.getElementById('exportOverlay').classList.remove('open');
  document.body.style.overflow = '';
  document.body.classList.remove('printing-report');
}
async function copyReport() {
  const text = generateReport(allAttacks);
  try {
    await navigator.clipboard.writeText(text);
    showToast('📋 Отчёт скопирован');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    showToast('📋 Отчёт скопирован');
  }
}

// ─── Окно «Поделиться» (сетка мессенджеров, по образцу Hookah Hub) ─────────────
const SHARE_URL   = 'https://migry-bice.vercel.app/';
const SHARE_TITLE = 'Дневник головной боли — Мигри';
const TG_URL_MAX  = 3800;   // t.me/share отвечает 400 на ссылку длиннее ≈4 КБ (проверено 2026-11-29)
const SHARE_ICONS = {
  telegram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.9 4.6 18.7 19.8c-.2 1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.2-8.3c.4-.4-.1-.6-.6-.2L6.1 13.4l-4.9-1.5c-1-.3-1.1-1 .2-1.5L20.5 3c.9-.3 1.7.2 1.4 1.6z"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg>',
  viber:    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
  mail:     '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="15" rx="3"/><path d="m3.5 7 8.5 6 8.5-6"/></svg>',
  copy:     '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  more:     '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
};

// Ссылка t.me с укороченным текстом: срезаем строки с конца, пока ссылка не влезет в лимит
function telegramShareHref(shortText) {
  const enc = encodeURIComponent;
  const lines = shortText.split('\n');
  const build = () => `https://t.me/share/url?url=${enc(SHARE_URL)}&text=${enc(lines.join('\n'))}`;
  let href = build();
  while (href.length > TG_URL_MAX && lines.length > 1) { lines.pop(); href = build(); }
  return href;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* нет доступа */ }
    ta.remove();
    return ok;
  }
}

function shareReport() {
  if (document.getElementById('shareSheet')) return;
  const enc   = encodeURIComponent;
  const full  = `${generateReport(allAttacks)}\n\n${SHARE_URL}`;
  const short = generateReportShort(allAttacks);
  const link  = (cls, icon, label, href, ext) =>
    `<a class="share-btn" href="${href}" data-x${ext ? ' target="_blank" rel="noopener"' : ''}>
       <span class="share-ic ${cls}">${icon}</span>${label}</a>`;
  const btn   = (icon, label, attr) =>
    `<button type="button" class="share-btn" ${attr}><span class="share-ic">${icon}</span>${label}</button>`;

  const el = document.createElement('div');
  el.id = 'shareSheet';
  el.className = 'share-sheet';
  el.innerHTML = `
    <div class="share-backdrop" data-close></div>
    <div class="share-panel" role="dialog" aria-label="Поделиться отчётом">
      <div class="inst-grab"></div>
      <h2 class="share-title">Поделиться отчётом</h2>
      <p class="share-sub">В Telegram уйдёт краткая сводка — длинный текст он не принимает. Полный отчёт — через WhatsApp, Viber, почту, копирование или «Ещё».</p>
      <div class="share-grid">
        ${link('share-ic--tg',   SHARE_ICONS.telegram, 'Telegram', telegramShareHref(short), true)}
        ${link('share-ic--wa',   SHARE_ICONS.whatsapp, 'WhatsApp', `https://wa.me/?text=${enc(full)}`, true)}
        ${link('share-ic--vb',   SHARE_ICONS.viber,    'Viber',    `viber://forward?text=${enc(full)}`)}
        ${link('share-ic--mail', SHARE_ICONS.mail,     'Почта',    `mailto:?subject=${enc(SHARE_TITLE)}&body=${enc(full)}`)}
        ${btn(SHARE_ICONS.copy, 'Скопировать', 'data-copy')}
        ${navigator.share ? btn(SHARE_ICONS.more, 'Ещё…', 'data-native') : ''}
      </div>
    </div>`;
  el.addEventListener('click', async e => {
    if (e.target.closest('[data-copy]')) {
      const ok = await copyText(full);
      showToast(ok ? '📋 Отчёт скопирован' : 'Не удалось скопировать');
      if (ok) closeShareSheet();
    } else if (e.target.closest('[data-native]')) {
      try { await navigator.share({ title: SHARE_TITLE, text: full }); closeShareSheet(); }
      catch (err) { if (err?.name !== 'AbortError') showToast('Системное меню недоступно — скопируйте отчёт'); }
    } else if (e.target.closest('[data-x]')) {
      setTimeout(closeShareSheet, 300);
    } else if (e.target.closest('[data-close]')) {
      closeShareSheet();
    }
  });
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
}

function closeShareSheet() {
  const el = document.getElementById('shareSheet');
  if (!el) return;
  el.classList.remove('is-open');
  setTimeout(() => el.remove(), 320);
}

// PDF: печать только карточки отчёта на белом листе (см. @media print в style.css)
function printReport() {
  document.body.classList.add('printing-report');
  const done = () => { document.body.classList.remove('printing-report'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);   // на телефоне print() не блокирует — класс снимет afterprint или закрытие окна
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
  document.getElementById('shareReportBtn').addEventListener('click', shareReport);
  document.getElementById('printReportBtn').addEventListener('click', printReport);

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

// ─── PWA INSTALL: боттом-шит «Мигри под рукой» ─────────────────────────────────
// Сам всплывает один раз и только на телефоне, когда не открыто ни одно окно;
// дальше — по кнопке в шапке. Android — системная установка или инструкция, iOS — инструкция.
const INSTALL_SEEN_KEY = 'migry-install-sheet-seen';
let deferredPrompt = null;

// Событие может прийти раньше init() (он ждёт IndexedDB) — ловим сразу
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  updateInstallBtn();
});

function isAppInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.navigator.standalone === true;
}

function getInstallPlatform() {
  const ua = navigator.userAgent || '';
  const iOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return deferredPrompt ? 'desktop' : null;
}

function updateInstallBtn() {
  const btn = document.getElementById('installBtn');
  if (btn) btn.hidden = isAppInstalled() || !getInstallPlatform();
}

function setupPWAInstall() {
  updateInstallBtn();
  if (isAppInstalled()) return;

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    closeInstallSheet();
    updateInstallBtn();
    try { localStorage.setItem(INSTALL_SEEN_KEY, '1'); } catch (e) { /* приватный режим */ }
    showToast('Мигри установлена');
  });

  const btn = document.getElementById('installBtn');
  if (btn) btn.addEventListener('click', () => {
    const platform = getInstallPlatform();
    if (platform) showInstallSheet(platform);
  });

  setTimeout(maybeShowInstallSheet, 2500);
}

async function maybeShowInstallSheet() {
  if (isAppInstalled()) return;
  const platform = getInstallPlatform();
  if (platform !== 'ios' && platform !== 'android') return;   // на десктопе сам не всплывает
  try { if (localStorage.getItem(INSTALL_SEEN_KEY)) return; } catch (e) { return; }
  if (platform === 'android' && !deferredPrompt) {
    for (let i = 0; i < 30 && !deferredPrompt; i++) await new Promise(r => setTimeout(r, 100));
  }
  // не мешаем записи приступа, отчёту и другим окнам
  if (document.querySelector('.open, #migryLoader')) return;
  showInstallSheet(platform);
}

const INSTALL_SHARE_ICON = '<svg class="inst-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
const INSTALL_ADD_ICON   = '<svg class="inst-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
const INSTALL_MENU_ICON  = '<svg class="inst-ico" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';

function showInstallSheet(platform) {
  if (document.getElementById('installSheet')) return;
  const canPrompt = platform !== 'ios' && !!deferredPrompt;

  let steps;
  if (platform === 'ios') {
    steps = [
      `Нажми «Поделиться» ${INSTALL_SHARE_ICON} внизу Safari`,
      `Выбери «На экран „Домой“» ${INSTALL_ADD_ICON}`,
      'Нажми «Добавить» — Мигри будет рядом, когда голова снова напомнит о себе',
    ];
  } else if (!canPrompt) {
    steps = [
      `Открой меню браузера ${INSTALL_MENU_ICON} в правом верхнем углу`,
      'Выбери «Установить приложение» или «Добавить на главный экран»',
      'Подтверди — Мигри появится среди твоих приложений',
    ];
  } else {
    steps = [
      'Запись приступа в пару касаний — даже когда больно смотреть на экран',
      'Работает без сети: дома, в дороге, в тёмной комнате',
      'Дневник остаётся только на этом устройстве',
    ];
  }

  const sheet = document.createElement('div');
  sheet.id = 'installSheet';
  sheet.className = 'inst-sheet';
  sheet.innerHTML = `
    <div class="inst-backdrop" data-close></div>
    <div class="inst-panel" role="dialog" aria-label="Установка Мигри">
      <div class="inst-grab"></div>
      <div class="inst-hero">
        <span class="inst-ring" aria-hidden="true"></span>
        <span class="inst-ring r2" aria-hidden="true"></span>
        <img src="icons/icon-192.png" alt="" class="inst-icon">
      </div>
      <div class="inst-overline">Дневник головной боли</div>
      <h2 class="inst-title">Мигри всегда<br>под рукой</h2>
      <p class="inst-sub">${platform === 'ios'
        ? 'Добавь Мигри на экран «Домой» — дневник откроется сразу, без браузера и поиска вкладки.'
        : canPrompt ? 'Установи Мигри — одно касание, и дневник всегда рядом.'
        : 'Добавь Мигри на главный экран — дневник откроется сразу, без браузера.'}</p>
      <ol class="inst-steps">
        ${steps.map((t, i) => `<li><span class="inst-num">${i + 1}</span><span class="inst-text">${t}</span></li>`).join('')}
      </ol>
      <div class="inst-actions">
        ${canPrompt
          ? `<button class="inst-btn inst-btn-main" data-install>Установить</button>
             <button class="inst-btn inst-btn-ghost" data-close>Позже</button>`
          : `<button class="inst-btn inst-btn-main" data-close>Понятно</button>`}
      </div>
    </div>
  `;
  sheet.addEventListener('click', e => {
    if (e.target.closest('[data-install]')) installPwa();
    else if (e.target.closest('[data-close]')) closeInstallSheet();
  });
  document.body.appendChild(sheet);
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('is-open')));
  try { localStorage.setItem(INSTALL_SEEN_KEY, '1'); } catch (e) { /* приватный режим */ }
}

function closeInstallSheet() {
  const el = document.getElementById('installSheet');
  if (!el) return;
  el.classList.remove('is-open');
  setTimeout(() => el.remove(), 320);
}

async function installPwa() {
  if (!deferredPrompt) { closeInstallSheet(); return; }
  const ev = deferredPrompt;
  deferredPrompt = null;
  try {
    ev.prompt();
    const choice = await ev.userChoice;
    if (choice && choice.outcome === 'accepted') showToast('Мигри устанавливается');
  } catch (e) { console.warn('Install prompt failed', e); }
  closeInstallSheet();
  updateInstallBtn();
}

document.addEventListener('DOMContentLoaded', init);
// ─── Date picker «Начало / Конец боли» ────────────────────────────────────────
// Нативный <input type="date"> остаётся хранилищем значения (YYYY-MM-DD) и скрыт;
// поверх — кнопка с понятной датой и свой календарь в стиле Мигри.
// Даты — строки YYYY-MM-DD, календарь строится из чисел (год, месяц, день) без разбора строк.
const DP_MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const DP_MONTHS_GEN = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const DP_WEEK = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const dpPad = n => String(n).padStart(2, '0');
const dpStr = (y, m, d) => `${y}-${dpPad(m + 1)}-${dpPad(d)}`;
const dpParts = s => { const [y, m, d] = s.split('-').map(Number); return { y, m: m - 1, d }; };

function dpLabel(s) {
  if (!s) return '';
  const today = localDateStr();
  const yest = (() => { const t = new Date(); t.setDate(t.getDate() - 1); return localDateStr(t); })();
  const { y, m, d } = dpParts(s);
  const base = `${d} ${DP_MONTHS_GEN[m]}`;
  if (s === today) return `Сегодня, ${base}`;
  if (s === yest)  return `Вчера, ${base}`;
  return y === dpParts(today).y ? base : `${base} ${y}`;
}

function initDatePickers() {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  document.querySelectorAll('.dp-field').forEach(btn => {
    const input = document.getElementById(btn.dataset.dpFor);
    const render = () => {
      const v = desc.get.call(input);
      btn.textContent = v ? dpLabel(v) : btn.dataset.dpEmpty;
      btn.classList.toggle('is-empty', !v);
    };
    // Код формы ставит input.value напрямую — перехватываем, чтобы подпись не отставала
    Object.defineProperty(input, 'value', {
      configurable: true,
      get() { return desc.get.call(this); },
      set(v) { desc.set.call(this, v); render(); },
    });
    btn.addEventListener('click', () => openDatePicker(input));
    render();
  });
}

function openDatePicker(input) {
  if (document.getElementById('dpSheet')) return;
  const isEnd   = input.id === 'endDate';
  const today   = localDateStr();
  const start   = document.getElementById('startDate').value;
  const min     = isEnd ? start : '';
  let selected  = input.value;
  let view      = dpParts(selected || (isEnd && start) || today);

  const el = document.createElement('div');
  el.id = 'dpSheet';
  el.className = 'dp-sheet';
  el.innerHTML = `
    <div class="dp-backdrop" data-dp-close></div>
    <div class="dp-panel" role="dialog" aria-label="${isEnd ? 'Конец боли' : 'Начало боли'}">
      <div class="dp-top">
        <span class="dp-title">${isEnd ? 'Когда боль прошла?' : 'Когда началась боль?'}</span>
        <button type="button" class="close-btn" data-dp-close aria-label="Закрыть">✕</button>
      </div>
      <div class="dp-quick"></div>
      <div class="dp-nav">
        <button type="button" class="icon-btn" data-dp-step="-1" aria-label="Предыдущий месяц">‹</button>
        <span class="dp-month"></span>
        <button type="button" class="icon-btn" data-dp-step="1" aria-label="Следующий месяц">›</button>
      </div>
      <div class="dp-week">${DP_WEEK.map(w => `<span>${w}</span>`).join('')}</div>
      <div class="dp-grid"></div>
    </div>`;

  const quick = [
    { label: 'Сегодня', value: today },
    { label: 'Вчера', value: (() => { const t = new Date(); t.setDate(t.getDate() - 1); return localDateStr(t); })() },
  ];
  if (isEnd && start) quick.unshift({ label: 'В тот же день', value: start });
  if (isEnd) quick.push({ label: 'Ещё болит', value: '' });

  const draw = () => {
    el.querySelector('.dp-month').textContent = `${DP_MONTHS[view.m]} ${view.y}`;
    el.querySelector('.dp-quick').innerHTML = quick
      .filter(q => q.value === '' || ((!min || q.value >= min) && q.value <= today))
      .filter((q, i, arr) => arr.findIndex(x => x.value === q.value) === i)
      .map(q => `<button type="button" class="pill${q.value === selected ? ' active' : ''}" data-dp-pick="${q.value}">${q.label}</button>`).join('');
    const firstDow = (new Date(view.y, view.m, 1).getDay() + 6) % 7;   // Пн = 0
    const daysIn   = new Date(view.y, view.m + 1, 0).getDate();
    let cells = '<span></span>'.repeat(firstDow);
    for (let d = 1; d <= daysIn; d++) {
      const s = dpStr(view.y, view.m, d);
      const off = s > today || (min && s < min);
      const cls = ['dp-day', s === selected && 'sel', s === today && 'today',
                   isEnd && start && s === start && 'start', off && 'off'].filter(Boolean).join(' ');
      cells += `<button type="button" class="${cls}" ${off ? 'disabled' : ''} data-dp-pick="${s}">${d}</button>`;
    }
    el.querySelector('.dp-grid').innerHTML = cells;
    const nx = new Date(view.y, view.m + 1, 1);
    const nextOff = dpStr(nx.getFullYear(), nx.getMonth(), 1) > today;
    el.querySelector('[data-dp-step="1"]').disabled = nextOff;
  };

  const close = () => { el.classList.remove('is-open'); setTimeout(() => el.remove(), 280); };
  el.addEventListener('click', e => {
    const pick = e.target.closest('[data-dp-pick]');
    const step = e.target.closest('[data-dp-step]');
    if (pick && !pick.disabled) {
      selected = pick.dataset.dpPick;
      input.value = selected;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      // конец не может быть раньше начала
      const endInput = document.getElementById('endDate');
      if (!isEnd && endInput.value && endInput.value < selected) endInput.value = '';
      draw();
      setTimeout(close, 160);
    } else if (step && !step.disabled) {
      const n = new Date(view.y, view.m + Number(step.dataset.dpStep), 1);
      view = { y: n.getFullYear(), m: n.getMonth(), d: 1 };
      draw();
    } else if (e.target.closest('[data-dp-close]')) {
      close();
    }
  });

  draw();
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
}

document.addEventListener('DOMContentLoaded', initDatePickers);
