import { money } from "../format";

const METHODS = {
    UPI: ["UPI", "Google Pay, PhonePe or any UPI app"],
    CARD: ["Card", "Credit or debit card"],
    NETBANKING: ["Netbanking", "Pay from your bank's website"],
    WALLET: ["Wallet", "Pay from a mobile wallet"],
    EMI: ["EMI", "Pay in monthly instalments; banks set a minimum amount"],
    PAYLATER: ["Pay later", "Buy now and pay the provider later"],
    ONLINE: ["See every option", "Choose in the Razorpay window"],
    COD: ["Cash on delivery"]
};

// `available` comes from the API: only what the Razorpay account has switched on.
export function PaymentMethods({ available, value, onChange, pricing }) {
    return (
        <fieldset className="methods">
            <legend>Payment</legend>
            {pricing.prepaidOffer > 0 && available.length > 1 && <p className="saving">Save {money(pricing.prepaidOffer)} by paying online.</p>}
            {available.filter((key) => METHODS[key]).map((key) => (
                <label key={key} className="method">
                    <input type="radio" name="method" checked={value === key} onChange={() => onChange(key)} />
                    <span>
                        <strong>{METHODS[key][0]}</strong>
                        <span className="muted">{key === "COD" ? `Pay when it arrives${pricing.codFee ? `, ${money(pricing.codFee)} extra` : ""}` : METHODS[key][1]}</span>
                    </span>
                </label>
            ))}
        </fieldset>
    );
}
