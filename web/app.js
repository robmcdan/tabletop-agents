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

  function readSide() {
    let tab = "chats";
    let rail = false;
    try {
      tab = localStorage.getItem("tt.sideTab") || "chats";
      rail = localStorage.getItem("tt.sidebar") === "rail";
    } catch { /* private mode */ }
    if (!["chats", "sheets", "world"].includes(tab)) tab = "chats";
    return { tab, rail };
  }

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
    humanSeat: null,
    /** The Table chat feed */
    feed: null,
    /** Private panels keyed by agent seat id (DM and agent-controlled characters) */
    panels: new Map(),
    /** seat id -> { state, detail } for seats that are not idle; rendered as waiting rows */
    status: new Map(),
    /** Composer target: "table" or an agent seat id */
    to: "table",
    toFromMention: false,
    cost: 0,
    side: readSide(),
    activeSheet: null,
    world: "",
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

  /** Eight stable seat colors; the DM is always amber, NPCs a lighter amber, `table` notices are muted. */
  const PALETTE = ["#5b8def", "#3fb6a8", "#a97ddc", "#e0735e", "#8bc34a", "#d8679b", "#6cb8e6", "#bfa48a"];
  const DM_COLOR = "#e0b14a";
  const NPC_COLOR = "#f0d08a";
  const HUMAN_COLOR = "#6aa77b";

  function seatColor(id) {
    if (id === "dm") return DM_COLOR;
    if (id === "table" || id === "coordinator") return "#8b90a0";
    let h = 5381;
    for (const c of String(id)) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  function initials(name) {
    const words = String(name || "?").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    if (words.length === 1) return words[0].slice(0, 1).toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  }

  function seatName(id) {
    const r = S.roster.find((x) => x.id === id);
    if (r) return r.name;
    if (id === "coordinator" || id === "table") return "Table";
    if (id === "dm") return "Dungeon Master";
    if (id === "human") return "You";
    return id;
  }

  /** The engine labels the human's own lines with the human's seat id (character id, "dm" when the human DMs, or "human"). */
  function isMine(speaker) {
    return speaker === "human" || (S.humanSeat !== null && speaker === S.humanSeat);
  }

  /** Transcript label for a seat: "DM", "Table", the character's name. */
  function seatLabel(id) {
    if (id === "dm") return "DM";
    if (id === "coordinator" || id === "table") return "Table";
    return seatName(id);
  }

  /** Transcript label for one line: "DM", "Ada Marsh (widow)", "Bram Holloway", or the human's own name. */
  function lineLabel(line) {
    if (line.npc) return line.speakerName + " (" + (line.kind || "NPC") + ")";
    if (line.speaker === "dm") return "DM";
    return line.speakerName || seatLabel(line.speaker);
  }

  function lineColor(line) {
    if (line.npc) return NPC_COLOR;
    if (isMine(line.speaker)) return HUMAN_COLOR;
    return seatColor(line.speaker);
  }

  const fmtTime = (ts) => {
    if (!ts) return "";
    const d = new Date(ts);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  };

  function makeAvatar(id, name) {
    const a = el("span", "avatar", initials(name));
    a.style.setProperty("--seat", seatColor(id));
    a.title = name;
    return a;
  }

  // ---- feeds: a scrolling transcript, used by the table and each private panel

  function nearBottom(node) {
    return node.scrollHeight - node.scrollTop - node.clientHeight < 48;
  }

  function makeFeed(container, jump, waiting) {
    const feed = { el: container, jump, waiting: waiting || null, atBottom: true };
    container.addEventListener("scroll", () => {
      feed.atBottom = nearBottom(container);
      if (feed.atBottom) jump.classList.add("hidden");
    });
    jump.addEventListener("click", () => settleFeed(feed, true));
    // The header or sidebar changing size shrinks the feed; keep a reader who was at the bottom there.
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => { if (feed.atBottom) container.scrollTop = container.scrollHeight; }).observe(container);
    }
    return feed;
  }

  /** Scroll to the bottom if the reader was already there; otherwise show the "new" pill instead of yanking. */
  function settleFeed(feed, stick) {
    if (stick) { feed.el.scrollTop = feed.el.scrollHeight; feed.atBottom = true; feed.jump.classList.add("hidden"); }
    else if (feed.el.scrollHeight > feed.el.clientHeight) feed.jump.classList.remove("hidden");
  }

  function resetFeed(feed) {
    feed.el.innerHTML = "";
    if (feed.waiting) feed.el.appendChild(feed.waiting);
  }

  /** Append above the waiting rows, which always stay last. */
  function feedAppend(feed, node) {
    const stick = nearBottom(feed.el);
    feed.el.insertBefore(node, feed.waiting);
    settleFeed(feed, stick);
  }

  /** A standing reminder at the top of the transcript of how to type at the table. */
  function addHowToPlay(feed, human) {
    const asDm = human && human.id === "dm";
    const text = asDm
      ? 'You are the DM. Narrate to the table in plain prose; put a creature\'s speech in quotes after its bold name: **Old Harl (innkeeper):** "Not for sale." Pick a player on the left for a private note.'
      : 'How to play: type what you do and what you say, like at a table. Actions plain, speech in quotes: I shake my head. "Not a chance." Table is always your character in the scene; pick DM for out-of-character questions (rules, the world), or a player for a private word.';
    addNotice(feed, text, "howto");
  }

  function addNotice(feed, text, cls, ts) {
    const n = el("div", "notice" + (cls ? " " + cls : ""));
    n.innerHTML = renderMd(text);
    if (ts) n.title = fmtTime(ts);
    feedAppend(feed, n);
  }

  /** One transcript row: `Label: text`. The label opens the seat's private panel when it has one. */
  function addRow(feed, line, clickable) {
    const mine = isMine(line.speaker);
    const row = el("div", "row" + (mine ? " mine" : "") + (line.private ? " private" : ""));
    row.style.setProperty("--seat", lineColor(line));
    const canOpen = clickable && !mine && panelFor(line.speaker);
    const label = el(canOpen ? "button" : "span", "rlabel", lineLabel(line));
    label.title = lineLabel(line) + (line.ts ? "  " + fmtTime(line.ts) : "");
    if (canOpen) {
      label.type = "button";
      label.addEventListener("click", () => openPanel(line.speaker));
    }
    row.appendChild(label);
    const text = el("div", "rtext");
    text.innerHTML = renderMd(line.text);
    row.appendChild(text);
    feedAppend(feed, row);
    return row;
  }

  /** Raw agent output (what a seat said to the coordinator). Dimmed; hidden unless the panel shows agent output. */
  function addRaw(feed, from, text, kind, ts) {
    const n = el("div", "raw" + (kind === "tool" ? " tool" : kind === "system" ? " system" : ""));
    const head = el("div", "rhead");
    head.appendChild(el("span", "rfrom", seatName(from)));
    head.appendChild(el("span", "time", fmtTime(ts)));
    n.appendChild(head);
    const body = el("div", "rbody");
    if (kind === "text") body.innerHTML = renderMd(text); else body.textContent = text;
    n.appendChild(body);
    feedAppend(feed, n);
  }

  // ---- stage header: campaign, scene, initiative, cost

  function renderStageHead() {
    const c = S.campaign;
    $("#stage-name").textContent = c ? c.name : S.slug || "";
    $("#stage-mode").textContent = c ? (c.mode === "human-dm" ? "you are the DM" : "you are a player") : "";
    const st = S.gameState;
    const scene = $("#stage-scene");
    scene.innerHTML = "";
    const init = $("#stage-init");
    init.innerHTML = "";
    init.classList.add("hidden");
    if (!st) return;
    const bits = [st.scene, st.location, st.inGameTime].filter(Boolean);
    bits.forEach((b, i) => {
      if (i) scene.appendChild(el("span", "sep", "·"));
      scene.appendChild(el("span", "", b));
    });
    if (st.inCombat && st.initiative && st.initiative.length) {
      init.classList.remove("hidden");
      init.appendChild(el("span", "round", "Round " + st.round));
      st.initiative.forEach((e, i) => {
        const s = el("span", "init-entry" + (i === st.activeIndex ? " active" : "") + (e.kind === "npc" ? " npc" : ""));
        s.appendChild(el("span", "init-n", String(e.initiative)));
        s.appendChild(el("span", "", e.name));
        if (e.hp !== undefined) s.appendChild(el("span", "init-hp", e.hp + (e.maxHp !== undefined ? "/" + e.maxHp : "")));
        init.appendChild(s);
      });
    }
  }

  // ---- waiting rows: seats still thinking or using a tool, shown below the last line

  const TOOL_HINTS = {
    roll_dice: "rolling dice",
    roll_initiative: "rolling initiative",
    srd_search: "looking up the rules",
    srd_get: "looking up the rules",
    get_character: "reading a sheet",
    update_character: "updating a sheet",
    adjust_hp: "adjusting hit points",
    spend_resource: "spending a resource",
    set_conditions: "updating conditions",
    rest: "resting",
    read_journal: "reading a journal",
    append_journal: "writing a journal",
    read_log: "reading the transcript",
    get_state: "reading the scene",
    update_state: "updating the scene",
    read_dm_notes: "reading notes",
    write_dm_notes: "writing notes",
    generate_character: "building a character",
    level_up: "leveling up",
  };

  function toolHint(detail) {
    if (!detail) return "using a tool";
    const name = String(detail).split(/\s+/)[0].replace(/^mcp__dnd__/, "");
    return TOOL_HINTS[name] || detail;
  }

  function renderWaiting() {
    const box = S.feed.waiting;
    const stick = nearBottom(S.feed.el);
    box.innerHTML = "";
    for (const [seat, st] of S.status) {
      if (!st || st.state === "idle" || isMine(seat)) continue;
      const row = el("div", "row");
      row.style.setProperty("--seat", seatColor(seat));
      row.appendChild(el("span", "rlabel", seatLabel(seat)));
      const text = el("div", "rtext");
      const dots = el("span", "dots");
      for (let i = 0; i < 3; i++) dots.appendChild(el("i"));
      text.appendChild(dots);
      if (st.state === "tool") text.appendChild(el("span", "hint", toolHint(st.detail)));
      else if (st.detail && seat !== "coordinator") text.appendChild(el("span", "hint", st.detail));
      row.appendChild(text);
      box.appendChild(row);
    }
    settleFeed(S.feed, stick);
  }

  function setStatus(seat, state, detail) {
    if (state === "idle") S.status.delete(seat);
    else S.status.set(seat, { state, detail });
    renderWaiting();
    const panel = panelFor(seat);
    if (panel) renderPanelDot(panel);
  }

  function clearStatuses() {
    S.status.clear();
    renderWaiting();
    for (const p of S.panels.values()) renderPanelDot(p);
  }

  // ---- private panels (sidebar > Chats)

  function panelFor(seat) {
    return S.panels.get(seat) || null;
  }

  function isNarrow() {
    return window.matchMedia("(max-width: 999px)").matches;
  }

  /** Whether the reader can see a panel's conversation right now (for unread counting). */
  function panelVisible(panel) {
    if (!panel.open || S.side.tab !== "chats") return false;
    if (isNarrow()) return document.body.classList.contains("sidebar-open");
    return !S.side.rail;
  }

  function renderPanelDot(panel) {
    const st = S.status.get(panel.id);
    const state = st && st.state !== "idle" ? st.state : "idle";
    panel.dot.className = "pdot " + state;
    panel.dot.title = state === "idle" ? "idle" : state === "tool" ? toolHint(st.detail) : "thinking";
  }

  function renderPanelBadge(panel) {
    panel.badge.textContent = panel.unread > 99 ? "99+" : String(panel.unread);
    panel.badge.classList.toggle("hidden", !panel.unread);
  }

  function totalUnread() {
    let n = 0;
    for (const p of S.panels.values()) n += p.unread;
    return n;
  }

  function updateUnreadTotals() {
    const n = totalUnread();
    for (const b of document.querySelectorAll('[data-tab="chats"] .unread')) {
      b.textContent = n > 99 ? "99+" : String(n);
      b.classList.toggle("hidden", !n);
    }
    const drawer = $("#drawer-unread");
    drawer.textContent = n > 99 ? "99+" : String(n);
    drawer.classList.toggle("hidden", !n);
  }

  function markRead(panel) {
    if (!panel.unread) return;
    panel.unread = 0;
    renderPanelBadge(panel);
    updateUnreadTotals();
  }

  function markVisibleRead() {
    for (const p of S.panels.values()) if (panelVisible(p)) markRead(p);
  }

  function setPanelOpen(panel, open) {
    panel.open = open;
    panel.el.classList.toggle("open", open);
    panel.caret.textContent = open ? "▾" : "▸";
    if (open) {
      settleFeed(panel.feed, true);
      if (panelVisible(panel)) markRead(panel);
    }
  }

  function setPanelRaw(panel, on) {
    panel.showRaw = on;
    panel.el.classList.toggle("show-raw", on);
    panel.rawToggle.checked = on;
    settleFeed(panel.feed, true);
  }

  function buildPanel(spec, prev) {
    const panel = {
      id: spec.id,
      name: spec.name,
      open: prev ? prev.open : false,
      showRaw: prev ? prev.showRaw : false,
      unread: prev ? prev.unread : 0,
    };
    panel.el = el("div", "panel" + (spec.role ? " " + spec.role : ""));
    panel.el.style.setProperty("--seat", seatColor(spec.id));

    const head = el("button", "phead");
    head.type = "button";
    head.appendChild(makeAvatar(spec.id, spec.name));
    const names = el("span", "pnames");
    names.appendChild(el("span", "pname", spec.name));
    panel.sub = el("span", "psub", spec.sub || "");
    names.appendChild(panel.sub);
    head.appendChild(names);
    panel.dot = el("span", "pdot idle");
    head.appendChild(panel.dot);
    panel.badge = el("span", "pbadge hidden");
    head.appendChild(panel.badge);
    panel.caret = el("span", "pcaret", "▸");
    head.appendChild(panel.caret);
    head.addEventListener("click", () => setPanelOpen(panel, !panel.open));
    panel.el.appendChild(head);

    const body = el("div", "pbody");
    const wrap = el("div", "pfeed-wrap");
    const feedEl = el("div", "feed pfeed");
    const jump = el("button", "jump hidden", "↓ New");
    jump.type = "button";
    wrap.appendChild(feedEl);
    wrap.appendChild(jump);
    body.appendChild(wrap);
    panel.feed = makeFeed(feedEl, jump);

    const tools = el("label", "ptools");
    panel.rawToggle = el("input");
    panel.rawToggle.type = "checkbox";
    panel.rawToggle.addEventListener("change", () => setPanelRaw(panel, panel.rawToggle.checked));
    tools.appendChild(panel.rawToggle);
    tools.appendChild(el("span", "", "Show agent output"));
    body.appendChild(tools);

    const row = el("div", "pcomposer");
    panel.composer = el("textarea");
    panel.composer.rows = 1;
    panel.composer.placeholder = "Note to " + spec.name + "…";
    panel.composer.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendPanel(panel); }
    });
    panel.composer.addEventListener("input", () => autoGrow(panel.composer, 120));
    const btn = el("button", "btn btn-small", "Send");
    btn.type = "button";
    btn.addEventListener("click", () => sendPanel(panel));
    row.appendChild(panel.composer);
    row.appendChild(btn);
    body.appendChild(row);
    panel.el.appendChild(body);
    setPanelOpen(panel, panel.open);
    setPanelRaw(panel, panel.showRaw);
    renderPanelBadge(panel);
    return panel;
  }

  function sendPanel(panel) {
    const text = panel.composer.value.trim();
    if (!text) return;
    if (!sendCommand({ type: "say", text, to: panel.id })) return;
    panel.composer.value = "";
    autoGrow(panel.composer, 120);
  }

  function hpText(sheet) {
    if (!sheet || !sheet.hp) return "";
    return "HP " + sheet.hp.current + "/" + sheet.hp.max + (sheet.hp.temp ? " +" + sheet.hp.temp : "");
  }

  /** Agent seats the human can address privately: the DM when it is an agent, then each agent-controlled character. */
  function agentSeats() {
    const seats = S.roster.filter((r) => r.controller === "agent" && (r.role === "dm" || r.role === "player") && r.id !== S.humanSeat);
    seats.sort((a, b) => (a.role === "dm" ? 0 : 1) - (b.role === "dm" ? 0 : 1));
    return seats;
  }

  function buildChats() {
    const root = $("#side-chats");
    root.innerHTML = "";
    const prev = new Map(S.panels);
    S.panels.clear();
    const seats = agentSeats();
    for (const r of seats) {
      const panel = buildPanel({ id: r.id, name: r.name, role: r.role, sub: r.role === "player" ? hpText(S.sheets.get(r.id)) : "" }, prev.get(r.id));
      S.panels.set(r.id, panel);
      root.appendChild(panel.el);
    }
    // Helpers (worldbuilder, scribe) and the coordinator never chat with the human: their progress is a
    // waiting row under the transcript and their results arrive as table lines, so they get no panel.
    if (!seats.length) root.appendChild(el("p", "muted small pad", "No agent seats to chat with."));
    for (const p of S.panels.values()) renderPanelDot(p);
    updateUnreadTotals();
  }

  /** Open a seat's private panel from anywhere (label click in the Table). */
  function openPanel(seat) {
    const panel = panelFor(seat);
    if (!panel) return;
    selectTab("chats");
    if (isNarrow()) document.body.classList.add("sidebar-open");
    else setRail(false);
    setPanelOpen(panel, true);
    panel.el.scrollIntoView({ block: "nearest" });
    panel.composer.focus();
  }

  // ---- routing events into feeds

  function onLine(line, fromHistory) {
    if (!line || typeof line.text !== "string") return;
    if (!fromHistory) {
      // The seat has spoken; the coordinator's script produced it, so both stop waiting.
      S.status.delete(line.speaker);
      S.status.delete("coordinator");
      renderWaiting();
      const p = panelFor(line.speaker);
      if (p) renderPanelDot(p);
    }
    if (!line.private) {
      if (line.speaker === "table") addNotice(S.feed, line.text, "", line.ts);
      else addRow(S.feed, line, true);
      return;
    }
    const mine = isMine(line.speaker);
    const other = mine ? line.to : line.speaker;
    const panel = other ? panelFor(other) : null;
    if (!panel) {
      // A private line with no panel to live in (e.g. addressed to an unknown seat): show it on the table, marked private.
      addRow(S.feed, line, true);
      return;
    }
    addRow(panel.feed, line, false);
    if (mine) {
      if (!fromHistory) addNotice(S.feed, "(private note sent to " + seatLabel(other) + ")", "private", line.ts);
      return;
    }
    if (!fromHistory && !panelVisible(panel)) {
      panel.unread++;
      renderPanelBadge(panel);
      updateUnreadTotals();
    }
  }

  function onRaw(ev) {
    if (typeof ev.text !== "string") return;
    if (ev.from === "human" || isMine(ev.from)) return;
    // Only seats with a private panel keep their raw output; helper and coordinator chatter is dropped.
    const panel = panelFor(ev.from);
    if (!panel) return;
    addRaw(panel.feed, ev.from, ev.text, ev.kind || "text", ev.ts);
  }

  function applySnapshot(snap) {
    S.campaign = snap.campaign;
    S.gameState = snap.state;
    S.roster = snap.roster || [];
    S.sheets = new Map((snap.sheets || []).map((s) => [s.id, s]));
    const human = S.roster.find((r) => r.controller === "human");
    S.humanSeat = human ? human.id : null;
    $("#topbar-title").textContent = snap.campaign ? snap.campaign.name : S.slug;
    document.title = (snap.campaign ? snap.campaign.name : S.slug) + " - Tabletop Agents";
    renderStageHead();
    resetFeed(S.feed);
    buildChats();
    clearStatuses();
    addHowToPlay(S.feed, human);
    for (const line of snap.lines || []) onLine(line, true);
    settleFeed(S.feed, true);
    for (const p of S.panels.values()) settleFeed(p.feed, true);
    buildToSelector();
    buildTabs();
    loadWorld();
    markVisibleRead();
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
      clearStatuses();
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
      case "line":
        onLine(ev.line, false);
        break;
      case "message":
        onRaw(ev);
        break;
      case "stream":
        // The coordinator is writing its script: a "Table" waiting row until the next line lands.
        if (typeof ev.delta === "string" && ev.delta && !S.status.has("coordinator")) setStatus("coordinator", "thinking");
        break;
      case "status":
        setStatus(ev.from, ev.state, ev.detail);
        break;
      case "sheet": {
        if (!ev.sheet || !ev.sheet.id) break;
        const isNew = !S.sheets.has(ev.sheet.id);
        S.sheets.set(ev.sheet.id, ev.sheet);
        const panel = S.panels.get(ev.sheet.id);
        if (panel) panel.sub.textContent = hpText(ev.sheet);
        if (isNew) buildTabs();
        else if (S.activeSheet === ev.sheet.id) renderSheet(ev.sheet);
        break;
      }
      case "state":
        S.gameState = ev.state;
        renderStageHead();
        loadWorld();
        break;
      case "turn_end":
        // The engine reports the session's running total, so show it rather than summing.
        S.cost = Number(ev.costUsd) || S.cost;
        $("#cost").textContent = "$" + S.cost.toFixed(2);
        clearStatuses();
        break;
      case "error":
        banner(ev.message, "error", 6000);
        addNotice(S.feed, ev.message, "error", Date.now());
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
      resetFeed(S.feed);
      $("#side-chats").innerHTML = "";
      S.panels.clear();
      S.cost = 0;
      $("#cost").textContent = "$0.00";
      S.activeSheet = null;
      S.world = "";
      S.to = "table";
      updateUnreadTotals();
    }
    $("#topbar-title").textContent = slug;
    applySidebarState();
    disconnect();
    S.wantSocket = true;
    S.reconnectDelay = 500;
    connect();
    setTimeout(() => composer.focus(), 50);
  }

  // -------------------------------------------------------------- composer

  const composer = $("#composer");
  S.feed = makeFeed($("#chat"), $("#chat-jump"), $("#waiting"));

  function autoGrow(ta, max) {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, max) + "px";
  }

  /** Resolve a leading "@dm" / "@name" to an addressable seat id, the way the engine does. */
  function mentionedSeat(text) {
    const m = /^\s*@([a-z0-9][a-z0-9-]*)\b/i.exec(text);
    if (!m) return null;
    const n = m[1].toLowerCase();
    if (n === "dm" || n === "gm") return S.roster.some((r) => r.id === "dm" && r.controller === "agent") ? "dm" : null;
    for (const r of agentSeats()) {
      if (r.id.toLowerCase() === n || r.name.toLowerCase() === n || r.name.toLowerCase().split(/\s+/)[0] === n) return r.id;
    }
    return null;
  }

  function toOptions() {
    return [{ id: "table", name: "Table" }].concat(agentSeats().map((r) => ({ id: r.id, name: r.role === "dm" ? "DM" : r.name })));
  }

  function setTo(id, fromMention) {
    const opts = toOptions();
    if (!opts.some((o) => o.id === id)) id = "table";
    S.to = id;
    S.toFromMention = Boolean(fromMention);
    for (const c of document.querySelectorAll("#to-select .tochip")) c.classList.toggle("on", c.dataset.id === id);
    const sel = $("#to-select select");
    if (sel) sel.value = id;
    const name = (opts.find((o) => o.id === id) || opts[0]).name;
    composer.placeholder = id === "table" ? "Say something to the table…" : "Private note to " + name + "…";
    composer.style.setProperty("--seat", id === "table" ? "var(--accent)" : seatColor(id));
  }

  /** The "To" selector: segmented chips when there are few seats, a dropdown otherwise. */
  function buildToSelector() {
    const root = $("#to-select");
    root.innerHTML = "";
    const opts = toOptions();
    if (opts.length <= 5) {
      for (const o of opts) {
        const chip = el("button", "tochip", o.name);
        chip.type = "button";
        chip.dataset.id = o.id;
        chip.style.setProperty("--seat", o.id === "table" ? "var(--accent)" : seatColor(o.id));
        chip.addEventListener("click", () => { setTo(o.id); composer.focus(); });
        root.appendChild(chip);
      }
    } else {
      const sel = el("select");
      sel.setAttribute("aria-label", "Who hears this");
      for (const o of opts) sel.appendChild(new Option(o.id === "table" ? "To: Table" : "To: " + o.name, o.id));
      sel.addEventListener("change", () => { setTo(sel.value); composer.focus(); });
      root.appendChild(sel);
    }
    setTo(S.to || "table");
  }

  function send() {
    const text = composer.value.trim();
    if (!text) return;
    // A leading @mention is the engine's job (it only parses it when `to` is absent); otherwise the selector decides.
    const mention = mentionedSeat(text);
    const cmd = { type: "say", text };
    if (!mention && S.to && S.to !== "table") cmd.to = S.to;
    // The engine echoes the human's line back as a `line` event, so nothing is rendered locally.
    if (!sendCommand(cmd)) return;
    composer.value = "";
    autoGrow(composer, 200);
    if (S.toFromMention) setTo("table");
  }
  $("#btn-send").addEventListener("click", send);
  $("#btn-stop").addEventListener("click", () => {
    if (sendCommand({ type: "interrupt" })) addNotice(S.feed, "Stop requested.", "", Date.now());
  });
  composer.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  composer.addEventListener("input", () => {
    autoGrow(composer, 200);
    const mention = mentionedSeat(composer.value);
    if (mention && mention !== S.to) setTo(mention, true);
    else if (!mention && S.toFromMention) setTo("table");
  });
  document.addEventListener("keydown", (e) => {
    if (!document.body.classList.contains("on-table")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      composer.focus();
    }
    if (e.key === "Escape" && document.body.classList.contains("sidebar-open")) document.body.classList.remove("sidebar-open");
  });

  // --------------------------------------------------------------- sidebar

  function applySidebarState() {
    document.body.classList.toggle("sidebar-rail", S.side.rail);
    for (const b of document.querySelectorAll(".side-tab, .rail-btn")) b.classList.toggle("active", b.dataset.tab === S.side.tab);
    for (const name of ["chats", "sheets", "world"]) $("#side-" + name).classList.toggle("hidden", name !== S.side.tab);
    markVisibleRead();
  }

  function selectTab(tab) {
    S.side.tab = tab;
    try { localStorage.setItem("tt.sideTab", tab); } catch { /* private mode */ }
    applySidebarState();
  }

  function setRail(rail) {
    S.side.rail = rail;
    try { localStorage.setItem("tt.sidebar", rail ? "rail" : "open"); } catch { /* private mode */ }
    applySidebarState();
  }

  for (const b of document.querySelectorAll(".side-tab")) b.addEventListener("click", () => selectTab(b.dataset.tab));
  for (const b of document.querySelectorAll(".rail-btn")) b.addEventListener("click", () => { selectTab(b.dataset.tab); setRail(false); });
  $("#btn-sidebar-collapse").addEventListener("click", () => setRail(true));
  $("#btn-drawer").addEventListener("click", () => { document.body.classList.toggle("sidebar-open"); markVisibleRead(); });
  $("#btn-sidebar-close").addEventListener("click", () => document.body.classList.remove("sidebar-open"));
  window.matchMedia("(max-width: 999px)").addEventListener("change", () => { document.body.classList.remove("sidebar-open"); applySidebarState(); });

  function buildTabs() {
    const root = $("#sheet-tabs");
    root.innerHTML = "";
    const ids = [...S.sheets.keys()];
    const human = S.humanSeat && S.sheets.has(S.humanSeat) ? S.humanSeat : null;
    if (human) { ids.splice(ids.indexOf(human), 1); ids.unshift(human); }
    if (!S.activeSheet || !S.sheets.has(S.activeSheet)) S.activeSheet = human || ids[0] || null;
    for (const id of ids) {
      const s = S.sheets.get(id);
      const t = el("button", "tab" + (S.activeSheet === id ? " active" : ""), s.name + (id === S.humanSeat ? " (you)" : ""));
      t.type = "button";
      t.style.setProperty("--seat", seatColor(id));
      t.addEventListener("click", () => { S.activeSheet = id; buildTabs(); });
      root.appendChild(t);
    }
    if (S.activeSheet && S.sheets.has(S.activeSheet)) renderSheet(S.sheets.get(S.activeSheet));
    else $("#sheet-view").innerHTML = "<p class='muted'>No character sheets yet.</p>";
  }

  async function loadWorld() {
    if (!S.slug) return;
    try {
      const r = await api("/api/campaigns/" + encodeURIComponent(S.slug) + "/world");
      S.world = (r && r.text) || "";
    } catch { S.world = ""; }
    renderWorld();
  }

  function renderWorld() {
    const v = $("#world-view");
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

  applySidebarState();
  window.addEventListener("hashchange", route);
  route();
})();
