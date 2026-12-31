import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PACKS, packFor, packPhoto } from "../packs";
import { money } from "../format";
import { Bar, flavour } from "./Bar";
import { CountUp, tilt } from "./motion";
import { Button, NextIcon, PrevIcon } from "./ui";

const EVERY_MS = 5000;
const SWIPE_PX = 40;
const HEADLINE = "Daily fuel for a stronger you".split(" ");

// Laid out like the wrapper: light side, diagonal cut, dark side with the numbers.
// Moves on by itself until the visitor takes over; waits while hovered or focused.
// Without products (still loading) it already shows the words and the first pack's colours.
export function Hero({ products }) {
    // The printed packs, which we have full facts for, go first.
    const slides = [...products].sort((a, b) => !!packFor(b.name)?.nutrition - !!packFor(a.name)?.nutrition);
    const [{ index, step, leaving }, setSlide] = useState({ index: 0, step: 1, leaving: null });
    const [auto, setAuto] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const [held, setHeld] = useState(false);
    const touchX = useRef(null);
    const count = slides.length;
    const product = slides[index % count]; // the list can shrink after a refresh

    const go = (to, by) => setSlide({ index: to, step: by, leaving: to === index ? null : product });
    const move = (by) => go((index + by + count) % count, by);
    const choose = (action) => { setAuto(false); action(); };

    useEffect(() => {
        if (!auto || held || count < 2) return;
        const timer = setInterval(() => move(1), EVERY_MS);
        return () => clearInterval(timer);
    }, [auto, held, count, index]); // every slide gets its own five seconds

    // Load the photos early, so no slide appears empty.
    useEffect(() => { for (const pack of PACKS) new Image().src = packPhoto(pack); }, []);

    const pack = product ? packFor(product.name) : PACKS[0];
    const { light, dark } = pack || flavour(product.name);
    const available = product?.variants.some((v) => v.stock > 0);
    const facts = product ? [[`${product.proteinPerBarGrams}g`, "Protein"], ...(pack?.nutrition ? [["5g", "Fibre"], ["220", "Calories"]] : [])] : [];

    const onTouchEnd = (e) => {
        const moved = e.changedTouches[0].clientX - touchX.current;
        if (count > 1 && Math.abs(moved) > SWIPE_PX) choose(() => move(moved < 0 ? 1 : -1));
    };

    return (
        <section className="hero bleed" style={{ "--light": light, "--dark": dark, "--step": step, "--every": `${EVERY_MS}ms` }} aria-roledescription="carousel" aria-label="Our bars"
            {...tilt}
            onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
            onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }} onTouchEnd={onTouchEnd}>
            <div className="wrap hero-inner">
                <div className="hero-copy">
                    <h1>{HEADLINE.map((word, i) => <span key={word} className="word"><span style={{ "--i": i }}>{word}</span> </span>)}</h1>
                    <p>Clean. Complete. Confident. Protein you'll look forward to after every session.</p>
                    <Button onClick={() => document.getElementById("bars")?.scrollIntoView({ behavior: "smooth" })}>Shop the bars</Button>
                </div>
                {product ? (
                    <Link to={`/products/${product._id}`} className="hero-bar" aria-label={`See ${product.name}`}>
                        {leaving && leaving._id !== product._id && (
                            <span key={`${leaving._id}-out`} className="hero-pack hero-pack-out" onAnimationEnd={() => setSlide((s) => ({ ...s, leaving: null }))}>
                                <Bar name={leaving.name} protein={leaving.proteinPerBarGrams} large />
                            </span>
                        )}
                        <span key={product._id} className="hero-pack">
                            <span className="float"><span className="lean"><Bar name={product.name} protein={product.proteinPerBarGrams} large gloss /></span></span>
                        </span>
                    </Link>
                ) : <div className="hero-bar"><span className="hero-pack hero-pack-wait" /></div>}
                <div className="hero-pick">
                    {product && (
                        <div className="hero-name" aria-live={auto ? "off" : "polite"} key={product._id}>
                            <strong>{product.name}</strong>
                            <span>{available ? `From ${money(Math.min(...product.variants.map((v) => v.price)))}` : "Sold out"}</span>
                        </div>
                    )}
                    {count > 1 && (
                        <div className="hero-controls">
                            <button type="button" className="arrow" aria-label="Previous bar" onClick={() => choose(() => move(-1))}><PrevIcon /></button>
                            <div className={`dots ${auto && !held ? "dots-auto" : ""}`}>
                                {slides.map((p, i) => (
                                    <button key={p._id} type="button" aria-label={`Show ${p.name}`} aria-current={p === product ? "true" : undefined}
                                        onClick={() => choose(() => go(i, i < index ? -1 : 1))} />
                                ))}
                            </div>
                            <button type="button" className="arrow" aria-label="Next bar" onClick={() => choose(() => move(1))}><NextIcon /></button>
                        </div>
                    )}
                </div>
                <dl className="hero-facts">
                    {facts.map(([value, label]) => <div key={label}><dd><CountUp value={value} /></dd><dt>{label}</dt></div>)}
                </dl>
            </div>
        </section>
    );
}
