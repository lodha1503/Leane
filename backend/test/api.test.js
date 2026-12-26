// Runs the real app against a local MongoDB, in its own database. Only Razorpay is faked.
Object.assign(process.env, {
    NODE_ENV: "test",
    MONGO_URI: process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27017/leane_test",
    RAZORPAY_KEY_ID: "rzp_test_x",
    RAZORPAY_KEY_SECRET: "keysecret",
    RAZORPAY_WEBHOOK_SECRET: "hooksecret",
    // Off by default; the pricing tests switch them on.
    DELIVERY_FEE: "0",
    PREPAID_DISCOUNT_PERCENT: "0"
});
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MONGO_URI, JWT_SECRET } = require("../src/config");
const { connect } = require("../src/db");
const { sweep } = require("../src/services/sweeper");
const { reserve } = require("../src/services/stock");
const app = require("../src/app");
const User = require("../src/models/User");
const Cart = require("../src/models/Cart");
const Order = require("../src/models/Order");
const Product = require("../src/models/Product");

/* ---------- fake Razorpay ---------- */
const realFetch = global.fetch;
let gw;
const resetGateway = () => { gw = { payments: {}, orders: {}, refunds: [], n: gw?.n || 0, down: false }; };
global.fetch = async (url, opts = {}) => {
    if (!String(url).startsWith("https://api.razorpay.com/v1")) return realFetch(url, opts);
    if (gw.down) throw new Error("gateway down");
    const path = String(url).slice("https://api.razorpay.com/v1".length);
    const body = opts.body && JSON.parse(opts.body);
    const ok = (data) => new Response(JSON.stringify(data), { status: 200 });
    const bad = (description) => new Response(JSON.stringify({ error: { description } }), { status: 400 });
    let m;
    if (path === "/methods") return ok({ upi: true, card: true, netbanking: { X: "Bank" }, wallet: [], emi: false, cardless_emi: [], paylater: { lazypay: true } });
    if (path === "/orders") return ok((gw.orders[`order_${++gw.n}`] = { id: `order_${gw.n}`, ...body }));
    if ((m = path.match(/^\/orders\/(\w+)\/payments$/)))
        return ok({ items: Object.values(gw.payments).filter((p) => p.order_id === m[1]) });
    if ((m = path.match(/^\/payments\/(\w+)(?:\/(\w+))?$/))) {
        const p = gw.payments[m[1]];
        if (!p) return bad("no such payment");
        if (m[2] === "capture") {
            if (p.status !== "authorized") return bad("already captured");
            p.status = "captured";
        }
        if (m[2] === "refund") {
            if (p.amount_refunded + body.amount > p.amount) return bad("already refunded");
            p.amount_refunded += body.amount;
            p.status = "refunded";
            gw.refunds.push(p.id);
            return ok({ id: `rfnd_${p.id}`, payment_id: p.id, status: "processed" });
        }
        return ok(p);
    }
    return bad(`unexpected ${path}`);
};
const pay = (orderId, amount, status = "captured") => {
    const id = `pay_${++gw.n}`;
    return (gw.payments[id] = { id, order_id: orderId, amount, currency: "INR", status, amount_refunded: 0 });
};
const hmac = (secret, s) => crypto.createHmac("sha256", secret).update(s).digest("hex");

