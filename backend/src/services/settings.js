const config = require("../config");
const Settings = require("../models/Settings");

// Setting in the admin -> name in config. Code reads config.X at the moment it needs it.
const NAMES = {
    deliveryFee: "DELIVERY_FEE",
    freeDeliveryFrom: "FREE_DELIVERY_FROM",
    prepaidDiscountPercent: "PREPAID_DISCOUNT_PERCENT",
    codFee: "COD_FEE",
    codEnabled: "COD_ENABLED",
    codMaxTotal: "COD_MAX_TOTAL",
    lowStockAt: "LOW_STOCK_AT",
    bestSellerCount: "BEST_SELLER_COUNT",
    announcement: "ANNOUNCEMENT"
};
const FIELDS = Object.keys(NAMES);

const current = () => Object.fromEntries(FIELDS.map((f) => [f, config[NAMES[f]]]));

function apply(saved) {
    for (const f of FIELDS) if (saved?.[f] !== undefined && saved[f] !== null) config[NAMES[f]] = saved[f];
}

// At startup, and every minute so other server processes pick up a change too.
const load = async () => apply(await Settings.findById("shop").lean());

async function save(changes) {
    apply(
        await Settings.findByIdAndUpdate("shop", { $set: changes }, {
            returnDocument: "after", upsert: true, runValidators: true
        }).lean()
    );
    return current();
}

module.exports = { FIELDS, current, load, save };
