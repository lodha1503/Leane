import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { api } from "../api";
import { Bar } from "../components/Bar";
import { PriceLines } from "../components/PriceLines";
import { Button, Dialog, ErrorState, Loading, Notice, Status, useToast } from "../components/ui";
import { useOrder, useSecondsUntil, useStoreOrder, useTitle } from "../hooks";
import { METHOD_LABEL, awaitsPayment, dateTime, hasReceipt, isCod, money, orderNumber, packLabel } from "../format";
import { pay } from "../razorpay";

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
    // Read once, then dropped, so a refresh doesn't show it again.
    const [message] = useState(() => location.state?.message);
    const [justPlaced] = useState(() => !!location.state?.justPlaced);
    // Also when the bank confirms late, or the order is paid from this page.
    const [wasUnpaid] = useState(() => awaitsPayment(order));
    const [closed, setClosed] = useState(false);
    const successful = order.status === "PAID" || (isCod(order) && order.status === "PLACED");
    useEffect(() => {
        if (location.state) navigate(location.pathname, { replace: true, state: null });
    }, [location, navigate]);

    return (
        <>
            <Link to="/orders" className="back">Your orders</Link>
            <div className="order-title">
                <h1>Order {orderNumber(order)}</h1>
                <Status order={order} />
            </div>
            <p className="muted">Placed {dateTime(order.createdAt)}</p>
            <Success order={order} open={successful && (justPlaced || wasUnpaid) && !closed} onClose={() => setClosed(true)} />
            <div className="split">
                <div className="stack-lg">
                    {awaitsPayment(order) ? <Pay order={order} initialMessage={message} /> : <Progress order={order} />}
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
                    {hasReceipt(order) && <Button to={`/orders/${order._id}/receipt`} variant="secondary">View receipt</Button>}
                    <Cancel order={order} />
                </aside>
            </div>
        </>
    );
}

function Success({ order, open, onClose }) {
    return (
        <Dialog open={open} onClose={onClose} title="Order successful">
            <svg className="success-tick" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="34" /><path d="M21 37l10.5 10.5L52 27" /></svg>
            <p className="success-text">
                {isCod(order)
                    ? <>Thank you! Keep <strong>{money(order.total)}</strong> ready in cash for the delivery.</>
                    : <>Thank you! We received your payment of <strong>{money(order.total)}</strong>.</>}
            </p>
            <p className="success-text muted">Order number {orderNumber(order)}</p>
            <div className="success-actions">
                <Button to={`/orders/${order._id}/receipt`}>View receipt</Button>
                <Button to={`/orders/${order._id}/track`} variant="secondary">Track order</Button>
                <Button to="/" variant="secondary">Keep shopping</Button>
            </div>
        </Dialog>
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
            <p className="actions"><Button to={`/orders/${order._id}/track`}>Track order</Button></p>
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

function Pay({ order, initialMessage }) {
    const storeOrder = useStoreOrder();
    const seconds = useSecondsUntil(order.expiresAt);
    const [message, setMessage] = useState(initialMessage);
    const online = useMutation({
        mutationFn: () => pay(order),
        onMutate: () => setMessage(null),
        onSuccess: (result) => {
            setMessage(result.message);
            if (result.order) storeOrder(result.order);
        }
    });

    if (seconds === 0) {
        return <Notice><strong>Time to pay has run out.</strong><p>The order is being cancelled. If you did pay, this page will update in a minute.</p></Notice>;
    }
    if (!order.shippingAddress) {
        return <Notice tone="bad">This order has no delivery address, so it can't be paid. Please cancel it and order again.</Notice>;
    }
    return (
        <section className="pay">
            <h2>Pay to confirm your order</h2>
            {seconds !== null && (
                <p>We're holding your bars for <strong className="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</strong></p>
            )}
            {message && <Notice tone={message.tone}>{message.text}</Notice>}
            <div className="actions"><Button busy={online.isPending} onClick={() => online.mutate()}>Pay {money(order.onlineTotal)}</Button></div>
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
