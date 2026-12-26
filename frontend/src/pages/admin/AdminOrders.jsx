import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import { poll } from "../../live";
import { PriceLines } from "../../components/PriceLines";
import { Address } from "../Order";
import { Button, Dialog, Empty, ErrorState, Field, Loading, Notice, Status, useToast } from "../../components/ui";
import { METHOD_LABEL, awaitsPayment, dateTime, isCod, money, orderNumber, packLabel, plural } from "../../format";
import { Pager, useAdminAction } from "./shared";

const UPDATES = [["IN_TRANSIT", "On the way"], ["OUT_FOR_DELIVERY", "Out for delivery"], ["ATTEMPTED", "Delivery attempted"], ["DELAYED", "Delayed"]];
const LINKED = ["Delhivery", "Blue Dart", "Xpressbees", "Shiprocket"]; // the API knows their tracking pages

// Shared by "Mark shipped" and the order details.
const CourierFields = ({ bind }) => (
    <>
        <Field label="Courier (optional)" maxLength={60} list="couriers" {...bind("courier")} />
        <datalist id="couriers">{[...LINKED, "DTDC", "Ekart", "India Post"].map((c) => <option key={c} value={c} />)}</datalist>
        <Field label="Tracking number (optional)" maxLength={60} {...bind("trackingNumber")} />
        <Field label="Expected delivery (optional)" type="date" {...bind("expectedAt")} />
        <Field label="Tracking link (optional)" type="url" pattern="https://.*" title="Starts with https://" maxLength={500} placeholder="https://" {...bind("trackingUrl")}
            hint={`Not needed for ${LINKED.join(", ")}`} />
    </>
);
// The date picker needs the day in India as 2026-12-31.
const dayValue = (at) => (at ? new Date(new Date(at).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10) : "");

// [parameter, value, label]
const FILTERS = [
    ["", "", "All"], ["view", "TO_SHIP", "To ship"], ["status", "SHIPPED", "Shipped"], ["view", "COD_DUE", "Cash to collect"],
    ["status", "DELIVERED", "Delivered"], ["view", "UNPAID", "Not paid"], ["view", "REFUNDS", "Refunds"],
    ["view", "REFUND_ISSUES", "Refund problems"], ["status", "RETURNED", "Returned"], ["status", "CANCELLED", "Cancelled"]
];

const canShip = (o) => o.status === "PAID" || (o.status === "PLACED" && isCod(o));
const canCancel = (o) => ["PLACED", "PAID"].includes(o.status);
const refundProblem = (r) => r.status === "FAILED" || (r.status === "PENDING" && r.lastError);

