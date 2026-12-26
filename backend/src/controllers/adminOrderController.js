const Order = require("../models/Order");
const Product = require("../models/Product");
const { settleStock } = require("../services/orders");
const { processRefunds } = require("../services/payments");
const { cancelAndRefund } = require("./orderController");
const { toCsv } = require("../services/csv");
const { news } = require("../services/live");
const { LABELS, UPDATE_TYPES } = require("../services/tracking");
const { TO_SHIP, REFUND_ISSUE, COD_DUE } = require("../services/stats");
const { HttpError, isId } = require("../utils/http");

const VIEWS = {
    TO_SHIP,
    COD_DUE,
    UNPAID: { status: "PLACED", paymentMethod: { $ne: "COD" } },
    REFUNDS: { "refunds.0": { $exists: true } },
    REFUND_ISSUES: REFUND_ISSUE
};
const EXPORT_LIMIT = 10_000;

// Notes are for the shop only, so they have to be asked for.
const forAdmin = (query) => query.select("+adminNote").populate("user", "phone name");
const find = async (id) => {
    const order = isId(id) && (await forAdmin(Order.findOne({ _id: id, status: { $ne: "PENDING" } })));
    if (!order) throw new HttpError(404, "Order not found");
    return order;
};

const text = (value, name, max) => {
    if (typeof value !== "string" || value.length > max) throw new HttpError(400, `Invalid ${name}`);
    return value.trim();
};
const day = (value, name) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) throw new HttpError(400, `Invalid ${name}`);
    const date = new Date(`${value}T00:00:00+05:30`);
    if (Number.isNaN(date.getTime())) throw new HttpError(400, `Invalid ${name}`);
    return date;
};

// ?view= or ?status=, ?q= (order number, phone or name), ?from= &to= (days, inclusive)
function filterFrom({ view, status, q, from, to }) {
    const and = [{ status: { $ne: "PENDING" } }];
    if (typeof view === "string" && Object.hasOwn(VIEWS, view)) and.push(VIEWS[view]);
    if (typeof status === "string" && status) and.push({ status });
    if (typeof from === "string" && from) and.push({ createdAt: { $gte: day(from, "from") } });
    if (typeof to === "string" && to) and.push({ createdAt: { $lt: new Date(day(to, "to").getTime() + 86_400_000) } });
    if (typeof q === "string" && q.trim()) {
        const term = q.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const or = [
            { "shippingAddress.name": { $regex: term, $options: "i" } },
            { "shippingAddress.phone": { $regex: term } },
            { "shipment.trackingNumber": { $regex: term, $options: "i" } }
        ];
        // The order number customers see is the end of the id.
        if (/^[a-f\d]{4,24}$/i.test(term)) {
            or.push({ $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: `${term}$`, options: "i" } } });
        }
        and.push({ $or: or });
    }
    return { $and: and };
}

const listOrders = async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const filter = filterFrom(req.query);
    const [orders, total] = await Promise.all([
        forAdmin(Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 50).limit(50)),
        Order.countDocuments(filter)
    ]);
    res.json({ success: true, page, total, orders });
};

const getOrder = async (req, res) => res.json({ success: true, order: await find(req.params.id) });

const exportOrders = async (req, res) => {
    const orders = await forAdmin(Order.find(filterFrom(req.query)).sort({ createdAt: -1 }).limit(EXPORT_LIMIT));
    const time = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" });
    const header = [
        "Order", "Date", "Status", "Payment", "Name", "Phone", "Address", "City", "State", "PIN code", "Items",
        "Subtotal", "Coupon", "Coupon discount", "Delivery", "Online discount", "COD fee", "Total",
        "Razorpay payment", "Refund", "Courier", "Tracking number", "Note"
    ];
    const rows = orders.map((o) => {
        const a = o.shippingAddress || {};
        const cod = o.paymentMethod === "COD";
        return [
            String(o._id).slice(-8).toUpperCase(), time.format(o.createdAt), o.status, o.paymentMethod,
            a.name, a.phone || o.user?.phone, [a.line1, a.line2].filter(Boolean).join(", "), a.city, a.state, a.pincode,
            o.items.map((i) => `${i.quantity} x ${i.name} (${i.packSize})`).join("; "),
            o.subtotal, o.coupon?.code, o.coupon?.discount || 0, o.deliveryFee || 0,
            cod ? 0 : o.prepaidOffer || 0, cod ? o.codFee || 0 : 0, o.total,
            o.payment?.paymentId, o.refunds.map((r) => r.status).join("; "),
            o.shipment?.courier, o.shipment?.trackingNumber, o.adminNote
        ];
    });
    res.set("Content-Type", "text/csv; charset=utf-8").send(toCsv(header, rows));
};

// What an order must be for each step. RETURNED is a COD parcel nobody paid for.
const ALLOWED_FROM = {
    SHIPPED: TO_SHIP,
    DELIVERED: { status: "SHIPPED" },
    RETURNED: COD_DUE
};

