# Backend Changes — Concurrency Fixes + Checkout

This document records every backend modification made to fix the cart/stock
concurrency (atomicity) problems and to add order checkout. It also adds dev
resilience (in-memory OTP fallback, config defaults) and a UI served by Express.

- **Date:** 2026-06-15
- **Scope:** cart atomicity, order/checkout, product seed + concurrency demo, auth/redis resilience, config, server wiring
- **DB:** MongoDB via Mongoose
- **Run:** `npm install` → `npm start` → http://localhost:5050

---

## 1. Summary of the concurrency model

The root cause across the cart code was the **read → modify → save** pattern. Two
parallel requests both read the same document, both modify their in-memory copy,
and the second `save()` overwrites the first (a *lost update*). For stock, the
same gap let many buyers all read `stock = N` and all pass the check (*oversell*).

**The fix everywhere:** never read-then-write. Let MongoDB do the check **and** the
mutation in **one atomic update**. MongoDB serializes writes per document and
re-evaluates the query predicate at write time, so concurrent requests can't both
slip past a guard.

- Cart mutations → atomic `$inc` / `$push` / `$pull`.
- Stock decrement at checkout → atomic conditional update `{ stock: { $gte: qty } }` + `$inc: -qty`.
- Multi-item orders → **saga** (decrement each item atomically; roll back all on any failure).
- Duplicate orders → **idempotency key** with a unique index.

---

## 2. Files changed / added

### New files
| File | Purpose |
|------|---------|
| `src/config/index.js` | Central config with safe dev defaults (PORT, JWT_SECRET, MONGO_URI, OTP TTL). |
| `src/utils/otpStore.js` | OTP storage abstraction: Redis when available, in-memory Map fallback. |
| `src/models/Order.js` | Order schema + unique `(user, idempotencyKey)` index. |
| `src/controllers/orderController.js` | `placeOrder` (atomic checkout + rollback + idempotency), `getOrders`. |
| `src/routes/orderRoutes.js` | `POST /api/orders/checkout`, `GET /api/orders`. |
| `public/index.html`, `public/styles.css`, `public/app.js` | Storefront UI (served statically). |

### Modified files
| File | Change |
|------|--------|
| `src/controllers/cartController.js` | All mutations rewritten to atomic ops. |
| `src/controllers/productController.js` | Added `createProduct`, `seedProducts`, `seedHandler`, `stressTest`. |
| `src/routes/productRoutes.js` | Added create / seed / stress routes. |
| `src/controllers/authController.js` | Uses `otpStore` + config secret; returns `devOtp` in non-prod. |
| `src/middlewares/authMiddleware.js` | Uses `JWT_SECRET` from config (dev fallback). |
| `config/redis.js` | No longer crashes when Redis is down; exposes `{ client, isReady }`. |
| `server.js` | Order routes, static UI + SPA fallback, auto-seed in dev, config-driven port/URI. |
| `package.json` | `main: server.js`, added `start` / `dev` scripts. |

---

## 3. Cart controller — `src/controllers/cartController.js`

All mutations are now a single atomic MongoDB update instead of `findOne` + mutate + `save()`.

### `addToCart`
- Validates product / pack size / quantity (friendly stock hint — the binding stock
  check is at checkout, since the cart is a wishlist).
- **(a)** Atomically increments an existing line:
  ```js
  Cart.findOneAndUpdate(
    { user, items: { $elemMatch: { product: productId, packSize: size } } },
    { $inc: { "items.$.quantity": qty } },
    { new: true }
  )
  ```
- **(b)** If no line matched, atomically pushes a new one with `upsert: true`
  (creates the cart if missing). Catches duplicate-key (`11000`) from two
  simultaneous first-time adds and retries the push as a plain update.
