import { NavLink, Outlet } from "react-router-dom";
import { useTitle } from "../../hooks";

export default function AdminLayout() {
    useTitle("Admin");
    return (
        <>
            <div className="admin-head">
                <h1>Admin</h1>
                <nav className="tabs" aria-label="Admin">
                    <NavLink to="/admin" end>Orders</NavLink>
                    <NavLink to="/admin/products">Products and stock</NavLink>
                    <NavLink to="/admin/coupons">Coupons</NavLink>
                </nav>
            </div>
            <Outlet />
        </>
    );
}
