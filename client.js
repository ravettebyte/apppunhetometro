(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const TYPES = { so: 'Clássica', alguem: 'Crush', video: 'Cinema', transou: 'Transa', orgia: 'Orgia' };
  const ACTION_TYPES = Object.entries(TYPES).filter(([kind]) => kind !== 'orgia');
  const CHARTS = [
    ['bars', 'Barras'], ['pie', 'Pizza'], ['line', 'Linha'], ['day', 'Dia a dia']
  ];
  const PALETTE = [
    ['#ff168d', 'Rosa-choque'], ['#ff6fb5', 'Chiclete'], ['#ff85b8', 'Rosa claro'],
    ['#e74690', 'Framboesa'], ['#d94fd0', 'Orquídea'], ['#c216b8', 'Magenta'],
    ['#b80f63', 'Framboesa escura'], ['#8b2fc9', 'Roxo']
  ];
  const USER_COLOR_PRESETS = [
    ['#ff168d', 'Rosa-choque'], ['#ff4d9d', 'Rosa vibrante'], ['#ff6fb5', 'Chiclete'],
    ['#ff85b8', 'Rosa claro'], ['#f06292', 'Rosa pitaya'], ['#e74690', 'Framboesa'],
    ['#c2185b', 'Cereja'], ['#b80f63', 'Framboesa escura'], ['#ff6b81', 'Melancia'],
    ['#ff8a65', 'Coral'], ['#f4511e', 'Laranja avermelhado'], ['#fb8c00', 'Laranja'],
    ['#fbc02d', 'Amarelo'], ['#c0ca33', 'Lima'], ['#7cb342', 'Verde claro'],
    ['#43a047', 'Verde'], ['#00897b', 'Verde-azulado'], ['#00acc1', 'Turquesa'],
    ['#039be5', 'Azul claro'], ['#1e88e5', 'Azul'], ['#3949ab', 'Índigo'],
    ['#5e35b1', 'Violeta'], ['#8e24aa', 'Roxo'], ['#d94fd0', 'Orquídea']
  ];
  const CONSENT_VERSION = 'adult-participation-v1';
  const NAV = [
    ['inicio', 'Início', 'M3 11l9-8 9 8v10H3z'],
    ['calendario', 'Calendário', 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4'],
    ['estatisticas', 'Meu ritmo', 'M5 20V10M12 20V4M19 20v-7'],
    ['historico', 'Histórico', 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0'],
    ['membros', 'Membros', 'M12 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0M3 20c0-6 12-6 12 0M16 5a3 3 0 0 1 0 6M18 15c2 1 3 2 3 5'],
    ['relatorios', 'Relatórios', 'M6 3h9l4 4v14H6zM9 12h7M9 16h7'],
    ['dicionario', 'Dicionário', 'M5 4h13v16H6a2 2 0 0 1 0-4h12M9 8h5'],
    ['grupo', 'Grupo', 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M20 8v6M23 11h-6']
  ];
  const DICTIONARY = [
    ['Clássica', 'Um registro individual, sem motivo especial marcado.'],
    ['Crush', 'Um registro com alguém em mente.'],
    ['Cinema', 'Um registro associado a vídeo ou conteúdo audiovisual.'],
    ['Transa', 'Registro de uma relação sexual consensual.'],
    ['Orgia', 'Atividade com três ou mais participantes confirmados, incluindo quem registrou.'],
    ['Dupla', 'Um registro compartilhado com outro membro, após confirmação.'],
    ['Solo', 'Um registro sem participantes convidados.'],
    ['Maratona', 'Sequência de dias com pelo menos um registro.'],
    ['Jejum', 'Intervalo entre dias registrados.'],
    ['Parceria', 'Pessoa com quem você mais confirmou registros em conjunto.'],
    ['Ritmo', 'Resumo das suas estatísticas pessoais.'],
    ['Retrospectiva', 'Resumo mensal das suas atividades.']
  ];

  let activities = [];
  let group = null;
  let profile = null;
  let settings = {
    theme: 'system', nav_layout: 'side', sound_enabled: true,
    animation_enabled: true, large_text: false, high_contrast: false,
    chart_type: 'bars', gauge_type: 'pointer', consent_version: null
  };
  let pageKey = 'inicio';
  let chartPeriod = 'week';
  let memberPeriod = 'month';
  let chartType = 'bars';
  let gaugeType = 'pointer';
  let selectedDate = '';
  let calendarMonth = new Date();
  let calendarScope = 'mine';
  let selectedMemberId = null;
  let selectedComparisonMemberIds = null;
  let historyQuery = '';
  let historyType = '';
  let mobileNavClosed = matchMedia('(max-width:700px)').matches;
  let notificationVisible = false;
  let avatarUrl = '';
  let memberAvatarUrls = new Map();
  let retrospectiveSlides = [];
  let retrospectiveIndex = 0;
  let touchStartX = null;
  let toastTimer;
  let audioContext = null;
  let presenceTimer = null;

  function installShell() {
    $('appHeader').hidden = true;
    $('app').hidden = true;
  }

  function playInteractionSound() {
    if (!settings.sound_enabled || !window.AudioContext) return;
    audioContext = audioContext || new AudioContext();
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => toast('O som não está disponível nesta sessão.'));
    }
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const start = audioContext.currentTime;
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(0.06, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.13);
  }

  function svgIcon(path) {
    return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  }

  function applyPreferences() {
    const root = document.documentElement;
    if (settings.theme === 'light' || settings.theme === 'dark') {
      root.dataset.theme = settings.theme;
    } else {
      delete root.dataset.theme;
    }
    root.toggleAttribute('data-grande', Boolean(settings.large_text));
    root.toggleAttribute('data-contraste', Boolean(settings.high_contrast));
    root.toggleAttribute('data-parado', !settings.animation_enabled);
    if (profile?.color && /^#[\da-f]{6}$/i.test(profile.color)) {
      root.style.setProperty('--graf', profile.color);
    }
    const app = $('app');
    if (app) {
      app.classList.toggle('topo', settings.nav_layout === 'top');
      app.classList.toggle('fechado', settings.nav_layout !== 'top' && mobileNavClosed);
    }
    const menu = $('menuBtn');
    if (menu) menu.hidden = settings.nav_layout === 'top';
  }

  function renderHeader() {
    const header = $('appHeader');
    if (!header || !currentUser) return;
    const display = profile?.displayName || currentUser.displayName || currentUser.username;
    header.innerHTML = `
      <button type="button" class="ib menu-button" id="menuBtn" aria-label="Abrir ou fechar menu">☰</button>
      <div class="marca"><img src="/punhetometro-icon.jpg" alt=""><b>Punhetômetro</b></div>
      <div class="header-user"><strong>${esc(display)}</strong><small>${currentUser.role === 'admin' ? 'Administrador' : 'Membro'}</small></div>
      <button type="button" class="ib" id="notifBtn" aria-label="Notificações" aria-expanded="false">♧<span class="ponto" id="notifDot" hidden></span></button>
      <button type="button" class="ib" id="settingsBtn" aria-label="Configurações">⚙</button>
      <button type="button" class="ib" id="profileBtn" aria-label="Meu perfil">${avatarUrl
        ? `<img class="header-avatar" src="${esc(avatarUrl)}" alt="">`
        : esc((display || '?').slice(0, 1).toUpperCase())}</button>
      <button type="button" class="ib logout-button" id="logoutBtn" aria-label="Sair">↪</button>
      <div id="notificationPanel" class="card notification-panel" hidden></div>`;
    applyPreferences();
    renderNotifications();
  }

  function renderNav() {
    const nav = $('nav');
    if (!nav) return;
    const links = [...NAV];
    if (currentUser?.role === 'admin') {
      links.push(['usuarios', 'Usuários', 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6']);
    }
    nav.innerHTML = links.map(([key, label, icon]) => `
      <button type="button" data-page="${key}" class="${pageKey === key ? 'on' : ''}" ${pageKey === key ? 'aria-current="page"' : ''}>
        ${svgIcon(icon)}<span>${label}</span>
      </button>`).join('');
  }

  function toast(message) {
    const element = $('toast');
    element.textContent = message;
    element.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { element.hidden = true; }, 2800);
  }

  function localDateKey(date) {
    const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return adjusted.toISOString().slice(0, 10);
  }

  function brazilianDateInputValue(date) {
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
  }

  function localTimeInputValue(date) {
    return date.toTimeString().slice(0, 5);
  }

  function parseBrazilianDateTime(dateValue, timeValue) {
    const dateParts = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateValue);
    const timeParts = /^(\d{2}):(\d{2})$/.exec(timeValue);
    if (!dateParts || !timeParts) {
      throw new Error('Informe a data como dd/mm/aaaa e um horário válido.');
    }
    const [, dayText, monthText, yearText] = dateParts;
    const [, hourText, minuteText] = timeParts;
    const day = Number(dayText);
    const month = Number(monthText);
    const year = Number(yearText);
    const hour = Number(hourText);
    const minute = Number(minuteText);
    const date = new Date(year, month - 1, day, hour, minute);
    if (year < 1900 || date.getFullYear() !== year || date.getMonth() !== month - 1 ||
        date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute) {
      throw new Error('A data ou o horário informado não existe.');
    }
    return date.toISOString();
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Data indisponível' : date.toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function activeMembers() {
    return (group?.members || []).filter(member => member.status === 'active');
  }

  function presenceIndicator(member) {
    const online = Boolean(member.isOnline);
    return `<span class="presence-indicator ${online ? 'is-online' : 'is-offline'}"
      data-member-presence="${esc(member.id)}" role="status" aria-label="${online ? 'Online' : 'Offline'}">
      <i aria-hidden="true"></i><span>${online ? 'Online' : 'Offline'}</span>
    </span>`;
  }

  function updatePresenceIndicators() {
    document.querySelectorAll('[data-member-presence]').forEach(indicator => {
      const member = group?.members.find(item => item.id === indicator.dataset.memberPresence);
      if (!member) return;
      const online = Boolean(member.isOnline);
      indicator.classList.toggle('is-online', online);
      indicator.classList.toggle('is-offline', !online);
      indicator.setAttribute('aria-label', online ? 'Online' : 'Offline');
      indicator.querySelector('span').textContent = online ? 'Online' : 'Offline';
    });
  }

  async function refreshPresence() {
    await api('/api/auth/me');
    const response = await api('/api/groups/mine');
    group = response.group;
    updatePresenceIndicators();
  }

  function startPresenceHeartbeat() {
    if (presenceTimer) clearInterval(presenceTimer);
    presenceTimer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      refreshPresence().catch(error => {
        if (error.status === 401) {
          location.replace('/');
          return;
        }
        toast(`Não foi possível atualizar a presença: ${error.message}`);
      });
    }, 60_000);
  }

  function memberById(id) {
    if (id === currentUser?.id) {
      return {
        id: currentUser.id,
        username: profile?.username || currentUser.username,
        displayName: profile?.displayName || currentUser.displayName,
        color: profile?.color || currentUser.color || '#ff168d',
        tags: profile?.tags || currentUser.tags || [],
        hasAvatar: Boolean(profile?.avatarObjectKey)
      };
    }
    return activeMembers().find(member => member.id === id);
  }

  function safeColor(value) {
    return /^#[\da-f]{6}$/i.test(value || '') ? value : '#ff168d';
  }

  function avatar(person, size = '') {
    if (!person) return '<span class="av">?</span>';
    const url = person.id === currentUser?.id ? avatarUrl : memberAvatarUrls.get(person.id);
    const style = ` style="background:${safeColor(person.color)};border-color:${safeColor(person.color)}"`;
    const className = `av${size ? ` ${size}` : ''}`;
    if (url) return `<img class="${className}" src="${esc(url)}" alt="${esc(person.displayName)}"${style}>`;
    return `<span class="${className}" title="${esc(person.displayName)}"${style}>${esc((person.displayName || '?').slice(0, 1).toUpperCase())}</span>`;
  }

  function avatarGroup(members) {
    return `<span class="duo">${members.map(member => avatar(member)).join('')}</span>`;
  }

  function typeLabel(kind) {
    return TYPES[kind] || 'Registro';
  }

  function participantSummary(record) {
    return (record.participants || []).map(participant => {
      const state = {
        accepted: 'confirmado', pending: 'aguardando confirmação', declined: 'recusado'
      }[participant.status] || participant.status;
      return `${participant.displayName} (${state})`;
    });
  }

  function recordMarkup(record, options = {}) {
    const own = record.owner_id === currentUser.id;
    const owner = memberById(record.owner_id);
    const participants = (record.participants || []).filter(item => item.status !== 'declined');
    const people = [owner, ...participants.map(item => memberById(item.memberId)).filter(Boolean)];
    const dateText = formatDate(record.occurred_at);
    const who = own ? 'Você' : (owner?.displayName || 'Membro do grupo');
    const details = [];
    if (record.orgasm_level) details.push(record.orgasm_level === 'muito'
      ? 'Intensidade do gozo: alta'
      : 'Intensidade do gozo: baixa');
    if (participants.length) details.push(participantSummary(record).join(', '));
    const privateText = [
      own && record.private_note ? `<div class="record-private">${esc(record.private_note)}</div>` : '',
      own && record.private_link && /^https?:\/\//i.test(record.private_link)
        ? `<a href="${esc(record.private_link)}" target="_blank" rel="noopener noreferrer">Abrir link privado</a>` : ''
    ].join('');
    const controls = own && options.editable !== false ? `
      <div class="record-actions">
        <button type="button" data-action="edit-activity" data-id="${esc(record.id)}">Editar</button>
        <button type="button" data-action="delete-activity" data-id="${esc(record.id)}">Excluir</button>
      </div>` : '';
    const responses = (record.participants || []).some(item =>
      item.memberId === currentUser.id && item.status === 'pending'
    ) ? `
      <div class="record-actions">
        <button type="button" class="cta" data-action="respond-invite" data-id="${esc(record.id)}" data-status="accepted">Confirmar participação</button>
        <button type="button" data-action="respond-invite" data-id="${esc(record.id)}" data-status="declined">Recusar</button>
      </div>` : '';
    return `<article class="item activity-item">
      ${avatarGroup(people)}
      <div class="txt">
        <strong>${esc(who)} · ${activityLabelMarkup(record)}</strong>
        <div class="sub">${esc(dateText)}${details.length ? ` · ${esc(details.join(' · '))}` : ''}</div>
        ${privateText}
      </div>
      ${controls}${responses}
    </article>`;
  }

  function recordList(records, options) {
    return records.length
      ? records.map(record => recordMarkup(record, options)).join('')
      : '<p class="sub empty-state">Nenhum registro neste período.</p>';
  }

  function pageTitle(title, subtitle, action = true) {
    return `<div class="top page-title"><div><h1>${esc(title)}</h1><p class="sub">${esc(subtitle)}</p></div>
      ${action ? '<button type="button" class="cta" data-action="new-activity">+ Registrar</button>' : ''}</div>`;
  }

  function kpi(label, value, hero = false) {
    return `<div class="card kpi${hero ? ' hero' : ''}"><b>${esc(label)}</b><div class="num">${esc(value)}</div></div>`;
  }

  function chartTypeControls(selected = chartType) {
    return `<div class="seg chart-controls" aria-label="Tipo de gráfico">${CHARTS.map(([value, name]) =>
      `<button type="button" data-action="chart-type" data-value="${value}" class="${selected === value ? 'on' : ''}" aria-pressed="${selected === value}">${name}</button>`
    ).join('')}</div>`;
  }

  function periodControls(selected = chartPeriod, action = 'chart-period') {
    return `<div class="seg">${[
      ['week', 'Semana'], ['month', 'Mês'], ['year', 'Ano']
    ].map(([value, label]) => `<button type="button" data-action="${action}" data-value="${value}" class="${selected === value ? 'on' : ''}" aria-pressed="${selected === value}">${label}</button>`).join('')}</div>`;
  }

  function getRange(period, now = new Date()) {
    if (period === 'year') {
      return Array.from({ length: 12 }, (_, index) => new Date(now.getFullYear(), now.getMonth() - 11 + index, 1));
    }
    const length = period === 'month' ? 28 : 7;
    return Array.from({ length }, (_, index) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - length + index + 1)
    );
  }

  function memberRecords(memberId) {
    return activities.filter(record =>
      record.owner_id === memberId ||
      (record.participants || []).some(participant =>
        participant.memberId === memberId && participant.status === 'accepted'
      )
    );
  }

  function personalActivities() {
    return memberRecords(currentUser.id)
      .sort((left, right) => right.occurred_at.localeCompare(left.occurred_at));
  }

  function recordKinds(record) {
    const kinds = Array.isArray(record.kinds) && record.kinds.length
      ? record.kinds
      : record.kind ? [record.kind] : [];
    return [...new Set(kinds)];
  }

  function activityLabel(record) {
    return recordKinds(record).map(typeLabel).join(' + ') || 'Registro';
  }

  function activityLabelMarkup(record) {
    return recordKinds(record).map(kind =>
      `<span class="activity-kind${kind === 'orgia' ? ' is-orgia' : ''}">${esc(typeLabel(kind))}</span>`
    ).join(' <span class="activity-kind-separator">+</span> ') || '<span class="activity-kind">Registro</span>';
  }

  function contributions(record, memberId) {
    if (record.owner_id === memberId) return 1;
    return (record.participants || []).some(participant =>
      participant.memberId === memberId && participant.status === 'accepted'
    ) ? 1 : 0;
  }

  function chartDataFor(records, period) {
    const dates = getRange(period);
    const labels = dates.map(date => period === 'year'
      ? date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')
      : date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }));
    const keys = dates.map(date => period === 'year'
      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      : localDateKey(date));
    const values = keys.map(key => records.filter(record => period === 'year'
      ? record.occurred_at.startsWith(key)
      : localDateKey(new Date(record.occurred_at)) === key).length);
    return { labels, values };
  }

  function chartMarkup(labels, datasets, type = chartType, options = {}) {
    if (!datasets.length || datasets.every(dataset => dataset.values.every(value => !value))) {
      return '<p class="sub empty-state">Ainda não há registros suficientes para este gráfico.</p>';
    }
    const colors = datasets.map(dataset => safeColor(dataset.color));
    if (type === 'pie') {
      const byDataset = datasets.length > 1;
      const labelsForPie = byDataset ? datasets.map(dataset => dataset.name) : labels;
      const values = byDataset
        ? datasets.map(dataset => dataset.values.reduce((sum, value) => sum + value, 0))
        : datasets[0].values;
      const total = values.reduce((sum, value) => sum + value, 0);
      if (!total) return '<p class="sub empty-state">Ainda não há registros suficientes para este gráfico.</p>';
      let end = 0;
      const slices = values.map((value, index) => {
        const start = end;
        end += value / total * 100;
        const color = byDataset ? colors[index] : PALETTE[index % PALETTE.length][0];
        return `${color} ${start}% ${end}%`;
      });
      return `<div class="pizza">
        <i role="img" aria-label="Gráfico circular: ${total} registros" style="background:conic-gradient(${slices.join(',')})"></i>
        <div>${labelsForPie.map((label, index) => {
          const color = byDataset ? colors[index] : PALETTE[index % PALETTE.length][0];
          return values[index] ? `<div class="leg"><span><i style="background:${color}"></i>${esc(label)}: <b>${values[index]}</b></span></div>` : '';
        }).join('')}</div>
      </div>`;
    }
    if (type === 'bars' && datasets.length > 1) {
      const max = Math.max(1, ...datasets.flatMap(dataset => dataset.values));
      return `<div class="chart-interactive">
        <div class="bars bars-multi" role="img" aria-label="${esc(options.label || 'Gráfico de barras')}">
          ${labels.map((label, index) => `<div class="bar-column">
            <b>${datasets.reduce((sum, dataset) => sum + dataset.values[index], 0)}</b>
            <span class="bar-set">${datasets.map((dataset, datasetIndex) => `<i title="${esc(dataset.name)}: ${dataset.values[index]}" style="height:${Math.max(dataset.values[index] ? 4 : 0, dataset.values[index] / max * 75)}%;background:${colors[datasetIndex]}"></i>`).join('')}</span>
            <span>${esc(label)}</span>
          </div>`).join('')}
        </div>
        <div class="leg">${datasets.map((dataset, index) => `<span><i style="background:${colors[index]}"></i>${esc(dataset.name)}</span>`).join('')}</div>
      </div>`;
    }
    if (type === 'bars') {
      const values = datasets[0].values;
      const max = Math.max(1, ...values);
      return `<div class="bars" role="img" aria-label="${esc(options.label || 'Gráfico de barras')}">${values.map((value, index) => `
        <div><b>${value}</b><i style="height:${Math.max(value ? 4 : 0, value / max * 75)}%;background:${colors[0]}"></i><span>${esc(labels[index])}</span></div>`).join('')}</div>`;
    }
    const max = Math.max(1, ...datasets.flatMap(dataset => dataset.values));
    const width = 400;
    const height = 180;
    const x = index => labels.length < 2 ? width / 2 : 12 + index * 376 / (labels.length - 1);
    const y = value => 150 - value / max * 126;
    const lines = datasets.map((dataset, datasetIndex) => {
      const color = colors[datasetIndex];
      const points = dataset.values.map((value, index) => `${x(index)},${y(value)}`).join(' ');
      return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        ${dataset.values.map((value, index) => `<circle cx="${x(index)}" cy="${y(value)}" r="3.5" fill="${color}"><title>${esc(dataset.name)}: ${value}</title></circle>`).join('')}`;
    }).join('');
    const labelStride = Math.max(1, Math.ceil(labels.length / 6));
    const axisLabels = labels.map((label, index) =>
      index % labelStride === 0 || index === labels.length - 1
        ? `<text x="${x(index)}" y="174" text-anchor="middle" font-size="10" fill="var(--mute)">${esc(label)}</text>` : ''
    ).join('');
    const payload = esc(JSON.stringify({ labels, datasets }));
    return `<div class="chart-interactive">
      <svg class="linha${type === 'day' ? ' ondas' : ''}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(options.label || 'Gráfico de evolução')}" data-chart="${payload}">
        ${lines}${axisLabels}
      </svg>
      ${type === 'day' ? '<div class="leitura sub" aria-live="polite">Toque ou passe sobre o gráfico para ver os detalhes.</div>' : ''}
      ${datasets.length > 1 ? `<div class="leg">${datasets.map((dataset, index) => `<span><i style="background:${colors[index]}"></i>${esc(dataset.name)}</span>`).join('')}</div>` : ''}
    </div>`;
  }

  function dayChartReading(event) {
    const chart = event.target.closest('.ondas[data-chart]');
    if (!chart || event.type === 'pointermove' && event.buttons === 0 && event.pointerType === 'touch') return;
    let data;
    try { data = JSON.parse(chart.dataset.chart); } catch { return; }
    if (!data.labels.length) return;
    const rect = chart.getBoundingClientRect();
    const relative = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const index = Math.round(relative * (data.labels.length - 1));
    chart.nextElementSibling.textContent = `${data.labels[index]} · ${data.datasets.map(dataset =>
      `${dataset.name}: ${dataset.values[index]}`
    ).join(' · ')}`;
  }

  function monthRecords(records, year, month) {
    return records.filter(record => {
      const date = new Date(record.occurred_at);
      return date.getFullYear() === year && date.getMonth() === month;
    });
  }

  function groupActivities() {
    return [...activities].sort((left, right) => right.occurred_at.localeCompare(left.occurred_at));
  }

  function calendarActivities() {
    return calendarScope === 'group' ? groupActivities() : personalActivities();
  }

  function calendarScopeControls() {
    return `<div class="seg calendar-scope" aria-label="Registros exibidos no calendário">${[
      ['mine', 'Só os meus'], ['group', 'Grupo todo']
    ].map(([scope, label]) => `<button type="button" data-action="calendar-scope" data-value="${scope}" class="${calendarScope === scope ? 'on' : ''}" aria-pressed="${calendarScope === scope}">${label}</button>`).join('')}</div>`;
  }

  function relativeTime(value) {
    const diff = Date.now() - new Date(value).getTime();
    if (Number.isNaN(diff)) return '';
    if (diff < 0) return 'agendado para ' + formatDate(value);
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'agora mesmo';
    if (minutes < 60) return `há ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `há ${hours} h`;
    const days = Math.floor(hours / 24);
    return days === 1 ? 'ontem' : `há ${days} dias`;
  }

  function timeOfDay(value) {
    return new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function highlightsMarkup() {
    const all = groupActivities();
    const now = new Date();
    const items = [];
    const nameOf = id => id === currentUser.id ? 'Você' : (memberById(id)?.displayName || 'Um membro do grupo');
    const past = all.filter(record => new Date(record.occurred_at) <= now);
    past.slice(0, 3).forEach((record, index) => {
      const person = memberById(record.owner_id);
      items.push([person, `<strong>${esc(nameOf(record.owner_id))}</strong> registrou ${esc(activityLabel(record).toLowerCase())} às ${esc(timeOfDay(record.occurred_at))}`,
        `${relativeTime(record.occurred_at)}${index === 0 ? ' · mais recente' : ''}`]);
    });
    const month = monthRecords(all, now.getFullYear(), now.getMonth());
    const counts = new Map();
    for (const record of month) {
      const ids = [record.owner_id, ...(record.participants || [])
        .filter(participant => participant.status === 'accepted').map(participant => participant.memberId)];
      for (const id of new Set(ids)) counts.set(id, (counts.get(id) || 0) + 1);
    }
    const ranking = [...counts.entries()].sort((left, right) => right[1] - left[1]);
    if (ranking.length) {
      const [leaderId, total] = ranking[0];
      items.push([memberById(leaderId), `<strong>${esc(nameOf(leaderId))}</strong> lidera o mês com ${total} registro(s)`, 'ranking do mês']);
    }
    const today = localDateKey(now);
    const todayCount = all.filter(record => localDateKey(new Date(record.occurred_at)) === today).length;
    items.push([null, todayCount ? `O grupo já tem <strong>${todayCount}</strong> registro(s) hoje` : 'Ninguém registrou nada hoje ainda', 'hoje']);
    const online = activeMembers().filter(member => member.isOnline && member.id !== currentUser.id);
    if (online.length) {
      items.push([null, `<strong>${esc(online.slice(0, 3).map(member => member.displayName).join(', '))}</strong>${online.length > 3 ? ` e mais ${online.length - 3}` : ''} ${online.length === 1 ? 'está' : 'estão'} online agora`, 'presença']);
    }
    return `<section class="card highlights-card"><div class="top"><h2>Destaques</h2><span class="sub">Atualizado ${esc(timeOfDay(now))}</span></div>
      <div class="highlights">${items.map(([person, text, meta]) => `<div class="item highlight-item">
        ${person ? avatar(person) : '<span class="av highlight-icon" aria-hidden="true">★</span>'}
        <div class="txt"><div>${text}</div><div class="sub">${esc(meta)}</div></div>
      </div>`).join('')}</div>
    </section>`;
  }

  function calendarMarkup(month, compact = false) {
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const first = new Date(year, monthIndex, 1).getDay();
    const last = new Date(year, monthIndex + 1, 0).getDate();
    const own = calendarActivities();
    const days = [];
    for (let blank = 0; blank < first; blank += 1) days.push('<span class="calendar-blank" aria-hidden="true"></span>');
    for (let day = 1; day <= last; day += 1) {
      const key = localDateKey(new Date(year, monthIndex, day, 12));
      const count = own.filter(record => localDateKey(new Date(record.occurred_at)) === key).length;
      const isSelected = selectedDate === key;
      days.push(`<button type="button" class="${count ? `l${Math.min(count, 2)}` : ''}${isSelected ? ' sel' : ''}" data-action="select-date" data-value="${key}" aria-label="${day} ${month.toLocaleDateString('pt-BR', { month: 'long' })}${count ? `, ${count} registros` : ''}">${day}</button>`);
    }
    return `<section class="card calendar-card${compact ? ' compact' : ''}">
      <div class="top">
        <button type="button" data-action="calendar-month" data-value="-1" aria-label="Mês anterior">‹</button>
        <h2>${esc(month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }))}</h2>
        <button type="button" data-action="calendar-month" data-value="1" aria-label="Próximo mês">›</button>
      </div>
      <div class="cal"><b>D</b><b>S</b><b>T</b><b>Q</b><b>Q</b><b>S</b><b>S</b>${days.join('')}</div>
      ${compact ? '' : calendarScopeControls()}
      <p class="sub">${monthRecords(own, year, monthIndex).length} registro(s) no mês${calendarScope === 'group' ? ' (grupo todo)' : ''}</p>
    </section>`;
  }

  function renderHome() {
    const own = personalActivities();
    const all = groupActivities();
    const now = new Date();
    const ownMonth = monthRecords(own, now.getFullYear(), now.getMonth());
    const ownActiveDays = new Set(ownMonth.map(record => localDateKey(new Date(record.occurred_at)))).size;
    const month = monthRecords(all, now.getFullYear(), now.getMonth());
    const activeDays = new Set(month.map(record => localDateKey(new Date(record.occurred_at)))).size;
    const week = getRange('week').map(date => localDateKey(date));
    const lastWeekCount = all.filter(record => week.includes(localDateKey(new Date(record.occurred_at)))).length;
    const monthAverage = (month.length / Math.max(1, now.getDate()) * 7).toFixed(1).replace('.', ',');
    const chart = chartDataFor(own, chartPeriod);
    const recent = [...activities].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, 3);
    const daysPercent = Math.round(ownActiveDays / Math.max(1, now.getDate()) * 100);
    const gauge = gaugeType === 'ring'
      ? `<svg viewBox="0 0 120 120" width="140" role="img" aria-label="${daysPercent}% dos dias do mês com registro">
          <circle cx="60" cy="60" r="48" fill="none" stroke="var(--soft)" stroke-width="16"/>
          <circle cx="60" cy="60" r="48" fill="none" stroke="var(--graf)" stroke-width="16" pathLength="100" stroke-dasharray="${daysPercent} 100" transform="rotate(-90 60 60)"/>
        </svg>`
      : gaugeType === 'bar'
        ? `<div class="gauge-bar"><i style="width:${daysPercent}%"></i></div>`
        : `<svg viewBox="0 0 200 112" class="gauge-pointer" role="img" aria-label="${daysPercent}% dos dias do mês com registro">
            <path d="M20 100a80 80 0 0 1 160 0" fill="none" stroke="var(--soft)" stroke-width="18" stroke-linecap="round"/>
            <path d="M20 100a80 80 0 0 1 160 0" fill="none" stroke="var(--graf)" stroke-width="18" pathLength="100" stroke-dasharray="${daysPercent} 100"/>
            <path d="M100 100V42" stroke="var(--ink)" stroke-width="5" stroke-linecap="round" transform="rotate(${daysPercent * 1.8 - 90} 100 100)"/>
            <circle cx="100" cy="100" r="9" fill="var(--ink)"/>
          </svg>`;
    return `${pageTitle('Início', 'Destaques do grupo, visão geral e os seus números.')}
      ${highlightsMarkup()}
      <div class="top section-title"><h2>Visão geral do grupo</h2><span class="sub">Somando os registros de todos os membros</span></div>
      <div class="kpis">
        ${kpi('Neste mês', month.length, true)}
        ${kpi('Média semanal', monthAverage)}
        ${kpi('Dias ativos', activeDays)}
        ${kpi('Últimos 7 dias', lastWeekCount)}
      </div>
      <div class="row dashboard-row">
        <section class="card">
          <div class="top"><h2>Evolução</h2>${periodControls()}</div>
          ${chartTypeControls()}
          ${chartMarkup(chart.labels, [{ name: 'Você', color: profile?.color, values: chart.values }], chartType, { label: 'Evolução dos seus registros' })}
        </section>
        <section class="card gauge-card">
          <div class="top"><h2>Medidor do mês</h2>
            <select aria-label="Estilo do medidor" data-action="gauge-type">
              <option value="pointer" ${gaugeType === 'pointer' ? 'selected' : ''}>Ponteiro</option>
              <option value="ring" ${gaugeType === 'ring' ? 'selected' : ''}>Anel</option>
              <option value="bar" ${gaugeType === 'bar' ? 'selected' : ''}>Barra</option>
            </select>
          </div>
          ${gauge}<div class="num">${daysPercent}%</div><div class="sub">dos seus dias do mês com registro</div>
        </section>
      </div>
      <div class="row dashboard-row">
        <section class="card"><h2>Últimos registros</h2>${recordList(own.slice(0, 4))}</section>
        ${calendarMarkup(calendarMonth, true)}
      </div>
      <section class="card"><div class="top"><h2>Recentes do grupo</h2><button type="button" data-page="membros">Ver membros</button></div>
        ${recordList(recent, { editable: false })}</section>`;
  }

  function renderCalendar() {
    const own = calendarActivities();
    const dateRecords = selectedDate
      ? own.filter(record => localDateKey(new Date(record.occurred_at)) === selectedDate)
      : [];
    return `${pageTitle('Calendário', calendarScope === 'group' ? 'Toque em um dia para ver os registros do grupo todo.' : 'Toque em um dia para ver os seus registros.')}
      <div class="row calendar-layout">
        ${calendarMarkup(calendarMonth)}
        <section class="card">
          <h2>${selectedDate ? esc(new Date(`${selectedDate}T12:00:00`).toLocaleDateString('pt-BR', { dateStyle: 'full' })) : 'Escolha um dia'}</h2>
          ${selectedDate ? recordList(dateRecords) : '<p class="sub">Selecione uma data no calendário.</p>'}
        </section>
      </div>`;
  }

  function renderStats() {
    const records = personalActivities();
    const now = new Date();
    const dates = [...new Set(records.map(record => localDateKey(new Date(record.occurred_at))))].sort();
    const daysSince = dates.length
      ? Math.max(0, Math.floor((new Date(`${localDateKey(now)}T12:00:00`) - new Date(`${dates[dates.length - 1]}T12:00:00`)) / 86400000))
      : null;
    let longestStreak = 0;
    let currentStreak = 0;
    let longestGap = 0;
    let previousDay = null;
    for (const date of dates) {
      const currentDay = Math.floor(new Date(`${date}T12:00:00`).getTime() / 86400000);
      currentStreak = previousDay !== null && currentDay === previousDay + 1 ? currentStreak + 1 : 1;
      if (previousDay !== null) longestGap = Math.max(longestGap, currentDay - previousDay - 1);
      longestStreak = Math.max(longestStreak, currentStreak);
      previousDay = currentDay;
    }
    const dayCounts = Array(7).fill(0);
    const hourCounts = Array(4).fill(0);
    const kindCounts = Object.keys(TYPES).map(kind =>
      records.filter(record => recordKinds(record).includes(kind)).length
    );
    const intensityCounts = ['pouco', 'muito'].map(level =>
      records.filter(record => record.orgasm_level === level).length
    );
    const sites = new Map();
    for (const record of records) {
      const date = new Date(record.occurred_at);
      if (Number.isNaN(date.getTime())) continue;
      dayCounts[date.getDay()] += 1;
      hourCounts[Math.floor(date.getHours() / 6)] += 1;
      if (record.private_link) {
        try {
          const host = new URL(record.private_link).hostname.replace(/^www\./, '');
          sites.set(host, (sites.get(host) || 0) + 1);
        } catch { /* Links inválidos não entram nas estatísticas. */ }
      }
    }
    const currentMonth = monthRecords(records, now.getFullYear(), now.getMonth());
    const weeklyAverage = dates.length
      ? (records.length / Math.max(1, (now.getTime() - new Date(`${dates[0]}T12:00:00`).getTime()) / 604800000)).toFixed(1).replace('.', ',')
      : '0,0';
    const favorite = values => values.some(Boolean) ? values.indexOf(Math.max(...values)) : -1;
    const weekData = chartDataFor(records, chartPeriod);
    const acceptedPairs = records.filter(record =>
      (record.participants || []).some(participant => participant.status === 'accepted')
    ).length;
    const categories = [
      ['Fontes', Object.values(TYPES), kindCounts],
      ['Intensidade do gozo', ['Pouco', 'Muito'], intensityCounts],
      ['Solo ou em grupo', ['Solo', 'Em grupo'], [records.length - acceptedPairs, acceptedPairs]],
      ['Dias da semana', ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'], dayCounts],
      ['Horários', ['Madrugada', 'Manhã', 'Tarde', 'Noite'], hourCounts]
    ];
    const siteRows = [...sites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return `${pageTitle('Meu ritmo', 'Tudo sobre você, em um só lugar.')}
      <div class="kpis stats-kpis">
        ${kpi('Total registrado', records.length, true)}
        ${kpi('Neste mês', currentMonth.length)}
        ${kpi('Média por semana', weeklyAverage)}
        ${kpi('Dias desde o último', daysSince === null ? '—' : daysSince)}
        ${kpi('Maior maratona', `${longestStreak} ${longestStreak === 1 ? 'dia' : 'dias'}`)}
        ${kpi('Maior jejum', `${longestGap} ${longestGap === 1 ? 'dia' : 'dias'}`)}
        ${kpi('Dia favorito', favorite(dayCounts) < 0 ? '—' : ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][favorite(dayCounts)])}
        ${kpi('Horário favorito', favorite(hourCounts) < 0 ? '—' : ['Madrugada', 'Manhã', 'Tarde', 'Noite'][favorite(hourCounts)])}
      </div>
      <section class="card"><div class="top"><h2>Evolução</h2>${periodControls()}</div>${chartTypeControls()}
        ${chartMarkup(weekData.labels, [{ name: 'Você', color: profile?.color, values: weekData.values }], chartType, { label: 'Evolução dos seus registros' })}
      </section>
      <div class="row stats-grid">${categories.map(([title, labels, values]) => `
        <section class="card"><h2>${esc(title)}</h2>${chartMarkup(labels, [{ name: title, color: profile?.color, values }], 'pie', { label: title })}</section>`).join('')}
      </div>
      <section class="card"><h2>Sites que mais aparecem</h2><p class="sub">Essa informação é privada e só você pode vê-la.</p>
        ${siteRows.length ? siteRows.map(([host, count]) => `<div class="item"><strong>${esc(host)}</strong><span>${count} registro(s)</span></div>`).join('') : '<p class="sub">Adicione links privados aos registros para ver estatísticas aqui.</p>'}
      </section>`;
  }

  function renderHistory() {
    const query = historyQuery.trim().toLocaleLowerCase('pt-BR');
    const filtered = personalActivities().filter(record => {
      if (historyType && !recordKinds(record).includes(historyType)) return false;
      if (!query) return true;
      const content = [
        activityLabel(record), record.private_note, record.private_link,
        formatDate(record.occurred_at)
      ].join(' ').toLocaleLowerCase('pt-BR');
      return content.includes(query);
    });
    const filters = [['', 'Todos'], ...Object.entries(TYPES)];
    return `${pageTitle('Histórico', 'Pesquise e acompanhe seus registros e participações.')}
      <section class="card">
        <form id="historySearch" class="history-search">
          <label for="historyQuery">Pesquisar por texto ou data</label>
          <div class="search-row"><input id="historyQuery" name="query" value="${esc(historyQuery)}" placeholder="Ex.: Cinema ou 12/06/2026">
            <button type="submit">Pesquisar</button></div>
        </form>
        <div class="seg history-filters" aria-label="Filtrar por tipo">${filters.map(([value, label]) =>
          `<button type="button" data-action="history-type" data-value="${esc(value)}" class="${historyType === value ? 'on' : ''}" aria-pressed="${historyType === value}">${esc(label)}</button>`
        ).join('')}</div>
        <p class="sub">${filtered.length} registro(s)</p>${recordList(filtered)}
      </section>`;
  }

  async function loadMemberAvatars(members) {
    memberAvatarUrls = new Map();
    await Promise.all(members.filter(member => member.hasAvatar).map(async member => {
      try {
        const data = await api(`/api/uploads/members/${encodeURIComponent(member.id)}/avatar`);
        memberAvatarUrls.set(member.id, data.url);
      } catch (error) {
        memberAvatarUrls.set(member.id, '');
        member.avatarError = error.message;
      }
    }));
  }

  function renderMemberStats(records) {
    const range = getRange(memberPeriod);
    const labels = range.map(date => memberPeriod === 'year'
      ? date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')
      : date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }));
    const keys = range.map(date => memberPeriod === 'year'
      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      : localDateKey(date));
    const members = activeMembers();
    const targetMembers = selectedMemberId
      ? members.filter(member => member.id === selectedMemberId)
      : selectedComparisonMemberIds
        ? members.filter(member => selectedComparisonMemberIds.has(member.id))
        : members;
    const datasets = targetMembers.map(member => ({
      name: member.id === currentUser.id ? 'Você' : member.displayName,
      color: member.color,
      values: keys.map(key => records.filter(record => {
        const date = new Date(record.occurred_at);
        const matchKey = memberPeriod === 'year'
          ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
          : localDateKey(date);
        return matchKey === key && contributions(record, member.id) > 0;
      }).length)
    }));
    return chartMarkup(labels, datasets, chartType, { label: 'Atividade dos membros do grupo' });
  }

  function memberComparisonControls(members) {
    const selectedIds = selectedComparisonMemberIds || new Set(members.map(member => member.id));
    return `<fieldset class="member-comparison">
      <legend>Comparar membros</legend>
      <div class="comparison-header">
        <p class="sub">Marque quem deseja incluir no gráfico.</p>
        <button type="button" data-action="compare-all" aria-pressed="${selectedComparisonMemberIds === null}">Todos</button>
      </div>
      <div class="comparison-options">${members.map(member => `
        <label class="op">
          <input type="checkbox" data-action="compare-member" data-id="${esc(member.id)}"
            ${selectedIds.has(member.id) ? 'checked' : ''}>
          <i class="member-color-dot" style="--member-color:${safeColor(member.color)}" aria-hidden="true"></i>
          <span>${esc(member.id === currentUser.id ? 'Você' : member.displayName)}</span>
        </label>`).join('')}
      </div>
    </fieldset>`;
  }

  async function renderMembersPage() {
    const members = activeMembers();
    if (!group || !members.length) {
      return `${pageTitle('Membros', 'Acompanhe o ritmo do seu grupo.', false)}
        <section class="card"><h2>Seu grupo ainda não está pronto</h2>
          <p class="sub">Peça ao administrador para criar ou adicionar membros ao grupo.</p>
          <button type="button" data-page="grupo">Ver grupo</button>
        </section>`;
    }
    await loadMemberAvatars(members);
    const stats = activities;
    if (selectedMemberId) {
      const person = memberById(selectedMemberId);
      const records = memberRecords(selectedMemberId).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
      const countToday = records.filter(record => localDateKey(new Date(record.occurred_at)) === localDateKey(new Date())).length;
      const countMonth = monthRecords(records, new Date().getFullYear(), new Date().getMonth()).length;
      const currentMonth = new Date();
      const countYear = records.filter(record => new Date(record.occurred_at).getFullYear() === currentMonth.getFullYear()).length;
      return `<button type="button" data-action="back-members" class="back-button">‹ Voltar aos membros</button>
        <section class="card capa" style="--c:${safeColor(person.color)}">${avatar(person, 'profile-avatar')}
          <div><h1>${esc(person.displayName)}</h1><div class="sub">@${esc(person.username)}</div>
            ${presenceIndicator(person)}
            <div class="tags">${(person.tags || []).map(tag => `<span class="tag">${esc(tag)}</span>`).join('')}</div>
          </div>
        </section>
        <div class="kpis">${kpi('Hoje', countToday, true)}${kpi('Este mês', countMonth)}${kpi('Este ano', countYear)}</div>
        <section class="card"><div class="top"><h2>Gráficos</h2>${periodControls(memberPeriod, 'member-period')}</div>${chartTypeControls()}
          ${renderMemberStats(stats)}</section>
        <section class="card"><h2>Histórico compartilhado</h2>${recordList(records.slice(0, 12), { editable: false })}</section>
        ${person.avatarError ? `<p class="sub" role="status">A foto não pôde ser carregada: ${esc(person.avatarError)}</p>` : ''}`;
    }
    const datasets = members.map(person => ({
      name: person.id === currentUser.id ? 'Você' : person.displayName,
      color: person.color,
      values: [memberRecords(person.id).length]
    }));
    const latest = [...activities].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, 6);
    return `${pageTitle('Membros', 'Contem os pontos, entreguem os amigos e descubram quem anda com a mão na massa.', false)}
      <section class="card"><h2>Seu grupo</h2><p class="sub">${esc(group.name)}</p>
        <div class="quad member-grid">${members.map(member => `
          <button type="button" data-action="select-member" data-id="${esc(member.id)}" style="--c:${safeColor(member.color)}">
            ${avatar(member, 'member-avatar')}<b>${esc(member.id === currentUser.id ? 'Você' : member.displayName)}</b>
            <small class="sub">@${esc(member.username)}</small>
            ${presenceIndicator(member)}
            <span class="tags">${(member.tags || []).map(tag => `<span class="tag">${esc(tag)}</span>`).join('')}</span>
            ${member.avatarError ? '<small class="sub">Foto indisponível</small>' : ''}
          </button>`).join('')}
        </div>
      </section>
      <section class="card"><div class="top"><h2>Ritmo do grupo</h2>${periodControls(memberPeriod, 'member-period')}</div>
        ${memberComparisonControls(members)}${chartTypeControls()}
        ${renderMemberStats(stats)}</section>
      <section class="card"><h2>Atividade recente do grupo</h2>${recordList(latest, { editable: false })}</section>`;
  }

  function renderReports() {
    const records = personalActivities();
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const countDaysAgo = (startDays, endDays) => records.filter(record => {
      const age = (startOfDay - new Date(record.occurred_at)) / 86400000;
      return age >= startDays && age < endDays;
    }).length;
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const thisMonthReady = now.getDate() === new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const lastYearCount = records.filter(record => {
      const date = new Date(record.occurred_at);
      return date.getFullYear() === now.getFullYear() - 1;
    }).length;
    const thisYearCount = records.filter(record =>
      new Date(record.occurred_at).getFullYear() === now.getFullYear()
    ).length;
    return `${pageTitle('Relatórios', 'Retrospectivas e comparações.')}
      <section class="card hero report-highlight">
        <h2>Retrospectiva de ${esc(lastMonth.toLocaleDateString('pt-BR', { month: 'long' }))}</h2>
        <p>Seu mês em momentos e números.</p>
        <button type="button" data-action="open-retro" data-value="1">Abrir retrospectiva</button>
      </section>
      <section class="card">
        <h2>Retrospectiva de ${esc(now.toLocaleDateString('pt-BR', { month: 'long' }))}</h2>
        <p class="sub">${thisMonthReady ? 'O mês foi fechado.' : 'Prévia até hoje; a retrospectiva fica pronta no último dia do mês.'}</p>
        <button type="button" data-action="open-retro" data-value="0">${thisMonthReady ? 'Abrir retrospectiva' : 'Ver prévia'}</button>
      </section>
      <div class="quad report-grid">
        ${[['Últimos 7 dias', countDaysAgo(0, 7), countDaysAgo(7, 14)],
          ['Últimos 30 dias', countDaysAgo(0, 30), countDaysAgo(30, 60)],
          ['Este ano', thisYearCount, lastYearCount]].map(([label, total, previous]) =>
          `<section class="card"><h2>${label}</h2><div class="num">${total}</div><div class="sub">período anterior: ${previous}</div></section>`
        ).join('')}
      </div>`;
  }

  function retrospective(offset) {
    const current = new Date();
    const month = new Date(current.getFullYear(), current.getMonth() - offset, 1);
    const records = monthRecords(personalActivities(), month.getFullYear(), month.getMonth());
    const periodName = month.toLocaleDateString('pt-BR', { month: 'long' });
    retrospectiveSlides = [
      ['Sua retrospectiva', periodName, offset ? 'Vamos ver como foi?' : 'Prévia do mês até hoje.']
    ];
    if (!records.length) {
      retrospectiveSlides.push(['Neste mês', '0', 'Nenhum registro por aqui.']);
    } else {
      const mostUsed = Object.entries(TYPES)
        .map(([kind, label]) => [label, records.filter(record => recordKinds(record).includes(kind)).length])
        .sort((a, b) => b[1] - a[1])[0];
      const byDay = new Map();
      records.forEach(record => {
        const day = new Date(record.occurred_at).getDate();
        byDay.set(day, (byDay.get(day) || 0) + 1);
      });
      const busiest = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
      const cinema = records.filter(record => recordKinds(record).includes('video')).length;
      const partners = new Map();
      records.forEach(record => (record.participants || [])
        .filter(participant => participant.status === 'accepted')
        .forEach(participant => partners.set(participant.memberId, (partners.get(participant.memberId) || 0) + 1)));
      const partner = [...partners.entries()].sort((a, b) => b[1] - a[1])[0];
      retrospectiveSlides.push(
        ['Você bateu', `${records.length} ${records.length === 1 ? 'vez' : 'vezes'}`, `em ${periodName}.`],
        ['O seu estilo', mostUsed[0], `${mostUsed[1]} registro(s).`],
        ['Sessões de cinema', `${cinema}`, 'registro(s) com vídeo.'],
        ['Seu dia mais animado', `Dia ${busiest[0]}`, `${busiest[1]} registro(s).`]
      );
      if (partner) {
        const person = memberById(partner[0]);
        retrospectiveSlides.push(['Sua maior parceria', person?.displayName || 'Membro do grupo', `${partner[1]} registro(s) confirmados juntos.`, person]);
      } else {
        retrospectiveSlides.push(['Sua maior parceria', 'Ninguém ainda', 'Convide alguém para o próximo registro.']);
      }
    }
    retrospectiveIndex = 0;
    renderRetrospectiveSlide(1);
  }

  function renderRetrospectiveSlide(direction = 1) {
    const [title, value, description, person] = retrospectiveSlides[retrospectiveIndex];
    const dialog = $('appDialog');
    dialog.className = 'retro';
    dialog.innerHTML = `<div class="story">
      <div class="prog" aria-label="Etapa ${retrospectiveIndex + 1} de ${retrospectiveSlides.length}">
        ${retrospectiveSlides.map((_, index) => `<i class="${index <= retrospectiveIndex ? 'f' : ''}${index === retrospectiveIndex ? ' atual' : ''}"></i>`).join('')}
      </div>
      <button type="button" class="ib x" data-action="close-dialog" aria-label="Fechar retrospectiva">×</button>
      <div class="meio" style="--de:${direction * 60}px;--giro:${retrospectiveIndex * 47}deg">
        <span class="bolhas" aria-hidden="true">${'<i></i>'.repeat(9)}</span>
        <h2>${esc(title)}</h2>${person ? avatar(person, 'story-avatar') : ''}
        <div class="big">${esc(value)}</div><p>${esc(description)}</p>
      </div>
      <button type="button" class="ib seta ant" data-action="retro-slide" data-value="-1" aria-label="Anterior" ${retrospectiveIndex ? '' : 'hidden'}>&lt;</button>
      <button type="button" class="ib seta prox" data-action="retro-slide" data-value="1" aria-label="Próximo" ${retrospectiveIndex < retrospectiveSlides.length - 1 ? '' : 'hidden'}>&gt;</button>
    </div>`;
    if (!dialog.open) dialog.showModal();
  }

  function nextRetrospective(direction) {
    const next = Math.max(0, Math.min(retrospectiveSlides.length - 1, retrospectiveIndex + direction));
    if (next === retrospectiveIndex) return;
    retrospectiveIndex = next;
    renderRetrospectiveSlide(direction);
  }

  function renderDictionary() {
    return `${pageTitle('Dicionário', 'As palavras do Punhetômetro.', false)}
      <div class="quad dictionary-grid">${DICTIONARY.map(([term, definition]) => `
        <section class="card"><h2>${esc(term)}</h2><p class="sub">${esc(definition)}</p></section>`).join('')}
      </div>`;
  }

  async function getAvatarUrl(path) {
    try {
      const data = await api(path);
      return data.url;
    } catch (error) {
      if (error.status === 404) return '';
      throw error;
    }
  }

  async function renderProfilePage() {
    const data = await api('/api/profile');
    profile = data.profile;
    if (profile.avatarObjectKey) avatarUrl = await getAvatarUrl('/api/uploads/avatar');
    else avatarUrl = '';
    renderHeader();
    const members = activeMembers();
    const usedColors = new Set((group?.members || members)
      .filter(member => member.id !== currentUser.id)
      .map(member => safeColor(member.color).toLowerCase()));
    const tags = profile.tags || [];
    return `${pageTitle('Perfil', 'Edite suas informações e personalize os gráficos.')}
      <section class="card capa" style="--c:${safeColor(profile.color)}">${avatar(profile, 'profile-avatar')}
        <div><h1>${esc(profile.displayName)}</h1><div class="sub">@${esc(profile.username)}</div>
          <p class="sub">${currentUser.role === 'admin' ? 'Administrador principal' : 'Membro do grupo'}</p>
        </div>
      </section>
      <section class="card">
        <h2>Seus dados</h2>
        <form id="profileForm">
          <label for="profileName">Nome de exibição</label>
          <input id="profileName" name="displayName" maxlength="40" value="${esc(profile.displayName)}" required>
          <label for="profileUsername">Nome de usuário</label>
          <input id="profileUsername" name="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9_.]+" value="${esc(profile.username)}" required>
          <label for="profileTags">Tags (até 5, separadas por vírgula)</label>
          <input id="profileTags" name="tags" maxlength="84" value="${esc(tags.join(', '))}" placeholder="ex.: coruja, maratonista">
          <div class="actions"><button type="submit" class="cta">Salvar perfil</button></div>
          <p class="error" id="profileError" role="status"></p>
        </form>
      </section>
      <section class="card">
        <div class="top"><div><h2>Foto do perfil</h2><p class="sub">Escolha uma imagem e ajuste o corte antes de enviar.</p></div>
          <button type="button" data-action="choose-avatar">Trocar foto</button></div>
        <input type="file" id="avatarFile" accept="image/jpeg,image/png,image/webp" hidden>
      </section>
      <section class="card">
        <h2>Minha cor nos gráficos</h2><p class="sub">As cores usadas por outras pessoas do grupo ficam indisponíveis.</p>
        <div class="cores">${USER_COLOR_PRESETS.map(([color, name]) => `
          <button type="button" data-action="profile-color" data-value="${color}" style="background:${color}"
            title="${name}" aria-label="${name}" aria-pressed="${safeColor(profile.color).toLowerCase() === color}"
            ${usedColors.has(color) && safeColor(profile.color).toLowerCase() !== color ? 'disabled' : ''}></button>`).join('')}
        </div>
        <label for="customProfileColor">Escolher outro tom</label>
        <input id="customProfileColor" type="color" value="${safeColor(profile.color)}">
      </section>
      <section class="card"><h2>Meu histórico</h2>${recordList(personalActivities().slice(0, 8))}
        <button type="button" data-page="historico">Ver tudo</button>
      </section>`;
  }

  async function renderSettingsPage() {
    const settingsData = await api('/api/settings');
    settings = { ...settings, ...settingsData.settings };
    chartType = settings.chart_type || chartType;
    gaugeType = settings.gauge_type || gaugeType;
    applyPreferences();
    return `<div class="top page-title"><div><h1>Configurações</h1><p class="sub">Ajuste a aparência e a acessibilidade.</p></div></div>
      <section class="card">
        <form id="settingsForm">
          <label for="settingTheme">Aparência</label>
          <select id="settingTheme" name="theme">
            <option value="system" ${settings.theme === 'system' ? 'selected' : ''}>Seguir o sistema</option>
            <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Modo claro</option>
            <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Modo escuro</option>
          </select>
          <label for="settingNav">Onde ficam as abas</label>
          <select id="settingNav" name="navLayout">
            <option value="side" ${settings.nav_layout === 'side' ? 'selected' : ''}>Lateral</option>
            <option value="top" ${settings.nav_layout === 'top' ? 'selected' : ''}>Em cima</option>
          </select>
          <label for="settingChart">Gráfico padrão</label>
          <select id="settingChart" name="chartType">${CHARTS.map(([value, label]) =>
            `<option value="${value}" ${(settings.chart_type || 'bars') === value ? 'selected' : ''}>${label}</option>`
          ).join('')}</select>
          <label class="op"><input type="checkbox" name="soundEnabled" ${settings.sound_enabled ? 'checked' : ''}> Sons</label>
          <label class="op"><input type="checkbox" name="animationEnabled" ${settings.animation_enabled ? 'checked' : ''}> Animações</label>
          <label class="op"><input type="checkbox" name="largeText" ${settings.large_text ? 'checked' : ''}> Texto grande</label>
          <label class="op"><input type="checkbox" name="highContrast" ${settings.high_contrast ? 'checked' : ''}> Alto contraste</label>
          <div class="actions"><button type="submit" class="cta">Salvar configurações</button></div>
          <p class="error" id="settingsError" role="status"></p>
        </form>
      </section>
      <section class="card">
        <h2>Alterar senha</h2>
        <form id="passwordForm">
          <label for="currentPassword">Senha atual</label>
          <input id="currentPassword" name="currentPassword" type="password" autocomplete="current-password" required>
          <label for="newPassword">Senha nova</label>
          <input id="newPassword" name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required>
          <div class="actions"><button type="submit" class="cta">Atualizar senha</button></div>
          <p class="error" id="passwordError" role="status"></p>
        </form>
      </section>`;
  }

  async function renderGroupPage() {
    if (!group) {
      return `${pageTitle('Grupo', 'Veja quem está acompanhando com você.', false)}
        <section class="card"><h2>Você ainda não está em um grupo ativo.</h2><p class="sub">Peça ao administrador para adicionar sua conta ao grupo.</p></section>`;
    }
    await loadMemberAvatars(activeMembers());
    return `${pageTitle('Grupo', 'Membros e situação das contas.', false)}
      <section class="card"><h2>${esc(group.name)}</h2><p class="sub">${group.members.filter(member => member.status === 'active').length} membro(s) ativo(s)</p>
        ${group.members.map(member => `<div class="item">
          ${avatar(member)}<div class="txt"><strong>${esc(member.displayName)}</strong>
            <div class="sub">@${esc(member.username)} · ${esc(member.status === 'active' ? 'Ativo' : 'Convite pendente')}</div>
          </div><span class="tag" style="background:${safeColor(member.color)};color:#fff">${member.status === 'active' ? 'No grupo' : 'Aguardando'}</span>
          ${member.status === 'active' ? presenceIndicator(member) : ''}
        </div>`).join('')}
      </section>
      <section class="card"><h2>Registros compartilhados</h2><p class="sub">Links e observações continuam privados para quem os criou.</p>
        ${recordList([...activities].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, 12), { editable: false })}
      </section>`;
  }

  async function loadPageData() {
    const [activityResponse, groupResponse, profileResponse, settingsResponse] = await Promise.all([
      api('/api/activities'),
      api('/api/groups/mine'),
      api('/api/profile'),
      api('/api/settings')
    ]);
    activities = activityResponse.activities || [];
    group = groupResponse.group;
    profile = profileResponse.profile;
    settings = { ...settings, ...settingsResponse.settings };
    chartType = settings.chart_type || chartType;
    gaugeType = settings.gauge_type || gaugeType;
    applyPreferences();
  }

  async function finishAppStart() {
    await importLegacyData();
    await loadPageData();
    if (profile?.avatarObjectKey) avatarUrl = await getAvatarUrl('/api/uploads/avatar');
    $('authScreen').classList.add('hidden');
    $('appHeader').hidden = false;
    $('app').hidden = false;
    renderHeader();
    await showPage('inicio');
    startPresenceHeartbeat();
  }

  function showConsentGate() {
    const dialog = $('appDialog');
    dialog.className = 'consent-dialog';
    dialog.innerHTML = `<h2>Antes de continuar</h2>
      <p>O Punhetômetro é para maiores de 18 anos e a participação no grupo é voluntária.</p>
      <p><strong>O grupo pode ver:</strong> seu perfil, datas, horários, tipos de registro e com quem você confirmou que participou.</p>
      <p><strong>Só você pode ver:</strong> seus links privados, observações e informações de intensidade.</p>
      <div class="acoes">
        <button type="button" class="cta" data-action="consent-accept">Tenho 18 anos ou mais e quero participar</button>
        <button type="button" data-action="consent-decline">Não quero participar</button>
      </div>`;
    dialog.oncancel = event => event.preventDefault();
    dialog.showModal();
  }

  startApp = async function startAppWithPrototypeParity() {
    await refreshCsrf();
    const auth = await api('/api/auth/me');
    currentUser = auth.user;
    const settingsResponse = await api('/api/settings');
    settings = { ...settings, ...settingsResponse.settings };
    chartType = settings.chart_type || chartType;
    gaugeType = settings.gauge_type || gaugeType;
    applyPreferences();
    if (settings.consent_version !== CONSENT_VERSION) {
      $('appHeader').hidden = false;
      $('app').hidden = false;
      renderHeader();
      showConsentGate();
      return;
    }
    await finishAppStart();
  };

  showPage = async function showPrototypePage(page) {
    const allowed = NAV.some(([key]) => key === page) ||
      ['perfil', 'configuracoes'].includes(page) ||
      (page === 'usuarios' && currentUser?.role === 'admin');
    if (!allowed) {
      page = 'inicio';
    }
    pageKey = page;
    applyPreferences();
    renderNav();
    const holder = $('page');
    holder.innerHTML = '<section class="card">Carregando…</section>';
    try {
      let content = '';
      if (page === 'inicio') content = renderHome();
      if (page === 'calendario') content = renderCalendar();
      if (page === 'estatisticas') content = renderStats();
      if (page === 'historico') content = renderHistory();
      if (page === 'membros') content = await renderMembersPage();
      if (page === 'relatorios') content = renderReports();
      if (page === 'dicionario') content = renderDictionary();
      if (page === 'perfil') content = await renderProfilePage();
      if (page === 'configuracoes') content = await renderSettingsPage();
      if (page === 'grupo') content = await renderGroupPage();
      if (page === 'usuarios') {
        await renderMembers();
        applyPreferences();
        renderNav();
        return;
      }
      holder.innerHTML = content;
      holder.classList.toggle('entra', Boolean(settings.animation_enabled));
      holder.classList.toggle('anima', Boolean(settings.animation_enabled));
      if (settings.animation_enabled) holder.querySelectorAll('.num').forEach(animateNumber);
    } catch (error) {
      holder.innerHTML = `<section class="card"><h2>Não foi possível carregar esta página</h2>
        <p class="error" role="alert">${esc(error.message)}</p>
        <button type="button" data-action="retry-page">Tentar novamente</button></section>`;
    }
  };

  function animateNumber(element) {
    if (!element || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const match = element.textContent.match(/^(\D*)(\d+)(.*)$/);
    if (!match) return;
    const value = Number(match[2]);
    const suffix = match[3];
    const start = performance.now();
    const step = time => {
      const progress = Math.min(1, (time - start) / 650);
      element.textContent = `${match[1]}${Math.round(value * (1 - (1 - progress) ** 3))}${suffix}`;
      if (progress < 1 && element.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function openActivityDialog(record = null) {
    const dialog = $('appDialog');
    const members = activeMembers().filter(member => member.id !== currentUser.id);
    const selectedMembers = new Set((record?.participants || [])
      .filter(participant => participant.status !== 'declined')
      .map(participant => participant.memberId));
    const selectedKinds = new Set(record
      ? recordKinds(record).filter(kind => kind !== 'orgia')
      : ['so']);
    const date = record ? new Date(record.occurred_at) : new Date();
    dialog.className = '';
    dialog.innerHTML = `<form id="activityForm">
      <h2>${record ? 'Editar registro' : 'Novo registro'}</h2>
      <label for="activityDate">Data (dd/mm/aaaa)</label>
      <input id="activityDate" name="occurredDate" type="text" inputmode="numeric" autocomplete="off"
        placeholder="dd/mm/aaaa" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" title="Use o formato dia/mês/ano."
        value="${brazilianDateInputValue(date)}" required>
      <label for="activityTime">Horário</label>
      <input id="activityTime" name="occurredTime" type="time" value="${localTimeInputValue(date)}" required>
      <fieldset class="action-options">
        <legend>Quais ações aconteceram? (escolha uma ou mais)</legend>
        ${ACTION_TYPES.map(([key, label]) => `<label class="op"><input type="checkbox" name="kinds" value="${key}" ${selectedKinds.has(key) ? 'checked' : ''}>${label}</label>`).join('')}
      </fieldset>
      <label for="activityIntensity">Intensidade do gozo</label>
      <select id="activityIntensity" name="orgasmLevel">
        <option value="">Não informar</option>
        <option value="pouco" ${record?.orgasm_level === 'pouco' ? 'selected' : ''}>Pouco</option>
        <option value="muito" ${record?.orgasm_level === 'muito' ? 'selected' : ''}>Muito</option>
      </select>
      ${members.length ? `<label for="activityTogether">Essa atividade foi junto com alguém do grupo?</label>
        <select id="activityTogether" aria-controls="activityParticipants">
          <option value="no" ${selectedMembers.size ? '' : 'selected'}>Não, foi individual</option>
          <option value="yes" ${selectedMembers.size ? 'selected' : ''}>Sim, quero convidar participante(s)</option>
        </select>
        <div id="activityParticipants" ${selectedMembers.size ? '' : 'hidden'}>
        <label for="participantIds">Quem participou?</label>
        <select id="participantIds" name="participantIds" multiple size="${Math.min(5, members.length)}" ${selectedMembers.size ? '' : 'disabled'}>
          ${members.map(member => `<option value="${esc(member.id)}" ${selectedMembers.has(member.id) ? 'selected' : ''}>${esc(member.displayName)}</option>`).join('')}
        </select><small class="sub">Cada pessoa receberá um convite. Depois de confirmar, o registro aparece no histórico dos participantes.</small>
        </div>` : ''}
      <div id="privateVideoFields" ${selectedKinds.has('video') ? '' : 'hidden'}>
        <label for="privateLink">Link privado (vídeo)</label>
        <input id="privateLink" name="privateLink" type="url" maxlength="2048" placeholder="https://..." value="${esc(record?.private_link || '')}">
      </div>
      <label for="privateNote">Observação privada</label>
      <textarea id="privateNote" name="privateNote" maxlength="5000" rows="3">${esc(record?.private_note || '')}</textarea>
      <p class="sub">Links e observações são visíveis somente para você.</p>
      <p class="error" id="activityError" role="status"></p>
      <div class="acoes"><button type="submit" class="cta">Salvar</button>
        <button type="button" data-action="close-dialog">Cancelar</button></div>
    </form>`;
    $('activityForm').querySelectorAll('input[name="kinds"]').forEach(input => {
      input.onchange = () => {
        $('privateVideoFields').hidden = !$('activityForm')
          .querySelector('input[name="kinds"][value="video"]').checked;
      };
    });
    const activityTogether = $('activityTogether');
    if (activityTogether) {
      activityTogether.onchange = event => {
        const together = event.target.value === 'yes';
        $('activityParticipants').hidden = !together;
        $('participantIds').disabled = !together;
      };
    }
    $('activityForm').onsubmit = async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      try {
        const participantIds = activityTogether?.value === 'yes' ? form.getAll('participantIds') : [];
        if (activityTogether?.value === 'yes' && !participantIds.length) {
          $('activityError').textContent = 'Escolha pelo menos um participante ou marque a atividade como individual.';
          return;
        }
        const kinds = form.getAll('kinds');
        if (!kinds.length) {
          $('activityError').textContent = 'Escolha pelo menos uma ação.';
          return;
        }
        const body = {
          occurredAt: parseBrazilianDateTime(form.get('occurredDate'), form.get('occurredTime')),
          kinds,
          orgasmLevel: form.get('orgasmLevel') || null,
          privateLink: form.get('privateLink') || null,
          privateNote: form.get('privateNote') || null,
          participantIds
        };
        await api(record ? `/api/activities/${encodeURIComponent(record.id)}` : '/api/activities', {
          method: record ? 'PATCH' : 'POST',
          body
        });
        dialog.close();
        await loadPageData();
        toast(record ? 'Registro atualizado.' : 'Registro salvo.');
        await showPage(pageKey);
      } catch (error) {
        $('activityError').textContent = error.message;
      }
    };
    dialog.showModal();
  }

  async function saveSettings(body) {
    await api('/api/settings', { method: 'PATCH', body });
    const fresh = await api('/api/settings');
    settings = { ...settings, ...fresh.settings };
    applyPreferences();
  }

  async function saveProfileColor(color) {
    try {
      await api('/api/profile', { method: 'PATCH', body: { color } });
      profile = { ...profile, color };
      await loadPageData();
      applyPreferences();
      toast('Cor atualizada.');
      await showPage('perfil');
    } catch (error) {
      if (error.status === 409 && $('customProfileColor')) {
        $('customProfileColor').value = safeColor(profile?.color);
      }
      toast(error.message);
    }
  }

  function openCropper(file) {
    if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast('Escolha uma imagem JPEG, PNG ou WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('A imagem deve ter no máximo 5 MB.');
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const dialog = $('appDialog');
      dialog.className = 'crop-dialog';
      dialog.innerHTML = `<h2>Ajustar foto</h2><p class="sub">Arraste para posicionar e use o zoom.</p>
        <canvas id="cropCanvas" width="260" height="260" aria-label="Prévia do corte"></canvas>
        <label for="cropZoom">Zoom</label><input id="cropZoom" type="range" min="1" max="3" step="0.01" value="1">
        <p class="error" id="cropError" role="status"></p>
        <div class="acoes"><button type="button" class="cta" id="useCrop">Usar foto</button>
          <button type="button" data-action="close-dialog">Cancelar</button></div>`;
      const canvas = $('cropCanvas');
      const context = canvas.getContext('2d');
      const base = 260 / Math.min(image.width, image.height);
      let zoom = 1;
      let offsetX = 0;
      let offsetY = 0;
      let previousPointer = null;
      const draw = () => {
        const width = image.width * base * zoom;
        const height = image.height * base * zoom;
        const maxX = Math.max(0, (width - 260) / 2);
        const maxY = Math.max(0, (height - 260) / 2);
        offsetX = Math.max(-maxX, Math.min(maxX, offsetX));
        offsetY = Math.max(-maxY, Math.min(maxY, offsetY));
        context.clearRect(0, 0, 260, 260);
        context.drawImage(image, (260 - width) / 2 + offsetX, (260 - height) / 2 + offsetY, width, height);
      };
      $('cropZoom').oninput = event => { zoom = Number(event.target.value); draw(); };
      canvas.onpointerdown = event => {
        previousPointer = [event.clientX, event.clientY];
        canvas.setPointerCapture(event.pointerId);
      };
      canvas.onpointermove = event => {
        if (!previousPointer) return;
        const scale = 260 / canvas.getBoundingClientRect().width;
        offsetX += (event.clientX - previousPointer[0]) * scale;
        offsetY += (event.clientY - previousPointer[1]) * scale;
        previousPointer = [event.clientX, event.clientY];
        draw();
      };
      canvas.onpointerup = canvas.onpointercancel = () => { previousPointer = null; };
      $('useCrop').onclick = () => canvas.toBlob(async blob => {
        if (!blob) {
          $('cropError').textContent = 'Não foi possível preparar a imagem.';
          return;
        }
        try {
          await api('/api/uploads', { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg' } });
          dialog.close();
          await loadPageData();
          toast('Foto atualizada.');
          await showPage('perfil');
        } catch (error) {
          $('cropError').textContent = error.message;
        }
      }, 'image/jpeg', 0.88);
      draw();
      dialog.showModal();
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      toast('Não foi possível abrir esta imagem.');
    };
    image.src = objectUrl;
  }

  async function saveAgeConsent() {
    await saveSettings({ consentVersion: CONSENT_VERSION });
    $('appDialog').close();
    await finishAppStart();
  }

  async function handleClick(event) {
    const target = event.target.closest('button, [data-page]');
    const panel = $('notificationPanel');
    if (panel && !event.target.closest('#notificationPanel') && !event.target.closest('#notifBtn')) {
      panel.hidden = true;
      notificationVisible = false;
    }
    if (!target) return;
    if (target.dataset.page || target.dataset.action) playInteractionSound();
    if (target.dataset.page) {
      await showPage(target.dataset.page);
      return;
    }
    const action = target.dataset.action;
    const value = target.dataset.value;
    const id = target.dataset.id;
    if (!action) {
      if (target.id === 'menuBtn') {
        mobileNavClosed = !mobileNavClosed;
        applyPreferences();
      } else if (target.id === 'notifBtn') {
        notificationVisible = !notificationVisible;
        panel.hidden = !notificationVisible;
        target.setAttribute('aria-expanded', String(notificationVisible));
      } else if (target.id === 'settingsBtn') {
        await showPage('configuracoes');
      } else if (target.id === 'profileBtn') {
        await showPage('perfil');
      } else if (target.id === 'logoutBtn') {
        await api('/api/auth/logout', { method: 'POST', body: {} });
        location.replace('/');
      }
      return;
    }
    if (action === 'new-activity') openActivityDialog();
    if (action === 'edit-activity') {
      const record = activities.find(item => item.id === id && item.owner_id === currentUser.id);
      if (record) openActivityDialog(record);
    }
    if (action === 'delete-activity') {
      if (!confirm('Excluir este registro permanentemente?')) return;
      try {
        await api(`/api/activities/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadPageData();
        toast('Registro excluído.');
        await showPage(pageKey);
      } catch (error) {
        toast(error.message);
      }
    }
    if (action === 'respond-invite') {
      try {
        await api(`/api/activities/${encodeURIComponent(id)}/participants/${encodeURIComponent(currentUser.id)}/respond`, {
          method: 'POST', body: { status: target.dataset.status }
        });
        await loadPageData();
        renderNotifications();
        toast(target.dataset.status === 'accepted' ? 'Participação confirmada.' : 'Convite recusado.');
        await showPage(pageKey);
      } catch (error) {
        toast(error.message);
      }
    }
    if (action === 'calendar-month') {
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + Number(value), 1);
      await showPage(pageKey);
    }
    if (action === 'calendar-scope') {
      calendarScope = value === 'group' ? 'group' : 'mine';
      await showPage(pageKey);
    }
    if (action === 'select-date') {
      selectedDate = value;
      if (pageKey === 'inicio') await showPage('calendario');
      else await showPage(pageKey);
    }
    if (action === 'chart-period') {
      chartPeriod = value;
      await showPage(pageKey);
    }
    if (action === 'member-period') {
      memberPeriod = value;
      await showPage(pageKey);
    }
    if (action === 'compare-all') {
      selectedComparisonMemberIds = null;
      await showPage('membros');
    }
    if (action === 'chart-type') {
      chartType = value;
      try {
        await saveSettings({ chartType: value });
        await showPage(pageKey);
      } catch (error) { toast(error.message); }
    }
    if (action === 'history-type') {
      historyType = value;
      await showPage('historico');
    }
    if (action === 'select-member') {
      selectedMemberId = id;
      await showPage('membros');
    }
    if (action === 'back-members') {
      selectedMemberId = null;
      await showPage('membros');
    }
    if (action === 'open-retro') retrospective(Number(value));
    if (action === 'retro-slide') nextRetrospective(Number(value));
    if (action === 'close-dialog') $('appDialog').close();
    if (action === 'choose-avatar') $('avatarFile').click();
    if (action === 'profile-color') await saveProfileColor(value);
    if (action === 'retry-page') await showPage(pageKey);
    if (action === 'consent-accept') {
      try { await saveAgeConsent(); } catch (error) {
        target.insertAdjacentHTML('afterend', `<p class="error" role="alert">${esc(error.message)}</p>`);
      }
    }
    if (action === 'consent-decline') {
      try {
        await api('/api/auth/logout', { method: 'POST', body: {} });
        location.replace('/');
      } catch (error) {
        target.insertAdjacentHTML('afterend', `<p class="error" role="alert">${esc(error.message)}</p>`);
      }
    }
  }

  function renderNotifications() {
    const panel = $('notificationPanel');
    const dot = $('notifDot');
    if (!panel) return;
    const invitations = activities.filter(record =>
      (record.participants || []).some(participant =>
        participant.memberId === currentUser?.id && participant.status === 'pending'
      )
    );
    dot.hidden = invitations.length === 0;
    panel.innerHTML = `<h2>Notificações</h2>
      ${invitations.length ? invitations.map(record => `
        <div class="item"><div class="txt"><strong>${esc(memberById(record.owner_id)?.displayName || 'Alguém do grupo')}</strong>
          convidou você para um registro.<div class="sub">${esc(formatDate(record.occurred_at))} · ${esc(activityLabel(record))}</div>
        </div><button type="button" class="cta" data-action="respond-invite" data-id="${esc(record.id)}" data-status="accepted">Confirmar</button>
        <button type="button" data-action="respond-invite" data-id="${esc(record.id)}" data-status="declined">Recusar</button></div>`).join('')
        : '<p class="sub">Nenhum convite pendente.</p>'}
      <div class="item"><div class="txt">Sua retrospectiva do mês anterior está pronta.</div>
        <button type="button" data-action="open-retro" data-value="1">Abrir</button></div>`;
  }

  document.addEventListener('click', event => { handleClick(event); });
  document.addEventListener('pointermove', dayChartReading);
  document.addEventListener('pointerdown', dayChartReading);
  document.addEventListener('submit', event => {
    if (event.target.id === 'historySearch') {
      event.preventDefault();
      historyQuery = new FormData(event.target).get('query') || '';
      showPage('historico');
    }
    if (event.target.id === 'profileForm') {
      event.preventDefault();
      const form = new FormData(event.target);
      const tags = String(form.get('tags') || '').split(',').map(tag => tag.trim()).filter(Boolean);
      const error = $('profileError');
      if (tags.length > 5 || tags.some(tag => tag.length > 16)) {
        error.textContent = 'Use no máximo 5 tags, com até 16 caracteres cada.';
        return;
      }
      api('/api/profile', { method: 'PATCH', body: {
        displayName: form.get('displayName'),
        username: form.get('username'),
        tags
      } }).then(async () => {
        await loadPageData();
        renderHeader();
        toast('Perfil salvo.');
        await showPage('perfil');
      }).catch(requestError => { error.textContent = requestError.message; });
    }
    if (event.target.id === 'settingsForm') {
      event.preventDefault();
      const form = new FormData(event.target);
      const error = $('settingsError');
      saveSettings({
        theme: form.get('theme'),
        navLayout: form.get('navLayout'),
        chartType: form.get('chartType'),
        soundEnabled: form.has('soundEnabled'),
        animationEnabled: form.has('animationEnabled'),
        largeText: form.has('largeText'),
        highContrast: form.has('highContrast')
      }).then(async () => {
        toast('Configurações salvas.');
        await showPage('configuracoes');
      }).catch(requestError => { error.textContent = requestError.message; });
    }
    if (event.target.id === 'passwordForm') {
      event.preventDefault();
      const form = new FormData(event.target);
      const error = $('passwordError');
      api('/api/auth/password/change', { method: 'POST', body: {
        currentPassword: form.get('currentPassword'),
        password: form.get('password')
      } }).then(() => {
        event.target.reset();
        error.textContent = 'Senha alterada. As outras sessões foram encerradas.';
      }).catch(requestError => { error.textContent = requestError.message; });
    }
  });
  $('appDialog').addEventListener('close', () => {
    const dialog = $('appDialog');
    dialog.className = '';
    dialog.oncancel = null;
  });
  $('appDialog').addEventListener('keydown', event => {
    if (!retrospectiveSlides.length || !$('appDialog').classList.contains('retro')) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); nextRetrospective(1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); nextRetrospective(-1); }
  });
  $('appDialog').addEventListener('touchstart', event => {
    touchStartX = event.touches[0]?.clientX ?? null;
  }, { passive: true });
  $('appDialog').addEventListener('touchend', event => {
    if (touchStartX === null || !$('appDialog').classList.contains('retro')) return;
    const delta = event.changedTouches[0].clientX - touchStartX;
    if (Math.abs(delta) > 50) nextRetrospective(delta < 0 ? 1 : -1);
    touchStartX = null;
  }, { passive: true });
  document.addEventListener('change', event => {
    if (event.target.id === 'avatarFile' && event.target.files?.[0]) {
      openCropper(event.target.files[0]);
      event.target.value = '';
    }
    if (event.target.dataset.action === 'gauge-type') {
      const value = event.target.value;
      saveSettings({ gaugeType: value }).then(async () => {
        gaugeType = value;
        await showPage(pageKey);
      }).catch(error => toast(error.message));
    }
    if (event.target.id === 'customProfileColor') {
      const color = event.target.value.toLowerCase();
      const otherMembers = (group?.members || activeMembers()).filter(member => member.id !== currentUser.id);
      if (otherMembers.some(member => safeColor(member.color).toLowerCase() === color)) {
        event.target.value = safeColor(profile?.color);
        toast('Essa cor já está sendo usada por outra pessoa do grupo.');
        return;
      }
      saveProfileColor(color);
    }
    if (event.target.dataset.action === 'compare-member' && pageKey === 'membros' && !selectedMemberId) {
      const members = activeMembers();
      const memberIds = members.map(member => member.id);
      if (!memberIds.includes(event.target.dataset.id)) return;
      const selectedIds = new Set(selectedComparisonMemberIds || memberIds);
      if (event.target.checked) selectedIds.add(event.target.dataset.id);
      else selectedIds.delete(event.target.dataset.id);
      if (!selectedIds.size) {
        event.target.checked = true;
        toast('Selecione pelo menos uma pessoa para comparar.');
        return;
      }
      selectedComparisonMemberIds = selectedIds.size === memberIds.length ? null : selectedIds;
      showPage('membros').catch(error => toast(error.message));
    }
  });

  installShell();
  (async () => {
    try {
      await refreshCsrf();
      const auth = await api('/api/auth/me');
      currentUser = auth.user;
      await startApp();
    } catch (error) {
      showLogin(error.status === 401 ? '' : error.message);
    }
  })();
})();
