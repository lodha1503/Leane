<div align="center">

# LEANÉ

**Clean. Complete. Confident.**

The online store for Leané protein bars: a React shop and admin, on a Node and MongoDB API<br>
that takes UPI, card and cash on delivery orders without ever selling the same bar twice.

### [Visit the shop](https://leane-shop.onrender.com)

![React 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![Express 5](https://img.shields.io/badge/Express-5-161717?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose_9-1d4d38?logo=mongodb&logoColor=white)
![Razorpay](https://img.shields.io/badge/Payments-Razorpay-0c2451?logo=razorpay&logoColor=white)

[Features](#features) · [Quick start](#quick-start) · [How it works](#how-it-works) · [API](#api) · [Going live](#going-live)

<a href="https://leane-shop.onrender.com"><img src="docs/images/home.webp" alt="Leané home page with the Chocolate Brownie bar in the flavour carousel" width="100%"></a>

</div>

## Features

**For customers**

- Flavour carousel, search, sorting, and packs of 1, 6 or 12
- Login with a code sent by SMS, no password
- One Razorpay window for **UPI, card, netbanking, wallet or pay later**, or **cash on delivery** (₹20 extra)
- Coupon codes, free delivery from ₹500, and 5% off for paying online
- Bars are held for 15 minutes while you pay; you can retry if a payment fails
- Best sellers, worked out from the bars sold in the last 90 days
- Order tracking with dated updates and a courier link, also without logging in
- Pages update by themselves: stock, prices, cart, orders and tracking
- A receipt for every order, to print or save as PDF
- Cancel an order and get the money back

**For the store owner**

- A dashboard with sales and what needs doing today
- New orders and payments appear at once, with a message
- Search orders, ship them, post tracking updates, print packing slips and download a spreadsheet
- Add products, change prices and adjust stock while customers are buying
- Coupons, a customer list, and blocking a customer from ordering
- Change delivery charges, discounts, cash on delivery and the shop message without touching code

**Under the hood**

- No overselling, even when many people buy the last bar at the same moment
- Payments are checked with Razorpay on the server, never trusted from the browser
- Interrupted checkouts, payments and refunds are finished automatically

## Flavours

<img src="docs/images/flavours.webp" alt="Six Leané bars: Chocolate Brownie, Cookies and Cream, Peanut Butter Blast, Berry Blast, Coffee Mocha and Vanilla Almond" width="100%">

<sub>Chocolate Brownie and Cookies & Cream are the real packs. The other four are design mock-ups. Source files: <a href="design/packs">design/packs</a>.</sub>

## Screenshots

| Product | Checkout |
|---|---|
| <img src="docs/images/product.webp" alt="Berry Blast product page with pack sizes"> | <img src="docs/images/checkout.webp" alt="Checkout with delivery address and order summary"> |
| **Order** | **Tracking** |
| <img src="docs/images/order.webp" alt="A paid order with its delivery progress"> | <img src="docs/images/tracking.webp" alt="Tracking page with progress, dated updates and courier details"> |

**Admin dashboard**

<img src="docs/images/dashboard.webp" alt="Admin dashboard with sales figures and orders that need attention" width="100%">

<details>
<summary><b>On a phone</b></summary>
<br>
<img src="docs/images/mobile.webp" alt="Home page, Berry Blast slide and a confirmed order on a phone" width="100%">
</details>

## Quick start

You need [Node.js](https://nodejs.org) 20.19+ or 22.12+, and [MongoDB](https://www.mongodb.com/docs/manual/installation/) running on your computer.

**1. Start the API**

```bash
git clone https://github.com/lodha1503/Leane.git
cd Leane/backend
npm install
cp .env.example .env
npm run dev
```

It runs on http://localhost:5050 and adds six demo products to an empty database.

**2. Start the shop**, in a second terminal from the `Leane` folder

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**. Log in with any 10-digit number: in development the code is shown on
the screen until you add Twilio keys. Cash on delivery works right away.

**3. Open the admin** (optional). Log in to the shop once, then run this in `backend/` and refresh:

```bash
npm run make-admin -- 9876543210
```

**4. Turn on UPI and cards** (optional). Add your Razorpay **test** keys to `backend/.env` and restart the API.
See [Payments and orders](backend/docs/PAYMENTS_AND_ORDERS.md#setup).

## How it works

```mermaid
flowchart LR
    C([Customer]) --> F[React shop and admin]
    F -->|/api| B[Express API]
    B --> M[(MongoDB)]
    B -.->|login codes, optional| R[(Redis)]
    B -->|SMS| T[Twilio]
    B <-->|payments, refunds, webhooks| P[Razorpay]
    B -.->|live updates, Socket.IO| F
    W[Sweeper, every minute] --> B
```

**Life of an order**

```mermaid
stateDiagram-v2
    [*] --> PLACED: checkout holds the stock
    PLACED --> PAID: UPI or card paid
    PLACED --> SHIPPED: cash on delivery
    PLACED --> CANCELLED: cancelled, or not paid in 15 minutes
    PAID --> SHIPPED
    PAID --> CANCELLED: refunded in full
    SHIPPED --> DELIVERED
    SHIPPED --> RETURNED: cash order refused
```

**Why it doesn't oversell**

| Problem | Solution |
|---|---|
| Two people buy the last bar | Taking stock and recording which order holds it is one atomic database write |
| "Place order" is pressed twice | Each checkout has a unique key, and a cart can become only one order |
| The server stops mid-checkout | The order is saved before stock is taken; the sweeper finishes or undoes it |
| The browser closes during payment | Razorpay's webhook confirms the order, and the sweeper double-checks |
| Money arrives for a cancelled order | It is refunded automatically |

More detail: [Payments and orders](backend/docs/PAYMENTS_AND_ORDERS.md)

## Project structure

```
Leane/
├── backend/            API
│   ├── src/
│   │   ├── routes/         URLs
│   │   ├── controllers/    Request handling
│   │   ├── services/       Stock, orders, payments, coupons, tracking, SMS, sweeper
│   │   └── models/         Product, Cart, Order, User, Coupon, Settings
│   ├── test/           Automated tests
│   └── docs/           Payments and order guide
├── frontend/           Shop and admin
│   ├── src/pages/          One file per page
│   ├── src/components/     Carousel, pack pictures, payment options
│   └── public/products/    Web versions of the pack pictures
└── design/packs/       Original photos, full-quality pictures, scripts
```

## API

All paths start with `/api`. Send the login token as `Authorization: Bearer <token>`.

| Area | Endpoints | Who |
|---|---|---|
| Login | `POST /auth/send-otp`, `POST /auth/verify-otp` | Everyone |
| Profile | `GET /auth/profile` | Customer |
| Products | `GET /products`, `GET /products/:id` | Everyone |
| Cart | `GET /cart/get`, `GET /cart/total`, `POST /cart/add`, `/increase`, `/decrease`, `/remove` | Customer |
| Orders | `POST /orders/checkout`, `GET /orders`, `GET /orders/:id`, `POST /orders/:id/cancel`, `GET /orders/:id/tracking` | Customer |
| Tracking | `POST /track` with the order number and mobile number | Everyone |
| Shop message | `GET /shop` | Everyone |
| Live updates | Socket.IO at `/live`: says what changed, never the data | Everyone, for what they may see |
| Payments | `POST /payments/create`, `POST /payments/verify` | Customer |
| Webhook | `POST /payments/webhook` | Razorpay, signed |
| Admin | `/admin/orders`, `/admin/products`, `/admin/customers`, `/admin/coupons`, `/admin/settings` and more | Admin |

Request bodies and the payment flow: [Payments and orders](backend/docs/PAYMENTS_AND_ORDERS.md)

## Settings

The API reads `backend/.env`. For local development the example file works as it is.

| Setting | What it does | Needed |
|---|---|---|
| `MONGO_URI` | Database address | Production |
| `JWT_SECRET` | Signs logins; use a long random value | Production |
| `NODE_ENV` | Set to `production` when live | Production |
| `CORS_ORIGINS` | Address of the shop, comma separated | Production |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SID` | Send login codes by SMS | Production |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | UPI, cards and refunds | For online payment |
| `REDIS_URL` | Shares login codes and limits between servers | Recommended when live |
| `TRUST_PROXY` | Number of proxies in front of the API. Not needed on Render | Behind a proxy |
| `RENDER_EXTERNAL_URL` | Set by Render itself. The API visits this address every 10 minutes, so a free service does not go to sleep | Never by hand |
| `PORT`, `PAYMENT_WINDOW_MINUTES`, `COD_FEE` | Default to 5050, 15 and 20 | Optional |
| `DELIVERY_FEE`, `FREE_DELIVERY_FROM`, `PREPAID_DISCOUNT_PERCENT` | Default to ₹50, ₹500 and 5 | Optional |

Delivery charges, discounts and similar amounts can also be changed in **Admin > Settings**, which wins over this file.

The frontend has one: `VITE_API_URL`, the address of the live API. Leave it empty for local development.

## Tests

With MongoDB running:

```bash
cd backend
npm test
```

The 54 tests cover the cart, checkout, payments, refunds, coupons, tracking, best sellers, live updates, admin and many customers buying at once. They use
their own databases (`leane_test`, `leane_test_admin` and `leane_test_live`) and a stand-in for Razorpay, so no real money or keys are involved.

## Going live

- [ ] Make a test payment with real Razorpay test keys, including the webhook
- [ ] Add the Twilio keys and check that a login code arrives. A Twilio trial account only texts numbers you have verified
- [ ] Set the production settings above, and build the shop with `VITE_API_URL` ([deploy steps](frontend/README.md#deploy))
- [ ] Add ingredients and allergens for Peanut Butter Blast, Berry Blast, Coffee Mocha and Vanilla Almond
- [ ] Replace the four mock-up pictures with photos of the real packs
- [ ] Check the delivery charge and discounts in Admin > Settings
- [ ] Decide on GST: it is not worked out today, and the receipt is not a tax invoice

## More documentation

- [Payments, orders and admin](backend/docs/PAYMENTS_AND_ORDERS.md)
- [Frontend: pages, theme and deployment](frontend/README.md)
- [Pack pictures: adding and replacing](design/packs/README.md)

More work: [Shreyansh Lodha's portfolio](https://shreyansh-lodha-portfolio.onrender.com)
