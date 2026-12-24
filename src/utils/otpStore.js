// OTP store with a Redis-or-memory backend.
// Uses Redis when connected; otherwise an in-process Map with TTL so dev works
// without a running Redis. Memory store is per-process only (fine for a single dev server).
const redis = require("../../config/redis");

const mem = new Map(); // key -> { value, expiresAt }

// Drop expired entries so the map can't grow forever.
setInterval(() => {
    for (const [key, entry] of mem) if (Date.now() > entry.expiresAt) mem.delete(key);
}, 60_000).unref();

const memSet = (key, value, ttlSec) =>
    mem.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 });

const memGet = (key) => {
    const entry = mem.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) { mem.delete(key); return null; }
    return entry.value;
};

module.exports = {
    async set(key, value, ttlSec) {
        if (redis.isReady) {
            try { await redis.client.set(key, value, { EX: ttlSec }); return; } catch (_) { /* fall through */ }
        }
        memSet(key, value, ttlSec);
    },
    async get(key) {
        if (redis.isReady) {
            try { return await redis.client.get(key); } catch (_) { /* fall through */ }
        }
        return memGet(key);
    },
    // Returns true if the key existed: of several parallel deletes only one gets true.
    async del(key) {
        if (redis.isReady) {
            try { return (await redis.client.del(key)) > 0; } catch (_) { /* fall through */ }
        }
        return mem.delete(key);
    },
    // Counter that resets ttlSec after its first increment. Returns the new count.
    async incr(key, ttlSec) {
        if (redis.isReady) {
            try {
                const [, count] = await redis.client.multi()
                    .set(key, 0, { EX: ttlSec, NX: true })
                    .incr(key)
                    .exec();
                return Number(count);
            } catch (_) { /* fall through */ }
        }
        const count = (memGet(key) || 0) + 1;
        if (count === 1) memSet(key, count, ttlSec);
        else mem.get(key).value = count;
        return count;
    }
};
