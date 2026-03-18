type VehicleTooltipProps = {
  vehicleState: "idle" | "moving" | "offline";
  showEta?: boolean;
  title: string;
};

export function VehicleTooltip(props: VehicleTooltipProps) {
  return props.title;
}
