// @ts-check
/**
 * Fogroll's relay, for phone control and sync. The helper and its phones can't reach each other
 * directly, so both connect out to this: it passes sealed messages between them. For sync it
 * keeps one sealed copy per sync code, so another PC or the website can pick it up later.
 *
 * Everything is end-to-end encrypted by the helper, the phone and the website (packages/remote).
 * The relay sees only room and slot names derived one way from their shared secrets, and opaque
 * base64url blobs, so it can't read results, loadouts or rosters, or forge an action. It logs no
 * rooms, slots or addresses.
 *
 * One file, Node's standard library only, plain JavaScript: it runs on any Node from 20 up, with
 * no install or build on the server. It listens on 127.0.0.1 behind nginx (deploy/relay).
 *
 *   GET  /relay/health                          → ok
 *   GET  /relay/<room>/events?as=helper|phone   → Server-Sent Events: sealed messages, and
 *                                                  `peers` events ({"helper":true,"phones":1})
 *   POST /relay/<room>?to=phones|helper         → pass a sealed message on: 202, or 409 when
 *                                                  nobody is there to take it
 *   GET  /relay/sync/<slot>?have=<print>        → {"rev":3,"data":"<sealed>"}, or 404; just 204
 *                                                  when the caller's own copy, whose print this
 *                                                  is (see `read`), is still the latest
 *   POST /relay/sync/<slot>?rev=3              → store a new copy over revision 3 (0: a new
 *                                                  slot): {"rev":4}, or 409 {"rev":5} when
 *                                                  someone else saved first
 *   POST /relay/sync/<slot>/delete              → forget it: 204
 *
 * The helper's latest message to the phones is kept while the room is in use (and a while
 * after), so a phone that joins sees the streak straight away. A sync copy is kept for
 * LIMITS.syncKeepMs after it was last read or written, in SYNC_DIR (sync is off without it).
 */
import { createHash, randomBytes } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const LIMITS = {
  /** A sealed message, in bytes. The state message is about 2 KB. */
  body: 16 * 1024,
  rooms: 10_000,
  /** Rooms opened from one address and still here, empty ones that keep a state included. */
  roomsPerAddress: 50,
  /** States kept for phones that join later, in bytes, over all rooms. */
  stateBytes: 20 * 1024 * 1024,
  /** Listeners in one room: the helper, and phones. */
  perRoom: 10,
  /** Open event streams from one address. */
  perAddress: 24,
  connections: 5_000,
  /** Messages into one room: a burst, then this many a second. */
  burst: 30,
  perSecond: 5,
  /**
   * A `ping` event this often: inside Cloudflare's 100-second idle limit, and how the other end
   * notices a connection that died without a word (packages/remote/src/link.ts).
   */
  heartbeatMs: 25_000,
  /** How long an empty room's last state is kept. */
  keepMs: 15 * 60 * 1000,
  /** A listener this far behind on writes is dropped; it connects again by itself. */
  backlog: 64 * 1024,
  /** A sealed sync copy, in bytes. It's compressed before sealing: a full streak is ~20 KB. */
  syncBody: 64 * 1024,
  /** Sync slots kept at once. */
  slots: 5_000,
  /**
   * Bytes on disk past which no new slot is made, and past which no copy may grow either. The
   * live relay has 200 MB in all: a disk that fills up would stop every save.
   */
  syncBytes: 120 * 1024 * 1024,
  syncBytesMost: 160 * 1024 * 1024,
  /** New slots in an hour, from one address and from everyone. */
  newSlotsPerHour: 20,
  newSlotsPerHourInAll: 200,
  /** Saves to one slot: a burst, then one every this many ms. */
  syncBurst: 10,
  syncEveryMs: 1_000,
  /** A slot nobody has read or written for this long is deleted. */
  syncKeepMs: 180 * 24 * 60 * 60 * 1000,
  /** Saved once and then unused for this long, a slot is deleted early if space runs short. */
  syncOnceMs: 7 * 24 * 60 * 60 * 1000,
  /** How often old slots are looked for. */
  sweepMs: 60 * 60 * 1000,
};

