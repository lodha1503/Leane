// The admin portal, on the real app and MongoDB. Has its own database, because test files
// run at the same time.
const url = new URL(process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27017/leane_test");
url.pathname += "_admin";
Object.assign(process.env, {
    NODE_ENV: "test", MONGO_URI: url.href, DELIVERY_FEE: "50", FREE_DELIVERY_FROM: "500", PREPAID_DISCOUNT_PERCENT: "5",
    RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "keysecret"
});
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MONGO_URI, JWT_SECRET } = require("../src/config");
const settings = require("../src/services/settings");
const User = require("../src/models/User");
const Order = require("../src/models/Order");
const Product = require("../src/models/Product");
const app = require("../src/app");

const realFetch = global.fetch;
let refuse = false, refunds = 0;
global.fetch = async (u, opts = {}) => {
    if (!String(u).startsWith("https://api.razorpay.com")) return realFetch(u, opts);
    const json = (status, body) => new Response(JSON.stringify(body), { status });
    if (/\/refund$/.test(u)) {
        if (refuse) return json(400, { error: { description: "balance too low" } });
        refunds++;
        return json(200, { id: "rfnd_1", status: "processed" });
    }
    if (/\/payments\/\w+$/.test(u)) return json(200, { id: "pay_1", amount: 100, amount_refunded: 0 });
    return json(400, { error: { description: "unexpected" } });
};

let server, base, admin, phone = 9000000000;
const call = async (who, method, path, body) => {
    const res = await realFetch(base + path, {
        method,
        headers: { "Content-Type": "application/json", ...(who ? { Authorization: `Bearer ${who.token}` } : {}) },
        body: body && JSON.stringify(body)
    });
    const isJson = /json/.test(res.headers.get("content-type"));
    return { status: res.status, ...(isJson ? await res.json() : { text: await res.text() }) };
};
const newUser = async (role = "user") => {
    const user = await User.create({ phone: String(phone++), role });
    return { id: String(user._id), phone: user.phone, token: jwt.sign({ id: user._id }, JWT_SECRET) };
};
const newProduct = (stock = 10, name = "Bar") =>
    Product.create({ name, description: "d", price: 100, proteinPerBarGrams: 20, variants: [{ packSize: 1, price: 100, stock }] });
const address = { name: "Asha Rao", phone: "9876543210", line1: "1 Road", city: "Pune", state: "MH", pincode: "411001" };
// An order straight into the database, to control its date and status.
const newOrder = async (user, product, extra = {}, daysAgo = 0) => {
    const order = await Order.create({
        user: user.id, items: [{ product: product._id, name: product.name, packSize: 1, price: 100, quantity: 2 }],
        subtotal: 200, deliveryFee: 50, prepaidOffer: 10, status: "PAID", paymentMethod: "UPI", shippingAddress: address, ...extra
    });
    if (daysAgo) {
        const createdAt = new Date(Date.now() - daysAgo * 86_400_000);
        await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt } });
    }
    return order;
};
const buy = async (user, product, paymentMethod = "COD") => {
    await call(user, "POST", "/api/cart/add", { productId: String(product._id), packSize: 1, quantity: 2 });
    return call(user, "POST", "/api/orders/checkout", { shippingAddress: address, paymentMethod });
};
const stockOf = async (p) => (await Product.findById(p._id)).variants[0].stock;

