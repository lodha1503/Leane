// Central config with safe dev defaults so the app runs without a fully populated .env.
const NODE_ENV = process.env.NODE_ENV || "development";

module.exports = {
    NODE_ENV,
    isProd: NODE_ENV === "production",
    // 5000 is taken by macOS AirPlay Receiver; default to 5050.
    PORT: process.env.PORT || 5050,
    // Fallback secret keeps local/dev login working even if JWT_SECRET is missing.
    JWT_SECRET: process.env.JWT_SECRET || "dev_secret_change_me",
    // Default to a local MongoDB if MONGO_URI isn't set.
    MONGO_URI: process.env.MONGO_URI || "mongodb://127.0.0.1:27017/leane",
    OTP_TTL_SECONDS: 300
};