const ROOM = /^\/relay\/([0-9a-f]{32})(\/events)?$/;
const SLOT = /^\/relay\/sync\/([0-9a-f]{32})(\/delete)?$/;
const SEALED = /^[A-Za-z0-9_-]{40,}$/;

/** @typedef {"helper" | "phone"} Role */
/** @typedef {{ res: import("node:http").ServerResponse, role: Role, address: string }} Listener */
/** `openedBy`: the address that opened it. @typedef {{ listeners: Set<Listener>, state: string | null, emptySince: number, tokens: number, refilled: number, openedBy: string }} Room */

/**
 * @param {{ limits?: Partial<typeof LIMITS>, syncDir?: string | null }} [options] Sync is on
 *   only with a `syncDir`.
 */
export function createRelay(options = {}) {
  const limits = { ...LIMITS, ...options.limits };
  /** @type {Map<string, Room>} */
  const rooms = new Map();
  /** @type {Map<string, number>} */
  const perAddress = new Map();
  /** Rooms by the address that opened them. @type {Map<string, number>} */
  const opened = new Map();
  let connections = 0;
  let stateBytes = 0;
  const sync = options.syncDir ? createSyncStore(options.syncDir, limits) : null;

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
      for (const listener of room.listeners) write(listener, "event: ping\ndata: 1\n\n");
      if (room.listeners.size === 0 && now - room.emptySince > limits.keepMs) forget(name, room);
    }
  }, limits.heartbeatMs);
  timer.unref();
  server.on("close", () => {
    clearInterval(timer);
    sync?.stop();
  });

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
    const slot = SLOT.exec(url.pathname);
    if (slot?.[1]) {
      if (!sync) return reply(res, 404, "not found");
      const name = slot[1];
      const done = slot[2]
        ? req.method === "POST"
          ? sync.remove(res, name)
          : reply(res, 405, "method not allowed")
        : req.method === "GET"
          ? sync.read(res, name, url.searchParams.get("have"))
          : req.method === "POST"
            ? sync.write(req, res, name, url.searchParams.get("rev"), addressOf(req))
            : reply(res, 405, "method not allowed");
      void Promise.resolve(done).catch(() => {
        if (!res.headersSent) reply(res, 500, "error");
        else res.destroy();
      });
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
    const address = addressOf(req);
    let room = rooms.get(name);
    if ((perAddress.get(address) ?? 0) >= limits.perAddress) return reply(res, 429, "too many");
    if (room && room.listeners.size >= limits.perRoom) return reply(res, 429, "room full");
    if (!room && (opened.get(address) ?? 0) >= limits.roomsPerAddress) {
      return reply(res, 429, "too many rooms");
    }
    if (
      connections >= limits.connections ||
      (!room && rooms.size >= limits.rooms && !forgetOldestEmpty())
    ) {
      return reply(res, 503, "busy", { "Retry-After": "30" });
    }
    if (!room) {
      room = {
        listeners: new Set(),
        state: null,
        emptySince: 0,
        tokens: limits.burst,
        refilled: 0,
        openedBy: address,
      };
      rooms.set(name, room);
      add(opened, address, 1);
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
    add(perAddress, address, 1);
    write(listener, "retry: 3000\n\n");
    if (as === "phone" && room.state) write(listener, `data: ${room.state}\n\n`);
    tellPeers(room);

    const joined = room;
    res.on("close", () => {
      joined.listeners.delete(listener);
      connections--;
      add(perAddress, address, -1);
      if (joined.listeners.size > 0) return tellPeers(joined);
      joined.emptySince = Date.now();
      // Only a kept state is worth a place once everyone has left.
      if (joined.state === null) forget(name, joined);
    });
  }

  /** @param {string} name @param {Room} room */
  function forget(name, room) {
    keep(room, null);
    rooms.delete(name);
    add(opened, room.openedBy, -1);
  }

  /** Makes a place by forgetting the room that has been empty longest; false when none is. */
  function forgetOldestEmpty() {
    /** @type {[string, Room] | null} */
    let oldest = null;
    for (const entry of rooms) {
      const [, room] = entry;
      if (room.listeners.size > 0) continue;
      if (!oldest || room.emptySince < oldest[1].emptySince) oldest = entry;
    }
    if (oldest) forget(...oldest);
    return oldest !== null;
  }

  /**
   * Keeps `state` as the room's, for phones that join later. With no space left even without the
   * empty rooms it isn't kept: the helper sends it again when a phone joins.
   * @param {Room} room @param {string | null} state
   */
  function keep(room, state) {
    stateBytes -= room.state?.length ?? 0;
    room.state = null;
    if (state === null) return;
    while (stateBytes + state.length > limits.stateBytes) if (!forgetOldestEmpty()) return;
    room.state = state;
    stateBytes += state.length;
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
    if (declared > limits.body) return refuseLarge(req, res);

    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let refused = false;
    req.on("data", (/** @type {Buffer} */ chunk) => {
      size += chunk.length;
      if (size > limits.body && !refused) {
        refused = true;
        refuseLarge(req, res);
      } else if (!refused) chunks.push(chunk);
    });
    req.on("end", () => {
      if (refused) return;
      const body = Buffer.concat(chunks).toString("latin1").trim();
      if (!SEALED.test(body)) return reply(res, 400, "not a sealed message");
      const room = rooms.get(name);
      if (!room || room.listeners.size === 0) return reply(res, 409, peersOf(room), JSON_TYPE);
      if (!take(room)) return reply(res, 429, "slow down", { "Retry-After": "1" });

      if (to === "phones") keep(room, body);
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
    stats: () => ({
      rooms: rooms.size,
      connections,
      stateBytes,
      slots: 0,
      syncBytes: 0,
      ...sync?.stats(),
    }),
    /** Settles once the sync folder is ready (at once without sync). */
    ready: sync?.ready ?? Promise.resolve(),
  };
}

const JSON_TYPE = { "Content-Type": "application/json" };

/** Adds to a count kept by key, which goes once it's back to 0. @param {Map<string, number>} counts @param {string} key @param {number} by */
function add(counts, key, by) {
  const n = (counts.get(key) ?? 0) + by;
  if (n > 0) counts.set(key, n);
  else counts.delete(key);
}

/**
 * The visitor's address, for the per-address limits. Only nginx can reach this port, and it sets
 * X-Real-IP from Cloudflare's header.
 * @param {import("node:http").IncomingMessage} req
 */
function addressOf(req) {
  const real = req.headers["x-real-ip"];
  return networkOf((typeof real === "string" && real) || req.socket.remoteAddress || "");
}

/**
 * What the limits count as one address. An IPv6 connection has at least a /64 network to itself,
 * 2^64 addresses to pick from, so that whole network is one.
 * @param {string} address
 */
export function networkOf(address) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (v4?.[1]) return v4[1];
  if (!address.includes(":")) return address;
  // "::" stands for as many zero groups as it takes to make eight.
  const [head = "", tail] = (address.split("%")[0] ?? "").split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const after = tail ? tail.split(":") : [];
    while (groups.length + after.length < 8) groups.push("0");
    groups.push(...after);
  }
  const first = groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16));
  return `${first.join(":")}::/64`;
}

