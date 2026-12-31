import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useAuth } from "./auth";
import { awaitsPayment } from "./format";
import { poll } from "./live";

export const useProducts = () =>
    useQuery({ queryKey: ["products"], queryFn: async () => (await api.get("/products")).product });

// Coming from the shop, the page shows what the list already knows while the latest is fetched.
export function useProduct(id) {
    const queryClient = useQueryClient();
    return useQuery({
        queryKey: ["products", id],
        queryFn: async () => (await api.get(`/products/${id}`)).product,
        placeholderData: () => queryClient.getQueryData(["products"])?.find((p) => p._id === id)
    });
}

// /cart/total returns the cart with its products, the subtotal and any stock problems.
export function useCart() {
    const { signedIn } = useAuth();
    return useQuery({ queryKey: ["cart"], queryFn: () => api.get("/cart/total"), enabled: signedIn });
}

// The cart's price with a coupon. Under ["cart"], so it follows every cart change.
export const useCouponQuote = (code) =>
    useQuery({
        queryKey: ["cart", "coupon", code],
        queryFn: () => api.get(`/cart/total?coupon=${encodeURIComponent(code)}`),
        enabled: !!code
    });

export const usePaymentMethods = () =>
    useQuery({ queryKey: ["payment-methods"], queryFn: async () => (await api.get("/payments/methods")).methods, staleTime: 5 * 60_000 });

export function useCartAction(action) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (body) => api.post(`/cart/${action}`, body),
        // Also after an error: it usually means our view of the stock is out of date.
        onSettled: async () => {
            // A first load still under way may have read the cart before this change, and
            // invalidating alone would keep waiting for that old answer. Drop it first.
            await queryClient.cancelQueries({ queryKey: ["cart"] });
            await queryClient.invalidateQueries({ queryKey: ["cart"] });
        }
    });
}

export const useOrders = () =>
    useQuery({ queryKey: ["orders"], queryFn: async () => (await api.get("/orders")).orders });

export const useOrder = (id) =>
    useQuery({
        queryKey: ["orders", id],
        queryFn: async () => (await api.get(`/orders/${id}`)).order,
        // While payment is open, the webhook or the expiry job can change it any time.
        refetchInterval: (query) => (query.state.data && awaitsPayment(query.state.data) ? poll(8000) : false)
    });

export function useStoreOrder() {
    const queryClient = useQueryClient();
    return (order) => {
        queryClient.setQueryData(["orders", order._id], order);
        queryClient.invalidateQueries({ queryKey: ["orders"], exact: true });
        queryClient.invalidateQueries({ queryKey: ["products"] });
    };
}

export function useSecondsUntil(when) {
    const left = () => (when ? Math.max(0, Math.ceil((new Date(when) - Date.now()) / 1000)) : null);
    const [seconds, setSeconds] = useState(left);
    useEffect(() => {
        setSeconds(left());
        if (!when) return;
        const timer = setInterval(() => setSeconds(left()), 1000);
        return () => clearInterval(timer);
    }, [when]);
    return seconds;
}

// Form state that starts from saved data. If the saved value changes elsewhere, the field
// follows, unless it was edited here.
export function useSynced(saved) {
    const [base, setBase] = useState(saved);
    const [value, setValue] = useState(saved);
    if (!Object.is(base, saved)) {
        setBase(saved);
        if (String(value) === String(base)) setValue(saved);
    }
    return [value, setValue];
}

export function useTitle(title) {
    useEffect(() => { document.title = title ? `${title} | Leané` : "Leané protein bars"; }, [title]);
}
