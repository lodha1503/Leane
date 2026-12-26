const Cart = require("../models/Cart");
const Product = require("../models/Product");
const { addLine } = require("../services/cart");
const coupons = require("../services/coupons");
const { price, onlineTotal, codTotal, round } = require("../services/pricing");
const { HttpError, isId } = require("../utils/http");
const config = require("../config");
const { codAllowed } = require("../services/methods");

// The full price of a cart, for both ways of paying.
const quote = (subtotal, coupon) => {
    const parts = price(subtotal, coupon);
    return {
        ...parts,
        codFee: config.COD_FEE,
        onlineTotal: onlineTotal(parts),
        codTotal: codTotal(parts, config.COD_FEE),
        codAllowed: codAllowed(codTotal(parts, config.COD_FEE)),
        freeDeliveryFrom: config.FREE_DELIVERY_FROM
    };
};

/*
 * Concurrency note:
 * Every mutation below uses a single atomic MongoDB update ($inc / $push / $pull)
 * instead of read -> modify -> save(). That removes the "lost update" race where
 * two parallel requests both read the same cart and the second save overwrites the
 * first. The cart is a wishlist — the real stock guard happens atomically at
 * checkout (see services/orders.js).
 */

// 1. ADD TO CART — atomic upsert (race-safe for double-clicks and brand-new carts)
const addToCart = async (req, res) => {
    try {
        const { productId, packSize, quantity } = req.body || {};
        const userId = req.user.id;

        const qty = Number(quantity ?? 1);
        const size = Number(packSize);

        if (!isId(productId)) {
            return res.status(400).json({ success: false, message: "Invalid productId" });
        }
        if (!Number.isInteger(qty) || qty <= 0) {
            return res.status(400).json({ success: false, message: "Invalid quantity" });
        }

        const product = await Product.findById(productId);
        if (!product || !product.isActive) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }

        const selectedVariant = product.variants.find(
            (v) => Number(v.packSize) === size
        );
        if (!selectedVariant) {
            return res.status(400).json({ success: false, message: "Invalid pack size" });
        }

        // Caps the line's total at current stock. The binding check is at checkout.
        const cart = await addLine(
            userId,
            { product: product._id, packSize: size, quantity: qty },
            selectedVariant.stock
        );
        if (!cart) {
            return res.status(400).json({
                success: false,
                message: `Only ${selectedVariant.stock} items available in stock`
            });
        }

        return res.status(200).json({
            success: true,
            message: "Product added to cart",
            cart
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// 2. GET CART
const getCart = async (req, res) => {
    try {
        const userId = req.user.id;
        const cart = await Cart.findOne({ user: userId }).populate("items.product");

        if (!cart || cart.items.length === 0) {
            return res.status(200).json({
                success: true,
                message: "Cart is empty",
                cart: cart || { user: userId, items: [] }
            });
        }

        return res.status(200).json({
            success: true,
            message: "Cart fetched successfully",
            cart
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// 3. INCREASE QUANTITY — atomic, guarded by the variant's REAL stock (no hardcoded 60)
const increaseQuantity = async (req, res) => {
    try {
        const { itemId } = req.body || {};
        if (!isId(itemId)) {
            return res.status(400).json({ success: false, message: "Invalid itemId" });
        }
        const userId = req.user.id;

        const cart = await Cart.findOne({ user: userId });
        if (!cart) {
            return res.status(404).json({ success: false, message: "Cart not found" });
        }

        const item = cart.items.id(itemId);
        if (!item) {
            return res.status(404).json({ success: false, message: "Item not in cart" });
        }

        const product = await Product.findById(item.product);
        const variant = product && product.variants.find(
            (v) => Number(v.packSize) === Number(item.packSize)
        );
        const available = variant ? variant.stock : 0;

        // Atomic conditional increment: only succeeds while quantity < available stock.
        // Two parallel increases can't both push past the limit — the predicate is
        // re-checked at write time against the current document.
        const updated = await Cart.findOneAndUpdate(
            { user: userId, items: { $elemMatch: { _id: itemId, quantity: { $lt: available } } } },
            { $inc: { "items.$.quantity": 1 } },
            { returnDocument: "after" }
        );

        if (!updated) {
            return res.status(400).json({
                success: false,
                message: `Only ${available} items available in stock`
            });
        }

        return res.status(200).json({
            success: true,
            message: "Quantity increased successfully",
            cart: updated
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// 4. DECREASE QUANTITY — atomic; drops to 0 -> removes the line
const decreaseQuantity = async (req, res) => {
    try {
        const { itemId } = req.body || {};
        if (!isId(itemId)) {
            return res.status(400).json({ success: false, message: "Invalid itemId" });
        }
        const userId = req.user.id;

        // Decrement only while quantity > 1 (atomic).
        const updated = await Cart.findOneAndUpdate(
            { user: userId, items: { $elemMatch: { _id: itemId, quantity: { $gt: 1 } } } },
            { $inc: { "items.$.quantity": -1 } },
            { returnDocument: "after" }
        );

        if (updated) {
            return res.status(200).json({
                success: true,
                message: "Quantity decreased",
                cart: updated
            });
        }

        // Quantity was 1 -> remove the line. Re-check it in the $pull, so a parallel
        // increase isn't thrown away together with the line.
        const removed = await Cart.findOneAndUpdate(
            { user: userId },
            { $pull: { items: { _id: itemId, quantity: { $lte: 1 } } } },
            { returnDocument: "after" }
        );

        if (!removed) {
            return res.status(404).json({ success: false, message: "Cart not found" });
        }

        return res.status(200).json({
            success: true,
            message: "Item removed from cart",
            cart: removed
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// 5. REMOVE ITEM — atomic $pull
const removeItem = async (req, res) => {
    try {
        const { itemId } = req.body || {};
        if (!isId(itemId)) {
            return res.status(400).json({ success: false, message: "Invalid itemId" });
        }
        const userId = req.user.id;

        const cart = await Cart.findOneAndUpdate(
            { user: userId },
            { $pull: { items: { _id: itemId } } },
            { returnDocument: "after" }
        );

        if (!cart) {
            return res.status(404).json({ success: false, message: "Cart not found" });
        }

        return res.status(200).json({
            success: true,
            message: "Item removed from cart",
            cart
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// 6. CART TOTAL (?coupon=CODE to try a coupon) — also reports per-item stock status so the UI can warn before checkout
const cartTotal = async (req, res) => {
    try {
        const userId = req.user.id;
        const cart = await Cart.findOne({ user: userId }).populate("items.product");

        if (!cart || cart.items.length === 0) {
            return res.status(200).json({
                success: true,
                message: "Cart is empty",
                subtotal: 0,
                codFee: config.COD_FEE,
                pricing: quote(0),
                totalItems: 0,
                issues: [],
                cart: cart || null
            });
        }

        let subtotal = 0;
        let totalItems = 0;
        const issues = [];

        for (const item of cart.items) {
            const variant = item.product && item.product.variants.find(
                (v) => Number(v.packSize) === Number(item.packSize)
            );

            if (!item.product || !item.product.isActive) {
                issues.push({
                    itemId: item._id,
                    type: "unavailable",
                    message: "This product is no longer available."
                });
                continue;
            }

            if (!variant) {
                issues.push({
                    itemId: item._id,
                    productName: item.product.name,
                    packSize: item.packSize,
                    type: "unavailable",
                    message: "This variant is no longer available."
                });
                continue;
            }

            // Stale-cart guard surfaced to UI: cart qty may exceed current stock.
            if (item.quantity > variant.stock) {
                issues.push({
                    itemId: item._id,
                    productName: item.product.name,
                    packSize: item.packSize,
                    type: "insufficient_stock",
                    requested: item.quantity,
                    available: variant.stock,
                    message: `Only ${variant.stock} left for ${item.product.name} (${item.packSize}-pack).`
                });
            }

            subtotal += variant.price * item.quantity;
            totalItems += item.quantity;
        }

        subtotal = round(subtotal);

        // A coupon that doesn't work is reported next to the normal price.
        let coupon, couponError;
        try {
            const code = coupons.normalize(req.query.coupon);
            if (code) coupon = await coupons.check(userId, code, subtotal);
        } catch (err) {
            if (!(err instanceof HttpError)) throw err;
            couponError = err.message;
        }

        return res.status(200).json({
            success: true,
            message: "Cart total calculated successfully!",
            subtotal,
            codFee: config.COD_FEE, // added only if the customer picks cash on delivery
            pricing: quote(subtotal, coupon),
            couponError,
            totalItems,
            issues,
            cart
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};


module.exports = {
    addToCart,
    getCart,
    increaseQuantity,
    decreaseQuantity,
    removeItem,
    cartTotal
};