before(async () => {
    assert.match(new URL(MONGO_URI).pathname, /test/, "refusing to wipe a non-test database");
    await mongoose.connect(MONGO_URI);
    await mongoose.connection.dropDatabase();
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${server.address().port}`;
});
const defaults = settings.current();
beforeEach(async () => {
    await Promise.all([Order, Product, User].map((M) => M.deleteMany({})));
    await settings.save(defaults);
    refuse = false;
    refunds = 0;
    admin = await newUser("admin");
});
after(async () => {
    server.close();
    server.closeAllConnections();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

test("every admin route refuses customers and strangers", async () => {
    const user = await newUser();
    const id = "0".repeat(24);
    for (const [method, path] of [
        ["GET", "todo"], ["GET", "sales"], ["GET", "settings"], ["PATCH", "settings"], ["GET", "customers"],
        ["GET", `customers/${id}`], ["PATCH", `customers/${id}`], ["GET", "orders"], ["GET", "orders/export"],
        ["GET", `orders/${id}`], ["PATCH", `orders/${id}`], ["POST", `orders/${id}/cancel`], ["POST", `orders/${id}/refunds/retry`]
    ]) {
        assert.equal((await call(user, method, `/api/admin/${path}`)).status, 403, path);
        assert.equal((await call(null, method, `/api/admin/${path}`)).status, 401, path);
    }
});
test("sales count what was sold, per day, against the period before", async () => {
    const u = await newUser();
    const p = await newProduct();
    const orders = [
        await newOrder(u, p),                                                              // 240
        await newOrder(u, p, { paymentMethod: "COD", status: "PLACED", codFee: 20 }),      // 270
        await newOrder(u, p, { status: "DELIVERED", coupon: { code: "X10", discount: 20 } }, 2) // 220
    ];
    await newOrder(u, p, { status: "CANCELLED" });
    await newOrder(u, p, { status: "PLACED" }); // online, unpaid
    await newOrder(u, p, { status: "RETURNED", paymentMethod: "COD" });
    await newOrder(u, p, {}, 9); // the week before
    const s = await call(admin, "GET", "/api/admin/sales?days=7");
    assert.deepEqual(s.total, { sales: 730, orders: 3 });
    assert.equal(s.total.sales, orders.reduce((sum, o) => sum + o.total, 0)); // same as the model
    assert.deepEqual(s.previous, { sales: 240, orders: 1 });
    assert.equal(s.daily.length, 7);
    assert.deepEqual([s.daily[6].sales, s.daily[4].sales, s.daily[5].sales], [510, 220, 0]);
    assert.deepEqual(s.methods.map((m) => m.method), ["UPI", "COD"]);
    assert.deepEqual([s.products[0].bars, s.products[0].sales], [6, 600]);
    assert.equal((await call(admin, "GET", "/api/admin/sales?days=5000")).status, 400);
});
test("limits count each visitor by the host's header when there is one", async () => {
    const config = require("../src/config");
    const { clientIp } = require("../src/utils/http");
    const req = { ip: "10.0.0.1", get: (name) => ({ "cf-connecting-ip": "49.1.2.3" })[name] };
    assert.equal(clientIp(req), "10.0.0.1"); // not trusted unless set
    config.CLIENT_IP_HEADER = "cf-connecting-ip";
    assert.equal(clientIp(req), "49.1.2.3");
    assert.equal(clientIp({ ip: "10.0.0.1", get: () => undefined }), "10.0.0.1");
    config.CLIENT_IP_HEADER = "";
});
test("best sellers follow real sales", async () => {
    const { clearCache } = require("../src/services/bestSellers");
    const u = await newUser();
    const [a, b, c, d, hidden] = await Promise.all(["A", "B", "C", "D", "H"].map((n) => newProduct(10, n)));
    const sell = (p, packSize, quantity, extra, daysAgo) =>
        newOrder(u, p, { items: [{ product: p._id, name: p.name, packSize, price: 100, quantity }], ...extra }, daysAgo);
    await sell(a, 1, 3);
    await sell(b, 12, 1);                          // one pack of 12 beats three single bars
    await sell(c, 1, 50, { status: "CANCELLED" });
    await sell(c, 1, 50, { status: "PLACED" });    // never paid
    await sell(d, 1, 50, {}, 100);                 // too long ago
    await sell(hidden, 1, 99);
    await Product.updateOne({ _id: hidden._id }, { isActive: false });
    const shop = async () => {
        clearCache();
        const { product } = await call(null, "GET", "/api/products");
        return Object.fromEntries(product.map((p) => [p.name, [p.salesRank, p.bestSeller]]));
    };
    assert.deepEqual(await shop(), { A: [2, true], B: [1, true], C: [undefined, false], D: [undefined, false] });
    await settings.save({ bestSellerCount: 1 });
    assert.deepEqual((await shop()).A, [2, false]);
    assert.equal((await call(null, "GET", `/api/products/${b._id}`)).product.bestSeller, true);
    await settings.save({ bestSellerCount: 0 });
    assert.deepEqual((await shop()).B, [1, false]);
    assert.equal((await call(null, "GET", `/api/products/${hidden._id}`)).status, 404);
});
test("the to-do list", async () => {
    const u = await newUser();
    const p = await newProduct(3);
    await newOrder(u, p);
    await newOrder(u, p, { paymentMethod: "COD", status: "PLACED" });
    await newOrder(u, p, { paymentMethod: "COD", status: "SHIPPED", codFee: 20 });
    await newOrder(u, p, { status: "CANCELLED", refunds: [{ paymentId: "pay_1", status: "FAILED" }] });
    const t = await call(admin, "GET", "/api/admin/todo");
    assert.deepEqual([t.toShip, t.unpaid, t.refundIssues], [2, 0, 1]);
    assert.deepEqual(t.cashToCollect, { sales: 270, orders: 1 });
    assert.deepEqual([t.lowStock.length, t.lowStock[0].stock], [1, 3]);
});
test("orders: search, views, dates and export", async () => {
    const u = await newUser();
    const p = await newProduct();
    const a = await newOrder(u, p);
    const b = await newOrder(u, p, { status: "SHIPPED", paymentMethod: "COD", shippingAddress: { ...address, name: '=HYPERLINK("x")', phone: "9111111111" } }, 5);
    const ids = async (query) => (await call(admin, "GET", `/api/admin/orders?${query}`)).orders.map((o) => o._id);
    assert.deepEqual(await ids(`q=${String(a._id).slice(-8).toUpperCase()}`), [String(a._id)]);
    assert.deepEqual(await ids("q=asha"), [String(a._id)]);
    assert.deepEqual(await ids("q=91111"), [String(b._id)]);
    assert.deepEqual(await ids("q=.*"), []);
    assert.deepEqual(await ids("view=TO_SHIP"), [String(a._id)]);
    assert.deepEqual(await ids("view=COD_DUE"), [String(b._id)]);
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    assert.deepEqual(await ids(`from=${today}&to=${today}`), [String(a._id)]);
    assert.equal((await call(admin, "GET", "/api/admin/orders?from=junk")).status, 400);
    const { text } = await call(admin, "GET", "/api/admin/orders/export");
    assert.equal(text.split("\r\n").length, 3);
    assert.match(text, /"'=HYPERLINK\(""x""\)"/); // can't run as a formula
});
test("shipping with tracking; the note stays private", async () => {
    const u = await newUser();
    const { order } = await buy(u, await newProduct());
    const path = `/api/admin/orders/${order._id}`;
    await call(admin, "PATCH", path, { adminNote: "rude on the phone" });
    const shipped = await call(admin, "PATCH", `${path}/status`, { status: "SHIPPED", courier: "Delhivery", trackingNumber: "T1" });
    assert.deepEqual([shipped.order.shipment.courier, shipped.order.adminNote], ["Delhivery", "rude on the phone"]);
    const seen = await call(u, "GET", `/api/orders/${order._id}`);
    assert.equal(seen.order.shipment.trackingNumber, "T1");
    const lists = [seen, await call(u, "GET", "/api/orders"), await call(u, "POST", `/api/orders/${order._id}/cancel`)];
    assert.doesNotMatch(JSON.stringify(lists), /rude|adminNote/);
    assert.equal((await call(admin, "PATCH", path, { courier: { $ne: 1 } })).status, 400);
});
test("tracking: timeline, courier link, updates and lookup without a login", async () => {
    const u = await newUser();
    const { order } = await buy(u, await newProduct());
    const path = `/api/admin/orders/${order._id}`;
    const update = (body) => call(admin, "POST", `${path}/updates`, body);
    const mine = async (who = u) => call(who, "GET", `/api/orders/${order._id}/tracking`);
    assert.equal((await update({ type: "IN_TRANSIT" })).status, 409); // not shipped yet
    assert.deepEqual((await mine()).tracking.events.map((e) => e.label), ["Order confirmed"]);

    const ship = { status: "SHIPPED", courier: "Delhivery", trackingNumber: "D 1", expectedAt: "2030-01-05" };
    for (const trackingUrl of ["javascript:alert(1)", "http://x.com"]) {
        assert.equal((await call(admin, "PATCH", `${path}/status`, { ...ship, trackingUrl })).status, 400);
    }
    await call(admin, "PATCH", path, { adminNote: "secret note" });
    assert.equal((await call(admin, "PATCH", `${path}/status`, ship)).status, 200);
    await update({ type: "IN_TRANSIT", place: "Pune hub" });
    const wrong = await update({ type: "DELAYED" });
    await call(admin, "DELETE", `${path}/updates/${wrong.order.shipment.updates[1]._id}`);
    await update({ type: "OUT_FOR_DELIVERY" });
    assert.equal((await update({ type: "TELEPORTED" })).status, 400);
    const { tracking } = await mine();
    assert.deepEqual(tracking.events.map((e) => e.label), ["Out for delivery", "On the way", "Shipped", "Order confirmed"]);
    assert.deepEqual([tracking.outForDelivery, tracking.cashDue, tracking.trackingUrl], [true, 270, "https://www.delhivery.com/track-v2/package/D%201"]);
    assert.equal(new Date(tracking.expectedAt).toISOString(), "2030-01-04T18:30:00.000Z");
    await call(admin, "PATCH", path, { trackingUrl: "https://example.com/t/1" });
    assert.equal((await mine()).tracking.trackingUrl, "https://example.com/t/1");

    assert.equal((await mine(await newUser())).status, 404);
    const look = (number, phone) => call(null, "POST", "/api/track", { number, phone });
    const found = await look(tracking.number, address.phone);
    assert.equal(found.status, 200);
    assert.doesNotMatch(JSON.stringify(found), /1 Road|9876543210|Asha|secret note/); // nothing private
    assert.equal((await look(tracking.number, "9999999999")).status, 404);
    assert.equal((await look("00000000", address.phone)).status, 404);
    assert.equal((await look({ $ne: 1 }, address.phone)).status, 400);

    await call(admin, "PATCH", `${path}/status`, { status: "DELIVERED" });
    const done = (await mine()).tracking;
    assert.deepEqual([done.events[0].label, done.cashDue, done.expectedAt], ["Delivered", undefined, undefined]);
    let last;
    for (let i = 0; i < 31; i++) last = await look("00000000", address.phone);
    assert.equal(last.status, 429);
});
test("a returned parcel goes back on sale once, only if asked", async () => {
    for (const [restock, left] of [[true, 10], [undefined, 8]]) {
        const p = await newProduct(10);
        const { order } = await buy(await newUser(), p);
        const set = (body) => call(admin, "PATCH", `/api/admin/orders/${order._id}/status`, body);
        await set({ status: "SHIPPED" });
        await Promise.all([1, 2, 3].map(() => set({ status: "RETURNED", restock })));
        assert.equal(await stockOf(p), left);
    }
});
test("cancelling a paid order refunds it, and a refused refund can be retried", async () => {
    const u = await newUser();
    const o = await newOrder(u, await newProduct(), { payment: { paymentId: "pay_1" } });
    refuse = true;
    const r = await call(admin, "POST", `/api/admin/orders/${o._id}/cancel`);
    assert.deepEqual([r.status, r.order.status, r.order.refunds[0].status], [200, "CANCELLED", "PENDING"]);
    assert.equal((await call(admin, "GET", "/api/admin/todo")).refundIssues, 1);
    refuse = false;
    const again = () => call(admin, "POST", `/api/admin/orders/${o._id}/refunds/retry`);
    assert.equal((await again()).order.refunds[0].status, "PROCESSED");
    await again();
    assert.equal(refunds, 1);
});
test("customers: totals, blocking and staff", async () => {
    const u = await newUser();
    const p = await newProduct();
    await newOrder(u, p);
    await newOrder(u, p, { status: "CANCELLED" });
    const list = await call(admin, "GET", `/api/admin/customers?sort=spent&q=${u.phone}`);
    assert.deepEqual([list.total, list.customers[0].orders, list.customers[0].spent, list.customers[0].name], [1, 1, 240, "Asha Rao"]);
    const set = (id, body) => call(admin, "PATCH", `/api/admin/customers/${id}`, body);
    assert.equal((await set(u.id, { isBlocked: true })).customer.isBlocked, true);
    assert.equal((await buy(u, p)).status, 403);
    await set(u.id, { isBlocked: false });
    assert.equal((await buy(u, p)).status, 201);
    await set(u.id, { role: "admin" });
    assert.equal((await call(u, "GET", "/api/admin/todo")).status, 200);
    assert.equal((await set(admin.id, { role: "user" })).status, 409);
    assert.equal((await set(u.id, { role: "owner" })).status, 400);
    assert.equal((await call(admin, "GET", `/api/admin/customers/${u.id}`)).orders.length, 3);
});
test("settings take effect at once and survive a restart", async () => {
    const set = (body) => call(admin, "PATCH", "/api/admin/settings", body);
    assert.equal((await set({ deliveryFee: 80, codFee: 0, announcement: "Diwali offer" })).settings.deliveryFee, 80);
    assert.equal((await call(null, "GET", "/api/shop")).announcement, "Diwali offer");
    const u = await newUser();
    const p = await newProduct();
    assert.equal((await buy(u, p)).order.total, 280);
    require("../src/config").DELIVERY_FEE = 1; // as a fresh process would have from .env
    await settings.load();
    assert.equal(settings.current().deliveryFee, 80);
    for (const bad of [{ deliveryFee: -1 }, { prepaidDiscountPercent: 95 }, { codFee: null }]) {
        assert.equal((await set(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await set({ codFee: "abc" })).status, 400);
});
test("cash on delivery can be limited or switched off", async () => {
    const u = await newUser();
    const p = await newProduct();
    await settings.save({ codMaxTotal: 269 }); // this order costs 270 in cash
    const refused = await buy(u, p);
    assert.deepEqual([refused.status, /up to ₹269/.test(refused.message), await stockOf(p)], [409, true, 10]);
    assert.equal((await call(u, "GET", "/api/cart/total")).pricing.codAllowed, false);
    const online = await call(u, "POST", "/api/orders/checkout", { shippingAddress: address, paymentMethod: "UPI" });
    const swap = () => call(u, "POST", "/api/payments/create", { orderId: online.order._id, paymentMethod: "COD" });
    assert.equal((await swap()).status, 409);
    await settings.save({ codMaxTotal: 0, codEnabled: false });
    assert.equal((await swap()).status, 409);
    assert.ok(!(await call(null, "GET", "/api/payments/methods")).methods.includes("COD"));
    await settings.save({ codEnabled: true });
    assert.equal((await swap()).status, 200);
});
