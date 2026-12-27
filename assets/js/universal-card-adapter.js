/* ==========================================================================
   CardGram — Universal Card Adapter
   Converts any catalog or custom card into a rule-agnostic metadata object
   for Combo Blitz and Expeditions.
   ========================================================================== */
'use strict';

(function (global) {
  const TIER_BASE_POINTS = { 1: 10, 2: 18, 3: 28, 4: 40 };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function normalizeStyleTag(card) {
    const raw = (card && (card.collectionId || card.styleTag || card.collectionName || card.set)) || 'general';
    const slug = String(raw)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return slug || 'general';
  }

  function resolveRarityTier(rarityLabel) {
    const label = String(rarityLabel || '').trim().toLowerCase();
    if (!label) return 1;
    if (/(mythic|secret|legendary|legendaria|mítica|mitica)/.test(label)) return 4;
    if (/(ultra|super|epic|épica|epica)/.test(label)) return 3;
    if (/(rare|rara)/.test(label)) return 2;
    return 1;
  }

  function isSpecialCard(card, rarityTier) {
    if (!card) return false;
    if (card.isSpecial || card.holo || card.foil || card.fullArt) return true;
    const label = String(card.rarity || card.rarityLabel || '').toLowerCase();
    return rarityTier === 4 || /(mythic|secret|holo|foil|full\s*art)/.test(label);
  }

  function computeBasePoints(rarityTier, stars, isSpecial) {
    const tierPts = TIER_BASE_POINTS[rarityTier] || TIER_BASE_POINTS[1];
    const starPts = clamp(stars, 0, 5) * 4;
    const specialPts = isSpecial ? 8 : 0;
    return tierPts + starPts + specialPts;
  }

  function toUniversalCard(card, options) {
    const opts = options || {};
    const copiesOwned = Math.max(1, Number(opts.copiesOwned != null ? opts.copiesOwned : card && card.copiesOwned) || 1);
    const stars = clamp(copiesOwned - 1, 0, 5);
    const rarityLabel = String((card && (card.rarityLabel || card.rarity)) || 'Common');
    const rarityTier = resolveRarityTier(rarityLabel);
    const special = isSpecialCard(card, rarityTier);
    const cardId = String((card && (card.cardId || card.id)) || 'unknown');
    const instanceId = opts.instanceId || `${cardId}__${Math.random().toString(36).slice(2, 8)}`;

    return {
      instanceId,
      cardId,
      name: String((card && (card.name || card.title)) || cardId),
      image: String((card && (card.thumbFront || card.front || card.image)) || ''),
      styleTag: normalizeStyleTag(card),
      rarityTier,
      rarityLabel,
      copiesOwned,
      stars,
      isSpecial: special,
      basePoints: computeBasePoints(rarityTier, stars, special)
    };
  }

  function getOwnedUniversalCards(catalogCards, ownedMap) {
    const list = Array.isArray(catalogCards) ? catalogCards : [];
    const owned = ownedMap && typeof ownedMap === 'object' ? ownedMap : {};
    const result = [];

    list.forEach((card) => {
      const colIds = Array.isArray(owned[card.collectionId]) ? owned[card.collectionId] : [];
      const count = colIds.filter((id) => id === card.id).length;
      if (count > 0) {
        result.push(toUniversalCard(card, { copiesOwned: count, instanceId: `${card.id}__owned` }));
      }
    });

    return result;
  }

  global.CardGramCardAdapter = {
    TIER_BASE_POINTS,
    normalizeStyleTag,
    resolveRarityTier,
    isSpecialCard,
    computeBasePoints,
    toUniversalCard,
    getOwnedUniversalCards
  };
})(window);
