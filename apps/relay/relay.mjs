// @ts-check
/**
 * Fogroll's phone relay. The helper and its phones can't reach each other directly, so both
 * connect out to this: it passes sealed messages between them and remembers nothing else.
 *
 * Everything is end-to-end encrypted by the helper and the phone (packages/remote). The relay
 * sees only a room name derived one way from their shared secret and opaque base64url blobs, so
 * it can't read results or loadouts, or forge an action. It logs no rooms and no addresses.
 *
 * One file, Node's standard library only, plain JavaScript: it runs on any Node from 20 up, with
 * no install or build on the server. It listens on 127.0.0.1 behind nginx (deploy/relay).
 *
 *   GET  /relay/health                          → ok
 *   GET  /relay/<room>/events?as=helper|phone   → Server-Sent Events: sealed messages, and
 *                                                  `peers` events ({"helper":true,"phones":1})
 *   POST /relay/<room>?to=phones|helper         → pass a sealed message on: 202, or 409 when
 *                                                  nobody is there to take it
 *
 * The helper's latest message to the phones is kept while the room is in use (and a while
 * after), so a phone that joins sees the streak straight away.
 */
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export const LIMITS = {
  /** A sealed message, in bytes. The state message is about 2 KB. */
  body: 16 * 1024,
  rooms: 10_000,
  /** Listeners in one room: the helper, and phones. */
  perRoom: 10,
  /** Open event streams from one address. */
  perAddress: 24,
  connections: 5_000,
  /** Messages into one room: a burst, then this many a second. */
  burst: 30,
  perSecond: 5,
  /** A comment line this often, inside Cloudflare's 100-second idle limit. */
  heartbeatMs: 25_000,
  /** How long an empty room's last state is kept. */
  keepMs: 15 * 60 * 1000,
  /** A listener this far behind on writes is dropped. */
  backlog: 256 * 1024,
};

const ROOM = /^\/relay\/([0-9a-f]{32})(\/events)?$/;
const SEALED = /^[A-Za-z0-9_-]{40,}$/;

/** @typedef {"helper" | "phone"} Role */
/** @typedef {{ res: import("node:http").ServerResponse, role: Role, address: string }} Listener */
/** @typedef {{ listeners: Set<Listener>, state: string | null, emptySince: number, tokens: number, refilled: number }} Room */

