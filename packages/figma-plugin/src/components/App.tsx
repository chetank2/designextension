import { useState } from "react";
import { copyText, notifyHost } from "../bridge.js";
import {
  createInitialState,
  duplicateSelectedScenario,
  getJsonPreview,
  getPromptPreview,
  getSelectedScenario,
  setSelectedComponent,
  setSelectedScenario,
  updateSelectedScenario,
} from "../state.js";
import { ScenarioEditor } from "./ScenarioEditor.js";
import { ScenarioList } from "./ScenarioList.js";
import { SpecPreview } from "./SpecPreview.js";

export function App() {
  const [state, setState] = useState(createInitialState);
  const selectedScenario = getSelectedScenario(state);

  if (!selectedScenario) {
    return <div>No scenario selected.</div>;
  }

  const jsonPreview = getJsonPreview(state);
  const promptPreview = getPromptPreview(state);

  return (
    <main style={{ padding: 16, display: "grid", gap: 16 }}>
      <section style={{ background: "#111827", color: "#f9fafb", padding: 16, borderRadius: 12 }}>
        <label style={{ display: "grid", gap: 4, marginBottom: 12 }}>
          <span>Base reference component</span>
          <select
            value={state.componentFile.componentId}
            onChange={(event) =>
              setState((current) =>
                setSelectedComponent(current, event.target.value),
              )
            }
          >
            {state.componentFiles.map((componentFile) => (
              <option key={componentFile.componentId} value={componentFile.componentId}>
                {componentFile.componentId}
              </option>
            ))}
          </select>
        </label>
        <div>Base reference component: {state.componentFile.componentId}</div>
        <div>File path: {state.componentFile.filePath}</div>
        <div>Figma component id: {state.componentFile.figmaComponentId ?? "n/a"}</div>
        <div>Scenario spec being edited: {state.selectedScenarioName}</div>
        <div>Final new variant will be generated in code.</div>
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: 16 }}>
        <ScenarioList
          scenarios={state.componentFile.scenarios}
          selectedScenarioName={state.selectedScenarioName}
          onSelect={(scenarioName) =>
            setState((current) => setSelectedScenario(current, scenarioName))
          }
          onDuplicate={() => {
            const newScenarioName = `${state.selectedScenarioName}Copy`;
            setState((current) =>
              duplicateSelectedScenario(current, newScenarioName),
            );
          }}
        />
        <div style={{ display: "grid", gap: 16 }}>
          <ScenarioEditor
            scenario={selectedScenario}
            propSchema={state.componentFile.propSchema}
            onChange={(patch) =>
              setState((current) => updateSelectedScenario(current, patch))
            }
          />
          <SpecPreview
            jsonPreview={jsonPreview}
            promptPreview={promptPreview}
            onCopyJson={async () => {
              await copyText(jsonPreview);
              notifyHost("Copied JSON spec");
            }}
            onCopyPrompt={async () => {
              await copyText(promptPreview);
              notifyHost("Copied AI prompt");
            }}
          />
        </div>
      </div>
    </main>
  );
}
