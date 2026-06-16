const express = require("express");
const router = express.Router();
const { placeOrder, getOrders } = require("../controllers/orderController");
const auth = require("../middlewares/authMiddleware");

router.post("/checkout", auth, placeOrder);
router.get("/", auth, getOrders);

module.exports = router;
