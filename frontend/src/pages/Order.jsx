import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { api } from "../api";
import { Bar } from "../components/Bar";
import { PriceLines } from "../components/PriceLines";
import { Button, Dialog, ErrorState, Loading, Notice, Status, useToast } from "../components/ui";
import { useCart, useOrder, useSecondsUntil, useStoreOrder, useTitle } from "../hooks";
import { METHOD_LABEL, awaitsPayment, dateTime, isCod, money, orderNumber, packLabel } from "../format";
import { payOnline } from "../razorpay";

export default function Order() {
    const { id } = useParams();
    const { data: order, error, isPending, refetch } = useOrder(id);
    useTitle(order ? `Order ${orderNumber(order)}` : "Order");
    if (isPending) return <Loading />;
    if (error && !order) return <ErrorState error={error} onRetry={refetch} />;
    return <Details key={order._id} order={order} />;
}

function Details({ order }) {
    const location = useLocation();
    const navigate = useNavigate();
    // Read once, then dropped, so a refresh doesn't reopen the payment window.
    const [justPlaced] = useState(() => !!location.state?.justPlaced);
    useEffect(() => {
        if (location.state) navigate(location.pathname, { replace: true, state: null });
    }, [location, navigate]);

    return (
        <>
            <Link to="/orders" className="back">Your orders</Link>
            <div className="order-title">
                <h1>{justPlaced && isCod(order) && order.status === "PLACED" ? "Order confirmed" : `Order ${orderNumber(order)}`}</h1>
                <Status order={order} />
            </div>
            <p className="muted">Placed {dateTime(order.createdAt)}{justPlaced && isCod(order) ? `, order ${orderNumber(order)}` : ""}</p>
            <div className="split">
                <div className="stack-lg">
                    {awaitsPayment(order) ? <Pay order={order} startNow={justPlaced} /> : <Progress order={order} />}
                    <section>
                        <h2>Items</h2>
                        <ul className="lines">
                            {order.items.map((item) => (
                                <li key={`${item.product}${item.packSize}`} className="line line-order">
                                    <Bar name={item.name} className="line-bar" />
                                    <div className="line-main">
                                        <Link to={`/products/${item.product}`} className="line-name">{item.name}</Link>
                                        <span className="muted">{item.quantity} × {packLabel(item.packSize)}, {money(item.price)}</span>
                                    </div>
                                    <strong className="line-price">{money(item.price * item.quantity)}</strong>
                                </li>
                            ))}
                        </ul>
                    </section>
                </div>
                <aside className="summary">
                    <h2>Summary</h2>
                    <dl>
                        <PriceLines price={order} cod={isCod(order)} />
                        <div className="total"><dt>Total</dt><dd>{money(order.total)}</dd></div>
                        {(isCod(order) || order.payment?.paidAt) && <div><dt>Payment</dt><dd>{METHOD_LABEL[order.paymentMethod]}</dd></div>}
                    </dl>
                    {order.shippingAddress && <Address address={order.shippingAddress} />}
                    <Cancel order={order} />
                </aside>
            </div>
        </>
    );
}

export const Address = ({ address: a }) => (
    <address>
        <strong>{a.name}</strong>
        {[a.line1, a.line2, `${a.city}, ${a.state} ${a.pincode}`, a.phone].filter(Boolean).map((line) => <span key={line}>{line}</span>)}
    </address>
);

