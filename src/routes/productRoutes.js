const express = require("express");
const router = express.Router();
const {
    getAllProducts,
    getProductById,
    createProduct,
    stressTest,
    seedHandler
} = require("../controllers/productController");

router.get("/", getAllProducts);
router.post("/", createProduct);          // dev only
router.post("/seed", seedHandler);        // dev only — ?reset=true to reset stock
router.post("/:id/stress", stressTest);   // dev only — concurrency demo
router.get("/:id", getProductById);

module.exports = router;
