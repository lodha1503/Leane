const { createClient } = require("redis");

// Redis is optional. If it isn't reachable we fall back to an in-memory OTP
// store (see src/utils/otpStore.js) so the app still runs in dev.
const state = { client: null, isReady: false };

if (process.env.REDIS_URL) {
    const client = createClient({ url: process.env.REDIS_URL });

    client.on("error", () => { state.isReady = false; }); // swallow to avoid noisy logs
    client.on("ready", () => { state.isReady = true; console.log("Redis Connected"); });
    client.on("end", () => { state.isReady = false; });

    client.connect().catch((err) => {
        console.log("Redis unavailable, using in-memory OTP store:", err.message);
    });

    state.client = client;
} else {
    console.log("REDIS_URL not set — using in-memory OTP store (dev only).");
}

module.exports = state;