/**
 * Refuses a body that's too large. The rest of it is read and thrown away: closing with some of
 * it unread resets the connection, and the sender can lose the answer. nginx's size limit and
 * the server's `requestTimeout` bound how much that is.
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 */
function refuseLarge(req, res) {
  req.resume();
  reply(res, 413, "too large");
}

/**
 * A request's body as text, at most `limit` bytes; null (with 413 sent) when larger.
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {number} limit
 * @returns {Promise<string | null>}
 */
function readBody(req, res, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers["content-length"] ?? 0) > limit) {
      refuseLarge(req, res);
      return resolve(null);
    }
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    req.on("data", (/** @type {Buffer} */ chunk) => {
      size += chunk.length;
      if (size > limit) {
        if (!res.headersSent) refuseLarge(req, res);
        resolve(null);
      } else chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("latin1").trim()));
    req.on("error", reject);
  });
}

/**
 * Sync copies, one file per slot: {"rev": n, "data": "<sealed>"}. A file's modification time is
 * when it was last read or written; ones untouched for `syncKeepMs` are deleted.
 * @param {string} dir
 * @param {typeof LIMITS} limits
 */
function createSyncStore(dir, limits) {
  let count = 0;
  /** What the copies take on disk. */
  let bytes = 0;
  /** Writes and deletes to one slot run one after another. @type {Map<string, Promise<unknown>>} */
  const queues = new Map();
  /** @type {Map<string, { tokens: number, refilled: number }>} */
  const buckets = new Map();
  /** Slots made in the current hour, by address. @type {Map<string, number>} */
  const made = new Map();
  let madeInAll = 0;
  let hour = 0;

  const ready = (async () => {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    // Temporary files left by writes that never finished. Only now: later ones may be in use.
    for (const name of await readdir(dir)) {
      if (name.endsWith(".tmp")) await unlink(join(dir, name)).catch(() => {});
    }
    await sweep();
  })();
  const timer = setInterval(() => void sweep().catch(() => {}), limits.sweepMs);
  timer.unref();

  const file = (/** @type {string} */ slot) => join(dir, `${slot}.json`);

  async function sweep() {
    const now = Date.now();
    const found = [];
    for (const name of await readdir(dir)) {
      const slot = /^([0-9a-f]{32})\.json$/.exec(name)?.[1];
      if (!slot) continue;
      // Deleted since the folder was listed: nothing to count.
      const info = await stat(join(dir, name)).catch(() => null);
      if (info) found.push({ slot, size: onDisk(info.size), unused: now - info.mtimeMs });
    }
    count = found.length;
    bytes = found.reduce((sum, { size }) => sum + size, 0);
    buckets.clear();

    found.sort((a, b) => b.unused - a.unused);
    for (const { slot, unused } of found) {
      if (unused > limits.syncKeepMs) await drop(slot);
      else if (unused <= limits.syncOnceMs || bytes < limits.syncBytes * 0.9) break;
      else if ((await load(slot))?.rev === 1) await drop(slot);
    }
  }

  /** Deletes a slot's copy, if there is one. @param {string} slot */
  function drop(slot) {
    return queued(slot, async () => {
      try {
        const { size } = await stat(file(slot));
        await unlink(file(slot));
        count--;
        bytes -= onDisk(size);
      } catch {
        // Already gone.
      }
      buckets.delete(slot);
    });
  }

  /** @param {string} slot @returns {Promise<{ rev: number, data: string } | null>} */
  async function load(slot) {
    try {
      const saved = JSON.parse(await readFile(file(slot), "utf8"));
      return typeof saved?.rev === "number" && typeof saved?.data === "string" ? saved : null;
    } catch {
      return null;
    }
  }

  /**
   * Runs `job` after any earlier one for the same slot.
   * @template T @param {string} slot @param {() => Promise<T>} job @returns {Promise<T>}
   */
  function queued(slot, job) {
    const run = (queues.get(slot) ?? Promise.resolve()).then(job, job);
    const settled = run.catch(() => {});
    queues.set(slot, settled);
    void settled.then(() => {
      if (queues.get(slot) === settled) queues.delete(slot);
    });
    return run;
  }

  /** A save allowance per slot, like the rooms' messages. @param {string} slot */
  function take(slot) {
    const now = Date.now();
    const b = buckets.get(slot) ?? { tokens: limits.syncBurst, refilled: now };
    b.tokens = Math.min(limits.syncBurst, b.tokens + (now - b.refilled) / limits.syncEveryMs);
    b.refilled = now;
    buckets.set(slot, b);
    if (b.tokens < 1) return false;
    b.tokens--;
    return true;
  }

  /** @param {string} address */
  function mayMake(address) {
    const now = Math.floor(Date.now() / 3_600_000);
    if (now !== hour) {
      hour = now;
      made.clear();
      madeInAll = 0;
    }
    if ((made.get(address) ?? 0) >= limits.newSlotsPerHour) return false;
    if (madeInAll >= limits.newSlotsPerHourInAll) return false;
    add(made, address, 1);
    madeInAll++;
    return true;
  }

  return {
    /**
     * Devices ask every minute, and nearly always have the latest copy already.
     * @param {import("node:http").ServerResponse} res
     * @param {string} slot
     * @param {string | null} have The first 32 hex digits of the SHA-256 of the sealed copy the
     *   caller has. Not its revision: a slot deleted and made again counts from 1 once more.
     */
    async read(res, slot, have) {
      await ready;
      const saved = await load(slot);
      if (!saved) return reply(res, 404, JSON.stringify({ rev: 0 }), JSON_TYPE);
      // Reading counts as use: a copy someone still opens isn't deleted.
      const now = new Date();
      await utimes(file(slot), now, now).catch(() => {});
      const print = createHash("sha256").update(saved.data).digest("hex").slice(0, 32);
      if (have === print) {
        res.writeHead(204);
        res.end();
      } else reply(res, 200, JSON.stringify(saved), JSON_TYPE);
    },

    /**
     * @param {import("node:http").IncomingMessage} req
     * @param {import("node:http").ServerResponse} res
     * @param {string} slot
     * @param {string | null} revParam
     * @param {string} address
     */
    async write(req, res, slot, revParam, address) {
      const rev = Number(revParam);
      if (!revParam || !Number.isInteger(rev) || rev < 0) {
        req.resume();
        return reply(res, 400, "rev must be a whole number");
      }
      const body = await readBody(req, res, limits.syncBody);
      if (body === null) return;
      if (!SEALED.test(body)) return reply(res, 400, "not a sealed message");
      if (!take(slot)) return reply(res, 429, "slow down", { "Retry-After": "2" });
      await ready;
      await queued(slot, async () => {
        const saved = await load(slot);
        const current = saved?.rev ?? 0;
        if (rev !== current) return reply(res, 409, JSON.stringify({ rev: current }), JSON_TYPE);
        const next = { rev: current + 1, data: body };
        const text = JSON.stringify(next);
        const grows = onDisk(text.length) - (saved ? onDisk(JSON.stringify(saved).length) : 0);
        const full = saved
          ? grows > 0 && bytes + grows > limits.syncBytesMost
          : count >= limits.slots || bytes + grows > limits.syncBytes;
        if (full || (!saved && !mayMake(address))) {
          if (!saved) buckets.delete(slot);
          return full
            ? reply(res, 507, "full", { "Retry-After": "3600" })
            : reply(res, 429, "too many new slots");
        }
        // Counted before it's written: saves to other slots may be under way.
        bytes += grows;
        if (!saved) count++;
        const tmp = join(dir, `${slot}.${randomBytes(6).toString("hex")}.tmp`);
        try {
          await writeFile(tmp, text, { mode: 0o600 });
          await rename(tmp, file(slot));
        } catch (error) {
          bytes -= grows;
          if (!saved) count--;
          await unlink(tmp).catch(() => {});
          throw error;
        }
        reply(res, 200, JSON.stringify({ rev: next.rev }), JSON_TYPE);
      });
    },

    /** @param {import("node:http").ServerResponse} res @param {string} slot */
    async remove(res, slot) {
      await ready;
      await drop(slot);
      res.writeHead(204);
      res.end();
    },

    stats: () => ({ slots: count, syncBytes: bytes }),
    stop: () => clearInterval(timer),
    ready,
  };
}

/** What a file of `size` bytes takes on disk, in the usual 4 KiB blocks. @param {number} size */
const onDisk = (size) => Math.ceil(size / 4096) * 4096;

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

// Run directly (as systemd does): listen on PORT, 127.0.0.1 only. Sync copies go in SYNC_DIR.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const relay = createRelay({ syncDir: process.env.SYNC_DIR || null });
  await relay.ready;
  const port = Number(process.env.PORT ?? 8790);
  await relay.listen(port, process.env.HOST ?? "127.0.0.1");
  console.log(`Fogroll relay listening on port ${port}`);
  const stop = () => void relay.close().then(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
