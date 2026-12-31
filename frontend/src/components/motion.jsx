import { useEffect, useLayoutEffect, useRef } from "react";

// Movement in the shop. How things look while they move is in motion.css.
// Visitors who ask their device for less motion get everything at once and standing still.
export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/*
 * <li data-reveal="some-key" ref={reveal}> comes in when it is scrolled into view, once per visit:
 * back from a product page the shop simply stands there. Marked with an attribute, because React
 * rewrites className.
 */
const known = new Set();
let watcher;
export function reveal(el) {
    if (!el || "seen" in el.dataset) return;
    if (known.has(el.dataset.reveal) || calm() || !("IntersectionObserver" in window)) {
        el.dataset.seen = "before";
        return;
    }
    watcher ??= new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
            if (!isIntersecting) continue;
            target.dataset.seen = "now";
            known.add(target.dataset.reveal);
            watcher.unobserve(target);
        }
    }, { rootMargin: "0px 0px -8% 0px" });
    watcher.observe(el);
    return () => watcher.unobserve(el);
}

// Spread on an element: what is inside it leans towards the mouse, by way of --tx and --ty (-1 to 1).
export const tilt = {
    onPointerMove(e) {
        if (e.pointerType !== "mouse") return;
        const box = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--tx", (((e.clientX - box.left) / box.width) * 2 - 1).toFixed(3));
        e.currentTarget.style.setProperty("--ty", (((e.clientY - box.top) / box.height) * 2 - 1).toFixed(3));
    },
    onPointerLeave(e) {
        e.currentTarget.style.setProperty("--tx", 0);
        e.currentTarget.style.setProperty("--ty", 0);
    }
};

// "20g": the number runs up from the one shown before. Screen readers only get the final text.
export function CountUp({ value }) {
    const ref = useRef(null);
    const shown = useRef(0);
    useLayoutEffect(() => {
        const [, digits, unit] = value.match(/^(\d*)(.*)$/);
        const from = shown.current, to = Number(digits), start = performance.now();
        const show = (n) => { shown.current = n; ref.current.textContent = n + unit; };
        if (calm() || from === to) return show(to);
        let frame;
        const step = (now) => {
            const t = Math.min(1, Math.max(0, (now - start) / 1100));
            show(Math.round(from + (to - from) * (1 - (1 - t) ** 4)));
            if (t < 1) frame = requestAnimationFrame(step);
        };
        show(from);
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [value]);
    return <><span className="sr">{value}</span><span ref={ref} aria-hidden="true" /></>;
}

/*
 * For a tall section with a stage that sticks to the screen: calls `onMove` with 0 to 1 while the
 * visitor scrolls through it. It glides after the page, so the steps of a mouse wheel don't show.
 */
export function useScrollThrough(onMove) {
    const ref = useRef(null);
    useEffect(() => {
        const section = ref.current, stage = section.firstElementChild;
        let at = null, frame = 0, last = 0;
        const goal = () => {
            const room = section.offsetHeight - stage.offsetHeight;
            const top = parseFloat(getComputedStyle(stage).top) || 0;
            return room > 0 ? Math.min(1, Math.max(0, (top - section.getBoundingClientRect().top) / room)) : 0;
        };
        const step = (now) => {
            const to = goal(), dt = Math.min((now - last) / 1000, 0.05);
            last = now;
            at += (to - at) * (1 - Math.exp(-dt * 11));
            if (Math.abs(to - at) < 0.0004) at = to;
            onMove(section, at);
            frame = at === to ? 0 : requestAnimationFrame(step);
        };
        const wake = () => {
            if (frame) return;
            last = performance.now();
            frame = requestAnimationFrame(step);
        };
        at = goal();
        onMove(section, at);
        addEventListener("scroll", wake, { passive: true });
        addEventListener("resize", wake);
        return () => {
            cancelAnimationFrame(frame);
            removeEventListener("scroll", wake);
            removeEventListener("resize", wake);
        };
    }, [onMove]);
    return ref;
}

// A copy of the bar in `from` flies into the cart in the header.
export function flyToCart(from) {
    const bar = from?.querySelector(".bar"), cart = document.querySelector(".cart-link");
    if (!bar || !cart || calm()) return;
    const a = bar.getBoundingClientRect(), b = cart.getBoundingClientRect();
    if (a.bottom < 0 || a.top > innerHeight) return; // the picture is scrolled away
    const copy = bar.cloneNode(true);
    copy.setAttribute("class", "bar flying");
    Object.assign(copy.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    document.body.append(copy);
    const x = b.left + b.width / 2 - (a.left + a.width / 2), y = b.top + b.height / 2 - (a.top + a.height / 2);
    const end = 34 / a.width;
    const flight = copy.animate([
        { transform: "none", opacity: 1, easing: "cubic-bezier(.3, 0, .5, 1)" },
        { transform: `translate(${x * 0.35}px, ${Math.min(y * 0.55, -60)}px) rotate(-16deg) scale(${Math.max(0.45, end)})`, opacity: 1, offset: 0.45, easing: "cubic-bezier(.5, 0, .7, .6)" },
        { transform: `translate(${x}px, ${y}px) rotate(24deg) scale(${end})`, opacity: 0.4 }
    ], { duration: 820 });
    const land = () => {
        copy.remove();
        cart.animate([{ transform: "none" }, { transform: "scale(1.22) rotate(-8deg)" }, { transform: "none" }], { duration: 420, easing: "ease-out" });
    };
    flight.finished.then(land, () => copy.remove());
}
