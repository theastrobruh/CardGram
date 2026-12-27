/* ==========================================================================
   CardGram — Gameplay State & Bridge Economy
   Manages coins, packFragments (100 = 1 free pack), Combo Blitz stats,
   and Expeditions persistence with safe defaults and migration.
   ========================================================================== */
'use strict';

(function (global) {
  const STORAGE_KEY = 'cardgram.gameplay.v1';
  const FRAGMENTS_PER_PACK = 100;

  function todayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function defaultState() {
    return {
      version: 1,
      coins: 0,
      packFragments: 0,
      comboBlitz: {
        bestScore: 0,
        bestStage: 0,
        dailySeed: todayKey(),
        dailyBestScore: 0,
        dailyFirstWinClaimed: '',
        runsPlayed: 0,
        runsWon: 0
      },
      expeditions: {
        active: [],
        board: [],
        boardRefreshAt: 0,
        completedCount: 0
      }
    };
  }

  function sanitizeState(raw) {
    const base = defaultState();
    if (!raw || typeof raw !== 'object') return base;

    base.coins = Math.max(0, Math.floor(Number(raw.coins) || 0));
    base.packFragments = Math.max(0, Math.floor(Number(raw.packFragments) || 0));

    if (raw.comboBlitz && typeof raw.comboBlitz === 'object') {
      const cb = raw.comboBlitz;
      const today = todayKey();
      const sameDay = cb.dailySeed === today;
      base.comboBlitz = {
        bestScore: Math.max(0, Math.floor(Number(cb.bestScore) || 0)),
        bestStage: Math.max(0, Math.floor(Number(cb.bestStage) || 0)),
        dailySeed: today,
        dailyBestScore: sameDay ? Math.max(0, Math.floor(Number(cb.dailyBestScore) || 0)) : 0,
        dailyFirstWinClaimed: typeof cb.dailyFirstWinClaimed === 'string' ? cb.dailyFirstWinClaimed : '',
        runsPlayed: Math.max(0, Math.floor(Number(cb.runsPlayed) || 0)),
        runsWon: Math.max(0, Math.floor(Number(cb.runsWon) || 0))
      };
    }

    if (raw.expeditions && typeof raw.expeditions === 'object') {
      const ex = raw.expeditions;
      base.expeditions = {
        active: Array.isArray(ex.active) ? ex.active.slice(0, 6) : [],
        board: Array.isArray(ex.board) ? ex.board.slice(0, 3) : [],
        boardRefreshAt: Math.max(0, Number(ex.boardRefreshAt) || 0),
        completedCount: Math.max(0, Math.floor(Number(ex.completedCount) || 0))
      };
    }

    return base;
  }

  let state = null;
  const listeners = new Set();

  function load() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      state = raw ? sanitizeState(JSON.parse(raw)) : defaultState();
    } catch (_err) {
      state = defaultState();
    }
    return state;
  }

  function save() {
    if (!state) load();
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      /* Ignore storage quota errors gracefully */
    }
    listeners.forEach((fn) => {
      try {
        fn(state);
      } catch (_err) {
        /* Ignore listener errors */
      }
    });
  }

  function getState() {
    if (!state) load();
    const today = todayKey();
    if (state.comboBlitz.dailySeed !== today) {
      state.comboBlitz.dailySeed = today;
      state.comboBlitz.dailyBestScore = 0;
      save();
    }
    return state;
  }

  function addRewards(rewards) {
    const s = getState();
    const coins = Math.max(0, Math.floor(Number(rewards && rewards.coins) || 0));
    const fragments = Math.max(0, Math.floor(Number(rewards && rewards.packFragments) || 0));
    s.coins += coins;
    s.packFragments += fragments;
    save();
    return s;
  }

  function spendCoins(amount) {
    const s = getState();
    const cost = Math.max(0, Math.floor(Number(amount) || 0));
    if (s.coins < cost) return false;
    s.coins -= cost;
    save();
    return true;
  }

  function canRedeemPack() {
    return getState().packFragments >= FRAGMENTS_PER_PACK;
  }

  function redeemPackFragments() {
    const s = getState();
    if (s.packFragments < FRAGMENTS_PER_PACK) return false;
    s.packFragments -= FRAGMENTS_PER_PACK;
    save();
    return true;
  }

  function subscribe(fn) {
    if (typeof fn === 'function') listeners.add(fn);
    return () => listeners.delete(fn);
  }

  global.CardGramGameplayState = {
    STORAGE_KEY,
    FRAGMENTS_PER_PACK,
    todayKey,
    getState,
    save,
    addRewards,
    spendCoins,
    canRedeemPack,
    redeemPackFragments,
    subscribe
  };
})(window);
