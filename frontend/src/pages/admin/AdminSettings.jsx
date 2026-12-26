import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import { Button, ErrorState, Field, Loading, Notice, useToast } from "../../components/ui";
import { useAdminAction } from "./shared";

export default function AdminSettings() {
    const { data, error, isPending, refetch } = useQuery({ queryKey: ["admin", "settings"], queryFn: async () => (await api.get("/admin/settings")).settings });
    if (isPending) return <Loading />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;
    return <SettingsForm initial={data} />;
}

function SettingsForm({ initial }) {
    const toast = useToast();
    const [form, setForm] = useState(initial);
    const [base, setBase] = useState(initial);
    // Changed by another admin: follow, but keep what is being edited here.
    if (base !== initial) {
        setBase(initial);
        setForm((f) => Object.fromEntries(Object.keys(initial).map((k) => [k, f[k] === base[k] ? initial[k] : f[k]])));
    }
    const save = useAdminAction(
        () => api.patch("/admin/settings", Object.fromEntries(Object.entries(form).map(([k, v]) => [k, typeof initial[k] === "number" ? Number(v) : v]))),
        ({ settings }) => { setForm(settings); toast("Saved. New orders use these settings."); }
    );
    const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
    const number = (key, props) => ({ type: "number", min: 0, step: "any", required: true, value: form[key], onChange: (e) => set(key, e.target.value), ...props });
    return (
        <>
            <div className="page-head"><h1>Settings</h1></div>
            <form className="settings" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(); }}>
                <fieldset className="address">
                    <legend>Delivery and discounts</legend>
                    <Field label="Delivery fee (₹)" {...number("deliveryFee")} />
                    <Field label="Free delivery from (₹)" {...number("freeDeliveryFrom")} hint="Value of the bars, before any coupon" />
                    <Field label="Discount for paying online (%)" {...number("prepaidDiscountPercent", { max: 90 })} />
                </fieldset>
                <fieldset className="address">
                    <legend>Cash on delivery</legend>
                    <label className="check full"><input type="checkbox" checked={form.codEnabled} onChange={(e) => set("codEnabled", e.target.checked)} />Offer cash on delivery</label>
                    <Field label="Extra fee (₹)" {...number("codFee")} />
                    <Field label="Largest order (₹)" {...number("codMaxTotal")} hint="0 means no limit" />
                </fieldset>
                <fieldset className="address">
                    <legend>Shop</legend>
                    <Field label="Message at the top of the shop (optional)" className="full" maxLength={200} value={form.announcement} onChange={(e) => set("announcement", e.target.value)} />
                    <Field label="Number of best sellers" {...number("bestSellerCount", { step: 1, max: 12 })} hint="The bars sold most in the last 90 days. 0 hides them." />
                    <Field label="Warn when stock is at or below" {...number("lowStockAt", { step: 1 })} />
                </fieldset>
                {save.error && <Notice tone="bad">{save.error.message}</Notice>}
                <div><Button type="submit" busy={save.isPending}>Save settings</Button></div>
            </form>
        </>
    );
}
