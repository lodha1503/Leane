import { money } from "../format";

// The lines between the goods and the total. `price` is an order or a cart's pricing.
export function PriceLines({ price, cod }) {
    return (
        <>
            <div><dt>Subtotal</dt><dd>{money(price.subtotal)}</dd></div>
            {price.coupon?.discount > 0 && <div className="saving"><dt>Coupon {price.coupon.code}</dt><dd>−{money(price.coupon.discount)}</dd></div>}
            <div><dt>Delivery</dt><dd>{price.deliveryFee > 0 ? money(price.deliveryFee) : "Free"}</dd></div>
            {!cod && price.prepaidOffer > 0 && <div className="saving"><dt>Online payment discount</dt><dd>−{money(price.prepaidOffer)}</dd></div>}
            {cod && price.codFee > 0 && <div><dt>Cash on delivery fee</dt><dd>{money(price.codFee)}</dd></div>}
        </>
    );
}
