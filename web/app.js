/* Tabletop Agents web client. No build step, no dependencies. */
(() => {
  "use strict";

  const $ = (sel, root) => (root || document).querySelector(sel);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  // ------------------------------------------------------------ constants

  const SPECIES = ["Dragonborn", "Dwarf", "Elf", "Gnome", "Goliath", "Halfling", "Human", "Orc", "Tiefling"];
  const CLASSES = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"];
  const BACKGROUNDS = ["Acolyte", "Criminal", "Sage", "Soldier"];
  const SKILLS = [
    ["acrobatics", "Acrobatics", "dex"], ["animal_handling", "Animal Handling", "wis"], ["arcana", "Arcana", "int"],
    ["athletics", "Athletics", "str"], ["deception", "Deception", "cha"], ["history", "History", "int"],
    ["insight", "Insight", "wis"], ["intimidation", "Intimidation", "cha"], ["investigation", "Investigation", "int"],
    ["medicine", "Medicine", "wis"], ["nature", "Nature", "int"], ["perception", "Perception", "wis"],
    ["performance", "Performance", "cha"], ["persuasion", "Persuasion", "cha"], ["religion", "Religion", "int"],
    ["sleight_of_hand", "Sleight of Hand", "dex"], ["stealth", "Stealth", "dex"], ["survival", "Survival", "wis"],
  ];
  const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];

  // ---------------------------------------------------------------- state

  const S = {
    config: null,
    slug: null,
    ws: null,
    wantSocket: false,
    reconnectDelay: 500,
    reconnectTimer: null,
    roster: [],
    sheets: new Map(),
    campaign: null,
    gameState: null,
    panes: new Map(),
    live: new Map(),
    /** Live bubbles closed by an "idle" status before their final message arrived, so that message replaces rather than duplicates. */
    settled: new Map(),
    cost: 0,
    to: new Set(["coordinator"]),
    humanSeat: null,
    activeTab: null,
    world: "",
    pendingEcho: [],
    library: null,
    libCampaign: null,
    libCharacter: null,
  };

  // ------------------------------------------------------------ markdown

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function inline(escaped) {
    const codes = [];
    let s = escaped.replace(/`([^`\n]+)`/g, (_, c) => {
      codes.push(c);
      return "\u0000" + (codes.length - 1) + "\u0000";
    });
    s = s.replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*\w])\*([^*\n]+?)\*(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/(^|[^_\w])_([^_\n]+?)_(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => "<code>" + codes[Number(i)] + "</code>");
    return s;
  }

  /** Escape first, then apply a tiny markdown subset. Returns HTML. */
  function renderMd(text) {
    const lines = esc(text || "").replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let para = [];
    // Open lists, innermost last: { tag, indent, open } where open means an <li> is still unclosed.
    let lists = [];
    let listHtml = "";
    const flushPara = () => {
      if (para.length) out.push("<p>" + para.map(inline).join("<br>") + "</p>");
      para = [];
    };
    const closeListsTo = (indent) => {
      while (lists.length && lists[lists.length - 1].indent > indent) {
        const l = lists.pop();
        listHtml += (l.open ? "</li>" : "") + "</" + l.tag + ">";
      }
    };
    const flushList = () => {
      closeListsTo(-1);
      if (listHtml) out.push(listHtml);
      listHtml = "";
    };
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, "");
      if (!line.trim()) { flushPara(); flushList(); continue; }
      const h = /^(#{1,3})\s+(.*)$/.exec(line);
      if (h) { flushPara(); flushList(); out.push("<h" + h[1].length + ">" + inline(h[2]) + "</h" + h[1].length + ">"); continue; }
      const li = /^(\s*)(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
      if (li) {
        flushPara();
        const tag = /^\s*\d/.test(line) ? "ol" : "ul";
        const indent = li[1].length;
        let top = lists[lists.length - 1];
        if (top && indent >= top.indent + 2 && top.open) {
          listHtml += "<" + tag + ">";
          lists.push((top = { tag, indent, open: false }));
        } else {
          if (top && indent < top.indent) { closeListsTo(indent); top = lists[lists.length - 1]; }
          if (top && top.tag !== tag) { closeListsTo(top.indent - 1); top = lists[lists.length - 1]; }
          if (!top) {
            listHtml += "<" + tag + ">";
            lists.push((top = { tag, indent, open: false }));
          }
        }
        if (top.open) listHtml += "</li>";
        listHtml += "<li>" + inline(li[2]);
        top.open = true;
        continue;
      }
      if (lists.length) flushList();
      para.push(line);
    }
    flushPara();
    flushList();
    return out.join("");
  }

  // --------------------------------------------------------------- banner

  let bannerTimer = null;
  function banner(text, kind, ms) {
    const b = $("#banner");
    clearTimeout(bannerTimer);
    if (!text) { b.classList.add("hidden"); return; }
    b.textContent = text;
    b.className = "banner" + (kind ? " " + kind : "");
    if (ms) bannerTimer = setTimeout(() => b.classList.add("hidden"), ms);
  }

  // ------------------------------------------------------------------ api

  async function api(path, opts) {
    const res = await fetch(path, opts);
    let body = null;
    try { body = await res.json(); } catch { /* no body */ }
    if (!res.ok) throw new Error((body && body.error) || (res.status + " " + res.statusText));
    return body;
  }
  const postJson = (path, body) => api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  // --------------------------------------------------------------- router

  function showScreen(name) {
    for (const id of ["setup", "picker", "table"]) $("#screen-" + id).classList.toggle("hidden", id !== name);
    document.body.classList.toggle("on-table", name === "table");
    if (name !== "table") {
      $("#topbar-title").textContent = "";
      document.body.classList.remove("sidebar-open");
      disconnect();
    }
  }

  /** Navigate by hash; re-routes explicitly when the hash would not change (no hashchange fires then). */
  function go(hash) {
    if ((location.hash || "#/") === hash) { route(); return; }
    location.hash = hash;
  }

  async function route() {
    const hash = location.hash || "#/";
    if (hash === "#/setup") { await showSetup(); return; }
    const m = /^#\/c\/([^/?#]+)/.exec(hash);
    if (m) { showTable(decodeURIComponent(m[1])); return; }
    if (!S.config) {
      try { S.config = await api("/api/config"); } catch (err) { banner("Cannot reach the server: " + err.message, "error"); return; }
    }
    if (!S.config.hasApiKey && !S.config.hasClaudeLogin && !sessionStorage.getItem("skipSetup")) { await showSetup(); return; }
    await showPicker();
  }

  // ---------------------------------------------------------------- setup

  async function showSetup() {
    showScreen("setup");
    try { S.config = await api("/api/config"); } catch (err) { banner("Cannot reach the server: " + err.message, "error"); return; }
    $("#setup-login-status").textContent = S.config.hasClaudeLogin
      ? "A Claude Code login was found on this machine."
      : "No Claude Code login found. Run `claude` in a terminal and sign in, then reload.";
    $("#setup-key-status").textContent = S.config.hasApiKey ? "An API key is configured (from the environment or the config file)." : "No API key configured.";
  }

  $("#form-apikey").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("#input-apikey");
    const key = input.value.trim();
    if (!key) return;
    try {
      S.config = await postJson("/api/config", { anthropicApiKey: key });
      input.value = "";
      $("#setup-key-status").textContent = "Saved.";
      banner("API key saved.", "ok", 2500);
      go("#/");
    } catch (err) {
      $("#setup-key-status").textContent = "Could not save: " + err.message;
    }
  });
  $("#setup-continue").addEventListener("click", (e) => {
    e.preventDefault();
    sessionStorage.setItem("skipSetup", "1");
    go("#/");
  });
  $("#btn-settings").addEventListener("click", () => go("#/setup"));

  // --------------------------------------------------------------- picker

  function fillSelect(select, items) {
    select.innerHTML = "";
    select.appendChild(new Option("Surprise me", ""));
    for (const it of items) select.appendChild(new Option(it, it.toLowerCase()));
  }
  fillSelect($("select[name=hcSpecies]"), SPECIES);
  fillSelect($("select[name=hcClass]"), CLASSES);
  fillSelect($("select[name=hcBackground]"), BACKGROUNDS);

  const form = $("#form-campaign");
  function syncFormVisibility() {
    const mode = form.elements.mode.value;
    const quick = form.elements.quick.value;
    for (const n of form.querySelectorAll(".player-only")) n.classList.toggle("hidden", mode !== "agent-dm");
    $("#library-section").classList.toggle("hidden", quick !== "library");
    $("#own-section").classList.toggle("hidden", quick !== "own");
  }
  form.addEventListener("change", syncFormVisibility);

  function renderLibrary() {
    const lib = S.library || { campaigns: [], characters: [] };
    const cs = $("#library-campaigns");
    cs.innerHTML = "";
    for (const c of lib.campaigns) {
      const b = el("button", "lcard" + (S.libCampaign === c.slug ? " on" : ""));
      b.type = "button";
      b.appendChild(el("span", "lname", c.name));
      b.appendChild(el("span", "lmeta", "Level " + c.level));
      b.appendChild(el("span", "lblurb", c.blurb));
      b.addEventListener("click", () => { S.libCampaign = S.libCampaign === c.slug ? null : c.slug; renderLibrary(); });
      cs.appendChild(b);
    }
    const ch = $("#library-characters");
    ch.innerHTML = "";
    for (const c of lib.characters) {
      const b = el("button", "lcard" + (S.libCharacter === c.id ? " on" : ""));
      b.type = "button";
      b.appendChild(el("span", "lname", c.name));
      b.appendChild(el("span", "lmeta", [c.species, c.class, c.background].filter(Boolean).join(" / ")));
      b.appendChild(el("span", "lblurb", c.blurb));
      b.addEventListener("click", () => { S.libCharacter = S.libCharacter === c.id ? null : c.id; renderLibrary(); });
      ch.appendChild(b);
    }
    $("#library-status").textContent = lib.campaigns.length || lib.characters.length
      ? "Pick a campaign and, as a player, a character. Leave either unselected and the worldbuilder or scribe will fill it in."
      : "The library is empty; switch to Build my own.";
  }

  async function showPicker() {
    showScreen("picker");
    syncFormVisibility();
    const [campaigns, library] = await Promise.all([
      api("/api/campaigns").catch((err) => { banner("Could not load campaigns: " + err.message, "error", 4000); return []; }),
      api("/api/library").catch(() => ({ campaigns: [], characters: [] })),
    ]);
    S.library = library;
    renderLibrary();
    const list = $("#campaign-list");
    list.innerHTML = "";
    $("#campaign-empty").classList.toggle("hidden", campaigns.length > 0);
    for (const c of campaigns) {
      const li = el("li");
      const a = el("a");
      a.href = "#/c/" + encodeURIComponent(c.slug);
      a.appendChild(el("span", "name", c.name));
      a.appendChild(el("span", "badge " + (c.mode === "human-dm" ? "dm" : "player"), c.mode === "human-dm" ? "you DM" : "you play"));
      const d = new Date(c.createdAt);
      a.appendChild(el("span", "meta", isNaN(d) ? c.createdAt : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })));
      li.appendChild(a);
      list.appendChild(li);
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = form.elements;
    const status = $("#campaign-status");
    const mode = f.mode.value;
    const quick = f.quick.value;
    const body = {
      name: f.name.value.trim(),
      mode,
      partySize: Number(f.partySize.value),
      libraryParty: f.libraryParty.checked,
    };
    if (f.level.value) body.level = Number(f.level.value);
    if (quick === "library") {
      if (S.libCampaign) body.libraryCampaign = S.libCampaign;
      if (mode === "agent-dm" && S.libCharacter) body.libraryCharacter = S.libCharacter;
    } else {
      const prompt = f.prompt.value.trim();
      if (prompt) body.prompt = prompt;
      if (mode === "agent-dm") {
        body.humanCharacter = {
          name: f.hcName.value.trim() || undefined,
          species: f.hcSpecies.value || undefined,
          class: f.hcClass.value || undefined,
          background: f.hcBackground.value || undefined,
          wishes: f.hcWishes.value.trim() || undefined,
        };
      }
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    status.textContent = "Creating campaign and building the party...";
    try {
      const { slug } = await postJson("/api/campaigns", body);
      status.textContent = "";
      form.reset();
      S.libCampaign = null;
      S.libCharacter = null;
      syncFormVisibility();
      renderLibrary();
      go("#/c/" + encodeURIComponent(slug));
    } catch (err) {
      status.textContent = "Failed: " + err.message;
    } finally {
      btn.disabled = false;
    }
  });

  // ---------------------------------------------------------------- table

  /** Resolve a `from` value to a roster id. Transcript lines may carry a display name instead of an id. */
  function seatId(from) {
    if (S.panes.has(from)) return from;
    const r = S.roster.find((x) => x.name === from);
    return r ? r.id : from;
  }

  /** The engine labels the human's own lines "human" even when the roster seat is the character id (or "dm"). */
  function isHumanFrom(from) {
    return from === "human" || (S.humanSeat !== null && seatId(from) === S.humanSeat);
  }

  function seatName(id) {
    const r = S.roster.find((x) => x.id === id);
    if (r) return r.name;
    if (id === "coordinator") return "Table";
    if (id === "dm") return "Dungeon Master";
    if (id === "human") return "You";
    return id;
  }

  function paneFor(seat) {
    return S.panes.get(seatId(seat)) || S.panes.get("coordinator");
  }

  function nearBottom(node) {
    return node.scrollHeight - node.scrollTop - node.clientHeight < 48;
  }

  /** Scroll to the bottom if the reader was already there; otherwise show the "new" pill instead of yanking. */
  function settle(pane, stick) {
    if (stick) { pane.messages.scrollTop = pane.messages.scrollHeight; pane.jump.classList.add("hidden"); }
    else if (pane.messages.scrollHeight > pane.messages.clientHeight) pane.jump.classList.remove("hidden");
  }

  function appendToPane(pane, node) {
    const stick = nearBottom(pane.messages);
    pane.messages.appendChild(node);
    settle(pane, stick);
    if (pane.el.classList.contains("helper") && pane.el.classList.contains("collapsed")) {
      pane.count++;
      pane.caret.textContent = "▸ " + pane.count;
    }
  }

  function makeMessage(opts) {
    const msg = el("div", "msg" + (opts.kind === "system" ? " system" : "") + (opts.kind === "tool" ? " tool" : "") + (opts.mine ? " mine" : "") + (opts.error ? " error" : "") + (opts.live ? " live" : ""));
    if (opts.kind !== "tool" && opts.kind !== "system" && opts.from) {
      msg.appendChild(el("div", "from", opts.from + (opts.ts ? "  " + new Date(opts.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "")));
    }
    const body = el("div", "body");
    if (opts.kind === "tool" || opts.kind === "system") body.textContent = opts.text;
    else body.innerHTML = renderMd(opts.text);
    msg.appendChild(body);
    return msg;
  }

  function addMessage(seat, opts) {
    const pane = paneFor(seat);
    if (!pane) return null;
    const node = makeMessage(opts);
    appendToPane(pane, node);
    return node;
  }

  function addHumanMessage(text, targets, ts) {
    const label = S.humanSeat ? seatName(S.humanSeat) : "You";
    const seen = new Set();
    const add = (seat, suffix) => {
      const pane = paneFor(seat);
      if (!pane || seen.has(pane)) return;
      seen.add(pane);
      appendToPane(pane, makeMessage({ from: label + (suffix || ""), text, kind: "text", mine: true, ts }));
    };
    add("coordinator");
    if (S.humanSeat) add(S.humanSeat);
    for (const t of targets || []) add(t, " (to " + seatName(t) + ")");
  }

  function setStatus(seat, st, detail) {
    const pane = S.panes.get(seat);
    if (!pane) return;
    pane.status.className = "status " + st;
    pane.statusText.textContent = st === "idle" ? "" : st === "tool" ? "tool" + (detail ? ": " + detail : "") : "thinking" + (detail ? ": " + detail : "");
    pane.status.title = detail || st;
  }

  function hpText(sheet) {
    if (!sheet || !sheet.hp) return "";
    return "HP " + sheet.hp.current + "/" + sheet.hp.max + (sheet.hp.temp ? " +" + sheet.hp.temp : "");
  }

  function buildPane(entry) {
    const isHuman = entry.controller === "human";
    const pane = { id: entry.id, el: el("div", "pane " + entry.role + (isHuman ? " human" : "")), count: 0 };
    const head = el("div", "pane-head");
    head.appendChild(el("span", "name", entry.name));
    head.appendChild(el("span", "badge " + (isHuman ? "human" : entry.role), isHuman ? "you" : entry.role === "coordinator" ? "script" : entry.role === "helper" ? "helper" : entry.role));
    pane.hp = el("span", "hp");
    if (entry.role === "player") head.appendChild(pane.hp);
    pane.status = el("span", "status idle");
    pane.status.appendChild(el("span", "dot"));
    pane.statusText = el("span");
    pane.status.appendChild(pane.statusText);
    head.appendChild(pane.status);
    if (entry.role === "helper") {
      pane.caret = el("span", "caret", "▸");
      head.appendChild(pane.caret);
      pane.el.classList.add("collapsed");
      head.addEventListener("click", () => {
        const collapsed = pane.el.classList.toggle("collapsed");
        pane.count = 0;
        pane.caret.textContent = collapsed ? "▸" : "▾";
        if (!collapsed) pane.messages.scrollTop = pane.messages.scrollHeight;
      });
    }
    pane.el.appendChild(head);
    pane.sub = el("div", "pane-sub");
    pane.el.appendChild(pane.sub);
    const body = el("div", "pane-body");
    pane.messages = el("div", "messages");
    body.appendChild(pane.messages);
    pane.jump = el("button", "jump hidden", "↓ New messages");
    pane.jump.type = "button";
    pane.jump.addEventListener("click", () => settle(pane, true));
    body.appendChild(pane.jump);
    pane.messages.addEventListener("scroll", () => { if (nearBottom(pane.messages)) pane.jump.classList.add("hidden"); });
    pane.el.appendChild(body);
    return pane;
  }

  function buildPanes() {
    const root = $("#panes");
    root.innerHTML = "";
    S.panes.clear();
    S.live.clear();
    S.settled.clear();
    const roster = S.roster.slice();
    if (!roster.some((r) => r.role === "coordinator")) roster.unshift({ id: "coordinator", name: "Table", role: "coordinator", controller: "agent" });
    const order = { coordinator: 0, dm: 1, player: 2, helper: 3 };
    roster.sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9));
    // Main seats share a grid; helper panes sit in their own row below it so a collapsed helper costs one header, not a grid row.
    const grid = el("div", "grid");
    root.appendChild(grid);
    let helperRow = null;
    for (const entry of roster) {
      const pane = buildPane(entry);
      S.panes.set(entry.id, pane);
      if (entry.role === "helper") {
        if (!helperRow) { helperRow = el("div", "helper-row"); root.appendChild(helperRow); }
        helperRow.appendChild(pane.el);
      } else grid.appendChild(pane.el);
      if (entry.role === "player") pane.hp.textContent = hpText(S.sheets.get(entry.id));
    }
  }

  function renderStateSub() {
    const pane = S.panes.get("coordinator");
    if (!pane) return;
    const st = S.gameState;
    pane.sub.innerHTML = "";
    if (!st) return;
    const bits = [];
    if (st.scene) bits.push(st.scene);
    if (st.location) bits.push(st.location);
    if (st.inGameTime) bits.push(st.inGameTime);
    if (bits.length) pane.sub.appendChild(el("div", "", bits.join("  ·  ")));
    if (st.inCombat && st.initiative && st.initiative.length) {
      const line = el("div", "init");
      line.appendChild(el("span", "", "Round " + st.round + ":  "));
      st.initiative.forEach((e, i) => {
        const s = el("span", i === st.activeIndex ? "active" : "", e.name + " " + e.initiative + (e.hp !== undefined ? " (" + e.hp + (e.maxHp !== undefined ? "/" + e.maxHp : "") + ")" : ""));
        line.appendChild(s);
        if (i < st.initiative.length - 1) line.appendChild(el("span", "", "  →  "));
      });
      pane.sub.appendChild(line);
    }
  }

  function buildChips() {
    const root = $("#to-chips");
    root.innerHTML = "";
    const candidates = [{ id: "coordinator", name: "Table", role: "coordinator" }].concat(
      S.roster.filter((r) => r.role !== "coordinator" && r.role !== "helper" && r.controller !== "human"),
    );
    const ids = new Set(candidates.map((c) => c.id));
    for (const id of [...S.to]) if (!ids.has(id)) S.to.delete(id);
    if (!S.to.size) S.to.add("coordinator");
    for (const c of candidates) {
      const chip = el("button", "chip " + c.role + (S.to.has(c.id) ? " on" : ""), c.name);
      chip.type = "button";
      chip.addEventListener("click", () => {
        if (c.id === "coordinator") { S.to = new Set(["coordinator"]); }
        else {
          S.to.delete("coordinator");
          if (S.to.has(c.id)) S.to.delete(c.id); else S.to.add(c.id);
          if (!S.to.size) S.to.add("coordinator");
        }
        buildChips();
      });
      root.appendChild(chip);
    }
    const t = [...S.to].filter((x) => x !== "coordinator");
    $("#composer").placeholder = t.length
      ? "Privately to " + t.map(seatName).join(", ") + ". Enter sends, Shift+Enter for a new line."
      : "Say something to the table. Enter sends, Shift+Enter for a new line, Ctrl+K to focus.";
  }

  function renderLog(log) {
    for (const line of log || []) {
      const kind = line.kind || "text";
      if (kind === "text" && isHumanFrom(line.from)) { addHumanMessage(line.text, [], line.ts); continue; }
      addMessage(line.from, { from: seatName(seatId(line.from)), text: line.text, kind, ts: line.ts });
    }
    for (const pane of S.panes.values()) settle(pane, true);
  }

  function applySnapshot(snap) {
    S.campaign = snap.campaign;
    S.gameState = snap.state;
    S.roster = snap.roster || [];
    S.sheets = new Map((snap.sheets || []).map((s) => [s.id, s]));
    const human = S.roster.find((r) => r.controller === "human");
    S.humanSeat = human ? human.id : null;
    $("#topbar-title").textContent = snap.campaign ? snap.campaign.name + "  ·  " + (snap.campaign.mode === "human-dm" ? "you are the DM" : "you are a player") : S.slug;
    document.title = (snap.campaign ? snap.campaign.name : S.slug) + " - Tabletop Agents";
    buildPanes();
    renderStateSub();
    buildChips();
    buildTabs();
    renderLog(snap.log);
    loadWorld();
  }

  // ---------------------------------------------------------------- socket

  function connect() {
    if (!S.wantSocket || !S.slug) return;
    clearTimeout(S.reconnectTimer);
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(proto + "//" + location.host + "/ws?campaign=" + encodeURIComponent(S.slug));
    S.ws = ws;
    ws.addEventListener("open", () => {
      if (S.reconnectDelay > 500) banner("Reconnected.", "ok", 1500);
      S.reconnectDelay = 500;
    });
    ws.addEventListener("message", (e) => {
      let ev;
      try { ev = JSON.parse(e.data); } catch { return; }
      handleEvent(ev);
    });
    ws.addEventListener("close", (e) => {
      if (S.ws !== ws) return;
      S.ws = null;
      for (const seat of S.panes.keys()) setStatus(seat, "idle");
      if (!S.wantSocket) return;
      if (e.code === 1011) {
        // The server could not start the engine for this campaign; retrying would just repeat the failure.
        S.wantSocket = false;
        banner("The game engine could not start for this campaign. Check the server log, then reload to try again.", "error");
        return;
      }
      banner("Connection lost. Reconnecting…", "");
      S.reconnectTimer = setTimeout(connect, S.reconnectDelay);
      S.reconnectDelay = Math.min(S.reconnectDelay * 2, 5000);
    });
    ws.addEventListener("error", () => { /* close follows */ });
  }

  function disconnect() {
    S.wantSocket = false;
    clearTimeout(S.reconnectTimer);
    if (S.ws) { const ws = S.ws; S.ws = null; ws.close(); }
  }

  function sendCommand(cmd) {
    if (!S.ws || S.ws.readyState !== WebSocket.OPEN) { banner("Not connected.", "error", 2000); return false; }
    S.ws.send(JSON.stringify(cmd));
    return true;
  }

  function handleEvent(ev) {
    switch (ev.type) {
      case "ready":
        banner(null);
        applySnapshot(ev.snapshot);
        break;
      case "stream": {
        if (typeof ev.delta !== "string" || !ev.delta) break;
        const pane = paneFor(ev.from);
        if (!pane) break;
        let live = S.live.get(ev.from);
        if (!live) {
          live = { text: "", node: makeMessage({ from: seatName(seatId(ev.from)), text: "", kind: "text", live: true, ts: Date.now() }) };
          appendToPane(pane, live.node);
          S.live.set(ev.from, live);
        }
        live.text += ev.delta;
        const stick = nearBottom(pane.messages);
        $(".body", live.node).innerHTML = renderMd(live.text);
        settle(pane, stick);
        break;
      }
      case "message": {
        if (typeof ev.text !== "string") break;
        if (ev.kind !== "system" && isHumanFrom(ev.from)) {
          const idx = S.pendingEcho.findIndex((p) => p.text === ev.text);
          if (idx >= 0) { S.pendingEcho.splice(idx, 1); break; }
          addHumanMessage(ev.text, [], ev.ts);
          break;
        }
        // Finish the live bubble this text was streamed into (or one that an "idle" status already closed with the same text).
        const live = ev.kind === "text" ? S.live.get(ev.from) || S.settled.get(ev.from) : null;
        S.settled.delete(ev.from);
        if (live && (S.live.has(ev.from) || live.text === ev.text)) {
          S.live.delete(ev.from);
          live.node.classList.remove("live");
          const pane = paneFor(ev.from);
          const stick = nearBottom(pane.messages);
          $(".body", live.node).innerHTML = renderMd(ev.text);
          settle(pane, stick);
        } else {
          addMessage(ev.from, { from: seatName(seatId(ev.from)), text: ev.text, kind: ev.kind, ts: ev.ts });
        }
        break;
      }
      case "status":
        setStatus(seatId(ev.from), ev.state, ev.detail);
        if (ev.state === "idle") {
          const live = S.live.get(ev.from);
          if (live && live.text) { live.node.classList.remove("live"); S.live.delete(ev.from); S.settled.set(ev.from, live); }
        }
        break;
      case "sheet": {
        if (!ev.sheet || !ev.sheet.id) break;
        const isNew = !S.sheets.has(ev.sheet.id);
        S.sheets.set(ev.sheet.id, ev.sheet);
        const pane = S.panes.get(ev.sheet.id);
        if (pane) pane.hp.textContent = hpText(ev.sheet);
        if (isNew) buildTabs();
        else if (S.activeTab === ev.sheet.id) renderSheet(ev.sheet);
        break;
      }
      case "state":
        S.gameState = ev.state;
        renderStateSub();
        loadWorld();
        break;
      case "turn_end":
        // The engine reports the session's running total, so show it rather than summing.
        S.cost = Number(ev.costUsd) || S.cost;
        $("#cost").textContent = "$" + S.cost.toFixed(2) + " session";
        for (const [seat, live] of S.live) { live.node.classList.remove("live"); S.live.delete(seat); }
        S.settled.clear();
        S.pendingEcho.length = 0;
        for (const seat of S.panes.keys()) setStatus(seat, "idle");
        break;
      case "error":
        banner(ev.message, "error", 6000);
        addMessage("coordinator", { from: "error", text: ev.message, kind: "text", error: true, ts: Date.now() });
        break;
      default:
        break;
    }
  }

  function showTable(slug) {
    const changed = S.slug !== slug;
    S.slug = slug;
    showScreen("table");
    if (changed) {
      $("#panes").innerHTML = "";
      S.panes.clear();
      S.cost = 0;
      $("#cost").textContent = "$0.00 session";
      S.to = new Set(["coordinator"]);
      S.activeTab = null;
      S.world = "";
    }
    $("#topbar-title").textContent = slug;
    disconnect();
    S.wantSocket = true;
    S.reconnectDelay = 500;
    connect();
    setTimeout(() => $("#composer").focus(), 50);
  }

  // -------------------------------------------------------------- composer

  const composer = $("#composer");
  function send() {
    const text = composer.value.trim();
    if (!text) return;
    const targets = [...S.to].filter((x) => x !== "coordinator");
    const cmd = { type: "say", text };
    if (targets.length) cmd.to = targets.length === 1 ? targets[0] : targets;
    if (!sendCommand(cmd)) return;
    S.pendingEcho.push({ text });
    addHumanMessage(text, targets, Date.now());
    composer.value = "";
  }
  $("#btn-send").addEventListener("click", send);
  $("#btn-stop").addEventListener("click", () => sendCommand({ type: "interrupt" }));
  composer.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && document.body.classList.contains("on-table")) {
      e.preventDefault();
      composer.focus();
    }
    if (e.key === "Escape" && document.body.classList.contains("sidebar-open")) document.body.classList.remove("sidebar-open");
  });

  // --------------------------------------------------------------- sidebar

  $("#btn-sheets").addEventListener("click", () => document.body.classList.toggle("sidebar-open"));
  $("#btn-sidebar-close").addEventListener("click", () => document.body.classList.remove("sidebar-open"));

  function buildTabs() {
    const root = $("#sheet-tabs");
    root.innerHTML = "";
    const ids = [...S.sheets.keys()];
    const human = S.humanSeat && S.sheets.has(S.humanSeat) ? S.humanSeat : null;
    if (human) { ids.splice(ids.indexOf(human), 1); ids.unshift(human); }
    if (!S.activeTab || (S.activeTab !== "world" && !S.sheets.has(S.activeTab))) S.activeTab = human || ids[0] || "world";
    for (const id of ids) {
      const s = S.sheets.get(id);
      const t = el("button", "tab" + (S.activeTab === id ? " active" : ""), s.name + (id === S.humanSeat ? " (you)" : ""));
      t.type = "button";
      t.addEventListener("click", () => { S.activeTab = id; buildTabs(); });
      root.appendChild(t);
    }
    const w = el("button", "tab" + (S.activeTab === "world" ? " active" : ""), "World");
    w.type = "button";
    w.addEventListener("click", () => { S.activeTab = "world"; buildTabs(); });
    root.appendChild(w);
    renderActiveTab();
  }

  function renderActiveTab() {
    if (S.activeTab === "world") renderWorld();
    else if (S.sheets.has(S.activeTab)) renderSheet(S.sheets.get(S.activeTab));
    else $("#sheet-view").innerHTML = "<p class='muted'>No character sheets yet.</p>";
  }

  async function loadWorld() {
    if (!S.slug) return;
    try {
      const r = await api("/api/campaigns/" + encodeURIComponent(S.slug) + "/world");
      S.world = (r && r.text) || "";
    } catch { S.world = ""; }
    if (S.activeTab === "world") renderWorld();
  }

  function renderWorld() {
    const v = $("#sheet-view");
    v.innerHTML = S.world.trim()
      ? "<div class='world'>" + renderMd(S.world) + "</div>"
      : "<p class='muted'>The world has not been written yet. The worldbuilder fills this in when the campaign starts.</p>";
  }

  const mod = (score) => Math.floor((score - 10) / 2);
  const fmt = (n) => (n >= 0 ? "+" : "") + n;
  const title = (s) => String(s || "").replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  function renderSheet(sheet) {
    const v = $("#sheet-view");
    v.innerHTML = "";
    const derived = sheet.derived || {};
    const level = derived.level || (sheet.classes || []).reduce((a, c) => a + (c.level || 0), 0) || 1;
    const prof = derived.proficiencyBonus || 2 + Math.floor((level - 1) / 4);
    const ab = sheet.abilities || {};
    const ac = sheet.acOverride ?? derived.ac;
    const h = (tag, cls, html) => { const n = el(tag, cls); if (html !== undefined) n.innerHTML = html; return n; };

    v.appendChild(el("h2", "", sheet.name));
    const classes = (sheet.classes || []).map((c) => title(c.class) + " " + c.level + (c.subclass ? " (" + title(c.subclass) + ")" : "")).join(" / ");
    const who = [title(sheet.species) + (sheet.lineage ? " (" + title(sheet.lineage) + ")" : ""), classes, title(sheet.background), sheet.alignment];
    if (sheet.size && sheet.size !== "medium") who.push(title(sheet.size));
    if (sheet.controller === "agent" && sheet.model) who.push("played by " + sheet.model);
    v.appendChild(el("div", "subtitle", who.filter(Boolean).join("  ·  ")));

    // HP
    const hp = sheet.hp || { max: 1, current: 0, temp: 0 };
    const pct = hp.max > 0 ? Math.max(0, Math.min(100, (hp.current / hp.max) * 100)) : 0;
    const bar = el("div", "hpbar" + (pct <= 25 ? " critical" : pct <= 50 ? " low" : ""));
    const fill = el("div");
    fill.style.width = pct + "%";
    bar.appendChild(fill);
    v.appendChild(bar);
    const hpline = el("div", "hpline");
    hpline.appendChild(el("span", "", "HP " + hp.current + " / " + hp.max + (hp.temp ? "  (+" + hp.temp + " temp)" : "")));
    const flags = [];
    if (sheet.heroicInspiration) flags.push("Heroic Inspiration");
    if (sheet.exhaustion) flags.push("Exhaustion " + sheet.exhaustion);
    if (sheet.conditions && sheet.conditions.length) flags.push(sheet.conditions.map(title).join(", "));
    if (hp.current <= 0 && sheet.deathSaves) flags.push("Death saves " + sheet.deathSaves.successes + "S/" + sheet.deathSaves.failures + "F");
    hpline.appendChild(el("span", "muted", flags.join("  ·  ")));
    v.appendChild(hpline);

    // Core stats
    const stats = el("div", "stats");
    const stat = (label, value, tip) => { const d = el("div", "stat"); d.appendChild(el("div", "label", label)); d.appendChild(el("div", "value", String(value))); if (tip) d.title = tip; stats.appendChild(d); };
    stat("AC", ac !== undefined ? ac : "see sheet", derived.acSource);
    stat("Prof", fmt(prof));
    stat("Init", fmt(derived.initiative ?? mod(ab.dex ?? 10)));
    stat("Speed", (derived.speed ?? sheet.speed ?? 30) + " ft" + (derived.speed !== undefined && derived.speed !== sheet.speed ? " (base " + sheet.speed + ")" : ""));
    stat("Level", level + (sheet.xp ? " (" + sheet.xp + " xp)" : ""));
    stat("Hit dice", (sheet.hitDice || []).map((d) => (d.total - d.used) + "/" + d.total + "d" + d.die).join(" ") || "—");
    v.appendChild(stats);

    // Abilities
    v.appendChild(el("h3", "", "Abilities"));
    const abil = el("div", "abilities");
    const saves = new Set((sheet.proficiencies && sheet.proficiencies.saves) || []);
    for (const a of ABILITIES) {
      const score = ab[a] ?? 10;
      const save = (derived.saves && derived.saves[a]) ?? (mod(score) + (saves.has(a) ? prof : 0));
      const d = el("div", "ability" + (saves.has(a) ? " save" : ""));
      d.title = (saves.has(a) ? "Saving throw (proficient) " : "Saving throw ") + fmt(save);
      d.appendChild(el("div", "label", a));
      d.appendChild(el("div", "mod", fmt((derived.abilityMods && derived.abilityMods[a]) ?? mod(score))));
      d.appendChild(el("div", "score", String(score)));
      abil.appendChild(d);
    }
    v.appendChild(abil);

    // Skills
    v.appendChild(el("h3", "", "Skills"));
    const p = sheet.proficiencies || {};
    const profSkills = new Set(p.skills || []);
    const expSkills = new Set(p.expertise || []);
    const skillBonus = (key, a) => (derived.skills && derived.skills[key]) ?? (mod(ab[a] ?? 10) + (expSkills.has(key) ? prof * 2 : profSkills.has(key) ? prof : 0));
    const skills = el("div", "skills");
    for (const [key, label, a] of SKILLS) {
      const cls = expSkills.has(key) ? "exp" : profSkills.has(key) ? "prof" : "none";
      const row = el("div", cls);
      row.appendChild(el("span", "", (expSkills.has(key) ? "★ " : profSkills.has(key) ? "● " : "○ ") + label));
      row.appendChild(el("span", "bonus", fmt(skillBonus(key, a))));
      skills.appendChild(row);
    }
    v.appendChild(skills);
    const passive = derived.passive || {};
    const passiveLine = ["Passive Perception " + (passive.perception ?? 10 + skillBonus("perception", "wis"))];
    if (passive.investigation !== undefined) passiveLine.push("Investigation " + passive.investigation);
    if (passive.insight !== undefined) passiveLine.push("Insight " + passive.insight);
    v.appendChild(el("div", "muted small", passiveLine.join("  ·  ")));

    // Attacks (only the engine computes these)
    if (derived.attacks && derived.attacks.length) {
      v.appendChild(el("h3", "", "Attacks"));
      const table = el("table", "attacks");
      for (const a of derived.attacks) {
        const tr = el("tr");
        const nameCell = el("td", "", a.name || title(a.index));
        if (a.mastery) nameCell.appendChild(el("span", "fsrc", a.mastery));
        tr.appendChild(nameCell);
        tr.appendChild(el("td", "bonus", a.toHit !== undefined ? String(a.toHit) : fmt(a.toHitBonus || 0)));
        tr.appendChild(el("td", "", a.damage + (a.versatileDamage ? " (" + a.versatileDamage + " 2H)" : "")));
        tr.appendChild(el("td", "muted", [a.range, (a.properties || []).join(", ")].filter(Boolean).join("  ")));
        table.appendChild(tr);
      }
      v.appendChild(table);
    }

    // Spellcasting
    if (sheet.spellcasting) {
      const sc = sheet.spellcasting;
      const scMod = mod(ab[sc.ability] ?? 10);
      v.appendChild(el("h3", "", "Spellcasting (" + String(sc.ability || "?").toUpperCase() + ")"));
      const dc = derived.spellSaveDc ?? (8 + prof + scMod);
      const atk = derived.spellAttackBonus ?? (prof + scMod);
      v.appendChild(el("div", "small", "Spell save DC " + dc + "  ·  Spell attack " + fmt(atk) + (sc.concentratingOn ? "  ·  Concentrating on " + title(sc.concentratingOn) : "")));
      const slots = el("div", "slots");
      for (const lvl of Object.keys(sc.slots || {}).sort()) {
        const s = sc.slots[lvl];
        const d = h("span", "slot", "L" + lvl + " " + "<b>" + (s.max - s.used) + "</b><span class='used'>/" + s.max + "</span>");
        slots.appendChild(d);
      }
      if (sc.pactSlots) slots.appendChild(h("span", "slot", "Pact L" + sc.pactSlots.level + " <b>" + (sc.pactSlots.max - sc.pactSlots.used) + "</b><span class='used'>/" + sc.pactSlots.max + "</span>"));
      if (slots.childNodes.length) v.appendChild(slots);
      const kv = el("dl", "kv");
      const pair = (k, arr) => { if (arr && arr.length) { kv.appendChild(el("dt", "", k)); kv.appendChild(el("dd", "", arr.map(title).join(", "))); } };
      pair("Cantrips", sc.cantrips);
      pair("Prepared", sc.prepared);
      pair("Always", sc.alwaysPrepared);
      v.appendChild(kv);
    }

    // Features
    const feats = sheet.features || [];
    if (feats.length || (sheet.feats && sheet.feats.length)) {
      v.appendChild(el("h3", "", "Features"));
      for (const f of feats) {
        const d = el("div", "feature");
        const line = el("div");
        line.appendChild(el("span", "fname", f.name));
        line.appendChild(el("span", "fsrc", f.source));
        if (f.uses) line.appendChild(el("span", "fuses", (f.uses.max - (f.uses.used || 0)) + "/" + f.uses.max + " (" + title(f.uses.recharge) + ")"));
        d.appendChild(line);
        d.appendChild(el("div", "fdesc", f.description));
        v.appendChild(d);
      }
      if (sheet.feats && sheet.feats.length) {
        const pills = el("div", "pills");
        for (const f of sheet.feats) pills.appendChild(el("span", "pill", title(f)));
        v.appendChild(pills);
      }
    }

    // Equipment
    v.appendChild(el("h3", "", "Equipment"));
    const eq = el("div", "pills");
    for (const it of sheet.equipment || []) {
      const pill = el("span", "pill" + (it.equipped ? " equipped" : "") + (it.attuned ? " attuned" : ""), it.name + (it.quantity > 1 ? " ×" + it.quantity : ""));
      if (it.notes) pill.title = it.notes;
      eq.appendChild(pill);
    }
    if (!eq.childNodes.length) eq.appendChild(el("span", "muted", "Nothing carried."));
    v.appendChild(eq);
    const coins = sheet.coins || {};
    const coinStr = ["pp", "gp", "ep", "sp", "cp"].filter((c) => coins[c]).map((c) => coins[c] + " " + c).join("  ");
    if (coinStr) v.appendChild(el("div", "muted small", coinStr));
    if (sheet.weaponMasteries && sheet.weaponMasteries.length) v.appendChild(el("div", "small", "Weapon mastery: " + sheet.weaponMasteries.map(title).join(", ")));

    // Proficiencies
    v.appendChild(el("h3", "", "Proficiencies"));
    const pk = el("dl", "kv");
    const prow = (k, arr) => { if (arr && arr.length) { pk.appendChild(el("dt", "", k)); pk.appendChild(el("dd", "", arr.map(title).join(", "))); } };
    prow("Saves", p.saves);
    prow("Armor", p.armor);
    prow("Weapons", p.weapons);
    prow("Tools", p.tools);
    prow("Languages", p.languages);
    v.appendChild(pk);

    // Personality
    const per = sheet.personality || {};
    const hasPer = ["traits", "ideals", "bonds", "flaws", "goals", "secrets"].some((k) => per[k] && per[k].length) || per.appearance || per.backstory || per.voice;
    if (hasPer) {
      v.appendChild(el("h3", "", "Personality"));
      if (per.appearance) v.appendChild(el("p", "prose", per.appearance));
      const plist = (label, arr) => {
        if (!arr || !arr.length) return;
        v.appendChild(el("div", "small muted", label));
        const ul = el("ul", "plist");
        for (const x of arr) ul.appendChild(el("li", "", x));
        v.appendChild(ul);
      };
      plist("Traits", per.traits);
      plist("Ideals", per.ideals);
      plist("Bonds", per.bonds);
      plist("Flaws", per.flaws);
      plist("Goals", per.goals);
      if (sheet.id === S.humanSeat || sheet.controller === "human") plist("Secrets", per.secrets);
      if (per.backstory) { v.appendChild(el("div", "small muted", "Backstory")); v.appendChild(el("p", "prose", per.backstory)); }
      if (per.voice) { v.appendChild(el("div", "small muted", "Voice")); v.appendChild(el("p", "prose", per.voice)); }
    }
    if (sheet.notes) { v.appendChild(el("h3", "", "Notes")); v.appendChild(el("p", "prose", sheet.notes)); }
    if (derived.warnings && derived.warnings.length) {
      v.appendChild(el("h3", "", "Sheet warnings"));
      const ul = el("ul", "plist warn");
      for (const w of derived.warnings) ul.appendChild(el("li", "", w));
      v.appendChild(ul);
    }
  }

  // ----------------------------------------------------------------- boot

  window.addEventListener("hashchange", route);
  route();
})();
