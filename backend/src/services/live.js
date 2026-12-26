/*
 * Tells open pages that something changed. Only WHAT changed is sent, never the data: the
 * page fetches that through the normal API, which checks who is asking.
 *
 * The models announce their own writes (announce below), so a change is noticed wherever it
 * comes from: a customer, the admin, Razorpay's webhook or the sweeper.
 */
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { JWT_SECRET, CORS_ORIGINS, isProd } = require("../config");

const DELAY_MS = 100;            // one action makes several writes; send them as one message
const BROADCAST_GAP_MS = 1000;   // to everyone at most once a second, however busy the shop is
const MAX_WATCHED = 5;

let io;
const waiting = new Map(); // room -> topics to send
let lastBroadcast = 0;

// room: "user:<id>", "order:<id>", "admin", or "all"
function changed(room, topic) {
    if (!io) return;
    if (waiting.has(room)) return void waiting.get(room).add(topic);
    waiting.set(room, new Set([topic]));
    const delay = room === "all" ? Math.max(DELAY_MS, lastBroadcast + BROADCAST_GAP_MS - Date.now()) : DELAY_MS;
    setTimeout(() => {
        const topics = [...waiting.get(room)];
        waiting.delete(room);
        if (room === "all") lastBroadcast = Date.now();
        if (io) (room === "all" ? io : io.to(room)).emit("changed", topics);
    }, delay).unref();
}

// A short message for one customer, shown on whichever page they are.
function news(user, orderId, text) {
    io?.to(`user:${user}`).emit("news", { orderId: String(orderId), text });
}

// Call before the model is made. `tell` gets the document, or just its _id, after each write.
function announce(schema, tell) {
    const run = (doc) => {
        // The write is done; a problem here must not make it look failed.
        if (io) Promise.resolve().then(() => tell(doc)).catch((e) => console.error("Live update failed:", e.message));
    };
    schema.post("save", (doc) => run(doc));
    schema.post("insertMany", () => run({}));
    schema.post("findOneAndUpdate", (doc) => { if (doc) run(doc); });
    schema.post(["updateOne", "deleteOne", "deleteMany"], function (result) {
        if (result?.modifiedCount || result?.upsertedCount || result?.deletedCount) run({ _id: this.getFilter()._id });
    });
}

async function orderChanged(order) {
    changed("admin", "admin");
    if (!order._id) return;
    changed(`order:${order._id}`, "track");
    const user = order.user ?? (await mongoose.model("Order").findById(order._id).select("user"))?.user;
    if (user) changed(`user:${user._id ?? user}`, "orders");
}

async function userChanged({ _id }) {
    changed("admin", "admin");
    if (!_id) return;
    changed(`user:${_id}`, "me");
    // Admin rights given or taken away count at once, also for pages already open.
    const user = await mongoose.model("User").findById(_id).select("role");
    io?.in(`user:${_id}`)[user?.role === "admin" ? "socketsJoin" : "socketsLeave"]("admin");
}

function attach(server) {
    io = new Server(server, {
        path: "/api/live",
        serveClient: false,
        maxHttpBufferSize: 10_000,
        cors: { origin: CORS_ORIGINS.length ? CORS_ORIGINS : !isProd }
    });
    // Visitors may connect too: stock and prices are public. A bad token makes one a visitor.
    io.use(async (socket, next) => {
        try {
            const { id } = jwt.verify(socket.handshake.auth?.token, JWT_SECRET);
            const user = await mongoose.model("User").findById(id).select("role");
            if (user) socket.join([`user:${user._id}`, ...(user.role === "admin" ? ["admin"] : [])]);
        } catch { /* a visitor */ }
        next();
    });
    io.on("connection", (socket) => {
        let watched = 0;
        // The public tracking page, which got this id by knowing the order and mobile number.
        socket.on("watch", (id) => {
            if (typeof id === "string" && /^[a-f\d]{24}$/.test(id) && ++watched <= MAX_WATCHED) socket.join(`order:${id}`);
        });
    });
    return io;
}

// Also closes the web server; open pages reconnect by themselves.
async function close() {
    const closing = io;
    io = undefined;
    await closing?.close();
}

module.exports = { attach, close, announce, changed, news, orderChanged, userChanged };