/** @param {{ limits?: Partial<typeof LIMITS> }} [options] */
export function createRelay(options = {}) {
  const limits = { ...LIMITS, ...options.limits };
  /** @type {Map<string, Room>} */
  const rooms = new Map();
  /** @type {Map<string, number>} */
  const perAddress = new Map();
  let connections = 0;

  const server = createServer((req, res) => {
    try {
      handle(req, res);
    } catch {
      if (!res.headersSent) reply(res, 500, "error");
      else res.destroy();
    }
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [name, room] of rooms) {
      for (const listener of room.listeners) write(listener, ": ping\n\n");
      if (room.listeners.size === 0 && now - room.emptySince > limits.keepMs) rooms.delete(name);
    }
  }, limits.heartbeatMs);
  timer.unref();
  server.on("close", () => clearInterval(timer));

  /**
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  function handle(req, res) {
    // Anyone may call: there are no cookies or accounts, and every message is sealed. The
    // helper's window runs on its own origin, so it needs this.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const url = new URL(req.url ?? "/", "http://relay");

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Methods": "GET, POST",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
      });
      res.end();
      return;
    }
    if (url.pathname === "/relay/health" && req.method === "GET") {
      reply(res, 200, "ok");
      return;
    }
    const match = ROOM.exec(url.pathname);
    if (!match?.[1]) {
      reply(res, 404, "not found");
      return;
    }
    const name = match[1];
    if (match[2] && req.method === "GET") subscribe(req, res, name, url.searchParams.get("as"));
    else if (!match[2] && req.method === "POST")
      publish(req, res, name, url.searchParams.get("to"));
    else reply(res, 405, "method not allowed");
  }

  /**
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   * @param {string} name
   * @param {string | null} as
   */
  function subscribe(req, res, name, as) {
    if (as !== "helper" && as !== "phone") return reply(res, 400, "as must be helper or phone");
    // Only nginx can reach this port, and it sets X-Real-IP from Cloudflare's header.
    const real = req.headers["x-real-ip"];
    const address = (typeof real === "string" && real) || req.socket.remoteAddress || "";
    let room = rooms.get(name);
    if (connections >= limits.connections || (!room && rooms.size >= limits.rooms)) {
      return reply(res, 503, "busy", { "Retry-After": "30" });
    }
    if ((perAddress.get(address) ?? 0) >= limits.perAddress) return reply(res, 429, "too many");
    if (room && room.listeners.size >= limits.perRoom) return reply(res, 429, "room full");
    if (!room) {
      room = {
        listeners: new Set(),
        state: null,
        emptySince: 0,
        tokens: limits.burst,
        refilled: 0,
      };
      rooms.set(name, room);
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      Connection: "keep-alive",
      // nginx would otherwise hold events back to fill its buffer.
      "X-Accel-Buffering": "no",
    });
    req.socket.setKeepAlive(true, 30_000);
    req.socket.setNoDelay(true);
    /** @type {Listener} */
    const listener = { res, role: as, address };
    room.listeners.add(listener);
    connections++;
    perAddress.set(address, (perAddress.get(address) ?? 0) + 1);
    write(listener, "retry: 3000\n\n");
    if (as === "phone" && room.state) write(listener, `data: ${room.state}\n\n`);
    tellPeers(room);

    const joined = room;
    res.on("close", () => {
      joined.listeners.delete(listener);
      connections--;
      const left = (perAddress.get(address) ?? 1) - 1;
      if (left > 0) perAddress.set(address, left);
      else perAddress.delete(address);
      if (joined.listeners.size === 0) joined.emptySince = Date.now();
      tellPeers(joined);
    });
  }

  /**
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   * @param {string} name
   * @param {string | null} to
   */
  function publish(req, res, name, to) {
    if (to !== "helper" && to !== "phones") return reply(res, 400, "to must be helper or phones");
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > limits.body) return reply(res, 413, "too large", { Connection: "close" });

    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let refused = false;
    req.on("data", (/** @type {Buffer} */ chunk) => {
      size += chunk.length;
      if (size > limits.body && !refused) {
        refused = true;
        reply(res, 413, "too large", { Connection: "close" });
        req.destroy();
      } else if (!refused) chunks.push(chunk);
    });
    req.on("end", () => {
      if (refused) return;
      const body = Buffer.concat(chunks).toString("latin1").trim();
      if (!SEALED.test(body)) return reply(res, 400, "not a sealed message");
      const room = rooms.get(name);
      if (!room || room.listeners.size === 0) return reply(res, 409, peersOf(room), JSON_TYPE);
      if (!take(room)) return reply(res, 429, "slow down", { "Retry-After": "1" });

      if (to === "phones") room.state = body;
      const role = to === "phones" ? "phone" : "helper";
      let delivered = 0;
      for (const listener of room.listeners) {
        if (listener.role === role && write(listener, `data: ${body}\n\n`)) delivered++;
      }
      if (to === "helper" && delivered === 0) return reply(res, 409, peersOf(room), JSON_TYPE);
      reply(res, 202, peersOf(room), JSON_TYPE);
    });
  }

  /** A token bucket per room. @param {Room} room */
  function take(room) {
    const now = Date.now();
    room.tokens = Math.min(
      limits.burst,
      room.tokens + ((now - room.refilled) / 1000) * limits.perSecond,
    );
    room.refilled = now;
    if (room.tokens < 1) return false;
    room.tokens--;
    return true;
  }

  /** @param {Room} room */
  function tellPeers(room) {
    const event = `event: peers\ndata: ${peersOf(room)}\n\n`;
    for (const listener of room.listeners) write(listener, event);
  }

  /** Writes to a listener; drops it if it has fallen too far behind. @param {Listener} listener @param {string} text */
  function write(listener, text) {
    if (listener.res.writableLength > limits.backlog) {
      listener.res.destroy();
      return false;
    }
    listener.res.write(text);
    return true;
  }

  return {
    server,
    /** @param {number} port @param {string} [host] */
    listen(port, host = "127.0.0.1") {
      return new Promise((resolve) => server.listen(port, host, () => resolve(server.address())));
    },
    close() {
      for (const room of rooms.values()) for (const l of room.listeners) l.res.destroy();
      return new Promise((resolve) => server.close(() => resolve(undefined)));
    },
    stats: () => ({ rooms: rooms.size, connections }),
  };
}

const JSON_TYPE = { "Content-Type": "application/json" };

/** @param {Room | undefined} room */
function peersOf(room) {
  let helper = false;
  let phones = 0;
  for (const listener of room?.listeners ?? []) {
    if (listener.role === "helper") helper = true;
    else phones++;
  }
  return JSON.stringify({ helper, phones });
}

/**
 * @param {import("node:http").ServerResponse} res
 * @param {number} status
 * @param {string} body
 * @param {Record<string, string>} [headers]
 */
function reply(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", ...headers });
  res.end(body);
}

// Run directly (as systemd does): listen on PORT, 127.0.0.1 only.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const relay = createRelay();
  const port = Number(process.env.PORT ?? 8790);
  await relay.listen(port, process.env.HOST ?? "127.0.0.1");
  console.log(`Fogroll relay listening on port ${port}`);
  const stop = () => void relay.close().then(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
