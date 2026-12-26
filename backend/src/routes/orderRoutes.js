const express = require("express");
const router = express.Router();
const { placeOrder, getOrders, getOrder, cancelOrder } = require("../controllers/orderController");
const { trackOwn } = require("../controllers/trackingController");
const auth = require("../middlewares/authMiddleware");

router.post("/checkout", auth, placeOrder);
router.get("/", auth, getOrders);
router.get("/:id", auth, getOrder);
router.get("/:id/tracking", auth, trackOwn);
router.post("/:id/cancel", auth, cancelOrder);

module.exports = router;