/* ---------- helpers ---------- */
let server, base;
const call = async (token, method, path, body, headers = {}) => {
    const res = await realFetch(base + path, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
        body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
};
const many = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
let phone = 9000000000;
const newUser = async (role = "user") => {
    const user = await User.create({ phone: String(phone++), role });
    return { id: user._id, token: jwt.sign({ id: user._id }, JWT_SECRET) };
};
const newProduct = (stock = 10, price = 100) =>
    Product.create({ name: "Bar", description: "d", price, proteinPerBarGrams: 20, variants: [{ packSize: 1, price, stock }] });
const stockOf = async (p) => (await Product.findById(p._id)).variants[0].stock;
const reservationsOf = async (p) => (await Product.findById(p._id).select("+reservations")).reservations?.length || 0;
const add = (u, p, quantity = 1) =>
    call(u.token, "POST", "/api/cart/add", { productId: String(p._id), packSize: 1, quantity });
const address = { name: "A", phone: "9876543210", line1: "1 Road", city: "Pune", state: "MH", pincode: "411001" };
const checkout = (u, extra = {}) => call(u.token, "POST", "/api/orders/checkout", { shippingAddress: address, ...extra });
const placed = async (stock = 10, quantity = 2, price = 100) => {
    const u = await newUser();
    const p = await newProduct(stock, price);
    await add(u, p, quantity);
    const r = await checkout(u);
    assert.equal(r.status, 201, r.message);
    const pc = await call(u.token, "POST", "/api/payments/create", { orderId: r.order._id });
    assert.equal(pc.status, 200, pc.message);
    return { u, p, id: r.order._id, gatewayOrderId: pc.razorpayOrderId, amount: pc.amount };
};
const verify = (o, payment) =>
    call(o.u.token, "POST", "/api/payments/verify", {
        razorpay_order_id: o.gatewayOrderId,
        razorpay_payment_id: payment.id,
        razorpay_signature: hmac("keysecret", `${o.gatewayOrderId}|${payment.id}`)
    });
const hook = (event, payload, secret = "hooksecret") => {
    const body = JSON.stringify({ event, payload });
    return call(null, "POST", "/api/payments/webhook", body, { "X-Razorpay-Signature": hmac(secret, body) });
};
const expire = (id) => Order.updateOne({ _id: id }, { expiresAt: new Date(Date.now() - 1000) });

before(async () => {
    assert.match(new URL(MONGO_URI).pathname, /test/, "refusing to wipe a non-test database");
    await mongoose.connect(MONGO_URI);
    await mongoose.connection.dropDatabase();
    // Start with the old broken index in place, to test the upgrade.
    await Order.collection.createIndex({ user: 1, idempotencyKey: 1 }, { unique: true, sparse: true });
    await mongoose.disconnect();
    await connect(MONGO_URI);
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(resetGateway);
after(async () => {
    server.close();
    server.closeAllConnections();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

/* ---------- auth ---------- */
test("OTP logs in once, even for parallel requests", async () => {
    const { devOtp } = await call(null, "POST", "/api/auth/send-otp", { phone: "9111111111" });
    const rs = await many(5, () => call(null, "POST", "/api/auth/verify-otp", { phone: "9111111111", otp: devOtp }));
    assert.equal(rs.filter((r) => r.status === 200).length, 1);
});
test("OTP locks after 5 wrong tries, and sending is limited", async () => {
    const body = { phone: "9222222222" };
    const { devOtp } = await call(null, "POST", "/api/auth/send-otp", body);
    for (let i = 0; i < 5; i++) await call(null, "POST", "/api/auth/verify-otp", { ...body, otp: "000000" });
    assert.equal((await call(null, "POST", "/api/auth/verify-otp", { ...body, otp: devOtp })).status, 429);
    const sends = await many(5, () => call(null, "POST", "/api/auth/send-otp", body));
    assert.equal(sends.filter((r) => r.status === 429).length, 1);
});

test("with Twilio Verify the code is never shown, and Twilio decides if it is right", async () => {
    const sms = require("../src/services/sms");
    const original = { ...sms };
    const sent = [];
    Object.assign(sms, {
        mode: () => "verify",
        startVerify: async (phone) => { sent.push(phone); },
        checkVerify: async (phone, code) => ({ 123456: "approved", 999999: "expired" })[code] || "wrong"
    });
    try {
        const phone = "9333333333";
        const send = await call(null, "POST", "/api/auth/send-otp", { phone });
        assert.deepEqual([send.status, send.devOtp, sent], [200, undefined, [phone]]);
        const check = (otp) => call(null, "POST", "/api/auth/verify-otp", { phone, otp });
        assert.equal((await check("111111")).status, 400);
        assert.match((await check("999999")).message, /expired/);
        assert.equal((await check({ $ne: 1 })).status, 400);
        assert.ok((await check("123456")).token);
        await check("111111");
        await check("111111");
        assert.equal((await check("123456")).status, 429); // our own limit on guesses still holds
        sms.startVerify = async () => { throw new Error("unverified number"); };
        const failed = await call(null, "POST", "/api/auth/send-otp", { phone });
        assert.equal(failed.status, 500);
        assert.doesNotMatch(JSON.stringify(failed), /unverified/);
    } finally {
        Object.assign(sms, original);
    }
});

/* ---------- cart ---------- */
test("parallel adds end up on one line with the right quantity", async () => {
    const p = await newProduct(100);
    for (const existingCart of [false, true]) {
        const u = await newUser();
        if (existingCart) await Cart.create({ user: u.id, items: [] });
        const rs = await many(10, () => add(u, p));
        assert.ok(rs.every((r) => r.status === 200));
        const { items } = await Cart.findOne({ user: u.id });
        assert.deepEqual(items.map((i) => i.quantity), [10]);
    }
});
test("cart quantity can't pass stock; bad input is a 400", async () => {
    const u = await newUser();
    const p = await newProduct(5);
    const rs = await many(10, () => add(u, p));
    assert.equal(rs.filter((r) => r.status === 200).length, 5);
    assert.equal((await add(u, p, 1.5)).status, 400);
    assert.equal((await call((await newUser()).token, "GET", "/api/cart/total")).codFee, 20); // also when empty
    assert.equal((await call(u.token, "POST", "/api/cart/remove", { itemId: { $ne: null } })).status, 400);
});

/* ---------- checkout ---------- */
test("5 in stock, 20 buyers: exactly 5 orders", async () => {
    const p = await newProduct(5);
    const buyers = await many(20, newUser.bind(null, "user"));
    await Promise.all(buyers.map((u) => add(u, p)));
    const rs = await Promise.all(buyers.map((u) => checkout(u)));
    assert.equal(rs.filter((r) => r.status === 201).length, 5);
    assert.equal(rs.filter((r) => r.status === 409).length, 15);
    assert.equal(await stockOf(p), 0);
    assert.equal(await reservationsOf(p), 5);
});
test("parallel checkouts of one cart make one order", async () => {
    for (const keyed of [(i) => ({ idempotencyKey: `k${i}` }), () => ({}), () => ({ idempotencyKey: "same" })]) {
        const u = await newUser();
        const p = await newProduct(50);
        await add(u, p, 2);
        await many(6, (i) => checkout(u, keyed(i)));
        assert.equal(await Order.countDocuments({ user: u.id }), 1);
        assert.equal(await stockOf(p), 48);
    }
});
test("a repeated key returns the same order; key-less users can order again", async () => {
    const u = await newUser();
    const p = await newProduct();
    await add(u, p);
    const a = await checkout(u, { idempotencyKey: "k" });
    const b = await checkout(u, { idempotencyKey: "k" });
    assert.equal(b.idempotent, true);
    assert.equal(a.order._id, b.order._id);
    for (let i = 0; i < 2; i++) {
        await add(u, p);
        assert.equal((await checkout(u)).status, 201);
    }
});
test("one short item fails the whole order and keeps the cart", async () => {
    const u = await newUser();
    const [a, b] = [await newProduct(5), await newProduct(5)];
    await add(u, a, 2);
    await add(u, b, 2);
    await Product.updateOne({ _id: b._id }, { "variants.0.stock": 1 });
    assert.equal((await checkout(u, { idempotencyKey: "k" })).status, 409);
    assert.deepEqual([await stockOf(a), await stockOf(b)], [5, 1]);
    assert.equal((await Cart.findOne({ user: u.id })).items.length, 2);
    await Product.updateOne({ _id: b._id }, { "variants.0.stock": 5 });
    assert.equal((await checkout(u, { idempotencyKey: "k" })).status, 201); // same key still usable
});
test("sweeper recovers stock from a checkout that crashed", async () => {
    const u = await newUser();
    const p = await newProduct(5);
    const item = { product: p._id, name: "Bar", packSize: 1, price: 100, quantity: 2 };
    const o = await Order.create({ user: u.id, items: [item], subtotal: 200, status: "PENDING", stockState: "HELD" });
    await reserve(o._id, item);
    assert.equal(await stockOf(p), 3);
    await sweep();
    assert.equal(await stockOf(p), 3); // may still be running
    await Order.collection.updateOne({ _id: o._id }, { $set: { createdAt: new Date(Date.now() - 600_000) } });
    await many(3, sweep);
    assert.equal(await stockOf(p), 5);
    assert.equal(await Order.findById(o._id), null);
});

/* ---------- cancel & expiry ---------- */
test("parallel cancels restock once; other users can't touch the order", async () => {
    const o = await placed(10, 2);
    const stranger = await newUser();
    assert.equal((await call(stranger.token, "POST", `/api/orders/${o.id}/cancel`)).status, 404);
    assert.equal((await call(stranger.token, "GET", `/api/orders/${o.id}`)).status, 404);
    const rs = await many(5, () => call(o.u.token, "POST", `/api/orders/${o.id}/cancel`));
    assert.ok(rs.every((r) => r.status === 200));
    assert.equal(await stockOf(o.p), 10);
});
test("unpaid orders expire and restock once", async () => {
    const o = await placed(10, 2);
    await sweep();
    assert.equal(await stockOf(o.p), 8);
    await expire(o.id);
    await many(4, sweep);
    assert.equal(await stockOf(o.p), 10);
    assert.equal((await Order.findById(o.id)).status, "CANCELLED");
});
test("orders from before this change are left alone by the sweeper", async () => {
    const u = await newUser();
    const o = await Order.create({ user: u.id, items: [], subtotal: 1, status: "PLACED" });
    await sweep();
    assert.equal((await Order.findById(o._id)).status, "PLACED");
});

/* ---------- payments ---------- */
test("payment needs an address, uses paise, and reuses the gateway order", async () => {
    const u = await newUser();
    const p = await newProduct(10, 99.99);
    await add(u, p, 3);
    const { order } = await checkout(u, { shippingAddress: undefined });
    const create = (extra) => call(u.token, "POST", "/api/payments/create", { orderId: order._id, ...extra });
    assert.equal((await create()).status, 400);
    assert.equal((await create({ shippingAddress: { ...address, pincode: "1" } })).status, 400);
    const rs = await many(4, () => create({ shippingAddress: address }));
    assert.equal(new Set(rs.map((r) => r.razorpayOrderId)).size, 1);
    assert.equal(rs[0].amount, 29997);
});
test("verify + webhook in parallel pay the order once, no refund", async () => {
    const o = await placed();
    const payment = pay(o.gatewayOrderId, o.amount, "authorized");
    const rs = await Promise.all([
        verify(o, payment), verify(o, payment),
        hook("payment.captured", { payment: { entity: payment } }),
        hook("order.paid", { payment: { entity: payment } })
    ]);
    assert.deepEqual(rs.map((r) => r.status), [200, 200, 200, 200]);
    assert.equal((await Order.findById(o.id)).status, "PAID");
    assert.equal(payment.status, "captured");
    assert.deepEqual(gw.refunds, []);
    await expire(o.id);
    await sweep();
    assert.equal((await Order.findById(o.id)).status, "PAID");
    assert.equal(await stockOf(o.p), 8);
});
test("forged signatures, wrong amounts and foreign payments are rejected", async () => {
    const o = await placed();
    const payment = pay(o.gatewayOrderId, o.amount);
    const forged = await call(o.u.token, "POST", "/api/payments/verify", {
        razorpay_order_id: o.gatewayOrderId, razorpay_payment_id: payment.id, razorpay_signature: "0".repeat(64)
    });
    assert.equal(forged.status, 400);
    assert.equal((await hook("payment.captured", { payment: { entity: payment } }, "wrong")).status, 400);
    assert.equal((await verify(o, pay(o.gatewayOrderId, 100))).status, 400);
    assert.equal((await verify(o, pay("order_other", o.amount))).status, 400);
    assert.equal((await verify(o, pay(o.gatewayOrderId, o.amount, "failed"))).status, 202);
    assert.equal((await Order.findById(o.id)).status, "PLACED");
});
test("a missed payment is found before the order expires", async () => {
    const o = await placed();
    pay(o.gatewayOrderId, o.amount);
    await expire(o.id);
    gw.down = true;
    await sweep();
    assert.equal((await Order.findById(o.id)).status, "PLACED"); // can't tell, so wait
    gw.down = false;
    await sweep();
    assert.equal((await Order.findById(o.id)).status, "PAID");
});
test("money for a cancelled or already paid order is refunded once", async () => {
    const a = await placed();
    await call(a.u.token, "POST", `/api/orders/${a.id}/cancel`);
    const late = pay(a.gatewayOrderId, a.amount);
    const rs = await many(4, () => hook("payment.captured", { payment: { entity: late } }));
    assert.ok(rs.every((r) => r.status === 200));
    assert.deepEqual(gw.refunds, [late.id]);

    const b = await placed();
    await verify(b, pay(b.gatewayOrderId, b.amount));
    const second = pay(b.gatewayOrderId, b.amount);
    assert.equal((await verify(b, second)).status, 409);
    assert.deepEqual(gw.refunds, [late.id, second.id]);
    assert.equal((await Order.findById(b.id)).status, "PAID");
});
test("cancelling a paid order restocks and refunds, retrying if the gateway is down", async () => {
    const o = await placed(10, 2);
    const payment = pay(o.gatewayOrderId, o.amount);
    await verify(o, payment);
    gw.down = true;
    const r = await call(o.u.token, "POST", `/api/orders/${o.id}/cancel`);
    assert.equal(r.status, 200);
    assert.equal(r.order.refunds[0].status, "PENDING");
    assert.equal(await stockOf(o.p), 10);
    gw.down = false;
    await Order.updateOne({ _id: o.id }, { "refunds.0.leaseUntil": new Date(0) });
    await many(3, sweep);
    assert.deepEqual(gw.refunds, [payment.id]);
    assert.equal((await Order.findById(o.id)).refunds[0].status, "PROCESSED");
});
test("cancel racing payment never keeps money for a cancelled order", async () => {
    for (let i = 0; i < 15; i++) {
        const o = await placed(10, 2);
        const payment = pay(o.gatewayOrderId, o.amount);
        await Promise.all([verify(o, payment), call(o.u.token, "POST", `/api/orders/${o.id}/cancel`)]);
        const { status } = await Order.findById(o.id);
        assert.equal(gw.refunds.includes(payment.id), status === "CANCELLED");
        assert.equal(await stockOf(o.p), status === "CANCELLED" ? 10 : 8);
    }
});

/* ---------- UPI & COD ---------- */
const cod = async (extra = {}) => {
    const u = await newUser();
    const p = await newProduct(10);
    await add(u, p, 2);
    return { u, p, r: await checkout(u, { paymentMethod: "COD", ...extra }) };
};
const ship = async (id, status) =>
    call((await newUser("admin")).token, "PATCH", `/api/admin/orders/${id}/status`, { status });

test("UPI restricts checkout to UPI and is recorded on the order", async () => {
    const o = await placed();
    const create = (paymentMethod) => call(o.u.token, "POST", "/api/payments/create", { orderId: o.id, paymentMethod });
    const upi = await create("UPI");
    assert.deepEqual(upi.config.display.sequence, ["block.upi"]);
    assert.equal(upi.razorpayOrderId, o.gatewayOrderId);
    assert.equal((await create("ONLINE")).config, undefined);
    assert.equal((await create("CHEQUE")).status, 400);
    const payment = pay(o.gatewayOrderId, o.amount);
    payment.method = "upi";
    assert.equal((await verify(o, payment)).order.paymentMethod, "UPI");
});
test("COD: needs an address, never expires, ships unpaid, is paid on delivery", async () => {
    assert.equal((await cod({ shippingAddress: undefined })).r.status, 400);
    const { u, p, r } = await cod();
    assert.equal(r.status, 201);
    assert.equal(r.order.expiresAt, undefined);
    assert.deepEqual([r.order.subtotal, r.order.codFee, r.order.total], [200, 20, 220]);
    await sweep();
    assert.equal((await ship(r.order._id, "SHIPPED")).status, 200);
    assert.equal((await call(u.token, "POST", `/api/orders/${r.order._id}/cancel`)).status, 409);
    const done = await ship(r.order._id, "DELIVERED");
    assert.ok(done.order.payment.paidAt);
    assert.equal(await stockOf(p), 8);
    assert.equal(await reservationsOf(p), 0);
});
test("COD can be cancelled or returned; a prepaid order can't be returned", async () => {
    const a = await cod();
    assert.equal((await call(a.u.token, "POST", `/api/orders/${a.r.order._id}/cancel`)).status, 200);
    assert.equal(await stockOf(a.p), 10);
    const b = await cod();
    await ship(b.r.order._id, "SHIPPED");
    assert.equal((await ship(b.r.order._id, "RETURNED")).status, 200);
    const c = await placed();
    await verify(c, pay(c.gatewayOrderId, c.amount));
    await ship(c.id, "SHIPPED");
    assert.equal((await ship(c.id, "RETURNED")).status, 409);
});
test("switching to COD: only while open, and late online money is handled", async () => {
    const toCod = (o) => call(o.u.token, "POST", "/api/payments/create", { orderId: o.id, paymentMethod: "COD" });
    const late = await placed();
    await expire(late.id);
    assert.equal((await toCod(late)).status, 409);

    const a = await placed(); // pays online after all, before shipping: no cash to collect
    assert.equal((await toCod(a)).order.total, 220);
    assert.equal((await toCod(a)).order.total, 220); // fee is not added twice
    const again = await call(a.u.token, "POST", "/api/payments/create", { orderId: a.id, paymentMethod: "UPI" });
    assert.equal(again.amount, 20000); // no COD fee online
    await sweep();
    await verify(a, pay(a.gatewayOrderId, a.amount));
    const paid = await Order.findById(a.id);
    assert.deepEqual([paid.status, paid.paymentMethod], ["PAID", "ONLINE"]);
    assert.equal(paid.total, 200);

    const b = await placed(); // pays online after it shipped as COD: refunded
    await toCod(b);
    await ship(b.id, "SHIPPED");
    const extra = pay(b.gatewayOrderId, b.amount);
    assert.equal((await verify(b, extra)).status, 409);
    assert.deepEqual(gw.refunds, [extra.id]);
});

/* ---------- delivery, prepaid discount, coupons ---------- */
const config = require("../src/config");
const Coupon = require("../src/models/Coupon");
const withFees = async (fn) => {
    Object.assign(config, { DELIVERY_FEE: 50, FREE_DELIVERY_FROM: 500, PREPAID_DISCOUNT_PERCENT: 5 });
    try { await fn(); } finally { Object.assign(config, { DELIVERY_FEE: 0, PREPAID_DISCOUNT_PERCENT: 0 }); }
};
let codes = 0;
const newCoupon = (extra) => Coupon.create({ code: `TEST${++codes}`, type: "PERCENT", value: 10, ...extra });
const usesOf = async (c) => (await Coupon.findById(c._id).select("+uses")).uses.length;

test("quote, order and Razorpay agree on the total, also after switching to COD and back", () => withFees(async () => {
    const u = await newUser();
    const p = await newProduct(10, 100);
    const c = await newCoupon();
    await add(u, p, 2);
    const { pricing } = await call(u.token, "GET", `/api/cart/total?coupon=${c.code.toLowerCase()}`);
    // 200 goods - 20 coupon + 50 delivery, then - 9 (5% of 180) online or + 20 in cash
    assert.deepEqual([pricing.onlineTotal, pricing.codTotal], [221, 250]);
    const { order } = await checkout(u, { couponCode: c.code, paymentMethod: "CARD" });
    assert.equal(order.total, 221);
    const create = (paymentMethod) => call(u.token, "POST", "/api/payments/create", { orderId: order._id, paymentMethod });
    const card = await create("CARD");
    assert.equal(card.amount, 22100);
    assert.deepEqual(card.config.display.blocks.card.instruments, [{ method: "card" }]);
    assert.equal((await create("COD")).order.total, 250);
    const payment = pay(card.razorpayOrderId, 22100);
    payment.method = "card";
    const paid = await verify({ u, gatewayOrderId: card.razorpayOrderId }, payment);
    assert.deepEqual([paid.status, paid.order.total, paid.order.paymentMethod], [200, 221, "CARD"]);
}));
test("delivery is free from the threshold, judged before the coupon", () => withFees(async () => {
    const u = await newUser();
    const c = await newCoupon({ type: "FLAT", value: 100 });
    await add(u, await newProduct(10, 250), 2);
    const { pricing } = await call(u.token, "GET", `/api/cart/total?coupon=${c.code}`);
    assert.deepEqual([pricing.deliveryFee, pricing.onlineTotal], [0, 380]);
}));
test("a huge coupon still leaves 1 rupee; a percentage can be capped", () => withFees(async () => {
    const u = await newUser();
    await add(u, await newProduct(10, 600));
    const total = async (extra) =>
        (await call(u.token, "GET", `/api/cart/total?coupon=${(await newCoupon(extra)).code}`)).pricing;
    assert.equal((await total({ type: "FLAT", value: 9999 })).onlineTotal, 1);
    assert.equal((await total({ value: 50, maxDiscount: 75 })).coupon.discount, 75);
}));
test("coupon rules give a reason and place no order", async () => {
    const u = await newUser();
    const p = await newProduct(10);
    await add(u, p);
    for (const [extra, reason] of [
        [{ minSubtotal: 101 }, /at least/], [{ expiresAt: new Date(0) }, /expired/], [{ isActive: false }, /isn't valid/]
    ]) {
        const c = await newCoupon(extra);
        assert.match((await call(u.token, "GET", `/api/cart/total?coupon=${c.code}`)).couponError, reason);
        const r = await checkout(u, { couponCode: c.code });
        assert.equal(r.status, 409);
        assert.match(r.message, reason);
    }
    assert.equal((await checkout(u, { couponCode: { $ne: null } })).status, 400);
    assert.equal(await stockOf(p), 10);
    const first = await newCoupon({ firstOrderOnly: true, perUserLimit: 5 });
    assert.equal((await checkout(u, { couponCode: first.code })).status, 201);
    await add(u, p);
    assert.match((await checkout(u, { couponCode: first.code })).message, /first order/);
});
test("parallel checkouts can't pass a coupon's limit; cancelling gives the use back", async () => {
    const p = await newProduct(50);
    const c = await newCoupon({ maxUses: 3 });
    const buyers = await many(12, () => newUser());
    await Promise.all(buyers.map((u) => add(u, p)));
    const rs = await Promise.all(buyers.map((u) => checkout(u, { couponCode: c.code })));
    const won = rs.findIndex((r) => r.status === 201);
    assert.equal(rs.filter((r) => r.status === 201).length, 3);
    assert.equal(await usesOf(c), 3);
    assert.equal(await stockOf(p), 47);
    const u = buyers[won];
    await add(u, p);
    assert.match((await checkout(u, { couponCode: c.code })).message, /fully used/);
    await many(3, () => call(u.token, "POST", `/api/orders/${rs[won].order._id}/cancel`));
    assert.equal(await usesOf(c), 2);
    assert.equal((await checkout(u, { couponCode: c.code })).status, 201);
});
test("a double-clicked checkout with a coupon makes one order", async () => {
    const p = await newProduct(50);
    for (let i = 0; i < 10; i++) {
        const u = await newUser();
        const c = await newCoupon();
        await add(u, p);
        const rs = await many(4, () => checkout(u, { couponCode: c.code, idempotencyKey: "same" }));
        assert.deepEqual([...new Set(rs.map((r) => r.order?._id))].length, 1, JSON.stringify(rs.map((r) => r.message)));
        assert.equal(await usesOf(c), 1);
    }
});
test("only payment methods the Razorpay account has are offered", async () => {
    const { methods } = await call(null, "GET", "/api/payments/methods");
    assert.deepEqual(methods, ["UPI", "CARD", "NETBANKING", "PAYLATER", "ONLINE", "COD"]);
});
test("coupons in the admin", async () => {
    const admin = await newUser("admin");
    const send = (method, path, body, who = admin) => call(who.token, method, `/api/admin/coupons${path}`, body);
    assert.equal((await send("GET", "", undefined, await newUser())).status, 403);
    const made = await send("POST", "", { code: "hello10", type: "PERCENT", value: 10 });
    assert.deepEqual([made.status, made.coupon.code, made.coupon.used], [201, "HELLO10", 0]);
    assert.equal((await send("POST", "", { code: "HELLO10", type: "FLAT", value: 1 })).status, 409);
    assert.equal((await send("POST", "", { code: "TOOMUCH", type: "PERCENT", value: 101 })).status, 400);
    assert.equal((await send("PATCH", `/${made.coupon._id}`, { isActive: false })).coupon.isActive, false);
    const listed = (await send("GET", "")).coupons.find((c) => c.code === "HELLO10");
    assert.deepEqual([listed.used, listed.uses], [0, undefined]);
});

/* ---------- admin ---------- */
test("admin routes: access, stock changes, shipping", async () => {
    const admin = await newUser("admin");
    const o = await placed(10, 2);
    const setStatus = (status) => call(admin.token, "PATCH", `/api/admin/orders/${o.id}/status`, { status });
    assert.equal((await call(o.u.token, "GET", "/api/admin/orders")).status, 403);
    assert.equal((await call(null, "GET", "/api/admin/orders")).status, 401);
    assert.equal((await setStatus("SHIPPED")).status, 409); // not paid yet
    await verify(o, pay(o.gatewayOrderId, o.amount));
    assert.equal((await setStatus("SHIPPED")).status, 200);
    assert.equal(await reservationsOf(o.p), 0);
    assert.equal(await stockOf(o.p), 8);
    assert.equal((await call(o.u.token, "POST", `/api/orders/${o.id}/cancel`)).status, 409);
    assert.equal((await setStatus("DELIVERED")).status, 200);

    const variant = (size, body) => call(admin.token, "PATCH", `/api/admin/products/${o.p._id}/variants/${size}`, body);
    await many(5, () => variant(1, { stockChange: 10 }));
    assert.equal(await stockOf(o.p), 58);
    assert.equal((await variant(1, { stockChange: -59 })).status, 409);
    assert.equal((await variant(6, { price: 500, stockChange: 4 })).product.variants.length, 2);
    const pub = await call(null, "GET", `/api/products/${o.p._id}`);
    assert.equal(pub.product.reservations, undefined);
});
test("unknown routes and broken JSON get JSON errors", async () => {
    assert.equal((await call(null, "GET", "/nope")).status, 404);
    assert.equal((await call(null, "POST", "/api/auth/send-otp", "{bad")).status, 400);
    assert.equal((await call(null, "GET", "/api/products/abc")).status, 404);
});
