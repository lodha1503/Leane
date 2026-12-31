import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { loginPath, useAuth } from "../auth";
import { ProductArt, flavour } from "../components/Bar";
import { Nutrition } from "../components/Nutrition";
import { flyToCart, tilt } from "../components/motion";
import { Quantity } from "../components/Quantity";
import { Button, ErrorState, Loading, useToast } from "../components/ui";
import { useCartAction, useProduct, useTitle } from "../hooks";
import { money, packLabel } from "../format";
import { packFor } from "../packs";
import { savePendingAdd } from "../pendingAdd";

const LOW_STOCK = 5;

export default function Product() {
    const { id } = useParams();
    const { data: product, error, isPending, refetch } = useProduct(id);
    useTitle(product?.name);
    if (isPending) return <Loading />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;
    return <Details key={product._id} product={product} />;
}

function Details({ product }) {
    const navigate = useNavigate();
    const toast = useToast();
    const { signedIn } = useAuth();
    const add = useCartAction("add");
    const page = useRef(null);
    const variants = [...product.variants].sort((a, b) => a.packSize - b.packSize);
    const [size, setSize] = useState(() => (variants.find((v) => v.stock > 0) || variants[0])?.packSize);
    const [quantity, setQuantity] = useState(1);
    const variant = variants.find((v) => v.packSize === size);
    const single = variants.find((v) => v.packSize === 1);

    const info = packFor(product.name);
    const { dark } = info || flavour(product.name); // buttons and choices take the flavour's colour

    // Stock may have dropped since the quantity was chosen.
    const amount = Math.max(1, Math.min(quantity, variant?.stock || 1));

    const addToCart = () => {
        const line = { productId: product._id, packSize: size, quantity: amount };
        if (!signedIn) {
            savePendingAdd(line);
            navigate(loginPath("/cart"));
            return;
        }
        add.mutate(line, {
            onSuccess: () => {
                flyToCart(page.current?.querySelector(".art-large"));
                toast(`${product.name} added to your cart`, { link: { to: "/cart", label: "View cart" } });
            },
            onError: (error) => toast(error.message, { tone: "bad" })
        });
    };

    return (
        <article className="product" ref={page} style={{ "--brand": dark, "--brand-dark": `color-mix(in srgb, ${dark} 80%, black)` }}>
            <ProductArt product={product} pack={size} className="art-large" large style={{ viewTransitionName: "pack" }} {...tilt} />
            <div className="product-info">
                <Link to="/" viewTransition className="back">All bars</Link>
                {product.bestSeller && <span className="best-badge">Best seller</span>}
                <h1>{product.name}</h1>
                <p className="lead">{product.description}</p>
                <p className="protein"><strong>{product.proteinPerBarGrams} g</strong> protein per bar</p>

                {variant ? (
                    <>
                        <fieldset className="packs">
                            <legend>Pack size</legend>
                            {variants.map((v) => {
                                const saving = single && v.packSize > 1 ? single.price * v.packSize - v.price : 0;
                                return (
                                    <label key={v.packSize} className={`pack ${v.stock ? "" : "pack-out"}`}>
                                        <input type="radio" name="pack" checked={v.packSize === size} disabled={!v.stock}
                                            onChange={() => { setSize(v.packSize); setQuantity(1); }} />
                                        <span className="pack-name">{packLabel(v.packSize)}</span>
                                        <span className="pack-note">
                                            {!v.stock ? "Sold out"
                                                : v.packSize > 1 ? `${money(v.price / v.packSize)} a bar${saving > 0 ? `, save ${money(saving)}` : ""}`
                                                : ""}
                                        </span>
                                        <span className="pack-price">{money(v.price)}</span>
                                    </label>
                                );
                            })}
                        </fieldset>
                        {variant.stock > 0 ? (
                            <div className="buy">
                                <Quantity value={amount} max={variant.stock} onChange={setQuantity} label={product.name} />
                                <Button onClick={addToCart} busy={add.isPending}>Add to cart, {money(variant.price * amount)}</Button>
                                {variant.stock <= LOW_STOCK && <p className="low">Only {variant.stock} left</p>}
                            </div>
                        ) : (
                            <p className="sold-out">Sold out in every size right now.</p>
                        )}
                    </>
                ) : <p className="sold-out">Not on sale right now.</p>}

                {info?.nutrition && (
                    <div className="pack-info">
                        <Nutrition pack={info} />
                        {info.ingredients && <><h2>Ingredients</h2><p>{info.ingredients}</p></>}
                        <h2>Allergens</h2>
                        <p>{info.allergens}</p>
                    </div>
                )}
            </div>
        </article>
    );
}
