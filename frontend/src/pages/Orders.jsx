import { Link } from "react-router-dom";
import { Bar } from "../components/Bar";
import { Button, Empty, ErrorState, Loading, Status } from "../components/ui";
import { useOrders, useTitle } from "../hooks";
import { date, money, orderNumber } from "../format";

export default function Orders() {
    useTitle("Your orders");
    const { data, error, isPending, refetch } = useOrders();
    if (isPending) return <Loading label="Loading your orders" />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;
    if (!data.length) return <Empty title="No orders yet" action={<Button to="/">Browse the bars</Button>}>Your orders will show up here.</Empty>;
    return (
        <>
            <h1>Your orders</h1>
            <ul className="order-list">
                {data.map((order) => (
                    <li key={order._id}>
                        <Link to={`/orders/${order._id}`} className="order-row">
                            <div className="order-bars">{order.items.slice(0, 3).map((i) => <Bar key={`${i.product}${i.packSize}`} name={i.name} />)}</div>
                            <div className="order-what">
                                <strong>{order.items.map((i) => i.name).join(", ")}</strong>
                                <span className="muted">{date(order.createdAt)}, order {orderNumber(order)}</span>
                            </div>
                            <Status order={order} />
                            <strong className="order-total">{money(order.total)}</strong>
                        </Link>
                    </li>
                ))}
            </ul>
        </>
    );
}
