"use client";

import { useOptimistic, useTransition } from "react";
import { Switch } from "@/components/ui/switch";
import { setCategoryFitSetting } from "@/app/yonetim/uyumluluk-kapsami/actions";
import type { CategoryFitField } from "@/modules/store/category-fit-settings";

const labels: Record<CategoryFitField, string> = { vehicleIndependent: "araçtan bağımsız", hideUnverified: "doğrulanmamış bölümünü gizle" };

/** One category's fit switch: flips at once and falls back to the stored value when the save fails. */
export function CategoryFitSwitch({ categoryId, categoryName, field, checked, disabled }: {
  categoryId: number; categoryName: string; field: CategoryFitField; checked: boolean; disabled?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [shown, showChecked] = useOptimistic(checked, (_current, next: boolean) => next);
  return <Switch size="sm" checked={shown} disabled={disabled || pending} aria-label={`${categoryName}: ${labels[field]}`}
    onCheckedChange={value => startTransition(async () => {
      showChecked(value);
      await setCategoryFitSetting({ categoryId, field, value }).catch(() => undefined);
    })}/>;
}