const link = (value) => {
    const url = text(value, "tracking link", 500);
    // It becomes a link on the customer's page, so nothing but a web address.
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw new HttpError(400, "The tracking link must start with https://");
    return url;
};
const shipmentFrom = (body) => ({
    ...(body.trackingUrl === undefined ? {} : { "shipment.trackingUrl": link(body.trackingUrl) }),
    ...(body.expectedAt === undefined ? {} : { "shipment.expectedAt": body.expectedAt ? day(String(body.expectedAt), "expected date") : null }),
    ...(body.courier === undefined ? {} : { "shipment.courier": text(body.courier, "courier", 60) }),
    ...(body.trackingNumber === undefined
        ? {}
        : { "shipment.trackingNumber": text(body.trackingNumber, "trackingNumber", 60) })
});

// PATCH /orders/:id/status { status, courier?, trackingNumber?, trackingUrl?, expectedAt?, restock? }
// restock (RETURNED only) puts the goods back on sale; leave it out if they are damaged.
const updateOrderStatus = async (req, res) => {
    const { status, restock } = req.body || {};
    if (typeof status !== "string" || !Object.hasOwn(ALLOWED_FROM, status)) {
        throw new HttpError(400, "status must be SHIPPED, DELIVERED or RETURNED");
    }
    if (!isId(req.params.id)) throw new HttpError(404, "Order not found");
    const now = new Date();
    // Atomic, so an order can't be shipped and cancelled at the same time, or returned twice.
    const order = await Order.findOneAndUpdate(
        { _id: req.params.id, ...ALLOWED_FROM[status] },
        {
            $set: {
                status,
                ...(status === "SHIPPED" ? { "shipment.shippedAt": now, ...shipmentFrom(req.body) } : {}),
                ...(status === "RETURNED" ? { "shipment.returnedAt": now } : {}),
                ...(status === "DELIVERED" ? { "shipment.deliveredAt": now } : {})
            }
        },
        { returnDocument: "after" }
    );
    if (!order) throw new HttpError(409, `This order can't become ${status} from its current status`);
    await settleStock(order);
    news(order.user, order._id, { SHIPPED: "Shipped", DELIVERED: "Delivered", RETURNED: "Returned to us" }[status]);
    if (status === "DELIVERED" && order.paymentMethod === "COD") {
        await Order.updateOne({ _id: order._id }, { "payment.paidAt": now }); // cash collected
    }
    if (status === "RETURNED" && restock === true) {
        for (const { product, packSize, quantity } of order.items) {
            await Product.updateOne({ _id: product, "variants.packSize": packSize }, { $inc: { "variants.$.stock": quantity } });
        }
    }
    res.json({ success: true, order: await find(req.params.id) });
};

// PATCH /orders/:id { courier?, trackingNumber?, trackingUrl?, expectedAt?, adminNote? }
const updateOrder = async (req, res) => {
    const { adminNote } = req.body || {};
    const changes = {
        ...shipmentFrom(req.body || {}),
        ...(adminNote === undefined ? {} : { adminNote: text(adminNote, "adminNote", 1000) })
    };
    const { _id } = await find(req.params.id);
    await Order.updateOne({ _id }, { $set: changes });
    res.json({ success: true, order: await find(req.params.id) });
};

// POST /orders/:id/updates { type, place?, note? } — news for the customer while it travels
const addUpdate = async (req, res) => {
    const { type, place = "", note = "" } = req.body || {};
    if (!UPDATE_TYPES.includes(type)) throw new HttpError(400, `type must be one of ${UPDATE_TYPES.join(", ")}`);
    const update = { type, place: text(place, "place", 80), note: text(note, "note", 200), at: new Date() };
    const { _id } = await find(req.params.id);
    const order = await Order.findOneAndUpdate({ _id, status: "SHIPPED" }, { $push: { "shipment.updates": update } });
    if (!order) throw new HttpError(409, "Updates can only be added while the parcel is on its way");
    news(order.user, _id, LABELS[type]);
    res.status(201).json({ success: true, order: await find(req.params.id) });
};
const removeUpdate = async (req, res) => {
    const { _id } = await find(req.params.id);
    if (!isId(req.params.updateId)) throw new HttpError(404, "Update not found");
    await Order.updateOne({ _id }, { $pull: { "shipment.updates": { _id: req.params.updateId } } });
    res.json({ success: true, order: await find(req.params.id) });
};

const cancelOrder = async (req, res) => {
    await cancelAndRefund(() => find(req.params.id));
    res.json({ success: true, order: await find(req.params.id) });
};

// Try refunds again that Razorpay refused, for example because the balance was too low.
const retryRefunds = async (req, res) => {
    const { _id } = await find(req.params.id);
    const problem = { $or: [{ "r.status": "FAILED" }, { "r.status": "PENDING", "r.lastError": { $exists: true } }] };
    await Order.updateOne(
        { _id },
        { $set: { "refunds.$[r].status": "PENDING" }, $unset: { "refunds.$[r].leaseUntil": 1 } },
        { arrayFilters: [problem] }
    );
    await processRefunds(_id);
    res.json({ success: true, order: await find(req.params.id) });
};

module.exports = { listOrders, getOrder, exportOrders, updateOrderStatus, updateOrder, addUpdate, removeUpdate, cancelOrder, retryRefunds };
