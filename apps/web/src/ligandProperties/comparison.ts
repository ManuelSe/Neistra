export type NumericOperator = "lt" | "le" | "gt" | "ge";

/** Compare scientific values exactly; display rounding and plot scales are separate. */
export function compareNumber(value: number, operator: NumericOperator, limit: number): boolean {
  switch (operator) {
    case "lt": return value < limit;
    case "le": return value <= limit;
    case "gt": return value > limit;
    case "ge": return value >= limit;
  }
}
