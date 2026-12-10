import { DurableObject } from "cloudflare:workers"
import { SECTIONS } from "../site/data.js"

const TOTAL = SECTIONS.reduce((n, s) => n + s.items.length, 0)
const SECTION_OF = SECTIONS.flatMap((s, si) => s.items.map(() => si))
const MAX_FAVS = 2 // starred favorites per section, per player
const CODE = /^[A-HJ-NP-Z2-9]{6}$/ // no I, O, 0, 1
const AVATARS = ["rabbit", "wolf", "bat", "cat", "fox", "snake", "raven", "moth", "spider", "rose"]
const EXPIRE_MS = 30 * 24 * 60 * 60 * 1000 // rooms are wiped 30 days after their last change

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const m = url.pathname.match(/^\/ws\/([A-Za-z0-9]+)$/)
    if (!m) return env.ASSETS.fetch(request)
    const code = m[1].toUpperCase()
    if (!CODE.test(code)) return new Response("bad room code", { status: 400 })
    if (request.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 })
    return env.ROOM.getByName(code).fetch(request)
  },
}

// One instance per room code. Holds at most two players and relays every answer to both sockets.
// Uses the hibernation API, so player state is persisted and reloaded rather than kept only in memory.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    // keep-alive pings are answered without waking the object from hibernation
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))
    ctx.blockConcurrencyWhile(async () => {
      this.players = (await ctx.storage.get("players")) || []
    })
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  online(exclude) {
    const ids = new Set()
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue
      const a = ws.deserializeAttachment()
      if (a?.id) ids.add(a.id)
    }
    return ids
  }

  state(exclude) {
    const on = this.online(exclude)
    return { t: "state", total: TOTAL, players: this.players.map((p) => ({ ...p, fav: p.fav || [], online: on.has(p.id) })) }
  }

  broadcast(msg) {
    const s = JSON.stringify(msg)
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.deserializeAttachment()?.id) try { ws.send(s) } catch {}
    }
  }

  async persist() {
    await this.ctx.storage.put("players", this.players)
    await this.ctx.storage.setAlarm(Date.now() + EXPIRE_MS)
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 16384) return
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    const me = ws.deserializeAttachment()

    if (msg.t === "join") {
      const id = String(msg.id || "").slice(0, 40)
      const nick = String(msg.nick || "").trim().slice(0, 24)
      const av = AVATARS.includes(msg.av) ? msg.av : null
      if (!id || !nick || !av) return ws.send(JSON.stringify({ t: "error", error: "Pick a nickname and a familiar first." }))

      let p = this.players.find((x) => x.id === id)
      if (!p) {
        // a new device can reclaim an offline slot by using the same nickname
        const on = this.online(ws)
        p = this.players.find((x) => !on.has(x.id) && x.nick.toLowerCase() === nick.toLowerCase())
      }
      if (!p && this.players.length >= 2) {
        ws.send(JSON.stringify({ t: "error", error: "This room already has two souls in it.", full: true }))
        return ws.close(4000, "full")
      }
      const other = this.players.find((x) => x !== p)
      if (other && other.av === av) return ws.send(JSON.stringify({ t: "error", error: `${other.nick} already chose that familiar.`, taken: av }))
      if (!p) {
        p = { id, nick, av, ans: new Array(TOTAL).fill(0), fav: [] }
        this.players.push(p)
      }
      p.id = id
      p.nick = nick
      p.av = av
      p.fav ||= []
      if (p.ans.length < TOTAL) p.ans = p.ans.concat(new Array(TOTAL - p.ans.length).fill(0))
      ws.serializeAttachment({ id })
      await this.persist()
      ws.send(JSON.stringify({ t: "you", id }))
      return this.broadcast(this.state())
    }

    if (!me?.id) return
    const p = this.players.find((x) => x.id === me.id)
    if (!p) return

    if (msg.t === "set") {
      // batch of [index, value] pairs
      const changes = Array.isArray(msg.c) ? msg.c.slice(0, TOTAL) : []
      const ok = []
      for (const pair of changes) {
        const [i, v] = Array.isArray(pair) ? pair : []
        if (Number.isInteger(i) && i >= 0 && i < TOTAL && Number.isInteger(v) && v >= 0 && v <= 3) {
          p.ans[i] = v
          ok.push([i, v])
        }
      }
      if (!ok.length) return
      await this.persist()
      return this.broadcast({ t: "set", id: p.id, c: ok })
    }

    if (msg.t === "fav") {
      const i = msg.i
      if (!Number.isInteger(i) || i < 0 || i >= TOTAL) return
      const has = p.fav.includes(i)
      if (msg.on && !has) {
        if (p.fav.filter((x) => SECTION_OF[x] === SECTION_OF[i]).length >= MAX_FAVS) {
          return ws.send(JSON.stringify({ t: "fav", id: p.id, fav: p.fav }))
        }
        p.fav.push(i)
      } else if (!msg.on && has) {
        p.fav = p.fav.filter((x) => x !== i)
      } else return
      await this.persist()
      return this.broadcast({ t: "fav", id: p.id, fav: p.fav })
    }
  }

  async webSocketClose(ws) {
    try { ws.close() } catch {}
    this.broadcast(this.state(ws))
  }

  async webSocketError(ws) {
    this.broadcast(this.state(ws))
  }

  async alarm() {
    await this.ctx.storage.deleteAll()
    this.players = []
  }
}
