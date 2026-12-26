const mongoose = require("mongoose");
const { announce, changed } = require("../services/live");

// One document. A value that isn't set falls back to the one in .env (see services/settings.js).
const amount = { type: Number, min: 0 };
const settingsSchema = new mongoose.Schema(
    {
        _id: { type: String, default: "shop" },
        deliveryFee: amount,
        freeDeliveryFrom: amount,
        prepaidDiscountPercent: { type: Number, min: 0, max: 90 },
        codFee: amount,
        codEnabled: Boolean,
        codMaxTotal: amount,    // 0: no limit
        lowStockAt: amount,
        bestSellerCount: { type: Number, min: 0, max: 12 },
        announcement: { type: String, trim: true, maxlength: 200 }
    },
    { timestamps: true }
);

// The message goes out a moment later, when services/settings.js has applied the change.
announce(settingsSchema, () => { changed("all", "shop"); changed("admin", "admin"); });

module.exports = mongoose.model("Settings", settingsSchema);
