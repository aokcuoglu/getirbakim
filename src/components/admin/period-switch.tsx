import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";

/** "Son N gün" period links of a report page (/yonetim/arama, /yonetim/sepetler); the current one is marked. */
export function PeriodSwitch<Period extends number>({ periods, value, hrefFor }: {
  periods: readonly Period[]; value: Period; hrefFor: (period: Period) => string;
}) {
  return <ButtonGroup aria-label="Dönem">
    {periods.map(period => <Button key={period} size="sm" variant={period === value ? "secondary" : "outline"} nativeButton={false}
      render={<Link href={hrefFor(period)} scroll={false} aria-current={period === value ? "true" : undefined}/>}>Son {period} gün</Button>)}
  </ButtonGroup>;
}
