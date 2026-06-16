// OTP store with a Redis-or-memory backend.
// Uses Redis when connected; otherwise an in-process Map with TTL so dev works
// without a running Redis. Memory store is per-process only (fine for a single dev server).
const redis = require("../../config/redis");

const mem = new Map(); // key -> { value, expiresAt }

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
    async del(key) {
        if (redis.isReady) {
            try { await redis.client.del(key); return; } catch (_) { /* fall through */ }
        }
        mem.delete(key);
    }
};
