const mongoose = require("mongoose");
const Order = require("../models/Order");
const User = require("../models/User");
const settings = require("../services/settings");
const stats = require("../services/stats");
const { HttpError, isId } = require("../utils/http");

const getTodo = async (req, res) => res.json({ success: true, ...(await stats.todo()) });

const getSales = async (req, res) => {
    const days = Number(req.query.days || 30);
    if (![7, 30, 90].includes(days)) throw new HttpError(400, "days must be 7, 30 or 90");
    res.json({ success: true, ...(await stats.sales(days)) });
};

const getSettings = async (req, res) => {
    await settings.load();
    res.json({ success: true, settings: settings.current() });
};
const updateSettings = async (req, res) => {
    const changes = Object.fromEntries(
        settings.FIELDS.filter((f) => req.body?.[f] !== undefined).map((f) => [f, req.body[f]])
    );
    // Mongoose would turn null into "not set" and keep the old value, without saying so.
    if (Object.values(changes).some((v) => v === null)) throw new HttpError(400, "Settings can't be empty");
    res.json({ success: true, settings: await settings.save(changes) });
};

/* ---------- customers ---------- */
const withOrders = [
    {
        $lookup: {
            from: Order.collection.name,
            let: { user: "$_id" },
            pipeline: [
                { $match: { $expr: { $eq: ["$user", "$$user"] }, status: { $ne: "PENDING" } } },
                { $sort: { createdAt: 1 } },
                { $project: { status: 1, paymentMethod: 1, createdAt: 1, name: "$shippingAddress.name", total: stats.TOTAL } }
            ],
            as: "all"
        }
    },
    {
        $addFields: {
            sold: {
                $filter: {
                    input: "$all",
                    as: "o",
                    cond: {
                        $or: [
                            { $in: ["$$o.status", ["PAID", "SHIPPED", "DELIVERED"]] },
                            { $and: [{ $eq: ["$$o.status", "PLACED"] }, { $eq: ["$$o.paymentMethod", "COD"] }] }
                        ]
                    }
                }
            }
        }
    },
    {
        $project: {
            phone: 1,
            createdAt: 1,
            name: { $ifNull: ["$name", { $last: "$all.name" }] },
            role: { $ifNull: ["$role", "user"] },
            isBlocked: { $ifNull: ["$isBlocked", false] },
            orders: { $size: "$sold" },
            returned: { $size: { $filter: { input: "$all", as: "o", cond: { $eq: ["$$o.status", "RETURNED"] } } } },
            spent: { $round: [{ $sum: "$sold.total" }, 2] },
            lastOrderAt: { $last: "$all.createdAt" }
        }
    }
];

// GET /customers?q=98765&sort=spent&role=admin&page=1
const listCustomers = async (req, res) => {
    const { q, sort, role } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const filter = {
        ...(typeof q === "string" && q.trim() ? { phone: { $regex: q.replace(/\D/g, "") || "^$" } } : {}),
        ...(role === "admin" ? { role: "admin" } : {})
    };
    const cut = [{ $skip: (page - 1) * 50 }, { $limit: 50 }];
    const [customers, total] = await Promise.all([
        User.aggregate([
            { $match: filter },
            ...(sort === "spent"
                ? [...withOrders, { $sort: { spent: -1, _id: -1 } }, ...cut]
                : [{ $sort: { createdAt: -1, _id: -1 } }, ...cut, ...withOrders])
        ]),
        User.countDocuments(filter)
    ]);
    res.json({ success: true, page, total, customers });
};

const loadCustomer = async (id) => {
    const [customer] = isId(id)
        ? await User.aggregate([{ $match: { _id: new mongoose.Types.ObjectId(id) } }, ...withOrders])
        : [];
    if (!customer) throw new HttpError(404, "Customer not found");
    return customer;
};
const getCustomer = async (req, res) => {
    const customer = await loadCustomer(req.params.id);
    const orders = await Order.find({ user: customer._id, status: { $ne: "PENDING" } }).sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, customer, orders });
};

// PATCH /customers/:id { role?, isBlocked? }
const updateCustomer = async (req, res) => {
    const { role, isBlocked } = req.body || {};
    if (role !== undefined && !["user", "admin"].includes(role)) throw new HttpError(400, "role must be user or admin");
    if (isBlocked !== undefined && typeof isBlocked !== "boolean") throw new HttpError(400, "isBlocked must be true or false");
    const { _id } = await loadCustomer(req.params.id);
    // So there is always an admin left.
    if (String(_id) === String(req.user.id)) throw new HttpError(409, "You can't change your own access");
    await User.updateOne(
        { _id },
        { $set: { ...(role === undefined ? {} : { role }), ...(isBlocked === undefined ? {} : { isBlocked }) } }
    );
    res.json({ success: true, customer: await loadCustomer(req.params.id) });
};

module.exports = { getTodo, getSales, getSettings, updateSettings, listCustomers, getCustomer, updateCustomer };
