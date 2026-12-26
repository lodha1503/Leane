const express = require("express");
const cors = require("cors");
const config = require("./config");
const { isProd, CORS_ORIGINS, TRUST_PROXY } = config;
const { webhook } = require("./controllers/paymentController");
const { trackByNumber } = require("./controllers/trackingController");
const { errorHandler } = require("./utils/http");

const app = express();
app.set("trust proxy", TRUST_PROXY);
app.use(cors({ origin: CORS_ORIGINS.length ? CORS_ORIGINS : !isProd }));

app.post("/api/payments/webhook", express.raw({ type: "*/*", limit: "1mb" }), webhook);
app.use(express.json());

// Health check
app.get("/", (req, res) => res.json({ status: "ok", service: "leane-api" }));

// API routes
app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/products", require("./routes/productRoutes"));
app.use("/api/cart", require("./routes/cartRoutes"));
app.use("/api/orders", require("./routes/orderRoutes"));
app.use("/api/payments", require("./routes/paymentRoutes"));
// What the shop shows on every page
app.get("/api/shop", (req, res) => res.json({ success: true, announcement: config.ANNOUNCEMENT }));
app.post("/api/track", trackByNumber);
app.use("/api/admin", require("./routes/adminRoutes"));

app.use((req, res) => res.status(404).json({ success: false, message: "Not found" }));
app.use(errorHandler);

module.exports = app;
