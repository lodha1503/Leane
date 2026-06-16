/* Leane storefront — lightweight vanilla SPA. No framework, no build. */

const API = "/api";
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const state = {
    token: localStorage.getItem("leane_token") || null,
    user: JSON.parse(localStorage.getItem("leane_user") || "null"),
    products: [],
    selected: {},   // productId -> { packSize, qty }
    cart: null
};

const FLAVORS = [
    ["choco", "🍫"], ["peanut", "🥜"], ["cookies", "🍪"],
    ["berry", "🫐"], ["coffee", "☕"], ["vanilla", "🍦"]
];
const GRADIENTS = [
    "linear-gradient(135deg,#fde68a,#f59e0b)",
    "linear-gradient(135deg,#fbcfe8,#ec4899)",
    "linear-gradient(135deg,#bfdbfe,#3b82f6)",
    "linear-gradient(135deg,#bbf7d0,#10b981)",
    "linear-gradient(135deg,#ddd6fe,#8b5cf6)",
    "linear-gradient(135deg,#fed7aa,#fb923c)"
];

const emojiFor = (name) => {
    const n = (name || "").toLowerCase();
    const hit = FLAVORS.find(([k]) => n.includes(k));
    return hit ? hit[1] : "🍫";
};
const gradientFor = (i) => GRADIENTS[i % GRADIENTS.length];
const rupee = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function stockLevel(stock) {
    if (stock <= 0) return "out";
    if (stock <= 10) return "low";
    return "ok";
}
function stockLabel(stock) {
    if (stock <= 0) return "Sold out";
    if (stock <= 10) return `Only ${stock} left`;
    return "In stock";
}

/* ---------------- API helper ---------------- */
async function api(path, { method = "GET", body, auth = false } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (auth && state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(API + path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined
    });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) {
        const err = new Error(data.message || `Request failed (${res.status})`);
        err.status = res.status;
        err.data = data;
        throw err;
    }
    return data;
}

/* ---------------- Toasts ---------------- */
function toast(message, type = "info") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    $("#toasts").appendChild(el);
    setTimeout(() => {
        el.style.opacity = "0";
        setTimeout(() => el.remove(), 200);
    }, 2600);
}

/* ---------------- Auth ---------------- */
const isLoggedIn = () => !!state.token;

function renderAccount() {
    $("#accountLabel").textContent = isLoggedIn()
        ? (state.user && state.user.phone ? state.user.phone : "Account")
        : "Login";
}

function openLogin() {
    $("#loginModal").hidden = false;
    $("#loginStep1").hidden = false;
    $("#loginStep2").hidden = true;
    $("#phoneInput").value = "";
    $("#otpInput").value = "";
}
function closeLogin() { $("#loginModal").hidden = true; }

async function sendOtp() {
    const phone = $("#phoneInput").value.trim();
    if (!/^\d{10}$/.test(phone)) return toast("Enter a valid 10-digit number", "warn");
    try {
        const data = await api("/auth/send-otp", { method: "POST", body: { phone } });
        state.pendingPhone = phone;
        $("#loginStep1").hidden = true;
        $("#loginStep2").hidden = false;
        if (data.devOtp) {
            $("#otpHint").innerHTML = `Dev mode — your OTP is <strong>${esc(data.devOtp)}</strong>`;
            $("#otpInput").value = data.devOtp;
        } else {
            $("#otpHint").textContent = "Enter the 6-digit OTP sent to your phone.";
        }
        toast("OTP sent", "success");
    } catch (e) { toast(e.message, "error"); }
}

async function verifyOtp() {
    const otp = $("#otpInput").value.trim();
    if (!/^\d{6}$/.test(otp)) return toast("Enter the 6-digit OTP", "warn");
    try {
        const data = await api("/auth/verify-otp", {
            method: "POST",
            body: { phone: state.pendingPhone, otp }
        });
        state.token = data.token;
        state.user = data.user;
        localStorage.setItem("leane_token", data.token);
        localStorage.setItem("leane_user", JSON.stringify(data.user));
        closeLogin();
        renderAccount();
        toast("Signed in", "success");
        await refreshCart();
        if (currentView === "orders") loadOrders();
    } catch (e) { toast(e.message, "error"); }
}

function logout() {
    state.token = null;
    state.user = null;
    state.cart = null;
    localStorage.removeItem("leane_token");
    localStorage.removeItem("leane_user");
    renderAccount();
    renderCartBadge(0);
    toast("Signed out", "info");
}

