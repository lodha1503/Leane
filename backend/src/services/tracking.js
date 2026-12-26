const LABELS = {
    IN_TRANSIT: "On the way",
    OUT_FOR_DELIVERY: "Out for delivery",
    ATTEMPTED: "Delivery attempted",
    DELAYED: "Delayed"
};

// Couriers whose tracking page opens from the number alone. For others the admin pastes a link.
const COURIERS = [
    [/delhivery/i, (n) => `https://www.delhivery.com/track-v2/package/${n}`],
    [/blue\s*dart/i, (n) => `https://www.bluedart.com/trackdartresultthirdparty?trackFor=0&trackNo=${n}`],
    [/x?press\s*bees/i, (n) => `https://www.xpressbees.com/shipment/tracking?awbNo=${n}`],
    [/shiprocket/i, (n) => `https://shiprocket.co/tracking/${n}`]
];
function courierLink({ courier, trackingNumber, trackingUrl } = {}) {
    if (trackingUrl) return trackingUrl;
    const known = trackingNumber && COURIERS.find(([name]) => name.test(courier || ""));
    return known ? known[1](encodeURIComponent(trackingNumber)) : undefined;
}

/*
 * What the tracking page shows. It is also given to people without a login, who only know
 * the order number and mobile number, so it has no street address and no payment details.
 */
function track(order) {
    const cod = order.paymentMethod === "COD";
    const s = order.shipment || {};
    const events = [
        { label: cod ? "Order confirmed" : "Order placed", at: order.createdAt },
        !cod && order.payment?.paidAt && { label: "Payment received", at: order.payment.paidAt },
        s.shippedAt && { label: "Shipped", note: s.courier ? `Handed to ${s.courier}` : undefined, at: s.shippedAt },
        ...(s.updates || []).map((u) => ({ label: LABELS[u.type], place: u.place, note: u.note, at: u.at })),
        s.deliveredAt && { label: "Delivered", at: s.deliveredAt },
        s.returnedAt && { label: "Returned to us", at: s.returnedAt },
        order.cancelledAt && { label: "Order cancelled", at: order.cancelledAt }
    ].filter(Boolean);
    const latest = order.status === "SHIPPED" ? (s.updates || []).at(-1) : undefined;
    return {
        id: order._id,
        number: String(order._id).slice(-8).toUpperCase(),
        status: order.status,
        paymentMethod: order.paymentMethod,
        latest: latest && LABELS[latest.type],
        outForDelivery: latest?.type === "OUT_FOR_DELIVERY",
        expectedAt: order.status === "SHIPPED" ? s.expectedAt : undefined,
        courier: s.courier,
        trackingNumber: s.trackingNumber,
        trackingUrl: courierLink(s),
        cashDue: cod && ["PLACED", "SHIPPED"].includes(order.status) ? order.total : undefined,
        city: order.shippingAddress?.city,
        items: order.items.map(({ name, packSize, quantity }) => ({ name, packSize, quantity })),
        // Newest first; the order above decides between equal times.
        events: events.map((e, i) => [e, i]).sort(([a, i], [b, j]) => b.at - a.at || j - i).map(([e]) => e)
    };
}

module.exports = { LABELS, track, UPDATE_TYPES: Object.keys(LABELS) };
