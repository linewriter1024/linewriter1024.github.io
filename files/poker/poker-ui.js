/* Poker browser UI. Depends on window.PokerEngine. */
(function () {
  "use strict";
  const E = globalThis.PokerEngine;
  if (!E || typeof document === "undefined") return;

  const root = document.getElementById("poker-app");
  if (!root) return;
  const TOPBAR = document.getElementById("pk-topbar");
  const VIEW = document.getElementById("pk-view");
  const MODAL_ROOT = document.getElementById("pk-modal-root");
  const TOASTS = document.getElementById("pk-toasts");

  // ---------- helpers ----------
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => E.formatChips(n);
  const pct = (x) => Math.round(x * 100) + "%";
  const clone = (obj) => JSON.parse(JSON.stringify(obj));
  function speedNumber(value) {
    if (value === "fast") return 0.4;
    if (value === "relaxed") return 1.4;
    if (value === "normal") return 0.8;
    if (value == null || value === "") return 0.8;
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, Math.min(3, Math.round(n * 10) / 10)) : 0.8;
  }
  function speedText(value) {
    const s = speedNumber(value);
    return s <= 0 ? "Instant" : `${s.toFixed(1)} s per action`;
  }
  function storageGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function storageSet(key, val) { try { localStorage.setItem(key, val); return true; } catch (e) { return false; } }
  function storageDel(key) { try { localStorage.removeItem(key); } catch (e) {} }

  const SU_BAAS_BASE = "https://su-baas.benleskey.com";
  const SU_BAAS_API_URL = SU_BAAS_BASE + "/api.js";
  const POKER_APP_SLUG = "com.benleskey.www.poker";
  const POKER_WORKSPACE_NAME = "Poker";
  const POKER_DATABASE_NAME = "poker-state";
  const SESSION_KEY = "poker-baas-session-v1";
  const SYNC_CHANNEL_NAME = "poker-state-sync-v1";
  const STATE_CONFLICT_TOAST = "This game was updated in another tab or device. Loaded the latest version.";
  const CREATE_STATE_SQL = "CREATE TABLE IF NOT EXISTS poker_state (id INTEGER PRIMARY KEY CHECK (id = 1), save_json TEXT, career_json TEXT NOT NULL, config_json TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1)";
  const MIGRATE_REVISION_SQL = "ALTER TABLE poker_state ADD COLUMN revision INTEGER NOT NULL DEFAULT 1";
  const LOAD_STATE_SQL = "SELECT save_json, career_json, config_json, updated_at, revision FROM poker_state WHERE id = 1";
  const INSERT_STATE_SQL = "INSERT INTO poker_state (id, save_json, career_json, config_json, updated_at, revision) VALUES (1, ?, ?, ?, ?, 1)";
  const UPDATE_STATE_SQL = "UPDATE poker_state SET save_json = ?, career_json = ?, config_json = ?, updated_at = ?, revision = ? WHERE id = 1 AND revision = ?";

  const TIER_ORDER = ["Strong", "Solid", "Wild", "Weak"];
  const TIER_CLASS = { Strong: "strong", Solid: "solid", Wild: "wild", Weak: "weak" };
  function profileOf(p) { return E.PROFILES[p && p.strategyId] || E.PROFILES.tag; }
  function profileClass(p) { return "pk-tier--" + (TIER_CLASS[profileOf(p).tier] || "solid"); }

  const CHIP_DENOMS = [
    { value: 1000, cls: "1000", label: "$1,000" },
    { value: 500, cls: "500", label: "$500" },
    { value: 100, cls: "100", label: "$100" },
    { value: 25, cls: "25", label: "$25" },
    { value: 5, cls: "5", label: "$5" },
    { value: 1, cls: "1", label: "$1" },
  ];
  function chipBreakdown(amount) {
    let rest = Math.max(0, Math.floor(Number(amount) || 0));
    const groups = [];
    for (const d of CHIP_DENOMS) {
      if (rest < d.value) continue;
      const count = Math.floor(rest / d.value);
      rest -= count * d.value;
      groups.push({ value: d.value, count, cls: d.cls, label: d.label });
    }
    return groups;
  }
  function chipSummary(amount) {
    return chipBreakdown(amount).map((g) => `${g.count}×${g.label}`).join(", ");
  }
  function chipPileHTML(amount, opts = {}) {
    const groups = chipBreakdown(amount);
    if (!groups.length) return "";
    const maxPerCol = opts.maxPerCol || 4;
    const maxCols = opts.maxCols || 8;
    const summary = groups.map((g) => `${g.count}×${g.label}`).join(", ");
    let html = `<span class="pk-chip-pile${opts.className ? " " + opts.className : ""}" aria-hidden="true" data-chips="${esc(summary)}" title="${esc(fmt(amount))}: ${esc(summary)}">`;
    let cols = 0, truncated = false;
    for (const g of groups) {
      let remaining = g.count;
      while (remaining > 0) {
        if (cols >= maxCols) { truncated = true; break; }
        const take = Math.min(remaining, maxPerCol);
        html += `<span class="pk-chip-col">`;
        for (let i = 0; i < take; i++) html += `<span class="pk-chip pk-chip--${g.cls}"></span>`;
        html += `</span>`;
        remaining -= take;
        cols++;
      }
      if (truncated) break;
    }
    if (truncated) html += `<span class="pk-chip-more">…</span>`;
    return html + `</span>`;
  }

  function freshCareer() {
    return { hands: 0, handsWon: 0, showdowns: 0, showdownWins: 0, biggestPot: 0, tournamentsPlayed: 0, tournamentsWon: 0, cashGamesPlayed: 0, cashGamesWon: 0, cashProfit: 0, byStyle: {} };
  }
  function loadCareer() {
    try {
      const raw = storageGet(E.CAREER_KEY);
      if (!raw) return freshCareer();
      return Object.assign(freshCareer(), JSON.parse(raw));
    } catch (e) { return freshCareer(); }
  }
  function loadDraft() {
    try {
      const raw = storageGet(E.CONFIG_KEY);
      if (raw) return E.normalizeConfig(JSON.parse(raw));
    } catch (e) {}
    return E.normalizeConfig(clone(E.DEFAULT_CONFIG));
  }
  function loadSavedGame() {
    const raw = storageGet(E.SAVE_KEY);
    return raw ? E.deserialize(raw) : null;
  }

  function isExpiredAt(expiresAt) {
    if (expiresAt == null) return false;
    let ms;
    if (typeof expiresAt === "number") ms = expiresAt < 1e12 ? expiresAt * 1000 : expiresAt;
    else ms = Date.parse(expiresAt);
    return Number.isFinite(ms) && ms <= Date.now();
  }
  function loadStoredSession() {
    try {
      const raw = storageGet(SESSION_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw);
      if (!session || typeof session.token !== "string" || !session.token) return null;
      if (isExpiredAt(session.expiresAt)) { storageDel(SESSION_KEY); return null; }
      return session;
    } catch (e) { return null; }
  }
  function saveStoredSession(session) {
    storageSet(SESSION_KEY, JSON.stringify({
      token: session.token,
      user: session.user || null,
      expiresAt: session.expiresAt || null,
    }));
  }
  function clearStoredSession() { storageDel(SESSION_KEY); }

  let baasApiPromise = null;
  function loadBaasApi() {
    if (!baasApiPromise) {
      baasApiPromise = import(SU_BAAS_API_URL).catch((cause) => {
        baasApiPromise = null;
        const err = new Error("Could not load the su_baas client from su-baas.benleskey.com.");
        err.code = "network_error";
        err.cause = cause;
        throw err;
      });
    }
    return baasApiPromise;
  }

  function remoteErrorMessage(err) {
    if (!err) return "Request to su_baas failed.";
    if (err.code === "network_error") return "Could not reach su-baas.benleskey.com. Check your connection and that this site's origin is in the su_baas allowed origins.";
    if (err.code === "app_not_found") return `The su_baas app "${POKER_APP_SLUG}" is not configured yet.`;
    if (err.code === "forbidden_redirect_uri") return "This page URL is not registered as an SSO redirect URL for the poker app.";
    if (err.code === "forbidden") return err.message || "The su_baas API rejected the request. Check the allowed origins setting.";
    if (err.code === "authentication_required") return "Sign in to su_baas again.";
    if (err.status === 429) return "su_baas is rate limiting requests. Retrying shortly.";
    return err.message || "Request to su_baas failed.";
  }
  function isUnauthorizedError(err) {
    if (!err) return false;
    return err.status === 401 || ["authentication_required", "invalid_token", "session_expired", "invalid_session"].includes(err.code);
  }
  function isRetryableError(err) {
    if (!err) return false;
    if (err.code === "network_error") return true;
    return err.status === 429 || (typeof err.status === "number" && err.status >= 500);
  }
  function isDuplicateRowError(err) {
    return !!err && err.code === "sql_error" && /unique|constraint/i.test(String(err.message || ""));
  }

  let flowObserver = null;
  const ui = {
    view: "lobby",
    sideTab: "log",
    sideDrawer: false,
    modal: null,
    presetRoll: null,
    lobbyRevealStyles: false,
    draft: loadDraft(),
    game: loadSavedGame(),
    career: loadCareer(),
    timer: null,
    dealtSeen: { hand: null, cards: new Set() },
    animHand: null,
    badgeSeen: new Set(),
    speechSeen: new Set(),
    betSeen: new Set(),
    fxSeen: new Set(),
    payoutSeen: new Set(),
    liveAction: null,
    suppressAnimOnce: false,
    lastPanelKey: null,
    prevBets: [],
    renderedBets: [],
    stageLayout: null,
    lobbyOptionsOpen: false,
    lastPotKey: null,
    lastStreetKey: null,
    lastLogId: 0,
    drawerEnter: false,
    booting: false,
    accountError: null,
    localWarned: false,
  };
  if (ui.game) ui.view = "table";

  const auth = {
    mode: "guest",
    client: null,
    token: null,
    user: null,
    store: null,
    hasRow: false,
    revision: 0,
    updatedAt: null,
    status: "guest",
    error: null,
    errorToastShownFor: null,
    dirty: false,
    timer: null,
    inFlight: null,
    retryTimer: null,
    retryDelay: 0,
  };

  const TAB_ID = (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    ? crypto.randomUUID()
    : String(Date.now()) + "-" + Math.random().toString(36).slice(2);
  let syncChannel = null;
  try {
    if (typeof BroadcastChannel !== "undefined") syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
  } catch (e) { syncChannel = null; }

  function scrollToApp(smooth) {
    try {
      const top = root.getBoundingClientRect().top + window.scrollY - 8;
      window.scrollTo({ top: Math.max(0, top), behavior: smooth === false ? "auto" : "smooth" });
    } catch (e) {}
  }
  function saveDraft() {
    ui.draft = E.normalizeConfig(ui.draft);
    if (ui.presetRoll) {
      ui.presetRoll = null;
      const note = document.getElementById("pk-preset-note");
      if (note) note.innerHTML = presetRollNote();
    }
    if (auth.mode === "remote") scheduleRemoteSave();
    else storageSet(E.CONFIG_KEY, JSON.stringify(ui.draft));
  }
  function saveCareer() {
    if (auth.mode === "remote") scheduleRemoteSave();
    else storageSet(E.CAREER_KEY, JSON.stringify(ui.career));
  }
  function saveGame() {
    if (ui.game) ui.game.updatedAt = Date.now();
    if (auth.mode === "remote") { scheduleRemoteSave(); return; }
    if (!ui.game) { storageDel(E.SAVE_KEY); return; }
    storageSet(E.SAVE_KEY, E.serialize(ui.game));
  }
  function persistGuestState() {
    if (ui.game) {
      ui.game.updatedAt = Date.now();
      storageSet(E.SAVE_KEY, E.serialize(ui.game));
    } else {
      storageDel(E.SAVE_KEY);
    }
    storageSet(E.CAREER_KEY, JSON.stringify(ui.career));
    storageSet(E.CONFIG_KEY, JSON.stringify(ui.draft));
  }

  function localStateSnapshot() {
    return {
      saveJson: ui.game ? E.serialize(ui.game) : null,
      careerJson: JSON.stringify(ui.career),
      configJson: JSON.stringify(ui.draft),
    };
  }
  function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null) return false;
    if (typeof a !== "object") return Number.isNaN(a) && Number.isNaN(b);
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
      return true;
    }
    const keysA = Object.keys(a), keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key) || !deepEqual(a[key], b[key])) return false;
    }
    return true;
  }
  function parseCareerJson(raw) {
    if (typeof raw === "string" && raw) {
      try { const parsed = JSON.parse(raw); if (parsed && typeof parsed === "object") return parsed; } catch (e) {}
    }
    return null;
  }
  function parseConfigJson(raw) {
    if (typeof raw === "string" && raw) {
      try { const parsed = JSON.parse(raw); if (parsed && typeof parsed === "object") return parsed; } catch (e) {}
    }
    return null;
  }
  function remoteMatchesSnapshot(remote, snapshot) {
    if (!remote || !remote.hasRow) return false;
    const localGame = snapshot.saveJson ? E.deserialize(snapshot.saveJson) : null;
    const localCareer = parseCareerJson(snapshot.careerJson) || freshCareer();
    const localConfig = E.normalizeConfig(parseConfigJson(snapshot.configJson) || clone(E.DEFAULT_CONFIG));
    const remoteCareer = remote.career || freshCareer();
    const remoteConfig = E.normalizeConfig(remote.config || clone(E.DEFAULT_CONFIG));
    return deepEqual(localGame, remote.game || null)
      && deepEqual(localCareer, remoteCareer)
      && deepEqual(localConfig, remoteConfig);
  }
  function markRemoteSaved(revision, updatedAt) {
    auth.hasRow = true;
    auth.revision = revision;
    auth.updatedAt = updatedAt;
    auth.status = "saved";
    auth.error = null;
    auth.errorToastShownFor = null;
    auth.retryDelay = 0;
  }
  async function fetchRemoteState(client, store) {
    const result = await client.query(store.workspaceId, store.databaseId, LOAD_STATE_SQL, []);
    return parseStateRow(rowsToObjects(result)[0]);
  }
  function refreshAccountModalIfOpen() {
    if (ui.modal === "account") renderModal();
  }
  function scheduleRemoteSave(delay) {
    if (auth.mode !== "remote" || !auth.client || !auth.store) return;
    auth.dirty = true;
    if (auth.status !== "saving") {
      auth.status = "saving";
      refreshAccountModalIfOpen();
    }
    if (auth.timer) clearTimeout(auth.timer);
    if (auth.retryTimer) { clearTimeout(auth.retryTimer); auth.retryTimer = null; }
    auth.timer = setTimeout(() => {
      auth.timer = null;
      void flushRemoteSave();
    }, delay == null ? 300 : delay);
  }
  async function flushRemoteSave() {
    if (auth.mode !== "remote" || !auth.client || !auth.store) return false;
    if (auth.timer) { clearTimeout(auth.timer); auth.timer = null; }
    if (auth.retryTimer) { clearTimeout(auth.retryTimer); auth.retryTimer = null; }
    if (auth.inFlight) {
      auth.dirty = true;
      return auth.inFlight;
    }
    auth.dirty = false;
    auth.status = "saving";
    refreshAccountModalIfOpen();
    const run = (async () => {
      let ok = false;
      let wrote = false;
      let reloaded = false;
      try {
        for (let attempt = 0; attempt < 2 && !ok && !reloaded; attempt++) {
          const snapshot = localStateSnapshot();
          const now = new Date().toISOString();
          if (!auth.hasRow) {
            try {
              await auth.client.query(
                auth.store.workspaceId, auth.store.databaseId, INSERT_STATE_SQL,
                [snapshot.saveJson, snapshot.careerJson, snapshot.configJson, now],
              );
              if (auth.mode !== "remote") return false;
              markRemoteSaved(1, now);
              ok = true;
              wrote = true;
              break;
            } catch (err) {
              if (!isDuplicateRowError(err)) throw err;
              const remote = await fetchRemoteState(auth.client, auth.store);
              if (auth.mode !== "remote") return false;
              if (!remote) throw err;
              if (remoteMatchesSnapshot(remote, snapshot)) {
                markRemoteSaved(remote.revision, remote.updatedAt);
                ok = true;
                break;
              }
              replaceLocalWithRemote(remote, { toast: STATE_CONFLICT_TOAST });
              reloaded = true;
              break;
            }
          }
          const expectedRevision = auth.revision;
          const nextRevision = expectedRevision + 1;
          const result = await auth.client.query(
            auth.store.workspaceId, auth.store.databaseId, UPDATE_STATE_SQL,
            [snapshot.saveJson, snapshot.careerJson, snapshot.configJson, now, nextRevision, expectedRevision],
          );
          if (auth.mode !== "remote") return false;
          if (Number(result && result.changes) > 0) {
            markRemoteSaved(nextRevision, now);
            ok = true;
            wrote = true;
            break;
          }
          const remote = await fetchRemoteState(auth.client, auth.store);
          if (auth.mode !== "remote") return false;
          if (!remote) {
            auth.hasRow = false;
            auth.revision = 0;
            continue;
          }
          if (remoteMatchesSnapshot(remote, snapshot)) {
            markRemoteSaved(remote.revision, remote.updatedAt);
            ok = true;
            break;
          }
          replaceLocalWithRemote(remote, { toast: STATE_CONFLICT_TOAST });
          reloaded = true;
          break;
        }
      } catch (err) {
        if (isUnauthorizedError(err)) {
          if (auth.mode === "remote") handleSessionExpired();
          return false;
        }
        if (auth.mode !== "remote") return false;
        auth.error = err;
        auth.status = "error";
        if (isRetryableError(err)) {
          auth.dirty = true;
          auth.retryDelay = Math.min(30000, auth.retryDelay ? auth.retryDelay * 2 : 2000);
          auth.retryTimer = setTimeout(() => {
            auth.retryTimer = null;
            if (auth.mode === "remote" && auth.dirty) void flushRemoteSave();
          }, auth.retryDelay);
        }
        const message = remoteErrorMessage(err);
        if (auth.errorToastShownFor !== message) {
          auth.errorToastShownFor = message;
          toast("Couldn't save to su_baas: " + message);
        }
      } finally {
        auth.inFlight = null;
        if (!reloaded) refreshAccountModalIfOpen();
      }
      if (ok && wrote && auth.mode === "remote") broadcastRemoteSaved();
      if (ok && auth.dirty && auth.mode === "remote") return flushRemoteSave();
      return ok;
    })();
    auth.inFlight = run;
    return run;
  }
  function flushRemoteSaveOnPageHide() {
    if (auth.mode !== "remote" || !auth.client || !auth.store) return;
    if (!auth.dirty && !auth.timer && !auth.inFlight) return;
    if (auth.timer) { clearTimeout(auth.timer); auth.timer = null; }
    const snapshot = localStateSnapshot();
    const now = new Date().toISOString();
    let sql, params;
    if (auth.hasRow) {
      const expectedRevision = auth.revision;
      sql = UPDATE_STATE_SQL;
      params = [snapshot.saveJson, snapshot.careerJson, snapshot.configJson, now, expectedRevision + 1, expectedRevision];
    } else {
      sql = INSERT_STATE_SQL;
      params = [snapshot.saveJson, snapshot.careerJson, snapshot.configJson, now];
    }
    const url = `${SU_BAAS_BASE}/api/workspaces/${encodeURIComponent(auth.store.workspaceId)}/databases/${encodeURIComponent(auth.store.databaseId)}/query`;
    try {
      const body = JSON.stringify({ sql, params });
      if (body.length <= 60000) {
        fetch(url, {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.token}` },
          body,
        }).catch(() => {});
        auth.dirty = false;
        return;
      }
    } catch (e) {}
    void flushRemoteSave();
  }
  function resetAuthToGuest() {
    if (auth.timer) { clearTimeout(auth.timer); auth.timer = null; }
    if (auth.retryTimer) { clearTimeout(auth.retryTimer); auth.retryTimer = null; }
    auth.mode = "guest";
    auth.client = null;
    auth.token = null;
    auth.user = null;
    auth.store = null;
    auth.hasRow = false;
    auth.revision = 0;
    auth.updatedAt = null;
    auth.status = "guest";
    auth.error = null;
    auth.errorToastShownFor = null;
    auth.dirty = false;
    auth.inFlight = null;
    auth.retryDelay = 0;
  }
  function postSyncMessage(message) {
    if (!syncChannel) return;
    try { syncChannel.postMessage(Object.assign({ tabId: TAB_ID }, message)); } catch (e) {}
  }
  function broadcastRemoteSaved() {
    if (auth.mode !== "remote" || !auth.user) return;
    postSyncMessage({ type: "remote-saved", username: auth.user.username, revision: auth.revision, updatedAt: auth.updatedAt });
  }
  let remoteSyncTimer = null;
  function scheduleRemoteSync(delay) {
    if (remoteSyncTimer) clearTimeout(remoteSyncTimer);
    remoteSyncTimer = setTimeout(() => {
      remoteSyncTimer = null;
      void syncFromRemote();
    }, delay == null ? 50 : delay);
  }
  function canAutoSyncRemote() {
    if (auth.mode !== "remote" || !auth.client || !auth.store || ui.booting) return false;
    if (auth.status === "saving" || auth.inFlight || auth.dirty || auth.timer || auth.retryTimer) return false;
    if (ui.modal || ui.sideDrawer) return false;
    const active = document.activeElement;
    if (active && root.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return false;
    return true;
  }
  async function syncFromRemote() {
    if (!canAutoSyncRemote()) return false;
    const client = auth.client;
    const store = auth.store;
    try {
      const remote = await fetchRemoteState(client, store);
      if (auth.mode !== "remote" || auth.client !== client) return false;
      if (!remote || remote.revision <= auth.revision) return false;
      if (!canAutoSyncRemote()) return false;
      replaceLocalWithRemote(remote, {});
      return true;
    } catch (err) {
      if (auth.mode === "remote" && isUnauthorizedError(err)) handleSessionExpired();
      return false;
    }
  }
  function handleRemoteSignedOut() {
    if (auth.mode !== "remote") return;
    clearStoredSession();
    resetAuthToGuest();
    ui.accountError = null;
    ui.draft = loadDraft();
    ui.career = loadCareer();
    ui.game = loadSavedGame();
    ui.view = ui.game ? "table" : "lobby";
    resetGameViewTracking();
    prepareBootedGame();
    render();
    toast("Signed out in another tab. Now playing locally.");
  }
  function onSyncMessage(message) {
    if (!message || message.tabId === TAB_ID) return;
    if (message.type === "signed-out") {
      if (auth.mode === "remote" && auth.user && message.username === auth.user.username) handleRemoteSignedOut();
      return;
    }
    if (message.type === "remote-saved") {
      if (auth.mode !== "remote" || !auth.user) return;
      if (message.username && auth.user.username !== message.username) return;
      if (Number(message.revision) > auth.revision) {
        clearFlowTimer();
        scheduleRemoteSync();
      }
    }
  }
  let guestSyncTimer = null;
  function scheduleGuestStorageSync() {
    if (guestSyncTimer) clearTimeout(guestSyncTimer);
    guestSyncTimer = setTimeout(() => {
      guestSyncTimer = null;
      if (auth.mode !== "guest" || ui.booting || ui.modal || ui.sideDrawer) return;
      const active = document.activeElement;
      if (active && root.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
      const draft = loadDraft();
      const career = loadCareer();
      const game = loadSavedGame();
      if (JSON.stringify([ui.draft, ui.career, ui.game]) === JSON.stringify([draft, career, game])) return;
      ui.draft = draft;
      ui.career = career;
      ui.game = game;
      ui.view = ui.game ? "table" : "lobby";
      resetGameViewTracking();
      prepareBootedGame();
      render();
    }, 150);
  }
  function handleSessionExpired() {
    clearStoredSession();
    resetAuthToGuest();
    persistGuestState();
    ui.accountError = "Your su_baas session expired. You're now playing locally, so progress saves only in this browser until you sign in again.";
    toast("su_baas session expired. Progress is now saved only in this browser.");
    render();
  }

  function rowsToObjects(result) {
    const columns = Array.isArray(result && result.columns) ? result.columns : [];
    const rows = Array.isArray(result && result.rows) ? result.rows : [];
    return rows.map((row) => {
      const obj = {};
      columns.forEach((col, i) => { obj[col] = row[i]; });
      return obj;
    });
  }
  function compareIds(a, b) {
    const left = String(a && a.id != null ? a.id : "");
    const right = String(b && b.id != null ? b.id : "");
    return left < right ? -1 : left > right ? 1 : 0;
  }
  async function findPokerStore(client) {
    const app = await client.getApp(POKER_APP_SLUG);
    const workspaces = Array.isArray(app && app.workspaces) ? app.workspaces : [];
    const owned = workspaces
      .filter((ws) => ws && ws.id && (!ws.role || ws.role === "owner"))
      .sort((a, b) => {
        const aPoker = a.name === POKER_WORKSPACE_NAME ? 0 : 1;
        const bPoker = b.name === POKER_WORKSPACE_NAME ? 0 : 1;
        return aPoker !== bPoker ? aPoker - bPoker : compareIds(a, b);
      });
    let pokerWorkspace = null;
    for (const ws of owned) {
      const detail = await client.getWorkspace(ws.id);
      if (detail && detail.role && detail.role !== "owner") continue;
      const isPoker = ws.name === POKER_WORKSPACE_NAME || (detail && detail.name === POKER_WORKSPACE_NAME);
      if (!pokerWorkspace && isPoker) pokerWorkspace = detail;
      const databases = (Array.isArray(detail && detail.databases) ? detail.databases : [])
        .filter((db) => db && db.id && db.name === POKER_DATABASE_NAME)
        .sort(compareIds);
      if (databases.length) {
        return { store: { workspaceId: detail.id || ws.id, databaseId: databases[0].id }, pokerWorkspace };
      }
    }
    return { store: null, pokerWorkspace };
  }
  async function ensurePokerStore(client) {
    let found = await findPokerStore(client);
    if (found.store) return found.store;
    let pokerWorkspace = found.pokerWorkspace;
    if (!pokerWorkspace) {
      const created = await client.createWorkspace(POKER_APP_SLUG, POKER_WORKSPACE_NAME);
      const createdId = created && created.id;
      if (!createdId) throw Object.assign(new Error("su_baas did not return the new workspace id."), { code: "bad_response" });
      pokerWorkspace = await client.getWorkspace(createdId);
    }
    const workspaceId = pokerWorkspace.id || (pokerWorkspace.workspace && pokerWorkspace.workspace.id);
    if (!workspaceId) throw Object.assign(new Error("su_baas did not return the poker workspace id."), { code: "bad_response" });
    const database = await client.createDatabase(workspaceId, POKER_DATABASE_NAME);
    const databaseId = database && (database.id || (database.database && database.database.id));
    if (!databaseId) throw Object.assign(new Error("su_baas did not return the new database id."), { code: "bad_response" });
    found = await findPokerStore(client);
    return found.store || { workspaceId, databaseId };
  }
  function parseStateRow(row) {
    if (!row) return null;
    const revisionNum = Number(row.revision);
    return {
      hasRow: true,
      career: parseCareerJson(row.career_json),
      config: parseConfigJson(row.config_json),
      game: typeof row.save_json === "string" && row.save_json ? E.deserialize(row.save_json) : null,
      updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
      revision: Number.isFinite(revisionNum) && revisionNum > 0 ? revisionNum : 1,
    };
  }
  async function loadRemoteState(client, store) {
    await client.query(store.workspaceId, store.databaseId, CREATE_STATE_SQL, []);
    let remote;
    try {
      remote = await fetchRemoteState(client, store);
    } catch (err) {
      if (!/no such column/i.test(String(err && err.message))) throw err;
      try {
        await client.query(store.workspaceId, store.databaseId, MIGRATE_REVISION_SQL, []);
      } catch (alterErr) {
        if (!/duplicate column/i.test(String(alterErr && alterErr.message))) throw alterErr;
      }
      remote = await fetchRemoteState(client, store);
    }
    return remote || { hasRow: false, revision: 0 };
  }
  function applyRemoteState(loaded) {
    ui.career = loaded.career ? Object.assign(freshCareer(), loaded.career) : freshCareer();
    if (!ui.career.byStyle || typeof ui.career.byStyle !== "object") ui.career.byStyle = {};
    ui.draft = E.normalizeConfig(loaded.config || clone(E.DEFAULT_CONFIG));
    ui.game = loaded.game || null;
  }
  function replaceLocalWithRemote(remote, opts) {
    opts = opts || {};
    if (auth.timer) { clearTimeout(auth.timer); auth.timer = null; }
    if (auth.retryTimer) { clearTimeout(auth.retryTimer); auth.retryTimer = null; }
    auth.dirty = false;
    applyRemoteState(remote);
    auth.hasRow = true;
    auth.revision = remote.revision;
    auth.updatedAt = remote.updatedAt;
    auth.status = "saved";
    auth.error = null;
    auth.errorToastShownFor = null;
    auth.retryDelay = 0;
    ui.view = ui.game ? "table" : "lobby";
    resetGameViewTracking();
    prepareBootedGame();
    render();
    if (opts.toast) toast(opts.toast);
  }
  function resetGameViewTracking() {
    ui.dealtSeen = { hand: null, cards: new Set() };
    ui.animHand = null;
    ui.badgeSeen.clear();
    ui.speechSeen.clear();
    ui.betSeen.clear();
    ui.fxSeen.clear();
    ui.payoutSeen.clear();
    ui.liveAction = null;
    ui.suppressAnimOnce = !!ui.game;
    ui.lastPanelKey = null;
    ui.prevBets = [];
    ui.renderedBets = [];
    ui.lastPotKey = null;
    ui.lastStreetKey = null;
    ui.lastLogId = ui.game ? (ui.game.logSeq || 0) : 0;
    ui.drawerEnter = false;
    ui.sideTab = "log";
    ui.sideDrawer = false;
    ui.modal = null;
  }
  function prepareBootedGame() {
    if (ui.game && ui.game.phase === "settled") updateCareerIfSettled();
  }
  function renderBootScreen(message) {
    if (TOPBAR) TOPBAR.innerHTML = `<div class="pk-topbar">${brandHTML()}</div>`;
    if (VIEW) VIEW.innerHTML = `<div class="pk-boot"><div class="pk-boot-card"><div class="pk-brand-mark" aria-hidden="true">♠</div><h2>Poker</h2><p>${esc(message)}</p></div></div>`;
    if (MODAL_ROOT) MODAL_ROOT.innerHTML = "";
  }
  function cleanSsoParams() {
    try {
      const url = new URL(window.location.href);
      let changed = false;
      for (const key of ["code", "state", "error", "error_description"]) {
        if (url.searchParams.has(key)) { url.searchParams.delete(key); changed = true; }
      }
      if (changed) window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch (e) {}
  }
  async function beginSignIn() {
    ui.accountError = null;
    refreshAccountModalIfOpen();
    try {
      const api = await loadBaasApi();
      const client = api.createClient({ baseUrl: SU_BAAS_BASE });
      const redirectUri = window.location.href.split(/[?#]/)[0];
      await client.startSsoLogin({ app: POKER_APP_SLUG, redirectUri });
    } catch (err) {
      ui.accountError = remoteErrorMessage(err);
      refreshAccountModalIfOpen();
      toast(ui.accountError);
    }
  }
  async function signOut() {
    if (auth.mode !== "remote") { ui.modal = null; render(); return; }
    clearFlowTimer();
    const client = auth.client;
    const username = auth.user && auth.user.username;
    try { await flushRemoteSave(); } catch (e) {}
    if (auth.mode !== "remote") return;
    try { if (client) await client.logout(); } catch (e) {}
    clearStoredSession();
    postSyncMessage({ type: "signed-out", username });
    resetAuthToGuest();
    ui.accountError = null;
    ui.draft = loadDraft();
    ui.career = loadCareer();
    ui.game = loadSavedGame();
    ui.view = ui.game ? "table" : "lobby";
    resetGameViewTracking();
    prepareBootedGame();
    render();
    toast("Signed out. Playing locally — progress saves only in this browser.");
  }
  function finishGuestBoot(opts) {
    opts = opts || {};
    ui.booting = false;
    resetAuthToGuest();
    ui.accountError = opts.accountError || null;
    ui.view = ui.game ? "table" : "lobby";
    resetGameViewTracking();
    if (opts.openAccount) ui.modal = "account";
    prepareBootedGame();
    render();
    if (opts.accountError) toast(opts.accountError);
  }
  async function initializeApp() {
    const params = new URLSearchParams(window.location.search);
    const ssoReturn = params.has("code") || params.has("state") || params.has("error");
    const stored = loadStoredSession();
    if (!ssoReturn && !stored) {
      finishGuestBoot({});
      return;
    }
    ui.booting = true;
    renderBootScreen(ssoReturn ? "Signing in to su_baas…" : "Loading your su_baas game…");
    let token = stored && stored.token ? stored.token : null;
    let accountError = null;
    let openAccount = false;
    try {
      const api = await loadBaasApi();
      const client = api.createClient({ baseUrl: SU_BAAS_BASE });
      if (ssoReturn) {
        let sso = null;
        try {
          sso = await client.completeSsoLogin();
        } catch (err) {
          accountError = remoteErrorMessage(err);
          openAccount = true;
        } finally {
          cleanSsoParams();
        }
        if (sso && sso.token) {
          token = sso.token;
          saveStoredSession({ token: sso.token, user: sso.user, expiresAt: sso.expiresAt });
        }
      }
      if (!token) {
        finishGuestBoot({ accountError, openAccount });
        return;
      }
      client.setToken(token);
      let session;
      try {
        session = await client.me();
      } catch (err) {
        if (isUnauthorizedError(err)) {
          clearStoredSession();
          finishGuestBoot({ accountError, openAccount });
          return;
        }
        throw err;
      }
      saveStoredSession({ token, user: session.user, expiresAt: session.expiresAt });
      const store = await ensurePokerStore(client);
      const loaded = await loadRemoteState(client, store);
      if (loaded.hasRow) {
        applyRemoteState(loaded);
      } else {
        ui.draft = E.normalizeConfig(clone(E.DEFAULT_CONFIG));
        ui.career = freshCareer();
        ui.game = null;
      }
      resetAuthToGuest();
      auth.mode = "remote";
      auth.client = client;
      auth.token = token;
      auth.user = session.user || null;
      auth.store = store;
      auth.hasRow = loaded.hasRow;
      auth.revision = loaded.hasRow ? loaded.revision : 0;
      auth.updatedAt = loaded.hasRow ? loaded.updatedAt : null;
      auth.status = "saved";
      ui.accountError = null;
      ui.view = ui.game ? "table" : "lobby";
      resetGameViewTracking();
      ui.booting = false;
      if (!loaded.hasRow) scheduleRemoteSave(0);
      prepareBootedGame();
      render();
    } catch (err) {
      if (isUnauthorizedError(err)) clearStoredSession();
      finishGuestBoot({ accountError: accountError || remoteErrorMessage(err), openAccount: true });
    }
  }

  // ---------- sound ----------
  let audioCtx = null;
  function soundEnabled() { return ui.view === "table" && ui.game ? !!ui.game.config.sound : !!ui.draft.sound; }
  function ensureAudio() {
    if (!soundEnabled()) return null;
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }
  function beep(freq, delay, dur, type, vol, slideTo) {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol || 0.045, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (e) {}
  }
  function playSound(kind) {
    if (!ensureAudio()) return;
    switch (kind) {
      case "card": beep(680, 0, 0.055, "triangle", 0.035, 380); break;
      case "chip": beep(1050, 0, 0.045, "square", 0.025, 1250); beep(1320, 0.045, 0.06, "triangle", 0.03, 900); break;
      case "check": beep(170, 0, 0.07, "sine", 0.055, 110); break;
      case "fold": beep(260, 0, 0.1, "sine", 0.035, 170); break;
      case "call": beep(620, 0, 0.05, "triangle", 0.03, 820); beep(920, 0.045, 0.055, "sine", 0.028); break;
      case "raise": beep(720, 0, 0.05, "triangle", 0.035, 940); beep(1120, 0.055, 0.07, "square", 0.025, 1280); break;
      case "allin": beep(330, 0, 0.1, "triangle", 0.05, 660); beep(660, 0.09, 0.14, "triangle", 0.045, 990); beep(990, 0.18, 0.2, "sine", 0.04); break;
      case "win": [523, 659, 784, 1047].forEach((f, i) => beep(f, i * 0.09, 0.22, "triangle", 0.045)); break;
      case "lose": [392, 330, 262].forEach((f, i) => beep(f, i * 0.11, 0.22, "sine", 0.04)); break;
      case "deal": beep(480, 0, 0.045, "triangle", 0.03, 640); break;
      default: break;
    }
  }
  function playActionSound(action) {
    if (!action) return;
    if (action.type === "fold") playSound("fold");
    else if (action.type === "check") playSound("check");
    else if (action.type === "call") playSound("call");
    else if (action.type === "raise") playSound("raise");
    else playSound("chip");
  }
  function playResultSound() {
    const r = ui.game && ui.game.handResult;
    if (!r) return;
    if (r.awards && r.awards[0] > 0) playSound("win"); else playSound("lose");
  }

  // ---------- toast ----------
  function toast(msg) {
    if (!TOASTS) return;
    const el = document.createElement("div");
    el.className = "pk-toast";
    el.textContent = msg;
    TOASTS.appendChild(el);
    setTimeout(() => { try { el.remove(); } catch (e) {} }, 2400);
  }

  // ---------- cards ----------
  function cardSuitIsRed(card) { const s = E.cardSuit(card); return s === 1 || s === 2; }
  function isNewCard(sig) {
    if (ui.dealtSeen.hand !== ui.game.handNumber) ui.dealtSeen = { hand: ui.game.handNumber, cards: new Set() };
    if (ui.dealtSeen.cards.has(sig)) return false;
    ui.dealtSeen.cards.add(sig);
    return !ui.suppressAnimOnce;
  }
  function cardHTML(card, size, sig, extraClass, delayIndex) {
    const rank = E.RANK_GLYPHS[E.cardRank(card)];
    const glyph = E.SUIT_GLYPHS[E.cardSuit(card)];
    const red = cardSuitIsRed(card);
    let cls = `pk-card pk-card--${size || "md"}`;
    if (red) cls += " red";
    if (extraClass) cls += " " + extraClass;
    if (sig && isNewCard(sig)) cls += " pk-card-new";
    return `<div class="${cls}" style="--deal-delay:${(delayIndex || 0) * 55}ms" role="img" aria-label="${esc(E.RANK_WORDS[E.cardRank(card)] + " of " + E.SUIT_WORDS[E.cardSuit(card)])}">
      <span class="pk-card-corner"><b>${rank}</b><i>${glyph}</i></span><span class="pk-card-suit">${glyph}</span></div>`;
  }
  function cardBackHTML(size, sig, extraClass, delayIndex) {
    let cls = `pk-card pk-card--${size || "md"} pk-card-back`;
    if (extraClass) cls += " " + extraClass;
    if (sig && isNewCard(sig)) cls += " pk-card-new";
    return `<div class="${cls}" style="--deal-delay:${(delayIndex || 0) * 55}ms" aria-hidden="true"><span class="pk-back-mark">♠</span></div>`;
  }
  function slotHTML() { return `<div class="pk-card-slot" aria-hidden="true"></div>`; }

  // ---------- seat positioning ----------
  const AI_POS = {
    1: [[50, 18]],
    2: [[22, 31], [78, 31]],
    3: [[13, 51], [50, 17], [87, 51]],
    4: [[14, 61], [29, 22], [71, 22], [86, 61]],
    5: [[14, 62], [17, 28], [50, 15], [83, 28], [86, 62]],
  };
  const HUMAN_POS = [50, 86.5];
  function seatPositionsFor(count) {
    // index 0 is human, 1..count are opponents
    const positions = [HUMAN_POS];
    const ai = AI_POS[Math.max(1, Math.min(5, count))] || AI_POS[1];
    for (let i = 0; i < count; i++) positions.push(ai[i % ai.length]);
    return positions;
  }
  function betPos(x, y) {
    return [50 + (x - 50) * 0.72, 47.5 + (y - 47.5) * 0.7];
  }
  function dealerPos(x, y) {
    return [
      Math.max(3, Math.min(97, x + (x < 50 ? 11 : x > 50 ? -11 : 12))),
      Math.max(4, Math.min(96, y + (y < 48 ? 8 : -9))),
    ];
  }

  // ---------- strategy visibility ----------
  function strategyVisibleFor(player, game) {
    if (!player || player.isHuman) return false;
    const cfg = game ? game.config : ui.draft;
    const mode = cfg.strategyVisibility || "always";
    if (mode === "always") return true;
    if (mode === "showdown" && game) {
      if (player.folded) return false;
      if (game.phase === "runout") return true;
      if (game.phase === "settled" && game.handResult && game.handResult.type === "showdown") return true;
    }
    return false;
  }

  // ---------- topbar ----------
  function brandHTML() {
    return `<div class="pk-brand">
      <div class="pk-brand-mark" aria-hidden="true">♠</div>
      <div class="pk-brand-text"><span class="pk-brand-name">Poker</span></div>
    </div>`;
  }
  function accountButtonHTML() {
    if (auth.mode === "remote" && auth.user) {
      const name = auth.user.username || "Account";
      return `<button class="pk-btn pk-btn--ghost pk-account-btn" data-action="open-account" aria-label="su_baas account: ${esc(name)}" title="Signed in to su_baas as ${esc(name)}"><span aria-hidden="true">👤</span><span class="pk-btn-label">${esc(name)}</span></button>`;
    }
    return `<button class="pk-btn pk-btn--ghost pk-account-btn" data-action="open-account" aria-label="Sign in with su_baas (playing locally; progress saves only in this browser)" title="Playing locally — progress saves only in this browser. Sign in with su_baas to save to your account."><span aria-hidden="true">👤</span><span class="pk-btn-label">Sign in</span></button>`;
  }
  function renderTopbar() {
    if (ui.booting) return;
    let actions = "";
    const accountBtn = accountButtonHTML();
    if (ui.view === "lobby") {
      actions = `<button class="pk-btn pk-btn--ghost" data-action="open-help" aria-label="How to play" title="How to play"><span aria-hidden="true">?</span><span class="pk-btn-label">How to play</span></button>${accountBtn}`;
    } else if (ui.game) {
      const sound = !!ui.game.config.sound;
      if (ui.game.phase === "gameover") {
        actions = `<button class="pk-btn pk-btn--gold" data-action="new-setup">New game</button>${accountBtn}`;
      } else {
        actions = `
          <button class="pk-btn pk-btn--ghost pk-icon-btn" data-action="toggle-sound" aria-label="${sound ? "Mute sound" : "Enable sound"}" title="${sound ? "Mute sound" : "Enable sound"}">${sound ? "🔊" : "🔇"}</button>
          <button class="pk-btn pk-btn--ghost pk-info-btn" data-action="open-side" aria-label="Table info: action log, stats, and hand history" title="Table info: log, stats, and hand history"><span aria-hidden="true">☰</span><span class="pk-btn-label">Info</span></button>
          <button class="pk-btn pk-btn--ghost" data-action="open-settings" aria-label="Table settings" title="Table settings"><span aria-hidden="true">⚙</span><span class="pk-btn-label">Settings</span></button>
          <button class="pk-btn pk-btn--ghost" data-action="open-leave" aria-label="Leave game and start a new setup" title="Leave game and start a new setup"><span aria-hidden="true">✕</span><span class="pk-btn-label">New game</span></button>${accountBtn}`;
      }
    }
    const themeSelect = document.getElementById("light-selector");
    TOPBAR.innerHTML = `<div class="pk-topbar">${brandHTML()}<div class="pk-topbar-actions">${actions}</div></div>`;
    if (themeSelect) {
      if (document.body.getAttribute("data-chrome") === "collapsed") {
        themeSelect.setAttribute("aria-label", "Color theme");
        const slot = TOPBAR.querySelector(".pk-topbar-actions");
        if (slot) slot.appendChild(themeSelect);
      } else {
        const nav = document.querySelector("body > nav");
        if (nav && themeSelect.parentElement !== nav) nav.appendChild(themeSelect);
      }
    }
  }

  // ---------- option controls ----------
  function segHTML(field, options, current, action, isDraft) {
    return `<div class="pk-seg" role="group">${options.map((o) => {
      const active = String(o.value) === String(current);
      return `<button type="button" data-action="${action}" data-field="${field}" data-value="${esc(o.value)}" aria-pressed="${active}"${o.title ? ` title="${esc(o.title)}"` : ""}>${esc(o.label)}</button>`;
    }).join("")}</div>`;
  }
  function switchHTML(field, checked, label, action) {
    return `<button type="button" class="pk-switch" role="switch" aria-checked="${!!checked}" aria-label="${esc(label)}" data-action="${action}" data-field="${field}"></button>`;
  }
  function speedControlHTML(value, prefix) {
    const v = speedNumber(value);
    const inputId = prefix === "game" ? "pk-speed-slider" : "pk-draft-speed-slider";
    const outputId = prefix === "game" ? "pk-speed-output" : "pk-draft-speed-output";
    const text = speedText(v);
    return `<label class="pk-label" for="${inputId}">Animation speed <small id="${outputId}">${esc(text)}</small></label>
      <input id="${inputId}" class="pk-range pk-speed-slider" type="range" min="0" max="3" step="0.1" value="${v}" aria-label="Animation speed in seconds per action" aria-valuetext="${esc(text)}" />
      <div class="pk-speed-scale" aria-hidden="true"><span>Instant</span><span>3 s</span></div>`;
  }
  function avatarOptions(selected) {
    return E.AVATARS.map((a) => `<option value="${a}"${a === selected ? " selected" : ""}>${a}</option>`).join("");
  }
  function strategyOptions(selected) {
    let html = "";
    for (const tier of TIER_ORDER) {
      const profiles = E.PROFILE_LIST.filter((p) => p.tier === tier);
      if (!profiles.length) continue;
      html += `<optgroup label="${tier}">${profiles.map((p) => `<option value="${p.id}"${p.id === selected ? " selected" : ""}>${esc(p.name)} — ${esc(p.tier)}</option>`).join("")}</optgroup>`;
    }
    return html;
  }
  function difficultyBlurb(id) {
    return (E.DIFFICULTIES[id] || E.DIFFICULTIES.sharp).blurb;
  }
  function visibilityBlurb(id) {
    if (id === "always") return "Style badges stay visible beside every opponent.";
    if (id === "showdown") return "Opponent styles stay secret until showdown.";
    return "Opponent styles stay hidden. Read the table instead.";
  }

  // ---------- lobby ----------
  const PRESETS = {
    friday: {
      name: "Friday Night",
      sub: "5p tournament · mixed crew",
      description: "Friendly 5-player tournament with a mixed lineup of styles, medium stacks, and small blinds.",
      mode: "tournament", opponentCount: 4,
      lineupGroups: [
        ["tag", "lag", "shark", "professor", "gto", "illusionist"],
        ["trapper", "bully", "textbook", "sheriff"],
        ["rock", "station", "tourist", "bluffer"],
        ["maniac", "fish", "gambler", "wildcard"],
      ],
      stacks: [1000, 1500], blinds: [[5, 10]], antes: [0, 0, 2], blindIncrease: [6, 8, 10],
      difficulty: ["sharp"], visibility: ["always"], speeds: [0.8],
    },
    cash: {
      name: "Low-Stakes Cash",
      sub: "Cash · casual lineup",
      description: "Relaxed 4-player auto-rebuy cash game with casual AI, small blinds, and a soft lineup.",
      mode: "cash", opponentCount: 3, autoRebuy: true,
      lineupGroups: [
        ["station", "rock", "tourist"],
        ["bluffer", "fish", "wildcard"],
        ["textbook", "trapper", "sheriff", "bully"],
      ],
      stacks: [500, 1000], blinds: [[2, 5], [5, 10]], antes: [0, 1], blindIncrease: [0],
      difficulty: ["rookie", "casual"], visibility: ["always"], speeds: [0.8],
    },
    highroller: {
      name: "High Roller",
      sub: "6p tournament · elite lineup",
      description: "6-player tournament against elite AI with deep stacks, high blinds, and hidden styles.",
      mode: "tournament", opponentCount: 5,
      lineupGroups: [
        ["shark", "gto"],
        ["tag", "professor"],
        ["lag", "illusionist"],
        ["trapper", "sheriff"],
        ["bully", "textbook"],
      ],
      stacks: [5000, 7500], blinds: [[25, 50], [50, 100]], antes: [0, 25], blindIncrease: [8, 10, 12],
      difficulty: ["shark", "legend"], visibility: ["hidden"], speeds: [0.8, 1.4],
    },
    chaos: {
      name: "Chaos Night",
      sub: "6p cash · chaotic lineup",
      description: "Wild 6-player auto-rebuy cash game with chaotic styles, big antes, and fast play.",
      mode: "cash", opponentCount: 5, autoRebuy: true,
      lineupGroups: [
        ["maniac", "gambler"],
        ["fish", "wildcard"],
        ["bluffer", "lag"],
        ["bully", "illusionist"],
        ["station", "trapper"],
      ],
      stacks: [1500, 2000, 3000], blinds: [[10, 20], [5, 10]], antes: [5, 2, 0], blindIncrease: [0],
      difficulty: ["casual"], visibility: ["hidden", "showdown"], speeds: [0.2, 0.4],
    },
    heads: {
      name: "Heads-Up Duel",
      sub: "1v1 duel · tough rival",
      description: "Heads-up tournament against one tough, adaptive rival.",
      mode: "tournament", opponentCount: 1,
      lineupGroups: [["shark", "lag", "gto", "professor", "bully", "trapper", "illusionist", "sheriff", "wildcard"]],
      stacks: [1500, 2000], blinds: [[10, 20], [15, 30]], antes: [0], blindIncrease: [8, 10, 12],
      difficulty: ["sharp", "shark"], visibility: ["always", "showdown"], speeds: [0.8],
    },
  };
  function pickRandom(list) {
    return list[Math.floor(Math.random() * list.length)];
  }
  function shuffledCopy(list) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = out[i]; out[i] = out[j]; out[j] = t;
    }
    return out;
  }
  function rollRoster(groups, count, humanName, humanEmoji) {
    const styles = shuffledCopy(groups.map((group) => pickRandom(group)));
    const pool = shuffledCopy(E.NAME_POOL).filter((n) => n.name !== humanName && n.emoji !== humanEmoji);
    const players = [];
    for (let i = 0; i < count; i++) {
      const entry = pool[i % pool.length] || { name: `Seat ${i + 1}`, emoji: E.AVATARS[(i + 1) % E.AVATARS.length] };
      players.push({ name: entry.name, emoji: entry.emoji, strategyId: styles[i % styles.length] });
    }
    return players;
  }
  function rollRecord(label, cfg) {
    const showStyles = cfg.strategyVisibility === "always";
    return {
      label,
      mode: cfg.mode,
      players: cfg.opponentCount + 1,
      stack: cfg.startingStack,
      sb: cfg.sb, bb: cfg.bb, ante: cfg.ante,
      difficulty: cfg.difficulty,
      visibility: cfg.strategyVisibility,
      lineup: cfg.players.slice(0, cfg.opponentCount).map((pl) => {
        if (!showStyles) return pl.name;
        const prof = E.PROFILES[pl.strategyId] || E.PROFILES.tag;
        return `${pl.name} (${prof.short})`;
      }),
    };
  }
  function describeRoll(roll) {
    const mode = roll.mode === "cash" ? "Cash" : "Tournament";
    const vis = roll.visibility === "always" ? "styles visible" : roll.visibility === "showdown" ? "styles at showdown" : "styles hidden";
    const ante = roll.ante ? ` · ante ${fmt(roll.ante)}` : "";
    const diff = (E.DIFFICULTIES[roll.difficulty] || E.DIFFICULTIES.sharp).name;
    return `${mode} · ${roll.players} players · ${fmt(roll.stack)} stacks · ${fmt(roll.sb)}/${fmt(roll.bb)}${ante} · ${diff} AI · ${vis} · ${roll.lineup.join(", ")}`;
  }
  function presetRollNote() {
    if (!ui.presetRoll) return "Presets roll a randomized lineup and stakes each time. Click a preset again to reshuffle.";
    return `<strong>${esc(ui.presetRoll.label)} rolled:</strong> ${esc(describeRoll(ui.presetRoll))}. Click again to reshuffle.`;
  }
  function rollPreset(key) {
    const p = PRESETS[key];
    if (!p) return null;
    const base = E.normalizeConfig(ui.draft);
    const blinds = pickRandom(p.blinds);
    const lineup = rollRoster(p.lineupGroups, p.opponentCount, base.humanName, base.humanEmoji);
    return E.normalizeConfig(Object.assign({}, E.DEFAULT_CONFIG, {
      humanName: base.humanName,
      humanEmoji: base.humanEmoji,
      sound: base.sound,
      tableTalk: base.tableTalk,
      coach: base.coach,
      mode: p.mode,
      opponentCount: p.opponentCount,
      startingStack: pickRandom(p.stacks),
      sb: blinds[0], bb: blinds[1],
      ante: pickRandom(p.antes),
      blindIncreaseEvery: p.mode === "tournament" ? pickRandom(p.blindIncrease) : 0,
      difficulty: pickRandom(p.difficulty),
      strategyVisibility: pickRandom(p.visibility),
      speed: pickRandom(p.speeds),
      autoRebuy: p.autoRebuy !== undefined ? p.autoRebuy : base.autoRebuy,
      players: lineup,
    }));
  }
  function surpriseSetup() {
    const base = E.normalizeConfig(ui.draft);
    const mode = pickRandom(["tournament", "cash"]);
    const count = 1 + Math.floor(Math.random() * 5);
    const [sb, bb] = pickRandom([[2, 5], [5, 10], [10, 20], [25, 50]]);
    const startingStack = bb * pickRandom([50, 75, 100, 150, 200]);
    const anteChoices = mode === "cash"
      ? [0, 0, Math.max(1, Math.round(bb / 5))]
      : [0, 0, Math.max(1, Math.round(bb / 10))];
    const styles = shuffledCopy(E.PROFILE_LIST.map((p) => p.id)).slice(0, count);
    const pool = shuffledCopy(E.NAME_POOL).filter((n) => n.name !== base.humanName && n.emoji !== base.humanEmoji);
    const players = styles.map((id, i) => {
      const n = pool[i % pool.length] || { name: `Seat ${i + 1}`, emoji: E.AVATARS[(i + 1) % E.AVATARS.length] };
      return { name: n.name, emoji: n.emoji, strategyId: id };
    });
    ui.draft = E.normalizeConfig(Object.assign({}, base, {
      mode, opponentCount: count, startingStack, sb, bb,
      ante: pickRandom(anteChoices),
      blindIncreaseEvery: mode === "tournament" ? pickRandom([4, 6, 8, 10, 12]) : 0,
      autoRebuy: mode === "cash" ? Math.random() < 0.75 : base.autoRebuy,
      difficulty: pickRandom(Object.keys(E.DIFFICULTIES)),
      strategyVisibility: pickRandom(["always", "showdown", "hidden"]),
      speed: pickRandom([0, 0.4, 0.8, 1.4, 2.4]),
      players,
    }));
    saveDraft();
    ui.presetRoll = rollRecord("Surprise table", ui.draft);
    ui.lobbyRevealStyles = false;
    renderLobby();
    toast(`Surprise table: ${ui.draft.opponentCount + 1} players · ${fmt(sb)}/${fmt(bb)} · ${E.DIFFICULTIES[ui.draft.difficulty].name} AI`);
  }
  function applyPreset(key) {
    const p = PRESETS[key];
    if (!p) return;
    const cfg = rollPreset(key);
    if (!cfg) return;
    ui.draft = cfg;
    saveDraft();
    ui.presetRoll = rollRecord(p.name, cfg);
    ui.lobbyRevealStyles = false;
    renderLobby();
    toast(`${p.name}: ${cfg.opponentCount + 1} players · ${fmt(cfg.sb)}/${fmt(cfg.bb)} · ${E.DIFFICULTIES[cfg.difficulty].name} AI`);
  }

  function renderMiniPreview(cfg) {
    const players = [{ name: cfg.humanName || "You", emoji: cfg.humanEmoji, strategyId: null, isHuman: true }].concat(cfg.players.slice(0, cfg.opponentCount));
    const rows = players.map((p) => {
      const P = !p.isHuman ? E.PROFILES[p.strategyId] : null;
      const showStyle = p.isHuman || cfg.strategyVisibility === "always";
      const tag = p.isHuman ? "You" : showStyle ? P.short : "Hidden";
      return `<div class="pk-preview-row${p.isHuman ? " is-human" : ""}">
        <span class="pk-preview-avatar" aria-hidden="true">${esc(p.emoji)}</span>
        <span class="pk-preview-name">${esc(p.name)}</span>
        <span class="pk-preview-tag">${esc(tag)}</span>
      </div>`;
    }).join("");
    const modeLabel = cfg.mode === "cash" ? "Cash game" : "Tournament";
    const blinds = `$${cfg.sb}/$${cfg.bb}${cfg.ante ? " · ante $" + cfg.ante : ""}`;
    return `<div class="pk-preview-roster">${rows}</div>
      <p class="pk-preview-meta">${modeLabel} · ${players.length} players · ${blinds}</p>`;
  }
  function updatePreviewOnly() {
    const panel = document.getElementById("pk-preview-panel");
    if (!panel) return;
    const cfg = E.normalizeConfig(ui.draft);
    const body = document.getElementById("pk-preview-body");
    if (body) body.innerHTML = renderMiniPreview(cfg);
    const summary = document.getElementById("pk-lobby-note");
    if (summary) summary.textContent = lobbySummaryText(cfg);
    const mobileNote = document.getElementById("pk-lobby-mobile-note");
    if (mobileNote) mobileNote.textContent = lobbySummaryText(cfg);
    const presetNote = document.getElementById("pk-preset-note");
    if (presetNote) presetNote.innerHTML = presetRollNote();
  }
  function lobbySummaryText(cfg) {
    const mode = cfg.mode === "cash" ? "Cash game" : "Tournament";
    return `${mode} · ${cfg.opponentCount + 1} players · ${fmt(cfg.startingStack)} stacks · ${cfg.difficulty[0].toUpperCase() + cfg.difficulty.slice(1)} AI`;
  }

  function renderPreviewPanelHTML() {
    const cfg = E.normalizeConfig(ui.draft);
    const saved = ui.game;
    const canResume = saved && saved.phase !== "gameover";
    let resumeRow = "";
    if (canResume) {
      resumeRow = `<button class="pk-btn pk-btn--block" data-action="resume-game"><span aria-hidden="true">↩</span> Resume saved game · Hand #${saved.handNumber} · ${fmt(saved.players[0].stack)}</button>`;
    } else if (saved && saved.phase === "gameover") {
      resumeRow = `<button class="pk-btn pk-btn--block" data-action="view-final">View last game results</button>`;
    }
    return `<div class="pk-preview-head">
        <h3>Lineup</h3>
      </div>
      <div id="pk-preview-body">${renderMiniPreview(cfg)}</div>
      <div class="pk-lobby-cta">
        ${resumeRow}
        <button class="pk-btn pk-btn--gold pk-btn--lg pk-btn--block" data-action="start-game">Deal me in <span aria-hidden="true">→</span></button>
        <div class="pk-cta-note" id="pk-lobby-note">${esc(lobbySummaryText(cfg))}</div>
      </div>`;
  }

  function lobbyStylesHidden(cfg) {
    return cfg.strategyVisibility !== "always" && !ui.lobbyRevealStyles;
  }
  function renderOpponentRows(cfg) {
    const hideStyles = lobbyStylesHidden(cfg);
    const secretNote = cfg.strategyVisibility === "showdown"
      ? "Hidden until showdown — read the table."
      : "Hidden — read the table and adjust.";
    return cfg.players.slice(0, cfg.opponentCount).map((p, i) => {
      const P = E.PROFILES[p.strategyId] || E.PROFILES.tag;
      const strategyControls = hideStyles
        ? `<div class="pk-opp-secret" aria-label="Style hidden">Mystery style</div>
        <div class="pk-opp-blurb pk-opp-blurb--secret" id="pk-opp-blurb-${i}"><span class="pk-opp-blurb-text">${esc(secretNote)}</span></div>`
        : `<select class="pk-select pk-opp-strategy" aria-label="Strategy for ${esc(p.name)}" data-opp-index="${i}" data-opp-field="strategyId">${strategyOptions(p.strategyId)}</select>
        <div class="pk-opp-blurb ${profileClass(p)}" id="pk-opp-blurb-${i}" style="--style-color:${P.color}">
          <span class="pk-tier-dot"></span><span class="pk-tier-label">${esc(P.tier)}</span><span class="pk-opp-blurb-text">${esc(P.blurb)}</span>
        </div>`;
      return `<div class="pk-opp-row">
        <select class="pk-select pk-select--emoji" aria-label="Avatar for ${esc(p.name)}" data-opp-index="${i}" data-opp-field="emoji">${avatarOptions(p.emoji)}</select>
        <input class="pk-input pk-opp-name" type="text" maxlength="18" autocomplete="off" aria-label="Opponent ${i + 1} name" value="${esc(p.name)}" data-opp-index="${i}" data-opp-field="name" />
        ${strategyControls}
      </div>`;
    }).join("");
  }

  function updateOppBlurb(i) {
    const p = ui.draft.players[i];
    if (!p) return;
    const el = document.getElementById("pk-opp-blurb-" + i);
    const P = E.PROFILES[p.strategyId] || E.PROFILES.tag;
    if (el) {
      el.className = "pk-opp-blurb " + profileClass(p);
      el.style.setProperty("--style-color", P.color);
      el.innerHTML = `<span class="pk-tier-dot"></span><span class="pk-tier-label">${esc(P.tier)}</span><span class="pk-opp-blurb-text">${esc(P.blurb)}</span>`;
    }
  }

  function renderLobby() {
    const cfg = E.normalizeConfig(ui.draft);
    const modeNote = cfg.mode === "cash"
      ? cfg.autoRebuy
        ? "Fixed blinds and automatic rebuys when someone busts. Stack up and track your profit."
        : "Fixed blinds and no rebuys. Bust out and you are out — the last player standing wins."
      : "Single elimination. Blinds rise as hands pass; outlast everyone to become champion.";
    const countOptions = [2, 3, 4, 5, 6].map((n) => ({ value: n - 1, label: n === 2 ? "2 · HU" : n === 6 ? "6 · Full" : String(n), title: `${n} players` }));
    const blindOptions = [0, 4, 6, 8, 12, 16].map((n) => ({ value: n, label: n === 0 ? "Never" : "Every " + n }));
    const modeControls = cfg.mode === "tournament"
      ? `<div class="pk-field pk-field--span2">
          <div class="pk-label">Blind increases <small>Tournament</small></div>
          ${segHTML("blindIncreaseEvery", blindOptions, cfg.blindIncreaseEvery, "set-draft", true)}
          <p class="pk-field-note">Blinds double every <strong>${cfg.blindIncreaseEvery || "—"}</strong>${cfg.blindIncreaseEvery ? " hands" : " (blinds stay fixed)"}.</p>
        </div>`
      : `<div class="pk-field pk-field--span2">
          <div class="pk-toggle-row" style="padding-top:0">
            <div class="pk-toggle-copy"><strong>Auto-rebuy when busted</strong><span>Busted players top up to the starting stack after the hand.</span></div>
            ${switchHTML("autoRebuy", cfg.autoRebuy, "Auto-rebuy when busted", "toggle-draft")}
          </div>
        </div>`;

    const career = ui.career;
    const winRate = career.hands ? Math.round(career.handsWon / career.hands * 100) + "%" : "—";
    const sdRate = career.showdowns ? Math.round(career.showdownWins / career.showdowns * 100) + "%" : "—";
    const careerHTML = career.hands > 0
      ? `<div class="pk-career-grid">
          <div class="pk-career-stat"><b>${career.hands.toLocaleString()}</b><span>Hands</span></div>
          <div class="pk-career-stat"><b>${winRate}</b><span>Win rate</span></div>
          <div class="pk-career-stat"><b>${sdRate}</b><span>Showdowns</span></div>
          <div class="pk-career-stat"><b>${fmt(career.biggestPot)}</b><span>Best pot</span></div>
        </div>
        ${career.tournamentsPlayed || career.cashGamesPlayed ? `<p class="pk-field-note" style="margin-top:9px">${career.tournamentsPlayed ? `${career.tournamentsWon} title${career.tournamentsWon === 1 ? "" : "s"} in ${career.tournamentsPlayed} tournament${career.tournamentsPlayed === 1 ? "" : "s"}. ` : ""}${career.cashGamesPlayed ? `${career.cashGamesPlayed} cash session${career.cashGamesPlayed === 1 ? "" : "s"} played.` : ""}</p>` : ""}`
      : `<p class="pk-field-note">No hands played yet. Your lifetime stats will show up here.</p>`;

    const d = cfg;
    const visibilitySummary = d.strategyVisibility === "always" ? "Styles visible" : d.strategyVisibility === "showdown" ? "Styles at showdown" : "Styles hidden";
    const optionsSummary = `${E.DIFFICULTIES[d.difficulty].name} AI · ${visibilitySummary} · ${d.speed <= 0 ? "Instant" : d.speed.toFixed(1) + "s"}`;
    const saveNote = auth.mode === "remote" && auth.user
      ? "Your game and career stats save to your su_baas account."
      : "Your game saves in this browser. Sign in with su_baas to keep it in your account.";
    const localBanner = auth.mode === "remote" ? "" : `<div class="pk-local-banner" role="note">
        <span><strong>Playing locally.</strong> Progress stays in this browser only and won't appear on other devices. If you sign in again, your su_baas account's state is loaded instead — local progress is not saved to it.</span>
        <button type="button" class="pk-btn pk-btn--sm" data-action="open-account">Sign in</button>
      </div>`;
    VIEW.innerHTML = `<div class="pk-lobby">
      <section class="pk-hero">
        <div class="pk-hero-copy">
          <div class="pk-eyebrow">♠ Texas Hold'em · Solo vs AI</div>
          <h2>Take a seat.</h2>
          <p>Pick a table, choose each opponent's style, and outplay them hand after hand. ${esc(saveNote)}</p>
        </div>
      </section>

      ${localBanner}

      <div class="pk-preset-block">
        <div class="pk-preset-row">
          <span class="pk-preset-label">Quick presets</span>
          ${Object.keys(PRESETS).map((key) => {
            const p = PRESETS[key];
            return `<button class="pk-preset-chip" data-action="apply-preset" data-preset="${key}" title="${esc(p.description)}" aria-label="${esc(`${p.name} — ${p.sub}. ${p.description}`)}"><span class="pk-preset-name">${esc(p.name)}</span><span class="pk-preset-sub">${esc(p.sub)}</span></button>`;
          }).join("")}
          <button class="pk-preset-chip pk-preset-chip--surprise" data-action="surprise" title="Roll a completely random table: format, stakes, lineup, and AI"><span class="pk-preset-name">Surprise me</span><span class="pk-preset-sub">Random format, stakes &amp; crew</span></button>
        </div>
        <p class="pk-preset-note" id="pk-preset-note" aria-live="polite">${presetRollNote()}</p>
      </div>

      ${ui.game && ui.game.phase === "gameover" ? `<div class="pk-resume-banner"><div><strong>Your last game is finished.</strong> <span>Check the final standings or set up a fresh table below.</span></div><button class="pk-btn pk-btn--sm" data-action="view-final">View results</button></div>` : ""}

      <div class="pk-lobby-grid">
        <div class="pk-setup-area">
        <div class="pk-setup-col pk-setup-col--left">
          <section class="pk-card-panel">
            <div class="pk-panel-title"><span class="pk-step">1</span><h3>Your seat</h3></div>
            <div class="pk-field-grid">
              <div class="pk-field pk-field--span2">
                <label class="pk-label" for="pk-human-name">Player name</label>
                <div class="pk-inline-controls">
                  <select class="pk-select pk-select--emoji" aria-label="Your avatar" data-draft="humanEmoji">${avatarOptions(d.humanEmoji)}</select>
                  <input class="pk-input" id="pk-human-name" style="flex:1;min-width:0" type="text" maxlength="18" autocomplete="off" placeholder="Your name" value="${esc(d.humanName)}" data-draft="humanName" />
                </div>
              </div>
            </div>
          </section>

          <section class="pk-card-panel">
            <div class="pk-panel-title"><span class="pk-step">2</span><h3>Table &amp; stakes</h3><span class="pk-hint">All chips are whole dollars</span></div>
            <div class="pk-field-grid">
              <div class="pk-field pk-field--span2">
                <div class="pk-label">Game format</div>
                ${segHTML("mode", [{ value: "tournament", label: "Tournament" }, { value: "cash", label: "Cash game" }], d.mode, "set-draft", true)}
                <p class="pk-field-note">${esc(modeNote)}</p>
              </div>
              <div class="pk-field pk-field--span2">
                <div class="pk-label">Table size <small>${d.opponentCount + 1} players · ${d.opponentCount} AI ${d.opponentCount === 1 ? "opponent" : "opponents"}</small></div>
                ${segHTML("opponentCount", countOptions, d.opponentCount, "set-table-size", true)}
              </div>
              <div class="pk-field">
                <label class="pk-label" for="pk-stack">Starting stack</label>
                <input class="pk-input" id="pk-stack" type="number" inputmode="numeric" min="40" step="10" value="${d.startingStack}" data-draft="startingStack" />
                <div class="pk-stack-presets">
                  ${[500, 1000, 2500, 5000].map((v) => `<button type="button" class="pk-mini-chip" data-action="set-draft-number" data-field="startingStack" data-value="${v}">${fmt(v)}</button>`).join("")}
                </div>
              </div>
              <div class="pk-field">
                <label class="pk-label" for="pk-ante">Ante <small>optional</small></label>
                <input class="pk-input" id="pk-ante" type="number" inputmode="numeric" min="0" step="1" value="${d.ante}" data-draft="ante" />
                <p class="pk-field-note">Paid by everyone each hand. Set to 0 to turn it off.</p>
              </div>
              <div class="pk-field">
                <div class="pk-label">Blinds <small>SB / BB</small></div>
                <div class="pk-inline-controls" style="flex-wrap:nowrap">
                  <input class="pk-input" aria-label="Small blind" type="number" inputmode="numeric" min="1" step="1" value="${d.sb}" data-draft="sb" />
                  <span style="color:var(--pk-faint)">/</span>
                  <input class="pk-input" aria-label="Big blind" type="number" inputmode="numeric" min="1" step="1" value="${d.bb}" data-draft="bb" />
                </div>
                <div class="pk-stack-presets">
                  ${[[2, 5], [5, 10], [10, 20], [25, 50]].map(([sb, bb]) => `<button type="button" class="pk-mini-chip" data-action="set-blinds" data-sb="${sb}" data-bb="${bb}">$${sb}/$${bb}</button>`).join("")}
                </div>
              </div>
              ${modeControls}
            </div>
          </section>
        </div>

        <div class="pk-setup-col pk-setup-col--right">
          <section class="pk-card-panel">
            <div class="pk-opponents-head">
              <div class="pk-panel-title"><span class="pk-step">3</span><h3>Opponents</h3></div>
              <div class="pk-opp-actions">
                <button class="pk-btn pk-btn--sm pk-btn--ghost" data-action="randomize-styles" title="Randomize every opponent's style">Random styles</button>
                <button class="pk-btn pk-btn--sm pk-btn--ghost" data-action="shuffle-seats" title="Shuffle names and avatars">Shuffle names</button>
                ${d.strategyVisibility !== "always" ? `<button class="pk-btn pk-btn--sm pk-btn--ghost" data-action="toggle-lobby-styles" title="${lobbyStylesHidden(d) ? "Reveal each opponent's hidden style (spoilers)" : "Hide opponent styles again"}">${lobbyStylesHidden(d) ? "Reveal styles" : "Hide styles"}</button>` : ""}
              </div>
            </div>
            <div class="pk-opp-list" id="pk-opp-list">${renderOpponentRows(d)}</div>
          </section>

          <section class="pk-career-panel">
            <div class="pk-panel-title" style="margin-bottom:0"><span class="pk-step">♠</span><h3>Your career</h3></div>
            ${careerHTML}
          </section>
        </div>
        </div>

        <aside class="pk-side-col">
          <section class="pk-preview-panel" id="pk-preview-panel">${renderPreviewPanelHTML()}</section>

          <section class="pk-card-panel pk-options-panel">
            <button type="button" class="pk-options-summary" data-action="toggle-options" aria-expanded="${ui.lobbyOptionsOpen}" aria-controls="pk-options-body">
              <span class="pk-options-title">Table options</span>
              <span class="pk-options-current">${esc(optionsSummary)}</span>
            </button>
            <div class="pk-options-body" id="pk-options-body"${ui.lobbyOptionsOpen ? "" : " hidden"}>
              <div class="pk-field">
                <div class="pk-label">AI difficulty</div>
                ${segHTML("difficulty", [
                  { value: "rookie", label: "Rookie" }, { value: "casual", label: "Casual" }, { value: "sharp", label: "Sharp" }, { value: "shark", label: "Shark" }, { value: "legend", label: "Legend" },
                ], d.difficulty, "set-draft", true)}
                <p class="pk-field-note"><strong>${esc(E.DIFFICULTIES[d.difficulty].name)}</strong> — ${esc(difficultyBlurb(d.difficulty))}</p>
              </div>
              <div class="pk-field">
                <div class="pk-label">Opponent strategies</div>
                ${segHTML("strategyVisibility", [
                  { value: "always", label: "Visible" }, { value: "showdown", label: "At showdown" }, { value: "hidden", label: "Hidden" },
                ], d.strategyVisibility, "set-draft", true)}
                <p class="pk-field-note">${esc(visibilityBlurb(d.strategyVisibility))}</p>
              </div>
              <div class="pk-field">
                ${speedControlHTML(d.speed, "draft")}
              </div>
              <div class="pk-options-toggles">
                <div class="pk-toggle-row">
                  <div class="pk-toggle-copy"><strong>Sound effects</strong><span>Chips, cards, and a winning chime.</span></div>
                  ${switchHTML("sound", d.sound, "Sound effects", "toggle-draft")}
                </div>
                <div class="pk-toggle-row">
                  <div class="pk-toggle-copy"><strong>Table talk</strong><span>Opponents occasionally talk during hands.</span></div>
                  ${switchHTML("tableTalk", d.tableTalk, "Table talk", "toggle-draft")}
                </div>
                <div class="pk-toggle-row">
                  <div class="pk-toggle-copy"><strong>Coach hints</strong><span>Hand name, pot odds, and equity on your turn.</span></div>
                  ${switchHTML("coach", d.coach, "Coach hints", "toggle-draft")}
                </div>
              </div>
            </div>
          </section>
        </aside>
      </div>

      <div class="pk-lobby-mobile-cta">
        <div class="pk-lobby-mobile-copy"><small>Ready when you are</small><span id="pk-lobby-mobile-note">${esc(lobbySummaryText(d))}</span></div>
        <button type="button" class="pk-btn pk-btn--gold" data-action="start-game" aria-label="Deal me in">Deal me in <span aria-hidden="true">→</span></button>
      </div>
    </div>`;
  }

  // ---------- game creation / career ----------
  function startNewGame(rawConfig, sameConfig) {
    const cfg = sameConfig ? E.normalizeConfig(rawConfig) : E.normalizeConfig(ui.draft);
    ui.draft = clone(cfg);
    saveDraft();
    if (auth.mode !== "remote" && !ui.localWarned) {
      ui.localWarned = true;
      toast("Playing locally — progress saves only in this browser and won't sync to other devices.");
    }
    const game = E.createGame(cfg);
    ui.game = game;
    ui.view = "table";
    ui.modal = null;
    ui.sideDrawer = false;
    ui.sideTab = "log";
    ui.dealtSeen = { hand: null, cards: new Set() };
    ui.animHand = null;
    ui.badgeSeen.clear();
    ui.speechSeen.clear();
    ui.betSeen.clear();
    ui.fxSeen.clear();
    ui.payoutSeen.clear();
    ui.liveAction = null;
    ui.suppressAnimOnce = false;
    ui.lastPanelKey = null;
    ui.prevBets = [];
    ui.renderedBets = [];
    ui.lastPotKey = null;
    ui.lastStreetKey = null;
    ui.lastLogId = 0;
    ui.drawerEnter = false;
    ensureAudio();
    E.startNextHand(game);
    playSound("deal");
    updateCareerIfSettled();
    saveGame();
    render();
    scrollToApp();
    scheduleFlow();
  }

  function updateCareerIfSettled() {
    const game = ui.game;
    if (!game || game.phase !== "settled" || game.careerHandCounted || !game.handResult) return;
    const res = game.handResult;
    const human = game.players[0];
    const c = ui.career;
    game.careerHandCounted = true;
    const humanAward = (res.awards && res.awards[0]) || 0;
    c.hands++;
    if (humanAward > 0) {
      c.handsWon++;
      c.biggestPot = Math.max(c.biggestPot || 0, humanAward);
    }
    if (human.inHand && !human.folded && res.type === "showdown") {
      c.showdowns++;
      if (humanAward > 0) c.showdownWins++;
    }
    if (game.mode === "cash") c.cashProfit = (c.cashProfit || 0) + (res.humanDelta || 0);
    for (const p of game.players) {
      if (p.isHuman || !p.inHand) continue;
      const id = p.strategyId || "unknown";
      const entry = c.byStyle[id] || (c.byStyle[id] = { hands: 0, won: 0 });
      entry.hands++;
      if (humanAward > 0) entry.won++;
    }
    if (game.over && !game.careerGameCounted) {
      game.careerGameCounted = true;
      if (game.mode === "tournament") {
        c.tournamentsPlayed = (c.tournamentsPlayed || 0) + 1;
        if (game.over.humanWon) c.tournamentsWon = (c.tournamentsWon || 0) + 1;
      } else {
        c.cashGamesPlayed = (c.cashGamesPlayed || 0) + 1;
        if (game.over.humanWon) c.cashGamesWon = (c.cashGamesWon || 0) + 1;
      }
    }
    saveCareer();
  }

  // ---------- table rendering ----------
  function visibleTablePlayers(game) {
    const human = game.players[0];
    const others = game.players.slice(1).filter((p) => !p.eliminated || (game.phase === "settled" && p.inHand && p.seat !== 0));
    return [human].concat(others);
  }
  function actionBadgeFor(game, p, isWinner, winAmount) {
    if (isWinner) return { text: `Winner +${fmt(winAmount)}`, cls: "win" };
    if (game.phase === "settled" && p.eliminated && p.stack === 0) return { text: "Busted", cls: "fold" };
    if (p.lastAction) {
      const la = p.lastAction;
      const labels = { fold: "Fold", check: "Check", call: `Call ${fmt(la.amount)}`, bet: `Bet ${fmt(la.amount)}`, raise: `Raise ${fmt(la.amount)}`, allin: `All-in ${fmt(la.amount)}`, post: `${la.label || "Blind"} ${fmt(la.amount)}` };
      return { text: labels[la.type] || la.type, cls: la.type };
    }
    if (p.allIn && p.inHand && !p.folded) return { text: "All-in", cls: "allin" };
    if (p.folded) return { text: "Fold", cls: "fold" };
    return null;
  }
  function lastActorSeatFor(game) {
    if (!game || !Array.isArray(game.log)) return null;
    const actionTypes = new Set(["blind", "check", "call", "bet", "raise", "allin", "fold"]);
    for (let i = game.log.length - 1; i >= 0; i--) {
      const entry = game.log[i];
      if (entry.hand !== game.handNumber) continue;
      if (entry.seat == null || !actionTypes.has(entry.type)) continue;
      if (entry.seat === game.actingSeat) continue;
      return entry.seat;
    }
    return null;
  }
  function renderSeatHTML(game, p, pos, opts) {
    const isHuman = p.isHuman;
    const P = !isHuman ? profileOf(p) : null;
    const showStyle = strategyVisibleFor(p, game);
    const active = game.phase === "hand" && game.actingSeat === p.seat;
    const isWinner = !!(opts.showdownReveal && game.handResult && game.handResult.winners.includes(p.seat) && p.inHand);
    const winAmount = isWinner && game.handResult.awards ? (game.handResult.awards[p.seat] || 0) : 0;
    const seatColor = isHuman ? "#e8bc63" : P.color;
    const folded = p.folded;
    const out = p.eliminated && game.phase === "settled";
    const classes = ["pk-seat"];
    if (isHuman) classes.push("pk-seat--human");
    if (active) classes.push("is-active");
    if (!active && opts.lastActorSeat === p.seat) classes.push("is-last-actor");
    if (folded) classes.push("is-folded");
    if (isWinner) classes.push("is-winner");
    if (out) classes.push("is-out");

    let badge = actionBadgeFor(game, p, isWinner, winAmount);
    const live = ui.liveAction && ui.liveAction.hand === game.handNumber && ui.liveAction.seat === p.seat ? ui.liveAction : null;
    if (live && !isWinner && !(game.phase === "settled" && p.eliminated && p.stack === 0)) {
      badge = { text: live.text, cls: live.type };
    }
    const showSpeech = p.speech && game.config.tableTalk && !isHuman && !folded;
    let badgeIsNew = false;
    if (badge) {
      const sig = `${game.handNumber}:${p.seat}:${badge.cls}:${badge.text}`;
      badgeIsNew = !ui.badgeSeen.has(sig) && !ui.suppressAnimOnce;
      ui.badgeSeen.add(sig);
      if (!ui.fxSeen.has(sig)) {
        ui.fxSeen.add(sig);
        if (!ui.suppressAnimOnce && ["check", "fold", "call", "raise", "bet", "allin", "win"].includes(badge.cls)) classes.push("pk-fx-" + badge.cls);
      }
    }
    let speechIsNew = false;
    if (showSpeech) {
      const sig = `${game.handNumber}:${p.seat}:${p.speech.street || ""}:${p.speech.text}`;
      speechIsNew = !ui.speechSeen.has(sig) && !ui.suppressAnimOnce;
      ui.speechSeen.add(sig);
    }

    let cards = "";
    if (p.inHand && p.holeCards && p.holeCards.length) {
      const size = isHuman ? "md" : "sm";
      const reveal = isHuman || p.showCards;
      const best5 = (isWinner && game.showdownHands && game.showdownHands[p.seat] && game.showdownHands[p.seat].best5) || [];
      cards = p.holeCards.map((c, i) => {
        if (reveal) {
          const best = game.phase === "settled" && isWinner && best5.includes(c);
          const extra = [];
          if (best) extra.push("pk-card--best");
          if (!isHuman && p.showCards && (game.phase === "runout" || game.phase === "settled")) extra.push("pk-card-reveal");
          return cardHTML(c, size, `${p.seat}:hole:${c}:face`, extra.join(" "), i + p.seat);
        }
        return cardBackHTML(size, `${p.seat}:hole:${i}:back`, "", i + p.seat);
      }).join("");
    }

    let styleLine = "";
    if (!isHuman) {
      if (showStyle) styleLine = `<span class="pk-seat-style" style="--style-color:${P.color}"><span class="pk-style-dot"></span>${esc(P.short)} · ${esc(P.tier)}</span>`;
      else styleLine = `<span class="pk-seat-style pk-seat-style--hidden" style="--style-color:#70878b"><span class="pk-style-dot"></span>Mystery style</span>`;
    }

    return `<div class="${classes.join(" ")}" style="left:${pos[0]}%;top:${pos[1]}%;--seat-color:${seatColor}" data-seat="${p.seat}">
      ${showSpeech ? `<div class="pk-speech${speechIsNew ? " pk-speech--new" : ""}">${esc(p.speech.text)}</div>` : ""}
      ${badge ? `<div class="pk-action-badge pk-action-badge--${esc(badge.cls)}${badgeIsNew ? " pk-action-badge--new" : ""}">${esc(badge.text)}</div>` : ""}
      <div class="pk-seat-cards">${cards}</div>
      <div class="pk-seat-body">
        <div class="pk-avatar" aria-hidden="true">${esc(p.emoji)}</div>
        <div class="pk-seat-info">
          <div class="pk-seat-name"><span>${esc(p.name)}</span>${isHuman && p.name.trim().toLowerCase() !== "you" ? `<span class="pk-you-tag">You</span>` : ""}</div>
          <div class="pk-seat-stack"${p.stack > 0 ? ` title="In chips: ${esc(chipSummary(p.stack))}"` : ""}>${p.stack > 0 ? chipPileHTML(p.stack, { className: "pk-chip-pile--stack", maxCols: 4 }) : ""}<span>${p.eliminated && p.stack === 0 ? "$0 · Out" : fmt(p.stack)}</span></div>
          ${styleLine}
        </div>
      </div>
    </div>`;
  }

  function bestCardsForWinners(game) {
    const set = new Set();
    if (!game || game.phase !== "settled" || !game.handResult || game.handResult.type !== "showdown") return set;
    for (const s of game.handResult.winners) {
      const h = game.showdownHands && game.showdownHands[s];
      if (h && h.best5) h.best5.forEach((c) => set.add(c));
    }
    return set;
  }

  function renderTableStage(game) {
    const tablePlayers = visibleTablePlayers(game);
    const positions = seatPositionsFor(tablePlayers.length - 1);
    const posMap = {};
    tablePlayers.forEach((p, i) => { posMap[p.seat] = positions[i] || [50, 50]; });
    const settled = game.phase === "settled";
    const showdownReveal = settled || game.phase === "runout" || game.phase === "gameover";
    const lastActorSeat = game.phase === "hand" && game.actingSeat != null ? lastActorSeatFor(game) : null;
    const opts = { showdownReveal, atShowdown: settled && game.handResult && game.handResult.type === "showdown", lastActorSeat };

    let seatsHtml = "";
    for (const p of tablePlayers) {
      seatsHtml += renderSeatHTML(game, p, posMap[p.seat], opts);
    }
    // Dealer chip
    let dealerHtml = "";
    const activeBtnPlayer = tablePlayers.find((p) => p.seat === game.buttonSeat);
    if (activeBtnPlayer) {
      const [dx, dy] = dealerPos(posMap[game.buttonSeat][0], posMap[game.buttonSeat][1]);
      const bpos = posMap[game.buttonSeat];
      const dealerSide = bpos[0] < 45 ? "left" : bpos[0] > 55 ? "right" : "top";
      dealerHtml = `<div class="pk-dealer-chip" data-seat="${game.buttonSeat}" data-pos-x="${dx}" data-pos-y="${dy}" data-side="${dealerSide}" style="left:${dx}%;top:${dy}%" title="Dealer button">D</div>`;
    }
    // Current street bets
    let betsHtml = "";
    const renderedBets = [];
    if (game.phase === "hand") {
      for (const p of game.players) {
        if (!p.inHand || p.folded || !p.bet || p.bet <= 0) continue;
        const pos = posMap[p.seat];
        if (!pos) continue;
        const [bx, by] = betPos(pos[0], pos[1]);
        const betSig = `${game.handNumber}:${game.street}:${p.seat}:${p.bet}`;
        const newBet = !ui.betSeen.has(betSig) && !ui.suppressAnimOnce;
        ui.betSeen.add(betSig);
        renderedBets.push({ hand: game.handNumber, street: game.street, seat: p.seat, amount: p.bet, bx, by });
        const betSide = p.isHuman ? "human" : pos[0] < 45 ? "left" : pos[0] > 55 ? "right" : "top";
        betsHtml += `<div class="pk-bet${newBet ? " pk-bet--new" : ""}" data-seat="${p.seat}" data-side="${betSide}" style="--from-x:${pos[0]}%;--from-y:${pos[1]}%;--to-x:${bx}%;--to-y:${by}%;left:${bx}%;top:${by}%">${chipPileHTML(p.bet, { className: "pk-chip-pile--bet" })}<span class="pk-bet-amount">${fmt(p.bet)}</span></div>`;
      }
    }
    ui.renderedBets = renderedBets;
    // Pot & board
    const potAmount = settled && game.handResult ? game.handResult.totalPot : E.totalContributions(game);
    const bestCards = bestCardsForWinners(game);
    let boardHtml = "";
    for (let i = 0; i < 5; i++) {
      if (i < game.community.length) {
        const c = game.community[i];
        const best = bestCards.has(c);
        boardHtml += cardHTML(c, "lg", `board:${i}:${c}:face`, best ? "pk-card--best" : "", i);
      } else {
        boardHtml += slotHTML();
      }
    }
    const inHandLive = game.players.filter((p) => p.inHand && !p.folded);
    const winnerHighlights = settled && game.handResult && game.handResult.type === "showdown" && game.handResult.winners.length;
    let tagText, tagCls = "pk-street-tag";
    if (game.phase === "runout") { tagText = "All-in · running it out"; }
    else if (settled) {
      tagText = game.handResult && game.handResult.type === "showdown" ? "Showdown" : "Hand complete";
      if (game.handResult && game.handResult.awards && game.handResult.awards[0] > 0) tagCls += " is-win";
    } else {
      const actor = game.actingSeat != null ? game.players[game.actingSeat] : null;
      if (actor && actor.isHuman) { tagText = "Your turn"; tagCls += " is-human"; }
      else { tagText = actor ? `${E.STREET_LABELS[game.street]} · ${actor.name} to act` : E.STREET_LABELS[game.street]; }
    }
    let sidePotsHtml = "";
    if (settled && game.handResult && game.handResult.pots && game.handResult.pots.length > 1) {
      const parts = game.handResult.pots.map((pot, i) => `${i === 0 ? "Main" : "Side " + i} ${fmt(pot.amount)}`);
      sidePotsHtml = `<div class="pk-side-pots">${esc(parts.join(" · "))}</div>`;
    }
    let payoutHtml = "";
    if (settled && game.handResult && game.handResult.awards) {
      const sig = `${game.handNumber}:${game.handResult.type}:${game.handResult.totalPot}:${game.handResult.winners.join(",")}`;
      if (!ui.payoutSeen.has(sig)) {
        ui.payoutSeen.add(sig);
        const payBase = game.handResult.type === "showdown" ? 460 : 260;
        let payIndex = 0;
        for (const seat of game.handResult.winners) {
          const amt = game.handResult.awards[seat] || 0;
          const pos = posMap[seat];
          if (!amt || !pos) continue;
          if (!ui.suppressAnimOnce) {
            payoutHtml += `<div class="pk-payout" data-seat="${seat}" style="--from-x:50%;--from-y:47.5%;--to-x:${pos[0]}%;--to-y:${pos[1]}%;--pay-delay:${payBase + payIndex * 100}ms" aria-hidden="true">${chipPileHTML(amt, { className: "pk-chip-pile--payout" })}<span>+${fmt(amt)}</span></div>`;
          }
          payIndex++;
        }
      }
    }
    return `<div class="pk-table-stage${settled ? " pk-table-stage--settled" : ""}" aria-label="Poker table">
      <div class="pk-felt" aria-hidden="true"></div>
      <svg class="pk-flow-svg" aria-hidden="true"></svg>
      <div class="pk-center">
        <div class="pk-pot-pill">${chipPileHTML(potAmount, { className: "pk-chip-pile--pot" })}<span class="pk-pot-copy"><small>${settled ? "Final pot" : "Pot"}</small><b>${fmt(potAmount)}</b></span></div>
        ${sidePotsHtml}
        <div class="pk-community" aria-label="Community cards">${boardHtml}</div>
        <div class="${tagCls}">${esc(tagText)}</div>
      </div>
      ${betsHtml}${dealerHtml}${seatsHtml}${payoutHtml}
    </div>`;
  }

  function drawFlowOverlay(game) {
    const stage = VIEW.querySelector(".pk-table-stage");
    const svg = stage ? stage.querySelector(".pk-flow-svg") : null;
    if (!stage || !svg) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const sr = stage.getBoundingClientRect();
    const ox = sr.left + stage.clientLeft, oy = sr.top + stage.clientTop;
    const compact = stage.classList.contains("pk-table-stage--compact");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    if (game.phase !== "hand") {
      svg.innerHTML = "";
      return;
    }
    const cx = 0.5 * w;
    const centerEl = stage.querySelector(".pk-center");
    const centerBox = centerEl ? rectInStage(centerEl, ox, oy) : null;
    const cy = centerBox ? centerBox.cy : 0.48 * h;
    const fmt = (n) => n.toFixed(1);
    const seatBoxes = new Map();
    const anchorBoxes = new Map();
    for (const seat of stage.querySelectorAll(".pk-seat")) {
      if (seat.dataset.seat == null) continue;
      const key = String(seat.dataset.seat);
      seatBoxes.set(key, rectInStage(seat, ox, oy));
      const body = seat.querySelector(".pk-seat-body");
      anchorBoxes.set(key, body && isShown(body) ? rectInStage(body, ox, oy) : seatBoxes.get(key));
    }
    const tablePlayers = visibleTablePlayers(game).filter((p) => seatBoxes.has(String(p.seat)));
    if (tablePlayers.length < 2) {
      svg.innerHTML = "";
      return;
    }
    const boundaryPoint = (box, tx, ty, pad) => {
      const dx = tx - box.cx, dy = ty - box.cy;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const hw = box.w / 2 + pad, hh = box.h / 2 + pad;
      const kx = Math.abs(ux) > 1e-4 ? hw / Math.abs(ux) : Infinity;
      const ky = Math.abs(uy) > 1e-4 ? hh / Math.abs(uy) : Infinity;
      const k = Math.min(kx, ky);
      return { x: box.cx + ux * k, y: box.cy + uy * k };
    };
    const segHitsBox = (x1, y1, x2, y2, box, pad) => {
      const dx = x2 - x1, dy = y2 - y1;
      const p = [-dx, dx, -dy, dy];
      const q = [x1 - (box.l - pad), (box.r + pad) - x1, y1 - (box.t - pad), (box.b + pad) - y1];
      let t0 = 0, t1 = 1;
      for (let i = 0; i < 4; i++) {
        if (Math.abs(p[i]) < 1e-6) {
          if (q[i] < 0) return false;
          continue;
        }
        const r = q[i] / p[i];
        if (p[i] < 0) {
          if (r > t1) return false;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return false;
          if (r < t1) t1 = r;
        }
      }
      return t0 <= t1;
    };
    const curveFor = (seatA, seatB) => {
      const bodyA = anchorBoxes.get(String(seatA)), bodyB = anchorBoxes.get(String(seatB));
      const a = seatBoxes.get(String(seatA)), b = seatBoxes.get(String(seatB));
      if (!a || !b || !bodyA || !bodyB) return null;
      const start = boundaryPoint(bodyA, bodyB.cx, bodyB.cy, 3);
      const end = boundaryPoint(bodyB, bodyA.cx, bodyA.cy, 3);
      let blocked = centerBox ? segHitsBox(start.x, start.y, end.x, end.y, centerBox, 5) : false;
      if (!blocked) {
        for (const [key, box] of seatBoxes) {
          if (key === String(seatA) || key === String(seatB)) continue;
          if (segHitsBox(start.x, start.y, end.x, end.y, box, 3)) { blocked = true; break; }
        }
      }
      if (!blocked) return { start, end, control: null };
      // Across the table: bend the arrow clockwise around the center.
      const mx = (a.cx + b.cx) / 2, my = (a.cy + b.cy) / 2;
      const dx = b.cx - a.cx, dy = b.cy - a.cy;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dy / dist, ny = -dx / dist;
      let bow = dist * 0.30;
      if (centerBox) {
        const rx = centerBox.cx - mx, ry = centerBox.cy - my;
        const halfExtent = (centerBox.w / 2) * Math.abs(nx) + (centerBox.h / 2) * Math.abs(ny);
        bow = Math.max(bow, (rx * nx + ry * ny + halfExtent + 8) * 2);
      }
      const tx = nx > 0.001 ? (w - 4 - mx) / nx : nx < -0.001 ? (4 - mx) / nx : Infinity;
      const ty = ny > 0.001 ? (h - 4 - my) / ny : ny < -0.001 ? (4 - my) / ny : Infinity;
      const maxOff = Math.min(tx, ty);
      if (Number.isFinite(maxOff) && maxOff > 0) bow = Math.min(bow, maxOff * 2);
      const control = { x: mx + nx * bow, y: my + ny * bow };
      return { start: boundaryPoint(a, control.x, control.y, 3), control, end: boundaryPoint(b, control.x, control.y, 3) };
    };
    const pathFor = (c) => c.control
      ? `M${fmt(c.start.x)} ${fmt(c.start.y)} Q${fmt(c.control.x)} ${fmt(c.control.y)} ${fmt(c.end.x)} ${fmt(c.end.y)}`
      : `M${fmt(c.start.x)} ${fmt(c.start.y)} L${fmt(c.end.x)} ${fmt(c.end.y)}`;
    const headFor = (c) => {
      const dx = c.end.x - (c.control ? c.control.x : c.start.x);
      const dy = c.end.y - (c.control ? c.control.y : c.start.y);
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const nx = -uy, ny = ux;
      const size = compact ? 6.8 : 7.8;
      const half = size * 0.46;
      const tipX = c.end.x + ux * 1.2, tipY = c.end.y + uy * 1.2;
      const baseX = c.end.x - ux * (size - 1.2), baseY = c.end.y - uy * (size - 1.2);
      return `M${fmt(tipX)} ${fmt(tipY)} L${fmt(baseX + nx * half)} ${fmt(baseY + ny * half)} L${fmt(baseX - nx * half)} ${fmt(baseY - ny * half)} Z`;
    };
    const edges = [];
    for (let i = 0; i < tablePlayers.length; i++) {
      const from = tablePlayers[i].seat, to = tablePlayers[(i + 1) % tablePlayers.length].seat;
      const curve = curveFor(from, to);
      if (curve) edges.push({ from, to, ...curve });
    }
    const lastSeat = lastActorSeatFor(game);
    const actingSeat = game.actingSeat;
    let activeIdx = -1;
    let activeExtra = null;
    let activeHasLast = false;
    if (lastSeat != null && actingSeat != null && lastSeat !== actingSeat) {
      activeIdx = edges.findIndex((e) => e.from === lastSeat && e.to === actingSeat);
      if (activeIdx >= 0) {
        activeHasLast = true;
      } else {
        const c = curveFor(lastSeat, actingSeat);
        if (c) activeExtra = { ...c, from: lastSeat, to: actingSeat };
      }
    }
    if (activeIdx < 0 && !activeExtra && actingSeat != null) {
      activeIdx = edges.findIndex((e) => e.to === actingSeat);
    }
    let html = "";
    edges.forEach((edge, i) => {
      if (i === activeIdx) return;
      html += `<path class="pk-flow-base" d="${pathFor(edge)}"/><path class="pk-flow-head" d="${headFor(edge)}"/>`;
    });
    const drawActive = (edge, markStart) => {
      html += `<path class="pk-flow-active" pathLength="100" d="${pathFor(edge)}"/><path class="pk-flow-active-head" d="${headFor(edge)}"/>`;
      if (markStart) {
        html += `<circle class="pk-flow-last-dot" cx="${fmt(edge.start.x)}" cy="${fmt(edge.start.y)}" r="${compact ? 2.8 : 3.2}"/>`;
      }
    };
    if (activeIdx >= 0) drawActive(edges[activeIdx], activeHasLast);
    if (activeExtra) drawActive(activeExtra, true);
    svg.innerHTML = html;
  }

  function renderChipCollect(prevBets, nextBets, game) {
    if (!prevBets || !prevBets.length) return "";
    const bySeat = new Map((nextBets || []).map((b) => [b.seat, b]));
    const tx = ui.stageLayout ? ui.stageLayout.targetPctX.toFixed(4) : "50";
    const ty = ui.stageLayout ? ui.stageLayout.targetPctY.toFixed(4) : "47.5";
    let html = "", index = 0;
    for (const pb of prevBets) {
      if (pb.hand !== game.handNumber) continue;
      const cur = bySeat.get(pb.seat);
      if (cur && cur.street === pb.street && cur.amount >= pb.amount) continue;
      const pile = chipPileHTML(pb.amount, { className: "pk-chip-pile--moving" });
      if (!pile) continue;
      html += `<div class="pk-chip-fly" style="--from-x:${pb.bx}%;--from-y:${pb.by}%;--to-x:${tx}%;--to-y:${ty}%;--collect-delay:${index * 45}ms" aria-hidden="true">${pile}</div>`;
      index++;
    }
    return html;
  }

  // ---------- responsive table layout ----------
  function rectInStage(el, ox, oy) {
    const r = el.getBoundingClientRect();
    return { l: r.left - ox, t: r.top - oy, r: r.right - ox, b: r.bottom - oy, w: r.width, h: r.height, cx: (r.left + r.right) / 2 - ox, cy: (r.top + r.bottom) / 2 - oy };
  }
  function unionBoxes(boxes) {
    if (!boxes.length) return null;
    const l = Math.min(...boxes.map((b) => b.l));
    const t = Math.min(...boxes.map((b) => b.t));
    const r = Math.max(...boxes.map((b) => b.r));
    const b = Math.max(...boxes.map((b) => b.b));
    return { l, t, r, b, w: r - l, h: b - t, cx: (l + r) / 2, cy: (t + b) / 2 };
  }
  function boxForPoint(x, y, w, h) {
    return { l: x - w / 2, t: y - h / 2, r: x + w / 2, b: y + h / 2, w, h, cx: x, cy: y };
  }
  function boxesOverlap(a, b, pad) {
    const p = pad || 0;
    return a.l < b.r + p && a.r > b.l - p && a.t < b.b + p && a.b > b.t - p;
  }
  function isShown(el) {
    if (!el) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.02 && r.width > 0.5 && r.height > 0.5;
  }
  function seatVisualBox(seat, ox, oy) {
    const boxes = [];
    for (const sel of [".pk-seat-cards", ".pk-seat-body", ".pk-action-badge", ".pk-speech"]) {
      const el = seat.querySelector(sel);
      if (isShown(el)) boxes.push(rectInStage(el, ox, oy));
    }
    return unionBoxes(boxes) || rectInStage(seat, ox, oy);
  }
  function tableLayoutMode(w, h) {
    if (w / h >= 1.18) return h < 390 ? "landscape" : "regular";
    return w < 370 || h < 520 ? "portrait" : "regular";
  }
  function compactRoles(n, mode) {
    if (mode === "portrait") {
      if (n <= 3) return { top: n, side: 0 };
      return { top: n === 4 ? 2 : 3, side: 2 };
    }
    if (n === 1) return { top: 1, side: 0 };
    if (n === 2) return { top: 0, side: 2 };
    if (n === 3) return { top: 1, side: 2 };
    if (n === 4) return { top: 2, side: 2 };
    return { top: 3, side: 2 };
  }
  function topRowCenters(count, w, seatW) {
    if (count <= 0) return [];
    if (count === 1) return [w / 2];
    if (count === 2) return [w * 0.30, w * 0.70];
    const x0 = Math.max(seatW / 2 + 2, w * 0.16);
    return [x0, w / 2, w - x0];
  }
  function pctOf(v, total) { return (v / total) * 100; }
  function setBetDom(bet, x, y, c, w, h) {
    const bx = pctOf(x, w), by = pctOf(y, h);
    bet.style.left = bx.toFixed(4) + "%";
    bet.style.top = by.toFixed(4) + "%";
    bet.style.setProperty("--from-x", pctOf(c.x, w).toFixed(4) + "%");
    bet.style.setProperty("--from-y", pctOf(c.y, h).toFixed(4) + "%");
    bet.style.setProperty("--to-x", bx.toFixed(4) + "%");
    bet.style.setProperty("--to-y", by.toFixed(4) + "%");
    bet.style.margin = "0";
    return { bx, by };
  }
  function placeRegularBets(stage, centers, ox, oy, w, h) {
    const seatBoxes = [...stage.querySelectorAll(".pk-seat")].map((seat) => ({ key: String(seat.dataset.seat), box: seatVisualBox(seat, ox, oy) }));
    const centerEl = stage.querySelector(".pk-center");
    const centerBoxes = [];
    if (centerEl) {
      for (const sel of [".pk-pot-pill", ".pk-side-pots", ".pk-community", ".pk-street-tag"]) {
        const el = centerEl.querySelector(sel);
        if (isShown(el)) centerBoxes.push(rectInStage(el, ox, oy));
      }
      if (!centerBoxes.length) centerBoxes.push(rectInStage(centerEl, ox, oy));
    }
    const centerUnion = unionBoxes(centerBoxes) || { cx: w / 2, cy: h * 0.475 };
    const placed = [];
    const betPos = new Map();
    for (const bet of stage.querySelectorAll(".pk-bet")) {
      const key = String(bet.dataset.seat);
      const c = centers.get(key);
      if (!c) continue;
      const bw = bet.offsetWidth || 40, bh = bet.offsetHeight || 20;
      const ownBox = seatBoxes.find((s) => s.key === key)?.box || null;
      const current = rectInStage(bet, ox, oy);
      const dx0 = centerUnion.cx - c.x, dy0 = centerUnion.cy - c.y;
      const len = Math.hypot(dx0, dy0) || 1;
      const baseAngle = Math.atan2(dy0 / len, dx0 / len);
      let chosen = null;
      for (const off of [0, 0.26, -0.26, 0.52, -0.52, 0.78, -0.78, 1.05, -1.05]) {
        const ux = Math.cos(baseAngle + off), uy = Math.sin(baseAngle + off);
        let tStart = 0;
        if (ownBox) {
          const exL = ownBox.l - bw / 2 - 3, exR = ownBox.r + bw / 2 + 3;
          const exT = ownBox.t - bh / 2 - 3, exB = ownBox.b + bh / 2 + 3;
          const tx = ux > 0 ? (exR - c.x) / ux : ux < 0 ? (exL - c.x) / ux : Infinity;
          const ty = uy > 0 ? (exB - c.y) / uy : uy < 0 ? (exT - c.y) / uy : Infinity;
          tStart = Math.max(0, Math.min(tx, ty));
        }
        for (let t = tStart; t <= tStart + 90; t += 3) {
          const x = c.x + ux * t, y = c.y + uy * t;
          const box = boxForPoint(x, y, bw, bh);
          if (box.l < 3 || box.r > w - 3 || box.t < 3 || box.b > h - 3) break;
          if (ownBox && boxesOverlap(box, ownBox, 3)) continue;
          if (seatBoxes.some((sb) => boxesOverlap(box, sb.box, 3))) continue;
          if (centerBoxes.some((cb) => boxesOverlap(box, cb, 3))) continue;
          if (placed.some((pb) => boxesOverlap(box, pb, 3))) continue;
          chosen = { x, y };
          break;
        }
        if (chosen) break;
      }
      if (!chosen) chosen = { x: current.cx, y: current.cy };
      betPos.set(key, setBetDom(bet, chosen.x, chosen.y, c, w, h));
      placed.push(boxForPoint(chosen.x, chosen.y, bw, bh));
    }
    return betPos;
  }
  function placeDealerChip(stage, centers, ox, oy, w, h, forceNearPot) {
    const dealer = stage.querySelector(".pk-dealer-chip");
    if (!dealer) return;
    const dw = dealer.offsetWidth || 15, dh = dealer.offsetHeight || 15;
    const obstacles = [];
    for (const seat of stage.querySelectorAll(".pk-seat")) obstacles.push(seatVisualBox(seat, ox, oy));
    for (const el of stage.querySelectorAll(".pk-center > *")) if (isShown(el)) obstacles.push(rectInStage(el, ox, oy));
    for (const el of stage.querySelectorAll(".pk-bet")) {
      if (getComputedStyle(el).display === "none") continue;
      obstacles.push(rectInStage(el, ox, oy));
      const left = parseFloat(el.style.left), top = parseFloat(el.style.top);
      if (Number.isFinite(left) && Number.isFinite(top) && el.offsetWidth && el.offsetHeight) {
        obstacles.push(boxForPoint((left / 100) * w, (top / 100) * h, el.offsetWidth, el.offsetHeight));
      }
    }
    const placeAt = (x, y) => {
      const box = boxForPoint(x, y, dw, dh);
      if (box.l < 1 || box.r > w - 1 || box.t < 1 || box.b > h - 1) return false;
      if (obstacles.some((o) => boxesOverlap(box, o, 1))) return false;
      dealer.style.left = pctOf(x, w).toFixed(4) + "%";
      dealer.style.top = pctOf(y, h).toFixed(4) + "%";
      dealer.style.margin = "0";
      return true;
    };
    const current = rectInStage(dealer, ox, oy);
    const curBox = boxForPoint(current.cx, current.cy, dw, dh);
    const hits = obstacles.some((o) => boxesOverlap(curBox, o, 1));
    const out = curBox.l < 1 || curBox.r > w - 1 || curBox.t < 1 || curBox.b > h - 1;
    if (!forceNearPot && !hits && !out) return;
    const pot = stage.querySelector(".pk-pot-pill");
    const potBox = pot && isShown(pot) ? rectInStage(pot, ox, oy) : null;
    if (potBox) {
      const baseTop = potBox.cy - potBox.h / 2 - dh / 2 - 2;
      if (placeAt(potBox.r + 4 + dw / 2, potBox.cy)) return;
      if (placeAt(potBox.l - 4 - dw / 2, potBox.cy)) return;
      if (placeAt(potBox.r + 4 + dw / 2, baseTop)) return;
      if (placeAt(potBox.l - 4 - dw / 2, baseTop)) return;
      const rx0 = potBox.w / 2 + 4 + dw / 2;
      const ry0 = potBox.h / 2 + 4 + dh / 2;
      for (let ring = 0; ring < 14; ring++) {
        const rx = rx0 + ring * 9, ry = ry0 + ring * 9;
        for (let i = 0; i < 12; i++) {
          const a = (i * Math.PI) / 6;
          if (placeAt(potBox.cx + Math.cos(a) * rx, potBox.cy + Math.sin(a) * ry)) return;
        }
      }
    }
    let best = null, bestDist = Infinity;
    const refX = potBox ? potBox.cx : w / 2, refY = potBox ? potBox.cy : h / 2;
    for (let y = dh / 2 + 2; y <= h - dh / 2 - 2; y += 6) {
      for (let x = dw / 2 + 2; x <= w - dw / 2 - 2; x += 6) {
        const box = boxForPoint(x, y, dw, dh);
        if (obstacles.some((o) => boxesOverlap(box, o, 1))) continue;
        const dist = Math.hypot(x - refX, y - refY);
        if (dist < bestDist) { bestDist = dist; best = { x, y }; }
      }
    }
    if (best && placeAt(best.x, best.y)) return;
    if (potBox) {
      let x = potBox.r + 4 + dw / 2;
      if (x + dw / 2 > w - 2) x = potBox.l - 4 - dw / 2;
      x = Math.max(dw / 2 + 2, Math.min(w - dw / 2 - 2, x));
      const y = Math.max(dh / 2 + 2, Math.min(h - dh / 2 - 2, potBox.cy));
      dealer.style.left = pctOf(x, w).toFixed(4) + "%";
      dealer.style.top = pctOf(y, h).toFixed(4) + "%";
      dealer.style.margin = "0";
    }
  }
  function syncRenderedBets(betPos) {
    if (!betPos || !ui.renderedBets) return;
    for (const rec of ui.renderedBets) {
      const pos = betPos.get(String(rec.seat));
      if (pos) { rec.bx = pos.bx; rec.by = pos.by; }
    }
  }
  function layoutTableStage(game) {
    const stage = VIEW.querySelector(".pk-table-stage");
    if (!stage) { ui.stageLayout = null; return; }
    const w = stage.clientWidth, h = stage.clientHeight;
    const sr = stage.getBoundingClientRect();
    if (w < 60 || h < 60) { ui.stageLayout = null; return; }
    const ox = sr.left + stage.clientLeft, oy = sr.top + stage.clientTop;
    const mode = tableLayoutMode(w, h);
    const compact = mode !== "regular";
    const narrow = mode === "landscape" && w < 360;
    stage.classList.toggle("pk-table-stage--compact", compact);
    stage.classList.toggle("pk-table-stage--portrait", mode === "portrait");
    stage.classList.toggle("pk-table-stage--landscape", mode === "landscape");
    stage.classList.toggle("pk-table-stage--narrow", narrow);
    const seats = [...stage.querySelectorAll(".pk-seat")];
    const human = seats.find((s) => s.classList.contains("pk-seat--human")) || seats[0] || null;
    const opps = seats.filter((s) => s !== human);
    const center = stage.querySelector(".pk-center");
    const pot = center ? center.querySelector(".pk-pot-pill") : null;
    const centers = new Map();
    const put = (seat, x, y, role) => {
      if (!seat) return;
      seat.style.left = pctOf(x, w).toFixed(4) + "%";
      seat.style.top = pctOf(y, h).toFixed(4) + "%";
      if (seat.dataset.seat != null) centers.set(String(seat.dataset.seat), { x, y, role, seat });
    };
    if (!compact) {
      const positions = seatPositionsFor(opps.length);
      seats.forEach((seat, idx) => {
        const pos = positions[idx] || [50, 50];
        put(seat, (pos[0] / 100) * w, (pos[1] / 100) * h, idx === 0 ? "human" : "regular");
      });
      if (center) { center.style.left = ""; center.style.top = ""; }
      const centerBoxes = [];
      if (center) {
        for (const sel of [".pk-pot-pill", ".pk-side-pots", ".pk-community", ".pk-street-tag"]) {
          const el = center.querySelector(sel);
          if (isShown(el)) centerBoxes.push(rectInStage(el, ox, oy));
        }
      }
      const centerUnion = unionBoxes(centerBoxes);
      if (centerUnion) {
        for (const seat of seats) {
          const c = centers.get(String(seat.dataset.seat));
          if (!c) continue;
          let box = seatVisualBox(seat, ox, oy);
          if (!boxesOverlap(box, centerUnion, 2)) continue;
          const dir = c.y <= centerUnion.cy ? -1 : 1;
          const otherBoxes = seats.filter((s) => s !== seat).map((s) => seatVisualBox(s, ox, oy));
          for (let step = 2; step <= Math.max(24, h * 0.25); step += 2) {
            const ny = c.y + dir * step;
            const dy = ny - c.y;
            const nb = { l: box.l, t: box.t + dy, r: box.r, b: box.b + dy, w: box.w, h: box.h, cx: box.cx, cy: box.cy + dy };
            if (nb.t < 2 || nb.b > h - 2) break;
            if (boxesOverlap(nb, centerUnion, 2)) continue;
            if (otherBoxes.some((o) => boxesOverlap(nb, o, 2))) continue;
            seat.style.top = pctOf(ny, h).toFixed(4) + "%";
            c.y = ny;
            break;
          }
        }
      }
      const dealer = stage.querySelector(".pk-dealer-chip");
      if (dealer) {
        const dc = dealer.dataset.seat != null ? centers.get(String(dealer.dataset.seat)) : null;
        if (dc) {
          const [dx, dy] = dealerPos(pctOf(dc.x, w), pctOf(dc.y, h));
          dealer.style.left = dx.toFixed(2) + "%";
          dealer.style.top = dy.toFixed(2) + "%";
        } else if (dealer.dataset.posX != null) {
          dealer.style.left = dealer.dataset.posX + "%";
          dealer.style.top = dealer.dataset.posY + "%";
        }
        dealer.style.margin = "";
      }
      const betPos = placeRegularBets(stage, centers, ox, oy, w, h);
      syncRenderedBets(betPos);
      placeDealerChip(stage, centers, ox, oy, w, h, false);
    } else {
      const seatW = Math.max(88, ...opps.map((s) => s.offsetWidth || 0));
      const seatH = Math.max(60, ...opps.map((s) => s.offsetHeight || 0));
      const humanW = human ? human.offsetWidth : 98;
      const humanH = human ? human.offsetHeight : 80;
      const centerH = center ? center.offsetHeight : 0;
      const betEls = [...stage.querySelectorAll(".pk-bet")];
      const betH = Math.max(narrow ? 17 : 18, ...betEls.map((el) => el.offsetHeight || 0));
      const gap = 2;
      const betBand = gap + betH + gap;
      const topEdge = narrow ? 6 : 7;
      const humanEdge = narrow ? 2 : 3;
      const badgeGap = narrow ? 6 : 7;
      const badgeOverhang = narrow ? 5 : 6;
      const topBottom = topEdge + seatH;
      const humanTop = h - humanEdge - humanH;
      const topCy = topEdge + seatH / 2;
      const humanCy = humanTop + humanH / 2;
      const roles = compactRoles(opps.length, mode);
      let topSeats, sideSeats;
      if (roles.side === 2 && opps.length >= roles.top + 2) {
        sideSeats = [opps[0], opps[1 + roles.top]];
        topSeats = opps.slice(1, 1 + roles.top);
      } else {
        topSeats = opps.slice(0, roles.top);
        sideSeats = [];
      }
      const sideH = sideSeats.length ? Math.max(...sideSeats.map((s) => s.offsetHeight || seatH)) : seatH;
      const topXs = topRowCenters(roles.top, w, seatW);
      const sideX = Math.max(seatW / 2 + 2, w * 0.13);
      const sideXs = [sideX, w - sideX];
      let centerTop, centerBottom, sideTop;
      if (mode === "portrait") {
        const minTop = topBottom + betBand;
        let maxTop = humanTop - badgeGap - betH - gap - centerH;
        if (sideSeats.length) maxTop = Math.min(maxTop, h - 2 - sideH - betBand - badgeOverhang - centerH);
        centerTop = minTop + Math.max(0, maxTop - minTop) * 0.45;
        centerBottom = centerTop + centerH;
        sideTop = centerBottom + betBand + badgeOverhang;
      } else {
        const minTop = roles.top ? topBottom + betBand : 5;
        const maxTop = humanTop - badgeGap - betH - gap - centerH;
        centerTop = minTop + Math.max(0, maxTop - minTop) * 0.45;
        if (maxTop > 4 && centerTop > maxTop) centerTop = maxTop;
        centerBottom = centerTop + centerH;
        sideTop = centerTop + Math.max((centerH - sideH) / 2, sideSeats.length ? badgeOverhang - gap : 0);
        if (sideSeats.length) sideTop = Math.min(sideTop, h - 2 - sideH);
      }
      topSeats.forEach((seat, i) => put(seat, topXs[i], topEdge + (seat.offsetHeight || seatH) / 2, "top"));
      sideSeats.forEach((seat, i) => put(seat, sideXs[i], sideTop + (seat.offsetHeight || sideH) / 2, "side"));
      if (human) put(human, w / 2, humanCy, "human");
      if (center) {
        center.style.left = "50%";
        center.style.top = (centerTop + centerH / 2).toFixed(2) + "px";
      }
      const betPos = new Map();
      for (const bet of betEls) {
        const key = String(bet.dataset.seat);
        const c = centers.get(key);
        if (!c) continue;
        let x = c.x, y = c.y;
        if (c.role === "top") {
          y = topBottom + gap + betH / 2;
        } else if (c.role === "side") {
          if (mode === "portrait") {
            y = centerBottom + gap + betH / 2;
          } else {
            const sh = c.seat.offsetHeight || sideH;
            y = sideTop + sh + gap + betH / 2;
            if (y + betH / 2 > h - 2) y = Math.max(topEdge + betH / 2, sideTop - gap - betH / 2);
          }
        } else if (c.role === "human") {
          y = humanTop - badgeGap - betH / 2;
        }
        betPos.set(key, setBetDom(bet, x, y, c, w, h));
      }
      syncRenderedBets(betPos);
      placeDealerChip(stage, centers, ox, oy, w, h, true);
    }
    const potBox = pot && isShown(pot) ? rectInStage(pot, ox, oy) : null;
    const target = potBox ? { x: potBox.cx, y: potBox.cy } : { x: w / 2, y: h * 0.475 };
    ui.stageLayout = {
      w, h,
      targetX: target.x, targetY: target.y,
      targetPctX: pctOf(target.x, w), targetPctY: pctOf(target.y, h),
      centers,
    };
    for (const el of stage.querySelectorAll(".pk-payout")) {
      const c = centers.get(String(el.dataset.seat));
      if (!c) continue;
      el.style.setProperty("--from-x", ui.stageLayout.targetPctX.toFixed(4) + "%");
      el.style.setProperty("--from-y", ui.stageLayout.targetPctY.toFixed(4) + "%");
      el.style.setProperty("--to-x", pctOf(c.x, w).toFixed(4) + "%");
      el.style.setProperty("--to-y", pctOf(c.y, h).toFixed(4) + "%");
    }
  }

  function actionBadgeLabelForButton(game, legal, amount) {
    if (legal.raiseIsAllInOnly || amount >= legal.maxRaiseTo) return `All-in ${fmt(amount)}`;
    if (game.currentBet === 0) return `Bet ${fmt(amount)}`;
    return `Raise to ${fmt(amount)}`;
  }
  function roundChip(amount, unit) {
    const u = Math.max(1, unit || 1);
    return Math.max(u, Math.round(amount / u) * u);
  }
  function defaultRaiseAmount(game, legal) {
    if (!legal.canRaise) return 0;
    const pot = E.totalContributions(game);
    const bb = game.blinds.bb;
    let desired;
    if (game.street === "preflop") {
      if (game.raisesThisStreet === 0) desired = bb * (2.5 + (game.limpCountThisStreet || 0) * 0.5);
      else desired = game.currentBet * 3 + Math.max(0, pot - game.currentBet - game.players[0].bet) * 0.25;
    } else if (game.currentBet === 0) {
      desired = pot * 0.6;
    } else {
      desired = game.currentBet + (pot + legal.toCall) * 0.65;
    }
    desired = roundChip(desired, game.blinds.sb);
    if (desired >= legal.maxRaiseTo * 0.82) desired = legal.maxRaiseTo;
    return Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, desired));
  }
  function raisePresets(game, legal) {
    if (!legal.canRaise) return [];
    const max = legal.maxRaiseTo;
    const min = legal.minRaiseTo;
    const pot = E.totalContributions(game);
    const bb = game.blinds.bb;
    if (legal.raiseIsAllInOnly || max <= min) return [{ label: "All-in", amount: max, allin: true }];
    let items = [];
    if (game.street === "preflop" && game.raisesThisStreet === 0) {
      items.push({ label: "Min", amount: min });
      items.push({ label: "2.5× BB", amount: roundChip(bb * 2.5, game.blinds.sb) });
      items.push({ label: "3× BB", amount: roundChip(bb * 3, game.blinds.sb) });
    } else if (game.currentBet === 0) {
      items.push({ label: "⅓ Pot", amount: roundChip(pot / 3, game.blinds.sb) });
      items.push({ label: "½ Pot", amount: roundChip(pot / 2, game.blinds.sb) });
      items.push({ label: "Pot", amount: roundChip(pot, game.blinds.sb) });
    } else {
      items.push({ label: "Min", amount: min });
      items.push({ label: "½ Pot", amount: roundChip(game.currentBet + (pot + legal.toCall) * 0.5, game.blinds.sb) });
      items.push({ label: "Pot", amount: roundChip(game.currentBet + (pot + legal.toCall), game.blinds.sb) });
    }
    const seen = new Set();
    const out = [];
    for (const it of items) {
      const a = Math.max(min, Math.min(max, it.amount));
      if (!seen.has(a) && a < max) { seen.add(a); out.push({ label: it.label, amount: a }); }
    }
    out.push({ label: "All-in", amount: max, allin: true });
    return out.slice(-4);
  }
  function currentRaiseValue(legal) {
    const num = document.getElementById("pk-raise-num");
    let v = num ? Number(num.value) : NaN;
    if (!Number.isFinite(v)) v = legal.minRaiseTo;
    return Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.floor(v)));
  }

  let coachCache = { key: null, val: null };
  function getCoach(game) {
    const me = game.players[0];
    const legal = E.getLegalActions(game, 0);
    const key = [game.handNumber, game.street, game.community.join(","), me.holeCards.join(","), E.livePlayers(game).length, legal.toCall, me.bet, game.currentBet].join("|");
    if (coachCache.key === key) return coachCache.val;
    let val = null;
    if (me.inHand && !me.folded && me.holeCards.length === 2) {
      const nOpp = Math.max(1, E.livePlayers(game).length - 1);
      const board = game.community;
      const eq = E.estimateEquity(me.holeCards, board, nOpp, board.length >= 4 ? 260 : 180);
      let handName;
      if (board.length >= 3) handName = E.evaluateHand(me.holeCards.concat(board)).name;
      else {
        const r1 = E.cardRank(me.holeCards[0]), r2 = E.cardRank(me.holeCards[1]);
        if (r1 === r2) handName = `Pocket ${E.RANK_PLURALS[r1]}`;
        else {
          const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
          const suited = E.cardSuit(me.holeCards[0]) === E.cardSuit(me.holeCards[1]);
          handName = `${E.RANK_GLYPHS[hi]}${E.RANK_GLYPHS[lo]} ${suited ? "suited" : "offsuit"}`;
        }
      }
      const pot = E.totalContributions(game);
      const potOdds = legal.toCall > 0 ? legal.toCall / (pot + legal.toCall) : null;
      val = { eq, handName, potOdds, nOpp };
    }
    coachCache = { key, val };
    return val;
  }
  function coachHTML(game) {
    if (!game.config.coach) return `<span class="pk-coach pk-coach--off">Coach hints are off. Trust your read.</span>`;
    const c = getCoach(game);
    if (!c) return "";
    const parts = [`<span>Hand: <b>${esc(c.handName)}</b></span>`];
    parts.push(`<span class="pk-coach-sep">·</span><span>Equity vs ${c.nOpp}: <b>${pct(c.eq)}</b></span>`);
    if (c.potOdds != null) parts.push(`<span class="pk-coach-sep">·</span><span>Pot odds: <b>${pct(c.potOdds)}</b></span>`);
    return `<div class="pk-coach" title="Rough win estimate against random hands.">${parts.join("")}</div>`;
  }

  function renderHumanActionPanel(game) {
    const legal = E.getLegalActions(game, 0);
    const val = legal.canRaise ? defaultRaiseAmount(game, legal) : 0;
    const presets = raisePresets(game, legal);
    const isBet = game.currentBet === 0;
    const amountWord = isBet ? "Bet" : "Raise to";
    let buttons = "";
    if (legal.toCall > 0) {
      buttons += `<button type="button" class="pk-act-btn pk-act-btn--fold" data-action="human-action" data-type="fold"><span>Fold</span><small>F</small></button>`;
      const callLabel = legal.callAmount >= game.players[0].stack ? `Call all-in ${fmt(legal.callAmount)}` : `Call ${fmt(legal.callAmount)}`;
      buttons += `<button type="button" class="pk-act-btn pk-act-btn--call" data-action="human-action" data-type="call"><span>${callLabel}</span><small>C</small></button>`;
    } else {
      buttons += `<button type="button" class="pk-act-btn pk-act-btn--call" data-action="human-action" data-type="check"><span>Check</span><small>C</small></button>`;
    }
    if (legal.canRaise) {
      const label = actionBadgeLabelForButton(game, legal, val);
      buttons += `<button type="button" class="pk-act-btn pk-act-btn--raise" id="pk-raise-btn" data-action="human-action" data-type="raise"><span id="pk-raise-btn-label">${esc(label)}</span><small>R</small></button>`;
    }
    const twoCols = (legal.toCall > 0 && !legal.canRaise) || (legal.toCall === 0 && !legal.canRaise);
    let raiseBar = "";
    if (legal.canRaise) {
      raiseBar = `<div class="pk-raise-bar">
        <label class="pk-raise-amount" for="pk-raise-num"><span>${amountWord}</span>$<input id="pk-raise-num" type="number" inputmode="numeric" min="${legal.minRaiseTo}" max="${legal.maxRaiseTo}" step="1" value="${val}" aria-label="${amountWord} amount in dollars" /></label>
        <input id="pk-raise-slider" class="pk-range" type="range" min="${legal.minRaiseTo}" max="${legal.maxRaiseTo}" step="1" value="${val}" aria-label="${amountWord} slider" />
        <div class="pk-quick-row">${presets.map((p) => `<button type="button" class="pk-quick-btn${p.allin ? " pk-quick-btn--allin" : ""}" data-action="raise-preset" data-amount="${p.amount}">${esc(p.label)}</button>`).join("")}</div>
      </div>`;
    }
    return `<div class="pk-action-panel" data-turn="human">
      <div class="pk-turn-top"><span class="pk-turn-flag">● Your turn</span>${coachHTML(game)}</div>
      ${raiseBar}
      <div class="pk-action-buttons${twoCols ? " pk-action-buttons--two" : ""}">${buttons}</div>
      <div class="pk-action-foot"><span class="pk-keys"><kbd>F</kbd> fold <kbd>C</kbd> check/call <kbd>R</kbd> raise <kbd>A</kbd> all-in</span><span>${legal.canRaise ? `Range ${fmt(legal.minRaiseTo)} – ${fmt(legal.maxRaiseTo)}` : "No raise available"}</span></div>
    </div>`;
  }
  function renderAIPanel(game) {
    const actor = game.actingSeat != null ? game.players[game.actingSeat] : null;
    if (!actor) return `<div class="pk-action-panel"><div class="pk-waiting"><div class="pk-waiting-copy"><strong>Dealing…</strong><span>The table is getting ready.</span></div></div></div>`;
    const P = profileOf(actor);
    const q = actor.speech && game.config.tableTalk ? `<span>“${esc(actor.speech.text)}”</span>` : `<span>Reading the table…</span>`;
    return `<div class="pk-action-panel" data-turn="ai">
      <div class="pk-waiting">
        <div class="pk-waiting-avatar" style="--seat-color:${P.color}" aria-hidden="true">${esc(actor.emoji)}</div>
        <div class="pk-waiting-copy"><strong>${esc(actor.name)} is thinking<span class="pk-dots" aria-hidden="true"><i></i><i></i><i></i></span></strong>${q}</div>
        <div class="pk-waiting-bar" aria-hidden="true"></div>
      </div>
    </div>`;
  }
  function renderRunoutPanel(game) {
    const need = Math.max(0, 5 - game.community.length);
    return `<div class="pk-action-panel" data-turn="runout">
      <div class="pk-waiting">
        <div class="pk-waiting-avatar" style="--seat-color:#e8bc63" aria-hidden="true">♠</div>
        <div class="pk-waiting-copy"><strong>Running out the board<span class="pk-dots" aria-hidden="true"><i></i><i></i><i></i></span></strong><span>${need ? `${need} community card${need === 1 ? "" : "s"} to come — no more betting.` : "Time to see who wins."}</span></div>
        <div class="pk-waiting-bar" aria-hidden="true"></div>
      </div>
    </div>`;
  }
  function renderResultPanel(game) {
    const r = game.handResult;
    const humanAward = (r.awards && r.awards[0]) || 0;
    const humanWon = humanAward > 0;
    const winnerNames = (r.winners || []).map((s) => game.players[s].name);
    const humanSplit = !!(r.pots && r.pots.some((pot) => pot.winners.length > 1 && pot.winners.includes(0)));
    const anySplit = !!(r.pots && r.pots.some((pot) => pot.winners.length > 1));
    let title;
    if (humanWon && !humanSplit) title = `You win ${fmt(humanAward)}!`;
    else if (humanWon && humanSplit) title = `Split pot — you take ${fmt(humanAward)}`;
    else if (r.winners.length === 1) title = `${game.players[r.winners[0]].name} wins ${fmt(r.totalPot)}`;
    else if (anySplit) title = `Split pot — ${winnerNames.join(" & ")}`;
    else title = winnerNames.length === 2 ? `${winnerNames.join(" & ")} win the pots` : "Side pots decided";
    const kicker = `Hand #${game.handNumber} · ${r.type === "showdown" ? "Showdown" : "Everyone folded"}`;
    const lines = r.lines.map((line) => esc(line)).join(" ");
    let noteParts = [];
    if (r.rebuys && r.rebuys.length) noteParts.push(r.rebuys.map((x) => `${esc(x.name)} rebought for ${fmt(x.amount)}`).join(" · "));
    if (game.over) {
      if (game.over.reason === "champion" && game.over.humanWon) noteParts.push("You are the last player standing!");
      else if (game.over.reason === "champion" && game.over.winnerSeat != null) noteParts.push(`${esc(game.players[game.over.winnerSeat].name)} is the last player standing.`);
      else if (game.over.reason === "eliminated") noteParts.push(`You finished ${esc(E.ordinal(game.over.finishPlace || 0))} of ${game.over.totalPlayers}.`);
    }
    if (r.type === "showdown" && r.pots && r.pots.length > 1) noteParts.push("Side pots were paid out by eligibility.");
    const primaryLabel = game.over ? "Final results →" : "Next hand →";
    return `<div class="pk-action-panel">
      <div class="pk-result ${humanWon ? "pk-result--win" : "pk-result--loss"}">
        <div class="pk-result-main">
          <div class="pk-result-kicker">${esc(kicker)}</div>
          <div class="pk-result-title">${esc(title)}</div>
          <div class="pk-result-lines">${lines}</div>
          ${noteParts.length ? `<div class="pk-result-note">${noteParts.join(" · ")}</div>` : ""}
        </div>
        <div class="pk-result-actions">
          <button type="button" class="pk-btn pk-btn--gold pk-btn--lg" data-action="next-hand">${primaryLabel}</button>
        </div>
      </div>
    </div>`;
  }
  function renderActionPanelHTML(game) {
    if (game.phase === "settled") return renderResultPanel(game);
    if (game.phase === "runout") return renderRunoutPanel(game);
    if (game.phase === "hand" && game.actingSeat === 0) return renderHumanActionPanel(game);
    return renderAIPanel(game);
  }

  function renderHudHTML(game) {
    const cfg = game.config;
    const activeCount = E.activePlayers(game).length;
    const modeLabel = game.mode === "cash" ? "Cash game" : `Tournament · Lv ${game.level}`;
    const blindTxt = `${fmt(game.blinds.sb)}/${fmt(game.blinds.bb)}${game.blinds.ante ? " · ante " + fmt(game.blinds.ante) : ""}`;
    const nextUp = game.mode === "tournament" && cfg.blindIncreaseEvery > 0 ? `<span class="pk-pill pk-pill--muted" title="Blinds increase every ${cfg.blindIncreaseEvery} hands">↑ in ${Math.max(0, cfg.blindIncreaseEvery - (game.handsAtLevel || 0))}</span>` : "";
    return `<div class="pk-hud">
      <span class="pk-pill pk-pill--gold">Hand #${game.handNumber}</span>
      <span class="pk-pill">Blinds ${blindTxt}</span>${nextUp}
      <span class="pk-pill pk-pill--opt">${esc(modeLabel)}</span>
      <span class="pk-pill pk-pill--opt">${esc(E.DIFFICULTIES[cfg.difficulty].name)} AI</span>
      <span class="pk-pill">${activeCount} left</span>
      <span class="pk-hud-spacer"></span>
      <span class="pk-pill pk-pill--muted pk-pill--opt">${esc(cfg.strategyVisibility === "always" ? "Styles visible" : cfg.strategyVisibility === "showdown" ? "Styles at showdown" : "Styles hidden")}</span>
    </div>`;
  }

  function deltaHTML(delta) {
    if (!delta) return `<span class="pk-delta-zero">$0</span>`;
    const cls = delta > 0 ? "pk-delta-pos" : "pk-delta-neg";
    return `<span class="${cls}">${delta > 0 ? "+" : "−"}${fmt(Math.abs(delta))}</span>`;
  }
  function renderLogHTML(game) {
    if (!game.log || !game.log.length) return `<div class="pk-log"><div class="pk-log-empty">The action log will appear here.</div></div>`;
    const seenId = ui.lastLogId || 0;
    let newIndex = 0;
    const entries = game.log.slice(-100).map((entry) => {
      const t = entry.type || "info";
      const isNew = (entry.id || 0) > seenId;
      const delay = isNew ? Math.min(newIndex++, 8) * 32 : 0;
      const newCls = isNew ? " pk-log-entry--new" : "";
      const style = isNew ? ` style="--log-delay:${delay}ms"` : "";
      if (t === "hand" || t === "street" || t === "level") {
        return `<div class="pk-log-entry pk-log-entry--${t}${newCls}"${style}>${esc(entry.text)}</div>`;
      }
      return `<div class="pk-log-entry pk-log-entry--${esc(t)}${newCls}"${style}><span class="pk-log-dot" aria-hidden="true"></span><span>${esc(entry.text)}</span></div>`;
    }).join("");
    return `<div class="pk-log">${entries}</div>`;
  }
  function styleBadgeHTML(game, p) {
    if (!p || p.isHuman) return "";
    if (!strategyVisibleFor(p, game)) return "";
    const P = profileOf(p);
    return `<span class="pk-stats-style" style="--style-color:${P.color}">${esc(P.short)}</span>`;
  }
  function renderStatsHTML(game) {
    const rows = game.players.map((p) => {
      const st = p.stats || E.freshStats();
      const cls = ["pk-stats-row"];
      if (p.isHuman) cls.push("is-human");
      if (p.eliminated) cls.push("is-eliminated");
      return `<div class="${cls.join(" ")}">
        <span class="pk-stats-player"><span class="pk-stats-avatar" aria-hidden="true">${esc(p.emoji)}</span><span class="pk-stats-name">${esc(p.name)}</span>${styleBadgeHTML(game, p)}</span>
        <span>${st.handsPlayed}</span><span>${st.handsWon}</span>${deltaHTML(p.net || 0)}
      </div>`;
    }).join("");
    const c = ui.career;
    return `<div class="pk-stats-list">
      <div class="pk-stats-head"><span>Player</span><span>Hands</span><span>Won</span><span>Net</span></div>
      ${rows}
      <div class="pk-side-section-title">Career</div>
      <div class="pk-stats-head"><span>You</span><span>Hands</span><span>Won</span><span>Best pot</span></div>
      <div class="pk-stats-row is-human"><span class="pk-stats-player"><span class="pk-stats-avatar" aria-hidden="true">♠</span><span class="pk-stats-name">Lifetime</span></span><span>${c.hands}</span><span>${c.handsWon}</span><span>${fmt(c.biggestPot)}</span></div>
      <div class="pk-side-section-title">${auth.mode === "remote" ? "Stats are saved automatically to your su_baas account." : "Stats are saved locally in this browser only."}</div>
    </div>`;
  }
  function renderHistoryHTML(game) {
    if (!game.history || !game.history.length) return `<div class="pk-log-empty">No completed hands yet. The ones you finish will be listed here.</div>`;
    const items = game.history.slice().reverse().map((h) => `<div class="pk-history-item">
      <div class="pk-history-top"><strong>Hand #${h.handNumber} · ${h.type === "showdown" ? "Showdown" : "Fold"}</strong>${deltaHTML(h.humanDelta)}</div>
      <div class="pk-history-summary">${esc(h.summary)}</div>
    </div>`).join("");
    return `<div class="pk-history-list">${items}</div>`;
  }
  function renderSideHTML(game) {
    const tab = ui.sideTab || "log";
    let body;
    if (tab === "stats") body = renderStatsHTML(game);
    else if (tab === "history") body = renderHistoryHTML(game);
    else body = renderLogHTML(game);
    return `<aside class="pk-side" aria-label="Table information">
      <div class="pk-side-tabs" role="tablist">
        <button type="button" class="pk-side-tab ${tab === "log" ? "is-active" : ""}" role="tab" aria-selected="${tab === "log"}" data-action="side-tab" data-tab="log">Action log</button>
        <button type="button" class="pk-side-tab ${tab === "stats" ? "is-active" : ""}" role="tab" aria-selected="${tab === "stats"}" data-action="side-tab" data-tab="stats">Table stats</button>
        <button type="button" class="pk-side-tab ${tab === "history" ? "is-active" : ""}" role="tab" aria-selected="${tab === "history"}" data-action="side-tab" data-tab="history">Hands</button>
      </div>
      <div class="pk-side-body">${body}</div>
    </aside>`;
  }

  // ---------- final results ----------
  function computedStandings(game) {
    const players = game.players.slice();
    if (game.mode === "tournament") {
      const remaining = players.filter((p) => !p.eliminated).sort((a, b) => b.stack - a.stack);
      remaining.forEach((p, i) => { p.finishPlaceComputed = i + 1; });
      return players.slice().sort((a, b) => (a.finishPlace || a.finishPlaceComputed || 99) - (b.finishPlace || b.finishPlaceComputed || 99));
    }
    return players.slice().sort((a, b) => b.stack - a.stack);
  }
  function renderFinalHTML() {
    const game = ui.game;
    const over = game.over || { reason: "champion", humanWon: false, totalPlayers: game.players.length };
    const human = game.players[0];
    const champion = !!(over.humanWon && over.reason === "champion") || (game.mode === "cash" && over.humanWon);
    const standings = computedStandings(game);
    const place = human.finishPlace || (champion ? 1 : standings.findIndex((p) => p.isHuman) + 1);
    let title, subtitle, emblem, kicker;
    if (game.mode === "tournament") {
      kicker = "Tournament complete";
      emblem = champion ? "♛" : "♠";
      title = champion ? "Champion!" : `You finished ${E.ordinal(place)}`;
      subtitle = champion
        ? `You outlasted ${game.players.length === 2 ? "your opponent" : "all " + (game.players.length - 1) + " opponents"} and took every last chip.`
        : over.reason === "eliminated"
          ? `You busted out in ${E.ordinal(place)} place out of ${over.totalPlayers || game.players.length}. Shuffle up and deal again?`
          : `You finished ${E.ordinal(place)}.`;
    } else {
      kicker = "Cash game complete";
      emblem = champion ? "♛" : "♠";
      title = champion ? "Last player standing!" : "Out of chips";
      subtitle = champion ? "You cleaned out the table." : "Your stack is gone. Set up a new game or change the lineup.";
    }
    const st = human.stats || E.freshStats();
    const rows = standings.map((p, i) => {
      let pPlace = game.mode === "tournament" ? (p.finishPlace || p.finishPlaceComputed || i + 1) : i + 1;
      let note;
      if (p.isHuman) {
        if (champion) note = game.mode === "cash" ? "Last one standing" : "Champion · " + fmt(p.stack);
        else note = game.mode === "tournament" ? `Finished ${E.ordinal(pPlace)} · ${fmt(p.stack)}` : `Out of chips · net ${(p.net || 0) < 0 ? "−" : (p.net || 0) > 0 ? "+" : ""}${fmt(Math.abs(p.net || 0))}`;
      } else if (p.eliminated) {
        note = p.eliminatedHand ? `Out on hand #${p.eliminatedHand}` : "Eliminated";
      } else {
        note = game.mode === "tournament" && game.over && game.over.reason === "eliminated" ? "Still in · " + fmt(p.stack) : fmt(p.stack);
      }
      return `<div class="pk-standing-row ${p.isHuman ? "is-human" : ""}">
        <span class="pk-standing-place">${game.mode === "tournament" ? "#" + pPlace : "#" + (i + 1)}</span>
        <span class="pk-standing-player"><span class="pk-standing-emoji" aria-hidden="true">${esc(p.emoji)}</span><span>${esc(p.name)}${p.isHuman && p.name.trim().toLowerCase() !== "you" ? ` <span class="pk-you-tag">You</span>` : ""}</span></span>
        <span class="pk-standing-note">${esc(note)}</span>
      </div>`;
    }).join("");
    return `<div class="pk-final-wrap">
      <section class="pk-final ${champion ? "is-champion" : ""}">
        <div class="pk-final-emblem" aria-hidden="true">${emblem}</div>
        <div class="pk-final-kicker">${esc(kicker)} · Hand #${game.handNumber}</div>
        <h2>${esc(title)}</h2>
        <p class="pk-final-sub">${esc(subtitle)}</p>
        <div class="pk-final-stats">
          <div class="pk-final-stat"><b>${st.handsPlayed}</b><span>Hands played</span></div>
          <div class="pk-final-stat"><b>${st.handsWon}</b><span>Hands won</span></div>
          <div class="pk-final-stat"><b>${fmt(st.biggestPot)}</b><span>Biggest pot</span></div>
          <div class="pk-final-stat"><b>${champion ? E.ordinal(1) : E.ordinal(place)}</b><span>Finish</span></div>
        </div>
        <div class="pk-standings" aria-label="Final standings">${rows}</div>
        <div class="pk-final-actions">
          <button type="button" class="pk-btn pk-btn--gold pk-btn--lg" data-action="play-again">Play again</button>
          <button type="button" class="pk-btn pk-btn--lg" data-action="new-setup">Change setup</button>
        </div>
      </section>
    </div>`;
  }

  // ---------- rendering ----------
  function finishLogRender(root, game) {
    const logEl = root.querySelector(".pk-log");
    if (!logEl) return;
    logEl.scrollTop = logEl.scrollHeight;
    if (game.logSeq && game.logSeq > (ui.lastLogId || 0)) ui.lastLogId = game.logSeq;
  }
  function flashStreet(game) {
    const stage = VIEW.querySelector(".pk-table-stage");
    if (!stage) return;
    stage.querySelectorAll(".pk-street-flash").forEach((old) => old.remove());
    const label = (E.STREET_LABELS[game.street] || "").toUpperCase();
    let cards = [];
    if (game.street === "flop") cards = game.community.slice(0, 3);
    else if (game.street === "turn") cards = game.community.slice(3, 4);
    else if (game.street === "river") cards = game.community.slice(4, 5);
    const el = document.createElement("div");
    el.className = "pk-street-flash";
    el.setAttribute("aria-hidden", "true");
    const title = document.createElement("span");
    title.textContent = label;
    el.appendChild(title);
    if (cards.length) {
      const sub = document.createElement("small");
      sub.textContent = E.cardsLabel(cards);
      el.appendChild(sub);
    }
    stage.appendChild(el);
    setTimeout(() => { if (el.isConnected) el.remove(); }, 1050);
  }
  function renderTable() {
    const game = ui.game;
    if (!game) { ui.view = "lobby"; renderLobby(); return; }
    if (ui.dealtSeen.hand !== game.handNumber) ui.dealtSeen = { hand: game.handNumber, cards: new Set() };
    if (ui.animHand !== game.handNumber) {
      ui.animHand = game.handNumber;
      ui.badgeSeen.clear();
      ui.speechSeen.clear();
      ui.betSeen.clear();
      ui.fxSeen.clear();
      ui.payoutSeen.clear();
    }
    if (game.phase === "gameover") {
      ui.lastPotKey = null;
      ui.liveAction = null;
      ui.prevBets = [];
      ui.renderedBets = [];
      if (flowObserver) flowObserver.disconnect();
      VIEW.innerHTML = `<div class="pk-game pk-game--final">${renderFinalHTML()}</div>`;
      return;
    }
    const potTotal = game.phase === "settled" && game.handResult ? game.handResult.totalPot : E.totalContributions(game);
    const potKey = `${game.phase === "settled" ? "settled" : "live"}:${potTotal}`;
    const bumpPot = ui.lastPotKey != null && ui.lastPotKey !== potKey;
    ui.lastPotKey = potKey;
    const streetKey = `${game.handNumber}:${game.street}:${game.phase}`;
    const prevStreetKey = ui.lastStreetKey;
    ui.lastStreetKey = streetKey;
    const prevBets = ui.prevBets || [];
    const stageHtml = renderTableStage(game);
    const panelKey = `${game.handNumber}:${game.phase}:${game.street}:${game.actingSeat}:${game.logSeq}:${game.handResult ? game.handResult.totalPot + ":" + game.handResult.winners.join(",") : ""}`;
    const enterPanel = ui.lastPanelKey !== panelKey && !ui.suppressAnimOnce;
    ui.lastPanelKey = panelKey;
    let actionHtml = renderActionPanelHTML(game);
    if (enterPanel) actionHtml = actionHtml.replace('class="pk-action-panel"', 'class="pk-action-panel pk-action-panel--enter"');
    const sideHtml = renderSideHTML(game);
    VIEW.innerHTML = `<div class="pk-game">
      ${renderHudHTML(game)}
      <div class="pk-game-grid">
        <div class="pk-play-col">
          ${stageHtml}
          ${actionHtml}
        </div>
        ${sideHtml}
      </div>
    </div>`;
    ui.liveAction = null;
    layoutTableStage(game);
    if (typeof ResizeObserver !== "undefined") {
      if (!flowObserver) {
        flowObserver = new ResizeObserver(() => {
          if (ui.view === "table" && ui.game && ui.game.phase !== "gameover") {
            layoutTableStage(ui.game);
            drawFlowOverlay(ui.game);
          }
        });
      }
      flowObserver.disconnect();
      const stageEl = VIEW.querySelector(".pk-table-stage");
      if (stageEl) flowObserver.observe(stageEl);
    }
    drawFlowOverlay(game);
    const collectHtml = renderChipCollect(prevBets, ui.renderedBets, game);
    if (collectHtml) {
      const stageEl = VIEW.querySelector(".pk-table-stage");
      if (stageEl) stageEl.insertAdjacentHTML("beforeend", collectHtml);
    }
    ui.prevBets = ui.renderedBets || [];
    if (bumpPot) {
      const potEl = VIEW.querySelector(".pk-pot-pill");
      if (potEl) potEl.classList.add("pk-pot-pill--bump");
    }
    finishLogRender(VIEW, game);
    if (prevStreetKey && prevStreetKey !== streetKey) {
      const [prevHand, prevStreet] = prevStreetKey.split(":");
      if (prevHand === String(game.handNumber) && prevStreet !== game.street && ["flop", "turn", "river"].includes(game.street) && (game.phase === "hand" || game.phase === "runout")) {
        flashStreet(game);
      }
    }
  }

  function syncInstantMode() {
    const live = ui.view === "table" && ui.game;
    const speed = live ? speedNumber(ui.game.config.speed) : 1;
    root.classList.toggle("pk-instant", live && speed <= 0);
    const motion = !live || speed <= 0 ? 1 : Math.min(1, Math.max(0.15, speed / 0.75));
    root.style.setProperty("--pk-motion", motion.toFixed(3));
  }
  function render() {
    syncInstantMode();
    renderTopbar();
    if (ui.view !== "table" || !ui.game) renderLobby();
    else renderTable();
    renderModal();
    ui.suppressAnimOnce = false;
    clearFlowTimer();
    scheduleFlow();
  }

  // ---------- flow timers ----------
  function clearFlowTimer() {
    if (ui.timer) { clearTimeout(ui.timer); ui.timer = null; }
  }
  function flowDelay() {
    const speed = ui.game ? speedNumber(ui.game.config.speed) : 0.8;
    return speed * 1000;
  }
  function scheduleFlow() {
    clearFlowTimer();
    if (ui.modal || ui.view !== "table" || !ui.game) return;
    const game = ui.game;
    if (game.phase === "hand") {
      const actor = game.actingSeat != null ? game.players[game.actingSeat] : null;
      if (actor && !actor.isHuman) {
        ui.timer = setTimeout(aiAct, flowDelay());
      }
    } else if (game.phase === "runout") {
      ui.timer = setTimeout(runoutStep, flowDelay());
    }
  }
  function afterSettlement() {
    updateCareerIfSettled();
    playResultSound();
  }
  function recordActionFx(game, seat) {
    const entry = (game.log || []).slice().reverse().find((e) => e.hand === game.handNumber && e.seat === seat && ["fold", "check", "call", "bet", "raise", "allin"].includes(e.type));
    if (!entry) return;
    const labels = { fold: "Fold", check: "Check", call: `Call ${fmt(entry.amount)}`, bet: `Bet ${fmt(entry.amount)}`, raise: `Raise ${fmt(entry.amount)}`, allin: `All-in ${fmt(entry.amount)}` };
    ui.liveAction = { hand: game.handNumber, seat, type: entry.type, text: labels[entry.type] || entry.type, logId: entry.id };
  }
  function aiAct() {
    ui.timer = null;
    const game = ui.game;
    if (!game || ui.modal || ui.view !== "table" || game.phase !== "hand") return;
    const actor = game.players[game.actingSeat];
    if (!actor || actor.isHuman) return;
    let action = E.decideAI(game, actor.seat);
    let res = E.applyAction(game, actor.seat, action);
    if (!res.ok) {
      const legal = E.getLegalActions(game, actor.seat);
      const fallbacks = legal.toCall > 0 ? [{ type: "call" }, { type: "fold" }] : [{ type: "check" }];
      for (const fb of fallbacks) { res = E.applyAction(game, actor.seat, fb); if (res.ok) { action = fb; break; } }
      if (!res.ok) { console.error("Poker AI action failed", res.error, action, legal); return; }
    }
    recordActionFx(game, actor.seat);
    const lastType = actor.lastAction ? actor.lastAction.type : action.type;
    if (game.phase === "settled") {
      afterSettlement();
    } else {
      if (lastType === "allin" || action.type === "raise") playSound(actor.allIn ? "allin" : "raise");
      else if (action.type === "call") playSound(game.players[actor.seat].allIn ? "allin" : "call");
      else playActionSound(action);
    }
    saveGame();
    render();
  }
  function runoutStep() {
    ui.timer = null;
    const game = ui.game;
    if (!game || ui.modal || ui.view !== "table" || game.phase !== "runout") return;
    const res = E.dealRunoutStep(game);
    if (res.done) {
      afterSettlement();
    } else {
      playSound("card");
    }
    saveGame();
    render();
  }

  function humanAct(type) {
    const game = ui.game;
    if (!game || game.phase !== "hand" || game.actingSeat !== 0) return;
    const legal = E.getLegalActions(game, 0);
    let action;
    if (type === "raise") {
      const v = currentRaiseValue(legal);
      action = { type: "raise", amount: v };
    } else if (type === "allin") {
      action = legal.canRaise ? { type: "raise", amount: legal.maxRaiseTo } : legal.toCall > 0 ? { type: "call" } : { type: "check" };
    } else {
      action = { type: type };
    }
    ensureAudio();
    const res = E.applyAction(game, 0, action);
    if (!res.ok) { toast(res.error || "That action isn't available."); return; }
    recordActionFx(game, 0);
    const me = game.players[0];
    const la = me.lastAction ? me.lastAction.type : type;
    if (game.phase === "settled") afterSettlement();
    else if (la === "allin" || me.allIn) playSound("allin");
    else playSound(la === "raise" || la === "bet" ? "raise" : la === "call" ? "call" : la === "fold" ? "fold" : "check");
    saveGame();
    render();
  }

  function nextHand() {
    const game = ui.game;
    if (!game || game.phase !== "settled") return;
    if (game.over) {
      game.phase = "gameover";
      saveGame();
      render();
      scrollToApp();
      return;
    }
    ensureAudio();
    const ok = E.startNextHand(game);
    if (!ok) {
      game.phase = "gameover";
      if (!game.over) game.over = { reason: "champion", humanWon: false, totalPlayers: game.players.length };
      saveGame();
      render();
      return;
    }
    ui.liveAction = null;
    playSound("deal");
    saveGame();
    render();
  }

  // ---------- modals ----------
  function modalHead(title, subtitle, narrow) {
    return `<div class="pk-modal-head"><div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ""}</div><button type="button" class="pk-modal-close" data-action="close-modal" aria-label="Close">×</button></div>`;
  }
  function renderSettingsModal() {
    const game = ui.game;
    if (!game) return "";
    const cfg = game.config;
    const difficultyOpts = Object.keys(E.DIFFICULTIES).map((id) => ({ value: id, label: E.DIFFICULTIES[id].name }));
    return `<div class="pk-modal-backdrop" data-action="backdrop-click">
      <div class="pk-modal" role="dialog" aria-modal="true" aria-label="Table settings">
        ${modalHead("Table settings", "Changes apply immediately and are saved with your game.")}
        <div class="pk-setting-block">
          <div class="pk-label">Opponent strategies</div>
          ${segHTML("strategyVisibility", [{ value: "always", label: "Visible" }, { value: "showdown", label: "At showdown" }, { value: "hidden", label: "Hidden" }], cfg.strategyVisibility, "set-game-config", false)}
          <p class="pk-setting-desc">${esc(visibilityBlurb(cfg.strategyVisibility))}</p>
        </div>
        <div class="pk-setting-block">
          <div class="pk-label">AI difficulty</div>
          ${segHTML("difficulty", difficultyOpts, cfg.difficulty, "set-game-difficulty", false)}
          <p class="pk-setting-desc"><strong>${esc(E.DIFFICULTIES[cfg.difficulty].name)}</strong> — ${esc(difficultyBlurb(cfg.difficulty))} Changing difficulty updates every AI's accuracy immediately.</p>
        </div>
        <div class="pk-setting-block">
          ${speedControlHTML(cfg.speed, "game")}
          <p class="pk-setting-desc">Time between actions, from instant to 3 seconds per action.</p>
        </div>
        <div class="pk-setting-block">
          <div class="pk-toggle-row">
            <div class="pk-toggle-copy"><strong>Sound effects</strong><span>Chips, cards, and chimes.</span></div>
            ${switchHTML("sound", cfg.sound, "Sound effects", "toggle-game-config")}
          </div>
          <div class="pk-toggle-row">
            <div class="pk-toggle-copy"><strong>Table talk</strong><span>Opponents occasionally talk during hands.</span></div>
            ${switchHTML("tableTalk", cfg.tableTalk, "Table talk", "toggle-game-config")}
          </div>
          <div class="pk-toggle-row">
            <div class="pk-toggle-copy"><strong>Coach hints</strong><span>Hand name, pot odds, and equity on your turn.</span></div>
            ${switchHTML("coach", cfg.coach, "Coach hints", "toggle-game-config")}
          </div>
        </div>
        <div class="pk-modal-actions"><button type="button" class="pk-btn pk-btn--gold" data-action="close-modal">Done</button></div>
        <div class="pk-modal-danger-zone">
          <span>Leaving abandons the current hand and deletes this saved game.</span>
          <button type="button" class="pk-btn pk-btn--danger pk-btn--sm" data-action="open-leave">Abandon game</button>
        </div>
      </div>
    </div>`;
  }
  function renderHelpModal() {
    const rankItems = [
      ["Royal Flush", "A K Q J 10 suited"], ["Straight Flush", "5 in order, suited"], ["Four of a Kind", "4 of one rank"],
      ["Full House", "Three + a pair"], ["Flush", "5 of one suit"], ["Straight", "5 in order"],
      ["Three of a Kind", "3 of one rank"], ["Two Pair", "Two pairs"], ["One Pair", "Two of a rank"], ["High Card", "Best single card"],
    ];
    const legend = TIER_ORDER.map((tier) => {
      const profiles = E.PROFILE_LIST.filter((p) => p.tier === tier);
      return `<div class="pk-side-section-title" style="margin-top:10px">${tier} styles</div>${profiles.map((p) => `<div class="pk-legend-row pk-tier--${TIER_CLASS[tier]}" style="--style-color:${p.color}"><div><strong>${esc(p.name)}</strong><em>${esc(p.tier)}</em></div><p>${esc(p.blurb)}</p></div>`).join("")}`;
    }).join("");
    const diffItems = Object.values(E.DIFFICULTIES).map((d) => `<li><strong>${esc(d.name)}</strong> — ${esc(d.blurb)}</li>`).join("");
    return `<div class="pk-modal-backdrop" data-action="backdrop-click">
      <div class="pk-modal" role="dialog" aria-modal="true" aria-label="How to play">
        ${modalHead("How to play", "No-Limit Texas Hold'em against AI players.")}
        <div class="pk-help-section">
          <h3>The goal</h3>
          <p>Win chips by making the best five-card hand, or by betting so aggressively that everyone else folds. In a tournament, outlast every opponent as the blinds climb. In a cash game with auto-rebuy on, busted players top back up and you try to finish ahead.</p>
        </div>
        <div class="pk-help-section pk-help-grid">
          <div>
            <h3>A hand in four steps</h3>
            <ol>
              <li><strong>Pre-flop:</strong> everyone gets two private cards. Betting starts left of the big blind.</li>
              <li><strong>Flop:</strong> three shared cards are dealt. Betting starts left of the dealer.</li>
              <li><strong>Turn &amp; river:</strong> one more shared card each, with a betting round after each.</li>
              <li><strong>Showdown:</strong> best five of your seven cards wins the pot. Tied hands split it.</li>
            </ol>
          </div>
          <div>
            <h3>Your controls</h3>
            <ul>
              <li><strong>Fold:</strong> give up the hand and any chips already in the pot.</li>
              <li><strong>Check / Call:</strong> check when there is no bet; call to match the current bet.</li>
              <li><strong>Bet / Raise:</strong> drag the slider or use a preset. All-in commits your whole stack.</li>
              <li>If a raise is more than your stack, the raise button becomes all-in.</li>
            </ul>
          </div>
        </div>
        <div class="pk-help-section">
          <h3>Hand rankings</h3>
          <ul class="pk-rank-list">${rankItems.map(([n, d], i) => `<li><span>${i + 1}. ${n}</span><span>${d}</span></li>`).join("")}</ul>
        </div>
        <div class="pk-help-section">
          <h3>Keyboard shortcuts</h3>
          <p><kbd>F</kbd> fold &nbsp; <kbd>C</kbd> check / call &nbsp; <kbd>R</kbd> raise &nbsp; <kbd>A</kbd> all-in &nbsp; <kbd>Enter</kbd> next hand &nbsp; <kbd>Esc</kbd> close dialogs. Shortcuts are ignored while typing in a field.</p>
        </div>
        <div class="pk-help-section">
          <h3>AI difficulty</h3>
          <p>Difficulty changes how accurately the AIs estimate their odds and how often they blunder. Sharp players benefit most; calling stations still call too much.</p>
          <ul>${diffItems}</ul>
        </div>
        <div class="pk-help-section">
          <h3>Opponent archetypes</h3>
          <p>Every AI plays a poker archetype. Set “Opponent strategies” to Visible to show each badge, At showdown to reveal it after a showdown, or Hidden to learn it from betting patterns alone.</p>
          <p>Observant styles — like TAG, LAG, Shark, Professor, GTO Solver, Illusionist, Bully, and Sheriff — watch how everyone at the table bets, including you, and adjust their ranges, bluffs, and calls to exploit what they see.</p>
          <p>Quick presets roll a randomized lineup and stakes each time; click the same preset again to reshuffle. Surprise me rolls a completely different table.</p>
          <p>When a table hides opponent styles (Hidden or At showdown), the start screen hides which player has which style by default. Use Reveal styles there to inspect it anyway.</p>
          <div class="pk-style-legend">${legend}</div>
        </div>
        <div class="pk-modal-actions"><button type="button" class="pk-btn pk-btn--gold" data-action="close-modal">Got it</button></div>
      </div>
    </div>`;
  }
  function renderConfirmModal() {
    return `<div class="pk-modal-backdrop" data-action="backdrop-click">
      <div class="pk-modal pk-modal--narrow" role="dialog" aria-modal="true" aria-label="Leave game">
        ${modalHead("Leave this table?", "Your current hand and saved game will be deleted. Your career stats stay.")}
        <div class="pk-modal-actions">
          <button type="button" class="pk-btn" data-action="close-modal">Keep playing</button>
          <button type="button" class="pk-btn pk-btn--danger" data-action="confirm-abandon">Abandon &amp; new setup</button>
        </div>
      </div>
    </div>`;
  }
  function saveStatusText() {
    if (auth.status === "saving") return "Saving to su_baas…";
    if (auth.status === "error") return "Couldn't save to su_baas yet.";
    if (auth.status === "saved") return "Saved to su_baas.";
    return "Connected to su_baas.";
  }
  function renderAccountModal() {
    if (auth.mode === "remote" && auth.user) {
      const username = auth.user.username || "Account";
      return `<div class="pk-modal-backdrop" data-action="backdrop-click">
        <div class="pk-modal pk-modal--narrow" role="dialog" aria-modal="true" aria-label="su_baas account">
          ${modalHead("su_baas account", "Your game, table setup, and career stats are stored through su-baas.benleskey.com.")}
          <div class="pk-account-row">
            <span class="pk-account-avatar" aria-hidden="true">👤</span>
            <div><strong>${esc(username)}</strong><span>Signed in with su_baas</span></div>
          </div>
          <p id="pk-account-save-status" class="pk-account-status${auth.status === "error" ? " is-error" : ""}">${esc(saveStatusText())}</p>
          ${auth.error ? `<p class="pk-field-note">${esc(remoteErrorMessage(auth.error))}</p>` : ""}
          <p class="pk-field-note">Signing out returns to local guest play, which is saved only in this browser.</p>
          <div class="pk-modal-actions">
            ${auth.error ? `<button type="button" class="pk-btn" data-action="retry-save">Retry save</button>` : ""}
            <button type="button" class="pk-btn" data-action="close-modal">Close</button>
            <button type="button" class="pk-btn pk-btn--danger" data-action="sign-out">Sign out</button>
          </div>
        </div>
      </div>`;
    }
    return `<div class="pk-modal-backdrop" data-action="backdrop-click">
      <div class="pk-modal pk-modal--narrow" role="dialog" aria-modal="true" aria-label="Sign in to su_baas">
        ${modalHead("Sign in to su_baas", "Save your poker progress to your su_baas account.")}
        ${ui.accountError ? `<p class="pk-account-error" role="alert">${esc(ui.accountError)}</p>` : ""}
        <div class="pk-local-warning" role="note"><strong>Playing locally.</strong> Your game, table setup, and career stats are saved only in this browser. They won't be available on another device, and signing in later loads your su_baas account state instead of this local progress.</div>
        <div class="pk-help-section">
          <p>Signing in uses the hosted su_baas login page; poker never sees your password.</p>
          <p>Signed-in progress is stored in a SQLite database through su-baas.benleskey.com.</p>
        </div>
        <div class="pk-modal-actions">
          <button type="button" class="pk-btn" data-action="close-modal">Keep playing locally</button>
          <button type="button" class="pk-btn pk-btn--gold" data-action="sign-in">Sign in with su_baas</button>
        </div>
      </div>
    </div>`;
  }
  function renderSideDrawerHTML() {
    if (!ui.game) return "";
    const enter = ui.drawerEnter ? " pk-drawer-enter" : "";
    return `<div class="pk-drawer-backdrop${enter}" data-action="drawer-backdrop">
      <div class="pk-drawer${enter}" role="dialog" aria-modal="true" aria-label="Table information">
        <div class="pk-drawer-head">
          <h2>Table info</h2>
          <button type="button" class="pk-modal-close" data-action="close-side" aria-label="Close table info">×</button>
        </div>
        ${renderSideHTML(ui.game)}
      </div>
    </div>`;
  }
  function renderModal() {
    if (!MODAL_ROOT) return;
    let html = "";
    if (ui.modal === "settings") html = renderSettingsModal();
    else if (ui.modal === "help") html = renderHelpModal();
    else if (ui.modal === "leave") html = renderConfirmModal();
    else if (ui.modal === "account") html = renderAccountModal();
    else if (ui.sideDrawer && ui.view === "table" && ui.game) html = renderSideDrawerHTML();
    MODAL_ROOT.innerHTML = html;
    ui.drawerEnter = false;
    if (!ui.modal && ui.sideDrawer && ui.game) finishLogRender(MODAL_ROOT, ui.game);
  }
  function openModal(kind) {
    ui.modal = kind;
    ui.sideDrawer = false;
    clearFlowTimer();
    renderModal();
    const closeBtn = MODAL_ROOT.querySelector(".pk-modal-close");
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }
  function closeModal() {
    if (!ui.modal) return;
    ui.modal = null;
    renderModal();
    scheduleFlow();
  }
  function openSideDrawer() {
    if (!ui.game || ui.view !== "table") return;
    ui.sideDrawer = true;
    ui.drawerEnter = true;
    renderModal();
    const closeBtn = MODAL_ROOT.querySelector(".pk-drawer .pk-side-tab.is-active") || MODAL_ROOT.querySelector(".pk-modal-close");
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }
  function closeSideDrawer() {
    if (!ui.sideDrawer) return;
    ui.sideDrawer = false;
    renderModal();
  }

  // ---------- lobby interaction helpers ----------
  function refreshDraftNumberInputs() {
    const norm = E.normalizeConfig(ui.draft);
    ui.draft = norm;
    document.querySelectorAll("#pk-view [data-draft]").forEach((el) => {
      const field = el.dataset.draft;
      if (field && (el.tagName === "INPUT" || el.tagName === "SELECT")) {
        if (el.type === "number") el.value = norm[field];
        else if (el.tagName === "SELECT") el.value = norm[field];
      }
    });
  }
  function setTableSize(count) {
    const n = Math.max(1, Math.min(5, Number(count) || 1));
    ui.draft.opponentCount = n;
    const current = Array.isArray(ui.draft.players) ? ui.draft.players.slice() : [];
    while (current.length < n) {
      const base = E.DEFAULT_CONFIG.players[current.length % E.DEFAULT_CONFIG.players.length];
      current.push({ name: base.name, emoji: base.emoji, strategyId: base.strategyId });
    }
    ui.draft.players = current.slice(0, 5);
    saveDraft();
    renderLobby();
  }
  function randomizeStyles() {
    const ids = E.PROFILE_LIST.map((p) => p.id);
    const n = ui.draft.opponentCount;
    let picks = [];
    for (let i = 0; i < n; i++) picks.push(ids[Math.floor(Math.random() * ids.length)]);
    if (n >= 3 && new Set(picks).size === 1) picks[0] = ids[(ids.indexOf(picks[0]) + 3) % ids.length];
    ui.draft.players = (ui.draft.players || []).slice(0, 5).map((p, i) => Object.assign({}, p, { strategyId: picks[i] || p.strategyId }));
    saveDraft();
    renderLobby();
  }
  function shuffleSeats() {
    const pool = E.NAME_POOL.slice().sort(() => Math.random() - 0.5);
    ui.draft.players = (ui.draft.players || []).slice(0, 5).map((p, i) => {
      const np = pool[i % pool.length];
      return Object.assign({}, p, { name: np.name, emoji: np.emoji });
    });
    saveDraft();
    renderLobby();
  }

  // ---------- events ----------
  function syncRaiseUI(rawValue) {
    const game = ui.game;
    if (!game || game.phase !== "hand" || game.actingSeat !== 0) return;
    const legal = E.getLegalActions(game, 0);
    if (!legal.canRaise) return;
    let v = Math.floor(Number(rawValue));
    if (!Number.isFinite(v)) v = legal.minRaiseTo;
    v = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, v));
    const slider = document.getElementById("pk-raise-slider");
    const num = document.getElementById("pk-raise-num");
    const label = document.getElementById("pk-raise-btn-label");
    if (slider) slider.value = v;
    if (num && document.activeElement !== num) num.value = v;
    if (num && Number(num.value) !== v && document.activeElement === num) { /* leave typing as-is */ }
    if (label) label.textContent = actionBadgeLabelForButton(game, legal, v);
  }

  function onRootClick(e) {
    if (ui.booting) return;
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    if (action === "backdrop-click") {
      if (e.target === el) closeModal();
      return;
    }
    if (action === "drawer-backdrop") {
      if (e.target === el) closeSideDrawer();
      return;
    }
    switch (action) {
      // topbar / modals
      case "open-help": openModal("help"); break;
      case "open-settings": openModal("settings"); break;
      case "open-leave": openModal("leave"); break;
      case "open-account": openModal("account"); break;
      case "sign-in": void beginSignIn(); break;
      case "sign-out": void signOut(); break;
      case "retry-save":
        if (auth.mode === "remote") { auth.status = "saving"; refreshAccountModalIfOpen(); void flushRemoteSave(); }
        break;
      case "close-modal": closeModal(); break;
      case "open-side": openSideDrawer(); break;
      case "close-side": closeSideDrawer(); break;
      case "confirm-abandon":
        ui.modal = null; ui.sideDrawer = false; ui.game = null; ui.view = "lobby"; saveGame(); render(); toast("Table closed."); break;
      case "toggle-sound": {
        const g = ui.game; if (!g) break;
        g.config.sound = !g.config.sound;
        if (g.config.sound) { ensureAudio(); playSound("chip"); }
        saveGame(); render();
        break;
      }
      case "toggle-game-config": {
        const g = ui.game; if (!g) break;
        const field = el.dataset.field;
        g.config[field] = !g.config[field];
        saveGame(); render();
        break;
      }
      case "set-game-config": {
        const g = ui.game; if (!g) break;
        g.config[el.dataset.field] = el.dataset.value;
        saveGame(); render();
        break;
      }
      case "set-game-difficulty": {
        const g = ui.game; if (!g) break;
        g.config.difficulty = el.dataset.value;
        for (const p of g.players) if (!p.isHuman) p.skill = E.computeSkill(p.strategyId, g.config.difficulty);
        saveGame(); render();
        break;
      }
      // lobby draft controls
      case "apply-preset": applyPreset(el.dataset.preset); break;
      case "surprise": surpriseSetup(); break;
      case "toggle-lobby-styles": ui.lobbyRevealStyles = !ui.lobbyRevealStyles; renderLobby(); break;
      case "toggle-options": ui.lobbyOptionsOpen = !ui.lobbyOptionsOpen; renderLobby(); break;
      case "set-draft": {
        const field = el.dataset.field, value = el.dataset.value;
        if (field === "opponentCount") { setTableSize(value); break; }
        ui.draft[field] = value;
        saveDraft();
        renderLobby();
        break;
      }
      case "set-table-size": setTableSize(el.dataset.value); break;
      case "toggle-draft": {
        const field = el.dataset.field;
        ui.draft[field] = !ui.draft[field];
        saveDraft(); renderLobby();
        break;
      }
      case "set-draft-number": {
        ui.draft[el.dataset.field] = Number(el.dataset.value);
        saveDraft(); renderLobby();
        break;
      }
      case "set-blinds": {
        ui.draft.sb = Number(el.dataset.sb);
        ui.draft.bb = Number(el.dataset.bb);
        saveDraft(); renderLobby();
        break;
      }
      case "randomize-styles": randomizeStyles(); break;
      case "shuffle-seats": shuffleSeats(); break;
      case "start-game": startNewGame(); break;
      case "resume-game":
        if (ui.game) { ui.view = "table"; ui.modal = null; render(); scrollToApp(); toast("Welcome back to the table."); }
        break;
      case "view-final":
        if (ui.game) { ui.view = "table"; ui.game.phase = "gameover"; saveGame(); render(); scrollToApp(); }
        break;
      // table
      case "human-action": humanAct(el.dataset.type); break;
      case "raise-preset": {
        const v = Number(el.dataset.amount);
        const num = document.getElementById("pk-raise-num");
        const slider = document.getElementById("pk-raise-slider");
        if (num) num.value = v;
        if (slider) slider.value = v;
        const game = ui.game; if (game) {
          const legal = E.getLegalActions(game, 0);
          const label = document.getElementById("pk-raise-btn-label");
          if (label) label.textContent = actionBadgeLabelForButton(game, legal, v);
        }
        break;
      }
      case "next-hand": nextHand(); break;
      case "side-tab":
        ui.sideTab = el.dataset.tab || "log";
        if (ui.sideDrawer) renderModal();
        else renderTable();
        break;
      case "play-again":
        if (ui.game) startNewGame(ui.game.config, true);
        break;
      case "new-setup":
        if (ui.game) { ui.draft = E.normalizeConfig(clone(ui.game.config)); saveDraft(); }
        ui.game = null; ui.view = "lobby"; ui.modal = null; ui.sideDrawer = false; saveGame(); render();
        break;
      default: break;
    }
  }

  function onRootInput(e) {
    const t = e.target;
    if (!t || !t.dataset) return;
    if (t.id === "pk-speed-slider" || t.id === "pk-draft-speed-slider") {
      const v = speedNumber(t.value);
      const text = speedText(v);
      const out = document.getElementById(t.id === "pk-speed-slider" ? "pk-speed-output" : "pk-draft-speed-output");
      if (out) out.textContent = text;
      t.setAttribute("aria-valuetext", text);
      if (t.id === "pk-speed-slider") {
        const g = ui.game;
        if (!g) return;
        g.config.speed = v;
        syncInstantMode();
        saveGame();
      } else {
        ui.draft.speed = v;
        saveDraft();
      }
      return;
    }
    // raise slider / number
    if (t.id === "pk-raise-slider" || t.id === "pk-raise-num") {
      const num = document.getElementById("pk-raise-num");
      const slider = document.getElementById("pk-raise-slider");
      if (t.id === "pk-raise-slider") {
        if (num) num.value = t.value;
        syncRaiseUI(t.value);
      } else {
        const raw = t.value === "" ? NaN : Number(t.value);
        if (Number.isFinite(raw)) {
          const game = ui.game;
          if (game) {
            const legal = E.getLegalActions(game, 0);
            const v = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.floor(raw)));
            if (slider) slider.value = v;
            const label = document.getElementById("pk-raise-btn-label");
            if (label) label.textContent = actionBadgeLabelForButton(game, legal, v);
          }
        }
      }
      return;
    }
    // lobby draft text/number inputs
    if (t.dataset.draft && t.tagName === "INPUT") {
      const field = t.dataset.draft;
      ui.draft[field] = t.type === "number" ? (t.value === "" ? 0 : Number(t.value)) : t.value;
      if (ui.view === "lobby") {
        updatePreviewOnly();
        if (t.type !== "number") saveDraft();
      }
      return;
    }
    if (t.dataset.oppField && t.dataset.oppIndex != null && t.tagName === "INPUT") {
      const i = Number(t.dataset.oppIndex), field = t.dataset.oppField;
      if (ui.draft.players && ui.draft.players[i]) ui.draft.players[i][field] = t.value;
      if (ui.view === "lobby") {
        updatePreviewOnly();
        saveDraft();
      }
    }
  }

  function onRootChange(e) {
    const t = e.target;
    if (!t || !t.dataset) return;
    // number/text fields: normalize and refresh inputs after commit
    if (t.dataset.draft && t.tagName === "INPUT") {
      const field = t.dataset.draft;
      if (t.type === "number") {
        ui.draft[field] = t.value === "" ? 0 : Number(t.value);
        refreshDraftNumberInputs();
        saveDraft();
        updatePreviewOnly();
      } else {
        ui.draft[field] = t.value;
        saveDraft();
        t.value = ui.draft[field];
        updatePreviewOnly();
      }
      return;
    }
    if (t.dataset.draft && t.tagName === "SELECT") {
      ui.draft[t.dataset.draft] = t.value;
      saveDraft();
      updatePreviewOnly();
      return;
    }
    if (t.dataset.oppField && t.dataset.oppIndex != null) {
      const i = Number(t.dataset.oppIndex), field = t.dataset.oppField;
      if (ui.draft.players && ui.draft.players[i]) {
        ui.draft.players[i][field] = t.value;
        if (field === "strategyId") updateOppBlurb(i);
        ui.draft = E.normalizeConfig(ui.draft);
        if (field === "name" && ui.draft.players[i]) t.value = ui.draft.players[i].name;
        saveDraft();
        updatePreviewOnly();
      }
      return;
    }
  }

  function onKeydown(e) {
    if (ui.booting) return;
    if (e.key === "Escape" && ui.modal) { e.preventDefault(); closeModal(); return; }
    if (e.key === "Escape" && ui.sideDrawer) { e.preventDefault(); closeSideDrawer(); return; }
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (ui.view !== "table" || !ui.game || ui.modal || ui.sideDrawer) return;
    const game = ui.game;
    const key = e.key.toLowerCase();
    if (game.phase === "hand" && game.actingSeat === 0) {
      const legal = E.getLegalActions(game, 0);
      if (key === "f" && legal.toCall > 0) { e.preventDefault(); humanAct("fold"); }
      else if (key === "c") { e.preventDefault(); humanAct(legal.toCall > 0 ? "call" : "check"); }
      else if (key === "r" && legal.canRaise) { e.preventDefault(); humanAct("raise"); }
      else if (key === "a" && (legal.canRaise || legal.toCall > 0)) { e.preventDefault(); humanAct("allin"); }
    } else if (game.phase === "settled" && (key === "enter" || key === " ")) {
      e.preventDefault();
      nextHand();
    }
  }

  // ---------- boot ----------
  root.addEventListener("click", onRootClick);
  root.addEventListener("input", onRootInput);
  root.addEventListener("change", onRootChange);
  document.addEventListener("keydown", onKeydown);
  window.addEventListener("pagechromechange", () => {
    if (ui.booting) return;
    renderTopbar();
    if (ui.view === "table" && ui.game && ui.game.phase !== "gameover") {
      requestAnimationFrame(() => {
        if (ui.view === "table" && ui.game && ui.game.phase !== "gameover") {
          layoutTableStage(ui.game);
          drawFlowOverlay(ui.game);
        }
      });
    }
  });
  window.addEventListener("resize", () => {
    if (ui.sideDrawer && window.innerWidth > 1120) {
      ui.sideDrawer = false;
      renderModal();
    }
    if (ui.view === "table" && ui.game && ui.game.phase !== "gameover") {
      layoutTableStage(ui.game);
      drawFlowOverlay(ui.game);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (auth.mode === "remote" && (auth.dirty || auth.timer)) void flushRemoteSave();
      return;
    }
    if (auth.mode === "remote") scheduleRemoteSync(0);
  });
  window.addEventListener("focus", () => {
    if (auth.mode === "remote") scheduleRemoteSync(0);
  });
  window.addEventListener("storage", (ev) => {
    if (ev.key === SESSION_KEY) {
      if (!ev.newValue && auth.mode === "remote") handleRemoteSignedOut();
      return;
    }
    if (auth.mode !== "guest") return;
    if (ev.key === E.SAVE_KEY || ev.key === E.CAREER_KEY || ev.key === E.CONFIG_KEY) {
      clearFlowTimer();
      scheduleGuestStorageSync();
    }
  });
  if (syncChannel) {
    syncChannel.addEventListener("message", (ev) => {
      try { onSyncMessage(ev.data); } catch (e) {}
    });
  }
  window.addEventListener("pagehide", flushRemoteSaveOnPageHide);
  window.addEventListener("online", () => {
    if (auth.mode === "remote" && auth.error) void flushRemoteSave();
  });
  void initializeApp();
})();
