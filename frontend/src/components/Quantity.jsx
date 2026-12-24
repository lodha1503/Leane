import { MinusIcon, PlusIcon } from "./ui";

export const Quantity = ({ value, min = 1, max = Infinity, onChange, disabled, label }) => (
    <div className="quantity" role="group" aria-label={`Quantity of ${label}`}>
        <button type="button" aria-label="Decrease quantity" disabled={disabled || value <= min} onClick={() => onChange(value - 1)}><MinusIcon /></button>
        <output aria-live="polite">{value}</output>
        <button type="button" aria-label="Increase quantity" disabled={disabled || value >= max} onClick={() => onChange(value + 1)}><PlusIcon /></button>
    </div>
);