- **Fixes:** lost update on double-click (#2), duplicate-cart 500 on first add (#3).

### `increaseQuantity`
- Reads the variant's **real** stock, then atomic conditional increment:
  ```js
  Cart.findOneAndUpdate(
    { user, items: { $elemMatch: { _id: itemId, quantity: { $lt: available } } } },
    { $inc: { "items.$.quantity": 1 } },
    { new: true }
  )
  ```
- Rejected when at the stock limit. The `quantity < available` predicate is
  re-checked at write time, so two parallel increases can't both pass the cap.
- **Fixes:** hardcoded `60` limit (#4), racy increase (#13, #14).

### `decreaseQuantity`
- Atomic decrement while `quantity > 1`; if it was `1` (no match), atomically
  `$pull` the line. No more reversed `+1` check.
- **Fixes:** reversed check (#5), racy decrease (#13).

### `removeItem`
- Atomic `$pull` of the line by `_id`.
- **Fixes:** racy remove (#13).

### `getCart` / `cartTotal`
- `cartTotal` now also returns an `issues[]` array flagging items that are
  unavailable or whose quantity exceeds current stock, so the UI can warn before
  checkout.
- **Addresses:** stale cart (#7, #12 — surfaced to UI; hard guard is at checkout).

---

## 4. Order model — `src/models/Order.js`

```js
{
  user, items: [{ product, name, packSize, price, quantity }],
  subtotal, status: "PLACED" | "PAID" | "CANCELLED",
  idempotencyKey
}
```
- Item fields snapshot name/price at order time.
- Unique compound index `{ user: 1, idempotencyKey: 1 }` with `sparse: true` so
  orders without a key don't collide; a repeated key can't create a second order.

---

## 5. Checkout — `src/controllers/orderController.js`

### `placeOrder` (POST `/api/orders/checkout`)
1. **Idempotency fast-path:** if an order already exists for `(user, idempotencyKey)`,
   return it with `idempotent: true` (no charge / no decrement).
2. Load the cart (populated). Reject if empty.
3. For each item:
   - Re-validate product is present + `isActive` and the variant still exists
     (handles product deleted/deactivated since it was added — #17).
   - **Atomic conditional decrement (anti-oversell core):**
     ```js
     Product.findOneAndUpdate(
       { _id, variants: { $elemMatch: { packSize, stock: { $gte: item.quantity } } } },
       { $inc: { "variants.$.stock": -item.quantity } },
       { new: true }
     )
     ```
     `null` means not enough stock → throw → triggers rollback.
   - Record the decrement for possible rollback.
4. Create the order (unique key blocks a duplicate at the DB layer).
5. Clear the cart in the same flow so it can't be re-checked-out (#18).
6. **On any failure:** roll back every decrement already made with `$inc: +qty`
   (compensating action — #9), so a multi-item order never half-succeeds (#8).
   If the failure was a duplicate key race, return the existing order as idempotent.

**Status codes:** `201` placed, `200` idempotent replay, `400` empty cart,
`409` stock/availability conflict, `500` unexpected.

**Fixes:** oversell race (#1), stock never decremented (#6), multi-item atomicity (#8),
payment/failure rollback (#9), double checkout (#10), stale cart at checkout (#7, #12),
product removed mid-checkout (#17), cart-clear coupled to order (#18).

> **Transactions note:** This uses a saga (atomic per-item decrement + compensating
> rollback) which works on **standalone** MongoDB. On a replica set you can wrap the
> loop in `session.startTransaction()` for a single ACID unit; the per-item atomic
> decrement (the actual anti-oversell guard) is unchanged either way. The code marks
> exactly where a transaction would go.

### `getOrders` (GET `/api/orders`)
Returns the user's orders, newest first.

---

## 6. Product controller — `src/controllers/productController.js`

- `getAllProducts`, `getProductById` — unchanged behavior (sorted on list).
- `createProduct` — create a product (**dev only**; `403` in prod).
- `seedProducts(force)` — inserts 6 demo protein bars if the collection is empty;
  `force` wipes and reseeds (used to reset stock between demos). Called once on
  server start in dev.
- `seedHandler` (POST `/api/products/seed?reset=true`) — dev-only seed/reset.
- `stressTest` (POST `/api/products/:id/stress`) — **dev-only concurrency demo.**
  Fires `attempts` parallel atomic decrements at one variant via `Promise.all` and
  reports `{ startStock, succeeded, failed, finalStock, oversold }`. Proves no
  oversell: with stock 8 and 25 attempts → 8 succeed, 17 fail, final 0, oversold false.

All write/demo endpoints are guarded by `isProd` and return `403` in production.

---

## 7. Auth + Redis resilience

### `config/redis.js`
- Only constructs a client when `REDIS_URL` is set; never throws on connect failure.
- Exports `{ client, isReady }`; `isReady` tracks the connection state via events.

### `src/utils/otpStore.js`
- `set/get/del(key, …)` use Redis when `isReady`, otherwise an in-process `Map`
  with TTL. Lets the app run with **no Redis** in dev.

### `src/controllers/authController.js`
- Uses `otpStore` instead of importing the Redis client directly.
- Signs JWT with `JWT_SECRET` from config.
- `sendOTP` returns `devOtp` in the response **only when not production**, so the UI
  can auto-fill the OTP for local testing.
- Fixed an accidental global (`sendOTP` is now declared with `const`).

### `src/middlewares/authMiddleware.js`
- Verifies tokens with `JWT_SECRET` from config (dev fallback keeps login working
  without an `.env`).

---

## 8. Config — `src/config/index.js`

Safe dev defaults so the app boots without a fully populated `.env`:

| Key | Default |
|-----|---------|
| `NODE_ENV` | `development` |
| `PORT` | `5050` (5000 is taken by macOS AirPlay Receiver) |
| `JWT_SECRET` | `dev_secret_change_me` |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/leane` |
| `OTP_TTL_SECONDS` | `300` |

`isProd` is derived from `NODE_ENV`. **Set real values via `.env` in production**,
especially `JWT_SECRET` and `MONGO_URI`, and run with `NODE_ENV=production` to
disable dev-only endpoints and the `devOtp` response.

---

## 9. Server wiring — `server.js`

- Registers `/api/orders` routes.
- Serves the static UI from `public/` and adds a non-API GET SPA fallback to
  `index.html`.
- Auto-seeds demo products on start in dev.
- Uses `PORT` / `MONGO_URI` from config.
- Removed the stray `/signup` test route.

---

## 10. API surface (new / changed)

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| POST | `/api/orders/checkout` | yes | Atomic checkout; body `{ idempotencyKey }`. |
| GET | `/api/orders` | yes | User's orders. |
| POST | `/api/products` | dev | Create product. |
| POST | `/api/products/seed` | dev | Seed; `?reset=true` to reset stock. |
| POST | `/api/products/:id/stress` | dev | Concurrency demo. |
| POST | `/api/auth/send-otp` | no | Returns `devOtp` in non-prod. |

Existing cart endpoints (`/api/cart/add|get|increase|decrease|remove|total`) keep
their paths/auth; their internals are now atomic.

---

## 11. Edge-case → fix map

| # | Edge case | Where fixed | Parallelism |
|---|-----------|-------------|-------------|
| 1 | Oversell race | `orderController.placeOrder` atomic decrement | ✅ |
| 2 | Lost update on add | `cartController.addToCart` atomic `$inc` | ✅ |
| 3 | Duplicate-cart 500 | `addToCart` upsert + dup-key retry | ✅ |
| 4 | Hardcoded `60` | `increaseQuantity` uses real stock | — |
| 5 | Reversed `+1` check | `decreaseQuantity` rewritten | — |
| 6 | Stock never decremented | checkout decrements | — |
| 7 | Stale cart total | `cartTotal` issues[] + checkout re-validate | partly ✅ |
| 8 | Multi-item half-success | saga rollback | ✅ |
| 9 | Payment/failure leak | compensating `$inc` rollback | ✅ |
| 10 | Double checkout | idempotency key + unique index | ✅ |
| 11 | Admin `$set` vs `$inc` | use relative `$inc` for stock changes | ✅ |
| 12 | TOCTOU | checkout re-validates atomically | ✅ |
| 13 | Other cart endpoints racy | all converted to atomic ops | ✅ |
| 14 | Parallel increase > stock | atomic conditional `$inc` | ✅ |
| 15 | Stale replica read | read/write inventory on primary at checkout | ✅ |
| 16 | Transaction write-conflict | saga avoids; add retry if using sessions | ✅ |
| 17 | Product removed mid-checkout | re-validate active/variant | ✅ |
| 18 | Cart not cleared atomically | cart cleared in checkout flow | ✅ |
| 19 | Hot-product contention | documented (bucketing/queue) — not implemented | ✅ |

> #11, #15, #16, #19 are partly conventions / deployment concerns: stock is always
> mutated via relative `$inc` (never absolute `$set`), inventory is read/written on
> the primary at checkout, the saga sidesteps transaction write-conflicts, and the
> hot-product mitigation (inventory bucketing / queueing) is documented but not built.

---

## 12. Verification (run live against the API)

```
parallel adds       → cart qty exactly 7        (atomic $inc, no lost update)
increase past stock → 8 ok, 9 rejected          (real stock, not 60)
double checkout     → 1 order, idempotent:true, stock −2 not −4 (rollback)
oversell stress     → 25 orders vs stock 8 → 8 ok, 17 rejected, final 0, oversold:false
```

---

## 13. Runtime error handling (how errors are sorted into responses)

Every controller wraps its body in `try/catch`. Failures are sorted into a
consistent HTTP status + a JSON shape `{ success: false, message }`. Success is
`{ success: true, ... }`.

### Status-code map

| Status | Meaning | Where it comes from |
|--------|---------|---------------------|
| `200` | OK / idempotent replay | reads; checkout returning an existing order (`idempotent: true`) |
| `201` | Created | new order placed, product created |
| `400` | Bad input | invalid quantity / pack size, bad phone, empty cart, wrong/expired OTP |
| `401` | Unauthorized | `authMiddleware`: token missing or invalid |
| `403` | Forbidden | dev-only endpoints (`createProduct`, `seed`, `stress`) when `isProd` |
| `404` | Not found | product / cart / item not found |
| `409` | Conflict | checkout stock/availability conflict (out of stock, variant gone) |
| `500` | Unexpected | anything that reaches the outer `catch` |

### Patterns used

- **Exposed vs internal messages (checkout).** `orderController` uses a `withCode(code, message)`
  helper that sets `expose: true`. Only exposed errors return their real message
  (e.g. *"Sorry, Choco Fudge Crunch (12-pack) just went out of stock."*); anything
  else returns a generic *"Checkout failed, please try again."* — so internal
  details never leak to the client.

- **Duplicate-key (`11000`) handling.**
  - `addToCart`: a first-time double-add can collide on the unique `user` index;
    caught and retried as a plain `$push` (the cart now exists).
  - `placeOrder`: two same-key checkouts that race past the fast-path collide on the
    unique `(user, idempotencyKey)` index; caught, the already-created order is
    fetched and returned as `idempotent: true`.

- **Compensating rollback on partial failure.** If checkout fails after some items
  were decremented, every decrement is restored with `$inc: +qty` before responding
  `409`, so stock is never silently lost.

- **Infra failures degrade, they don't 500.**
  - `config/redis.js` swallows connection errors (no crash / no unhandled rejection).
  - `otpStore` catches Redis errors per call and falls back to the in-memory store,
    so OTP send/verify keeps working if Redis flaps.

---

## 14. Troubleshooting log — errors hit while running, and how they were sorted

These are the concrete errors encountered bringing the server up and testing it
end-to-end, in order, with the fix applied for each.

| # | Symptom (observed) | Root cause | Fix |
|---|--------------------|-----------|-----|
| 1 | `Error: Cannot find module 'express'` (`MODULE_NOT_FOUND`) on boot | `node_modules` not installed | `npm install` (125 packages) |
| 2 | e2e test threw `SyntaxError: Unexpected end of JSON input` | A response had an empty body — symptom of #3 | Made the test parse text defensively, then traced to #3 |
| 3 | `GET /api/products` → `403 Forbidden`, `Server: AirTunes/950.7.1`, `Content-Length: 0` | **macOS AirPlay Receiver owns port 5000** and intercepted the requests (our server never received them) | Changed default `PORT` `5000 → 5050` in `src/config/index.js` |
| 4 | Would-be `mongoose.connect(undefined)` | No `.env`, so `process.env.MONGO_URI` was undefined | Added `MONGO_URI` default `mongodb://127.0.0.1:27017/leane` in config; MongoDB was reachable on `27017` |
| 5 | Redis closed on `6379` | No Redis running locally | By design: `config/redis.js` no-crash + `otpStore` in-memory fallback. Log confirms *"using in-memory OTP store"* |
| 6 | e2e `TypeError: Cannot read properties of undefined (reading 'length')` on `prods.data.product` | Downstream of #3 (empty 403 body → no `product` field) | Resolved once the port was fixed (#3) |
| 7 | Parallel same-key checkout returned `409` + `201`, `idempotent` undefined | The order qty equalled stock, so the **second checkout lost on the stock guard** (the `$gte` decrement returned null) rather than on the idempotency key — both outcomes are safe (still exactly **1 order**) | Verified the true idempotency path separately with ample stock: parallel double-checkout → `200 idempotent:true`, **1 order**, stock `−2` not `−4` |

### Notes / gotchas worth keeping

- **Port 5000 on macOS:** always returns AirPlay's empty `403` unless AirPlay Receiver
  is disabled (System Settings → General → AirDrop & Handoff). We sidestep it with
  port `5050`. Override anytime with `PORT=xxxx npm start`.
- **No `.env` is fine in dev** thanks to config defaults, but production **must** set
  `JWT_SECRET`, `MONGO_URI`, `REDIS_URL`, and `NODE_ENV=production` (which also
  disables the `devOtp` response and dev-only endpoints).
- **Standalone MongoDB has no transactions.** That's why checkout uses the saga
  approach. If you switch to a replica set and adopt `session.startTransaction()`,
  add a retry loop for `TransientTransactionError` / `WriteConflict` (#16).
- **A `409` at checkout is expected behaviour**, not a bug — it's the oversell guard
  rejecting an order whose stock ran out after the item was added to the cart.

---

> **Update 2026-12-24:** checkout and the order index (sections 4 and 5) were reworked, and payments
> and admin were added. See [PAYMENTS_AND_ORDERS.md](PAYMENTS_AND_ORDERS.md).
