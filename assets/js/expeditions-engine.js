/* ==========================================================================
   CardGram — Expeditions Pure Engine
   Adaptive contract generator, efficiency calculator (0-150%), and
   claim-time micro-events. Zero DOM dependencies.
   ========================================================================== */
'use strict';

(function (global) {
  const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
  const MANUAL_REFRESH_COST = 25;

  const DURATIONS = {
    quick: { id: 'quick', ms: 20 * 60 * 1000, coins: 20, packFragments: 12, labelKey: 'exp_dur_quick' },
    medium: { id: 'medium', ms: 2 * 60 * 60 * 1000, coins: 50, packFragments: 30, labelKey: 'exp_dur_medium' },
    long: { id: 'long', ms: 6 * 60 * 60 * 1000, coins: 110, packFragments: 65, labelKey: 'exp_dur_long' }
  };

  function pickRandom(arr, rng) {
    if (!arr.length) return null;
    return arr[Math.floor((rng || Math.random)() * arr.length)];
  }

  function buildAdaptiveRequirements(ownedCards, rng) {
    const cards = Array.isArray(ownedCards) ? ownedCards : [];
    const styles = Array.from(new Set(cards.map((c) => c.styleTag))).filter(Boolean);
    const hasTier2Plus = cards.some((c) => c.rarityTier >= 2);
    const hasTier3Plus = cards.some((c) => c.rarityTier >= 3);
    const hasTier1 = cards.some((c) => c.rarityTier === 1);
    const hasStars = cards.some((c) => c.stars >= 1);
    const totalStars = cards.reduce((sum, c) => sum + c.stars, 0);

    const styleCounts = {};
    cards.forEach((c) => { styleCounts[c.styleTag] = (styleCounts[c.styleTag] || 0) + 1; });
    const multiStyles = Object.keys(styleCounts).filter((s) => styleCounts[s] >= 2);

    const candidates = [];

    if (hasTier3Plus) {
      candidates.push({ id: 'tier3_plus', type: 'tier_min', minTier: 3, labelKey: 'exp_req_tier3' });
    } else if (hasTier2Plus) {
      candidates.push({ id: 'tier2_plus', type: 'tier_min', minTier: 2, labelKey: 'exp_req_tier2' });
    }

    if (hasTier1) {
      candidates.push({ id: 'tier1_common', type: 'tier_exact', tier: 1, labelKey: 'exp_req_tier1' });
    }

    if (multiStyles.length > 0) {
      const targetStyle = pickRandom(multiStyles, rng);
      candidates.push({
        id: `style_pair_${targetStyle}`,
        type: 'style_min_count',
        styleTag: targetStyle,
        count: 2,
        labelKey: 'exp_req_style_pair'
      });
    } else if (cards.length >= 2) {
      candidates.push({ id: 'same_style_2', type: 'any_same_style', count: 2, labelKey: 'exp_req_any_same_style' });
    }

    if (styles.length >= 3) {
      candidates.push({ id: 'distinct_styles_3', type: 'distinct_styles', count: 3, labelKey: 'exp_req_distinct_3' });
    }

    if (hasStars) {
      candidates.push({ id: 'has_duplicate', type: 'min_stars_card', minStars: 1, labelKey: 'exp_req_has_star' });
    }

    if (totalStars >= 2) {
      candidates.push({ id: 'sum_stars_2', type: 'sum_stars', minTotal: 2, labelKey: 'exp_req_sum_stars_2' });
    }

    if (candidates.length === 0) {
      candidates.push({ id: 'any_team', type: 'team_full', labelKey: 'exp_req_any_team' });
    }

    // Shuffle and pick 2-3 requirements
    const shuffled = candidates.slice().sort(() => ((rng || Math.random)() - 0.5));
    const count = Math.min(shuffled.length, (rng || Math.random)() > 0.45 ? 3 : 2);
    return shuffled.slice(0, count);
  }

  function generateBoard(ownedCards, rng) {
    const durKeys = ['quick', 'medium', 'long'];
    return durKeys.map((durKey, idx) => {
      const dur = DURATIONS[durKey];
      return {
        id: `exp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        durationId: dur.id,
        durationMs: dur.ms,
        baseCoins: dur.coins,
        baseFragments: dur.packFragments,
        requirements: buildAdaptiveRequirements(ownedCards, rng)
      };
    });
  }

  function checkRequirement(req, team) {
    const cards = Array.isArray(team) ? team.filter(Boolean) : [];
    if (cards.length === 0) return false;

    switch (req.type) {
      case 'tier_min':
        return cards.some((c) => c.rarityTier >= req.minTier);
      case 'tier_exact':
        return cards.some((c) => c.rarityTier === req.tier);
      case 'style_min_count':
        return cards.filter((c) => c.styleTag === req.styleTag).length >= req.count;
      case 'any_same_style': {
        const counts = {};
        cards.forEach((c) => { counts[c.styleTag] = (counts[c.styleTag] || 0) + 1; });
        return Object.values(counts).some((n) => n >= req.count);
      }
      case 'distinct_styles':
        return new Set(cards.map((c) => c.styleTag)).size >= req.count;
      case 'min_stars_card':
        return cards.some((c) => c.stars >= req.minStars);
      case 'sum_stars':
        return cards.reduce((s, c) => s + c.stars, 0) >= req.minTotal;
      case 'team_full':
        return cards.length === 3;
      default:
        return false;
    }
  }

  function evaluateExpedition(contract, team) {
    const cards = Array.isArray(team) ? team.filter(Boolean) : [];
    const reqs = Array.isArray(contract && contract.requirements) ? contract.requirements : [];
    const checks = reqs.map((req) => ({
      req,
      met: checkRequirement(req, cards)
    }));

    if (cards.length < 3) {
      return {
        ready: false,
        efficiency: Math.round((cards.length / 3) * 50),
        checks,
        isCritical: false
      };
    }

    const basePct = 50;
    const metCount = checks.filter((c) => c.met).length;
    const reqPct = reqs.length > 0 ? Math.round((metCount / reqs.length) * 50) : 50;

    // Excess rarity (above Tier 1) & stars contribute up to +50%
    const rarityExcess = cards.reduce((sum, c) => sum + Math.max(0, c.rarityTier - 1) * 5, 0);
    const starExcess = cards.reduce((sum, c) => sum + c.stars * 5, 0);
    const bonusPct = Math.min(50, rarityExcess + starExcess);

    const efficiency = Math.min(150, basePct + reqPct + bonusPct);
    return {
      ready: true,
      efficiency,
      checks,
      isCritical: efficiency >= 125
    };
  }

  function computeRewards(contract, efficiency) {
    const scale = Math.max(0, Number(efficiency) || 0) / 100;
    const coins = Math.round((contract.baseCoins || 20) * scale);
    let packFragments = Math.round((contract.baseFragments || 12) * scale);
    const isCritical = efficiency >= 125;
    if (isCritical) {
      packFragments = Math.round(packFragments * 1.2);
    }
    return { coins, packFragments, isCritical };
  }

  function rollMicroEvent(team, rng) {
    const rand = rng || Math.random;
    if (rand() > 0.35) return null;
    const heroCard = pickRandom(team || [], rand);
    const roll = rand();
    if (roll < 0.34) {
      return { id: 'dusty_chest', heroCard };
    }
    if (roll < 0.68) {
      return { id: 'collector_offer', heroCard };
    }
    return { id: 'rare_find', heroCard };
  }

  global.CardGramExpeditionsEngine = {
    REFRESH_INTERVAL_MS,
    MANUAL_REFRESH_COST,
    DURATIONS,
    generateBoard,
    evaluateExpedition,
    computeRewards,
    rollMicroEvent
  };
})(window);
