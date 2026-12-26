import { Link } from "react-router-dom";
import { ProductArt } from "../components/Bar";
import { Quantity } from "../components/Quantity";
import { Button, Empty, ErrorState, Loading, Notice, useToast } from "../components/ui";
import { useCart, useCartAction, useTitle } from "../hooks";
import { money, packLabel, plural } from "../format";

function DeliveryNote({ pricing }) {
    if (!pricing.deliveryFee) return "Free delivery. Discounts are applied at checkout.";
    return `Delivery is ${money(pricing.deliveryFee)}. Add ${money(pricing.freeDeliveryFrom - pricing.subtotal)} more for free delivery.`;
}

export default function Cart() {
    useTitle("Cart");
    const toast = useToast();
    const { data, error, isPending, refetch } = useCart();
    const increase = useCartAction("increase");
    const decrease = useCartAction("decrease");
    const remove = useCartAction("remove");
    const busy = increase.isPending || decrease.isPending || remove.isPending;

    if (isPending) return <Loading label="Loading your cart" />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;

    const items = data.cart?.items || [];
    if (!items.length) {
        return <Empty title="Your cart is empty" action={<Button to="/">Browse the bars</Button>}>Bars you add will wait for you here.</Empty>;
    }

    const run = (action, item) => action.mutate({ itemId: item._id }, { onError: (e) => toast(e.message, { tone: "bad" }) });
    const issueFor = (item) => data.issues.find((i) => i.itemId === item._id);

    return (
        <>
            <h1>Cart</h1>
            <div className="split">
                <ul className="lines">
                    {items.map((item) => {
                        const { product } = item;
                        const variant = product?.variants.find((v) => v.packSize === item.packSize);
                        const issue = issueFor(item);
                        const name = product?.name || "Unavailable product";
                        return (
                            <li key={item._id} className="line">
                                {product && <ProductArt product={product} className="art-thumb" />}
                                <div className="line-main">
                                    {product?.isActive ? <Link to={`/products/${product._id}`} className="line-name">{name}</Link> : <span className="line-name">{name}</span>}
                                    <span className="muted">{packLabel(item.packSize)}{variant && `, ${money(variant.price)}`}</span>
                                    {issue && <span className="line-issue">{issue.message}</span>}
                                </div>
                                {variant && product.isActive && (
                                    <Quantity value={item.quantity} max={variant.stock} disabled={busy} label={name}
                                        onChange={(n) => run(n > item.quantity ? increase : decrease, item)} />
                                )}
                                <strong className="line-price">{variant && product.isActive ? money(variant.price * item.quantity) : ""}</strong>
                                <button type="button" className="link line-remove" disabled={busy} onClick={() => run(remove, item)}>Remove<span className="sr"> {name}</span></button>
                            </li>
                        );
                    })}
                </ul>
                <aside className="summary">
                    <h2>Summary</h2>
                    <dl>
                        <div className="total"><dt>{plural(data.totalItems, "item")}</dt><dd>{money(data.subtotal)}</dd></div>
                    </dl>
                    {data.issues.length > 0
                        ? <Notice tone="bad">Lower or remove the marked items to continue.</Notice>
                        : <p className="muted"><DeliveryNote pricing={data.pricing} /></p>}
                    {data.issues.length > 0 ? <Button disabled>Checkout</Button> : <Button to="/checkout">Checkout</Button>}
                </aside>
            </div>
        </>
    );
}
