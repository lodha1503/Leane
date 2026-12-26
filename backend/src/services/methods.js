const config = require("../config");
const { HttpError } = require("../utils/http");
const razorpay = require("./razorpay");

// Payment choices we offer -> the Razorpay methods behind them.
const GATEWAY_METHODS = {
    UPI: ["upi"],
    CARD: ["card"],
    NETBANKING: ["netbanking"],
    WALLET: ["wallet"],
    EMI: ["emi", "cardless_emi"],
    PAYLATER: ["paylater"]
};
// ONLINE is Razorpay's own full list.
const ALL = [...Object.keys(GATEWAY_METHODS), "ONLINE", "COD"];

const CACHE_MS = 10 * 60_000;
let cache = { until: 0 };

// true, or a list / map with at least one entry switched on.
const isOn = (v) => v === true || v === 1 || (!!v && typeof v === "object" && Object.values(v).some(Boolean));

const codAllowed = (total) => config.COD_ENABLED && (!config.COD_MAX_TOTAL || total <= config.COD_MAX_TOTAL);
function requireCod(total) {
    if (codAllowed(total)) return;
    throw new HttpError(
        409,
        config.COD_ENABLED
            ? `Cash on delivery is available for orders up to ₹${config.COD_MAX_TOTAL}`
            : "Cash on delivery isn't available right now"
    );
}

const available = async () => (await fromAccount()).filter((m) => m !== "COD" || config.COD_ENABLED);

// What this Razorpay account has switched on, so we never offer a choice that can't work.
async function fromAccount() {
    if (!razorpay.isConfigured()) return ["COD"];
    if (cache.until > Date.now()) return cache.methods;
    try {
        const enabled = await razorpay.getMethods();
        const methods = ALL.filter((m) => !GATEWAY_METHODS[m] || GATEWAY_METHODS[m].some((g) => isOn(enabled[g])));
        cache = { methods, until: Date.now() + CACHE_MS };
        return methods;
    } catch (err) {
        console.error("Could not read payment methods from Razorpay:", err.message);
        return ["UPI", "ONLINE", "COD"];
    }
}

// Razorpay Checkout display config that shows just the chosen method. None for ONLINE.
function checkoutConfig(method) {
    const instruments = GATEWAY_METHODS[method]?.map((m) => ({ method: m }));
    if (!instruments) return undefined;
    const block = method.toLowerCase();
    const names = {
        UPI: "UPI", CARD: "card", NETBANKING: "netbanking", WALLET: "wallet", EMI: "EMI", PAYLATER: "pay later"
    };
    return {
        display: {
            blocks: { [block]: { name: `Pay with ${names[method]}`, instruments } },
            sequence: [`block.${block}`],
            preferences: { show_default_blocks: false }
        }
    };
}

// Razorpay's name for how a payment was made -> ours.
const fromGateway = (gatewayMethod) =>
    Object.keys(GATEWAY_METHODS).find((m) => GATEWAY_METHODS[m].includes(gatewayMethod)) || "ONLINE";

module.exports = { ALL, available, codAllowed, requireCod, checkoutConfig, fromGateway };
