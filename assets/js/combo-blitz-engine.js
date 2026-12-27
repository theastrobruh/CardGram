/* ==========================================================================
   CardGram — Combo Blitz Pure Engine (Balatro-lite)
   Zero DOM dependencies. Evaluates combos, relics, seeded PRNG, decks & runs.
   ========================================================================== */
'use strict';

(function (global) {
  const ROUND_TARGETS = [120, 240, 420, 680, 1000];
  const BASE_PLAYS = 3;
  const BASE_DISCARDS = 2;
  const HAND_SIZE = 6;
  const DECK_MIN = 15;
  const DECK_MAX = 20;

  const REWARDS_BY_STAGE = {
    0: { coins: 5, packFragments: 5 },
    1: { coins: 15, packFragments: 12 },
    2: { coins: 30, packFragments: 20 },
    3: { coins: 50, packFragments: 32 },
    4: { coins: 80, packFragments: 45 },
    5: { coins: 130, packFragments: 70 }
  };

  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || 'cardgram');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function createRng(seed) {
    let state = hashSeed(seed) || 1;
    return function next() {
      state += 0x6D2B79F5;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleWithRng(list, rng) {
    const arr = list.slice();
    const rand = rng || Math.random;
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  const RELICS = [
    {
      id: 'lupa_comun',
      nameKey: 'cb_relic_lupa_comun_name',
      descKey: 'cb_relic_lupa_comun_desc',
      onCalculateScore(ctx) {
        const count = ctx.cards.filter((c) => c.rarityTier === 1).length;
        if (count > 0) ctx.flatBonus += count * 15;
      }
    },
    {
      id: 'sello_estilo',
      nameKey: 'cb_relic_sello_estilo_name',
      descKey: 'cb_relic_sello_estilo_desc',
      onCalculateScore(ctx) {
        if (ctx.combo.id === 'style_trio' || ctx.combo.id === 'style_pair') {
          ctx.multBonus += 0.8;
        }
      }
    },
    {
      id: 'alma_coleccionista',
      nameKey: 'cb_relic_alma_coleccionista_name',
      descKey: 'cb_relic_alma_coleccionista_desc',
      onCalculateScore(ctx) {
        if (ctx.combo.id === 'varied_collection') {
          ctx.multBonus += 1.0;
        }
      }
    },
    {
      id: 'imprenta_lujo',
      nameKey: 'cb_relic_imprenta_lujo_name',
      descKey: 'cb_relic_imprenta_lujo_desc',
      onCalculateScore(ctx) {
        const count = ctx.cards.filter((c) => c.stars >= 1).length;
        if (count > 0) ctx.flatBonus += count * 10;
      }
    },
    {
      id: 'escalera_dorada',
      nameKey: 'cb_relic_escalera_dorada_name',
      descKey: 'cb_relic_escalera_dorada_desc',
      onCalculateScore(ctx) {
        if (ctx.combo.id === 'rarity_straight') {
          ctx.multBonus += 1.0;
        }
      }
    },
    {
      id: 'mano_extra',
      nameKey: 'cb_relic_mano_extra_name',
      descKey: 'cb_relic_mano_extra_desc',
      onRoundStart(roundState) {
        roundState.maxPlays += 1;
        roundState.playsLeft += 1;
      }
    },
    {
      id: 'reciclaje_rapido',
      nameKey: 'cb_relic_reciclaje_rapido_name',
      descKey: 'cb_relic_reciclaje_rapido_desc',
      onRoundStart(roundState) {
        roundState.maxDiscards += 2;
        roundState.discardsLeft += 2;
      }
    },
    {
      id: 'iman_raro',
      nameKey: 'cb_relic_iman_raro_name',
      descKey: 'cb_relic_iman_raro_desc',
      onCalculateScore(ctx) {
        const count = ctx.cards.filter((c) => c.rarityTier === 2 || c.rarityTier === 3).length;
        if (count > 0) ctx.flatBonus += count * 12;
      }
    },
    {
      id: 'combo_seguro',
      nameKey: 'cb_relic_combo_seguro_name',
      descKey: 'cb_relic_combo_seguro_desc',
      onCalculateScore(ctx) {
        if (ctx.cards.length === 3) {
          ctx.multBonus += 0.5;
        }
      }
    },
    {
      id: 'reserva_brillante',
      nameKey: 'cb_relic_reserva_brillante_name',
      descKey: 'cb_relic_reserva_brillante_desc',
      onCalculateScore(ctx) {
        ctx.multBonus += 0.4;
      }
    },
    {
      id: 'ultimo_suspiro',
      nameKey: 'cb_relic_ultimo_suspiro_name',
      descKey: 'cb_relic_ultimo_suspiro_desc',
      onCalculateScore(ctx) {
        if (ctx.playsLeftAfter === 0) {
          ctx.multBonus += 1.0;
        }
      }
    },
    {
      id: 'foco_unico',
      nameKey: 'cb_relic_foco_unico_name',
      descKey: 'cb_relic_foco_unico_desc',
      onCalculateScore(ctx) {
        if (ctx.cards.length === 1) {
          ctx.flatBonus += ctx.cards[0].basePoints;
          ctx.multBonus += 0.5;
        }
      }
    }
  ];

  function evaluateCombo(cards) {
    const list = Array.isArray(cards) ? cards : [];
    const n = list.length;
    if (n === 0) {
      return { id: 'none', nameKey: 'cb_combo_none', mult: 0 };
    }

    const styles = list.map((c) => c.styleTag);
    const tiers = list.map((c) => c.rarityTier);
    const styleCounts = {};
    const tierCounts = {};
    styles.forEach((s) => { styleCounts[s] = (styleCounts[s] || 0) + 1; });
    tiers.forEach((t) => { tierCounts[t] = (tierCounts[t] || 0) + 1; });

    const maxStyle = Math.max(...Object.values(styleCounts));
    const maxTier = Math.max(...Object.values(tierCounts));
    const sortedTiers = tiers.slice().sort((a, b) => a - b);

    if (n === 3 && (list.every((c) => c.rarityTier === 4) || list.every((c) => c.isSpecial))) {
      return { id: 'legendary_trio', nameKey: 'cb_combo_legendary_trio', mult: 4.0 };
    }
    if (n === 3 && maxStyle === 3) {
      return { id: 'style_trio', nameKey: 'cb_combo_style_trio', mult: 3.0 };
    }
    if (
      n === 3 &&
      sortedTiers[1] === sortedTiers[0] + 1 &&
      sortedTiers[2] === sortedTiers[1] + 1
    ) {
      return { id: 'rarity_straight', nameKey: 'cb_combo_rarity_straight', mult: 2.5 };
    }
    if (n === 3 && maxTier === 3) {
      return { id: 'rarity_trio', nameKey: 'cb_combo_rarity_trio', mult: 2.2 };
    }
    if (n === 3 && Object.keys(styleCounts).length === 3) {
      return { id: 'varied_collection', nameKey: 'cb_combo_varied_collection', mult: 2.0 };
    }
    if (maxStyle >= 2) {
      return { id: 'style_pair', nameKey: 'cb_combo_style_pair', mult: 1.6 };
    }
    if (maxTier >= 2) {
      return { id: 'rarity_pair', nameKey: 'cb_combo_rarity_pair', mult: 1.4 };
    }
    return { id: 'high_card', nameKey: 'cb_combo_high_card', mult: 1.0 };
  }

  function calculatePlayScore(cards, relics, options) {
    const opts = options || {};
    const combo = evaluateCombo(cards);
    const baseSum = cards.reduce((sum, c) => sum + (Number(c.basePoints) || 0), 0);

    let extraSpecialMult = 0;
    if (combo.id !== 'legendary_trio') {
      const specialCount = cards.filter((c) => c.rarityTier === 4 || c.isSpecial).length;
      extraSpecialMult = specialCount * 0.3;
    }

    const ctx = {
      cards,
      combo,
      baseSum,
      flatBonus: 0,
      multBonus: extraSpecialMult,
      playsLeftAfter: Number.isFinite(opts.playsLeftAfter) ? opts.playsLeftAfter : 1
    };

    if (opts.modifier) {
      if (opts.modifier.id === 'tier1_boost') {
        ctx.flatBonus += cards.filter((c) => c.rarityTier === 1).length * 8;
      } else if (opts.modifier.id === 'style_boost' && opts.modifier.styleTag) {
        if (cards.some((c) => c.styleTag === opts.modifier.styleTag)) {
          ctx.multBonus += 0.5;
        }
      }
    }

    (relics || []).forEach((relic) => {
      if (relic && typeof relic.onCalculateScore === 'function') {
        relic.onCalculateScore(ctx);
      }
    });

    const finalMult = Number((combo.mult + ctx.multBonus).toFixed(2));
    const total = Math.round((baseSum + ctx.flatBonus) * finalMult);

    return {
      combo,
      baseSum,
      flatBonus: ctx.flatBonus,
      multBonus: Number(ctx.multBonus.toFixed(2)),
      finalMult,
      total
    };
  }

  function buildDeck(ownedCards, mode, rng) {
    const pool = Array.isArray(ownedCards) ? ownedCards : [];
    if (pool.length === 0) return [];

    const targetSize = Math.min(DECK_MAX, Math.max(DECK_MIN, pool.length));
    let selected = [];

    if (mode === 'best') {
      selected = pool.slice().sort((a, b) => b.basePoints - a.basePoints).slice(0, targetSize);
    } else {
      selected = shuffleWithRng(pool, rng).slice(0, targetSize);
    }

    /* New players (<15 cards): duplicate copies to reach at least 15 cards */
    const deck = [];
    let idx = 0;
    while (deck.length < targetSize) {
      const src = selected[idx % selected.length];
      deck.push({
        ...src,
        instanceId: `${src.cardId}__dk${deck.length}`
      });
      idx += 1;
    }

    return shuffleWithRng(deck, rng);
  }

  function pickModifier(roundIndex, deck, rng) {
    if (roundIndex !== 2 && roundIndex !== 4) return null;
    const styles = Array.from(new Set(deck.map((c) => c.styleTag))).filter(Boolean);
    const pick = Math.floor((rng || Math.random)() * 3);
    if (pick === 0) {
      return { id: 'tier1_boost', labelKey: 'cb_mod_tier1_boost' };
    }
    if (pick === 1 && styles.length > 0) {
      const styleTag = styles[Math.floor((rng || Math.random)() * styles.length)];
      return { id: 'style_boost', styleTag, labelKey: 'cb_mod_style_boost' };
    }
    return { id: 'min_two', labelKey: 'cb_mod_min_two' };
  }

  function offerRelics(ownedRelics, rng) {
    const ownedIds = new Set((ownedRelics || []).map((r) => r.id));
    const available = RELICS.filter((r) => !ownedIds.has(r.id));
    return shuffleWithRng(available, rng).slice(0, 3);
  }

  function rewardForStage(clearedStage, isFirstDailyWin) {
    const stage = Math.max(0, Math.min(5, clearedStage));
    const base = REWARDS_BY_STAGE[stage] || REWARDS_BY_STAGE[0];
    return {
      coins: base.coins,
      packFragments: base.packFragments + (stage === 5 && isFirstDailyWin ? 30 : 0)
    };
  }

  global.CardGramComboBlitzEngine = {
    ROUND_TARGETS,
    BASE_PLAYS,
    BASE_DISCARDS,
    HAND_SIZE,
    RELICS,
    createRng,
    shuffleWithRng,
    evaluateCombo,
    calculatePlayScore,
    buildDeck,
    pickModifier,
    offerRelics,
    rewardForStage
  };
})(window);
