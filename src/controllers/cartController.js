const Cart = require("../models/Cart");
const Product = require("../models/Product");

/*
 * Concurrency note:
 * Every mutation below uses a single atomic MongoDB update ($inc / $push / $pull)
 * instead of read -> modify -> save(). That removes the "lost update" race where
 * two parallel requests both read the same cart and the second save overwrites the
 * first. The cart is a wishlist — the real stock guard happens atomically at
 * checkout (see orderController.placeOrder).
 */

// 1. ADD TO CART — atomic upsert (race-safe for double-clicks and brand-new carts)
const addToCart = async (req, res) => {
    try {
        const { productId, packSize, quantity } = req.body;
        const userId = req.user.id;

        const qty = Number(quantity ?? 1);
        const size = Number(packSize);

        if (!productId || !qty || qty <= 0) {
            return res.status(400).json({ success: false, message: "Invalid quantity" });
        }

        const product = await Product.findById(productId);
        if (!product) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }

        const selectedVariant = product.variants.find(
            (v) => Number(v.packSize) === size
        );
        if (!selectedVariant) {
            return res.status(400).json({ success: false, message: "Invalid pack size" });
        }

        // Friendly hint only — the binding stock check is atomic at checkout.
        if (qty > selectedVariant.stock) {
            return res.status(400).json({
                success: false,
                message: `Only ${selectedVariant.stock} items available in stock`
            });
        }

        // (a) Atomically bump the quantity if this product+packSize line already exists.
        let cart = await Cart.findOneAndUpdate(
            { user: userId, items: { $elemMatch: { product: productId, packSize: size } } },
            { $inc: { "items.$.quantity": qty } },
            { new: true }
        );

        // (b) No matching line yet -> atomically push it. upsert creates the cart if
        //     it doesn't exist, which avoids the duplicate-cart 500 on first double-click.
        if (!cart) {
            try {
                cart = await Cart.findOneAndUpdate(
                    { user: userId },
                    { $push: { items: { product: productId, packSize: size, quantity: qty } } },
                    { new: true, upsert: true }
                );
            } catch (err) {
                // Two simultaneous first-time adds can collide on the unique user index.
                // The cart now exists, so retry the push as a plain update.
                if (err && err.code === 11000) {
                    cart = await Cart.findOneAndUpdate(
                        { user: userId },
                        { $push: { items: { product: productId, packSize: size, quantity: qty } } },
                        { new: true }
                    );
                } else {
                    throw err;
                }
            }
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
        const { itemId } = req.body;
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
            { new: true }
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
        const { itemId } = req.body;
        const userId = req.user.id;

        // Decrement only while quantity > 1 (atomic).
        const updated = await Cart.findOneAndUpdate(
            { user: userId, items: { $elemMatch: { _id: itemId, quantity: { $gt: 1 } } } },
            { $inc: { "items.$.quantity": -1 } },
            { new: true }
        );

        if (updated) {
            return res.status(200).json({
                success: true,
                message: "Quantity decreased",
                cart: updated
            });
        }

        // quantity was 1 (or the predicate didn't match) -> remove the line atomically.
        const removed = await Cart.findOneAndUpdate(
            { user: userId },
            { $pull: { items: { _id: itemId } } },
            { new: true }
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
        const { itemId } = req.body;
        const userId = req.user.id;

        const cart = await Cart.findOneAndUpdate(
            { user: userId },
            { $pull: { items: { _id: itemId } } },
            { new: true }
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

// 6. CART TOTAL — also reports per-item stock status so the UI can warn before checkout
const cartTotal = async (req, res) => {
    try {
        const userId = req.user.id;
        const cart = await Cart.findOne({ user: userId }).populate("items.product");

        if (!cart || cart.items.length === 0) {
            return res.status(200).json({
                success: true,
                message: "Cart is empty",
                subtotal: 0,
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

        return res.status(200).json({
            success: true,
            message: "Cart total calculated successfully!",
            subtotal,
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
