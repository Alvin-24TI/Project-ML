(() => {
  'use strict';

  const DATA = window.HIDDEN_GEMS_DATA;
  if (!DATA || !Array.isArray(DATA.games)) {
    document.body.innerHTML =
      '<div style="padding:40px;color:#fff;font-family:sans-serif;text-align:center;">Data belum tersedia. Jalankan <code>generate_hidden_gems.py</code> terlebih dahulu.</div>';
    return;
  }

  const PAGE_SIZE = 24;
  const NICHE_CASUAL_TAGS = new Set([
    'Match 3',
    'Mahjong',
    'Solitaire',
    'Hidden Object',
    'NSFW',
    'Hentai',
    'Sexual Content',
    'Nudity',
  ]);

  const state = {
    activeTab: 'hidden', // 'hidden' | 'labeled' | 'predict'
    search: '',
    budget: 'all',
    genres: new Set(),
    deepDiscount: false,
    highProb: false,
    hideCasual: false,
    labeledMatch: 'all', // 'all' | 'correct' | 'wrong' | 'test_only'
    sortHidden: 'prob_desc',
    sortLabeled: 'reviews_desc',
    visibleLimit: PAGE_SIZE,

    // Manual predictor state
    manualTags: new Set(['Indie', 'Singleplayer', 'Action', 'Roguelike']),
    tagSearch: '',
  };

  const el = {
    statUnreviewed: document.getElementById('statUnreviewed'),
    statLabeled: document.getElementById('statLabeled'),
    statAuc: document.getElementById('statAuc'),
    statF1Acc: document.getElementById('statF1Acc'),
    tabCountHidden: document.getElementById('tabCountHidden'),
    tabCountLabeled: document.getElementById('tabCountLabeled'),

    mainTabs: document.querySelectorAll('.main-tab'),
    catalogView: document.getElementById('catalogView'),
    predictView: document.getElementById('predictView'),
    tabContextBanner: document.getElementById('tabContextBanner'),

    searchInput: document.getElementById('searchInput'),
    clearSearch: document.getElementById('clearSearch'),
    sortSelect: document.getElementById('sortSelect'),
    budgetChips: document.getElementById('budgetChips'),
    budgetReadout: document.getElementById('budgetReadout'),
    toggleDeepDiscount: document.getElementById('toggleDeepDiscount'),
    toggleHighProb: document.getElementById('toggleHighProb'),
    toggleHideCasual: document.getElementById('toggleHideCasual'),
    labeledFilterGroup: document.getElementById('labeledFilterGroup'),
    labeledAccuracyBadge: document.getElementById('labeledAccuracyBadge'),
    matchChips: document.getElementById('matchChips'),
    genreChips: document.getElementById('genreChips'),
    btnResetFilters: document.getElementById('btnResetFilters'),

    visibleCount: document.getElementById('visibleCount'),
    filteredCount: document.getElementById('filteredCount'),
    activeFilterSummary: document.getElementById('activeFilterSummary'),

    gamesGrid: document.getElementById('gamesGrid'),
    emptyState: document.getElementById('emptyState'),
    btnEmptyReset: document.getElementById('btnEmptyReset'),
    loadMoreWrap: document.getElementById('loadMoreWrap'),
    btnLoadMore: document.getElementById('btnLoadMore'),
    btnShowAll: document.getElementById('btnShowAll'),

    // Manual Predictor elements
    predictForm: document.getElementById('predictForm'),
    inputGameName: document.getElementById('inputGameName'),
    inputOrigPrice: document.getElementById('inputOrigPrice'),
    inputDiscount: document.getElementById('inputDiscount'),
    previewDiscPrice: document.getElementById('previewDiscPrice'),
    previewSaving: document.getElementById('previewSaving'),
    previewTier: document.getElementById('previewTier'),
    selectedTagCount: document.getElementById('selectedTagCount'),
    btnClearTags: document.getElementById('btnClearTags'),
    selectedTagsBox: document.getElementById('selectedTagsBox'),
    tagSearchInput: document.getElementById('tagSearchInput'),
    availableTagsPicker: document.getElementById('availableTagsPicker'),
    btnPredictSubmit: document.getElementById('btnPredictSubmit'),
    predictPlaceholder: document.getElementById('predictPlaceholder'),
    predictResult: document.getElementById('predictResult'),

    btnModelInfo: document.getElementById('btnModelInfo'),
    gameModal: document.getElementById('gameModal'),
    gameModalBody: document.getElementById('gameModalBody'),
    modelModal: document.getElementById('modelModal'),
    modelMetricsGrid: document.getElementById('modelMetricsGrid'),
    featureImportanceList: document.getElementById('featureImportanceList'),
  };

  const BUDGET_LABELS = {
    all: 'Semua Harga',
    '2': 'Maksimal $2',
    '5': 'Maksimal $5 (Hemat)',
    '10': 'Maksimal $10',
    '20': 'Maksimal $20',
    '20+': 'Di atas $20',
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatUsd(val) {
    if (Number(val) === 0) return 'Gratis';
    return '$' + Number(val).toFixed(2);
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString('id-ID');
  }

  function getProbClasses(pct) {
    if (pct >= 72) return { text: 'prob-high', fill: 'fill-high' };
    if (pct >= 60) return { text: 'prob-med', fill: 'fill-med' };
    if (pct >= 50) return { text: 'prob-mid', fill: 'fill-mid' };
    return { text: 'prob-low', fill: 'fill-low' };
  }

  function getSteamHeaderUrl(appId) {
    if (!appId) return '';
    return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;
  }

  function getInitials(name) {
    const words = String(name).trim().split(/\s+/).filter(Boolean);
    return words.slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'SG';
  }

  // Init Hero Stats
  function initStats() {
    const meta = DATA.meta || {};
    const unrevCount = (DATA.games || []).length;
    const labeledCount = (DATA.labeled_games || []).length;

    el.statUnreviewed.textContent = formatNumber(unrevCount);
    el.statLabeled.textContent = formatNumber(labeledCount);
    el.tabCountHidden.textContent = formatNumber(unrevCount);
    el.tabCountLabeled.textContent = formatNumber(labeledCount);
    el.statAuc.textContent = meta.test_roc_auc ? meta.test_roc_auc.toFixed(4) : '—';
    el.statF1Acc.textContent =
      meta.test_f1 && meta.test_accuracy
        ? `${meta.test_f1.toFixed(2)} / ${(meta.test_accuracy * 100).toFixed(1)}%`
        : '—';
  }

  function updateSortOptions() {
    if (state.activeTab === 'labeled') {
      el.sortSelect.innerHTML = `
        <option value="reviews_desc">Paling Populer (Jumlah Ulasan)</option>
        <option value="actual_desc">Skor Asli Steam Tertinggi</option>
        <option value="prob_desc">Peluang Prediksi Model Tertinggi</option>
        <option value="price_asc">Harga Termurah</option>
        <option value="discount_desc">Diskon Terbesar</option>
        <option value="name_asc">Judul (A–Z)</option>
      `;
      el.sortSelect.value = state.sortLabeled;
    } else {
      el.sortSelect.innerHTML = `
        <option value="prob_desc">Peluang Positif Tertinggi</option>
        <option value="price_asc">Harga Termurah</option>
        <option value="discount_desc">Diskon Terbesar</option>
        <option value="name_asc">Judul (A–Z)</option>
      `;
      el.sortSelect.value = state.sortHidden;
    }
  }

  function renderGenreChips() {
    const genres =
      state.activeTab === 'labeled'
        ? DATA.genres_labeled || DATA.genres || []
        : DATA.genres || [];
    el.genreChips.innerHTML = genres
      .map((g) => {
        const activeCls = state.genres.has(g.name) ? ' active' : '';
        return `
        <button class="chip${activeCls}" data-genre="${escapeHtml(g.name)}" type="button">
          <span>${escapeHtml(g.name)}</span>
          <span class="chip-count">${g.count}</span>
        </button>`;
      })
      .join('');
  }

  function updateContextBanner() {
    if (state.activeTab === 'labeled') {
      const labeled = DATA.labeled_games || [];
      const correctCount = labeled.filter((g) => g.is_correct).length;
      const pct = labeled.length ? ((correctCount / labeled.length) * 100).toFixed(1) : '0';
      el.labeledAccuracyBadge.textContent = `Cocok: ${formatNumber(correctCount)} / ${formatNumber(labeled.length)} (${pct}%)`;
      el.tabContextBanner.innerHTML = `
        <div>
          <strong>Katalog Berlabel (1.891 Game):</strong> Menampilkan game Steam yang sudah punya skor ulasan asli — diurutkan dari yang paling populer agar Anda bisa membandingkan <strong>Prediksi Random Forest vs Skor Asli Steam</strong>.
        </div>
      `;
    } else {
      el.tabContextBanner.innerHTML = `
        <div>
          <strong>Hidden Gems (828 Game Tanpa Skor Ulasan):</strong> Game dengan status <em>Need more user reviews</em> atau belum ada ulasan, diurutkan otomatis berdasarkan probabilitas <strong>Positif Tinggi</strong> dari model Random Forest.
        </div>
      `;
    }
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    state.visibleLimit = PAGE_SIZE;

    el.mainTabs.forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    if (tabName === 'predict') {
      el.catalogView.classList.add('hidden');
      el.predictView.classList.remove('hidden');
      return;
    }

    el.predictView.classList.add('hidden');
    el.catalogView.classList.remove('hidden');
    el.labeledFilterGroup.classList.toggle('hidden', tabName !== 'labeled');

    updateContextBanner();
    updateSortOptions();
    renderGenreChips();
    renderCatalog();
  }

  function getActiveDataset() {
    return state.activeTab === 'labeled' ? DATA.labeled_games || [] : DATA.games || [];
  }

  function getFilteredGames() {
    const q = state.search.trim().toLowerCase();
    const dataset = getActiveDataset();

    const filtered = dataset.filter((g) => {
      // Budget
      if (state.budget === '2' && g.disc_price > 2) return false;
      if (state.budget === '5' && g.disc_price > 5) return false;
      if (state.budget === '10' && g.disc_price > 10) return false;
      if (state.budget === '20' && g.disc_price > 20) return false;
      if (state.budget === '20+' && g.disc_price <= 20) return false;

      // Quick toggles
      if (state.deepDiscount && g.discount < 50) return false;
      if (state.highProb && g.prob_pct < 60) return false;
      if (state.hideCasual && g.tags.some((t) => NICHE_CASUAL_TAGS.has(t))) return false;

      // Labeled-only comparison filter
      if (state.activeTab === 'labeled') {
        if (state.labeledMatch === 'correct' && !g.is_correct) return false;
        if (state.labeledMatch === 'wrong' && g.is_correct) return false;
        if (state.labeledMatch === 'test_only' && g.split !== 'Test') return false;
      }

      // Genre filter
      if (state.genres.size > 0) {
        for (const genre of state.genres) {
          if (!g.tags.includes(genre)) return false;
        }
      }

      // Search
      if (q) {
        const inName = g.name.toLowerCase().includes(q);
        const inTags = g.tags.some((t) => t.toLowerCase().includes(q));
        if (!inName && !inTags) return false;
      }

      return true;
    });

    const sortKey = state.activeTab === 'labeled' ? state.sortLabeled : state.sortHidden;
    const sorted = filtered.slice();
    if (sortKey === 'reviews_desc') {
      sorted.sort((a, b) => (b.n_reviews || 0) - (a.n_reviews || 0) || (b.actual_score || 0) - (a.actual_score || 0));
    } else if (sortKey === 'actual_desc') {
      sorted.sort((a, b) => (b.actual_score || 0) - (a.actual_score || 0) || (b.n_reviews || 0) - (a.n_reviews || 0));
    } else if (sortKey === 'prob_desc') {
      sorted.sort((a, b) => b.prob - a.prob || b.discount - a.discount || a.disc_price - b.disc_price);
    } else if (sortKey === 'price_asc') {
      sorted.sort((a, b) => a.disc_price - b.disc_price || b.prob - a.prob);
    } else if (sortKey === 'discount_desc') {
      sorted.sort((a, b) => b.discount - a.discount || b.prob - a.prob);
    } else if (sortKey === 'name_asc') {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }

    return sorted;
  }

  function hasActiveFilters() {
    return (
      state.search.trim() !== '' ||
      state.budget !== 'all' ||
      state.genres.size > 0 ||
      state.deepDiscount ||
      state.highProb ||
      state.hideCasual ||
      (state.activeTab === 'labeled' && state.labeledMatch !== 'all')
    );
  }

  function renderCard(g, isLabeled) {
    const probCls = getProbClasses(g.prob_pct);
    const imgUrl = getSteamHeaderUrl(g.app_id);
    const displayTags = g.tags.slice(0, 5);
    const extraTags = g.tags.length > 5 ? g.tags.length - 5 : 0;

    const statusBadgeText = isLabeled
      ? `${formatNumber(g.n_reviews)} ulasan`
      : g.review_status;

    const scoreBlock = isLabeled
      ? `
        <div class="compare-box">
          <div class="compare-top">
            <span class="match-badge ${g.is_correct ? 'match-ok' : 'match-miss'}">
              ${g.is_correct ? '✓ Prediksi Cocok' : '✗ Prediksi Melenceng'}
            </span>
            <span class="split-pill">${escapeHtml(g.split)}</span>
          </div>
          <div class="compare-cols">
            <div class="compare-col">
              <span class="compare-col-lbl">Prediksi Model RF</span>
              <span class="compare-col-val ${probCls.text}">${g.prob_pct.toFixed(1)}%</span>
              <span class="compare-col-sub">${escapeHtml(g.pred_label)}</span>
            </div>
            <div class="compare-col">
              <span class="compare-col-lbl">Skor Asli Steam</span>
              <span class="compare-col-val ${g.actual_score >= 80 ? 'prob-high' : 'prob-mid'}">${g.actual_score}%</span>
              <span class="compare-col-sub">${escapeHtml(g.actual_label)}</span>
            </div>
          </div>
        </div>
      `
      : `
        <div class="prob-box">
          <div class="prob-header">
            <span class="prob-label">Peluang Positif · ${escapeHtml(g.tier)}</span>
            <span class="prob-value ${probCls.text}">${g.prob_pct.toFixed(1)}%</span>
          </div>
          <div class="prob-track">
            <div class="prob-fill ${probCls.fill}" style="width: ${Math.min(100, Math.max(4, g.prob_pct))}%"></div>
          </div>
        </div>
      `;

    return `
      <article class="game-card" data-appid="${escapeHtml(g.app_id)}">
        <div class="card-media">
          ${
            imgUrl
              ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(g.name)}" loading="lazy"
                   onerror="this.parentElement.innerHTML = '<div class=\\'card-media-fallback\\'><span class=\\'fallback-initials\\'>${escapeHtml(getInitials(g.name))}</span><span class=\\'fallback-sub\\'>Steam App #${escapeHtml(g.app_id)}</span></div><span class=\\'card-rank\\'>#${g.rank}</span><span class=\\'card-status-badge\\'>${escapeHtml(statusBadgeText)}</span>'" />`
              : `<div class="card-media-fallback"><span class="fallback-initials">${escapeHtml(getInitials(g.name))}</span><span class="fallback-sub">Steam Game</span></div>`
          }
          <span class="card-rank">#${g.rank}</span>
          <span class="card-status-badge">${escapeHtml(statusBadgeText)}</span>
        </div>

        <div class="card-body">
          <h3 class="card-title" title="${escapeHtml(g.name)}">${escapeHtml(g.name)}</h3>

          ${scoreBlock}

          <div class="card-tags">
            ${displayTags
              .map(
                (tag) =>
                  `<button type="button" class="tag-pill" data-tag-click="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`
              )
              .join('')}
            ${extraTags > 0 ? `<span class="tag-pill" style="cursor:default;opacity:0.7;">+${extraTags}</span>` : ''}
          </div>

          <div class="card-footer">
            <div class="price-row">
              <div class="price-values">
                <span class="price-disc">${formatUsd(g.disc_price)}</span>
                ${g.discount > 0 ? `<span class="price-orig">${formatUsd(g.orig_price)}</span>` : ''}
              </div>
              ${g.discount > 0 ? `<span class="discount-badge">-${g.discount}%</span>` : ''}
            </div>

            <div class="card-actions">
              <a class="btn btn-steam" href="${escapeHtml(g.link)}" target="_blank" rel="noopener noreferrer">
                Lihat di Steam
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                  <polyline points="15 3 21 3 21 9"></polyline>
                  <line x1="10" y1="14" x2="21" y2="3"></line>
                </svg>
              </a>
              <button class="btn btn-secondary btn-detail" type="button" data-detail-appid="${escapeHtml(g.app_id)}" data-detail-mode="${isLabeled ? 'labeled' : 'hidden'}">
                Detail
              </button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderCatalog() {
    const isLabeled = state.activeTab === 'labeled';
    const filtered = getFilteredGames();
    const toShow = filtered.slice(0, state.visibleLimit);

    el.filteredCount.textContent = formatNumber(filtered.length);
    el.visibleCount.textContent = formatNumber(toShow.length);
    el.btnResetFilters.classList.toggle('hidden', !hasActiveFilters());

    const parts = [];
    if (state.budget !== 'all') parts.push(BUDGET_LABELS[state.budget]);
    if (state.genres.size > 0) parts.push(`Genre: ${Array.from(state.genres).join(' + ')}`);
    if (state.deepDiscount) parts.push('Diskon ≥ 50%');
    if (state.highProb) parts.push('Peluang ≥ 60%');
    if (state.hideCasual) parts.push('Tanpa Match-3/NSFW');
    if (isLabeled && state.labeledMatch !== 'all') {
      const lblMap = { correct: 'Prediksi Cocok', wrong: 'Prediksi Melenceng', test_only: 'Data Uji (Test)' };
      parts.push(lblMap[state.labeledMatch]);
    }
    if (state.search.trim()) parts.push(`"${state.search.trim()}"`);
    el.activeFilterSummary.textContent = parts.length ? `· Filter: ${parts.join(' · ')}` : '';

    if (filtered.length === 0) {
      el.gamesGrid.innerHTML = '';
      el.emptyState.classList.remove('hidden');
      el.loadMoreWrap.classList.add('hidden');
      return;
    }

    el.emptyState.classList.add('hidden');
    el.gamesGrid.innerHTML = toShow.map((g) => renderCard(g, isLabeled)).join('');

    const remaining = filtered.length - toShow.length;
    if (remaining > 0) {
      el.loadMoreWrap.classList.remove('hidden');
      el.btnLoadMore.textContent = `Muat Lebih Banyak (+${Math.min(PAGE_SIZE, remaining)})`;
      el.btnShowAll.textContent = `Tampilkan Semua (${formatNumber(filtered.length)})`;
    } else {
      el.loadMoreWrap.classList.add('hidden');
    }
  }

  function resetFilters() {
    state.search = '';
    state.budget = 'all';
    state.genres.clear();
    state.deepDiscount = false;
    state.highProb = false;
    state.hideCasual = false;
    state.labeledMatch = 'all';
    state.visibleLimit = PAGE_SIZE;

    el.searchInput.value = '';
    el.clearSearch.classList.add('hidden');
    el.toggleDeepDiscount.checked = false;
    el.toggleHighProb.checked = false;
    el.toggleHideCasual.checked = false;
    el.budgetReadout.textContent = BUDGET_LABELS.all;

    el.budgetChips.querySelectorAll('.chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.budget === 'all');
    });
    el.matchChips.querySelectorAll('.chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.match === 'all');
    });
    el.genreChips.querySelectorAll('.chip').forEach((btn) => {
      btn.classList.remove('active');
    });

    renderCatalog();
  }

  // =========================================================
  // TAB 3: CEK GAME INCARANMU (PREDIKSI MANUAL)
  // =========================================================
  const PRESETS = {
    indie_roguelike: {
      name: 'Indie Roguelike Baru',
      orig_price: 14.99,
      discount: 20,
      tags: ['Indie', 'Action', 'Roguelike', 'Roguelite', 'Singleplayer', '2D', 'Pixel Graphics', 'Replay Value'],
    },
    aaa_action: {
      name: 'AAA Action RPG',
      orig_price: 59.99,
      discount: 40,
      tags: ['Action', 'RPG', 'Open World', 'Story Rich', 'Singleplayer', '3D', 'Atmospheric', 'Exploration'],
    },
    cozy_pixel: {
      name: 'Cozy Pixel Life Sim',
      orig_price: 9.99,
      discount: 50,
      tags: ['Indie', 'Casual', 'Simulation', 'Relaxing', 'Pixel Graphics', '2D', 'Cute', 'Singleplayer', 'Crafting'],
    },
  };

  function getPriceTierLabel(orig) {
    if (orig < 5) return '< $5';
    if (orig < 10) return '$5 – $10';
    if (orig < 20) return '$10 – $20';
    if (orig < 40) return '$20 – $40';
    return '> $40';
  }

  function updatePricePreview() {
    const orig = Math.max(0, parseFloat(el.inputOrigPrice.value) || 0);
    const disc = Math.min(100, Math.max(0, parseFloat(el.inputDiscount.value) || 0));
    const discPrice = orig * (1 - disc / 100);
    const saving = Math.max(0, orig - discPrice);

    el.previewDiscPrice.textContent = formatUsd(discPrice);
    el.previewSaving.textContent = formatUsd(saving);
    el.previewTier.textContent = getPriceTierLabel(orig);
  }

  function renderManualTagPicker() {
    const selected = Array.from(state.manualTags);
    el.selectedTagCount.textContent = `${selected.length} dipilih`;
    el.btnClearTags.classList.toggle('hidden', selected.length === 0);

    if (selected.length === 0) {
      el.selectedTagsBox.innerHTML =
        '<span class="selected-placeholder">Belum ada tag dipilih — klik tag di bawah ini (disarankan 4–12 tag).</span>';
    } else {
      el.selectedTagsBox.innerHTML = selected
        .map(
          (t) =>
            `<button type="button" class="selected-tag-chip" data-remove-tag="${escapeHtml(t)}">${escapeHtml(t)} &times;</button>`
        )
        .join('');
    }

    const q = state.tagSearch.trim().toLowerCase();
    const allTags = DATA.model_tags || [];
    const filteredTags = allTags.filter((t) => !q || t.name.toLowerCase().includes(q));
    const visibleTags = q ? filteredTags.slice(0, 60) : filteredTags.slice(0, 48);

    el.availableTagsPicker.innerHTML = visibleTags
      .map((t) => {
        const isSel = state.manualTags.has(t.name);
        return `
          <button type="button" class="chip${isSel ? ' active' : ''}" data-pick-tag="${escapeHtml(t.name)}">
            <span>${escapeHtml(t.name)}</span>
          </button>`;
      })
      .join('');
  }

  // Fallback offline predictor (Logistic Regression exact weights) jika dibuka lewat file:// tanpa server.py
  function predictOfflineFallback(origPrice, discount, tags) {
    const fb = DATA.fallback_model;
    const discPrice = origPrice * (1 - discount / 100);
    const saving = Math.max(0, origPrice - discPrice);
    const logOrig = Math.log1p(origPrice);
    const logDisc = Math.log1p(discPrice);
    const nTags = tags.length;

    const rawNums = [discount, origPrice, discPrice, logOrig, logDisc, saving, nTags];
    const scaledNums = {};
    fb.num_cols.forEach((col, i) => {
      scaledNums[col] = (rawNums[i] - fb.scaler_mean[i]) / (fb.scaler_scale[i] || 1);
    });

    const tierKey =
      origPrice < 5
        ? 'tier_<5'
        : origPrice < 10
        ? 'tier_5-10'
        : origPrice < 20
        ? 'tier_10-20'
        : origPrice < 40
        ? 'tier_20-40'
        : 'tier_>40';

    const tagSet = new Set(tags);
    const matchedTags = [];
    let z = fb.intercept;

    fb.feature_names.forEach((fname, idx) => {
      let x = 0;
      if (fname in scaledNums) {
        x = scaledNums[fname];
      } else if (fname === 'is_cheap') {
        x = discPrice < 5 ? 1 : 0;
      } else if (fname === 'deep_discount') {
        x = discount >= 75 ? 1 : 0;
      } else if (fname === tierKey) {
        x = 1;
      } else if (fname.startsWith('tag_')) {
        const tName = fname.slice(4);
        if (tagSet.has(tName)) {
          x = 1;
          matchedTags.push(tName);
        }
      }
      z += x * fb.coef[idx];
    });

    const prob = 1 / (1 + Math.exp(-z));
    const predClass = prob >= 0.5 ? 1 : 0;
    const tier =
      prob >= 0.72
        ? 'Sangat Potensial'
        : prob >= 0.6
        ? 'Potensial Tinggi'
        : prob >= 0.5
        ? 'Cukup Menjanjikan'
        : 'Perlu Pertimbangan';

    return {
      engine: 'Offline Fallback (Logistic Regression · Buka via server.py untuk Live Random Forest)',
      prob: Number(prob.toFixed(4)),
      prob_pct: Number((prob * 100).toFixed(1)),
      pred_target: predClass,
      pred_label: predClass === 1 ? 'Positif Tinggi (≥ 80%)' : 'Kurang Positif (< 80%)',
      tier,
      orig_price: Number(origPrice.toFixed(2)),
      disc_price: Number(discPrice.toFixed(2)),
      discount: Math.round(discount),
      saving: Number(saving.toFixed(2)),
      n_tags: nTags,
      matched_tags: matchedTags,
    };
  }

  function renderPredictionResult(res, gameName) {
    const probCls = getProbClasses(res.prob_pct);
    const displayName = gameName.trim() || 'Game Incaranmu';
    const steamSearchUrl = gameName.trim()
      ? `https://store.steampowered.com/search/?term=${encodeURIComponent(gameName.trim())}`
      : 'https://store.steampowered.com/';

    el.predictPlaceholder.classList.add('hidden');
    el.predictResult.classList.remove('hidden');

    el.predictResult.innerHTML = `
      <div class="result-header">
        <strong style="font-size:1.08rem;">${escapeHtml(displayName)}</strong>
        <span class="engine-badge">${escapeHtml(res.engine)}</span>
      </div>

      <div class="result-score-box">
        <div class="result-score-number ${probCls.text}">${res.prob_pct.toFixed(1)}%</div>
        <div class="result-verdict">${escapeHtml(res.pred_label)}</div>
        <div class="result-tier-sub">Kategori Prediksi: <strong>${escapeHtml(res.tier)}</strong></div>
        <div class="prob-track" style="margin-top:14px;height:10px;">
          <div class="prob-fill ${probCls.fill}" style="width:${Math.min(100, Math.max(4, res.prob_pct))}%"></div>
        </div>
      </div>

      <div class="result-summary-grid">
        <div class="result-stat">
          <span>Harga Setelah Diskon</span>
          <strong>${formatUsd(res.disc_price)} ${res.discount > 0 ? `(-${res.discount}%)` : ''}</strong>
        </div>
        <div class="result-stat">
          <span>Harga Asli / Hemat</span>
          <strong>${formatUsd(res.orig_price)} · Hemat ${formatUsd(res.saving)}</strong>
        </div>
        <div class="result-stat">
          <span>Tag Dikenali Model</span>
          <strong>${res.matched_tags.length} dari ${res.n_tags} tag</strong>
        </div>
        <div class="result-stat">
          <span>Rekomendasi Singkat</span>
          <strong>${res.prob_pct >= 65 ? 'Layak Dilirik 👍' : res.prob_pct >= 50 ? 'Cek Trailer Dulu 👀' : 'Waspada / Cek Review ⚠️'}</strong>
        </div>
      </div>

      ${
        res.matched_tags.length > 0
          ? `
          <div style="margin-bottom:16px;">
            <span class="filter-title">Tag yang Diproses Model</span>
            <div class="modal-all-tags">
              ${res.matched_tags.map((t) => `<span class="tag-pill" style="cursor:default;">${escapeHtml(t)}</span>`).join('')}
            </div>
          </div>`
          : ''
      }

      <a class="btn btn-steam" style="width:100%;" href="${escapeHtml(steamSearchUrl)}" target="_blank" rel="noopener noreferrer">
        ${gameName.trim() ? `Cari "${escapeHtml(gameName.trim())}" di Steam Store ↗` : 'Buka Steam Store ↗'}
      </a>
    `;
  }

  async function handleManualPredict(e) {
    e.preventDefault();
    const gameName = el.inputGameName.value;
    const origPrice = Math.max(0, parseFloat(el.inputOrigPrice.value) || 0);
    const discount = Math.min(100, Math.max(0, parseFloat(el.inputDiscount.value) || 0));
    const tags = Array.from(state.manualTags);

    el.btnPredictSubmit.disabled = true;
    el.btnPredictSubmit.textContent = 'Menghitung prediksi Random Forest...';

    try {
      const resp = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orig_price: origPrice, discount, tags }),
      });
      if (!resp.ok) throw new Error('API error');
      const result = await resp.json();
      renderPredictionResult(result, gameName);
    } catch (_) {
      const fallbackResult = predictOfflineFallback(origPrice, discount, tags);
      renderPredictionResult(fallbackResult, gameName);
    } finally {
      el.btnPredictSubmit.disabled = false;
      el.btnPredictSubmit.textContent = 'Prediksi Peluang Positif Tinggi';
    }
  }

  // Modals
  function openModal(modalEl) {
    modalEl.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(modalEl) {
    modalEl.classList.add('hidden');
    document.body.style.overflow = '';
  }

  function openGameDetail(appId, mode) {
    const list = mode === 'labeled' ? DATA.labeled_games || [] : DATA.games || [];
    const g = list.find((item) => String(item.app_id) === String(appId));
    if (!g) return;

    const isLabeled = mode === 'labeled';
    const probCls = getProbClasses(g.prob_pct);
    const imgUrl = getSteamHeaderUrl(g.app_id);

    const comparisonHtml = isLabeled
      ? `
        <div class="compare-box" style="margin:14px 0;">
          <div class="compare-top">
            <span class="match-badge ${g.is_correct ? 'match-ok' : 'match-miss'}">
              ${g.is_correct ? '✓ Prediksi Model Cocok dengan Steam' : '✗ Prediksi Model Melenceng dari Steam'}
            </span>
            <span class="split-pill">${escapeHtml(g.split)}</span>
          </div>
          <div class="compare-cols">
            <div class="compare-col">
              <span class="compare-col-lbl">Prediksi Model Random Forest</span>
              <span class="compare-col-val ${probCls.text}">${g.prob_pct.toFixed(1)}%</span>
              <span class="compare-col-sub">${escapeHtml(g.pred_label)}</span>
            </div>
            <div class="compare-col">
              <span class="compare-col-lbl">Skor Asli Steam (${formatNumber(g.n_reviews)} ulasan)</span>
              <span class="compare-col-val ${g.actual_score >= 80 ? 'prob-high' : 'prob-mid'}">${g.actual_score}%</span>
              <span class="compare-col-sub">${escapeHtml(g.actual_label)}</span>
            </div>
          </div>
        </div>
      `
      : `
        <div class="prob-box" style="margin:14px 0;">
          <div class="prob-header">
            <span class="prob-label">Skor Probabilitas Random Forest (${escapeHtml(g.tier)})</span>
            <span class="prob-value ${probCls.text}">${g.prob_pct.toFixed(1)}%</span>
          </div>
          <div class="prob-track">
            <div class="prob-fill ${probCls.fill}" style="width:${g.prob_pct}%"></div>
          </div>
        </div>
      `;

    el.gameModalBody.innerHTML = `
      ${
        imgUrl
          ? `<img class="modal-game-cover" src="${escapeHtml(imgUrl)}" alt="${escapeHtml(g.name)}" onerror="this.style.display='none'" />`
          : ''
      }
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
        <span class="chip active" style="cursor:default;padding:3px 10px;">Peringkat #${g.rank}</span>
        <span class="chip" style="cursor:default;padding:3px 10px;">${isLabeled ? `${formatNumber(g.n_reviews)} Ulasan Steam` : escapeHtml(g.review_status)}</span>
      </div>
      <h2 id="modalGameTitle" class="modal-heading">${escapeHtml(g.name)}</h2>

      ${comparisonHtml}

      <div class="modal-meta-row">
        <div class="modal-meta-pill">Harga Diskon: <strong>${formatUsd(g.disc_price)}</strong></div>
        <div class="modal-meta-pill">Harga Asli: <strong>${formatUsd(g.orig_price)}</strong></div>
        <div class="modal-meta-pill">Diskon: <strong>${g.discount}%</strong> (Hemat ${formatUsd(g.saving)})</div>
        <div class="modal-meta-pill">App ID: <strong>${escapeHtml(g.app_id)}</strong></div>
      </div>

      <div>
        <span class="filter-title">Semua Tag Steam (${g.tags.length})</span>
        <div class="modal-all-tags">
          ${g.tags.map((t) => `<span class="tag-pill" style="cursor:default;">${escapeHtml(t)}</span>`).join('')}
        </div>
      </div>

      <div style="margin-top:22px;display:flex;gap:10px;flex-wrap:wrap;">
        <a class="btn btn-primary" style="flex:1;" href="${escapeHtml(g.link)}" target="_blank" rel="noopener noreferrer">
          Buka Halaman di Steam Store ↗
        </a>
        <button class="btn btn-secondary" type="button" data-close-modal="gameModal">Tutup</button>
      </div>
    `;

    openModal(el.gameModal);
  }

  function renderModelInfo() {
    const m = DATA.meta || {};
    const metricItems = [
      { label: 'Test ROC-AUC', value: m.test_roc_auc ? m.test_roc_auc.toFixed(4) : '—' },
      { label: 'CV ROC-AUC (5-Fold)', value: m.cv_roc_auc ? m.cv_roc_auc.toFixed(4) : '—' },
      { label: 'Test Accuracy', value: m.test_accuracy ? (m.test_accuracy * 100).toFixed(1) + '%' : '—' },
      { label: 'Test F1-Score', value: m.test_f1 ? m.test_f1.toFixed(4) : '—' },
      { label: 'Data Latih / Uji', value: `${m.n_train || 0} / ${m.n_test || 0}` },
      { label: 'Jumlah Fitur', value: `${m.n_features || 0} fitur` },
    ];

    el.modelMetricsGrid.innerHTML = metricItems
      .map(
        (item) => `
        <div class="metric-box">
          <span>${escapeHtml(item.label)}</span>
          <strong>${escapeHtml(item.value)}</strong>
        </div>`
      )
      .join('');

    const features = DATA.top_features || [];
    const maxImp = features.length ? Math.max(...features.map((f) => f.importance)) : 1;

    el.featureImportanceList.innerHTML = features
      .map((f) => {
        const pct = Math.max(5, (f.importance / maxImp) * 100);
        return `
          <div class="fi-item">
            <span class="fi-name" title="${escapeHtml(f.feature)}">${escapeHtml(f.feature)}</span>
            <div class="fi-bar-track">
              <div class="fi-bar-fill" style="width:${pct.toFixed(1)}%"></div>
            </div>
            <span class="fi-val">${(f.importance * 100).toFixed(2)}%</span>
          </div>`;
      })
      .join('');
  }

  // Event Listeners
  function bindEvents() {
    // Tab switching
    el.mainTabs.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Catalog filters
    el.searchInput.addEventListener('input', (e) => {
      state.search = e.target.value;
      state.visibleLimit = PAGE_SIZE;
      el.clearSearch.classList.toggle('hidden', state.search === '');
      renderCatalog();
    });

    el.clearSearch.addEventListener('click', () => {
      state.search = '';
      el.searchInput.value = '';
      el.clearSearch.classList.add('hidden');
      state.visibleLimit = PAGE_SIZE;
      renderCatalog();
      el.searchInput.focus();
    });

    el.sortSelect.addEventListener('change', (e) => {
      if (state.activeTab === 'labeled') {
        state.sortLabeled = e.target.value;
      } else {
        state.sortHidden = e.target.value;
      }
      state.visibleLimit = PAGE_SIZE;
      renderCatalog();
    });

    el.budgetChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      state.budget = btn.dataset.budget;
      state.visibleLimit = PAGE_SIZE;
      el.budgetReadout.textContent = BUDGET_LABELS[state.budget] || 'Semua Harga';
      el.budgetChips.querySelectorAll('.chip').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderCatalog();
    });

    el.matchChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      state.labeledMatch = btn.dataset.match;
      state.visibleLimit = PAGE_SIZE;
      el.matchChips.querySelectorAll('.chip').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderCatalog();
    });

    el.toggleDeepDiscount.addEventListener('change', (e) => {
      state.deepDiscount = e.target.checked;
      state.visibleLimit = PAGE_SIZE;
      renderCatalog();
    });

    el.toggleHighProb.addEventListener('change', (e) => {
      state.highProb = e.target.checked;
      state.visibleLimit = PAGE_SIZE;
      renderCatalog();
    });

    el.toggleHideCasual.addEventListener('change', (e) => {
      state.hideCasual = e.target.checked;
      state.visibleLimit = PAGE_SIZE;
      renderCatalog();
    });

    el.genreChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      const genre = btn.dataset.genre;
      if (state.genres.has(genre)) {
        state.genres.delete(genre);
        btn.classList.remove('active');
      } else {
        state.genres.add(genre);
        btn.classList.add('active');
      }
      state.visibleLimit = PAGE_SIZE;
      renderCatalog();
    });

    el.btnResetFilters.addEventListener('click', resetFilters);
    el.btnEmptyReset.addEventListener('click', resetFilters);

    el.btnLoadMore.addEventListener('click', () => {
      state.visibleLimit += PAGE_SIZE;
      renderCatalog();
    });

    el.btnShowAll.addEventListener('click', () => {
      state.visibleLimit = getActiveDataset().length;
      renderCatalog();
    });

    el.gamesGrid.addEventListener('click', (e) => {
      const detailBtn = e.target.closest('[data-detail-appid]');
      if (detailBtn) {
        openGameDetail(detailBtn.dataset.detailAppid, detailBtn.dataset.detailMode);
        return;
      }

      const tagBtn = e.target.closest('[data-tag-click]');
      if (tagBtn) {
        const tag = tagBtn.dataset.tagClick;
        const matchingGenreBtn = Array.from(el.genreChips.querySelectorAll('.chip')).find(
          (b) => b.dataset.genre === tag
        );
        if (matchingGenreBtn) {
          matchingGenreBtn.click();
        } else {
          state.search = tag;
          el.searchInput.value = tag;
          el.clearSearch.classList.remove('hidden');
          state.visibleLimit = PAGE_SIZE;
          renderCatalog();
        }
        window.scrollTo({ top: 260, behavior: 'smooth' });
      }
    });

    // Manual Predictor events
    el.inputOrigPrice.addEventListener('input', updatePricePreview);
    el.inputDiscount.addEventListener('input', updatePricePreview);
    el.predictForm.addEventListener('submit', handleManualPredict);

    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.dataset.preset];
        if (!p) return;
        el.inputGameName.value = p.name;
        el.inputOrigPrice.value = p.orig_price;
        el.inputDiscount.value = p.discount;
        state.manualTags = new Set(p.tags);
        updatePricePreview();
        renderManualTagPicker();
      });
    });

    el.tagSearchInput.addEventListener('input', (e) => {
      state.tagSearch = e.target.value;
      renderManualTagPicker();
    });

    el.btnClearTags.addEventListener('click', () => {
      state.manualTags.clear();
      renderManualTagPicker();
    });

    el.selectedTagsBox.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-tag]');
      if (!btn) return;
      state.manualTags.delete(btn.dataset.removeTag);
      renderManualTagPicker();
    });

    el.availableTagsPicker.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-tag]');
      if (!btn) return;
      const tag = btn.dataset.pickTag;
      if (state.manualTags.has(tag)) {
        state.manualTags.delete(tag);
      } else {
        state.manualTags.add(tag);
      }
      renderManualTagPicker();
    });

    // Modals
    el.btnModelInfo.addEventListener('click', () => {
      renderModelInfo();
      openModal(el.modelModal);
    });

    document.addEventListener('click', (e) => {
      const closeTarget = e.target.closest('[data-close-modal]');
      if (closeTarget) {
        const id = closeTarget.dataset.closeModal;
        const modal = document.getElementById(id);
        if (modal) closeModal(modal);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeModal(el.gameModal);
        closeModal(el.modelModal);
      }
    });
  }

  // Bootstrap
  initStats();
  updatePricePreview();
  renderManualTagPicker();
  bindEvents();
  switchTab('hidden');
})();
