import { money } from "../format";

export function PaymentMethods({ value, onChange, codFee }) {
    const methods = [
        ["UPI", "UPI", "Google Pay, PhonePe or any UPI app"],
        ["ONLINE", "Card, netbanking and more", "Every method Razorpay offers"],
        ["COD", "Cash on delivery", `Pay when it arrives, ${money(codFee)} extra`]
    ];
    return (
        <fieldset className="methods">
            <legend>Payment</legend>
            {methods.map(([key, title, note]) => (
                <label key={key} className="method">
                    <input type="radio" name="method" checked={value === key} onChange={() => onChange(key)} />
                    <span><strong>{title}</strong><span className="muted">{note}</span></span>
                </label>
            ))}
        </fieldset>
    );
}