function Progress({ order }) {
    if (order.status === "CANCELLED") {
        return (
            <Notice tone={order.refunds.length ? "info" : "bad"}>
                <strong>This order was cancelled.</strong>
                {order.refunds.length ? <Refunds order={order} /> : <p>You weren't charged. <Link to="/">Order again</Link></p>}
            </Notice>
        );
    }
    if (order.status === "RETURNED") return <Notice><strong>This parcel was returned to us.</strong><p>Nothing more to pay.</p></Notice>;

    const steps = isCod(order) ? ["Confirmed", "Shipped", "Delivered"] : ["Paid", "Shipped", "Delivered"];
    const at = { PLACED: 0, PAID: 0, SHIPPED: 1, DELIVERED: 2 }[order.status];
    return (
        <section>
            <ol className="steps" aria-label="Progress">
                {steps.map((step, i) => <li key={step} className={i <= at ? "done" : ""} aria-current={i === at ? "step" : undefined}>{step}</li>)}
            </ol>
            {isCod(order) && order.status !== "DELIVERED" && <p>Keep {money(order.total)} ready in cash for the delivery.</p>}
            {order.refunds.length > 0 && <Notice><strong>You paid more than once.</strong><Refunds order={order} /></Notice>}
        </section>
    );
}

function Refunds({ order }) {
    const text = {
        PENDING: "We're sending your refund.",
        INITIATED: "Your refund is on its way. Banks usually take a few working days.",
        PROCESSED: "Your refund has been sent. Banks usually take a few working days to show it.",
        FAILED: "Your refund didn't go through. We've been told and will follow up."
    };
    return order.refunds.map((r) => <p key={r.paymentId}>{text[r.status]}</p>);
}

const PAY_LABEL = {
    UPI: "Pay with UPI", CARD: "Pay by card", NETBANKING: "Pay with netbanking", WALLET: "Pay with a wallet",
    EMI: "Pay with EMI", PAYLATER: "Use pay later"
};

function Pay({ order, startNow }) {
    const storeOrder = useStoreOrder();
    const toast = useToast();
    const codFee = useCart().data?.codFee;
    const seconds = useSecondsUntil(order.expiresAt);
    const [message, setMessage] = useState(null);

    const online = useMutation({
        mutationFn: (method) => payOnline(order, method),
        onMutate: () => setMessage(null),
        onSuccess: (result) => {
            if (result.order) storeOrder(result.order);
            if (result.outcome === "PAID") toast("Payment received, thank you");
            if (result.outcome === "PENDING") setMessage({ text: "Your bank hasn't confirmed the payment yet. This page updates by itself, so there's no need to pay again." });
            if (result.outcome === "DISMISSED") setMessage({ text: "The payment wasn't finished. Your bars are still held, so you can try again." });
        },
        onError: (error) => {
            if (error.data?.order) storeOrder(error.data.order);
            setMessage({ text: error.message, tone: "bad" });
        }
    });
    const cod = useMutation({
        mutationFn: () => api.post("/payments/create", { orderId: order._id, paymentMethod: "COD" }),
        onMutate: () => setMessage(null),
        onSuccess: (result) => { storeOrder(result.order); toast("Changed to cash on delivery"); },
        onError: (error) => setMessage({ text: error.message, tone: "bad" })
    });

    // Coming straight from checkout: open the payment window without another click.
    const started = useRef(false);
    const { mutate } = online;
    const start = useCallback(() => {
        if (started.current) return;
        started.current = true;
        mutate(order.paymentMethod);
    }, [mutate, order.paymentMethod]);
    useEffect(() => { if (startNow) start(); }, [startNow, start]);

    if (seconds === 0) {
        return <Notice><strong>Time to pay has run out.</strong><p>The order is being cancelled. If you did pay, this page will update in a minute.</p></Notice>;
    }
    if (!order.shippingAddress) {
        return <Notice tone="bad">This order has no delivery address, so it can't be paid. Please cancel it and order again.</Notice>;
    }
    const busy = online.isPending || cod.isPending;
    return (
        <section className="pay">
            <h2>Pay {money(order.onlineTotal)} to confirm</h2>
            {seconds !== null && (
                <p>We're holding your bars for <strong className="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</strong></p>
            )}
            {message && <Notice tone={message.tone}>{message.text}</Notice>}
            <div className="actions">
                <Button busy={online.isPending} disabled={busy} onClick={() => online.mutate(order.paymentMethod)}>
                    {PAY_LABEL[order.paymentMethod] || "Pay online"}
                </Button>
                {order.paymentMethod !== "ONLINE" && (
                    <Button variant="secondary" disabled={busy} onClick={() => online.mutate("ONLINE")}>Other ways to pay online</Button>
                )}
                {order.expiresAt && (
                    <Button variant="secondary" busy={cod.isPending} disabled={busy} onClick={() => cod.mutate()}>
                        Cash on delivery{codFee === undefined ? "" : `, ${money(order.onlineTotal + order.prepaidOffer + codFee)}`}
                    </Button>
                )}
            </div>
        </section>
    );
}

function Cancel({ order }) {
    const storeOrder = useStoreOrder();
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const cancel = useMutation({
        mutationFn: () => api.post(`/orders/${order._id}/cancel`),
        onSuccess: (result) => { storeOrder(result.order); setOpen(false); toast("Order cancelled"); }
    });
    if (!["PLACED", "PAID"].includes(order.status)) return null;
    return (
        <>
            <button type="button" className="link link-bad" onClick={() => { cancel.reset(); setOpen(true); }}>Cancel order</button>
            <Dialog open={open} onClose={() => setOpen(false)} title="Cancel this order?">
                <p>{order.status === "PAID" ? `We'll refund ${money(order.total)} to the account you paid from.` : "You haven't paid, so there's nothing to refund."}</p>
                {cancel.error && <Notice tone="bad">{cancel.error.message}</Notice>}
                <div className="actions">
                    <Button variant="danger" busy={cancel.isPending} onClick={() => cancel.mutate()}>Cancel order</Button>
                    <Button variant="secondary" onClick={() => setOpen(false)}>Keep order</Button>
                </div>
            </Dialog>
        </>
    );
}
