const path = require("path");
const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");

dotenv.config();

const { PORT, NODE_ENV, MONGO_URI } = require("./src/config");
const authRoutes = require("./src/routes/authRoutes");
const productRoutes = require("./src/routes/productRoutes");
const cartRoutes = require("./src/routes/cartRoutes");
const orderRoutes = require("./src/routes/orderRoutes");
const { seedProducts } = require("./src/controllers/productController");

const app = express();
app.use(express.json());

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/orders", orderRoutes);

// Static UI (served from /public)
const publicDir = path.join(__dirname, "public");
app.use(express.static(publicDir));

// SPA fallback: any non-API GET serves the app shell.
app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) {
        return res.sendFile(path.join(publicDir, "index.html"));
    }
    next();
});

mongoose
    .connect(MONGO_URI)
    .then(async () => {
        console.log("MongoDB connected");

        if (NODE_ENV !== "production") {
            try {
                const out = await seedProducts();
                console.log(out.seeded ? `Seeded ${out.count} demo products` : `Products present (${out.count})`);
            } catch (e) {
                console.log("Seed skipped:", e.message);
            }
        }

        app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
    })
    .catch((err) => {
        console.log("DB connection failed:", err);
    });
