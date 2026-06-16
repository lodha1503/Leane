const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema(
    {
        product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
        name: { type: String, required: true },     // snapshot at order time
        packSize: { type: Number, required: true },
        price: { type: Number, required: true },     // price per pack at order time
        quantity: { type: Number, required: true, min: 1 }
    },
    { _id: false }
);

const orderSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        items: [orderItemSchema],
        subtotal: { type: Number, required: true },
        status: {
            type: String,
            enum: ["PLACED", "PAID", "CANCELLED"],
            default: "PLACED"
        },
        // Idempotency: a client sends the same key if it retries / double-clicks.
        idempotencyKey: { type: String }
    },
    { timestamps: true }
);

// One order per (user, idempotencyKey). sparse so orders without a key don't collide.
orderSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("Order", orderSchema);
