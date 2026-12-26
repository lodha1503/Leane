const Order = require("../models/Order");
const razorpay = require("./razorpay");
const methods = require("./methods");
const { HttpError } = require("../utils/http");
const config = require("../config");
const { codTotal } = require("./pricing");
const { CURRENCY } = config;

const toPaise = (rupees) => Math.round(rupees * 100);

// Create (or reuse) the Razorpay order the frontend opens its checkout with.
async function start(order) {
    if (!razorpay.isConfigured()) throw new HttpError(503, "Payments are not configured");
    if (order.status !== "PLACED") throw new HttpError(409, `Order is ${order.status.toLowerCase()}, it can't be paid`);
    if (order.expiresAt && order.expiresAt <= new Date()) {
        throw new HttpError(409, "The payment window for this order has ended, please order again");
    }
    if (order.payment?.gatewayOrderId) return order;

    const gatewayOrder = await razorpay.createOrder({
        amount: toPaise(order.onlineTotal),
        currency: CURRENCY,
        receipt: String(order._id)
    });
    // If a parallel request got here first, use its gateway order; ours is never shown
    // to anyone, so it can't be paid.
    const saved = await Order.findOneAndUpdate(
        { _id: order._id, status: "PLACED", "payment.gatewayOrderId": null },
        { "payment.gatewayOrderId": gatewayOrder.id },
        { returnDocument: "after" }
    );
    const current = saved || (await Order.findById(order._id));
    if (current.status !== "PLACED") throw new HttpError(409, "This order can no longer be paid");
    return current;
}

// Requiring an open payment window keeps this from racing the sweeper, which only
// cancels orders whose window has ended.
async function switchToCod(order) {
    if (order.paymentMethod !== "COD") methods.requireCod(codTotal(order, config.COD_FEE));
    const updated = await Order.findOneAndUpdate(
        {
            _id: order._id,
            status: "PLACED",
            $or: [{ paymentMethod: "COD" }, { expiresAt: { $gt: new Date() } }]
        },
        { $set: { paymentMethod: "COD", codFee: config.COD_FEE }, $unset: { expiresAt: 1 } },
        { returnDocument: "after" }
    );
    if (!updated) throw new HttpError(409, "This order can no longer be changed to cash on delivery");
    return updated;
}

/*
 * The one place where money turns into a PAID order. Called by the browser callback,
 * the webhook and the sweeper, in any order and any number of times.
 *
 * The payment is always re-read from Razorpay, so nothing here trusts the caller.
 * PLACED -> PAID is one atomic update. If money arrives for an order that can't take
 * it (cancelled, expired, already paid by another payment) it is refunded.
 *
 * Returns { outcome: "PAID" | "REFUNDING" | "NOT_CAPTURED", order }.
 */
async function settle(order, paymentId) {
    let payment = await razorpay.getPayment(paymentId);
    const amount = toPaise(order.onlineTotal);
    if (
        payment.order_id !== order.payment?.gatewayOrderId ||
        payment.amount !== amount ||
        payment.currency !== CURRENCY
    ) {
        console.error(`Payment ${paymentId} does not match order ${order._id}, needs manual review`);
        throw new HttpError(400, "Payment does not match this order");
    }

    // Accounts without auto-capture stop at "authorized"; the money isn't ours yet.
    // Uncaptured payments return to the customer by themselves, so for a dead order
    // there is nothing to do.
    if (payment.status === "authorized") {
        const { status } = await Order.findById(order._id);
        if (status === "PLACED") {
            try {
                payment = await razorpay.capture(paymentId, amount, CURRENCY);
            } catch (err) {
                payment = await razorpay.getPayment(paymentId); // captured by a parallel call?
                if (payment.status === "authorized") throw err;
            }
        }
    }
    const refunded = payment.status === "refunded";
    if (payment.status !== "captured" && !refunded) return { outcome: "NOT_CAPTURED", order };

    if (!refunded) {
        const paid = await Order.findOneAndUpdate(
            { _id: order._id, status: "PLACED" },
            {
                $set: {
                    status: "PAID",
                    // Also stops the courier collecting cash if this was a COD order.
                    paymentMethod: methods.fromGateway(payment.method),
                    codFee: 0,
                    "payment.paymentId": paymentId,
                    "payment.paidAt": new Date()
                },
                $unset: { "payment.lastError": 1 }
            },
            { returnDocument: "after" }
        );
        if (paid) return { outcome: "PAID", order: paid };
    }

    const current = await Order.findById(order._id);
    if (current.payment.paymentId === paymentId && current.status !== "CANCELLED") {
        return { outcome: "PAID", order: current };
    }
    if (refunded) return { outcome: "REFUNDING", order: current };

    await Order.updateOne(
        { _id: order._id, "refunds.paymentId": { $ne: paymentId } },
        { $push: { refunds: { paymentId, reason: `Received while order was ${current.status}` } } }
    );
    return { outcome: "REFUNDING", order: await processRefunds(order._id) };
}