export default function AdminOrders() {
    const toast = useToast();
    const [params, setParams] = useSearchParams();
    const [step, setStep] = useState(null); // { order, kind: "ship" | "return" | "cancel" }
    const [search, setSearch] = useState(params.get("q") || "");
    const page = Math.max(1, Number(params.get("page")) || 1);
    const openId = params.get("order");

    const change = (next, replace) => setParams((old) => {
        const now = new URLSearchParams(old);
        if (!("order" in next)) now.delete("page");
        for (const [k, v] of Object.entries(next)) v ? now.set(k, v) : now.delete(k);
        return now;
    }, { replace });

    const filter = new URLSearchParams(["view", "status", "q", "from", "to"].filter((k) => params.get(k)).map((k) => [k, params.get(k)])).toString();
    const { data, error, isPending, refetch } = useQuery({
        queryKey: ["admin", "orders", filter, page],
        queryFn: () => api.get(`/admin/orders?page=${page}&${filter}`),
        placeholderData: keepPreviousData,
        refetchInterval: () => poll(30_000)
    });

    // Search while typing, but not on every letter.
    useEffect(() => {
        if (search.trim() === (params.get("q") || "")) return;
        const timer = setTimeout(() => change({ q: search.trim() }, true), 350);
        return () => clearTimeout(timer);
    });
    const save = useAdminAction(() => api.download(`/admin/orders/export?${filter}`, "leane-orders.csv"));
    const deliver = useAdminAction(
        (order) => api.patch(`/admin/orders/${order._id}/status`, { status: "DELIVERED" }),
        ({ order }) => toast(`Order ${orderNumber(order)} is delivered`)
    );
    const actions = (order) => (
        <div className="row-actions">
            {canShip(order) && <Button variant="secondary" className="btn-small" onClick={() => setStep({ order, kind: "ship" })}>Mark shipped</Button>}
            {order.status === "SHIPPED" && (
                <Button variant="secondary" className="btn-small" disabled={deliver.isPending} onClick={() => deliver.mutate(order)}>
                    {isCod(order) ? "Delivered, cash collected" : "Mark delivered"}
                </Button>
            )}
            {order.status === "SHIPPED" && isCod(order) && <Button variant="secondary" className="btn-small" onClick={() => setStep({ order, kind: "return" })}>Returned</Button>}
        </div>
    );

    return (
        <>
            <div className="page-head">
                <h1>Orders</h1>
                <Button variant="secondary" busy={save.isPending} onClick={() => save.mutate()}>Download spreadsheet</Button>
            </div>
            <div className="tools">
                <Field label="Search" type="search" placeholder="Order number, name, mobile or tracking" value={search} onChange={(e) => setSearch(e.target.value)} />
                <Field label="From" type="date" value={params.get("from") || ""} onChange={(e) => change({ from: e.target.value })} />
                <Field label="To" type="date" value={params.get("to") || ""} onChange={(e) => change({ to: e.target.value })} />
            </div>
            <div className="chips" role="group" aria-label="Show">
                {FILTERS.map(([key, value, label]) => (
                    <button key={label} type="button" aria-pressed={key ? params.get(key) === value : !params.get("view") && !params.get("status")}
                        onClick={() => change({ view: "", status: "", ...(key ? { [key]: value } : {}) })}>{label}</button>
                ))}
            </div>
            {isPending ? <Loading /> : error && !data ? <ErrorState error={error} onRetry={refetch} /> : !data.orders.length ? (
                <Empty title="No orders here">Nothing matches this search or filter.</Empty>
            ) : (
                <>
                    <p className="muted">{plural(data.total, "order")}</p>
                    <div className="table-scroll">
                        <table>
                            <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Payment</th><th className="num">Total</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
                            <tbody>
                                {data.orders.map((order) => (
                                    <tr key={order._id}>
                                        <td><button type="button" className="link" onClick={() => change({ order: order._id })}>{orderNumber(order)}</button><span className="muted">{dateTime(order.createdAt)}</span></td>
                                        <td>{order.shippingAddress?.name || "No address"}<span className="muted">{order.shippingAddress?.phone || order.user?.phone}</span></td>
                                        <td>{order.items.map((i) => <span key={`${i.product}${i.packSize}`} className="cell-line">{i.quantity} × {i.name} ({i.packSize})</span>)}</td>
                                        <td>{awaitsPayment(order) || !order.paymentMethod ? "Not paid yet" : order.status === "CANCELLED" && !order.payment?.paidAt ? "None" : METHOD_LABEL[order.paymentMethod]}
                                            {order.refunds?.map((r) => <span key={r.paymentId} className={refundProblem(r) ? "line-issue" : "muted"}>Refund {r.status.toLowerCase()}</span>)}</td>
                                        <td className="num">{money(order.total)}</td>
                                        <td><Status order={order} />{order.adminNote && <span className="muted">Has a note</span>}</td>
                                        <td>{actions(order)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pager page={page} total={data.total} onPage={(n) => change({ page: String(n) })} />
                </>
            )}
            <Dialog wide open={!!openId && !step} onClose={() => change({ order: "" }, true)} title="Order">
                {openId && <OrderDetails key={openId} id={openId} actions={actions} onCancel={(order) => setStep({ order, kind: "cancel" })} />}
            </Dialog>
            <Dialog open={!!step} onClose={() => setStep(null)} title={step ? { ship: "Mark as shipped", return: "Parcel returned", cancel: "Cancel this order?" }[step.kind] : ""}>
                {step && <StepForm {...step} onDone={() => setStep(null)} />}
            </Dialog>
        </>
    );
}

function OrderDetails({ id, actions, onCancel }) {
    const toast = useToast();
    const { data: order, error, isPending, refetch } = useQuery({ queryKey: ["admin", "orders", "one", id], queryFn: async () => (await api.get(`/admin/orders/${id}`)).order });
    const retry = useAdminAction(() => api.post(`/admin/orders/${id}/refunds/retry`), ({ order: o }) => {
        const failed = o.refunds.find(refundProblem);
        toast(failed ? `Razorpay refused it again: ${failed.lastError}` : "Refund sent", failed ? { tone: "bad" } : {});
    });
    if (isPending) return <Loading />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;
    const { shipment = {}, payment = {} } = order;
    return (
        <>
            <p><strong>{orderNumber(order)}</strong> <Status order={order} /> <span className="muted">{dateTime(order.createdAt)}</span></p>
            {actions(order)}
            {order.refunds.map((r) => (
                <Notice key={r.paymentId} tone={refundProblem(r) ? "bad" : "info"}>
                    <strong>Refund {r.status.toLowerCase()}</strong><span>{r.reason}. {r.lastError}</span>
                    {refundProblem(r) && <><span>If your Razorpay balance is lower than the refund, add money there first.</span><div><Button variant="secondary" className="btn-small" busy={retry.isPending} onClick={() => retry.mutate()}>Try the refund again</Button></div></>}
                </Notice>
            ))}
            <ul className="mini-lines">
                {order.items.map((i) => <li key={`${i.product}${i.packSize}`}><span>{i.quantity} × {i.name}<span className="muted">{packLabel(i.packSize)}</span></span><span>{money(i.price * i.quantity)}</span></li>)}
            </ul>
            <dl className="facts">
                <PriceLines price={order} cod={isCod(order)} />
                <div><dt>Total</dt><dd>{money(order.total)}</dd></div>
                {order.paymentMethod && <div><dt>Payment</dt><dd>{awaitsPayment(order) ? "Not paid yet" : METHOD_LABEL[order.paymentMethod]}</dd></div>}
                {payment.paidAt && <div><dt>Paid</dt><dd>{dateTime(payment.paidAt)}</dd></div>}
                {payment.paymentId && <div><dt>Razorpay payment</dt><dd>{payment.paymentId}</dd></div>}
                {payment.lastError && <div><dt>Last payment error</dt><dd>{payment.lastError}</dd></div>}
                {shipment.shippedAt && <div><dt>Shipped</dt><dd>{dateTime(shipment.shippedAt)}</dd></div>}
                {shipment.deliveredAt && <div><dt>Delivered</dt><dd>{dateTime(shipment.deliveredAt)}</dd></div>}
            </dl>
            {order.shippingAddress ? <Address address={order.shippingAddress} /> : <p className="muted">No delivery address.</p>}
            <div className="actions">
                {order.shippingAddress && <Button to={`/admin/orders/${id}/slip`} variant="secondary">Packing slip</Button>}
                {order.user && <Button to={`/admin/customers?customer=${order.user._id}`} variant="secondary">Customer</Button>}
                {canCancel(order) && <Button variant="danger" onClick={() => onCancel(order)}>Cancel order</Button>}
            </div>
            {(order.status === "SHIPPED" || shipment.updates?.length > 0) && <Updates order={order} />}
            {/* Starts again only when what it edits was saved, not on every change of the order. */}
            <NoteForm key={JSON.stringify([order.status === "PLACED" || order.status === "PAID", shipment.courier, shipment.trackingNumber, shipment.trackingUrl, shipment.expectedAt, order.adminNote])} order={order} />
        </>
    );
}

function Updates({ order }) {
    const toast = useToast();
    const path = `/admin/orders/${order._id}/updates`;
    const [form, setForm] = useState({ type: "IN_TRANSIT", place: "", note: "" });
    const add = useAdminAction(() => api.post(path, form), () => { setForm((f) => ({ ...f, place: "", note: "" })); toast("The customer can see this update now"); });
    const remove = useAdminAction((id) => api.delete(`${path}/${id}`), () => toast("Update removed"));
    const bind = (key) => ({ value: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })) });
    return (
        <section>
            <h3>Tracking updates</h3>
            {order.shipment.updates?.length > 0 && (
                <ul className="simple-list">
                    {order.shipment.updates.map((u) => (
                        <li key={u._id}>
                            <span>{UPDATES.find(([k]) => k === u.type)?.[1]}<span className="muted">{[dateTime(u.at), u.place, u.note].filter(Boolean).join(", ")}</span></span>
                            <button type="button" className="link link-bad" disabled={remove.isPending} onClick={() => remove.mutate(u._id)}>Remove</button>
                        </li>
                    ))}
                </ul>
            )}
            {order.status === "SHIPPED" && (
                <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (!add.isPending) add.mutate(); }}>
                    <Field label="Update" as="select" {...bind("type")}>{UPDATES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Field>
                    <Field label="Place (optional)" maxLength={80} {...bind("place")} />
                    <Field label="Message to the customer (optional)" maxLength={200} className="full" {...bind("note")} />
                    <div className="full"><Button type="submit" variant="secondary" busy={add.isPending}>Add update</Button></div>
                </form>
            )}
        </section>
    );
}

