const express = require("express");
const router = express.Router();
const { addToCart ,getCart , increaseQuantity, decreaseQuantity , removeItem, cartTotal } = require("../controllers/cartController");
const auth = require("../middlewares/authMiddleware");

router.post("/add",auth,addToCart);
router.get("/get",auth,getCart);
router.post("/increase",auth,increaseQuantity);
router.post("/decrease",auth,decreaseQuantity);
router.post("/remove",auth,removeItem);
router.get("/total",auth,cartTotal);

module.exports= router;


