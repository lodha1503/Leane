import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../api";
import { Button } from "./ui";

// Sits inside the checkout form, so it must not submit that form itself.
export function CouponField({ code, onChange, error }) {
    const id = useId();
    const [text, setText] = useState("");
    const apply = useMutation({
        mutationFn: async (value) => {
            const result = await api.get(`/cart/total?coupon=${encodeURIComponent(value)}`);
            if (result.couponError) throw new Error(result.couponError);
            return result.pricing.coupon.code;
        },
        onSuccess: (applied) => { onChange(applied); setText(""); }
    });
    const submit = () => { if (text.trim() && !apply.isPending) apply.mutate(text.trim()); };
    const problem = apply.error?.message || error;

    return (
        <div className="coupon">
            {code ? (
                <p>Coupon <strong>{code}</strong> <button type="button" className="link" onClick={() => { apply.reset(); onChange(null); }}>Remove</button></p>
            ) : (
                <>
                    <label htmlFor={id}>Coupon code</label>
                    <div className="coupon-row">
                        <input id={id} value={text} maxLength={20} autoComplete="off" autoCapitalize="characters"
                            aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-note` : undefined}
                            onChange={(e) => { setText(e.target.value.toUpperCase()); apply.reset(); }}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} />
                        <Button variant="secondary" busy={apply.isPending} disabled={!text.trim()} onClick={submit}>Apply</Button>
                    </div>
                </>
            )}
            {problem && <p id={`${id}-note`} className="field-error" role="alert">{problem}</p>}
        </div>
    );
}
