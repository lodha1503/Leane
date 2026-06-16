const Cart = require("../models/Cart");
const Product = require("../models/Product");
const Order = require("../models/Order");

/*
 * placeOrder — the real concurrency guard.
 *
 * Why this fixes the "5 stock, 5 buyers at once" oversell:
 * Each item's stock is decremented with ONE atomic conditional update —
 *     findOneAndUpdate({ variant has stock >= qty }, { $inc: stock -qty })
 * MongoDB serializes writes per document, and re-checks the `stock >= qty`
 * predicate at write time, so only as many requests as there is stock can win.
 * The rest get null back and are rejected. Stock can never go negative.
 *
 * All-or-nothing across multiple products (saga pattern):
 * We decrement items one by one and remember what we took. If any item can't be
 * satisfied, we roll back (compensate) every decrement already made with $inc +qty,
 * so a multi-item order never half-succeeds. (On a replica set you could instead
 * wrap this in a session.startTransaction(); the saga works on standalone Mongo too.)
 *
 * Idempotency: a repeated idempotencyKey returns the existing order instead of
 * charging / decrementing twice (double-checkout / double-click).
 */
const placeOrder = async (req, res) => {
    const userId = req.user.id;
    const idempotencyKey = req.body.idempotencyKey || req.headers["idempotency-key"];

    try {
        // Fast path: this order was already placed with the same key.
        if (idempotencyKey) {
            const existing = await Order.findOne({ user: userId, idempotencyKey });
            if (existing) {
                return res.status(200).json({
                    success: true,
                    idempotent: true,
                    message: "Order already placed",
                    order: existing
                });
            }
        }

        const cart = await Cart.findOne({ user: userId }).populate("items.product");
        if (!cart || cart.items.length === 0) {
            return res.status(400).json({ success: false, message: "Your cart is empty" });
        }

        const decremented = []; // { productId, packSize, quantity } for rollback
        const orderItems = [];
        let subtotal = 0;

        try {
            for (const item of cart.items) {
                const product = item.product;
                const packSize = Number(item.packSize);

                // Re-validate at checkout time (product could be deleted/deactivated since add).
                if (!product || !product.isActive) {
                    throw withCode("UNAVAILABLE", "A product in your cart is no longer available.");
                }
                const variant = product.variants.find((v) => Number(v.packSize) === packSize);
                if (!variant) {
                    throw withCode("UNAVAILABLE", `${product.name} (${packSize}-pack) is no longer available.`);
                }

                // Atomic conditional decrement — the anti-oversell guard.
                const updated = await Product.findOneAndUpdate(
                    {
                        _id: product._id,
                        variants: { $elemMatch: { packSize, stock: { $gte: item.quantity } } }
                    },
                    { $inc: { "variants.$.stock": -item.quantity } },
                    { new: true }
                );

                if (!updated) {
                    throw withCode(
                        "OUT_OF_STOCK",
                        `Sorry, ${product.name} (${packSize}-pack) just went out of stock.`
                    );
                }

                decremented.push({ productId: product._id, packSize, quantity: item.quantity });
                orderItems.push({
                    product: product._id,
                    name: product.name,
                    packSize,
                    price: variant.price,
                    quantity: item.quantity
                });
                subtotal += variant.price * item.quantity;
            }

            // Persist the order (unique idempotencyKey blocks a duplicate at the DB level).
            const order = await Order.create({
                user: userId,
                items: orderItems,
                subtotal,
                status: "PLACED",
                ...(idempotencyKey ? { idempotencyKey } : {})
            });

            // Clear the cart so it can't be checked out again.
            await Cart.findOneAndUpdate({ user: userId }, { $set: { items: [] } });

            return res.status(201).json({
                success: true,
                message: "Order placed successfully",
                order
            });
        } catch (err) {
            // Roll back every decrement we already made (compensating action).
            await rollback(decremented);

            // Two requests with the same key raced past the fast-path check.
            if (err && err.code === 11000 && idempotencyKey) {
                const existing = await Order.findOne({ user: userId, idempotencyKey });
                if (existing) {
                    return res.status(200).json({
                        success: true,
                        idempotent: true,
                        message: "Order already placed",
                        order: existing
                    });
                }
            }

            const message = err && err.expose ? err.message : "Checkout failed, please try again.";
            return res.status(409).json({ success: false, message });
        }
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

const getOrders = async (req, res) => {
    try {
        const orders = await Order.find({ user: req.user.id }).sort({ createdAt: -1 });
        return res.status(200).json({ success: true, orders });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// --- helpers ---
function withCode(code, message) {
    const e = new Error(message);
    e.code = code;
    e.expose = true; // safe to show this message to the client
    return e;
}

async function rollback(decremented) {
    for (const d of decremented) {
        try {
            await Product.updateOne(
                { _id: d.productId, "variants.packSize": d.packSize },
                { $inc: { "variants.$.stock": d.quantity } }
            );
        } catch (_) {
            // best-effort restore; log in a real system for reconciliation
        }
    }
}

module.exports = { placeOrder, getOrders };