/* ---------------- Products ---------------- */
async function loadProducts() {
    try {
        const data = await api("/products");
        state.products = data.product || [];
        renderProducts();
        fillDemoSelectors();
    } catch (e) {
        $("#productGrid").innerHTML = `<div class="empty">Couldn't load products: ${esc(e.message)}</div>`;
    }
}

function renderProducts() {
    const grid = $("#productGrid");
    if (!state.products.length) {
        grid.innerHTML = `<div class="empty">No products yet.</div>`;
        return;
    }
    grid.innerHTML = state.products.map((p, i) => {
        const sel = state.selected[p._id] || (state.selected[p._id] = { packSize: null, qty: 1 });
        // default selection: first in-stock variant, else first variant
        if (sel.packSize == null) {
            const inStock = p.variants.find((v) => v.stock > 0);
            sel.packSize = (inStock || p.variants[0] || {}).packSize ?? null;
        }
        const variant = p.variants.find((v) => Number(v.packSize) === Number(sel.packSize)) || p.variants[0] || {};
        const lvl = stockLevel(variant.stock || 0);
        const soldOut = (variant.stock || 0) <= 0;

        const packs = p.variants.map((v) => {
            const isSel = Number(v.packSize) === Number(sel.packSize);
            return `<button class="pack ${isSel ? "sel" : ""}" ${v.stock <= 0 ? "disabled" : ""}
                        data-pack="${v.packSize}" data-pid="${p._id}" type="button">
                        <span>${rupee(v.price)}</span>
                        <span class="pk-size">${v.packSize}-pack</span>
                    </button>`;
        }).join("");

        return `
        <div class="card p-card" data-pid="${p._id}">
            <div class="p-thumb" style="background:${gradientFor(i)}">
                ${emojiFor(p.name)}
                <span class="p-protein">${p.proteinPerBarGrams}g protein</span>
            </div>
            <div class="p-body">
                <div class="p-name">${esc(p.name)}</div>
                <div class="p-desc">${esc(p.description)}</div>
                <div class="pack-row">${packs}</div>
                <div><span class="stock-badge ${lvl}">${stockLabel(variant.stock || 0)}</span></div>
                <div class="qty-add">
                    <div class="stepper">
                        <button data-step="-1" data-pid="${p._id}" type="button">−</button>
                        <span>${sel.qty}</span>
                        <button data-step="1" data-pid="${p._id}" type="button">+</button>
                    </div>
                    <button class="btn primary sm" data-add="${p._id}" type="button" ${soldOut ? "disabled" : ""}>
                        ${soldOut ? "Sold out" : "Add"}
                    </button>
                </div>
            </div>
        </div>`;
    }).join("");
}

function onGridClick(e) {
    const packBtn = e.target.closest(".pack");
    if (packBtn) {
        const pid = packBtn.dataset.pid;
        state.selected[pid].packSize = Number(packBtn.dataset.pack);
        state.selected[pid].qty = 1;
        renderProducts();
        return;
    }
    const stepBtn = e.target.closest("[data-step]");
    if (stepBtn) {
        const pid = stepBtn.dataset.pid;
        const sel = state.selected[pid];
        sel.qty = Math.max(1, sel.qty + Number(stepBtn.dataset.step));
        renderProducts();
        return;
    }
    const addBtn = e.target.closest("[data-add]");
    if (addBtn) addToCart(addBtn.dataset.add);
}

async function addToCart(productId) {
    if (!isLoggedIn()) { toast("Please login to add items", "warn"); return openLogin(); }
    const sel = state.selected[productId];
    if (!sel || sel.packSize == null) return;
    try {
        await api("/cart/add", {
            method: "POST",
            auth: true,
            body: { productId, packSize: sel.packSize, quantity: sel.qty }
        });
        toast("Added to cart", "success");
        await refreshCart();
    } catch (e) { toast(e.message, "error"); }
}

/* ---------------- Cart ---------------- */
async function refreshCart() {
    if (!isLoggedIn()) return;
    try {
        const data = await api("/cart/total", { auth: true });
        state.cart = data;
        renderCartBadge(data.totalItems || 0);
        if ($("#cartSheet").classList.contains("open")) renderCart();
    } catch (_) { /* ignore */ }
}

function renderCartBadge(count) {
    const badge = $("#cartBadge");
    badge.textContent = count;
    badge.hidden = !count;
}

