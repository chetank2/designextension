import type { ComponentScenario, PropSchema } from "scenario-core";

interface ScenarioEditorProps {
  scenario: ComponentScenario;
  propSchema: PropSchema;
  onChange: (patch: Partial<ComponentScenario>) => void;
}

function parseObjectField(value: string): Record<string, unknown> {
  return value.trim() ? (JSON.parse(value) as Record<string, unknown>) : {};
}

function parseStringList(value: string): string[] {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function ScenarioEditor(props: ScenarioEditorProps) {
  const { scenario } = props;

  return (
    <section style={{ display: "grid", gap: 12, background: "#fff", padding: 16, borderRadius: 12 }}>
      <strong>Scenario Editor</strong>
      <label>
        Scenario name
        <input
          value={scenario.scenarioName}
          onChange={(event) => props.onChange({ scenarioName: event.target.value })}
        />
      </label>
      <label>
        Derived from
        <input
          value={scenario.derivedFrom ?? ""}
          onChange={(event) =>
            props.onChange({ derivedFrom: event.target.value || null })
          }
        />
      </label>
      <label>
        Priority
        <select
          value={scenario.priority}
          onChange={(event) =>
            props.onChange({ priority: event.target.value as ComponentScenario["priority"] })
          }
        >
          <option value="critical">critical</option>
          <option value="standard">standard</option>
          <option value="edge">edge</option>
        </select>
      </label>
      <label>
        Status
        <select
          value={scenario.status}
          onChange={(event) =>
            props.onChange({ status: event.target.value as ComponentScenario["status"] })
          }
        >
          <option value="draft">draft</option>
          <option value="approved">approved</option>
          <option value="deprecated">deprecated</option>
        </select>
      </label>
      <label>
        Description
        <textarea
          value={scenario.description}
          onChange={(event) => props.onChange({ description: event.target.value })}
        />
      </label>
      <label>
        Conditions JSON
        <textarea
          value={JSON.stringify(scenario.conditions, null, 2)}
          onChange={(event) =>
            props.onChange({ conditions: parseObjectField(event.target.value) })
          }
        />
      </label>
      <label>
        Props JSON
        <textarea
          value={JSON.stringify(scenario.props, null, 2)}
          onChange={(event) =>
            props.onChange({ props: parseObjectField(event.target.value) })
          }
        />
      </label>
      <label>
        Mock data JSON
        <textarea
          value={JSON.stringify(scenario.mockData, null, 2)}
          onChange={(event) =>
            props.onChange({ mockData: parseObjectField(event.target.value) })
          }
        />
      </label>
      <label>
        Visual changes
        <textarea
          value={scenario.visualChanges.join("\n")}
          onChange={(event) =>
            props.onChange({ visualChanges: parseStringList(event.target.value) })
          }
        />
      </label>
      <label>
        Preserve behavior
        <textarea
          value={scenario.preserveBehavior.join("\n")}
          onChange={(event) =>
            props.onChange({ preserveBehavior: parseStringList(event.target.value) })
          }
        />
      </label>
      <label>
        Conditional logic
        <textarea
          value={scenario.conditionalLogic.join("\n")}
          onChange={(event) =>
            props.onChange({ conditionalLogic: parseStringList(event.target.value) })
          }
        />
      </label>
      <label>
        Notes
        <textarea
          value={scenario.notes.join("\n")}
          onChange={(event) => props.onChange({ notes: parseStringList(event.target.value) })}
        />
      </label>
      <small>Base reference component only. Final new variant will be generated in code.</small>
    </section>
  );
}
