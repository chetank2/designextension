export interface OrderSummaryCardProps {
  status: "new" | "processing" | "delayed" | "completed";
  hasException?: boolean;
  title: string;
  showFooterActions?: boolean;
}

export function OrderSummaryCard(props: OrderSummaryCardProps) {
  return props.title;
}
