const express = require("express");
const router = express.Router();
const admin = require("../controllers/adminController");
const auth = require("../middlewares/authMiddleware");
const requireAdmin = require("../middlewares/adminMiddleware");

router.use(auth, requireAdmin);

router.get("/products", admin.listProducts);
router.post("/products", admin.createProduct);
router.patch("/products/:id", admin.updateProduct);
router.patch("/products/:id/variants/:packSize", admin.setVariant);
router.get("/coupons", admin.listCoupons);
router.post("/coupons", admin.createCoupon);
router.patch("/coupons/:id", admin.setCouponActive);
router.get("/orders", admin.listOrders);
router.patch("/orders/:id/status", admin.updateOrderStatus);

module.exports = router;
