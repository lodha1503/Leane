const express = require("express");
const router = express.Router();
const { createPayment, verifyPayment } = require("../controllers/paymentController");
const auth = require("../middlewares/authMiddleware");

// The webhook route is in src/app.js: it needs the raw body, before express.json().
router.post("/create", auth, createPayment);
router.post("/verify", auth, verifyPayment);

module.exports = router;
