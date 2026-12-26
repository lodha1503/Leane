import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import { Address } from "../Order";
import { Button, ErrorState, Loading } from "../../components/ui";
import { date, isCod, money, orderNumber, packLabel } from "../../format";

export default function PackingSlip() {
    const { id } = useParams();
    const { data: order, error, isPending, refetch } = useQuery({ queryKey: ["admin", "orders", "one", id], queryFn: async () => (await api.get(`/admin/orders/${id}`)).order });
    if (isPending) return <Loading />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;
    return (
        <article className="slip">
            <div className="actions no-print">
                <Button onClick={() => window.print()}>Print</Button>
                <Button to={`/admin/orders?order=${id}`} variant="secondary">Back to the order</Button>
            </div>
            <div className="page-head"><span className="logo">LEANÉ</span><span>Order <strong>{orderNumber(order)}</strong>, {date(order.createdAt)}</span></div>
            <div className="slip-to">
                <div><h2>Deliver to</h2>{order.shippingAddress && <Address address={order.shippingAddress} />}</div>
                <div><h2>{isCod(order) ? "Collect cash" : "Prepaid"}</h2><p><strong>{isCod(order) ? money(order.total) : "Nothing to collect"}</strong></p></div>
            </div>
            <table>
                <thead><tr><th>Item</th><th>Pack</th><th className="num">Quantity</th></tr></thead>
                <tbody>{order.items.map((i) => <tr key={`${i.product}${i.packSize}`}><td>{i.name}</td><td>{packLabel(i.packSize)}</td><td className="num">{i.quantity}</td></tr>)}</tbody>
            </table>
            <p className="muted">This is a packing slip, not a tax invoice.</p>
        </article>
    );
}
