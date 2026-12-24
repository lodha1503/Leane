import { Link, NavLink, Outlet, ScrollRestoration } from "react-router-dom";
import { useAuth } from "../auth";
import { useCart } from "../hooks";
import { CartIcon, UserIcon } from "./ui";

export default function Layout() {
    const { signedIn, user } = useAuth();
    const count = useCart().data?.totalItems || 0;
    return (
        <>
            <a className="skip" href="#main">Skip to content</a>
            <header className="site-header">
                <div className="wrap">
                    <Link to="/" className="logo" aria-label="Leané, home">LEANÉ</Link>
                    <nav aria-label="Main">
                        <NavLink to="/" end className="nav-shop">Shop</NavLink>
                        {signedIn && <NavLink to="/orders">Orders</NavLink>}
                        {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
                    </nav>
                    <div className="header-actions">
                        {signedIn
                            ? <NavLink to="/account" className="icon-btn" aria-label="Account"><UserIcon /></NavLink>
                            : <Link to="/login" className="btn btn-black btn-login"><UserIcon />Log in</Link>}
                        <NavLink to="/cart" className="icon-btn cart-link" aria-label={`Cart, ${count} items`}>
                            <CartIcon />{count > 0 && <span className="badge">{count}</span>}
                        </NavLink>
                    </div>
                </div>
            </header>
            <main id="main" className="wrap" tabIndex={-1}><Outlet /></main>
            <footer className="site-footer">
                <div className="wrap">
                    <div><span className="logo">LEANÉ</span><p>Clean. Complete. Confident.</p></div>
                    <p>Pay by UPI, card, netbanking or cash on delivery.</p>
                    <nav aria-label="Footer"><Link to="/">Shop</Link><Link to="/orders">Your orders</Link><a href="https://www.instagram.com/leanebars" target="_blank" rel="noreferrer">Instagram</a></nav>
                </div>
            </footer>
            <ScrollRestoration />
        </>
    );
}
