const Order = require("../models/Order");
const config = require("../config");
const { SOLD } = require("./stats");

const DAYS = 90;
const CACHE_MS = 5 * 60_000; // the shop asks on every visit, the answer moves slowly
let cache = { until: 0 };

// product id -> place, by bars sold lately (a pack of 6 counts as 6). Cancelled, unpaid and
// returned orders don't count.
async function ranks() {
    if (cache.until > Date.now()) return cache.ranks;
    const sold = await Order.aggregate([
        { $match: { ...SOLD, createdAt: { $gte: new Date(Date.now() - DAYS * 86_400_000) } } },
        { $unwind: "$items" },
        {
            $group: {
                _id: "$items.product",
                bars: { $sum: { $multiply: ["$items.quantity", "$items.packSize"] } },
                orders: { $sum: 1 }
            }
        },
        { $sort: { bars: -1, orders: -1, _id: 1 } }
    ]);
    cache = { ranks: new Map(sold.map((s, i) => [String(s._id), i + 1])), until: Date.now() + CACHE_MS };
    return cache.ranks;
}

// Adds salesRank (1 sold most; missing if none sold) and bestSeller to active products.
// Places are counted among the products on sale, so a hidden one doesn't use up a place.
async function withRanks(products) {
    const all = await ranks();
    const place = new Map(
        products
            .filter((p) => all.has(String(p._id)))
            .sort((a, b) => all.get(String(a._id)) - all.get(String(b._id)))
            .map((p, i) => [String(p._id), i + 1])
    );
    return products.map((p) => {
        const salesRank = place.get(String(p._id));
        return { ...p.toObject(), salesRank, bestSeller: !!salesRank && salesRank <= config.BEST_SELLER_COUNT };
    });
}

const clearCache = () => { cache = { until: 0 }; };

module.exports = { withRanks, clearCache };
