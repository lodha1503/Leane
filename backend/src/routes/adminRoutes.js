const express = require("express");
const router = express.Router();
const admin = require("../controllers/adminController");
const orders = require("../controllers/adminOrderController");
const shop = require("../controllers/adminShopController");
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

router.get("/orders", orders.listOrders);
router.get("/orders/export", orders.exportOrders);
router.get("/orders/:id", orders.getOrder);
router.patch("/orders/:id", orders.updateOrder);
router.patch("/orders/:id/status", orders.updateOrderStatus);
router.post("/orders/:id/updates", orders.addUpdate);
router.delete("/orders/:id/updates/:updateId", orders.removeUpdate);
router.post("/orders/:id/cancel", orders.cancelOrder);
router.post("/orders/:id/refunds/retry", orders.retryRefunds);

router.get("/todo", shop.getTodo);
router.get("/sales", shop.getSales);
router.get("/settings", shop.getSettings);
router.patch("/settings", shop.updateSettings);
router.get("/customers", shop.listCustomers);
router.get("/customers/:id", shop.getCustomer);
router.patch("/customers/:id", shop.updateCustomer);

module.exports = router;
