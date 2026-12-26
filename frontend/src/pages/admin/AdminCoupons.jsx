import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api";
import { Button, Dialog, Empty, ErrorState, Field, Loading, Notice, useToast } from "../../components/ui";
import { date, money } from "../../format";

const KEY = ["admin", "coupons"];

const describe = (c) => (c.type === "FLAT" ? `${money(c.value)} off` : `${c.value}% off${c.maxDiscount ? `, up to ${money(c.maxDiscount)}` : ""}`);
const rules = (c) => [
    c.minSubtotal > 0 && `Orders from ${money(c.minSubtotal)}`,
    c.firstOrderOnly && "First order only",
    `${c.perUserLimit} per customer`
].filter(Boolean).join(", ");
const state = (c) => {
    if (!c.isActive) return ["Off", "plain"];
    if (c.expiresAt && new Date(c.expiresAt) <= new Date()) return ["Expired", "bad"];
    if (c.maxUses && c.used >= c.maxUses) return ["Used up", "bad"];
    return ["Active", "good"];
};

export default function AdminCoupons() {
    const { data, error, isPending, refetch } = useQuery({ queryKey: KEY, queryFn: async () => (await api.get("/admin/coupons")).coupons });
    const [adding, setAdding] = useState(false);
    const toast = useToast();
    const queryClient = useQueryClient();
    const toggle = useMutation({
        mutationFn: (c) => api.patch(`/admin/coupons/${c._id}`, { isActive: !c.isActive }),
        onError: (e) => toast(e.message, { tone: "bad" }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: KEY })
    });
    if (isPending) return <Loading />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;
    return (
        <>
            <div className="page-head"><h1>Coupons</h1><Button onClick={() => setAdding(true)}>Add coupon</Button></div>
            {!data.length ? <Empty title="No coupons yet">Add a code and customers can enter it at checkout.</Empty> : (
                <div className="table-scroll">
                    <table>
                        <thead><tr><th>Code</th><th>Discount</th><th>Rules</th><th>Expires</th><th className="num">Used</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
                        <tbody>
                            {data.map((c) => {
                                const [label, tone] = state(c);
                                return (
                                    <tr key={c._id}>
                                        <td><strong>{c.code}</strong></td>
                                        <td>{describe(c)}</td>
                                        <td>{rules(c)}</td>
                                        <td>{c.expiresAt ? date(c.expiresAt) : "Never"}</td>
                                        <td className="num">{c.used}{c.maxUses ? ` of ${c.maxUses}` : ""}</td>
                                        <td><span className={`status status-${tone}`}>{label}</span></td>
                                        <td><Button variant="secondary" className="btn-small" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>{c.isActive ? "Turn off" : "Turn on"}<span className="sr"> {c.code}</span></Button></td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            <Dialog wide open={adding} onClose={() => setAdding(false)} title="Add coupon">
                <CouponForm onSaved={() => setAdding(false)} />
            </Dialog>
        </>
    );
}

function CouponForm({ onSaved }) {
    const toast = useToast();
    const queryClient = useQueryClient();
    const [form, setForm] = useState({
        code: "", type: "PERCENT", value: "", maxDiscount: "", minSubtotal: "", maxUses: "", perUserLimit: "1", expires: "", firstOrderOnly: false
    });
    const percent = form.type === "PERCENT";
    const save = useMutation({
        mutationFn: () => {
            const optional = (key) => (form[key] === "" ? {} : { [key]: Number(form[key]) });
            return api.post("/admin/coupons", {
                code: form.code.trim(),
                type: form.type,
                value: Number(form.value),
                ...(percent ? optional("maxDiscount") : {}),
                ...optional("minSubtotal"),
                ...optional("maxUses"),
                ...optional("perUserLimit"),
                firstOrderOnly: form.firstOrderOnly,
                // Valid through the end of the chosen day.
                ...(form.expires ? { expiresAt: new Date(`${form.expires}T23:59:59`).toISOString() } : {})
            });
        },
        onSuccess: ({ coupon }) => {
            queryClient.invalidateQueries({ queryKey: KEY });
            toast(`Coupon ${coupon.code} is live`);
            onSaved();
        }
    });
    const bind = (key) => ({ value: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })) });
    return (
        <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(); }}>
            <Field label="Code" required minLength={3} maxLength={20} pattern="[A-Za-z0-9]+" title="Letters and digits only" autoComplete="off" className="full" {...bind("code")} hint="3 to 20 letters or digits, such as WELCOME10" />
            <Field label="Type" as="select" {...bind("type")}><option value="PERCENT">Percent off</option><option value="FLAT">Rupees off</option></Field>
            <Field label={percent ? "Percent off" : "Rupees off (₹)"} type="number" min="1" max={percent ? 100 : undefined} step="any" required {...bind("value")} />
            {percent && <Field label="Most it can take off (₹, optional)" type="number" min="1" step="any" {...bind("maxDiscount")} />}
            <Field label="Smallest order (₹, optional)" type="number" min="0" step="any" {...bind("minSubtotal")} />
            <Field label="Total uses (optional)" type="number" min="1" step="1" {...bind("maxUses")} />
            <Field label="Uses per customer" type="number" min="1" step="1" required {...bind("perUserLimit")} />
            <Field label="Last day (optional)" type="date" {...bind("expires")} />
            <label className="check full"><input type="checkbox" checked={form.firstOrderOnly} onChange={(e) => setForm((f) => ({ ...f, firstOrderOnly: e.target.checked }))} />Only for a customer's first order</label>
            {save.error && <div className="full"><Notice tone="bad">{save.error.message}</Notice></div>}
            <div className="full"><Button type="submit" busy={save.isPending}>Add coupon</Button></div>
        </form>
    );
}
