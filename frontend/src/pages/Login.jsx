import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { api, token } from "../api";
import { useAuth } from "../auth";
import { Button, Field, Notice, useToast } from "../components/ui";
import { useCartAction, useSecondsUntil, useTitle } from "../hooks";
import { takePendingAdd } from "../pendingAdd";

const RESEND_AFTER_MS = 30_000;

export default function Login() {
    useTitle("Log in");
    const { signedIn, signIn } = useAuth();
    const navigate = useNavigate();
    const toast = useToast();
    const add = useCartAction("add");
    const [params] = useSearchParams();
    const requested = params.get("next") || "/";
    // Only paths on this site.
    const next = /^\/(?![/\\])/.test(requested) ? requested : "/";

    const [phone, setPhone] = useState("");
    const [otp, setOtp] = useState("");
    const [sent, setSent] = useState(null); // { at, devOtp }
    const wait = useSecondsUntil(sent?.resendAt);

    const send = useMutation({
        mutationFn: () => api.post("/auth/send-otp", { phone }),
        onSuccess: (data) => { setOtp(""); verify.reset(); setSent({ resendAt: Date.now() + RESEND_AFTER_MS, devOtp: data.devOtp }); }
    });
    const verify = useMutation({
        mutationFn: () => api.post("/auth/verify-otp", { phone, otp }),
        onSuccess: async (data) => {
            // Fill the cart before the rest of the site sees the login and loads it.
            token.set(data.token);
            const line = takePendingAdd();
            if (line) await add.mutateAsync(line).catch((error) => toast(error.message, { tone: "bad" }));
            signIn(data);
            navigate(next, { replace: true });
        }
    });

    if (signedIn && !verify.isSuccess && !verify.isPending) return <Navigate to={next} replace />;

    const submit = (mutation) => (e) => { e.preventDefault(); if (!mutation.isPending) mutation.mutate(); };
    const digits = (max, set) => (e) => set(e.target.value.replace(/\D/g, "").slice(0, max));

    return (
        <section className="narrow">
            {!sent ? (
                <form onSubmit={submit(send)}>
                    <h1>Log in or sign up</h1>
                    <p className="lead">We'll text you a 6-digit code. New numbers get an account automatically.</p>
                    <Field label="Mobile number" type="tel" inputMode="numeric" autoComplete="tel-national" autoFocus
                        value={phone} onChange={digits(10, setPhone)} hint="10 digits, without +91" />
                    {send.error && <Notice tone="bad">{send.error.message}</Notice>}
                    <Button type="submit" variant="black" busy={send.isPending} disabled={phone.length !== 10}>Send code</Button>
                </form>
            ) : (
                <form onSubmit={submit(verify)}>
                    <h1>Enter your code</h1>
                    <p className="lead">Sent to +91 {phone}. <button type="button" className="link" onClick={() => setSent(null)}>Change number</button></p>
                    {sent.devOtp && (
                        <Notice>Development mode, no SMS sent. Your code is <button type="button" className="link" onClick={() => setOtp(sent.devOtp)}>{sent.devOtp}</button></Notice>
                    )}
                    <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" autoFocus className="otp"
                        value={otp} onChange={digits(6, setOtp)} />
                    {(verify.error || send.error) && <Notice tone="bad">{(verify.error || send.error).message}</Notice>}
                    <Button type="submit" variant="black" busy={verify.isPending || add.isPending} disabled={otp.length !== 6}>Log in</Button>
                    <Button variant="quiet" busy={send.isPending} disabled={wait > 0} onClick={() => send.mutate()}>
                        {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
                    </Button>
                </form>
            )}
        </section>
    );
}
