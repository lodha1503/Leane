import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PACKS, packFor, packPhoto } from "../packs";
import { money } from "../format";
import { Bar, flavour } from "./Bar";
import { Button, NextIcon, PrevIcon } from "./ui";

const EVERY_MS = 5000;
const SWIPE_PX = 40;

// Laid out like the wrapper: light side, diagonal cut, dark side with the numbers.
// Moves on by itself until the visitor takes over; waits while hovered or focused.
export function Hero({ products }) {
    // The printed packs, which we have full facts for, go first.
    const slides = [...products].sort((a, b) => !!packFor(b.name)?.nutrition - !!packFor(a.name)?.nutrition);
    const [{ index, step }, setSlide] = useState({ index: 0, step: 1 });
    const [auto, setAuto] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const [held, setHeld] = useState(false);
    const touchX = useRef(null);
    const count = slides.length;

    const move = (by) => setSlide((s) => ({ index: (s.index + by + count) % count, step: by }));
    const choose = (action) => { setAuto(false); action(); };

    useEffect(() => {
        if (!auto || held || count < 2) return;
        const timer = setInterval(() => setSlide((s) => ({ index: (s.index + 1) % count, step: 1 })), EVERY_MS);
        return () => clearInterval(timer);
    }, [auto, held, count]);

    // Load the photos early, so no slide appears empty.
    useEffect(() => { for (const pack of PACKS) new Image().src = packPhoto(pack); }, []);

    const product = slides[index % count]; // the list can shrink after a refresh
    const pack = packFor(product.name);
    const { light, dark } = pack || flavour(product.name);
    const available = product.variants.some((v) => v.stock > 0);
    const facts = [[`${product.proteinPerBarGrams}g`, "Protein"], ...(pack?.nutrition ? [["5g", "Fibre"], ["220", "Calories"]] : [])];

    const onTouchEnd = (e) => {
        const moved = e.changedTouches[0].clientX - touchX.current;
        if (Math.abs(moved) > SWIPE_PX) choose(() => move(moved < 0 ? 1 : -1));
    };

    return (
        <section className="hero bleed" style={{ "--light": light, "--dark": dark }} aria-roledescription="carousel" aria-label="Our bars"
            onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
            onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }} onTouchEnd={onTouchEnd}>
            <div className="wrap hero-inner">
                <div className="hero-copy">
                    <h1>Daily fuel for a stronger you</h1>
                    <p>Clean. Complete. Confident. Protein you'll look forward to after every session.</p>
                    <Button onClick={() => document.getElementById("bars").scrollIntoView({ behavior: "smooth" })}>Shop the bars</Button>
                </div>
                <Link to={`/products/${product._id}`} className="hero-bar" aria-label={`See ${product.name}`} style={{ "--from": step > 0 ? "9%" : "-9%" }}>
                    <Bar key={product._id} name={product.name} protein={product.proteinPerBarGrams} large />
                </Link>
                <div className="hero-pick">
                    <div className="hero-name" aria-live={auto ? "off" : "polite"}>
                        <strong>{product.name}</strong>
                        <span>{available ? `From ${money(Math.min(...product.variants.map((v) => v.price)))}` : "Sold out"}</span>
                    </div>
                    {count > 1 && (
                        <div className="hero-controls">
                            <button type="button" className="arrow" aria-label="Previous bar" onClick={() => choose(() => move(-1))}><PrevIcon /></button>
                            <div className="dots">
                                {slides.map((p, i) => (
                                    <button key={p._id} type="button" aria-label={`Show ${p.name}`} aria-current={p === product ? "true" : undefined}
                                        onClick={() => choose(() => setSlide({ index: i, step: i < index ? -1 : 1 }))} />
                                ))}
                            </div>
                            <button type="button" className="arrow" aria-label="Next bar" onClick={() => choose(() => move(1))}><NextIcon /></button>
                        </div>
                    )}
                </div>
                <dl className="hero-facts">
                    {facts.map(([value, label]) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}
                </dl>
            </div>
        </section>
    );
}
