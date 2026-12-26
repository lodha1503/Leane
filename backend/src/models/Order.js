const mongoose = require("mongoose");
const { announce, orderChanged } = require("../services/live");
const { onlineTotal, codTotal } = require("../services/pricing");
const { ALL: PAYMENT_METHODS } = require("../services/methods");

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

const { UPDATE_TYPES } = require("../services/tracking");

const addressSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, maxlength: 100 },
        phone: { type: String, required: true, match: [/^\d{10}$/, "Address phone must be 10 digits"] },
        line1: { type: String, required: true, trim: true, maxlength: 200 },
        line2: { type: String, trim: true, maxlength: 200 },
        city: { type: String, required: true, trim: true, maxlength: 100 },
        state: { type: String, required: true, trim: true, maxlength: 100 },
        pincode: { type: String, required: true, match: [/^[1-9]\d{5}$/, "Pincode must be 6 digits"] }
    },
    { _id: false }
);

const refundSchema = new mongoose.Schema(
    {
        paymentId: { type: String, required: true },
        reason: String,
        // PENDING: we owe it, not requested yet. INITIATED: gateway accepted it.
        status: { type: String, enum: ["PENDING", "INITIATED", "PROCESSED", "FAILED"], default: "PENDING" },
        refundId: String,
        leaseUntil: Date,   // stops two workers requesting the same refund
        lastError: String
    },
    { _id: false }
);

const orderSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        items: [orderItemSchema],
        subtotal: { type: Number, required: true },
        codFee: { type: Number, default: 0 },    // only on COD orders; see `total` below
        deliveryFee: { type: Number, default: 0 },
        coupon: { code: String, discount: Number },
        prepaidOffer: { type: Number, default: 0 }, // taken off if paid online
        shippingAddress: addressSchema,
        /*
         * PENDING    checkout is still reserving stock (never shown to users)
         * PLACED     stock reserved. Prepaid: waiting for payment until expiresAt.
         *            COD: confirmed, ready to ship, never expires.
         * PAID -> SHIPPED -> DELIVERED   (COD goes straight from PLACED to SHIPPED)
         * RETURNED   COD parcel that was refused or came back
         * CANCELLED  by the user, or automatically when the payment window ends
         */
        status: {
            type: String,
            enum: ["PENDING", "PLACED", "PAID", "SHIPPED", "DELIVERED", "RETURNED", "CANCELLED"],
            default: "PLACED"
        },
        // HELD: products still carry reservations for this order.
        // RELEASED: returned to stock (cancelled). CONSUMED: gone for good (shipped).
        stockState: { type: String, enum: ["HELD", "RELEASED", "CONSUMED"] },
        expiresAt: Date,
        // ONLINE: anything Razorpay offers. See services/methods.js.
        paymentMethod: { type: String, enum: PAYMENT_METHODS, default: "ONLINE" },
        payment: {
            gatewayOrderId: String,
            paymentId: String,
            paidAt: Date,
            lastError: String
        },
        refunds: [refundSchema],
        shipment: {
            courier: String,
            trackingNumber: String,
            trackingUrl: String,
            expectedAt: Date,
            shippedAt: Date,
            deliveredAt: Date,
            returnedAt: Date,
            // Posted by the shop while the parcel travels; the customer sees them.
            updates: {
                type: [{ type: { type: String, enum: UPDATE_TYPES, required: true }, place: String, note: String, at: Date }],
                default: undefined
            }
        },
        cancelledAt: Date,
        adminNote: { type: String, select: false }, // never shown to the customer
        // Idempotency: a client sends the same key if it retries / double-clicks.
        idempotencyKey: { type: String }
    },
    // Indexes are built by src/db.js, after it drops the old broken one.
    { timestamps: true, autoIndex: false, id: false, toJSON: { virtuals: true } }
);

// The price of paying online never changes, even while the order is set to COD: the
// Razorpay order is created for this amount, and it can still be paid.
orderSchema.virtual("onlineTotal").get(function () {
    return onlineTotal(this);
});
// What the customer pays the way the order stands now.
orderSchema.virtual("total").get(function () {
    return this.paymentMethod === "COD" ? codTotal(this, this.codFee || 0) : onlineTotal(this);
});

// One order per (user, idempotencyKey). This must be a partial index: a *sparse*
// compound index still includes orders without a key (because `user` is set), which
// limited every user to a single key-less order.
orderSchema.index(
    { user: 1, idempotencyKey: 1 },
    {
        name: "user_idempotencyKey_unique",
        unique: true,
        partialFilterExpression: { idempotencyKey: { $type: "string" } }
    }
);
orderSchema.index(
    { "payment.gatewayOrderId": 1 },
    { unique: true, partialFilterExpression: { "payment.gatewayOrderId": { $type: "string" } } }
);
orderSchema.index({ status: 1, expiresAt: 1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ "shippingAddress.phone": 1 });
orderSchema.index({ stockState: 1, status: 1 });
orderSchema.index({ "refunds.status": 1 });

announce(orderSchema, orderChanged);

module.exports = mongoose.model("Order", orderSchema);
