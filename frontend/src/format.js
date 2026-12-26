const inr = new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: 2, trailingZeroDisplay: "stripIfInteger"
});
export const money = (rupees) => inr.format(rupees);

const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFormat = new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
});
export const date = (value) => dateFormat.format(new Date(value));
export const dateTime = (value) => dateTimeFormat.format(new Date(value));

export const packLabel = (size) => (size === 1 ? "Single bar" : `Pack of ${size}`);
export const orderNumber = (order) => order._id.slice(-8).toUpperCase();
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const METHOD_LABEL = {
    UPI: "UPI", CARD: "Card", NETBANKING: "Netbanking", WALLET: "Wallet", EMI: "EMI", PAYLATER: "Pay later",
    ONLINE: "Paid online", COD: "Cash on delivery"
};

export const isCod = (order) => order.paymentMethod === "COD";
export const awaitsPayment = (order) => order.status === "PLACED" && !isCod(order);

// Something was paid, or will be in cash.
export const hasReceipt = (order) =>
    !!order.payment?.paidAt || (isCod(order) && !["CANCELLED", "RETURNED"].includes(order.status));

// What a status means to the customer. tone: wait | good | bad | plain
export function statusInfo(order) {
    switch (order.status) {
        case "PLACED": return isCod(order)
            ? { label: "Confirmed", tone: "good" }
            : { label: "Awaiting payment", tone: "wait" };
        case "PAID": return { label: "Paid", tone: "good" };
        case "SHIPPED": return { label: "Shipped", tone: "good" };
        case "DELIVERED": return { label: "Delivered", tone: "good" };
        case "RETURNED": return { label: "Returned", tone: "plain" };
        case "CANCELLED": return { label: "Cancelled", tone: "bad" };
        default: return { label: order.status, tone: "plain" };
    }
}
