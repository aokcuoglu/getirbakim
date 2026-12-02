"use client";
import { useState } from "react";
import { lazyModule } from "@/lib/lazy-module";
import { cn } from "@/lib/utils";
import { SelectPlaceholder } from "./select-trigger";
import type { SelectProps } from "./select";

// The Base UI select popup (~30 kB gzip) is fetched on the first hover or focus of the trigger, not with every page (#1604).
const selectModule = lazyModule(() => import("./select"));

/**
 * The storefront `Select` with its popup code deferred. Until the user opens it, a plain button with the same classes,
 * label and hidden form value stands in; the real select replaces it only on activation (click or arrow key), already open,
 * so the chunk merely arriving never swaps the control under a focused user.
 */
export function LazySelect(props: SelectProps) {
  const { name, label, options, defaultValue = "", value, className, triggerClassName, tabletShort = false } = props;
  const [armed, setArmed] = useState(false);
  const [uncontrolledValue] = useState(() => (options.find(o => o.value === defaultValue) ?? options[0])?.value ?? "");
  const loaded = selectModule.useModule();
  if (armed && loaded) return <loaded.Select {...props} defaultOpen />;
  const current = value ?? uncontrolledValue;
  const activate = () => { setArmed(true); selectModule.preload().catch(() => setArmed(false)); };
  return <SelectPlaceholder name={name} label={label} current={current} option={options.find(o => o.value === current)} tabletShort={tabletShort}
    className={cn(className, triggerClassName)} busy={armed}
    onPointerEnter={selectModule.preload} onFocus={selectModule.preload} onClick={activate}
    onKeyDown={event => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); activate(); } }} />;
}
