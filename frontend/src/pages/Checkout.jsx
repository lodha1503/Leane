import { useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { useAuth } from "../auth";
import { CouponField } from "../components/CouponField";
import { PriceLines } from "../components/PriceLines";
import { PaymentMethods } from "../components/PaymentMethods";
import { Button, ErrorState, Field, Loading, Notice } from "../components/ui";
import { useCart, useCouponQuote, useOrders, usePaymentMethods, useStoreOrder, useTitle } from "../hooks";
import { money, packLabel } from "../format";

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

function CheckoutForm({ cart, methods, initialAddress }) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const storeOrder = useStoreOrder();
    const form = useRef(null);
    // One key per visit: a double click, or a retry after a lost reply, can't order twice.
    const [idempotencyKey] = useState(newKey);
    const [address, setAddress] = useState(initialAddress);
    const [method, setMethod] = useState(methods[0]);
    const [couponCode, setCouponCode] = useState(null);
    const quote = useCouponQuote(couponCode);
    const [errors, setErrors] = useState({});

    const place = useMutation({
        mutationFn: () => api.post("/orders/checkout", {
            idempotencyKey,
            paymentMethod: method,
            ...(couponCode ? { couponCode } : {}),
            shippingAddress: Object.fromEntries(FIELDS.map((f) => [f, address[f].trim()]).filter(([, v]) => v))
        }),
        onSuccess: ({ order }) => {
            storeOrder(order);
            // The order page takes the payment, so paying now and paying later are the same thing.
            navigate(`/orders/${order._id}`, { replace: true, state: { justPlaced: true } });
            queryClient.invalidateQueries({ queryKey: ["cart"] });
        },
        onError: () => queryClient.invalidateQueries({ queryKey: ["cart"] })
    });

    const items = cart.cart?.items || [];
    if (!place.isPending && !place.isSuccess && (!items.length || cart.issues.length)) return <Navigate to="/cart" replace />;

    const submit = (e) => {
        e.preventDefault();
        const found = validate(address);
        setErrors(found);
        const first = FIELDS.find((f) => found[f]);
        if (first) form.current.elements[first].focus();
        else if (!place.isPending) place.mutate();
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

    const cod = method === "COD";
    const pricing = (couponCode && quote.data?.pricing) || cart.pricing;
    const total = cod ? pricing.codTotal : pricing.onlineTotal;
    return (
        <>
            <h1>Checkout</h1>
            <form ref={form} onSubmit={submit} noValidate className="split">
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
                    <PaymentMethods available={methods} value={method} onChange={setMethod} pricing={pricing} />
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
                        <PriceLines price={pricing} cod={cod} />
                        <div className="total"><dt>Total</dt><dd>{money(total)}</dd></div>
                    </dl>
                    {place.error && <Notice tone="bad">{place.error.message}</Notice>}
                    <Button type="submit" busy={place.isPending} disabled={!!couponCode && quote.isPending}>{cod ? "Place order" : `Pay ${money(total)}`}</Button>
                    {!cod && <p className="muted">We hold your bars while you pay.</p>}
                </aside>
            </form>
        </>
    );
}
