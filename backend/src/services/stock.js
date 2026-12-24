const Product = require("../models/Product");

/*
 * Stock reservations.
 *
 * Reserving takes the stock AND records "order X holds N" in one atomic write on the
 * product. Releasing gives the stock back AND deletes that record in one write, and
 * only matches while the record exists. So both can be repeated any number of times
 * (retries, crashes, two workers at once) and still take effect exactly once.
 */
const keyFor = (orderId, packSize) => `${orderId}:${packSize}`;

// Returns the product, or null if it's inactive / short of stock / already reserved.
const reserve = (orderId, { product, packSize, quantity }) => {
    const key = keyFor(orderId, packSize);
    return Product.findOneAndUpdate(
        {
            _id: product,
            isActive: true,
            variants: { $elemMatch: { packSize, stock: { $gte: quantity } } },
            "reservations.key": { $ne: key }
        },
        {
            $inc: { "variants.$[v].stock": -quantity },
            $push: { reservations: { key, quantity } }
        },
        { arrayFilters: [{ "v.packSize": packSize }], returnDocument: "after" }
    );
};

const releaseItem = (orderId, { product, packSize, quantity }) => {
    const key = keyFor(orderId, packSize);
    return Product.updateOne(
        { _id: product, "reservations.key": key },
        {
            $inc: { "variants.$[v].stock": quantity },
            $pull: { reservations: { key } }
        },
        { arrayFilters: [{ "v.packSize": packSize }] }
    );
};

// Put everything an order holds back on the shelf.
const releaseAll = async (order) => {
    for (const item of order.items) await releaseItem(order._id, item);
};

// The goods left the building: forget the reservations, stock stays decremented.
const consumeAll = async (order) => {
    for (const item of order.items) {
        const key = keyFor(order._id, item.packSize);
        await Product.updateOne({ _id: item.product }, { $pull: { reservations: { key } } });
    }
};

module.exports = { reserve, releaseAll, consumeAll };
