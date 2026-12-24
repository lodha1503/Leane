import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { statusInfo } from "../format";

export function Button({ variant = "primary", busy, className = "", children, to, ...props }) {
    const classes = `btn btn-${variant} ${className}`;
    if (to) return <Link className={classes} to={to} {...props}>{children}</Link>;
    return (
        <button type="button" {...props} className={classes} disabled={props.disabled || busy} aria-busy={busy || undefined}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {children}
        </button>
    );
}

export function Field({ label, error, hint, as: Tag = "input", className = "", children, ...props }) {
    const id = useId();
    const note = error || hint;
    return (
        <div className={`field ${className}`}>
            <label htmlFor={id}>{label}</label>
            <Tag id={id} aria-invalid={error ? true : undefined} aria-describedby={note ? `${id}-note` : undefined} {...props}>
                {children}
            </Tag>
            {note && <p id={`${id}-note`} className={error ? "field-error" : "field-hint"}>{note}</p>}
        </div>
    );
}

export const Notice = ({ tone = "info", children }) => (
    <div className={`notice notice-${tone}`} role={tone === "bad" ? "alert" : undefined}>{children}</div>
);

export const Loading = ({ label = "Loading" }) => (
    <div className="loading" role="status"><span className="spinner" aria-hidden="true" />{label}</div>
);

export const ErrorState = ({ error, onRetry }) => (
    <div className="empty" role="alert">
        <h2>{error?.status === 404 ? "We couldn't find that" : "This didn't load"}</h2>
        <p>{error?.message}</p>
        {error?.status === 404
            ? <Button to="/" variant="secondary">Back to the shop</Button>
            : onRetry && <Button variant="secondary" onClick={() => onRetry()}>Try again</Button>}
    </div>
);

export const Empty = ({ title, children, action }) => (
    <div className="empty"><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>
);

export const Status = ({ order }) => {
    const { label, tone } = statusInfo(order);
    return <span className={`status status-${tone}`}>{label}</span>;
};

export function Dialog({ open, onClose, title, children, wide }) {
    const ref = useRef(null);
    const id = useId();
    useEffect(() => {
        const el = ref.current;
        if (open && !el.open) el.showModal();
        if (!open && el.open) el.close();
    }, [open]);
    return (
        <dialog
            ref={ref}
            className={wide ? "dialog dialog-wide" : "dialog"}
            aria-labelledby={id}
            onCancel={(e) => { e.preventDefault(); onClose(); }}
        >
            {open && (
                <>
                    <header>
                        <h2 id={id}>{title}</h2>
                        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><CloseIcon /></button>
                    </header>
                    {children}
                </>
            )}
        </dialog>
    );
}

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
    const [toast, setToast] = useState(null);
    const show = useCallback((message, options = {}) => setToast({ message, ...options, key: Date.now() }), []);
    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(null), 5000);
        return () => clearTimeout(timer);
    }, [toast]);
    return (
        <ToastContext.Provider value={show}>
            {children}
            <div className="toast-region" role="status">
                {toast && (
                    <div key={toast.key} className={`toast ${toast.tone === "bad" ? "toast-bad" : ""}`}>
                        <span>{toast.message}</span>
                        {toast.link && <Link to={toast.link.to} onClick={() => setToast(null)}>{toast.link.label}</Link>}
                    </div>
                )}
            </div>
        </ToastContext.Provider>
    );
}

const icon = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
export const CloseIcon = () => <svg {...icon}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const CartIcon = () => <svg {...icon}><path d="M5 8h14l-1 12H6L5 8zM9 8V7a3 3 0 0 1 6 0v1" /></svg>;
export const UserIcon = () => <svg {...icon}><circle cx="12" cy="8" r="3.6" /><path d="M5 20c.8-3.6 3.5-5.4 7-5.4s6.200 1.800 7 5.400" /></svg>;
export const MinusIcon = () => <svg {...icon}><path d="M6 12h12" /></svg>;
export const PlusIcon = () => <svg {...icon}><path d="M6 12h12M12 6v12" /></svg>;
export const PrevIcon = () => <svg {...icon}><path d="M14.500 5.500L8 12l6.500 6.500" /></svg>;
export const NextIcon = () => <svg {...icon}><path d="M9.500 5.500L16 12l-6.500 6.500" /></svg>;
