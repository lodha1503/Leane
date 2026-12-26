const Order = require("../models/Order");
const Product = require("../models/Product");
const User = require("../models/User");
const config = require("../config");

const TZ = "+05:30"; // the shop's day, wherever the server runs
const DAY = 86_400_000;
const OFFSET = 5.5 * 3_600_000;

const TO_SHIP = { $or: [{ status: "PAID" }, { status: "PLACED", paymentMethod: "COD" }] };
// A sale is an order that was paid, or cash on delivery that is confirmed and not refused.
const SOLD = { $or: [{ status: { $in: ["PAID", "SHIPPED", "DELIVERED"] } }, { status: "PLACED", paymentMethod: "COD" }] };
const REFUND_ISSUE = {
    refunds: { $elemMatch: { $or: [{ status: "FAILED" }, { status: "PENDING", lastError: { $exists: true } }] } }
};
const COD_DUE = { status: "SHIPPED", paymentMethod: "COD" };

// The `total` virtual of models/Order.js, for aggregations.
const or0 = (field) => ({ $ifNull: [field, 0] });
const IS_COD = { $eq: ["$paymentMethod", "COD"] };
const TOTAL = {
    $round: [
        {
            $subtract: [
                { $add: ["$subtotal", or0("$deliveryFee"), { $cond: [IS_COD, or0("$codFee"), 0] }] },
                { $add: [or0("$coupon.discount"), { $cond: [IS_COD, 0, or0("$prepaidOffer")] }] }
            ]
        },
        2
    ]
};
const SUM = { sales: { $sum: TOTAL }, orders: { $sum: 1 } };
const tidy = ({ sales = 0, orders = 0 } = {}) => ({ sales: Math.round(sales * 100) / 100, orders });

// What needs doing now.
async function todo() {
    const [toShip, unpaid, refundIssues, [cod], products] = await Promise.all([
        Order.countDocuments(TO_SHIP),
        Order.countDocuments({ status: "PLACED", paymentMethod: { $ne: "COD" } }),
        Order.countDocuments(REFUND_ISSUE),
        Order.aggregate([{ $match: COD_DUE }, { $group: { _id: null, ...SUM } }]),
        Product.find({ isActive: true, "variants.stock": { $lte: config.LOW_STOCK_AT } }).lean()
    ]);
    const lowStock = products
        .flatMap((p) => p.variants
            .filter((v) => v.stock <= config.LOW_STOCK_AT)
            .map((v) => ({ product: p._id, name: p.name, packSize: v.packSize, stock: v.stock })))
        .sort((a, b) => a.stock - b.stock);
    return { toShip, unpaid, refundIssues, cashToCollect: tidy(cod), lowStock };
}

// The last `days` days including today, against the same stretch of time before it.
async function sales(days, now = new Date()) {
    const today = Math.floor((now.getTime() + OFFSET) / DAY) * DAY - OFFSET;
    const from = new Date(today - (days - 1) * DAY);
    const back = (d) => new Date(d.getTime() - days * DAY);
    const inRange = { $match: { ...SOLD, createdAt: { $gte: from, $lte: now } } };
    const [[total], [previous], byDay, methods, products, newCustomers] = await Promise.all([
        Order.aggregate([inRange, { $group: { _id: null, ...SUM } }]),
        Order.aggregate([
            { $match: { ...SOLD, createdAt: { $gte: back(from), $lte: back(now) } } },
            { $group: { _id: null, ...SUM } }
        ]),
        Order.aggregate([
            inRange,
            { $group: { _id: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d", timezone: TZ } }, ...SUM } }
        ]),
        Order.aggregate([
            inRange,
            { $group: { _id: { $ifNull: ["$paymentMethod", "ONLINE"] }, ...SUM } },
            { $sort: { sales: -1 } }
        ]),
        Order.aggregate([
            inRange,
            { $unwind: "$items" },
            {
                $group: {
                    _id: "$items.product",
                    name: { $last: "$items.name" },
                    bars: { $sum: { $multiply: ["$items.quantity", "$items.packSize"] } },
                    sales: { $sum: { $multiply: ["$items.quantity", "$items.price"] } }
                }
            },
            { $sort: { sales: -1 } },
            { $limit: 6 }
        ]),
        User.countDocuments({ createdAt: { $gte: from, $lte: now } })
    ]);
    const found = new Map(byDay.map((d) => [d._id, d]));
    const daily = Array.from({ length: days }, (_, i) => {
        const day = new Date(from.getTime() + i * DAY + OFFSET).toISOString().slice(0, 10);
        return { day, ...tidy(found.get(day)) };
    });
    return {
        days,
        total: tidy(total),
        previous: tidy(previous),
        newCustomers,
        daily,
        methods: methods.map((m) => ({ method: m._id, ...tidy(m) })),
        products
    };
}

module.exports = { todo, sales, TO_SHIP, SOLD, REFUND_ISSUE, COD_DUE, TOTAL };
