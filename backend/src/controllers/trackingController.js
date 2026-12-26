const Order = require("../models/Order");
const otpStore = require("../utils/otpStore");
const { findOwnOrder } = require("./orderController");
const { track } = require("../services/tracking");
const { HttpError, clientIp } = require("../utils/http");

const WINDOW_SECONDS = 600;
const MAX_TRIES = 30;

// GET /api/orders/:id/tracking — for the customer who is logged in
const trackOwn = async (req, res) => {
    res.json({ success: true, tracking: track(await findOwnOrder(req, req.params.id)) });
};

// POST /api/track { number, phone } — without a login. Both have to match, and the answer
// doesn't say which one was wrong.
const trackByNumber = async (req, res) => {
    const { number, phone } = req.body || {};
    const id = typeof number === "string" ? number.trim().replace(/^#/, "").toLowerCase() : "";
    if (!/^[a-f\d]{8}$/.test(id)) throw new HttpError(400, "The order number has 8 letters and digits");
    if (typeof phone !== "string" || !/^\d{10}$/.test(phone)) throw new HttpError(400, "Enter the 10-digit mobile number of the order");
    if ((await otpStore.incr(`track:${clientIp(req)}`, WINDOW_SECONDS)) > MAX_TRIES) {
        throw new HttpError(429, "Too many tries, please wait a few minutes");
    }
    const orders = await Order.find({ "shippingAddress.phone": phone, status: { $ne: "PENDING" } });
    const order = orders.find((o) => String(o._id).endsWith(id));
    if (!order) throw new HttpError(404, "We couldn't find an order with this number and mobile number");
    res.json({ success: true, tracking: track(order) });
};

module.exports = { trackOwn, trackByNumber };
