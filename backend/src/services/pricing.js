const config = require("../config");

const round = (rupees) => Math.round(rupees * 100) / 100;

/*
 * Everything that is added to or taken off the price of the goods.
 *   - free delivery depends on the goods alone, so a coupon never adds a delivery charge
 *   - the prepaid discount is a share of the goods after the coupon
 *   - discounts leave at least ₹1 to pay, the least Razorpay accepts
 * prepaidOffer is what paying online saves; COD orders keep it on record but don't get it.
 */
function price(subtotal, coupon) {
    const most = Math.max(0, subtotal - 1);
    let off = 0;
    if (coupon) {
        off = coupon.type === "FLAT" ? coupon.value : (subtotal * coupon.value) / 100;
        off = round(Math.min(off, coupon.maxDiscount || Infinity, most));
    }
    const prepaid = round(Math.min(((subtotal - off) * config.PREPAID_DISCOUNT_PERCENT) / 100, most - off));
    return {
        subtotal,
        deliveryFee: subtotal > 0 && subtotal < config.FREE_DELIVERY_FROM ? config.DELIVERY_FEE : 0,
        ...(coupon ? { coupon: { code: coupon.code, discount: off } } : {}),
        prepaidOffer: prepaid
    };
}

// What the customer pays online, or in cash. Works on an order or a result of price().
const onlineTotal = (o) =>
    round(o.subtotal - (o.coupon?.discount || 0) + (o.deliveryFee || 0) - (o.prepaidOffer || 0));
const codTotal = (o, codFee) => round(onlineTotal(o) + (o.prepaidOffer || 0) + codFee);

module.exports = { price, onlineTotal, codTotal, round };
