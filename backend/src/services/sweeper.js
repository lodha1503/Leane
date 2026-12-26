const Order = require("../models/Order");
const settings = require("./settings");
const razorpay = require("./razorpay");
const { cancel, settleStock, discardPending } = require("./orders");
const { settle, processRefunds } = require("./payments");

const ABANDONED_CHECKOUT_MS = 2 * 60_000;

/*
 * Finishes whatever was left half-done: unpaid orders past their window, checkouts
 * interrupted by a crash, stock not yet returned, refunds not yet sent. Every step is
 * atomic or repeatable, so several server processes can run this at the same time.
 */
async function sweep() {
    const now = new Date();

    await each({ status: "PENDING", createdAt: { $lte: new Date(now - ABANDONED_CHECKOUT_MS) } }, discardPending);

    await each({ status: "PLACED", expiresAt: { $lte: now } }, async (order) => {
        // Before giving up, ask whether it was paid and we just never heard. If Razorpay
        // can't be reached this throws, and the order is retried on the next sweep.
        const gatewayOrderId = order.payment?.gatewayOrderId;
        if (gatewayOrderId && razorpay.isConfigured()) {
            const payments = await razorpay.getOrderPayments(gatewayOrderId);
            const good = payments.find((p) => p.status === "captured" || p.status === "authorized");
            if (good && (await settle(order, good.id)).outcome === "PAID") return;
        }
        await cancel(order, ["PLACED"]);
    });

    await each({ stockState: "HELD", status: { $in: ["CANCELLED", "SHIPPED", "DELIVERED", "RETURNED"] } }, settleStock);

    if (razorpay.isConfigured()) await each({ "refunds.status": "PENDING" }, (o) => processRefunds(o._id));
}

// One bad order must not block the rest.
async function each(filter, fn) {
    for (const order of await Order.find(filter).sort({ updatedAt: 1 }).limit(100)) {
        try {
            await fn(order);
        } catch (err) {
            console.error(`Sweep of order ${order._id} failed:`, err.message);
        }
    }
}

function startSweeper(intervalMs = 60_000) {
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        try {
            await settings.load();
            await sweep();
        } catch (err) {
            console.error("Sweep failed:", err.message);
        } finally {
            running = false;
        }
    };
    run();
    return setInterval(run, intervalMs);
}

module.exports = { sweep, startSweeper };
