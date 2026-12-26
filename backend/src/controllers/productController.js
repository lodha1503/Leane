const Product = require("../models/Product");
const { isProd } = require("../config");
const { withRanks } = require("../services/bestSellers");
const { isId } = require("../utils/http");

const getAllProducts = async (req, res) => {
    try {
        const product = await withRanks(await Product.find({ isActive: true }).sort({ createdAt: 1 }));
        return res.status(200).json({ success: true, product });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

const getProductById = async (req, res) => {
    try {
        const { id } = req.params;
        // Ranked together with the others: a place only means something among all of them.
        const products = isId(id) ? await withRanks(await Product.find({ isActive: true })) : [];
        const product = products.find((p) => String(p._id) === id.toLowerCase());
        if (!product) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }
        return res.status(200).json({ success: true, product });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

const createProduct = async (req, res) => {
    if (isProd) return res.status(403).json({ success: false, message: "Forbidden" });
    try {
        const product = await Product.create(req.body);
        return res.status(201).json({ success: true, product });
    } catch (error) {
        return res.status(400).json({ success: false, message: error.message });
    }
};

/*
 * Live concurrency demo (dev only).
 * Fires `attempts` parallel atomic stock decrements at one variant and reports how
 * many succeeded. With stock=5 and attempts=20 you'll see exactly 5 succeed and the
 * final stock land at 0 — never negative. That's the oversell fix, demonstrated.
 */
const stressTest = async (req, res) => {
    if (isProd) return res.status(403).json({ success: false, message: "Forbidden" });
    try {
        const { id } = req.params;
        const packSize = Number(req.body.packSize);
        const attempts = Math.min(Number(req.body.attempts) || 20, 500);
        const qtyEach = Math.max(Number(req.body.qtyEach) || 1, 1);

        const before = await Product.findById(id);
        if (!before) return res.status(404).json({ success: false, message: "Product not found" });
        const v0 = before.variants.find((v) => Number(v.packSize) === packSize);
        if (!v0) return res.status(400).json({ success: false, message: "Invalid pack size" });
        const startStock = v0.stock;

        const ops = Array.from({ length: attempts }, () =>
            Product.findOneAndUpdate(
                { _id: id, variants: { $elemMatch: { packSize, stock: { $gte: qtyEach } } } },
                { $inc: { "variants.$.stock": -qtyEach } },
                { returnDocument: "after" }
            )
                .then((r) => !!r)
                .catch(() => false)
        );

        const results = await Promise.all(ops);
        const succeeded = results.filter(Boolean).length;

        const after = await Product.findById(id);
        const va = after.variants.find((v) => Number(v.packSize) === packSize);

        return res.status(200).json({
            success: true,
            packSize,
            startStock,
            attempts,
            qtyEach,
            succeeded,
            failed: attempts - succeeded,
            finalStock: va.stock,
            oversold: va.stock < 0,
            message: `${succeeded}/${attempts} orders succeeded · final stock ${va.stock} (never below 0).`
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// Seed / reset demo catalog (dev only via the route; also called once on server start).
const SEED = [
    {
        name: "Chocolate Brownie",
        description: "Rich, fudgy brownie with a dark chocolate drizzle.",
        price: 120,
        proteinPerBarGrams: 20,
        variants: [
            { packSize: 1, price: 120, stock: 50 },
            { packSize: 6, price: 660, stock: 20 },
            { packSize: 12, price: 1200, stock: 8 }
        ],
        images: []
    },
    {
        name: "Peanut Butter Blast",
        description: "Creamy peanut butter, 21g protein, low sugar.",
        price: 130,
        proteinPerBarGrams: 21,
        variants: [
            { packSize: 1, price: 130, stock: 0 },
            { packSize: 6, price: 720, stock: 5 },
            { packSize: 12, price: 1320, stock: 30 }
        ],
        images: []
    },
    {
        name: "Cookies & Cream",
        description: "Classic cookies-and-cream flavour with real cookie bits.",
        price: 125,
        proteinPerBarGrams: 20,
        variants: [
            { packSize: 1, price: 125, stock: 3 },
            { packSize: 6, price: 690, stock: 0 },
            { packSize: 12, price: 1260, stock: 12 }
        ],
        images: []
    },
    {
        name: "Berry Blast",
        description: "Mixed-berry tang with 18g of plant protein.",
        price: 115,
        proteinPerBarGrams: 18,
        variants: [
            { packSize: 1, price: 115, stock: 100 },
            { packSize: 6, price: 630, stock: 60 },
            { packSize: 12, price: 1140, stock: 40 }
        ],
        images: []
    },
    {
        name: "Coffee Mocha",
        description: "Espresso-infused protein bar for your pre-workout kick.",
        price: 135,
        proteinPerBarGrams: 22,
        variants: [
            { packSize: 1, price: 135, stock: 2 },
            { packSize: 6, price: 750, stock: 1 },
            { packSize: 12, price: 1380, stock: 0 }
        ],
        images: []
    },
    {
        name: "Vanilla Almond",
        description: "Smooth vanilla with roasted almond pieces.",
        price: 110,
        proteinPerBarGrams: 17,
        variants: [
            { packSize: 1, price: 110, stock: 0 },
            { packSize: 6, price: 600, stock: 0 },
            { packSize: 12, price: 1080, stock: 0 }
        ],
        images: []
    }
];

// Returns { seeded, count }. Only inserts when empty unless force=true (resets stock).
async function seedProducts(force = false) {
    const count = await Product.countDocuments();
    if (count > 0 && !force) return { seeded: false, count };
    if (force) await Product.deleteMany({});
    const docs = await Product.insertMany(SEED);
    return { seeded: true, count: docs.length };
}

const seedHandler = async (req, res) => {
    if (isProd) return res.status(403).json({ success: false, message: "Forbidden" });
    try {
        const force = req.query.reset === "true";
        const out = await seedProducts(force);
        return res.status(200).json({ success: true, ...out });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    getAllProducts,
    getProductById,
    createProduct,
    stressTest,
    seedProducts,
    seedHandler
};
