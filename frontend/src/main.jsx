import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "@fontsource/belleza/400.css";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/nothing-you-could-do/400.css";
import "./styles.css";
import "./motion.css";
import { AuthProvider, RequireAdmin, RequireAuth } from "./auth";
import { Button, Empty, Loading, ToastProvider } from "./components/ui";
import Layout from "./components/Layout";
import Shop from "./pages/Shop";
import Product from "./pages/Product";
import Login from "./pages/Login";
import Cart from "./pages/Cart";
import Checkout from "./pages/Checkout";
import Orders from "./pages/Orders";
import Order from "./pages/Order";
import Receipt from "./pages/Receipt";
import { TrackOrder, TrackPublic } from "./pages/Track";
import Account from "./pages/Account";

// Customers never need to download the admin code.
const AdminLayout = lazy(() => import("./pages/admin/AdminLayout"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const AdminCustomers = lazy(() => import("./pages/admin/AdminCustomers"));
const AdminSettings = lazy(() => import("./pages/admin/AdminSettings"));
const PackingSlip = lazy(() => import("./pages/admin/PackingSlip"));
const AdminOrders = lazy(() => import("./pages/admin/AdminOrders"));
const AdminCoupons = lazy(() => import("./pages/admin/AdminCoupons"));
const AdminProducts = lazy(() => import("./pages/admin/AdminProducts"));

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 15_000,
            // Retrying a 4xx gives the same answer.
            retry: (count, error) => count < 2 && !(error.status >= 400 && error.status < 500)
        }
    }
});

const NotFound = () => (
    <Empty title="This page doesn't exist" action={<Button to="/">Go to the shop</Button>}>
        The link may be old or mistyped.
    </Empty>
);
const Crash = () => (
    <Empty title="Something broke on this page" action={<Button onClick={() => window.location.assign("/")}>Reload the shop</Button>}>
        Your cart and orders are safe.
    </Empty>
);

const router = createBrowserRouter([
    {
        element: <ToastProvider><Layout /></ToastProvider>, // toasts contain links
        errorElement: <Crash />,
        children: [
            { path: "/", element: <Shop /> },
            { path: "/products/:id", element: <Product /> },
            { path: "/login", element: <Login /> },
            { path: "/track", element: <TrackPublic /> },
            {
                element: <RequireAuth />,
                children: [
                    { path: "/cart", element: <Cart /> },
                    { path: "/checkout", element: <Checkout /> },
                    { path: "/orders", element: <Orders /> },
                    { path: "/orders/:id", element: <Order /> },
                    { path: "/orders/:id/receipt", element: <Receipt /> },
                    { path: "/orders/:id/track", element: <TrackOrder /> },
                    { path: "/account", element: <Account /> },
                    {
                        path: "/admin",
                        element: <RequireAdmin />,
                        children: [{
                            element: <Suspense fallback={<Loading />}><AdminLayout /></Suspense>,
                            children: [
                                { index: true, element: <AdminDashboard /> },
                                { path: "orders", element: <AdminOrders /> },
                                { path: "orders/:id/slip", element: <PackingSlip /> },
                                { path: "customers", element: <AdminCustomers /> },
                                { path: "settings", element: <AdminSettings /> },
                                { path: "products", element: <AdminProducts /> },
                                { path: "coupons", element: <AdminCoupons /> }
                            ]
                        }]
                    }
                ]
            },
            { path: "*", element: <NotFound /> }
        ]
    }
]);

createRoot(document.getElementById("root")).render(
    <StrictMode>
        <QueryClientProvider client={queryClient}>
            <AuthProvider>
                <RouterProvider router={router} />
            </AuthProvider>
        </QueryClientProvider>
    </StrictMode>
);
