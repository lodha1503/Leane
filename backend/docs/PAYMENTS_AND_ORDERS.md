# Orders, payments and admin

Supersedes the checkout and order-index sections (4 and 5) of `BACKEND_CHANGES.md`.

## Setup

1. In the `backend` folder: `npm install`, then `cp .env.example .env`.
2. Put your Razorpay **test** keys in `.env` (Dashboard > Account & Settings > API Keys).
3. Dashboard > Webhooks: add `https://<your-api>/api/payments/webhook` with a secret of your
   choice, and put the same secret in `RAZORPAY_WEBHOOK_SECRET`. Events: `payment.authorized`,
   `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.
   Razorpay can't reach localhost; use a tunnel for local testing.
4. Make yourself admin (log in once first): `npm run make-admin -- <phone>`.
5. `npm test` needs MongoDB running. It uses its own database, `leane_test`.

## Payment methods

Send `paymentMethod` to `/api/orders/checkout` (default `ONLINE`):

| Value | Meaning |
|---|---|
| `UPI` | Google Pay, PhonePe and other UPI apps, through Razorpay. QR code on desktop. |
| `CARD`, `NETBANKING`, `WALLET`, `EMI`, `PAYLATER` | Just that method, through Razorpay. |
| `ONLINE` | Everything enabled in your Razorpay account (UPI, cards, netbanking, ...). |
| `COD` | Cash on delivery. Needs `shippingAddress`; confirmed at once, no payment call needed. |

`GET /api/payments/methods` lists the ones switched on in your Razorpay account (cached for 10 minutes);
the shop offers only those. Switch on EMI and others in the Razorpay dashboard.

## What the customer pays

| Part | Setting in `.env` | Default |
|---|---|---|
| Delivery, free from an order value (goods before any coupon) | `DELIVERY_FEE`, `FREE_DELIVERY_FROM` | ₹50, free from ₹500 |
| Percent off for paying online (goods after the coupon) | `PREPAID_DISCOUNT_PERCENT` | 5 |
| Extra for cash on delivery | `COD_FEE` | ₹20 |

Once settings are saved in the admin, they replace the values in `.env`. The admin can also switch cash
on delivery off or limit it to an order value.

Orders store each part and return `total`, what the customer pays; for COD the courier collects it.
Switching to COD drops the online discount and adds the COD fee. If the order is paid online after all,
it goes back to `onlineTotal`. `/api/cart/total` returns the same parts in `pricing`, before checkout.

**Coupons** are made in the admin: percent or flat, with an optional cap, smallest order, expiry, total
uses, uses per customer and first order only. Try one with `/api/cart/total?coupon=CODE` (`couponError`
says why it doesn't work) and use it by sending `couponCode` to `/api/orders/checkout`. Limits are checked
in the same write that takes a use, so parallel checkouts can't pass them. Cancelling an order gives the
use back. Discounts always leave at least ₹1 to pay.

The customer can change their mind while the order is unpaid: send `paymentMethod` to
`/api/payments/create`. With `COD` that confirms the order as cash on delivery.

## Online payment flow (UPI / ONLINE)

1. `POST /api/orders/checkout` `{ idempotencyKey, shippingAddress, paymentMethod }` reserves the stock and
   returns a `PLACED` order. It must be paid within `PAYMENT_WINDOW_MINUTES` (15).
2. `POST /api/payments/create` `{ orderId }` returns `keyId`, `razorpayOrderId`, `amount` (paise),
   `currency` and `config` (not for `ONLINE`). `shippingAddress` can also be sent here; without one, payment is refused.
3. The frontend opens Razorpay Checkout:

   ```js
   new Razorpay({
     key: keyId, order_id: razorpayOrderId, amount, currency, config,
     handler: (response) => post("/api/payments/verify", response)
   }).open();
   ```
4. `POST /api/payments/verify` with that response, unchanged:
   `200` paid, `202` not confirmed yet (poll the order), `409` order was no longer payable and the
   money is being refunded.

If the browser closes before step 4, the webhook marks the order paid. If that is missed too, the
sweeper asks Razorpay before it lets the order expire.

`shippingAddress`: `{ name, phone, line1, line2?, city, state, pincode }`

## Order status

`PLACED -> PAID -> SHIPPED -> DELIVERED`, or `CANCELLED` (by the user before shipping, or
automatically when an online order stays unpaid).
COD: `PLACED -> SHIPPED -> DELIVERED` (cash collected) or `RETURNED` (refused; send `restock: true`
if the goods are fine). Cancelling a paid order restocks it and refunds it in full.

## New endpoints

| Method | Path | Who |
|---|---|---|
| GET | `/api/orders/:id` | owner |
| POST | `/api/orders/:id/cancel` | owner |
| GET | `/api/orders/:id/tracking` | owner |
| POST | `/api/track` `{ number, phone }` | anyone who knows both |
| POST, DELETE | `/api/admin/orders/:id/updates[/:updateId]` `{ type, place?, note? }` | admin |
| GET | `/api/payments/methods` | anyone |
| POST | `/api/payments/create`, `/api/payments/verify` | owner |
| POST | `/api/payments/webhook` | Razorpay (signed) |
| GET, POST | `/api/admin/products` | admin |
| PATCH | `/api/admin/products/:id` | admin |
| PATCH | `/api/admin/products/:id/variants/:packSize` `{ price?, stockChange? }` | admin |
| GET, POST | `/api/admin/coupons` | admin |
| PATCH | `/api/admin/coupons/:id` `{ isActive }` | admin |
| GET | `/api/admin/orders?status=PAID&page=1`, also `view=TO_SHIP\|COD_DUE\|UNPAID\|REFUNDS\|REFUND_ISSUES`, `q`, `from`, `to` | admin |
| GET | `/api/admin/orders/export` (same filters, CSV) | admin |
| GET, PATCH | `/api/admin/orders/:id` `{ courier?, trackingNumber?, adminNote? }` | admin |
| PATCH | `/api/admin/orders/:id/status` `{ status, courier?, trackingNumber?, restock? }` | admin |
| POST | `/api/admin/orders/:id/cancel`, `/api/admin/orders/:id/refunds/retry` | admin |
| GET | `/api/admin/todo`, `/api/admin/sales?days=7\|30\|90` | admin |
| GET, PATCH | `/api/admin/settings` | admin |
| GET | `/api/admin/customers?q=&sort=spent&role=admin&page=1` | admin |
| GET, PATCH | `/api/admin/customers/:id` `{ role?, isBlocked? }` | admin |

## How it stays correct

- **Stock:** taking stock and recording which order holds it is one atomic write on the product, so
  it can be released exactly once however often that is retried (`services/stock.js`).
- **One cart, one order:** a checkout must claim the exact cart lines it read; only one can.
- **Crashes:** the order is written before any stock is taken. Every minute the sweeper
  (`services/sweeper.js`) finishes anything left half-done.
- **Money:** every payment is re-read from Razorpay and checked for amount and order. Money that
  arrives for a cancelled or already paid order is refunded.
