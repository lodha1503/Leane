import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { api, setUnauthorizedHandler, token } from "./api";
import { ErrorState, Loading } from "./components/ui";

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
    const queryClient = useQueryClient();
    const [signedIn, setSignedIn] = useState(() => !!token.get());

    const signOut = useCallback(() => {
        token.clear();
        setSignedIn(false);
        // Nothing of this customer may be shown to the next one.
        queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "products" });
    }, [queryClient]);

    const signIn = useCallback(({ token: value, user }) => {
        token.set(value);
        queryClient.setQueryData(["me"], user);
        setSignedIn(true);
    }, [queryClient]);

    useEffect(() => setUnauthorizedHandler(signOut), [signOut]);

    const me = useQuery({
        queryKey: ["me"],
        queryFn: async () => (await api.get("/auth/profile")).user,
        enabled: signedIn
    });

    const value = useMemo(
        () => ({ signedIn, user: signedIn ? me.data : undefined, me, signIn, signOut }),
        [signedIn, me, signIn, signOut]
    );
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const loginPath = (next) => `/login?next=${encodeURIComponent(next)}`;

export function RequireAuth() {
    const { signedIn } = useAuth();
    const { pathname, search } = useLocation();
    return signedIn ? <Outlet /> : <Navigate to={loginPath(pathname + search)} replace />;
}

// Only hides the pages. The API checks the role itself on every request.
export function RequireAdmin() {
    const { user, me } = useAuth();
    if (me.isError) return <ErrorState error={me.error} onRetry={me.refetch} />;
    if (!user) return <Loading />;
    if (user.role !== "admin") return <Navigate to="/" replace />;
    return <Outlet />;
}
