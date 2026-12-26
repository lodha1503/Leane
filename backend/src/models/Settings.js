const mongoose = require("mongoose");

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

module.exports = mongoose.model("Settings", settingsSchema);
