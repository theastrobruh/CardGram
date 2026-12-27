/* ==========================================================================
   CardGram — Combo Blitz UI (#/combo-blitz)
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

  let run = null;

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

  function startRun(deckMode, isDaily) {
    const Engine = global.CardGramComboBlitzEngine;
    const State = global.CardGramGameplayState;
    const owned = getOwnedCards();
    if (!owned.length) return;

    const seed = isDaily ? State.todayKey() : `${Date.now()}_${Math.random()}`;
    const rng = Engine.createRng(seed);
    const deck = Engine.buildDeck(owned, deckMode || 'best', rng);

    run = {
      phase: 'playing', // 'playing' | 'relic_pick' | 'summary'
      isDaily: Boolean(isDaily),
      rng,
      deck,
      drawPile: deck.slice(),
      discardPile: [],
      hand: [],
      selectedIds: new Set(),
      roundIndex: 0,
      score: 0,
      totalRunScore: 0,
      playsLeft: Engine.BASE_PLAYS,
      maxPlays: Engine.BASE_PLAYS,
      discardsLeft: Engine.BASE_DISCARDS,
      maxDiscards: Engine.BASE_DISCARDS,
      relics: [],
      relicChoices: [],
      modifier: null,
      animating: false,
      won: false,
      rewards: null
    };

    startRound(0);
    render();
  }

  function drawToHand() {
    const Engine = global.CardGramComboBlitzEngine;
    while (run.hand.length < Engine.HAND_SIZE) {
      if (run.drawPile.length === 0) {
        if (run.discardPile.length === 0) break;
        run.drawPile = Engine.shuffleWithRng(run.discardPile, run.rng);
        run.discardPile = [];
      }
      run.hand.push(run.drawPile.pop());
    }
  }

  function startRound(idx) {
    const Engine = global.CardGramComboBlitzEngine;
    run.roundIndex = idx;
    run.score = 0;
    run.selectedIds.clear();
    run.maxPlays = Engine.BASE_PLAYS;
    run.playsLeft = Engine.BASE_PLAYS;
    run.maxDiscards = Engine.BASE_DISCARDS;
    run.discardsLeft = Engine.BASE_DISCARDS;
    run.modifier = Engine.pickModifier(idx, run.deck, run.rng);

    const roundState = {
      maxPlays: run.maxPlays,
      playsLeft: run.playsLeft,
      maxDiscards: run.maxDiscards,
      discardsLeft: run.discardsLeft
    };
    run.relics.forEach((r) => {
      if (typeof r.onRoundStart === 'function') r.onRoundStart(roundState);
    });
    run.maxPlays = roundState.maxPlays;
    run.playsLeft = roundState.playsLeft;
    run.maxDiscards = roundState.maxDiscards;
    run.discardsLeft = roundState.discardsLeft;

    run.drawPile = Engine.shuffleWithRng(run.deck.slice(), run.rng);
    run.discardPile = [];
    run.hand = [];
    drawToHand();
  }

  function toggleCard(instanceId) {
    if (!run || run.phase !== 'playing' || run.animating) return;
    if (run.selectedIds.has(instanceId)) {
      run.selectedIds.delete(instanceId);
    } else if (run.selectedIds.size < 3) {
      run.selectedIds.add(instanceId);
    }
    render();
  }

  function getSelectedCards() {
    if (!run) return [];
    return run.hand.filter((c) => run.selectedIds.has(c.instanceId));
  }

  function playSelected() {
    if (!run || run.phase !== 'playing' || run.animating || run.playsLeft <= 0) return;
    const selected = getSelectedCards();
    if (selected.length === 0) return;
    if (run.modifier && run.modifier.id === 'min_two' && selected.length < 2) return;

    const Engine = global.CardGramComboBlitzEngine;
    const result = Engine.calculatePlayScore(selected, run.relics, {
      playsLeftAfter: run.playsLeft - 1,
      modifier: run.modifier
    });

    run.animating = true;
    render(true, result);

    setTimeout(() => {
      run.animating = false;
      run.playsLeft -= 1;
      run.score += result.total;
      run.totalRunScore += result.total;

      run.hand = run.hand.filter((c) => !run.selectedIds.has(c.instanceId));
      run.discardPile.push(...selected);
      run.selectedIds.clear();
      drawToHand();

      const target = Engine.ROUND_TARGETS[run.roundIndex];
      if (run.score >= target) {
        if (run.roundIndex >= Engine.ROUND_TARGETS.length - 1) {
          finishRun(true, 5);
        } else {
          run.relicChoices = Engine.offerRelics(run.relics, run.rng);
          run.phase = 'relic_pick';
        }
      } else if (run.playsLeft <= 0) {
        finishRun(false, run.roundIndex);
      }
      render();
    }, 750);
  }

  function discardSelected() {
    if (!run || run.phase !== 'playing' || run.animating || run.discardsLeft <= 0) return;
    const selected = getSelectedCards();
    if (selected.length === 0) return;

    run.discardsLeft -= 1;
    run.hand = run.hand.filter((c) => !run.selectedIds.has(c.instanceId));
    run.discardPile.push(...selected);
    run.selectedIds.clear();
    drawToHand();
    render();
  }

  function pickRelic(relicId) {
    if (!run || run.phase !== 'relic_pick') return;
    const chosen = run.relicChoices.find((r) => r.id === relicId);
    if (chosen) run.relics.push(chosen);
    run.phase = 'playing';
    startRound(run.roundIndex + 1);
    render();
  }

  function finishRun(won, clearedStage) {
    const Engine = global.CardGramComboBlitzEngine;
    const State = global.CardGramGameplayState;
    const s = State.getState();
    const today = State.todayKey();
    const isFirstDailyWin = won && s.comboBlitz.dailyFirstWinClaimed !== today;

    const rewards = Engine.rewardForStage(clearedStage, isFirstDailyWin);
    State.addRewards(rewards);

    s.comboBlitz.runsPlayed += 1;
    if (won) s.comboBlitz.runsWon += 1;
    if (run.totalRunScore > s.comboBlitz.bestScore) {
      s.comboBlitz.bestScore = run.totalRunScore;
    }
    if (clearedStage > s.comboBlitz.bestStage) {
      s.comboBlitz.bestStage = clearedStage;
    }
    if (run.isDaily && run.totalRunScore > s.comboBlitz.dailyBestScore) {
      s.comboBlitz.dailyBestScore = run.totalRunScore;
    }
    if (isFirstDailyWin) {
      s.comboBlitz.dailyFirstWinClaimed = today;
    }
    State.save();

    run.phase = 'summary';
    run.won = won;
    run.rewards = rewards;
  }

  function render(isAnimatingPlay, lastPlayResult) {
    const root = document.getElementById('cb-root');
    if (!root) return;
    root.innerHTML = '';

    const State = global.CardGramGameplayState;
    const Engine = global.CardGramComboBlitzEngine;
    const s = State.getState();
    const owned = getOwnedCards();

    const shell = el('div', 'gp-shell');

    // Header
    const header = el('div', 'gp-glass gp-header');
    const titleGroup = el('div', 'gp-title-group');
    titleGroup.appendChild(el('span', 'gp-micro', 'COMBO BLITZ · BALATRO-LITE'));
    titleGroup.appendChild(el('h2', 'gp-title', t('cb_title', 'Combo Blitz')));
    header.appendChild(titleGroup);

    const statsRow = el('div', 'gp-stats-row');
    statsRow.appendChild(el('span', 'gp-pill', `${s.coins} Coins`));
    statsRow.appendChild(el('span', 'gp-pill', `${s.packFragments}/100 Frag`));
    statsRow.appendChild(el('span', 'gp-pill', `Best ${s.comboBlitz.bestScore}`));
    const backBtn = el('button', 'gp-btn', t('gp_back_home', 'Volver'));
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      if (typeof global.setHubPanel === 'function') global.setHubPanel('home');
      else global.location.hash = '#/home';
    });
    statsRow.appendChild(backBtn);
    header.appendChild(statsRow);
    shell.appendChild(header);

    if (!owned.length) {
      const empty = el('div', 'gp-glass gp-header');
      empty.appendChild(el('p', '', t('cb_need_cards', 'Abre tu primer sobre en Sobres para jugar Combo Blitz.')));
      const goPacks = el('button', 'gp-btn gp-btn-primary', t('cb_go_packs', 'Ir a Sobres'));
      goPacks.type = 'button';
      goPacks.addEventListener('click', () => {
        if (typeof global.setHubPanel === 'function') global.setHubPanel('booster');
        else global.location.hash = '#/booster';
      });
      empty.appendChild(goPacks);
      shell.appendChild(empty);
      root.appendChild(shell);
      return;
    }

    if (!run) {
      const lobby = el('div', 'gp-glass gp-header');
      lobby.appendChild(el('p', '', t('cb_intro', 'Arma combos de 1 a 3 cartas en 5 rondas. Elige reliquias al superar cada ronda.')));
      const btns = el('div', 'gp-stats-row');
      const bestBtn = el('button', 'gp-btn gp-btn-primary', t('cb_start_best', 'Mejor Mazo'));
      bestBtn.type = 'button';
      bestBtn.addEventListener('click', () => startRun('best', false));
      const randBtn = el('button', 'gp-btn', t('cb_start_random', 'Mazo Aleatorio'));
      randBtn.type = 'button';
      randBtn.addEventListener('click', () => startRun('random', false));
      const dailyBtn = el('button', 'gp-btn gp-btn-accent', `${t('cb_start_daily', 'Reto Diario')} (${s.comboBlitz.dailyBestScore})`);
      dailyBtn.type = 'button';
      dailyBtn.addEventListener('click', () => startRun('best', true));
      btns.append(bestBtn, randBtn, dailyBtn);
      lobby.appendChild(btns);
      shell.appendChild(lobby);
      root.appendChild(shell);
      return;
    }

    if (run.phase === 'summary') {
      const sum = el('div', 'gp-glass gp-header');
      const msg = run.won ? t('cb_victory', '¡Victoria en Combo Blitz!') : t('cb_defeat', 'Fin de la partida');
      sum.appendChild(el('h3', 'gp-title', msg));
      sum.appendChild(el('p', '', `${t('cb_total_score', 'Puntaje total')}: ${run.totalRunScore} · +${run.rewards.coins} Coins · +${run.rewards.packFragments} Frag`));
      const again = el('button', 'gp-btn gp-btn-primary', t('cb_play_again', 'Jugar de nuevo'));
      again.type = 'button';
      again.addEventListener('click', () => {
        run = null;
        render();
      });
      sum.appendChild(again);
      shell.appendChild(sum);
      root.appendChild(shell);
      return;
    }

    if (run.phase === 'relic_pick') {
      const box = el('div', 'gp-glass');
      const head = el('div', 'gp-header');
      head.appendChild(el('h3', 'gp-title', t('cb_pick_relic', 'Elige 1 Reliquia')));
      box.appendChild(head);

      const grid = el('div', 'cb-relic-grid');
      run.relicChoices.forEach((relic) => {
        const card = el('button', 'cb-relic-choice');
        card.type = 'button';
        card.appendChild(el('div', 'gp-micro', 'RELIQUIA'));
        card.appendChild(el('strong', '', t(relic.nameKey, relic.id)));
        card.appendChild(el('p', '', t(relic.descKey, '')));
        card.addEventListener('click', () => pickRelic(relic.id));
        grid.appendChild(card);
      });
      box.appendChild(grid);
      shell.appendChild(box);
      root.appendChild(shell);
      return;
    }

    // Playing phase HUD
    const target = Engine.ROUND_TARGETS[run.roundIndex];
    const pct = Math.min(100, Math.round((run.score / target) * 100));
    const hud = el('div', 'gp-glass cb-hud');
    if (isAnimatingPlay && lastPlayResult && lastPlayResult.total >= target * 0.5) {
      hud.classList.add('gp-shake');
    }

    const b1 = el('div', 'cb-hud-box');
    b1.appendChild(el('div', 'gp-micro', `${t('cb_round', 'Ronda')} ${run.roundIndex + 1}/5`));
    b1.appendChild(el('div', 'cb-hud-val', `${run.score} / ${target}`));
    const bar = el('div', 'cb-progress-bar');
    const fill = el('div', 'cb-progress-fill');
    fill.style.width = `${pct}%`;
    bar.appendChild(fill);
    b1.appendChild(bar);

    const b2 = el('div', 'cb-hud-box');
    b2.appendChild(el('div', 'gp-micro', t('cb_plays', 'Jugadas')));
    b2.appendChild(el('div', 'cb-hud-val', String(run.playsLeft)));

    const b3 = el('div', 'cb-hud-box');
    b3.appendChild(el('div', 'gp-micro', t('cb_discards', 'Descartes')));
    b3.appendChild(el('div', 'cb-hud-val', String(run.discardsLeft)));

    hud.append(b1, b2, b3);
    if (run.modifier) {
      const b4 = el('div', 'cb-hud-box');
      b4.appendChild(el('div', 'gp-micro', t('cb_modifier', 'Modificador')));
      b4.appendChild(el('div', '', t(run.modifier.labelKey, run.modifier.id)));
      hud.appendChild(b4);
    }
    shell.appendChild(hud);

    // Relics strip
    if (run.relics.length > 0) {
      const relRow = el('div', 'cb-relics-row');
      run.relics.forEach((r) => {
        relRow.appendChild(el('span', 'gp-pill', t(r.nameKey, r.id)));
      });
      shell.appendChild(relRow);
    }

    // Live Preview
    const selected = getSelectedCards();
    const preview = Engine.calculatePlayScore(selected, run.relics, {
      playsLeftAfter: run.playsLeft - 1,
      modifier: run.modifier
    });
    const prevBox = el('div', 'gp-glass cb-preview');
    prevBox.appendChild(el('strong', '', selected.length ? t(preview.combo.nameKey, preview.combo.id) : t('cb_select_hint', 'Selecciona 1 a 3 cartas')));
    prevBox.appendChild(el('div', 'cb-preview-calc', `${preview.baseSum + preview.flatBonus} × ${preview.finalMult} = ${preview.total}`));
    shell.appendChild(prevBox);

    // Hand
    const handGrid = el('div', 'gp-glass cb-hand');
    run.hand.forEach((card) => {
      const isSel = run.selectedIds.has(card.instanceId);
      const btn = el('button', `cb-card${isSel ? ' is-selected' : ''}${isAnimatingPlay && isSel ? ' is-playing' : ''}`);
      btn.type = 'button';
      const img = document.createElement('img');
      img.src = card.image;
      img.alt = card.name;
      img.loading = 'lazy';
      btn.appendChild(img);
      btn.appendChild(el('div', 'cb-card-name', card.name));
      const meta = el('div', 'cb-card-meta');
      meta.appendChild(el('span', '', `T${card.rarityTier}${card.stars ? ` ★${card.stars}` : ''}`));
      meta.appendChild(el('span', '', `${card.basePoints} pts`));
      btn.appendChild(meta);
      btn.addEventListener('click', () => toggleCard(card.instanceId));
      handGrid.appendChild(btn);
    });
    shell.appendChild(handGrid);

    // Actions
    const actions = el('div', 'cb-actions');
    const minTwoBlocked = run.modifier && run.modifier.id === 'min_two' && selected.length < 2;
    const playBtn = el('button', 'gp-btn gp-btn-primary', t('cb_play_btn', 'Jugar'));
    playBtn.type = 'button';
    playBtn.disabled = selected.length === 0 || run.playsLeft <= 0 || run.animating || minTwoBlocked;
    playBtn.addEventListener('click', playSelected);

    const discBtn = el('button', 'gp-btn', t('cb_discard_btn', 'Descartar'));
    discBtn.type = 'button';
    discBtn.disabled = selected.length === 0 || run.discardsLeft <= 0 || run.animating;
    discBtn.addEventListener('click', discardSelected);

    actions.append(playBtn, discBtn);
    shell.appendChild(actions);

    root.appendChild(shell);
  }

  global.CardGramComboBlitzUI = { render };
})(window);