function openCart() {
    if (!isLoggedIn()) { toast("Please login first", "warn"); return openLogin(); }
    $("#overlay").hidden = false;
    $("#cartSheet").classList.add("open");
    $("#cartSheet").setAttribute("aria-hidden", "false");
    renderCart();
    refreshCart();
}
function closeCart() {
    $("#cartSheet").classList.remove("open");
    $("#cartSheet").setAttribute("aria-hidden", "true");
    $("#overlay").hidden = true;
}

function renderCart() {
    const wrap = $("#cartItems");
    const foot = $("#cartFoot");
    const cart = state.cart && state.cart.cart;
    const items = cart && cart.items ? cart.items : [];

    if (!items.length) {
        wrap.innerHTML = `<div class="empty">Your cart is empty.</div>`;
        foot.hidden = true;
        return;
    }

    const issues = (state.cart.issues || []);
    const issueFor = (id) => issues.find((x) => String(x.itemId) === String(id));

    let warnHtml = "";
    if (issues.length) {
        warnHtml = `<div class="cart-warn">⚠️ Some items changed: ${issues.map((i) => esc(i.message)).join(" ")}</div>`;
    }

    wrap.innerHTML = warnHtml + items.map((item, idx) => {
        const p = item.product || {};
        const variant = (p.variants || []).find((v) => Number(v.packSize) === Number(item.packSize)) || {};
        const issue = issueFor(item._id);
        return `
        <div class="cart-item">
            <div class="ci-thumb" style="background:${gradientFor(idx)}">${emojiFor(p.name)}</div>
            <div class="ci-main">
                <div class="ci-name">${esc(p.name || "Item")}</div>
                <div class="ci-sub">${item.packSize}-pack · ${rupee(variant.price)} ${issue ? `· <span style="color:var(--out)">${esc(issue.message)}</span>` : ""}</div>
                <button class="ci-remove" data-remove="${item._id}" type="button">Remove</button>
            </div>
            <div class="stepper">
                <button data-dec="${item._id}" type="button">−</button>
                <span>${item.quantity}</span>
                <button data-inc="${item._id}" type="button">+</button>
            </div>
        </div>`;
    }).join("");

    $("#cartSubtotal").textContent = rupee(state.cart.subtotal || 0);
    foot.hidden = false;
}

async function cartAction(path, itemId) {
    try {
        await api(path, { method: "POST", auth: true, body: { itemId } });
        await refreshCart();
    } catch (e) { toast(e.message, "error"); }
}

function onCartClick(e) {
    const inc = e.target.closest("[data-inc]");
    const dec = e.target.closest("[data-dec]");
    const rem = e.target.closest("[data-remove]");
    if (inc) return cartAction("/cart/increase", inc.dataset.inc);
    if (dec) return cartAction("/cart/decrease", dec.dataset.dec);
    if (rem) return cartAction("/cart/remove", rem.dataset.remove);
}

async function checkout() {
    const btn = $("#checkoutBtn");
    btn.disabled = true;
    btn.textContent = "Placing order…";
    try {
        // Idempotency key: protects against double-clicks / retries placing two orders.
        const idempotencyKey = (crypto.randomUUID && crypto.randomUUID()) ||
            String(Date.now()) + Math.random().toString(16).slice(2);
        const data = await api("/orders/checkout", {
            method: "POST",
            auth: true,
            body: { idempotencyKey }
        });
        toast(data.idempotent ? "Order already placed" : "Order placed! 🎉", "success");
        closeCart();
        await refreshCart();
        await loadProducts();   // stock changed
        switchView("orders");
        loadOrders();
    } catch (e) {
        // 409 = stock ran out between adding and checkout (the guard working).
        toast(e.message, e.status === 409 ? "warn" : "error");
        await refreshCart();
        await loadProducts();
    } finally {
        btn.disabled = false;
        btn.textContent = "Checkout";
    }
}

