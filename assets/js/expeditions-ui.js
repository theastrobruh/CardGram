/* ==========================================================================
   CardGram — Expeditions UI (#/expeditions)
   ========================================================================== */
'use strict';

(function (global) {
  function t(key, fallback) {
    const lang = (global.I18N && global.currentLang) || 'es';
    const dict = (global.I18N && global.I18N[lang]) || {};
    return dict[key] || fallback || key;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function formatMs(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = String(Math.floor(total / 3600)).padStart(2, '0');
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  let selectedContractId = null;
  let draftTeam = [];
  let pendingEventModal = null;
  let timerId = null;

  function getOwnedCards() {
    const catalog = global.CardGramCatalog;
    if (!catalog || !global.CardGramCardAdapter) return [];
    let ownedMap = global.hubBooster && global.hubBooster.owned;
    if (!ownedMap) {
      try {
        const raw = JSON.parse(global.localStorage.getItem('cardgram.booster.v1') || '{}');
        ownedMap = raw.owned || {};
      } catch (_e) {
        ownedMap = {};
      }
    }
    return global.CardGramCardAdapter.getOwnedUniversalCards(catalog.cards, ownedMap);
  }

  function ensureBoard() {
    const State = global.CardGramGameplayState;
    const Engine = global.CardGramExpeditionsEngine;
    const s = State.getState();
    const now = Date.now();
    if (!s.expeditions.board.length || now >= s.expeditions.boardRefreshAt) {
      const owned = getOwnedCards();
      s.expeditions.board = Engine.generateBoard(owned);
      s.expeditions.boardRefreshAt = now + Engine.REFRESH_INTERVAL_MS;
      State.save();
    }
  }

  function manualRefresh() {
    const State = global.CardGramGameplayState;
    const Engine = global.CardGramExpeditionsEngine;
    if (!State.spendCoins(Engine.MANUAL_REFRESH_COST)) return;
    const s = State.getState();
    s.expeditions.board = Engine.generateBoard(getOwnedCards());
    s.expeditions.boardRefreshAt = Date.now() + Engine.REFRESH_INTERVAL_MS;
    selectedContractId = null;
    draftTeam = [];
    State.save();
    render();
  }

  function busyCardIds() {
    const s = global.CardGramGameplayState.getState();
    const set = new Set();
    s.expeditions.active.forEach((exp) => {
      (exp.cardIds || []).forEach((id) => set.add(id));
    });
    return set;
  }

  function startExpedition(contract) {
    if (draftTeam.length !== 3) return;
    const State = global.CardGramGameplayState;
    const Engine = global.CardGramExpeditionsEngine;
    const s = State.getState();
    const evalRes = Engine.evaluateExpedition(contract, draftTeam);
    const now = Date.now();

    s.expeditions.active.push({
      id: `act_${now}_${Math.random().toString(36).slice(2, 6)}`,
      contract,
      cardIds: draftTeam.map((c) => c.cardId),
      teamSnapshot: draftTeam,
      efficiency: evalRes.efficiency,
      startedAt: now,
      endsAt: now + contract.durationMs
    });

    s.expeditions.board = s.expeditions.board.filter((c) => c.id !== contract.id);
    selectedContractId = null;
    draftTeam = [];
    State.save();
    render();
  }

  function claimExpedition(activeId) {
    const State = global.CardGramGameplayState;
    const Engine = global.CardGramExpeditionsEngine;
    const s = State.getState();
    const idx = s.expeditions.active.findIndex((a) => a.id === activeId);
    if (idx === -1) return;
    const exp = s.expeditions.active[idx];
    if (Date.now() < exp.endsAt) return;

    const baseRewards = Engine.computeRewards(exp.contract, exp.efficiency);
    const ev = Engine.rollMicroEvent(exp.teamSnapshot || []);

    if (ev) {
      pendingEventModal = { exp, baseRewards, ev };
      render();
      return;
    }

    finalizeClaim(exp.id, baseRewards);
  }

  function finalizeClaim(activeId, finalRewards) {
    const State = global.CardGramGameplayState;
    const s = State.getState();
    s.expeditions.active = s.expeditions.active.filter((a) => a.id !== activeId);
    s.expeditions.completedCount += 1;
    State.addRewards(finalRewards);
    pendingEventModal = null;
    render();
  }

  function resolveMicroEvent(choice) {
    if (!pendingEventModal) return;
    const { exp, baseRewards, ev } = pendingEventModal;
    let final = { coins: baseRewards.coins, packFragments: baseRewards.packFragments };

    if (ev.id === 'dusty_chest' && choice === 'risk') {
      if (Math.random() < 0.65) {
        final.packFragments += 35;
      } else {
        final.coins = Math.floor(final.coins * 0.5);
      }
    } else if (ev.id === 'collector_offer' && choice === 'trade') {
      final.coins = 0;
      final.packFragments = final.packFragments * 2;
    } else if (ev.id === 'rare_find') {
      final.packFragments += 15;
    }

    finalizeClaim(exp.id, final);
  }

  function ensureTicker() {
    if (timerId) return;
    timerId = setInterval(() => {
      const root = document.getElementById('exp-root');
      if (!root || !root.closest('[data-hub-panel="expeditions"]:not([hidden])')) return;
      document.querySelectorAll('[data-exp-ends]').forEach((node) => {
        const ends = Number(node.getAttribute('data-exp-ends')) || 0;
        const left = ends - Date.now();
        node.textContent = left <= 0 ? t('exp_ready_claim', '¡Lista para reclamar!') : formatMs(left);
      });
    }, 1000);
  }

  function render() {
    const root = document.getElementById('exp-root');
    if (!root) return;
    root.innerHTML = '';

    ensureBoard();
    ensureTicker();

    const State = global.CardGramGameplayState;
    const Engine = global.CardGramExpeditionsEngine;
    const s = State.getState();
    const owned = getOwnedCards();
    const busy = busyCardIds();

    const shell = el('div', 'gp-shell');

    // Header
    const header = el('div', 'gp-glass gp-header');
    const titleGroup = el('div', 'gp-title-group');
    titleGroup.appendChild(el('span', 'gp-micro', 'EXPEDICIONES · SINERGIA'));
    titleGroup.appendChild(el('h2', 'gp-title', t('exp_title', 'Expediciones')));
    header.appendChild(titleGroup);

    const statsRow = el('div', 'gp-stats-row');
    statsRow.appendChild(el('span', 'gp-pill', `${s.coins} Coins`));
    statsRow.appendChild(el('span', 'gp-pill', `${s.packFragments}/100 Frag`));
    const refreshBtn = el('button', 'gp-btn', `${t('exp_refresh', 'Refrescar')} (25 Coins)`);
    refreshBtn.type = 'button';
    refreshBtn.disabled = s.coins < Engine.MANUAL_REFRESH_COST;
    refreshBtn.addEventListener('click', manualRefresh);
    const backBtn = el('button', 'gp-btn', t('gp_back_home', 'Volver'));
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      if (typeof global.setHubPanel === 'function') global.setHubPanel('home');
      else global.location.hash = '#/home';
    });
    statsRow.append(refreshBtn, backBtn);
    header.appendChild(statsRow);
    shell.appendChild(header);

    // Active Expeditions
    if (s.expeditions.active.length > 0) {
      const activeGrid = el('div', 'exp-grid');
      s.expeditions.active.forEach((exp) => {
        const card = el('div', 'gp-glass exp-card');
        card.appendChild(el('span', 'gp-micro', `${t('exp_active', 'En curso')} · ${exp.efficiency}%`));
        const timer = el('strong', '', '');
        timer.setAttribute('data-exp-ends', String(exp.endsAt));
        const left = exp.endsAt - Date.now();
        timer.textContent = left <= 0 ? t('exp_ready_claim', '¡Lista para reclamar!') : formatMs(left);
        card.appendChild(timer);

        const claimBtn = el('button', 'gp-btn gp-btn-primary', t('exp_claim', 'Reclamar'));
        claimBtn.type = 'button';
        claimBtn.disabled = left > 0;
        claimBtn.addEventListener('click', () => claimExpedition(exp.id));
        card.appendChild(claimBtn);
        activeGrid.appendChild(card);
      });
      shell.appendChild(activeGrid);
    }

    // Board contracts
    const boardGrid = el('div', 'exp-grid');
    s.expeditions.board.forEach((contract) => {
      const card = el('div', 'gp-glass exp-card');
      const isSelected = selectedContractId === contract.id;
      const durInfo = Engine.DURATIONS[contract.durationId] || Engine.DURATIONS.quick;
      card.appendChild(el('span', 'gp-micro', t(durInfo.labelKey, contract.durationId)));
      card.appendChild(el('strong', '', `${contract.baseCoins} Coins · ${contract.baseFragments} Frag`));

      const evalRes = isSelected
        ? Engine.evaluateExpedition(contract, draftTeam)
        : { efficiency: 0, checks: contract.requirements.map((r) => ({ req: r, met: false })) };

      const reqList = el('div', 'exp-reqs');
      evalRes.checks.forEach(({ req, met }) => {
        const item = el('div', `exp-req-item${met ? ' is-met' : ''}`, `${met ? '✓' : '○'} ${t(req.labelKey, req.id)}${req.styleTag ? ` (${req.styleTag})` : ''}`);
        reqList.appendChild(item);
      });
      card.appendChild(reqList);

      if (isSelected) {
        card.appendChild(el('div', 'gp-pill', `${t('exp_efficiency', 'Eficiencia')}: ${evalRes.efficiency}%${evalRes.isCritical ? ' · Crítico' : ''}`));
        const slots = el('div', 'exp-slots');
        for (let i = 0; i < 3; i += 1) {
          const slot = el('div', 'exp-slot');
          const c = draftTeam[i];
          if (c) {
            const img = document.createElement('img');
            img.src = c.image;
            img.alt = c.name;
            slot.appendChild(img);
            slot.addEventListener('click', () => {
              draftTeam.splice(i, 1);
              render();
            });
          } else {
            slot.textContent = `+ ${i + 1}`;
          }
          slots.appendChild(slot);
        }
        card.appendChild(slots);

        const picker = el('div', 'exp-picker-grid');
        owned.forEach((c) => {
          const inDraft = draftTeam.some((d) => d.cardId === c.cardId);
          const isBusy = busy.has(c.cardId);
          const btn = el('button', `cb-card${inDraft ? ' is-selected' : ''}`);
          btn.type = 'button';
          btn.disabled = isBusy || (!inDraft && draftTeam.length >= 3);
          const img = document.createElement('img');
          img.src = c.image;
          img.alt = c.name;
          btn.appendChild(img);
          btn.appendChild(el('div', 'cb-card-name', isBusy ? `[En misión] ${c.name}` : c.name));
          btn.addEventListener('click', () => {
            if (inDraft) {
              draftTeam = draftTeam.filter((d) => d.cardId !== c.cardId);
            } else if (draftTeam.length < 3) {
              draftTeam.push(c);
            }
            render();
          });
          picker.appendChild(btn);
        });
        card.appendChild(picker);

        const sendBtn = el('button', 'gp-btn gp-btn-primary', t('exp_send', 'Enviar Expedición'));
        sendBtn.type = 'button';
        sendBtn.disabled = draftTeam.length !== 3;
        sendBtn.addEventListener('click', () => startExpedition(contract));
        card.appendChild(sendBtn);
      } else {
        const pickBtn = el('button', 'gp-btn gp-btn-accent', t('exp_prepare', 'Preparar Equipo'));
        pickBtn.type = 'button';
        pickBtn.addEventListener('click', () => {
          selectedContractId = contract.id;
          draftTeam = [];
          render();
        });
        card.appendChild(pickBtn);
      }

      boardGrid.appendChild(card);
    });
    shell.appendChild(boardGrid);

    // Micro-event Modal
    if (pendingEventModal) {
      const { ev } = pendingEventModal;
      const backdrop = el('div', 'gp-modal-backdrop');
      const modal = el('div', 'gp-glass gp-modal');
      modal.appendChild(el('span', 'gp-micro', t('exp_event_tag', 'MICRO-EVENTO')));
      const heroName = ev.heroCard ? ev.heroCard.name : 'Equipo';
      modal.appendChild(el('h3', 'gp-title', `${heroName}: ${t(`exp_ev_${ev.id}_title`, ev.id)}`));
      modal.appendChild(el('p', '', t(`exp_ev_${ev.id}_desc`, '')));

      const row = el('div', 'gp-stats-row');
      if (ev.id === 'dusty_chest') {
        const b1 = el('button', 'gp-btn gp-btn-primary', t('exp_ev_risk', 'Arriesgar'));
        b1.type = 'button';
        b1.addEventListener('click', () => resolveMicroEvent('risk'));
        const b2 = el('button', 'gp-btn', t('exp_ev_safe', 'Asegurar'));
        b2.type = 'button';
        b2.addEventListener('click', () => resolveMicroEvent('safe'));
        row.append(b1, b2);
      } else if (ev.id === 'collector_offer') {
        const b1 = el('button', 'gp-btn gp-btn-primary', t('exp_ev_trade', 'Cambiar por 2× Fragmentos'));
        b1.type = 'button';
        b1.addEventListener('click', () => resolveMicroEvent('trade'));
        const b2 = el('button', 'gp-btn', t('exp_ev_normal', 'Reclamar Normal'));
        b2.type = 'button';
        b2.addEventListener('click', () => resolveMicroEvent('normal'));
        row.append(b1, b2);
      } else {
        const b1 = el('button', 'gp-btn gp-btn-primary', t('exp_ev_collect', 'Recoger (+15 Frag)'));
        b1.type = 'button';
        b1.addEventListener('click', () => resolveMicroEvent('collect'));
        row.append(b1);
      }
      modal.appendChild(row);
      backdrop.appendChild(modal);
      shell.appendChild(backdrop);
    }

    root.appendChild(shell);
  }

  global.CardGramExpeditionsUI = { render };
})(window);
