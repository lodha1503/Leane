import { api } from "./api";

const TEXT = {
    PENDING: "Your bank hasn't confirmed the payment yet. This page updates by itself, so there's no need to pay again.",
    DISMISSED: "The payment wasn't finished. Your bars are still held, so you can try again."
};

let script;
function loadCheckout() {
    script ??= new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = "https://checkout.razorpay.com/v1/checkout.js";
        el.onload = resolve;
        el.onerror = () => {
            script = undefined; // allow another try
            el.remove();
            reject(new Error("The payment window couldn't load. Check your connection and try again."));
        };
        document.head.append(el);
    });
    return script;
}

/*
 * Opens Razorpay for an order and reports the result to our API.
 * Resolves with { outcome: "PAID" | "PENDING" | "DISMISSED", order? }.
 * Rejects with the API's error, whose data.order is set if the money is being refunded.
 */
async function payOnline(order) {
    // ONLINE: the window shows every method the Razorpay account has.
    const payment = await api.post("/payments/create", { orderId: order._id, paymentMethod: "ONLINE" });
    await loadCheckout();

    const response = await new Promise((resolve) => {
        new window.Razorpay({
            key: payment.keyId,
            order_id: payment.razorpayOrderId,
            amount: payment.amount,
            currency: payment.currency,
            name: "Leané",
            description: "Protein bars",
            prefill: { name: order.shippingAddress?.name, contact: order.shippingAddress?.phone },
            theme: { color: "#161717" },
            ...(payment.config ? { config: payment.config } : {}),
            handler: resolve,
            modal: { ondismiss: () => resolve(null) }
        }).open();
    });
    if (!response) return { outcome: "DISMISSED" };

    const result = await api.post("/payments/verify", {
        razorpay_order_id: response.razorpay_order_id,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature: response.razorpay_signature
    });
    return { outcome: result.httpStatus === 202 ? "PENDING" : "PAID", order: result.order };
}

// The same for a page to show. Never rejects: { paid, order?, message?: { text, tone? } }
export async function pay(order) {
    try {
        const { outcome, order: updated } = await payOnline(order);
        return { paid: outcome === "PAID", order: updated, message: TEXT[outcome] && { text: TEXT[outcome] } };
    } catch (error) {
        return { paid: false, order: error.data?.order, message: { text: error.message, tone: "bad" } };
    }
}
