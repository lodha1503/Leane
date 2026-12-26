import { useParams } from "react-router-dom";
import { Address } from "./Order";
import { PriceLines } from "../components/PriceLines";
import { Button, Empty, ErrorState, Loading } from "../components/ui";
import { useOrder, useTitle } from "../hooks";
import { METHOD_LABEL, date, dateTime, hasReceipt, isCod, money, orderNumber, packLabel } from "../format";

const REFUND = { PENDING: "Being refunded", INITIATED: "Refund on its way", PROCESSED: "Refunded", FAILED: "Refund delayed" };

export default function Receipt() {
    const { id } = useParams();
    const { data: order, error, isPending, refetch } = useOrder(id);
    // The browser suggests the title as the name of the PDF.
    useTitle(order ? `Receipt ${orderNumber(order)}` : "Receipt");
    if (isPending) return <Loading />;
    if (error && !order) return <ErrorState error={error} onRetry={refetch} />;
    const back = <Button to={`/orders/${id}`} variant="secondary">Back to the order</Button>;
    if (!hasReceipt(order)) return <Empty title="No receipt for this order" action={back}>Nothing has been paid for it.</Empty>;

    const paidAt = order.payment?.paidAt;
    const refund = order.refunds.find((r) => r.paymentId === order.payment?.paymentId);
    return (
        <article className="slip">
            <div className="actions no-print">
                <Button onClick={() => window.print()}>Print or save as PDF</Button>
                {back}
            </div>
            <div className="page-head"><span className="logo">LEANÉ</span><h1 className="receipt-title">{paidAt ? "Receipt" : "Order receipt"}</h1></div>
            <div className="slip-to">
                <div><h2>Deliver to</h2>{order.shippingAddress && <Address address={order.shippingAddress} />}</div>
                <dl className="receipt-facts">
                    <div><dt>Order number</dt><dd>{orderNumber(order)}</dd></div>
                    <div><dt>Order date</dt><dd>{date(order.createdAt)}</dd></div>
                    <div><dt>Payment</dt><dd>{isCod(order) ? "Cash on delivery" : METHOD_LABEL[order.paymentMethod]}</dd></div>
                    {paidAt && <div><dt>Paid on</dt><dd>{dateTime(paidAt)}</dd></div>}
                    {order.payment?.paymentId && <div><dt>Payment ID</dt><dd>{order.payment.paymentId}</dd></div>}
                </dl>
            </div>
            <table>
                <thead><tr><th>Item</th><th className="num">Price</th><th className="num">Quantity</th><th className="num">Amount</th></tr></thead>
                <tbody>
                    {order.items.map((i) => (
                        <tr key={`${i.product}${i.packSize}`}>
                            <td>{i.name}<span className="muted receipt-pack">{packLabel(i.packSize)}</span></td>
                            <td className="num">{money(i.price)}</td>
                            <td className="num">{i.quantity}</td>
                            <td className="num">{money(i.price * i.quantity)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <dl className="receipt-facts receipt-total">
                <PriceLines price={order} cod={isCod(order)} />
                <div className="total"><dt>{paidAt ? "Total paid" : "To pay in cash"}</dt><dd>{money(order.total)}</dd></div>
                {refund && <div><dt>{REFUND[refund.status]}</dt><dd>{money(order.total)}</dd></div>}
            </dl>
            <p className="muted">Thank you for your order. This is a receipt, not a tax invoice.</p>
        </article>
    );
}
