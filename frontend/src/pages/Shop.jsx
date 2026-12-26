import { useState } from "react";
import { Link } from "react-router-dom";
import { ProductArt } from "../components/Bar";
import { Hero } from "../components/Hero";
import { Nutrition } from "../components/Nutrition";
import { Button, Empty, ErrorState, Loading } from "../components/ui";
import { useProducts, useTitle } from "../hooks";
import { money } from "../format";
import { PACKS } from "../packs";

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

    if (isPending) return <Loading label="Loading the shop" />;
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
                    <div className="shelf-head"><h2 id="best">Best sellers</h2></div>
                    <ul className="grid">{best.map((p) => <li key={p._id}><Card product={p} /></li>)}</ul>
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
                    <ul className="grid">{shown.map((p) => <li key={p._id}><Card product={p} /></li>)}</ul>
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

function Moments() {
    return (
        <section className="moments" aria-labelledby="moments">
            <h2 id="moments">Show up. We'll handle the fuel.</h2>
            <ul>{MOMENTS.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}</ul>
        </section>
    );
}

// The back of the pack.
function Label() {
    const pack = PACKS[0];
    return (
        <section className="label bleed" aria-labelledby="label">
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

function Card({ product }) {
    const available = inStock(product);
    return (
        <Link to={`/products/${product._id}`} className={`card ${available ? "" : "card-out"}`}>
            <ProductArt product={product} />
            {product.bestSeller && <span className="best-badge">Best seller</span>}
            <div className="card-body">
                <h3>{product.name}</h3>
                <p className="muted">{product.proteinPerBarGrams} g protein</p>
                <p className="card-price">{available ? <>From <strong>{money(lowest(product))}</strong></> : "Sold out"}</p>
            </div>
        </Link>
    );
}
