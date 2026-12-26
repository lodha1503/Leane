import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { token } from "./api";
import { useAuth } from "./auth";
import { useToast } from "./components/ui";
import { orderNumber } from "./format";

// What the API says changed -> the queries that show it. Queries on screen reload at once,
// the others when they are next needed.
const QUERIES = {
    products: ["products", "cart"],
    cart: ["cart"],
    orders: ["orders"],
    track: ["track"],
    shop: ["shop", "cart", "payment-methods", "products"],
    me: ["me"],
    admin: ["admin"]
};

let socket;
const watched = new Set();

// How often to ask anyway: rarely while live, `ms` when the connection is down.
export const poll = (ms) => (socket?.connected ? Math.max(ms, 5 * 60_000) : ms);

// For the public tracking page, which has no login to be recognised by.
export function useWatchOrder(id) {
    useEffect(() => {
        if (!id) return;
        watched.add(id);
        if (socket?.connected) socket.emit("watch", id);
    }, [id]);
}

export function LiveUpdates() {
    const queryClient = useQueryClient();
    const toast = useToast();
    const { signedIn } = useAuth();

    useEffect(() => {
        let stopped = false, own;
        const reload = (keys) => keys.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
        // Loaded separately, so it doesn't delay the first page.
        import("socket.io-client").then(({ io }) => {
            if (stopped) return;
            let connectedBefore = false;
            own = socket = io(import.meta.env.VITE_API_URL || "/", {
                path: "/api/live",
                transports: ["websocket", "polling"],
                tryAllTransports: true,
                auth: (send) => send({ token: token.get() }),
                reconnectionDelayMax: 30_000
            });
            own.on("connect", () => {
                watched.forEach((id) => own.emit("watch", id));
                // Whatever happened while we were away was not announced to us.
                if (connectedBefore) queryClient.invalidateQueries();
                connectedBefore = true;
            });
            own.on("changed", (topics) => reload([...new Set(topics.flatMap((t) => QUERIES[t] || []))]));
            own.on("news", ({ orderId, text }) =>
                toast(`Order ${orderNumber({ _id: orderId })}: ${text}`, { link: { to: `/orders/${orderId}/track`, label: "Track" } }));
        }).catch(() => {}); // without it, pages still reload on a timer
        return () => {
            stopped = true;
            own?.disconnect();
            if (socket === own) socket = undefined;
        };
    }, [signedIn, queryClient, toast]);
    return null;
}
