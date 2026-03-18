import type { ComponentScenario } from "scenario-core";

interface ScenarioListProps {
  scenarios: ComponentScenario[];
  selectedScenarioName: string;
  onSelect: (scenarioName: string) => void;
  onDuplicate: () => void;
}

export function ScenarioList(props: ScenarioListProps) {
  return (
    <section style={{ background: "#fff", padding: 16, borderRadius: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
        <strong>Scenarios</strong>
        <button onClick={props.onDuplicate}>Duplicate</button>
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        {props.scenarios.map((scenario) => (
          <button
            key={scenario.scenarioName}
            onClick={() => props.onSelect(scenario.scenarioName)}
            style={{
              textAlign: "left",
              padding: 12,
              borderRadius: 8,
              border:
                scenario.scenarioName === props.selectedScenarioName
                  ? "2px solid #111827"
                  : "1px solid #d1d5db",
              background: "#fff",
            }}
          >
            <div>{scenario.scenarioName}</div>
            <small>
              {scenario.priority} · {scenario.status}
            </small>
          </button>
        ))}
      </div>
    </section>
  );
}
