import { useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { useAuth } from "../auth";
import { CouponField } from "../components/CouponField";
import { PriceLines } from "../components/PriceLines";
import { PaymentButtons } from "../components/PaymentButtons";
import { ErrorState, Field, Loading, Notice } from "../components/ui";
import { useCart, useCouponQuote, useOrders, usePaymentMethods, useStoreOrder, useTitle } from "../hooks";
import { money, packLabel } from "../format";
import { pay } from "../razorpay";

const STATES = [
    "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
    "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
    "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
    "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
    "Uttar Pradesh", "Uttarakhand", "West Bengal"
];
const FIELDS = ["name", "phone", "line1", "line2", "city", "state", "pincode"];
const REQUIRED = {
    name: "Enter the name of the person receiving it",
    line1: "Enter the house number and street",
    city: "Enter the city",
    state: "Choose a state"
};

function validate(address) {
    const errors = {};
    for (const [field, message] of Object.entries(REQUIRED)) if (!address[field].trim()) errors[field] = message;
    if (!/^\d{10}$/.test(address.phone)) errors.phone = "Enter a 10-digit mobile number";
    if (!/^[1-9]\d{5}$/.test(address.pincode)) errors.pincode = "Enter a 6-digit PIN code";
    return errors;
}

export default function Checkout() {
    useTitle("Checkout");
    const cart = useCart();
    const orders = useOrders();
    const methods = usePaymentMethods();
    const { user } = useAuth();
    if (cart.isPending || methods.isPending || orders.isPending || !user) return <Loading />;
    if (cart.error) return <ErrorState error={cart.error} onRetry={cart.refetch} />;
    if (methods.error) return <ErrorState error={methods.error} onRetry={methods.refetch} />;
    // Start from the last address used. Without it (or if orders failed) the form is empty.
    const last = orders.data?.find((o) => o.shippingAddress)?.shippingAddress;
    const address = Object.fromEntries(FIELDS.map((f) => [f, last?.[f] || (f === "phone" ? user.phone : "")]));
    return <CheckoutForm cart={cart.data} methods={methods.data} initialAddress={address} />;
}

// crypto.randomUUID only exists on https and localhost.
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

function CheckoutForm({ cart: liveCart, methods, initialAddress }) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const storeOrder = useStoreOrder();
    const form = useRef(null);
    // One key per visit: a double click, or a retry after a lost reply, can't order twice.
    const [idempotencyKey] = useState(newKey);
    const [address, setAddress] = useState(initialAddress);
    const [couponCode, setCouponCode] = useState(null);
    const quote = useCouponQuote(couponCode);
    const [errors, setErrors] = useState({});

    // The order empties the cart, so keep showing what is being paid for.
    const [frozen, setFrozen] = useState(null);
    const { cart, pricing } = frozen || { cart: liveCart, pricing: (couponCode && quote.data?.pricing) || liveCart.pricing };
    const online = methods.includes("ONLINE");
    const cod = methods.includes("COD") && pricing.codAllowed;

    const place = useMutation({
        mutationFn: async (paymentMethod) => {
            const { order } = await api.post("/orders/checkout", {
                idempotencyKey,
                paymentMethod,
                ...(couponCode ? { couponCode } : {}),
                shippingAddress: Object.fromEntries(FIELDS.map((f) => [f, address[f].trim()]).filter(([, v]) => v))
            });
            storeOrder(order);
            // From here on the order exists, so whatever happens to the payment, it leads there.
            return { order, result: paymentMethod === "COD" ? null : await pay(order) };
        },
        onMutate: () => setFrozen({ cart, pricing }),
        onSuccess: ({ order, result }) => {
            if (result?.order) storeOrder(result.order);
            navigate(`/orders/${order._id}`, { replace: true, state: { justPlaced: true, message: result?.message } });
            queryClient.invalidateQueries({ queryKey: ["cart"] });
        },
        onError: () => { setFrozen(null); queryClient.invalidateQueries({ queryKey: ["cart"] }); }
    });

    const items = cart.cart?.items || [];
    if (!place.isPending && !place.isSuccess && (!items.length || cart.issues.length)) return <Navigate to="/cart" replace />;

    const submit = (paymentMethod) => {
        const found = validate(address);
        setErrors(found);
        const first = FIELDS.find((f) => found[f]);
        if (first) form.current.elements[first].focus();
        else if (!place.isPending) place.mutate(paymentMethod);
    };
    const field = (name, label, props = {}) => ({
        label, name, value: address[name], error: errors[name],
        onChange: (e) => {
            const value = props.digits ? e.target.value.replace(/\D/g, "").slice(0, props.digits) : e.target.value;
            setAddress((a) => ({ ...a, [name]: value }));
            setErrors((old) => ({ ...old, [name]: undefined }));
        },
        ...(props.digits ? { inputMode: "numeric" } : { maxLength: props.max })
    });

    return (
        <>
            <h1>Checkout</h1>
            <form ref={form} onSubmit={(e) => { e.preventDefault(); submit(online ? "ONLINE" : "COD"); }} noValidate className="split">
                <div className="stack-lg">
                    <fieldset className="address">
                        <legend>Delivery address</legend>
                        <Field {...field("name", "Full name", { max: 100 })} autoComplete="name" />
                        <Field {...field("phone", "Mobile number", { digits: 10 })} type="tel" autoComplete="tel-national" />
                        <Field {...field("line1", "House number and street", { max: 200 })} autoComplete="address-line1" className="full" />
                        <Field {...field("line2", "Area or landmark (optional)", { max: 200 })} autoComplete="address-line2" className="full" />
                        <Field {...field("pincode", "PIN code", { digits: 6 })} autoComplete="postal-code" />
                        <Field {...field("city", "City", { max: 100 })} autoComplete="address-level2" />
                        <Field {...field("state", "State")} as="select" autoComplete="address-level1" className="full">
                            <option value="">Choose a state</option>
                            {[...new Set([...STATES, ...(address.state ? [address.state] : [])])].map((s) => <option key={s}>{s}</option>)}
                        </Field>
                    </fieldset>
                </div>
                <aside className="summary">
                    <h2>Your order</h2>
                    <ul className="mini-lines">
                        {items.map((item) => {
                            const variant = item.product?.variants.find((v) => v.packSize === item.packSize);
                            return (
                                <li key={item._id}>
                                    <span>{item.quantity} × {item.product?.name}<span className="muted">{packLabel(item.packSize)}</span></span>
                                    <span>{variant && money(variant.price * item.quantity)}</span>
                                </li>
                            );
                        })}
                    </ul>
                    <CouponField code={couponCode} onChange={setCouponCode} error={quote.data?.couponError || quote.error?.message} />
                    <dl>
                        <PriceLines price={pricing} cod={!online} />
                        <div className="total"><dt>Total</dt><dd>{money(online ? pricing.onlineTotal : pricing.codTotal)}</dd></div>
                    </dl>
                    {!online && !cod && <Notice tone="bad">No payment method is available right now. Please try again later.</Notice>}
                    {place.error && <Notice tone="bad">{place.error.message}</Notice>}
                    <PaymentButtons online={online} cod={cod} pricing={pricing} busy={place.isPending && place.variables}
                        disabled={place.isPending || (!!couponCode && quote.isPending)} onCod={() => submit("COD")} />
                </aside>
            </form>
        </>
    );
}
