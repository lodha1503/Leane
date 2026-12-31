import { useId } from "react";
import { packFor, packPhoto } from "../packs";

// Wrapper colours by flavour: [light side, dark side, panel behind it]
const FLAVOURS = [
    [/cookie|cream/i, ["#e9e3dc", "#171818", "#d3dfea"]],
    [/choc|fudge|brownie/i, ["#ecd9c6", "#3a1d13", "#f8d6b5"]],
    [/peanut|caramel/i, ["#f5e2c0", "#8a4710", "#fcd985"]],
    [/berr|cherry/i, ["#f5e0df", "#6d1531", "#f9cbd5"]],
    [/coffee|mocha|espresso/i, ["#e9d8c7", "#54331f", "#d5e1ca"]],
    [/vanilla|almond|coconut/i, ["#f8eed7", "#876121", "#fcedb5"]],
    [/mint|matcha|lime|pista/i, ["#e4ebdd", "#23452f", "#cbd9c2"]]
];
const OTHER = [["#e9e0ea", "#45264f", "#d8c8db"], ["#dde7ea", "#1c4350", "#c3d5da"]];

export function flavour(name = "") {
    const found = FLAVOURS.find(([pattern]) => pattern.test(name));
    const [light, dark, panel] = found ? found[1] : OTHER[name.length % OTHER.length];
    return { light, dark, panel };
}

// A flow-wrapped bar: wide crimped ends, body slightly slimmer.
const side = (x, dir) => Array.from({ length: 13 }, (_, i) => `${x + (i % 2 ? dir * 4 : 0)},${i * 10 + 1}`);
const OUTLINE =
    `M${side(0, 1).join(" L")} L17,121 C30,121 34,112 52,112 H268 C286,112 290,121 303,121 ` +
    `L${side(320, -1).reverse().join(" L")} L303,1 C290,1 286,10 268,10 H52 C34,10 30,1 17,1 Z`;

// The pack picture when we have an up-to-date one, otherwise a drawing in the same design.
// `gloss` lets light run over the foil of the picture now and then (motion.css).
export function Bar({ name, protein, className = "", large, gloss }) {
    const pack = packFor(name);
    const current = pack && (!pack.protein || !protein || pack.protein === protein);
    if (current) {
        const picture = <img className={`bar ${className}`} src={packPhoto(pack, !large)} alt="" width="1263" height="479" />;
        if (!gloss) return picture;
        return <span className="foil" style={{ "--shape": `url(${packPhoto(pack, true)})` }}>{picture}<span className="gloss" /></span>;
    }
    return <DrawnBar name={name} protein={protein} className={className} />;
}

function DrawnBar({ name, protein, className }) {
    const id = useId();
    const c = flavour(name);
    const label = name.toUpperCase();
    return (
        <svg viewBox="0 0 320 122" className={`bar ${className}`} aria-hidden="true">
            <defs>
                <clipPath id={`${id}c`}><path d={OUTLINE} /></clipPath>
                <linearGradient id={`${id}s`} x2="0" y2="1">
                    <stop offset="0" stopColor="#000" stopOpacity=".12" /><stop offset=".16" stopColor="#fff" stopOpacity=".28" />
                    <stop offset=".4" stopColor="#fff" stopOpacity="0" /><stop offset=".78" stopColor="#000" stopOpacity="0" />
                    <stop offset="1" stopColor="#000" stopOpacity=".3" />
                </linearGradient>
            </defs>
            <g clipPath={`url(#${id}c)`}>
                <rect width="320" height="122" fill={c.light} />
                <path d="M238 0H320V122H164Z" fill={c.dark} />
                <rect width="320" height="122" fill={`url(#${id}s)`} />
                <path d="M7 0V122M11 0V122M15 0V122" stroke="#000" strokeOpacity=".16" />
                <path d="M305 0V122M309 0V122M313 0V122" stroke="#fff" strokeOpacity=".14" />
            </g>
            <text x="40" y="55" className="bar-logo" fontSize="38" fill={c.dark}>LEANÉ</text>
            <text x="41" y="75" className="bar-label" fontSize="9" letterSpacing="2" fill={c.dark}>PROTEIN BAR</text>
            <path d="M41 80H132" stroke={c.dark} strokeWidth=".8" />
            <text x="41" y="94" className="bar-label" fontSize={Math.min(11, 150 / (label.length * 0.68))} letterSpacing=".6" fill={c.dark}>{label}</text>
            {protein > 0 && (
                <g fill="#fbf3ea" textAnchor="middle" className="bar-label">
                    <text x="266" y="62" fontSize="27">{protein}g</text>
                    <text x="266" y="76" fontSize="10.500" letterSpacing=".5">PROTEIN</text>
                </g>
            )}
        </svg>
    );
}

// A photo link from the admin if there is one, otherwise the wrapper on a matching panel.
// `pack` stacks that many bars, so the picture shows what is being bought.
export function ProductArt({ product, pack = 1, className = "", large, style, ...props }) {
    const photo = product.images?.[0];
    if (photo) {
        return <div {...props} className={`art art-photo ${className}`} style={style}><img src={photo} alt={product.name} loading="lazy" /></div>;
    }
    const count = Math.min(pack, 12);
    return (
        <div {...props} className={`art ${className}`} style={{ background: flavour(product.name).panel, ...style }} role="img" aria-label={`${product.name} wrapper`}>
            <div className={`stack ${count === 1 ? "stack-one" : ""}`} style={{ "--columns": count > 6 ? 2 : 1 }} key={count === 1 ? "one" : "many"}>
                {Array.from({ length: count }, (_, i) => (
                    <span key={i} className="lean" style={{ "--i": i }}>
                        <Bar name={product.name} protein={product.proteinPerBarGrams} large={large && count === 1} gloss={count === 1} />
                    </span>
                ))}
            </div>
        </div>
    );
}
