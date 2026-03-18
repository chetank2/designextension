interface JourneyStatusPanelProps {
  status: "onTime" | "delayed" | "halted" | "completed";
  hasAlert?: boolean;
  alertSeverity?: "low" | "medium" | "high";
  title: string;
  showMilestones?: boolean;
}

export function JourneyStatusPanel(props: JourneyStatusPanelProps) {
  return props.title;
}
