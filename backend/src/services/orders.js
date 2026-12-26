const Cart = require("../models/Cart");
const Order = require("../models/Order");
const { reserve, releaseAll, consumeAll } = require("./stock");
const { addLine, claimLines } = require("./cart");
const coupons = require("./coupons");
const { price, codTotal } = require("./pricing");
const { HttpError } = require("../utils/http");
const methods = require("./methods");
const config = require("../config");
const { PAYMENT_WINDOW_MINUTES } = config;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/*
 * Turn the cart into an order with its stock reserved. All-or-nothing, and
 * recoverable if the process dies at any point (standalone MongoDB has no
 * multi-document transactions):
 *
 *   1. write a PENDING order first, so there is always a record of what we may hold
 *   2. reserve stock item by item (atomic, never goes below zero)
 *   3. take a use of the coupon, if there is one
 *   4. claim the cart lines (only one of several parallel checkouts can)
 *   5. PENDING -> PLACED
 *
 * A failure undoes the earlier steps; after a crash the sweeper does it instead.
 */
async function checkout(userId, { idempotencyKey, shippingAddress, paymentMethod, couponCode }) {
    if (idempotencyKey) {
        const existing = await findByKey(userId, idempotencyKey);
        if (existing) return { order: existing, idempotent: true };
    }

    const cart = await Cart.findOne({ user: userId }).populate("items.product");
    if (!cart || cart.items.length === 0) {
        // A parallel request with the same key may have just emptied it.
        const existing = idempotencyKey && (await findByKey(userId, idempotencyKey));
        if (existing) return { order: existing, idempotent: true };
        throw new HttpError(400, "Your cart is empty");
    }

    const items = snapshot(cart);
    let early;
    if (couponCode) {
        try {
            early = await coupons.check(userId, couponCode, total(items));
        } catch (err) {
            // "Already used" may mean by a parallel request with the same key.
            const existing = idempotencyKey && (await findByKey(userId, idempotencyKey));
            if (existing) return { order: existing, idempotent: true };
            throw err;
        }
    }
    const codFee = paymentMethod === "COD" ? config.COD_FEE : 0;
    if (paymentMethod === "COD") methods.requireCod(codTotal(price(total(items), early), codFee));
    let order;
    try {
        order = await Order.create({
            user: userId,
            items,
            ...price(total(items), early),
            shippingAddress,
            paymentMethod,
            codFee,
            status: "PENDING",
            stockState: "HELD",
            ...(idempotencyKey ? { idempotencyKey } : {})
        });
    } catch (err) {
        if (err.code !== 11000) throw err;
        const existing = await findByKey(userId, idempotencyKey);
        if (existing) return { order: existing, idempotent: true };
        throw new HttpError(409, "Checkout failed, please try again.");
    }

    let claimed = false;
    try {
        for (const item of items) {
            const product = await reserve(order._id, item);
            if (!product) {
                throw new HttpError(
                    409,
                    `Sorry, ${item.name} (${item.packSize}-pack) is out of stock or no longer available in that quantity.`
                );
            }
            // Charge the price as of the reservation, not as of the cart read.
            item.price = product.variants.find((v) => v.packSize === item.packSize).price;
        }

        // Again, because prices may have changed since the cart was read.
        const coupon = couponCode && (await coupons.check(userId, couponCode, total(items)));
        if (coupon) await coupons.claim(coupon, order._id, userId);

        claimed = await claimLines(userId, cart.items);
        if (!claimed) throw new HttpError(409, "Your cart changed during checkout, please try again.");

        const placed = await Order.findOneAndUpdate(
            { _id: order._id, status: "PENDING" },
            {
                status: "PLACED",
                items,
                ...price(total(items), coupon),
                // Cash on delivery has nothing to wait for.
                ...(paymentMethod === "COD"
                    ? {}
                    : { expiresAt: new Date(Date.now() + PAYMENT_WINDOW_MINUTES * 60_000) })
            },
            { returnDocument: "after" }
        );
        if (!placed) throw new HttpError(409, "Checkout took too long, please try again.");
        return { order: placed, idempotent: false };
    } catch (err) {
        const undone = await discardPending(order);
        // The PLACED write went through and only its reply was lost.
        if (!undone) return { order: await Order.findById(order._id), idempotent: false };
        if (claimed) for (const item of items) await addLine(userId, item);
        throw err;
    }
}

// Combine lines for the same variant and order by product, so parallel checkouts
// compete for the same item first.
function snapshot(cart) {
    const byVariant = new Map();
    for (const { product, packSize, quantity } of cart.items) {
        if (!product || !product.isActive) {
            throw new HttpError(409, "A product in your cart is no longer available.");
        }
        const variant = product.variants.find((v) => v.packSize === packSize);
        if (!variant) {
            throw new HttpError(409, `${product.name} (${packSize}-pack) is no longer available.`);
        }
        const key = `${product._id}:${packSize}`;
        const seen = byVariant.get(key);
        if (seen) seen.quantity += quantity;
        else byVariant.set(key, { product: product._id, name: product.name, packSize, price: variant.price, quantity });
    }
    return [...byVariant.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, item]) => item);
}

const total = (items) =>
    Math.round(items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;

// The order for this key; if a parallel request is still working on it, wait briefly.
async function findByKey(userId, idempotencyKey) {
    for (let i = 0; i < 30; i++) {
        const order = await Order.findOne({ user: userId, idempotencyKey });
        if (!order || order.status !== "PENDING") return order;
        await sleep(100);
    }
    throw new HttpError(409, "This checkout is still being processed, please retry in a moment.");
}

// Undo a checkout that never completed. Freeing the key lets the client retry with it.
// Returns false, touching nothing, if the order turns out to be placed after all.
async function discardPending(order) {
    await Order.updateOne(
        { _id: order._id, status: "PENDING" },
        { $set: { status: "CANCELLED" }, $unset: { idempotencyKey: 1 } }
    );
    const current = await Order.findById(order._id);
    if (current && current.status !== "CANCELLED") return false;
    await releaseAll(order);
    await coupons.release(order);
    await Order.deleteOne({ _id: order._id, status: "CANCELLED" });
    return true;
}

/*
 * Cancel an order that is still in one of `from`. The status change is atomic, so
 * cancelling races safely against payment and shipping: exactly one of them wins.
 * A paid order gets its refund recorded in the same write.
 */
async function cancel(order, from) {
    const paymentId = order.payment?.paymentId;
    const cancelled = await Order.findOneAndUpdate(
        {
            _id: order._id,
            status: { $in: from },
            "payment.paymentId": paymentId ?? null
        },
        {
            $set: { status: "CANCELLED", cancelledAt: new Date() },
            ...(paymentId ? { $push: { refunds: { paymentId, reason: "Order cancelled" } } } : {})
        },
        { returnDocument: "after" }
    );
    if (cancelled) await settleStock(cancelled);
    return cancelled;
}

// Bring reservations in line with a final order status. Safe to repeat.
async function settleStock(order) {
    const cancelled = order.status === "CANCELLED";
    await (cancelled ? releaseAll(order) : consumeAll(order));
    if (cancelled) await coupons.release(order);
    await Order.updateOne(
        { _id: order._id, stockState: "HELD" },
        { stockState: cancelled ? "RELEASED" : "CONSUMED" }
    );
}

module.exports = { checkout, cancel, settleStock, discardPending };
