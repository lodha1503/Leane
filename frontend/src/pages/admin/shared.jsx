import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api";
import { poll } from "../../live";
import { Button, useToast } from "../../components/ui";

export const useTodo = () =>
    useQuery({ queryKey: ["admin", "todo"], queryFn: () => api.get("/admin/todo"), refetchInterval: () => poll(30_000) });

// Every change in the admin can move the dashboard, the lists and the shop.
export function useAdminAction(mutationFn, onSuccess) {
    const queryClient = useQueryClient();
    const toast = useToast();
    return useMutation({
        mutationFn,
        onSuccess: (...args) => onSuccess?.(...args),
        onError: (error) => toast(error.message, { tone: "bad" }),
        onSettled: () => Promise.all(["admin", "orders", "products", "shop", "cart", "payment-methods"]
            .map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    });
}

export const Pager = ({ page, total, onPage }) => {
    const pages = Math.ceil(total / 50); // page size of the API
    return pages > 1 && (
        <nav className="pager" aria-label="Pages">
            <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
            <span>Page {page} of {pages}</span>
            <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
        </nav>
    );
};