function NoteForm({ order }) {
    const toast = useToast();
    const shipped = ["SHIPPED", "DELIVERED", "RETURNED"].includes(order.status);
    const [form, setForm] = useState({ courier: order.shipment?.courier || "", trackingNumber: order.shipment?.trackingNumber || "", trackingUrl: order.shipment?.trackingUrl || "", expectedAt: dayValue(order.shipment?.expectedAt), adminNote: order.adminNote || "" });
    const save = useAdminAction(
        () => api.patch(`/admin/orders/${order._id}`, shipped ? form : { adminNote: form.adminNote }),
        () => toast("Saved")
    );
    const bind = (key) => ({ value: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })) });
    return (
        <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(); }}>
            {shipped && <CourierFields bind={bind} />}
            <Field label="Private note" as="textarea" rows={2} maxLength={1000} className="full" hint="Only admins can see this." {...bind("adminNote")} />
            <div className="full"><Button type="submit" variant="secondary" busy={save.isPending}>Save</Button></div>
        </form>
    );
}

function StepForm({ order, kind, onDone }) {
    const toast = useToast();
    // Most shops use one courier, so start with the last one.
    const [parcel, setParcel] = useState(() => ({ courier: localStorage.getItem("leane.courier") || "", trackingNumber: "", trackingUrl: "", expectedAt: "" }));
    const bind = (key) => ({ value: parcel[key], onChange: (e) => setParcel((p) => ({ ...p, [key]: e.target.value })) });
    const [restock, setRestock] = useState(true);
    const run = useAdminAction(() => {
        const path = `/admin/orders/${order._id}`;
        if (kind === "cancel") return api.post(`${path}/cancel`);
        if (kind === "return") return api.patch(`${path}/status`, { status: "RETURNED", restock });
        localStorage.setItem("leane.courier", parcel.courier.trim());
        return api.patch(`${path}/status`, { status: "SHIPPED", ...parcel });
    }, () => {
        toast(`Order ${orderNumber(order)} is ${{ ship: "shipped", return: "returned", cancel: "cancelled" }[kind]}`);
        onDone();
    });
    return (
        <form className="stack-lg" style={{ gap: "1rem" }} onSubmit={(e) => { e.preventDefault(); if (!run.isPending) run.mutate(); }}>
            <p>Order {orderNumber(order)} for {order.shippingAddress?.name || order.user?.phone}, {money(order.total)}.</p>
            {kind === "ship" && (
                <><CourierFields bind={bind} /><p className="muted">The customer sees these on the tracking page.</p></>
            )}
            {kind === "return" && <label className="check"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />Put the bars back in stock</label>}
            {kind === "cancel" && <p>{order.status === "PAID" ? `${money(order.total)} goes back to the customer, and the bars return to stock.` : "The bars return to stock. There is nothing to refund."}</p>}
            {run.error && <Notice tone="bad">{run.error.message}</Notice>}
            <div className="actions">
                <Button type="submit" variant={kind === "cancel" ? "danger" : "primary"} busy={run.isPending}>{{ ship: "Mark shipped", return: "Mark returned", cancel: "Cancel order" }[kind]}</Button>
                <Button variant="secondary" onClick={onDone}>Go back</Button>
            </div>
        </form>
    );
}
