const Order = require("../models/Order");
const User = require("../models/User");
const { checkout, cancel } = require("../services/orders");
const { processRefunds } = require("../services/payments");
const { ALL: PAYMENT_METHODS } = require("../services/methods");
const coupons = require("../services/coupons");
const { HttpError, isId } = require("../utils/http");

// Someone else's order looks the same as one that doesn't exist.
const findOwnOrder = async (req, id) => {
    const order = isId(id) && (await Order.findOne({ _id: id, user: req.user.id, status: { $ne: "PENDING" } }));
    if (!order) throw new HttpError(404, "Order not found");
    return order;
};

const parsePaymentMethod = (value) => {
    if (value === undefined) return undefined;
    if (!PAYMENT_METHODS.includes(value)) {
        throw new HttpError(400, `paymentMethod must be one of ${PAYMENT_METHODS.join(", ")}`);
    }
    return value;
};

// POST /api/orders/checkout — the concurrency handling is in services/orders.js
const placeOrder = async (req, res) => {
    const body = req.body || {};
    const idempotencyKey = body.idempotencyKey || req.headers["idempotency-key"];
    if (idempotencyKey && (typeof idempotencyKey !== "string" || idempotencyKey.length > 200)) {
        throw new HttpError(400, "Invalid idempotencyKey");
    }

    const paymentMethod = parsePaymentMethod(body.paymentMethod) || "ONLINE";
    if (paymentMethod === "COD" && !body.shippingAddress) {
        throw new HttpError(400, "shippingAddress is required for cash on delivery");
    }

    if (await User.exists({ _id: req.user.id, isBlocked: true })) {
        throw new HttpError(403, "This account can't place orders. Please contact us.");
    }

    const { order, idempotent } = await checkout(req.user.id, {
        idempotencyKey,
        shippingAddress: body.shippingAddress,
        paymentMethod,
        couponCode: coupons.normalize(body.couponCode)
    });
    return res.status(idempotent ? 200 : 201).json({
        success: true,
        ...(idempotent ? { idempotent: true } : {}),
        message: idempotent ? "Order already placed" : "Order placed successfully",
        order
    });
};

const getOrders = async (req, res) => {
    const orders = await Order.find({ user: req.user.id, status: { $ne: "PENDING" } }).sort({ createdAt: -1 });
    return res.status(200).json({ success: true, orders });
};

const getOrder = async (req, res) => {
    return res.status(200).json({ success: true, order: await findOwnOrder(req, req.params.id) });
};

// Allowed until the order ships. A paid order is refunded in full.
const cancelAndRefund = async (load) => {
    let order;
    // Second round: the order was paid or cancelled between our read and our write.
    for (let attempt = 0; attempt < 2; attempt++) {
        order = await load();
        if (order.status === "CANCELLED") break;
        const cancelled = await cancel(order, ["PLACED", "PAID"]);
        if (cancelled) {
            order = cancelled.refunds.length ? await processRefunds(cancelled._id) : cancelled;
            break;
        }
    }
    if (order.status !== "CANCELLED") {
        throw new HttpError(409, `Order is ${order.status.toLowerCase()} and can't be cancelled`);
    }
    return order;
};
const cancelOrder = async (req, res) => {
    const order = await cancelAndRefund(() => findOwnOrder(req, req.params.id));
    return res.status(200).json({ success: true, message: "Order cancelled", order });
};

module.exports = { placeOrder, getOrders, getOrder, cancelOrder, cancelAndRefund, findOwnOrder, parsePaymentMethod };
