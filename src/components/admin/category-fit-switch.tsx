"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Switch } from "@/components/ui/switch";
import { setCategoryFitSetting } from "@/app/yonetim/uyumluluk-kapsami/actions";
import type { CategoryFitField } from "@/modules/store/category-fit-settings";

const labels: Record<CategoryFitField, string> = { vehicleIndependent: "araçtan bağımsız", hideUnverified: "doğrulanmamış bölümünü gizle" };

/**
 * One category's fit switch: flips at once and falls back to the stored value when the save fails, saying so.
 * `inherited`: the flag comes from a parent category, so the switch is read-only.
 */
export function CategoryFitSwitch({ categoryId, categoryName, field, checked, disabled, inherited }: {
  categoryId: number; categoryName: string; field: CategoryFitField; checked: boolean; disabled?: boolean; inherited?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const [shown, showChecked] = useOptimistic(checked, (_current, next: boolean) => next);
  return <>
    <Switch size="sm" checked={shown} disabled={disabled || inherited || pending} aria-label={`${categoryName}: ${labels[field]}${inherited ? " (üst kategoriden)" : ""}`}
      onCheckedChange={value => startTransition(async () => {
        setFailed(false);
        showChecked(value);
        const result = await setCategoryFitSetting({ categoryId, field, value }).catch(() => ({ ok: false }));
        if (!result.ok) setFailed(true);
      })}/>
    {failed && <span className="text-destructive" role="alert">Ayar kaydedilemedi, tekrar deneyin.</span>}
  </>;
}