/*
 * Send refunds we owe to Razorpay. Errors are recorded, not thrown: the refund stays
 * PENDING and the sweeper tries again. A short lease keeps parallel workers off the
 * same refund, and we check amount_refunded first in case an earlier attempt went
 * through but we never saw the answer.
 */
async function processRefunds(orderId) {
    for (;;) {
        const now = new Date();
        const due = { status: "PENDING", $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] };
        const before = await Order.findOneAndUpdate(
            { _id: orderId, refunds: { $elemMatch: due } },
            {
                $set: { "refunds.$.leaseUntil": new Date(now.getTime() + 120_000) },
                $unset: { "refunds.$.lastError": 1 }
            }
        );
        if (!before) return Order.findById(orderId);

        const { paymentId } = before.refunds.find(
            (r) => r.status === "PENDING" && (!r.leaseUntil || r.leaseUntil <= now)
        );
        let result;
        try {
            const payment = await razorpay.getPayment(paymentId);
            const owed = payment.amount - (payment.amount_refunded || 0);
            const refund = owed > 0 ? await razorpay.refund(paymentId, owed) : null;
            result = {
                "refunds.$.status": refund && refund.status !== "processed" ? "INITIATED" : "PROCESSED",
                ...(refund ? { "refunds.$.refundId": refund.id } : {})
            };
        } catch (err) {
            console.error(`Refund of ${paymentId} (order ${orderId}) failed, will retry:`, err.message);
            result = { "refunds.$.lastError": err.message };
        }
        // Match on PENDING so we never overwrite a webhook that arrived first.
        await Order.updateOne(
            { _id: orderId, refunds: { $elemMatch: { paymentId, status: "PENDING" } } },
            { $set: result }
        );
    }
}

// Signature is already verified. Throwing makes Razorpay deliver the event again.
async function handleWebhook({ event, payload }) {
    const payment = payload?.payment?.entity;
    const refund = payload?.refund?.entity;

    if (["payment.authorized", "payment.captured", "order.paid"].includes(event) && payment?.order_id) {
        const order = await Order.findOne({ "payment.gatewayOrderId": String(payment.order_id) });
        if (order) await settle(order, String(payment.id));
    } else if (event === "payment.failed" && payment?.order_id) {
        // Not final: the customer can try again on the same order.
        await Order.findOneAndUpdate(
            { "payment.gatewayOrderId": String(payment.order_id), status: "PLACED" },
            { "payment.lastError": String(payment.error_description || "Payment failed") }
        );
    } else if ((event === "refund.processed" || event === "refund.failed") && refund?.payment_id) {
        const failed = event === "refund.failed";
        if (failed) console.error(`Refund ${refund.id} failed at Razorpay, needs manual review`);
        await Order.findOneAndUpdate(
            { refunds: { $elemMatch: { paymentId: String(refund.payment_id), status: { $ne: "PROCESSED" } } } },
            { $set: { "refunds.$.status": failed ? "FAILED" : "PROCESSED", "refunds.$.refundId": String(refund.id) } }
        );
    }
}

module.exports = { start, switchToCod, settle, processRefunds, handleWebhook, toPaise };
