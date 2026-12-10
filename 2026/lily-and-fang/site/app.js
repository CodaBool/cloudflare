import { SECTIONS } from "./data.js";

// Live two-person rooms. Each room code maps to a Durable Object (worker/index.js) that holds
// both players' answers and relays every change to both sockets.
//   client -> server: {t:"join", id, nick, av} | {t:"set", c:[[index, value], ...]} | "ping"
//   server -> client: {t:"you", id} | {t:"state", players:[...]} | {t:"set", id, c} | {t:"error", error}

const AVATARS = [
  { id: "rabbit", emoji: "🐇", label: "Rabbit" },
  { id: "wolf", emoji: "🐺", label: "Wolf" },
  { id: "bat", emoji: "🦇", label: "Bat" },
  { id: "cat", emoji: "🐈‍⬛", label: "Black cat" },
  { id: "fox", emoji: "🦊", label: "Fox" },
  { id: "snake", emoji: "🐍", label: "Serpent" },
  { id: "raven", emoji: "🐦‍⬛", label: "Raven" },
  { id: "moth", emoji: "🦋", label: "Moth" },
  { id: "spider", emoji: "🕷️", label: "Spider" },
  { id: "rose", emoji: "🥀", label: "Rose" },
];
const U = 0, Y = 1, M = 2, N = 3;
const LABEL = { [U]: "—", [Y]: "Yes", [M]: "Maybe", [N]: "No" };
const CLS = { [U]: "u", [Y]: "y", [M]: "m", [N]: "n" };
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const ITEMS = [];
SECTIONS.forEach((s, si) => s.items.forEach((name) => ITEMS.push({ name, si, i: ITEMS.length })));
const TOTAL = ITEMS.length;
const MAX_FAVS = 2;
const BY_SECTION = SECTIONS.map((_, si) => ITEMS.filter((it) => it.si === si));

const app = document.getElementById("app");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const avatar = (id) => AVATARS.find((a) => a.id === id) || AVATARS[0];
const avHTML = (id, sm) => `<span class="av${sm ? " sm" : ""}" title="${esc(avatar(id).label)}">${avatar(id).emoji}</span>`;
const cleanNick = (s) => String(s || "").trim().slice(0, 24);
const cleanCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
const validCode = (c) => c.length === 6 && [...c].every((ch) => CODE_CHARS.includes(ch));
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
const store = {
  get: (k) => { try { return JSON.parse(localStorage.getItem("lf-" + k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem("lf-" + k, JSON.stringify(v)); } catch {} },
};
if (!store.get("id")) store.set("id", crypto.randomUUID());
const CLIENT_ID = store.get("id");

function toast(msg) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}
async function copy(text, what = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(what); }
  catch { prompt("Copy this:", text); }
}
const roomLink = (code) => `${location.origin}/#${code}`;

