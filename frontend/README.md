# Leane frontend

React (Vite) shop and admin for the API in `../backend`.

## Run

1. Start the API: `cd backend && npm run dev`
2. In another terminal: `cd frontend && npm install && npm run dev`, then open http://localhost:5173

In development Vite forwards `/api` to `http://localhost:5050`. To use another address, start it with
`API_PROXY=http://localhost:6000 npm run dev`.

## Pages

| Path | What |
|---|---|
| `/`, `/products/:id` | Shop: search, sort, pack sizes |
| `/login` | Login with a code sent to the phone (shown on screen in development) |
| `/cart`, `/checkout` | Cart with stock warnings; address; UPI, online or cash on delivery |
| `/orders`, `/orders/:id` | Orders: pay or retry, switch to cash on delivery, cancel, refund status |
| `/account` | Account, log out |
| `/admin`, `/admin/products` | Ship and deliver orders; products, prices and stock |

Become an admin: log in once, then run `npm run make-admin -- <phone>` in `backend/`.
Online payment needs the Razorpay keys in `backend/.env`; cash on delivery works without them.

## Deploy

1. Set `VITE_API_URL` to the API's address and run `npm run build`. Serve the `dist/` folder.
2. Send unknown paths to `index.html`, or refreshing a page such as `/orders` gives a 404.
3. Add the shop's address to `CORS_ORIGINS` in the backend.

## Look and product pictures

The base is white and black; each flavour brings its own colour. Base colours and fonts are at the top of
`src/styles.css`, flavour colours in `src/packs.js` and `src/components/Bar.jsx`.

- `src/packs.js`: picture, nutrition and allergens for each pack, matched by product name. Pictures
  are in `public/products/`. Chocolate Brownie and Cookies & Cream are the real packs; the other four
  are mock-ups made from them.
- New flavours get a wrapper drawn in the same design (`src/components/Bar.jsx`).
- A photo link added in the admin replaces either of these.

Movement is kept apart from the rest: `src/motion.css` and `src/components/motion.jsx`. It runs along the wrapper's
diagonal cut, and visitors whose device asks for less motion get the plain page.
