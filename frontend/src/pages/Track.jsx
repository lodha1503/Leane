import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { useAuth } from "../auth";
import { Button, ErrorState, Field, Loading, Notice } from "../components/ui";
import { useTitle } from "../hooks";
import { poll, useWatchOrder } from "../live";
import { date, dateTime, money, packLabel } from "../format";

// Keep looking while something can still change.
const refetchInterval = (query) => (["DELIVERED", "CANCELLED", "RETURNED"].includes(query.state.data?.status) ? false : poll(60_000));

// From your orders, when logged in.
export function TrackOrder() {
    useTitle("Track your order");
    const { id } = useParams();
    const { data, error, isPending, refetch } = useQuery({
        queryKey: ["orders", id, "tracking"],
        queryFn: async () => (await api.get(`/orders/${id}/tracking`)).tracking,
        refetchInterval
    });
    if (isPending) return <Loading />;
    if (error && !data) return <ErrorState error={error} onRetry={refetch} />;
    return <><Link to={`/orders/${id}`} className="back">Order details</Link><Tracking tracking={data} /></>;
}

// For anyone with the order number and mobile number.
export function TrackPublic() {
    useTitle("Track an order");
    const { signedIn } = useAuth();
    const [number, setNumber] = useState("");
    const [phone, setPhone] = useState("");
    const [asked, setAsked] = useState(null);
    const { data, error, isFetching, refetch } = useQuery({
        queryKey: ["track", asked],
        queryFn: async () => (await api.post("/track", asked)).tracking,
        enabled: !!asked,
        refetchInterval
    });
    useWatchOrder(data?.id);
    if (data) return <><button type="button" className="link back" onClick={() => setAsked(null)}>Track another order</button><Tracking tracking={data} /></>;
    const submit = (e) => {
        e.preventDefault();
        if (asked?.number === number && asked.phone === phone) refetch();
        else setAsked({ number, phone });
    };
    return (
        <section className="narrow">
            <form onSubmit={submit}>
                <h1>Track an order</h1>
                <p className="lead">Enter the order number and the mobile number given for the delivery.</p>
                <Field label="Order number" autoComplete="off" autoCapitalize="characters" value={number} hint="8 letters and digits, such as 384BD404"
                    onChange={(e) => setNumber(e.target.value.toUpperCase().replace(/[^A-Z\d]/g, "").slice(0, 8))} />
                <Field label="Mobile number" type="tel" inputMode="numeric" autoComplete="tel-national" value={phone} hint="10 digits, without +91"
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} />
                {error && !isFetching && <Notice tone="bad">{error.message}</Notice>}
                <Button type="submit" busy={isFetching} disabled={number.length !== 8 || phone.length !== 10}>Track order</Button>
            </form>
            {signedIn && <p><Link to="/orders">See all your orders</Link></p>}
        </section>
    );
}

const HEADLINE = {
    PAID: "We're packing your order", SHIPPED: "On the way", DELIVERED: "Delivered",
    CANCELLED: "This order was cancelled", RETURNED: "This parcel was returned to us"
};

function Tracking({ tracking: t }) {
    const [copied, setCopied] = useState(false);
    const cod = t.paymentMethod === "COD";
    const unpaid = t.status === "PLACED" && !cod;
    const headline = unpaid ? "Waiting for payment" : t.latest || HEADLINE[t.status] || HEADLINE.PAID;
    const steps = [cod ? "Confirmed" : "Paid", "Shipped", "Out for delivery", "Delivered"];
    const at = unpaid ? -1 : { PLACED: 0, PAID: 0, SHIPPED: t.outForDelivery ? 2 : 1, DELIVERED: 3 }[t.status];
    const copy = () => navigator.clipboard.writeText(t.trackingNumber).then(() => setCopied(true), () => {});
    return (
        <>
            <h1>{headline}</h1>
            <p className="muted">Order {t.number}{t.city && `, going to ${t.city}`}</p>
            {t.expectedAt && <p className="expected">Expected by <strong>{date(t.expectedAt)}</strong></p>}
            <div className="split">
                <div className="stack-lg">
                    {at !== undefined && (
                        <ol className="steps" aria-label="Progress">
                            {steps.map((step, i) => <li key={step} className={i <= at ? "done" : ""} aria-current={i === at ? "step" : undefined}>{step}</li>)}
                        </ol>
                    )}
                    {unpaid && <Notice>We ship as soon as the payment arrives. <Link to={`/orders/${t.id}`}>Pay for this order</Link></Notice>}
                    <section>
                        <h2>Updates</h2>
                        <ol className="timeline">
                            {t.events.map((e) => (
                                <li key={e.label + e.at}>
                                    <strong>{e.label}</strong>
                                    {(e.place || e.note) && <span>{[e.place, e.note].filter(Boolean).join(". ")}</span>}
                                    <time dateTime={e.at} className="muted">{dateTime(e.at)}</time>
                                </li>
                            ))}
                        </ol>
                    </section>
                </div>
                <aside className="summary">
                    <h2>Parcel</h2>
                    {!t.courier && !t.trackingNumber && !t.trackingUrl ? <p className="muted">{["PLACED", "PAID"].includes(t.status) ? "Courier details appear here once it ships." : "No courier details."}</p> : (
                        <>
                            <dl>
                                {t.courier && <div><dt>Courier</dt><dd>{t.courier}</dd></div>}
                                {t.trackingNumber && <div><dt>Tracking number</dt><dd>{t.trackingNumber}</dd></div>}
                            </dl>
                            {t.trackingNumber && <button type="button" className="link" onClick={copy}>{copied ? "Copied" : "Copy tracking number"}</button>}
                            {t.trackingUrl && <a className="btn btn-secondary" href={t.trackingUrl} target="_blank" rel="noreferrer">Open courier's tracking</a>}
                        </>
                    )}
                    <ul className="mini-lines">
                        {t.items.map((i) => <li key={i.name + i.packSize}><span>{i.quantity} × {i.name}<span className="muted">{packLabel(i.packSize)}</span></span></li>)}
                    </ul>
                    {t.cashDue !== undefined && <p>Keep <strong>{money(t.cashDue)}</strong> ready in cash.</p>}
                </aside>
            </div>
        </>
    );
}
