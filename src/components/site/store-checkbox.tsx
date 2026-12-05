import type { InputHTMLAttributes } from "react";

/**
 * The storefront checkbox: a native input styled by one `.store-check` class (storefront.css), with ui/checkbox's look
 * and the store colours, instead of Base UI's button, hidden input and icon on each of the ~90 filter options and 60
 * cards per listing (#642) and on the home newsletter consent box (#1640). Wrap it in a label: the label carries the
 * text and the touch target.
 */
export function StoreCheckbox({ className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
 return <input {...props} type="checkbox" className={className ? `store-check ${className}` : "store-check"}/>;
}
