const mongoose = require("mongoose");
const Coupon = require("./models/Coupon");
const Cart = require("./models/Cart");
const Order = require("./models/Order");
const Product = require("./models/Product");
const User = require("./models/User");

// Connect and make sure every unique index exists BEFORE we take traffic: the
// concurrency guards depend on them.
async function connect(uri) {
    await mongoose.connect(uri);
    const oldIndex = "user_1_idempotencyKey_1"; // the sparse one, see models/Order.js
    const indexes = await Order.collection.indexes().catch((e) => {
        if (e.codeName === "NamespaceNotFound") return [];
        throw e;
    });
    if (indexes.some((i) => i.name === oldIndex)) await Order.collection.dropIndex(oldIndex);
    await Promise.all([Order.createIndexes(), Cart.init(), Coupon.init(), Product.init(), User.init()]);
}

module.exports = { connect };