// ---------- start ----------
function renderStart(error, takenAv) {
  const profile = store.get("profile") || {};
  const hashCode = cleanCode(location.hash.slice(1));
  let nick = profile.nick || "";
  let av = profile.av && profile.av !== takenAv ? profile.av : null;
  let code = validCode(hashCode) ? hashCode : "";

  app.innerHTML = `
    <div class="card">
      ${code ? `<div class="invite"><span class="av">🗝️</span><div>You've been summoned to room <b class="code">${code}</b>.
        <br><i>Choose a name and a familiar, then step inside.</i></div></div>` : ""}
      ${error ? `<div class="invite err">${esc(error)}</div>` : ""}
      <h2>${code ? "Join the covenant" : "Begin the covenant"}</h2>
      <p class="lead">${TOTAL} desires, tropes &amp; taboos, each answered <b>yes</b>, <b>maybe</b> or <b>no</b>.
      Share a room code and you'll see each other's answers appear as you go.</p>
      <label class="field" for="nick">Your nickname</label>
      <input id="nick" type="text" maxlength="24" placeholder="e.g. Carmilla" value="${esc(nick)}" autocomplete="off">
      <label class="field">Choose your familiar</label>
      <div class="avatars">
        ${AVATARS.map((x) => `
          <button class="av-pick" data-av="${x.id}" aria-pressed="${x.id === av}" ${x.id === takenAv ? `disabled title="Your partner chose this"` : ""}>
            <span class="av">${x.emoji}</span>${esc(x.label)}
          </button>`).join("")}
      </div>
      <label class="field" for="code">Room code</label>
      <div class="share-box">
        <input id="code" type="text" maxlength="6" placeholder="leave empty to summon a new room" value="${code}" autocomplete="off" style="text-transform:uppercase;letter-spacing:.2em">
      </div>
      <div class="row">
        <button class="btn" id="go" disabled></button>
      </div>
    </div>`;

  const go = app.querySelector("#go");
  const nickIn = app.querySelector("#nick");
  const codeIn = app.querySelector("#code");
  const check = () => {
    const c = cleanCode(code);
    go.textContent = c ? "Enter the crypt →" : "Summon a new room →";
    go.disabled = !(cleanNick(nick) && av && (!c || validCode(c)));
  };
  nickIn.addEventListener("input", () => { nick = nickIn.value; check(); });
  codeIn.addEventListener("input", () => { code = codeIn.value = cleanCode(codeIn.value); check(); });
  app.querySelectorAll(".av-pick").forEach((btn) => btn.addEventListener("click", () => {
    av = btn.dataset.av;
    app.querySelectorAll(".av-pick").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    check();
  }));
  go.addEventListener("click", () => {
    const c = cleanCode(code) || newCode();
    store.set("profile", { nick: cleanNick(nick), av });
    history.replaceState(null, "", "#" + c);
    enterRoom(c, { nick: cleanNick(nick), av });
  });
  check();
}

// ---------- room ----------
let room = null;

function enterRoom(code, profile) {
  room?.close();
  room = new Room(code, profile);
}

class Room {
  constructor(code, profile) {
    this.code = code;
    this.profile = profile;
    this.players = [];
    this.me = null;
    this.pending = new Map(); // changes made while disconnected
    this.filter = "all";
    this.view = "survey"; // or "results"
    this.page = Math.min(SECTIONS.length - 1, Math.max(0, store.get("page") ?? 0)); // one section per page keeps the DOM small
    this.veil = store.get("veil") ?? false;
    this.retry = 0;
    this.closed = false;
    this.renderShell();
    this.connect();
  }

  get mine() { return this.players.find((p) => p.id === CLIENT_ID); }
  get partner() { return this.players.find((p) => p.id !== CLIENT_ID); }

  connect() {
    if (this.closed) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = (this.ws = new WebSocket(`${proto}://${location.host}/ws/${this.code}`));
    this.setStatus("connecting");
    ws.onopen = () => {
      this.retry = 0;
      ws.send(JSON.stringify({ t: "join", id: CLIENT_ID, ...this.profile }));
      clearInterval(this.ping);
      this.ping = setInterval(() => ws.readyState === 1 && ws.send("ping"), 25000);
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this.onMessage(msg);
    };
    ws.onclose = (e) => {
      clearInterval(this.ping);
      if (this.closed) return;
      if (e.code === 4000) return; // room full, already handled
      this.setStatus("offline");
      const wait = Math.min(10000, 800 * 2 ** this.retry++);
      this.reconnect = setTimeout(() => this.connect(), wait);
    };
  }

  close() {
    this.closed = true;
    clearTimeout(this.reconnect);
    clearInterval(this.ping);
    this.ws?.close();
    app.onclick = null;
    app.classList.remove("results-view");
  }

  send(msg) {
    if (this.ws?.readyState === 1 && this.joined) { this.ws.send(JSON.stringify(msg)); return true; }
    return false;
  }

