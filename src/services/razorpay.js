const crypto = require("crypto");
const config = require("../config");

// Small client for the few Razorpay REST calls we need.
const API = "https://api.razorpay.com/v1";

const isConfigured = () => !!(config.RAZORPAY_KEY_ID && config.RAZORPAY_KEY_SECRET);

async function request(method, path, body) {
    if (!isConfigured()) throw new Error("Razorpay keys are not configured");
    const auth = Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString("base64");
    const res = await fetch(API + path, {
        method,
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(10_000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(`Razorpay ${method} ${path}: ${data.error?.description || res.status}`);
        err.gatewayStatus = res.status;
        throw err;
    }
    return data;
}

function signatureMatches(payload, signature, secret) {
    if (!secret || typeof signature !== "string") return false;
    const expected = Buffer.from(crypto.createHmac("sha256", secret).update(payload).digest("hex"));
    const given = Buffer.from(signature);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// Razorpay Checkout display config: UPI only. It offers the customer's UPI apps itself.
const UPI_ONLY = {
    display: {
        blocks: { upi: { name: "Pay via UPI", instruments: [{ method: "upi" }] } },
        sequence: ["block.upi"],
        preferences: { show_default_blocks: false }
    }
};

module.exports = {
    UPI_ONLY,
    isConfigured,
    // Amounts are in paise.
    createOrder: ({ amount, currency, receipt }) => request("POST", "/orders", { amount, currency, receipt }),
    getPayment: (id) => request("GET", `/payments/${encodeURIComponent(id)}`),
    getOrderPayments: async (id) => (await request("GET", `/orders/${encodeURIComponent(id)}/payments`)).items,
    capture: (id, amount, currency) =>
        request("POST", `/payments/${encodeURIComponent(id)}/capture`, { amount, currency }),
    refund: (id, amount) => request("POST", `/payments/${encodeURIComponent(id)}/refund`, { amount }),
    checkoutSignatureValid: (gatewayOrderId, paymentId, signature) =>
        signatureMatches(`${gatewayOrderId}|${paymentId}`, signature, config.RAZORPAY_KEY_SECRET),
    webhookSignatureValid: (rawBody, signature) =>
        signatureMatches(rawBody, signature, config.RAZORPAY_WEBHOOK_SECRET)
};
