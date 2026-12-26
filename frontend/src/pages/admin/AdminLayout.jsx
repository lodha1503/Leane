import { useEffect } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useTodo } from "./shared";

export default function AdminLayout() {
    const { data } = useTodo();
    const toShip = data?.toShip || 0;
    // Orders to ship show in the browser tab, also while you work in another one.
    useEffect(() => { document.title = `${toShip ? `(${toShip}) ` : ""}Admin | Leané`; });
    return (
        <div className="admin">
            <nav className="admin-nav" aria-label="Admin">
                <NavLink to="/admin" end>Dashboard</NavLink>
                <NavLink to="/admin/orders">Orders{toShip > 0 && <span className="count">{toShip}<span className="sr"> to ship</span></span>}</NavLink>
                <NavLink to="/admin/products">Products</NavLink>
                <NavLink to="/admin/customers">Customers</NavLink>
                <NavLink to="/admin/coupons">Coupons</NavLink>
                <NavLink to="/admin/settings">Settings</NavLink>
            </nav>
            <div><Outlet /></div>
        </div>
    );
}
