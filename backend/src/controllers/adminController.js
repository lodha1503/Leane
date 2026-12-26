const Coupon = require("../models/Coupon");
const Product = require("../models/Product");
const { HttpError, isId } = require("../utils/http");

const PRODUCT_FIELDS = ["name", "description", "price", "proteinPerBarGrams", "images", "isActive"];
const pick = (body, fields) =>
    Object.fromEntries(fields.filter((f) => body?.[f] !== undefined).map((f) => [f, body[f]]));

const requireId = (id, what) => {
    if (!isId(id)) throw new HttpError(404, `${what} not found`);
    return id;
};

const listProducts = async (req, res) => {
    res.json({ success: true, products: await Product.find().sort({ createdAt: 1 }) });
};

const createProduct = async (req, res) => {
    const product = await Product.create(pick(req.body, [...PRODUCT_FIELDS, "variants"]));
    res.status(201).json({ success: true, product });
};

// Variants are deliberately not accepted here: writing them back whole would overwrite
// stock that is being sold at the same moment. Use setVariant.
const updateProduct = async (req, res) => {
    const product = await Product.findByIdAndUpdate(
        requireId(req.params.id, "Product"),
        { $set: pick(req.body, PRODUCT_FIELDS) },
        { returnDocument: "after", runValidators: true }
    );
    if (!product) throw new HttpError(404, "Product not found");
    res.json({ success: true, product });
};

// PATCH /products/:id/variants/:packSize { price?, stockChange? }
// Creates the variant if it's new. stockChange is relative (+50 delivered, -3 damaged),
// so it is safe while customers are buying.
const setVariant = async (req, res) => {
    const id = requireId(req.params.id, "Product");
    const packSize = Number(req.params.packSize);
    const { price, stockChange = 0 } = req.body || {};
    if (!Number.isInteger(packSize) || packSize < 1) throw new HttpError(400, "Invalid pack size");
    if (!Number.isInteger(stockChange)) throw new HttpError(400, "stockChange must be a whole number");
    if (price !== undefined && !(typeof price === "number" && price >= 0)) throw new HttpError(400, "Invalid price");

    let product = await Product.findOneAndUpdate(
        { _id: id, variants: { $elemMatch: { packSize, stock: { $gte: Math.max(0, -stockChange) } } } },
        {
            $inc: { "variants.$.stock": stockChange },
            ...(price === undefined ? {} : { $set: { "variants.$.price": price } })
        },
        { returnDocument: "after" }
    );
    if (!product && price !== undefined && stockChange >= 0) {
        product = await Product.findOneAndUpdate(
            { _id: id, "variants.packSize": { $ne: packSize } },
            { $push: { variants: { packSize, price, stock: stockChange } } },
            { returnDocument: "after" }
        );
    }
    if (!product) {
        const existing = await Product.findById(id);
        if (!existing) throw new HttpError(404, "Product not found");
        if (existing.variants.some((v) => v.packSize === packSize)) throw new HttpError(409, "Not enough stock");
        throw new HttpError(400, "A new variant needs a price and a non-negative stockChange");
    }
    res.json({ success: true, product });
};

const COUPON_FIELDS = [
    "code", "type", "value", "maxDiscount", "minSubtotal", "maxUses", "perUserLimit", "firstOrderOnly", "expiresAt"
];
const listCoupons = async (req, res) => {
    const coupons = await Coupon.aggregate([
        { $sort: { createdAt: -1 } },
        { $addFields: { used: { $size: "$uses" } } },
        { $project: { uses: 0 } }
    ]);
    res.json({ success: true, coupons });
};
const createCoupon = async (req, res) => {
    try {
        const { uses, ...coupon } = (await Coupon.create(pick(req.body, COUPON_FIELDS))).toObject();
        res.status(201).json({ success: true, coupon: { ...coupon, used: uses.length } });
    } catch (err) {
        if (err.code === 11000) throw new HttpError(409, "This code already exists");
        throw err;
    }
};
// PATCH /coupons/:id { isActive }. The terms of a coupon don't change once it is out.
const setCouponActive = async (req, res) => {
    const { isActive } = req.body || {};
    if (typeof isActive !== "boolean") throw new HttpError(400, "isActive must be true or false");
    const coupon = await Coupon.findByIdAndUpdate(
        requireId(req.params.id, "Coupon"), { isActive }, { returnDocument: "after" }
    );
    if (!coupon) throw new HttpError(404, "Coupon not found");
    res.json({ success: true, coupon });
};

module.exports = { listCoupons, createCoupon, setCouponActive, listProducts, createProduct, updateProduct, setVariant };
