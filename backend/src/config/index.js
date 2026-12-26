// Central config with safe dev defaults so the app runs without a fully populated .env.
const NODE_ENV = process.env.NODE_ENV || "development";
const isProd = NODE_ENV === "production";

if (isProd) {
    const missing = ["JWT_SECRET", "MONGO_URI"].filter((k) => !process.env[k]);
    if (missing.length) throw new Error(`Missing required env vars in production: ${missing.join(", ")}`);
}

// A typo in a price must stop the server, not end up in someone's total.
const amount = (name, fallback, max = Infinity) => {
    const value = Number(process.env[name] || fallback);
    if (!(value >= 0 && value <= max)) throw new Error(`${name} must be a number from 0${max < Infinity ? ` to ${max}` : ""}`);
    return value;
};

module.exports = {
    NODE_ENV,
    isProd,
    // 5000 is taken by macOS AirPlay Receiver; default to 5050.
    PORT: process.env.PORT || 5050,
    // Fallback secret keeps local/dev login working even if JWT_SECRET is missing.
    JWT_SECRET: process.env.JWT_SECRET || "dev_secret_change_me",
    // Default to a local MongoDB if MONGO_URI isn't set.
    MONGO_URI: process.env.MONGO_URI || "mongodb://127.0.0.1:27017/leane",
    // Comma-separated frontend origins. Unset: any origin in dev, none in production.
    CORS_ORIGINS: (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
    // Number of reverse proxies in front of the app (needed for correct client IPs).
    TRUST_PROXY: Number(process.env.TRUST_PROXY) || 0,

    // A header in which the host puts the visitor's address, used instead of TRUST_PROXY.
    // Render's number of proxies varies, but all its traffic passes Cloudflare, which sets this one.
    CLIENT_IP_HEADER: process.env.CLIENT_IP_HEADER || (process.env.RENDER ? "cf-connecting-ip" : ""),

    OTP_TTL_SECONDS: 300,
    OTP_MAX_TRIES: 5,            // wrong guesses allowed per OTP
    OTP_SEND_WINDOW_SECONDS: 600,
    OTP_MAX_SENDS_PER_PHONE: 5,  // per window
    OTP_MAX_SENDS_PER_IP: 30,    // per window

    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_VERIFY_SID: process.env.TWILIO_VERIFY_SID,
    TWILIO_FROM: process.env.TWILIO_FROM,

    // How long an unpaid order holds its stock before it is auto-cancelled.
    PAYMENT_WINDOW_MINUTES: Number(process.env.PAYMENT_WINDOW_MINUTES) || 15,
    CURRENCY: "INR",
    COD_FEE: amount("COD_FEE", 20), // rupees added to cash on delivery orders
    DELIVERY_FEE: amount("DELIVERY_FEE", 50), // rupees
    FREE_DELIVERY_FROM: amount("FREE_DELIVERY_FROM", 500), // goods worth this much ship free
    PREPAID_DISCOUNT_PERCENT: amount("PREPAID_DISCOUNT_PERCENT", 5, 90), // off for paying online
    // The prices above and these can be changed in the admin (services/settings.js).
    COD_ENABLED: true,
    COD_MAX_TOTAL: 0, // rupees, 0 for no limit
    LOW_STOCK_AT: 5,
    BEST_SELLER_COUNT: 3, // bars that get the badge, 0 for none
    ANNOUNCEMENT: "",
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET
};
