import { useState } from "react";
import { Link, useViewTransitionState } from "react-router-dom";
import { Bar, ProductArt, flavour } from "../components/Bar";
import { Hero } from "../components/Hero";
import { Nutrition } from "../components/Nutrition";
import { reveal, tilt, useScrollThrough } from "../components/motion";
import { Button, Empty, ErrorState, Loading } from "../components/ui";
import { useProducts, useTitle } from "../hooks";
import { money } from "../format";
import { PACKS, packFor } from "../packs";

const inStock = (p) => p.variants.some((v) => v.stock > 0);
const lowest = (p) => Math.min(...p.variants.map((v) => v.price));

const SORTS = {
    featured: ["Featured", () => 0],
    selling: ["Best selling", (a, b) => (a.salesRank || Infinity) - (b.salesRank || Infinity) || 0],
    price: ["Price, low to high", (a, b) => lowest(a) - lowest(b)],
    protein: ["Most protein", (a, b) => b.proteinPerBarGrams - a.proteinPerBarGrams]
};

export default function Shop() {
    useTitle();
    const { data, error, isPending, refetch } = useProducts();
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState("featured");
    const [onlyStock, setOnlyStock] = useState(false);

    if (isPending) return <><Hero products={[]} /><Loading label="Loading the shop" /></>;
    if (error) return <ErrorState error={error} onRetry={refetch} />;

    const products = data.filter((p) => p.variants.length > 0);
    if (!products.length) return <Empty title="Nothing on the shelf yet">New bars are on the way. Please check back soon.</Empty>;

    const best = products.filter((p) => p.bestSeller && inStock(p)).sort((a, b) => a.salesRank - b.salesRank);
    const wanted = search.trim().toLowerCase();
    const shown = products
        .filter((p) => (!onlyStock || inStock(p)) && `${p.name} ${p.description}`.toLowerCase().includes(wanted))
        .sort(SORTS[sort][1])
        .sort((a, b) => inStock(b) - inStock(a)); // sold-out bars last, order otherwise kept

    return (
        <>
            <Hero products={products} />
            {best.length > 0 && (
                <section aria-labelledby="best" className="shelf">
                    <div className="shelf-head"><h2 id="best">{best.length > 1 ? "Best sellers" : "The best seller"}</h2></div>
                    {best.length > 1 ? <Shelf name="best" products={best} /> : <Feature product={best[0]} />}
                </section>
            )}
            <section aria-labelledby="flavours" id="bars" className="shelf">
                <div className="shelf-head">
                    <h2 id="flavours">Pick your flavour</h2>
                    <div className="filters">
                        <input type="search" aria-label="Search bars" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
                        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
                            {Object.entries(SORTS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                        <label className="check"><input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} />In stock</label>
                    </div>
                </div>
                {shown.length ? (
                    <Shelf name="all" products={shown} />
                ) : (
                    <Empty title="No bars match" action={<Button variant="secondary" onClick={() => { setSearch(""); setOnlyStock(false); }}>Clear filters</Button>} />
                )}
            </section>
            <Moments />
            <Label />
        </>
    );
}

const MOMENTS = [
    ["Before you train", "20 g of carbohydrate alongside the protein, so you don't start on empty."],
    ["After your last set", "20 g of protein, ready in your gym bag. No shaker, no mess."],
    ["On the long days", "220 calories that keep you on plan when lunch isn't happening."]
];

/*
 * One bar turns through three moments of the day while the colours change behind it along the
 * wrapper's diagonal. The heading is repeated in every colour, so the cut runs through the letters.
 * With less motion, or on a very low screen, these are three plain cards.
 */
const part = (at, from, to) => Math.min(1, Math.max(0, (at - from) / (to - from)));
function turn(section, at) {
    section.style.setProperty("--at", at.toFixed(4));
    section.style.setProperty("--second", part(at, 0.14, 0.44).toFixed(4));
    section.style.setProperty("--third", part(at, 0.58, 0.88).toFixed(4));
}

function Moments() {
    const ref = useScrollThrough(turn);
    const heading = "Show up. We'll handle the fuel.";
    return (
        <section className="moments" aria-labelledby="moments" ref={ref}>
            <div className="moments-stage">
                <h2 id="moments">{heading}</h2>
                <ul>
                    {MOMENTS.map(([title, text], i) => (
                        <li key={title}>
                            {i > 0 && <p className="moments-again" aria-hidden="true">{heading}</p>}
                            <div><h3>{title}</h3><p>{text}</p></div>
                        </li>
                    ))}
                </ul>
                <div className="moments-bar" aria-hidden="true"><Bar name={PACKS[0].name} large gloss /></div>
            </div>
        </section>
    );
}

// The back of the pack.
function Label() {
    const pack = PACKS[0];
    return (
        <section className="label bleed" aria-labelledby="label" data-reveal="label" ref={reveal}>
            <div className="wrap label-inner">
                <div className="label-copy">
                    <h2 id="label">More than a protein bar</h2>
                    <p>It's your daily fuel for a stronger, healthier and better you.</p>
                    <p className="script">Stay strong, stay Leané.</p>
                </div>
                <div className="label-facts">
                    <h3>{pack.name}</h3>
                    <Nutrition pack={pack} />
                    <p>{pack.allergens}</p>
                </div>
            </div>
        </section>
    );
}

const Shelf = ({ name, products }) => (
    <ul className="grid">
        {products.map((p, i) => (
            <li key={p._id} data-reveal={`${name}-${p._id}`} ref={reveal} style={{ "--i": i % 3 }}><Card product={p} shelf={name} /></li>
        ))}
    </ul>
);

// The picture that was clicked grows into the one on the product page, and shrinks back on return.
// A bar can be on two shelves, and only one of them may take part.
let clicked = null;
function useGrowing(product, shelf) {
    const to = `/products/${product._id}`;
    const moving = useViewTransitionState(to);
    const key = `${shelf}-${product._id}`;
    return {
        link: { to, viewTransition: true, onClick: () => { clicked = key; } },
        style: moving && clicked === key ? { viewTransitionName: "pack" } : undefined
    };
}

function Card({ product, shelf }) {
    const available = inStock(product);
    const { link, style } = useGrowing(product, shelf);
    return (
        <Link {...link} className={`card ${available ? "" : "card-out"}`} {...tilt}>
            <ProductArt product={product} style={style} />
            {product.bestSeller && <span className="best-badge">Best seller</span>}
            <div className="card-body">
                <h3>{product.name}</h3>
                <p className="muted">{product.proteinPerBarGrams} g protein</p>
                <p className="card-price">{available ? <>From <strong>{money(lowest(product))}</strong></> : "Sold out"}</p>
            </div>
        </Link>
    );
}

// A single best seller gets the whole width, in the colours of its wrapper.
function Feature({ product }) {
    const { light, dark } = packFor(product.name) || flavour(product.name);
    const { link, style } = useGrowing(product, "feature");
    return (
        <Link {...link} className="feature" {...tilt} data-reveal={`feature-${product._id}`} ref={reveal} style={{ "--light": light, "--dark": dark }}>
            <div className="feature-copy">
                <span className="best-badge">Best seller</span>
                <h3>{product.name}</h3>
                <p>{product.description}</p>
                <p className="feature-price">From <strong>{money(lowest(product))}</strong></p>
                <span className="feature-go">See the bar</span>
            </div>
            <ProductArt product={product} large style={{ background: "none", ...style }} />
        </Link>
    );
}
