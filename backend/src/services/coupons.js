const mongoose = require("mongoose");
const Coupon = require("../models/Coupon");
const Order = require("../models/Order");
const { HttpError } = require("../utils/http");

const normalize = (code) => {
    if (code === undefined || code === null || code === "") return undefined;
    if (typeof code !== "string" || code.length > 50) throw new HttpError(400, "Invalid coupon code");
    return code.trim().toUpperCase() || undefined;
};

// The coupon if this user can use it on this subtotal; otherwise throws the reason.
async function check(userId, code, subtotal) {
    const coupon = await Coupon.findOne({ code }).select("+uses");
    if (!coupon || !coupon.isActive) throw new HttpError(409, `Coupon ${code} isn't valid`);
    if (coupon.expiresAt && coupon.expiresAt <= new Date()) throw new HttpError(409, `Coupon ${code} has expired`);
    if (subtotal < coupon.minSubtotal) {
        throw new HttpError(409, `Coupon ${code} needs an order of at least ₹${coupon.minSubtotal}`);
    }
    if (coupon.maxUses && coupon.uses.length >= coupon.maxUses) {
        throw new HttpError(409, `Coupon ${code} has been fully used`);
    }
    if (coupon.uses.filter((u) => String(u.user) === String(userId)).length >= coupon.perUserLimit) {
        throw new HttpError(409, `You have already used coupon ${code}`);
    }
    if (
        coupon.firstOrderOnly &&
        (await Order.exists({ user: userId, status: { $nin: ["PENDING", "CANCELLED"] } }))
    ) {
        throw new HttpError(409, `Coupon ${code} is only for your first order`);
    }
    return coupon;
}

// Take one use for this order. The limits are checked again inside the write, so parallel
// checkouts can't go past them.
async function claim(coupon, orderId, userId) {
    const user = new mongoose.Types.ObjectId(String(userId));
    const usedByUser = { $size: { $filter: { input: "$uses", cond: { $eq: ["$$this.user", user] } } } };
    const claimed = await Coupon.updateOne(
        {
            _id: coupon._id,
            isActive: true,
            $expr: {
                $and: [
                    { $lt: [{ $size: "$uses" }, { $ifNull: ["$maxUses", Number.MAX_SAFE_INTEGER] }] },
                    { $lt: [usedByUser, "$perUserLimit"] }
                ]
            }
        },
        { $push: { uses: { order: orderId, user } } }
    );
    if (!claimed.modifiedCount) throw new HttpError(409, `Coupon ${coupon.code} can't be used any more`);
}

// Give the use back when an order is cancelled. Safe to repeat.
async function release(order) {
    if (!order.coupon?.code) return;
    await Coupon.updateOne({ code: order.coupon.code }, { $pull: { uses: { order: order._id } } });
}

module.exports = { normalize, check, claim, release };
