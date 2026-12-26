const Order = require("../models/Order");
const payments = require("../services/payments");
const methods = require("../services/methods");
const razorpay = require("../services/razorpay");
const { findOwnOrder, parsePaymentMethod } = require("./orderController");
const { HttpError } = require("../utils/http");
const { RAZORPAY_KEY_ID, CURRENCY } = require("../config");

// GET /api/payments/methods
const listMethods = async (req, res) => res.json({ success: true, methods: await methods.available() });

// POST /api/payments/create { orderId, paymentMethod?, shippingAddress? }
// Online methods: returns what the frontend passes to Razorpay Checkout. Safe to retry.
// COD: confirms the order as cash on delivery (e.g. after an online payment failed).
// paymentMethod defaults to the one chosen at checkout.
const createPayment = async (req, res) => {
    const { orderId, shippingAddress } = req.body || {};
    const requested = parsePaymentMethod(req.body?.paymentMethod);
    let order = await findOwnOrder(req, orderId);

    if (shippingAddress && order.status === "PLACED") {
        order = await Order.findOneAndUpdate(
            { _id: order._id, status: "PLACED" },
            { shippingAddress },
            { returnDocument: "after", runValidators: true }
        );
        if (!order) throw new HttpError(409, "This order can no longer be paid");
    }
    if (order.status === "PLACED" && !order.shippingAddress) {
        throw new HttpError(400, "shippingAddress is required before payment");
    }

    const method = requested || order.paymentMethod;
    if (method === "COD") {
        order = await payments.switchToCod(order);
        return res.status(200).json({
            success: true,
            paymentMethod: "COD",
            message: "Order confirmed, pay in cash on delivery",
            order
        });
    }

    order = await payments.start(order);
    return res.status(200).json({
        success: true,
        paymentMethod: method,
        keyId: RAZORPAY_KEY_ID,
        razorpayOrderId: order.payment.gatewayOrderId,
        amount: payments.toPaise(order.onlineTotal), // in paise
        currency: CURRENCY,
        orderId: order._id,
        expiresAt: order.expiresAt,
        // Passed on to Razorpay Checkout, to show only the chosen method.
        config: methods.checkoutConfig(method)
    });
};

// POST /api/payments/verify — called by the frontend with Razorpay Checkout's response.
const verifyPayment = async (req, res) => {
    const {
        razorpay_order_id: gatewayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signature
    } = req.body || {};
    if (![gatewayOrderId, paymentId, signature].every((v) => v && typeof v === "string")) {
        throw new HttpError(
            400,
            "razorpay_order_id, razorpay_payment_id and razorpay_signature are required"
        );
    }
    if (!razorpay.isConfigured()) throw new HttpError(503, "Payments are not configured");
    if (!razorpay.checkoutSignatureValid(gatewayOrderId, paymentId, signature)) {
        throw new HttpError(400, "Invalid payment signature");
    }
    const order = await Order.findOne({ user: req.user.id, "payment.gatewayOrderId": gatewayOrderId });
    if (!order) throw new HttpError(404, "Order not found");

    const result = await payments.settle(order, paymentId);
    if (result.outcome === "PAID") {
        return res.status(200).json({ success: true, message: "Payment successful", order: result.order });
    }
    if (result.outcome === "REFUNDING") {
        return res.status(409).json({
            success: false,
            message: "This order could no longer be paid. Your money is being refunded.",
            order: result.order
        });
    }
    return res.status(202).json({
        success: false,
        message: "Payment is not confirmed yet, check the order again shortly",
        order: result.order
    });
};

// POST /api/payments/webhook — called by Razorpay. req.body is the raw Buffer, because
// the signature covers the exact bytes.
const webhook = async (req, res) => {
    if (
        !Buffer.isBuffer(req.body) ||
        !razorpay.webhookSignatureValid(req.body, req.headers["x-razorpay-signature"])
    ) {
        throw new HttpError(400, "Invalid signature");
    }
    await payments.handleWebhook(JSON.parse(req.body.toString("utf8")));
    return res.status(200).json({ success: true });
};

module.exports = { listMethods, createPayment, verifyPayment, webhook };
