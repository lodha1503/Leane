/*
 * demo-oversell.js — watch the overselling bug happen, then watch the fix hold.
 *
 * Run it with:   node demo-oversell.js
 *
 * It does two experiments against the SAME starting stock (5) with the SAME
 * number of concurrent buyers (20):
 *   1) BROKEN  — read-modify-write (the naive way) -> oversells, stock goes negative
 *   2) FIXED   — one atomic conditional update      -> exactly 5 win, stock lands at 0
 */

const mongoose = require("mongoose");
const { MONGO_URI } = require("./src/config");
const Product = require("./src/models/Product");

const START_STOCK = 5;   // only 5 bars on the shelf
const BUYERS = 20;       // 20 people grab at the same instant
const PACK = 1;          // we test the packSize=1 variant

// Put the test product back to a known state (stock = 5) before each experiment.
async function resetProduct() {
    await Product.deleteMany({ name: "RACE-DEMO BAR" });
    const p = await Product.create({
        name: "RACE-DEMO BAR",
        description: "throwaway product for the concurrency demo",
        price: 100,
        proteinPerBarGrams: 20,
        variants: [{ packSize: PACK, price: 100, stock: START_STOCK }],
    });
    return p;
}

// Helper: read the current stock of our pack=1 variant.
async function currentStock(id) {
    const p = await Product.findById(id);
    return p.variants.find((v) => v.packSize === PACK).stock;
}

/* ─────────────────────────────────────────────────────────────
 * EXPERIMENT 1 — THE BROKEN WAY (read -> modify -> write)
 * Each "buyer" reads stock, checks it in JS, then writes stock-1.
 * Because all 20 read before anyone writes, they all think it's safe.
 * ───────────────────────────────────────────────────────────── */
async function brokenBuy(id) {
    // 1. READ
    const p = await Product.findById(id);
    const variant = p.variants.find((v) => v.packSize === PACK);

    // 2. MODIFY (check + compute in application memory)
    if (variant.stock >= 1) {
        variant.stock = variant.stock - 1;
        // 3. WRITE (save the whole document back)
        await p.save();
        return true;   // "I got a bar"
    }
    return false;      // "sold out"
}

/* ─────────────────────────────────────────────────────────────
 * EXPERIMENT 2 — THE FIXED WAY (one atomic conditional update)
 * The check (stock >= 1) and the decrement happen in ONE DB call.
 * MongoDB re-checks the condition at write time, per document.
 * ───────────────────────────────────────────────────────────── */
async function atomicBuy(id) {
    const updated = await Product.findOneAndUpdate(
        { _id: id, variants: { $elemMatch: { packSize: PACK, stock: { $gte: 1 } } } },
        { $inc: { "variants.$.stock": -1 } },
        { new: true }
    );
    return !!updated;  // truthy doc = success, null = rejected
}

// Run all BUYERS calls concurrently and count how many returned true.
async function runConcurrently(buyFn, id) {
    const ops = Array.from({ length: BUYERS }, () => buyFn(id).catch(() => false));
    const results = await Promise.all(ops);
    return results.filter(Boolean).length;
}

async function main() {
    await mongoose.connect(MONGO_URI);
    console.log("Connected to", MONGO_URI, "\n");

    // ---- Experiment 1: BROKEN ----
    let p = await resetProduct();
    let succeeded = await runConcurrently(brokenBuy, p._id);
    let finalStock = await currentStock(p._id);
    console.log("BROKEN (read-modify-write)");
    console.log(`  start stock : ${START_STOCK}`);
    console.log(`  buyers      : ${BUYERS}`);
    console.log(`  succeeded   : ${succeeded}   <- should be 5, but it's usually more!`);
    console.log(`  final stock : ${finalStock}   <- often NEGATIVE = oversold\n`);

    // ---- Experiment 2: FIXED ----
    p = await resetProduct();
    succeeded = await runConcurrently(atomicBuy, p._id);
    finalStock = await currentStock(p._id);
    console.log("FIXED (atomic conditional $inc)");
    console.log(`  start stock : ${START_STOCK}`);
    console.log(`  buyers      : ${BUYERS}`);
    console.log(`  succeeded   : ${succeeded}   <- exactly 5`);
    console.log(`  final stock : ${finalStock}   <- exactly 0, never negative\n`);

    // cleanup
    await Product.deleteMany({ name: "RACE-DEMO BAR" });
    await mongoose.disconnect();
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