  onMessage(msg) {
    if (msg.t === "error") {
      this.close();
      history.replaceState(null, "", msg.full ? location.pathname : "#" + this.code);
      return renderStart(msg.error, msg.taken);
    }
    if (msg.t === "you") { this.joined = true; this.setStatus("online"); return; }
    if (msg.t === "state") {
      this.players = msg.players;
      this.players.forEach((p) => (p.fav ||= []));
      const me = this.mine;
      if (me && this.pending.size) {
        for (const [i, v] of this.pending) me.ans[i] = v;
        this.send({ t: "set", c: [...this.pending] }) && this.pending.clear();
      }
      return this.renderAll();
    }
    if (msg.t === "fav") {
      const p = this.players.find((x) => x.id === msg.id);
      if (!p) return;
      const before = new Set(p.fav);
      p.fav = msg.fav;
      new Set([...before, ...p.fav]).forEach((i) => this.paintItem(i));
      this.paintMeta();
      return this.refreshResults();
    }
    if (msg.t === "set") {
      const p = this.players.find((x) => x.id === msg.id);
      if (!p) return;
      for (const [i, v] of msg.c) {
        if (p.id === CLIENT_ID) continue; // our own echo; local state is already ahead
        p.ans[i] = v;
        this.paintItem(i);
      }
      this.paintMeta();
      this.refreshResults();
    }
  }

  star(i) {
    const me = this.mine;
    if (!me) return;
    const on = !me.fav.includes(i);
    const si = ITEMS[i].si;
    if (on && me.fav.filter((x) => ITEMS[x].si === si).length >= MAX_FAVS) return toast(`Only ${MAX_FAVS} favorites per page. Unstar one first.`);
    if (!this.send({ t: "fav", i, on })) return toast("Reconnecting… try again in a moment");
    me.fav = on ? [...me.fav, i] : me.fav.filter((x) => x !== i);
    this.paintItem(i);
    this.paintMeta();
  }

  answer(i, v) {
    const me = this.mine;
    if (!me) return;
    me.ans[i] = me.ans[i] === v ? U : v;
    this.paintItem(i);
    this.paintMeta();
    if (!this.send({ t: "set", c: [[i, me.ans[i]]] })) this.pending.set(i, me.ans[i]);
  }

  setStatus(s) {
    this.status = s;
    const el = app.querySelector("#status");
    if (el) { el.className = "status " + s; el.title = s; }
  }

  // ---- rendering ----
  renderShell() {
    app.innerHTML = `
      <div class="bar">
        <div class="bar-top">
          <button class="room-code" id="copy-code" title="Copy invite link"><span class="status connecting" id="status"></span>Room <b>${this.code}</b></button>
          <div class="people" id="people"></div>
          <button class="btn small ghost" id="results">Results</button>
          <button class="btn small" id="invite">Invite</button>
        </div>
        <div class="progress"><div id="prog-me"></div><div id="prog-them"></div></div>
        <div class="chips" id="filters"></div>
        <div class="chips" id="jumps">${SECTIONS.map((s, si) => `<button class="chip" data-jump="${si}">${esc(s.section)}</button>`).join("")}</div>
      </div>
      <div id="list"><div class="card empty">Opening the crypt…</div></div>
      <div class="row veil-row" style="justify-content:center;margin-top:10px">
        <label class="veil"><input type="checkbox" id="veil" ${this.veil ? "checked" : ""}> Veil my partner's answer until I've given mine</label>
      </div>
      <div class="row" style="justify-content:center;margin-top:6px"><button class="link" id="leave">leave this room</button></div>`;
    app.onclick = (e) => this.onClick(e);
    app.querySelector("#veil").onchange = (e) => { this.veil = e.target.checked; store.set("veil", this.veil); ITEMS.forEach((it) => it.si === this.page && this.paintItem(it.i)); };
  }

  onClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.star) return this.star(+b.dataset.star);
    const seg = b.closest(".seg");
    if (seg) return this.answer(+seg.dataset.i, +b.dataset.v);
    if (b.dataset.jump) return this.goPage(+b.dataset.jump);
    if (b.dataset.f) { this.filter = b.dataset.f; this.renderAll(); return; }
    if (b.id === "results" || b.id === "back") {
      this.view = this.view === "results" ? "survey" : "results";
      this.renderAll();
      window.scrollTo({ top: 0 });
      return;
    }
    if (b.id === "copy-summary") return copy(this.summaryText(), "Summary copied");
    if (b.id === "invite" || b.id === "copy-code") return copy(roomLink(this.code), "Invite link copied");
    if (b.id === "leave") {
      this.close();
      history.replaceState(null, "", location.pathname);
      return renderStart();
    }
  }

  filters() {
    const me = this.mine, them = this.partner;
    const a = (i) => me?.ans[i] ?? U, b = (i) => them?.ans[i] ?? U;
    const pos = (v) => v === Y || v === M;
    const list = [
      { id: "all", label: "Everything", test: () => true },
      { id: "todo", label: "I haven't answered", test: (i) => a(i) === U },
      { id: "fav", label: "★ Favorites", test: (i) => !!(me?.fav.includes(i) || them?.fav.includes(i)) },
    ];
    if (them) list.push(
      { id: "both", label: "♥ Both yes", test: (i) => a(i) === Y && b(i) === Y },
      { id: "open", label: "Yes & maybe", test: (i) => pos(a(i)) && pos(b(i)) && !(a(i) === Y && b(i) === Y) },
      { id: "talk", label: "Mismatched", test: (i) => a(i) !== U && b(i) !== U && pos(a(i)) !== pos(b(i)) },
      { id: "no", label: "Both no", test: (i) => a(i) === N && b(i) === N },
    );
    return list;
  }

  goPage(n) {
    this.page = Math.min(SECTIONS.length - 1, Math.max(0, n));
    store.set("page", this.page);
    this.renderAll();
    window.scrollTo({ top: 0 });
  }

  refreshResults() {
    if (this.view !== "results") return;
    clearTimeout(this.resultsTimer);
    this.resultsTimer = setTimeout(() => this.view === "results" && this.renderResults(), 300);
  }

  // every item sorted into one bucket, across all sections
  groups() {
    const me = this.mine, them = this.partner;
    const pos = (v) => v === Y || v === M;
    const g = { both: [], open: [], talk: [], no: [], pending: [] };
    for (const it of ITEMS) {
      const x = me.ans[it.i], y = them.ans[it.i];
      if (x === U || y === U) g.pending.push(it);
      else if (x === Y && y === Y) g.both.push(it);
      else if (pos(x) && pos(y)) g.open.push(it);
      else if (x === N && y === N) g.no.push(it);
      else g.talk.push(it);
    }
    const answered = TOTAL - g.pending.length;
    g.agree = answered ? Math.round(((g.both.length + g.open.length + g.no.length) / answered) * 100) : 0;
    return g;
  }

  renderResults() {
    app.classList.add("results-view");
    const btn = app.querySelector("#results");
    if (btn) btn.textContent = "Questions";
    const list = app.querySelector("#list");
    const me = this.mine, them = this.partner;
    if (!me || !them) {
      list.innerHTML = `<div class="card empty" style="text-align:center">The results appear once your partner has joined the room.<div class="row" style="justify-content:center"><button class="btn ghost small" id="back">&larr; Back to questions</button></div></div>`;
      return;
    }
    const g = this.groups();
    const tag = (p, v) => `<span class="ans">${avHTML(p.av, true)}<span class="tag ${CLS[v]}">${LABEL[v]}</span></span>`;
    const starOf = (i) => (me.fav.includes(i) ? "★" : "") + (them.fav.includes(i) ? `<span class="their-star on">★</span>` : "");
    const bySection = (items, pill) => {
      if (!items.length) return `<div class="empty">Nothing here yet.</div>`;
      return SECTIONS.map((s, si) => {
        const its = items.filter((it) => it.si === si);
        return its.length ? `<div class="rgroup"><h4>${esc(s.section)}</h4><div class="pills">${its.map(pill).join("")}</div></div>` : "";
      }).join("");
    };
    const plain = (it) => `<span class="pill">${starOf(it.i) ? `<span class="pstar">${starOf(it.i)}</span>` : ""}${esc(it.name)}</span>`;
    const maybePill = (it) => {
      const who = [me, them].filter((p) => p.ans[it.i] === M).map((p) => avatar(p.av).emoji).join("");
      return `<span class="pill">${starOf(it.i) ? `<span class="pstar">${starOf(it.i)}</span>` : ""}${esc(it.name)} <small title="said maybe">${who}?</small></span>`;
    };
    const favCol = (p, other) => {
      const favs = ITEMS.filter((it) => p.fav.includes(it.i));
      return `<div class="favcol">
        <h4>${avHTML(p.av, true)} ${esc(p.nick)}'s favorites</h4>
        ${favs.length ? favs.map((it) => `
          <div class="favrow ${other.fav.includes(it.i) ? "mutual" : ""}">
            <span class="name">★ ${esc(it.name)}<small>${esc(SECTIONS[it.si].section)}${other.fav.includes(it.i) ? " · starred by both" : ""}</small></span>
            ${tag(other, other.ans[it.i])}
          </div>`).join("") : `<div class="empty">No stars yet.</div>`}
      </div>`;
    };
    const tile = (n, label, cls = "") => `<div class="tile ${cls}"><b>${n}</b><span>${label}</span></div>`;

    list.innerHTML = `
      <div class="card results-hero">
        <div class="pair">
          <span class="p">${avHTML(me.av)} ${esc(me.nick)}</span>
          <span class="heart">♥</span>
          <span class="p">${esc(them.nick)} ${avHTML(them.av)}</span>
        </div>
        <div class="agree"><b>${g.agree}%</b><span>in agreement</span></div>
        <p class="tip" style="text-align:center;margin-top:0">counting the ${TOTAL - g.pending.length} items you've both answered${g.pending.length ? `, with ${g.pending.length} still waiting on one of you` : ""}</p>
        <div class="tiles">
          ${tile(g.both.length, "♥ Both yes", "y")}${tile(g.open.length, "Yes &amp; maybe", "m")}${tile(g.talk.length, "Mismatched", "t")}${tile(g.no.length, "Both no", "n")}
        </div>
        <div class="row" style="justify-content:center">
          <button class="btn small" id="copy-summary">Copy summary</button>
          <button class="btn ghost small" id="back">&larr; Back to questions</button>
        </div>
      </div>
      <section class="card sec"><div class="sec-head"><h3>★ Favorites</h3></div>
        <div class="favcols">${favCol(me, them)}${favCol(them, me)}</div></section>
      <section class="card sec"><div class="sec-head"><h3>♥ You both said yes</h3><span class="count">${g.both.length}</span></div>${bySection(g.both, plain)}</section>
      <section class="card sec"><div class="sec-head"><h3>Yes &amp; maybe</h3><span class="count">${g.open.length}</span></div>
        <p class="tip" style="margin-top:0">At least one of you said maybe. The avatar shows who.</p>${bySection(g.open, maybePill)}</section>
      <section class="card sec"><div class="sec-head"><h3>Worth a talk</h3><span class="count">${g.talk.length}</span></div>
        <p class="tip" style="margin-top:0">One of you is into it, the other said no.</p>
        ${g.talk.length ? g.talk.map((it) => `<div class="item"><span class="name">${esc(it.name)}<small class="sec-name">${esc(SECTIONS[it.si].section)}</small></span>${tag(me, me.ans[it.i])}${tag(them, them.ans[it.i])}</div>`).join("") : `<div class="empty">No mismatches yet.</div>`}</section>
      <section class="card sec"><details><summary><h3>Both said no</h3><span class="count">${g.no.length}</span></summary>${bySection(g.no, plain)}</details></section>
      <div class="row" style="justify-content:center"><button class="btn ghost small" id="back">&larr; Back to questions</button></div>`;
  }

  summaryText() {
    const me = this.mine, them = this.partner;
    if (!me || !them) return "";
    const g = this.groups();
    const em = (p) => avatar(p.av).emoji;
    const lines = [`Lily & Fang: ${me.nick} ${em(me)} & ${them.nick} ${em(them)}`, `${g.agree}% in agreement`, ""];
    for (const p of [me, them]) {
      const favs = ITEMS.filter((it) => p.fav.includes(it.i)).map((it) => it.name);
      lines.push(`★ ${p.nick}'s favorites: ${favs.length ? favs.join(", ") : "none"}`);
    }
    const block = (title, items, fmt = (it) => it.name) => {
      lines.push("", `${title} (${items.length})`);
      items.forEach((it) => lines.push("- " + fmt(it)));
    };
    block("♥ Both yes", g.both);
    block("Yes & maybe", g.open, (it) => `${it.name} (${me.nick}: ${LABEL[me.ans[it.i]]}, ${them.nick}: ${LABEL[them.ans[it.i]]})`);
    block("Worth a talk", g.talk, (it) => `${it.name} (${me.nick}: ${LABEL[me.ans[it.i]]}, ${them.nick}: ${LABEL[them.ans[it.i]]})`);
    return lines.join("\n");
  }

  renderAll() {
    if (this.view === "results") return this.renderResults();
    app.classList.remove("results-view");
    const rb = app.querySelector("#results");
    if (rb) rb.textContent = "Results";
    const fs = this.filters();
    const f = fs.find((x) => x.id === this.filter) || fs[0];
    this.filter = f.id;
    app.querySelector("#filters").innerHTML = fs.map((x) =>
      `<button class="chip f ${x.id === f.id ? "on" : ""}" data-f="${x.id}">${x.label} <span class="n" data-fn="${x.id}"></span></button>`).join("");

    const them = this.partner;
    const list = app.querySelector("#list");
    const si = this.page, sec = SECTIONS[si];
    const rows = ITEMS.filter((it) => it.si === si && f.test(it.i));
    const pager = `
      <div class="pager">
        <button class="btn ghost small" data-jump="${si - 1}" ${si === 0 ? "disabled" : ""}>&larr; ${si > 0 ? esc(SECTIONS[si - 1].section) : ""}</button>
        <span class="count">${si + 1} / ${SECTIONS.length}</span>
        <button class="btn ${si < SECTIONS.length - 1 ? "" : "ghost"} small" data-jump="${si + 1}" ${si === SECTIONS.length - 1 ? "disabled" : ""}>${si < SECTIONS.length - 1 ? esc(SECTIONS[si + 1].section) : ""} &rarr;</button>
      </div>`;
    list.innerHTML = `
      <section class="card sec" id="sec-${si}">
        <div class="sec-head"><h3>${esc(sec.section)}</h3><span class="count" data-count="${si}"></span><span class="count favs" data-favs="${si}"></span>
          ${f.id === "all" || f.id === "todo" ? `<button class="link" data-fill="${si}">mark my unanswered as no</button>` : ""}</div>
        ${rows.map((it) => `
          <div class="item" data-row="${it.i}">
            <button class="star" data-star="${it.i}" title="Star as a favorite (up to ${MAX_FAVS} per page)">☆</button>
            <span class="name">${esc(it.name)}</span>
            <span class="mine">${avHTML(this.profile.av, true)}<span class="seg" data-i="${it.i}"><button class="y" data-v="${Y}">Yes</button><button class="m" data-v="${M}">Maybe</button><button class="n" data-v="${N}">No</button></span></span>
            <span class="theirs">${them ? `${avHTML(them.av, true)}<span class="tag u" data-them="${it.i}">—</span><span class="their-star" data-their-star="${it.i}" title="${esc(them.nick)}'s favorite">★</span>` : `<span class="av sm ghost">?</span><span class="tag u">waiting</span>`}</span>
          </div>`).join("") || `<div class="empty">${f.id === "todo" ? "You've answered everything in this section. 🩸" : "Nothing in this section."}</div>`}
      </section>
      ${pager}`;
    const chips = [...app.querySelectorAll("#jumps .chip")];
    chips.forEach((c) => c.classList.toggle("on", +c.dataset.jump === si));
    chips[si]?.scrollIntoView({ block: "nearest", inline: "center" });
    list.querySelectorAll("[data-fill]").forEach((btn) => btn.onclick = () => {
      const me = this.mine;
      if (!me) return;
      const c = ITEMS.filter((it) => it.si === +btn.dataset.fill && me.ans[it.i] === U).map((it) => [it.i, N]);
      c.forEach(([i]) => { me.ans[i] = N; this.paintItem(i); });
      this.paintMeta();
      if (!this.send({ t: "set", c })) c.forEach(([i, v]) => this.pending.set(i, v));
    });
    rows.forEach((it) => this.paintItem(it.i));
    this.paintMeta();
  }

  paintItem(i) {
    const row = app.querySelector(`[data-row="${i}"]`);
    if (!row) return;
    const mine = this.mine?.ans[i] ?? U;
    const them = this.partner;
    row.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", +b.dataset.v === mine));
    const tag = row.querySelector("[data-them]");
    if (tag && them) {
      const v = them.ans[i];
      const veiled = this.veil && mine === U && v !== U;
      tag.className = "tag " + (veiled ? "veiled" : CLS[v]);
      tag.textContent = veiled ? "answered" : LABEL[v];
    }
    row.classList.toggle("match", mine === Y && them?.ans[i] === Y);
    const myFav = !!this.mine?.fav.includes(i);
    const theirFav = !!them?.fav.includes(i) && !(this.veil && mine === U);
    const star = row.querySelector("[data-star]");
    star.textContent = myFav ? "★" : "☆";
    star.classList.toggle("on", myFav);
    row.querySelector("[data-their-star]")?.classList.toggle("on", theirFav);
    row.classList.toggle("fav-both", myFav && theirFav);
  }

  paintMeta() {
    const me = this.mine, them = this.partner;
    const done = (p) => (p ? p.ans.filter((v) => v !== U).length : 0);
    app.querySelector("#people").innerHTML = [me || { ...this.profile, ans: [], online: this.status === "online" }, them]
      .map((p, k) => p
        ? `<span class="person ${p.online ? "on" : ""}" title="${p.online ? "here now" : "away"}">${avHTML(p.av, true)}<span><b>${esc(p.nick)}</b>${k === 0 ? " (you)" : ""}<br><small>${done(p)}/${TOTAL}</small></span></span>`
        : `<span class="person waiting"><span class="av sm ghost">?</span><span><b>awaiting partner</b><br><small>share the code</small></span></span>`)
      .join(`<span class="heart">♥</span>`);
    app.querySelector("#prog-me").style.width = (done(me) / TOTAL) * 100 + "%";
    app.querySelector("#prog-them").style.width = (done(them) / TOTAL) * 100 + "%";
    for (const x of this.filters()) {
      const el = app.querySelector(`[data-fn="${x.id}"]`);
      if (el) el.textContent = ITEMS.filter((it) => x.test(it.i)).length;
    }
    SECTIONS.forEach((s, si) => {
      const el = app.querySelector(`[data-count="${si}"]`);
      if (!el) return;
      const its = BY_SECTION[si];
      el.textContent = `${its.filter((it) => (me?.ans[it.i] ?? U) !== U).length}/${its.length}`;
      const fe = app.querySelector(`[data-favs="${si}"]`);
      if (fe) fe.textContent = `★ ${(me?.fav || []).filter((x) => ITEMS[x].si === si).length}/${MAX_FAVS}`;
      app.querySelector(`[data-jump="${si}"]`)?.classList.toggle("done", its.every((it) => (me?.ans[it.i] ?? U) !== U));
    });
  }
}

// ---------- boot ----------
function boot() {
  const code = cleanCode(location.hash.slice(1));
  const profile = store.get("profile");
  if (room && room.code === code) return;
  if (validCode(code) && profile?.nick && profile?.av) return enterRoom(code, profile);
  room?.close(); room = null;
  renderStart();
}
window.addEventListener("hashchange", boot);
boot();
