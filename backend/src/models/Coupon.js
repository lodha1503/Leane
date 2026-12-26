const mongoose = require("mongoose");
const { announce, changed } = require("../services/live");

const couponSchema = new mongoose.Schema(
    {
        code: {
            type: String,
            required: true,
            unique: true,
            uppercase: true,
            trim: true,
            match: [/^[A-Z0-9]{3,20}$/, "Code must be 3 to 20 letters or digits"]
        },
        type: { type: String, enum: ["PERCENT", "FLAT"], required: true },
        value: {
            type: Number,
            required: true,
            validate: {
                validator(v) { return v > 0 && (this.type !== "PERCENT" || v <= 100); },
                message: "Value must be above 0, and at most 100 for a percentage"
            }
        },
        maxDiscount: { type: Number, min: 1 },        // rupees, caps a percentage
        minSubtotal: { type: Number, min: 0, default: 0 },
        maxUses: { type: Number, min: 1 },            // by everyone together
        perUserLimit: { type: Number, min: 1, default: 1 },
        firstOrderOnly: { type: Boolean, default: false },
        expiresAt: Date,
        isActive: { type: Boolean, default: true },
        // Orders holding a use. Kept on the coupon so checking the limits and taking a use
        // is one atomic write, and giving it back can be repeated (see services/coupons.js).
        uses: {
            type: [{ _id: false, order: mongoose.Schema.Types.ObjectId, user: mongoose.Schema.Types.ObjectId }],
            select: false
        }
    },
    { timestamps: true }
);

announce(couponSchema, () => { changed("admin", "admin"); changed("all", "cart"); });

module.exports = mongoose.model("Coupon", couponSchema);
