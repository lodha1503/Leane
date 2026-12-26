// Live updates over real sockets. Has its own database, because test files run at the same time.
const url = new URL(process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27017/leane_test");
url.pathname += "_live";
Object.assign(process.env, { NODE_ENV: "test", MONGO_URI: url.href, RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "" });
const { test, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { io } = require("socket.io-client");
const { MONGO_URI, JWT_SECRET } = require("../src/config");
const { connect: connectDb } = require("../src/db");
const live = require("../src/services/live");
const User = require("../src/models/User");
const Order = require("../src/models/Order");
const Product = require("../src/models/Product");
const app = require("../src/app");

let base, admin, asha, phone = 9000000000;
const sockets = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const newUser = async (role = "user") => {
    const user = await User.create({ phone: String(phone++), role });
    return { id: String(user._id), token: jwt.sign({ id: user._id }, JWT_SECRET) };
};
// A page that is open: collects what it is told.
const page = async (who) => {
    const socket = io(base, { path: "/api/live", auth: { token: who?.token }, transports: ["websocket"], forceNew: true, reconnection: false });
    sockets.push(socket);
    const seen = { topics: new Set(), messages: 0, news: [], socket };
    socket.on("changed", (topics) => { seen.messages++; topics.forEach((t) => seen.topics.add(t)); });
    socket.on("news", (n) => seen.news.push(n));
    await new Promise((resolve, reject) => { socket.on("connect", resolve); socket.on("connect_error", reject); });
    seen.reset = () => { seen.topics.clear(); seen.messages = 0; seen.news = []; };
    return seen;
};
const heard = (p) => [...p.topics].sort();
const call = async (who, method, path, body) => {
    const res = await fetch(base + path, {
        method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${who.token}` }, body: body && JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
};
const address = { name: "Asha Rao", phone: "9876543210", line1: "1 Road", city: "Pune", state: "MH", pincode: "411001" };

before(async () => {
    await mongoose.connect(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await connectDb(MONGO_URI); // builds the indexes
    const server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    live.attach(server);
    base = `http://127.0.0.1:${server.address().port}`;
    [admin, asha] = [await newUser("admin"), await newUser()];
    await wait(300);
});
afterEach(() => sockets.splice(0).forEach((s) => s.disconnect()));
after(async () => {
    await live.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

test("an order reaches its customer, the tracking page and the admin, and nobody else", async () => {
    const product = await Product.create({ name: "Bar", description: "d", price: 100, proteinPerBarGrams: 20, variants: [{ packSize: 1, price: 100, stock: 10 }] });
    await wait(1200);
    const [hers, other, visitor, tracker, boss] = await Promise.all([page(asha), page(await newUser()), page(), page(), page(admin)]);
    await wait(300);
    [hers, other, visitor, boss].forEach((p) => p.reset());

    await call(asha, "POST", "/api/cart/add", { productId: product._id, packSize: 1, quantity: 1 });
    await wait(250);
    assert.deepEqual([heard(hers), heard(other)], [["cart"], []]);

    const { order } = await call(asha, "POST", "/api/orders/checkout", { paymentMethod: "COD", shippingAddress: address });
    tracker.socket.emit("watch", order._id);
    await wait(1300);
    assert.deepEqual(heard(hers), ["cart", "orders", "products"]);
    assert.deepEqual([heard(other), heard(visitor)], [["products"], ["products"]]); // the stock went down
    assert.ok(boss.topics.has("admin"));

    [hers, other, visitor, tracker].forEach((p) => p.reset());
    await call(admin, "PATCH", `/api/admin/orders/${order._id}/status`, { status: "SHIPPED" });
    await call(admin, "POST", `/api/admin/orders/${order._id}/updates`, { type: "OUT_FOR_DELIVERY" });
    await wait(300);
    assert.ok(hers.topics.has("orders") && tracker.topics.has("track"));
    assert.deepEqual(hers.news.map((n) => n.text), ["Shipped", "Out for delivery"]);
    assert.ok(!other.topics.has("orders") && !visitor.topics.has("orders") && !visitor.topics.has("track"));
    assert.deepEqual([other.news, visitor.news, tracker.news], [[], [], []]);
});

test("settings reach everyone after they took effect", async () => {
    const visitor = await page();
    let message;
    visitor.socket.on("changed", async (t) => { if (t.includes("shop")) message = (await call({}, "GET", "/api/shop")).announcement; });
    await call(admin, "PATCH", "/api/admin/settings", { announcement: "Hello" });
    await wait(1300);
    assert.equal(message, "Hello");
});

test("many changes at once are sent as few messages", async () => {
    await wait(1200);
    const visitor = await page();
    const product = await Product.findOne();
    for (let i = 0; i < 40; i++) await Product.updateOne({ _id: product._id }, { $inc: { "variants.0.stock": 1 } });
    await wait(1300);
    assert.ok(visitor.messages >= 1 && visitor.messages <= 3, `${visitor.messages} messages`);
});

test("admin rights and blocking count at once on open pages", async () => {
    const user = await newUser();
    await wait(300);
    const p = await page(user);
    const change = (body) => call(admin, "PATCH", `/api/admin/customers/${user.id}`, body);
    await change({ role: "admin" });
    await wait(300);
    assert.ok(p.topics.has("me"));
    p.reset();
    await User.updateOne({ _id: asha.id }, { isBlocked: true });
    await wait(300);
    assert.ok(p.topics.has("admin"));
    await change({ role: "user" });
    await wait(300);
    p.reset();
    await User.updateOne({ _id: asha.id }, { isBlocked: false });
    await wait(300);
    assert.deepEqual(heard(p), []);
});

test("a forged token is only a visitor, and bad watch requests are ignored", async () => {
    const forged = await page({ token: jwt.sign({ id: admin.id }, "wrong secret") });
    for (const bad of [null, {}, "admin", `user:${asha.id}`, ["x"]]) forged.socket.emit("watch", bad);
    await wait(100);
    const order = await Order.create({ user: asha.id, items: [], subtotal: 1, status: "PAID", shippingAddress: address });
    await Order.updateOne({ _id: order._id }, { adminNote: "x" });
    await wait(300);
    assert.deepEqual(heard(forged), []);
    assert.ok(forged.socket.connected);
});