/* ---------------- Orders ---------------- */
async function loadOrders() {
    const wrap = $("#ordersList");
    if (!isLoggedIn()) { wrap.innerHTML = `<div class="empty">Login to see your orders.</div>`; return; }
    try {
        const data = await api("/orders", { auth: true });
        const orders = data.orders || [];
        if (!orders.length) { wrap.innerHTML = `<div class="empty">No orders yet.</div>`; return; }
        wrap.innerHTML = orders.map((o) => `
            <div class="card order-card">
                <div class="order-head">
                    <div>
                        <strong>#${o._id.slice(-6).toUpperCase()}</strong>
                        <div class="muted small">${new Date(o.createdAt).toLocaleString("en-IN")}</div>
                    </div>
                    <span class="order-status">${esc(o.status)}</span>
                </div>
                <div class="order-lines">
                    ${o.items.map((it) => `
                        <div class="order-line">
                            <span>${esc(it.name)} · ${it.packSize}-pack × ${it.quantity}</span>
                            <span>${rupee(it.price * it.quantity)}</span>
                        </div>`).join("")}
                    <div class="order-total"><span>Total</span><span>${rupee(o.subtotal)}</span></div>
                </div>
            </div>`).join("");
    } catch (e) {
        wrap.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
}

/* ---------------- Concurrency demo ---------------- */
function fillDemoSelectors() {
    const prodSel = $("#demoProduct");
    if (!prodSel) return;
    prodSel.innerHTML = state.products.map((p) => `<option value="${p._id}">${esc(p.name)}</option>`).join("");
    updateDemoPacks();
}
function updateDemoPacks() {
    const pid = $("#demoProduct").value;
    const p = state.products.find((x) => x._id === pid);
    const packSel = $("#demoPack");
    if (!p) { packSel.innerHTML = ""; return; }
    packSel.innerHTML = p.variants.map((v) =>
        `<option value="${v.packSize}">${v.packSize}-pack · stock ${v.stock}</option>`).join("");
}

async function runStress() {
    const pid = $("#demoProduct").value;
    const packSize = Number($("#demoPack").value);
    const attempts = Number($("#demoAttempts").value) || 20;
    const qtyEach = Number($("#demoQty").value) || 1;
    const out = $("#demoResult");
    out.innerHTML = `<p class="muted small">Firing ${attempts} parallel orders…</p>`;
    try {
        const r = await api(`/products/${pid}/stress`, {
            method: "POST",
            body: { packSize, attempts, qtyEach }
        });
        const ok = !r.oversold;
        out.innerHTML = `
            <div class="result ${ok ? "ok" : "bad"}">
                <h3>${ok ? "✅ No oversell — atomic guard held" : "❌ Oversold!"}</h3>
                <div class="stat-row">
                    <div class="stat"><b>${r.startStock}</b><span>start stock</span></div>
                    <div class="stat"><b>${r.succeeded}</b><span>succeeded</span></div>
                    <div class="stat"><b>${r.failed}</b><span>rejected</span></div>
                    <div class="stat"><b>${r.finalStock}</b><span>final stock</span></div>
                </div>
                <p class="muted small" style="margin:10px 0 0">${esc(r.message)}</p>
            </div>`;
        await loadProducts();
        updateDemoPacks();
    } catch (e) {
        out.innerHTML = `<div class="result bad"><h3>Error</h3><p class="small">${esc(e.message)}</p></div>`;
    }
}

async function resetStock() {
    try {
        await api("/products/seed?reset=true", { method: "POST" });
        toast("Stock reset", "success");
        await loadProducts();
        fillDemoSelectors();
        $("#demoResult").innerHTML = "";
    } catch (e) { toast(e.message, "error"); }
}

/* ---------------- Views / tabs ---------------- */
let currentView = "shop";
function switchView(view) {
    currentView = view;
    $$(".tab").forEach((t) => t.classList.toggle("is-active", t.dataset.view === view));
    $$(".view").forEach((v) => v.classList.toggle("is-active", v.id === `view-${view}`));
    if (view === "orders") loadOrders();
}

/* ---------------- Wire up ---------------- */
function init() {
    renderAccount();

    $("#accountBtn").addEventListener("click", () => (isLoggedIn() ? logout() : openLogin()));
    $("#cartBtn").addEventListener("click", openCart);
    $("#cartClose").addEventListener("click", closeCart);
    $("#overlay").addEventListener("click", closeCart);

    $("#loginClose").addEventListener("click", closeLogin);
    $("#sendOtpBtn").addEventListener("click", sendOtp);
    $("#verifyOtpBtn").addEventListener("click", verifyOtp);
    $("#backToPhone").addEventListener("click", () => { $("#loginStep1").hidden = false; $("#loginStep2").hidden = true; });

    $("#productGrid").addEventListener("click", onGridClick);
    $("#cartItems").addEventListener("click", onCartClick);
    $("#checkoutBtn").addEventListener("click", checkout);

    $("#tabs").addEventListener("click", (e) => {
        const tab = e.target.closest(".tab");
        if (tab) switchView(tab.dataset.view);
    });

    $("#demoProduct").addEventListener("change", updateDemoPacks);
    $("#demoRun").addEventListener("click", runStress);
    $("#demoReset").addEventListener("click", resetStock);

    loadProducts();
    refreshCart();
}

document.addEventListener("DOMContentLoaded", init);
