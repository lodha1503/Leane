const Cart = require("../models/Cart");

/*
 * Atomically add `quantity` to a cart line, creating the line (or the cart) if needed.
 * `max` caps the resulting quantity. Returns the cart, or null if the cap was hit.
 *
 * The push only matches when the line does NOT exist. If a parallel request added it
 * first, the upsert collides with the unique user index (11000) and we loop round to
 * increment instead, so a product + pack size can never end up on two lines.
 */
async function addLine(userId, { product, packSize, quantity }, max = Infinity) {
    const line = { product, packSize };
    for (let attempt = 0; attempt < 10; attempt++) {
        const bumped = await Cart.findOneAndUpdate(
            {
                user: userId,
                items: {
                    $elemMatch: {
                        ...line,
                        ...(max === Infinity ? {} : { quantity: { $lte: max - quantity } })
                    }
                }
            },
            { $inc: { "items.$.quantity": quantity } },
            { returnDocument: "after" }
        );
        if (bumped) return bumped;
        if (quantity > max) return null;
        // Only a line that is really too full counts as "cap hit": one that a parallel
        // request created just now is simply incremented on the next round.
        const full = { ...line, quantity: { $gt: max - quantity } };
        if (max !== Infinity && (await Cart.exists({ user: userId, items: { $elemMatch: full } }))) return null;

        try {
            return await Cart.findOneAndUpdate(
                { user: userId, items: { $not: { $elemMatch: line } } },
                { $push: { items: { ...line, quantity } } },
                { returnDocument: "after", upsert: true }
            );
        } catch (err) {
            if (err.code !== 11000) throw err;
        }
    }
    throw new Error("Cart is too busy");
}

/*
 * Take exactly these lines out of the cart, only if none has changed since we read it.
 * Of several parallel checkouts of one cart, exactly one gets true. Lines added in the
 * meantime are left alone.
 */
async function claimLines(userId, lines) {
    const claimed = await Cart.findOneAndUpdate(
        {
            user: userId,
            $and: lines.map((l) => ({ items: { $elemMatch: { _id: l._id, quantity: l.quantity } } }))
        },
        { $pull: { items: { _id: { $in: lines.map((l) => l._id) } } } }
    );
    return !!claimed;
}

module.exports = { addLine, claimLines };
