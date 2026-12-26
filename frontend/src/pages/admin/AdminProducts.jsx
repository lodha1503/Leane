import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api";
import { ProductArt } from "../../components/Bar";
import { Button, Dialog, Empty, ErrorState, Field, Loading, Notice, useToast } from "../../components/ui";
import { money, packLabel } from "../../format";
import { useSynced } from "../../hooks";

const KEY = ["admin", "products"];

// Every change here also changes the shop.
function useProductMutation(mutationFn, onSuccess) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn,
        onSuccess,
        onSettled: () => Promise.all([
            queryClient.invalidateQueries({ queryKey: KEY }),
            queryClient.invalidateQueries({ queryKey: ["products"] })
        ])
    });
}

export default function AdminProducts() {
    const { data, error, isPending, refetch } = useQuery({ queryKey: KEY, queryFn: async () => (await api.get("/admin/products")).products });
    // "new" or a product id. In the address, so the dashboard can link to a product.
    const [params, setParams] = useSearchParams();
    const editing = params.get("edit");
    const setEditing = (id) => setParams(id ? { edit: id } : {}, { replace: true });
    if (isPending) return <Loading />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;
    const product = data.find((p) => p._id === editing);
    return (
        <>
            <div className="page-head"><h1>Products and stock</h1><Button onClick={() => setEditing("new")}>Add product</Button></div>
            {!data.length ? <Empty title="No products yet">Add your first bar to open the shop.</Empty> : (
                <ul className="admin-products">
                    {data.map((p) => (
                        <li key={p._id}>
                            <ProductArt product={p} className="art-thumb" />
                            <div>
                                <strong>{p.name}</strong>{!p.isActive && <span className="status status-plain">Hidden</span>}
                                <ul className="stock">
                                    {p.variants.map((v) => (
                                        <li key={v.packSize} className={v.stock === 0 ? "stock-none" : ""}>{packLabel(v.packSize)}, {money(v.price)}: <strong>{v.stock ? `${v.stock} in stock` : "sold out"}</strong></li>
                                    ))}
                                </ul>
                            </div>
                            <Button variant="secondary" className="btn-small" onClick={() => setEditing(p._id)}>Edit<span className="sr"> {p.name}</span></Button>
                        </li>
                    ))}
                </ul>
            )}
            <Dialog wide open={!!editing} onClose={() => setEditing(null)} title={product ? product.name : "Add product"}>
                {editing === "new" && <ProductForm onSaved={(p) => setEditing(p._id)} />}
                {product && (
                    <>
                        <ProductForm key={product._id} product={product} />
                        <Variants product={product} />
                    </>
                )}
            </Dialog>
        </>
    );
}

function ProductForm({ product, onSaved }) {
    const toast = useToast();
    const [form, setForm] = useState(() => ({
        name: product?.name || "",
        description: product?.description || "",
        proteinPerBarGrams: product?.proteinPerBarGrams ?? "",
        price: product?.price ?? "",
        stock: "",
        images: (product?.images || []).join("\n"),
        isActive: product?.isActive ?? true
    }));
    const save = useProductMutation(() => {
        const body = {
            name: form.name.trim(),
            description: form.description.trim(),
            proteinPerBarGrams: Number(form.proteinPerBarGrams),
            price: Number(form.price),
            images: form.images.split("\n").map((s) => s.trim()).filter(Boolean),
            isActive: form.isActive
        };
        return product
            ? api.patch(`/admin/products/${product._id}`, body)
            : api.post("/admin/products", { ...body, variants: [{ packSize: 1, price: body.price, stock: Number(form.stock) || 0 }] });
    }, (result) => {
        toast(product ? "Product saved" : "Product added. You can add more pack sizes now.");
        onSaved?.(result.product);
    });
    const bind = (key) => ({ value: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })) });

    return (
        <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(); }}>
            <Field label="Name" required className="full" {...bind("name")} />
            <Field label="Description" as="textarea" rows={2} required className="full" {...bind("description")} />
            <Field label="Protein per bar (g)" type="number" min="0" step="any" required {...bind("proteinPerBarGrams")} />
            <Field label={product ? "Listed price (₹)" : "Price of a single bar (₹)"} type="number" min="0" step="0.01" required {...bind("price")}
                hint={product ? "Customers pay the pack prices below" : undefined} />
            {!product && <Field label="Single bars in stock" type="number" min="0" step="1" {...bind("stock")} />}
            <Field label="Photo links, one per line (optional)" as="textarea" rows={2} className="full" {...bind("images")}
                hint="Without a photo, the shop shows a drawn wrapper in the flavour's colour." />
            <label className="check full"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />Show in the shop</label>
            {save.error && <div className="full"><Notice tone="bad">{save.error.message}</Notice></div>}
            <div className="full"><Button type="submit" busy={save.isPending}>{product ? "Save details" : "Add product"}</Button></div>
        </form>
    );
}

function Variants({ product }) {
    return (
        <section className="variants">
            <h3>Pack sizes and stock</h3>
            <p className="muted">Enter what changed, not the new total: 50 for a delivery, -3 for damaged packs. That stays correct while customers are buying.</p>
            {[...product.variants].sort((a, b) => a.packSize - b.packSize).map((v) => <VariantRow key={v.packSize} productId={product._id} variant={v} />)}
            <VariantRow key={`new${product.variants.length}`} productId={product._id} />
        </section>
    );
}

function VariantRow({ productId, variant }) {
    const toast = useToast();
    const [size, setSize] = useState("");
    const [price, setPrice] = useSynced(variant?.price ?? "");
    const [change, setChange] = useState("");
    const save = useProductMutation(
        () => api.patch(`/admin/products/${productId}/variants/${variant?.packSize ?? Number(size)}`, {
            // Only send a price that was edited, so this can't undo someone else's change.
            ...(variant && Number(price) === variant.price ? {} : { price: Number(price) }),
            stockChange: Number(change) || 0
        }),
        () => { setChange(""); toast(variant ? `${packLabel(variant.packSize)} updated` : "Pack size added"); }
    );
    const unchanged = variant && Number(price) === variant.price && !Number(change);
    return (
        <form className="variant" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(); }}>
            {variant
                ? <div className="variant-name"><strong>{packLabel(variant.packSize)}</strong><span className="muted">{variant.stock} in stock</span></div>
                : <Field label="New pack size" type="number" min="1" step="1" required value={size} onChange={(e) => setSize(e.target.value)} />}
            <Field label="Price (₹)" type="number" min="0" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} />
            <Field label={variant ? "Stock change" : "Stock"} type="number" step="1" min={variant ? undefined : 0} placeholder="0" value={change} onChange={(e) => setChange(e.target.value)} />
            <Button type="submit" variant="secondary" busy={save.isPending} disabled={unchanged}>{variant ? "Save" : "Add"}</Button>
            {save.error && <Notice tone="bad">{save.error.message}</Notice>}
        </form>
    );
}
