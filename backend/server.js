require("dotenv").config();

const mongoose = require("mongoose");
const { PORT, isProd, MONGO_URI } = require("./src/config");
const app = require("./src/app");
const { connect } = require("./src/db");
const settings = require("./src/services/settings");
const live = require("./src/services/live");
const { startSweeper } = require("./src/services/sweeper");
const { keepAwake } = require("./src/services/keepAwake");
const { seedProducts } = require("./src/controllers/productController");

async function main() {
    await connect(MONGO_URI);
    console.log("MongoDB connected");

    await settings.load();

    if (!isProd) {
        try {
            const out = await seedProducts();
            console.log(out.seeded ? `Seeded ${out.count} demo products` : `Products present (${out.count})`);
        } catch (e) {
            console.log("Seed skipped:", e.message);
        }
    }

    const sweeper = startSweeper();
    const server = app.listen(PORT, (err) => {
        if (err) throw err;
        console.log(`Server running on http://localhost:${PORT}`);
    });
    live.attach(server);
    const visits = keepAwake();

    // Let running requests (checkouts, payments) finish before exiting.
    const stop = () => {
        clearInterval(sweeper);
        clearInterval(visits);
        setTimeout(() => process.exit(1), 10_000).unref();
        live.close() // open pages first, or they would keep the server from closing
            .then(() => mongoose.disconnect())
            .then(() => process.exit(0));
    };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
}

main().catch((err) => {
    console.error("Startup failed:", err);
    process.exit(1);
});
