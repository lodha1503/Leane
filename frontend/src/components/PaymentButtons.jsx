import { money } from "../format";
import { Button } from "./ui";

// Razorpay's window lists every way to pay online. It can't do cash, so that is a button here.
export function PaymentButtons({ online, cod, pricing, busy, disabled, onCod }) {
    return (
        <div className="pay-buttons">
            {online && <Button type="submit" busy={busy === "ONLINE"} disabled={disabled}>Pay online, {money(pricing.onlineTotal)}</Button>}
            {online && <p className="muted">UPI, cards, netbanking, wallets and more.{pricing.prepaidOffer > 0 && ` You save ${money(pricing.prepaidOffer)} by paying online.`}</p>}
            {cod && <Button type="button" variant={online ? "secondary" : "primary"} busy={busy === "COD"} disabled={disabled} onClick={onCod}>Cash on delivery, {money(pricing.codTotal)}</Button>}
        </div>
    );
}
