import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api";
import { PriceLines } from "../../components/PriceLines";
import { Address } from "../Order";
import { Button, Dialog, Empty, ErrorState, Loading, Notice, Status, useToast } from "../../components/ui";
import { METHOD_LABEL, awaitsPayment, dateTime, isCod, money, orderNumber, packLabel, plural } from "../../format";

const PER_PAGE = 50; // set by the API
const FILTERS = [["", "All"], ["PAID", "Paid"], ["PLACED", "Placed"], ["SHIPPED", "Shipped"], ["DELIVERED", "Delivered"], ["RETURNED", "Returned"], ["CANCELLED", "Cancelled"]];

// The next steps the API accepts for an order.
function nextSteps(order) {
    if (order.status === "PAID" || (order.status === "PLACED" && isCod(order))) return [["SHIPPED", "Mark shipped"]];
    if (order.status === "SHIPPED") {
        return [["DELIVERED", isCod(order) ? "Delivered, cash collected" : "Mark delivered"], ...(isCod(order) ? [["RETURNED", "Returned"]] : [])];
    }
    return [];
}

export default function AdminOrders() {
    const [params, setParams] = useSearchParams();
    const status = params.get("status") || "";
    const page = Math.max(1, Number(params.get("page")) || 1);
    const [openId, setOpenId] = useState(null);

    const { data, error, isPending, refetch } = useQuery({
        queryKey: ["admin", "orders", status, page],
        queryFn: () => api.get(`/admin/orders?page=${page}${status ? `&status=${encodeURIComponent(status)}` : ""}`),
        placeholderData: keepPreviousData,
        refetchInterval: 30_000
    });
    const go = (next) => setParams({ ...(status ? { status } : {}), ...next });
    const open = data?.orders.find((o) => o._id === openId);
    const pages = data ? Math.ceil(data.total / PER_PAGE) : 1;

    return (
        <>
            <div className="chips" role="group" aria-label="Filter by status">
                {FILTERS.map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={status === key} onClick={() => setParams(key ? { status: key } : {})}>{label}</button>
                ))}
            </div>
            {isPending ? <Loading /> : error ? <ErrorState error={error} onRetry={refetch} /> : !data.orders.length ? (
                <Empty title="No orders here">Orders with this status will show up as they come in.</Empty>
            ) : (
                <>
                    <p className="muted">{plural(data.total, "order")}. "Placed" includes cash on delivery orders that are ready to ship.</p>
                    <div className="table-scroll">
                        <table>
                            <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Payment</th><th className="num">Total</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
                            <tbody>
                                {data.orders.map((order) => (
                                    <tr key={order._id}>
                                        <td><button type="button" className="link" onClick={() => setOpenId(order._id)}>{orderNumber(order)}</button><span className="muted">{dateTime(order.createdAt)}</span></td>
                                        <td>{order.shippingAddress?.name || "No address"}<span className="muted">{order.user?.phone}</span></td>
                                        <td>{order.items.map((i) => <span key={`${i.product}${i.packSize}`} className="cell-line">{i.quantity} × {i.name} ({i.packSize})</span>)}</td>
                                        <td>{awaitsPayment(order) || !order.paymentMethod ? "Not paid yet" : order.status === "CANCELLED" && !order.payment?.paidAt ? "None" : METHOD_LABEL[order.paymentMethod]}
                                            {order.refunds?.map((r) => <span key={r.paymentId} className={r.status === "FAILED" ? "line-issue" : "muted"}>Refund {r.status.toLowerCase()}</span>)}</td>
                                        <td className="num">{money(order.total)}</td>
                                        <td><Status order={order} /></td>
                                        <td><Steps order={order} /></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {pages > 1 && (
                        <nav className="pager" aria-label="Pages">
                            <Button variant="secondary" disabled={page <= 1} onClick={() => go({ page: page - 1 })}>Newer</Button>
                            <span>Page {page} of {pages}</span>
                            <Button variant="secondary" disabled={page >= pages} onClick={() => go({ page: page + 1 })}>Older</Button>
                        </nav>
                    )}
                </>
            )}
            <Dialog open={!!open} onClose={() => setOpenId(null)} title={open ? `Order ${orderNumber(open)}` : ""}>
                {open && (
                    <>
                        <Status order={open} />
                        <ul className="mini-lines">
                            {open.items.map((i) => <li key={`${i.product}${i.packSize}`}><span>{i.quantity} × {i.name}<span className="muted">{packLabel(i.packSize)}</span></span><span>{money(i.price * i.quantity)}</span></li>)}
                        </ul>
                        <dl className="facts">
                            <PriceLines price={open} cod={isCod(open)} />
                            <div><dt>Total</dt><dd>{money(open.total)}</dd></div>
                            {open.payment?.paymentId && <div><dt>Razorpay payment</dt><dd>{open.payment.paymentId}</dd></div>}
                            {open.payment?.lastError && <div><dt>Last payment error</dt><dd>{open.payment.lastError}</dd></div>}
                        </dl>
                        {open.refunds.map((r) => <Notice key={r.paymentId} tone={r.status === "FAILED" ? "bad" : "info"}>Refund {r.status.toLowerCase()} for {r.paymentId}. {r.reason}. {r.lastError}</Notice>)}
                        {open.shippingAddress ? <Address address={open.shippingAddress} /> : <p className="muted">No delivery address.</p>}
                        <Steps order={open} />
                    </>
                )}
            </Dialog>
        </>
    );
}

function Steps({ order }) {
    const queryClient = useQueryClient();
    const toast = useToast();
    const update = useMutation({
        mutationFn: (status) => api.patch(`/admin/orders/${order._id}/status`, { status }),
        onSuccess: ({ order: o }) => toast(`Order ${orderNumber(o)} is now ${o.status.toLowerCase()}`),
        onError: (error) => toast(error.message, { tone: "bad" }),
        onSettled: () => Promise.all([
            queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
            queryClient.invalidateQueries({ queryKey: ["orders"] })
        ])
    });
    const steps = nextSteps(order);
    if (!steps.length) return null;
    return (
        <div className="row-actions">
            {steps.map(([status, label]) => (
                <Button key={status} variant="secondary" className="btn-small" busy={update.isPending && update.variables === status}
                    disabled={update.isPending} onClick={() => update.mutate(status)}>{label}</Button>
            ))}
        </div>
    );
}
